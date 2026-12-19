import * as THREE from 'three';
import { SCAN, SCANS, scan } from './realScans';
import { withLampLight } from './lampLight';
import { PBR } from './shading';
import { TreeKind } from './types';
import { REAL_LAYERS, unrollLights } from './realLook';
import { WIND_GLSL, WIND_SWAY, windUniforms } from './wind';

/** The crowns sway with the wind (wind.ts) out to this many metres from the eye; the stand-ins take over at 70. */
const TREE_SWAY_REACH = 62;
/** Their shadows sway only in the near shadow map (main.ts NEAR_SHADOW_REACH 25 m), to this far (?rshsway=0: not at all). */
const SHADOW_SWAY_REACH = 22;
const SHADOW_SWAY = typeof location === 'undefined' || new URLSearchParams(location.search).get('rshsway') !== '0';
/**
 * The wind on a tree's vertex (GLSL, at begin_vertex, after WIND_GLSL and WIND_SWAY): the world-space sway turned back
 * into the instance's own space (a turn and an even scale), a willow's shoot by how far below its hold (bark.x on a
 * leaf card) and each card's phase (bark.y). Opens an `if`: the old sway follows as its `else` where wanted.
 */
const TREE_WIND_GLSL = `
      if ( uWindOn > 0.0 ) {
        #ifdef USE_INSTANCING
          mat4 treeM = modelMatrix * instanceMatrix;
        #else
          mat4 treeM = modelMatrix;
        #endif
        mat3 treeR = mat3( treeM );
        vec3 windW = windSway( treeM[ 3 ].xyz, transformed, bark.z < -0.5 ? bark.x : 0.0, bark.y );
        transformed += transpose( treeR ) * windW / max( dot( treeR[ 0 ], treeR[ 0 ] ), 1e-4 );
      }`;

// The trees under ?real=1 (layer 3; ISSUES B192, the third round 11-26: the trees alone). A tree is grown as a tree:
// a tapering trunk, bent above the two metres things hit, with a flared foot, forking into limbs, the limbs into
// boughs that carry clumps of leaves. A crown is some lobes (the ellipsoids the old tree's cards filled, so the far
// stand-ins, the trunks cars hit and the parked cars' clearance stay as they were), each broken into smaller clumps;
// over every clump's surface lie leaf cards like shingles and through it stand cards on edge, so the outline is
// ragged from every side. A card is a clump of leaves from the atlas (scripts/blender/leaf_twigs.py: scanned leaf
// blades on twigs rendered in Blender, with a picture of their normals), lit leaf by leaf: a leaf facing the sun is
// bright, one seen from behind glows yellow-green with the light through it, and the crown's far side is in its own shade.
// One geometry and one material per kind, as before: the draw calls don't change. A kind's triangles stay within five
// times the old tree's (TRIS).
// Not done here, still the old cards under realLook's realLeaf: pine, bamboo, palm, crape myrtle, pots, planters
// (and the hedges, which are buildings.ts's).

/** The new trees are in use. */
/** (`?rtrees=0`: the old trees under the rest of the look, for measuring what the new ones cost.) */
export const REAL_TREES = REAL_LAYERS >= 3 && new URLSearchParams(location.search).get('rtrees') !== '0';

type Cell = readonly [number, number];
/** The atlas's cells (column, row; 4 × 4), as leaf_twigs.py lays them out. */
const CELL = {
  camphor: [[0, 0], [1, 0], [2, 0], [3, 3]],
  dense: [[3, 0], [2, 3]],
  plane: [[0, 1], [1, 1], [2, 1]],
  maple: [[3, 1]],
  ginkgo: [[0, 2], [1, 2]],
  gold: [[2, 2], [3, 2]],
  willow: [[0, 3], [1, 3]],
} as const satisfies Record<string, readonly Cell[]>;
/** Which bark a tube is in (the `bark` attribute's third number; leaves carry -1). */
const BARK = { plane: 0, dark: 1 } as const;
/** Where the wood's uv sits in the atlas: an opaque patch in its corner (leaf_twigs.py), so the shadow pass, which only knows the atlas's alpha, keeps the wood. */
const WOOD_UV = [6 / 2048, 6 / 2048] as const;

/** Uv rectangle [u0, v0, u1, v1] of a cell (the picture's row 0 is its top). */
function cellUv(cell: Cell): [number, number, number, number] {
  // (The bottom-left cell, a willow's, holds the wood's opaque patch (WOOD_UV, 24 px) in its corner: cards cut from
  // the whole cell hung a small black square at the end of a strand, 平江路盲看 b234 img09, ISSUES B235. Its bottom
  // 28 px are left out.)
  const v0 = 1 - (cell[1] + 1) / 4 + (cell[0] === 0 && cell[1] === 3 ? 28 / 2048 : 0);
  return [cell[0] / 4, v0, (cell[0] + 1) / 4, 1 - cell[1] / 4];
}

function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** One ellipsoid of a crown, as the old tree's cards() call filled it. */
interface Lobe {
  c: THREE.Vector3;
  rx: number;
  ry: number;
  /** How many clumps it breaks into (1: itself). */
  clumps: number;
  /** Its cards hang from its upper surface (willow): the cell's top stays up. */
  hang?: boolean;
}

interface Spec {
  seed: number;
  bark: number;
  /** The old tree's triangles (props.ts SHAPES; the plain kind's, the smaller, where a street kind shares the spec). */
  old: number;
  /** The trunk's line (the first two metres upright, so what hits it finds it where it was), and its radius at the foot and the top. */
  trunk: THREE.Vector3[];
  r: [number, number];
  /** Lime wash up to about this height (the shader frays its top edge). */
  painted?: number;
  /** Thick limbs from the trunk's top to these points (the forks). */
  limbs?: THREE.Vector3[];
  /** Several stems from the ground instead of one trunk (osmanthus): the trunk line is unused. */
  stems?: THREE.Vector3[];
  /** The trunk runs on up through the crown as a leader (ginkgo, metasequoia): boughs leave it at their clump's height. */
  leader?: boolean;
  lobes: Lobe[];
  cells: readonly Cell[];
  /** A card's size (m). */
  card: [number, number];
  /** No wood at all (a shrub ball). */
  bare?: boolean;
  /** No more cards than this, whatever the triangles allow. */
  most?: number;
}

/** Of the cards the triangles would allow, the share laid: a crown of every one is a solid ball with no sky or bough showing. */
const CARD_SHARE = 0.68;
/** A kind's triangles may be this many times the old tree's. */
const TRIS = 4.9;

/** The geometry being built: non-indexed triangles with position, normal, colour, uv and bark (u round the stem, metres along it, which bark; -1: a leaf). */
class Out {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  bark: number[] = [];

  get tris(): number { return this.pos.length / 9; }

  /** `hang`: metres below where the card hangs from (a willow's shoot, the wind's pendulum; 0 elsewhere); `seed` its own phase. */
  leaf(p: THREE.Vector3, n: THREE.Vector3, tint: THREE.Color, u: number, v: number, hang = 0, seed = 0): void {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(tint.r, tint.g, tint.b);
    this.uv.push(u, v);
    this.bark.push(hang, seed, -1);
  }

  wood(p: THREE.Vector3, n: THREE.Vector3, shade: number, u: number, v: number, kind: number): void {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(shade, shade, shade);
    this.uv.push(WOOD_UV[0], WOOD_UV[1]);
    this.bark.push(u, v, kind);
  }

  /**
   * A tube of bark along `pts` with radii `radii`: round, smooth-shaded, the bark wrapped once round it and run
   * along it by the metre. `flare`: the foot spreads into lobes like roots going into the ground. `kind`: BARK, + 2
   * on the rings the lime wash may reach.
   */
  tube(pts: THREE.Vector3[], radii: number[], sides: number, kind: number, rnd: () => number, shade: (p: THREE.Vector3) => number, flare = false, limeTo = 0): void {
    const rings: THREE.Vector3[][] = [], normals: THREE.Vector3[][] = [];
    const ref = V(0.31, 0.05, 0.95).normalize();
    const phase = rnd() * 6.28;
    for (let i = 0; i < pts.length; i++) {
      const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
      const a = ref.clone().cross(t).normalize(), b = t.clone().cross(a);
      const ring: THREE.Vector3[] = [], ns: THREE.Vector3[] = [];
      for (let k = 0; k < sides; k++) {
        const th = (k / sides) * Math.PI * 2;
        const lobes = flare ? Math.max(0, 1 - pts[i].y / 0.55) ** 1.6 : 0;
        const r = radii[i] * (1 + lobes * (0.34 + 0.22 * Math.sin(th * 3 + phase) + 0.12 * Math.sin(th * 5 + phase * 2)) + (flare ? 0.05 * Math.sin(th * 2 + phase + pts[i].y * 1.7) : 0) + (rnd() - 0.5) * 0.06);
        const n = a.clone().multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
        ring.push(pts[i].clone().addScaledVector(n, r));
        ns.push(n);
      }
      rings.push(ring);
      normals.push(ns);
    }
    let v = rnd() * 3;
    for (let i = 0; i + 1 < pts.length; i++) {
      const kd = kind + (pts[i].y < limeTo ? 2 : 0);
      const vb = v + pts[i].distanceTo(pts[i + 1]) / TILE;
      const sa = shade(pts[i]), sb = shade(pts[i + 1]);
      for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides, ua = k / sides, ub = (k + 1) / sides;
        this.wood(rings[i][k], normals[i][k], sa, ua, v, kd);
        this.wood(rings[i][k1], normals[i][k1], sa, ub, v, kd);
        this.wood(rings[i + 1][k1], normals[i + 1][k1], sb, ub, vb, kd);
        this.wood(rings[i][k], normals[i][k], sa, ua, v, kd);
        this.wood(rings[i + 1][k1], normals[i + 1][k1], sb, ub, vb, kd);
        this.wood(rings[i + 1][k], normals[i + 1][k], sb, ua, vb, kd);
      }
      v = vb;
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('bark', new THREE.Float32BufferAttribute(this.bark, 3));
    g.computeBoundingSphere();
    return g;
  }
}
/** Metres of stem one turn of the bark picture's v covers. */
const TILE = 1.3;
/** How far over the nominal height the lime rings go: the shader cuts the wash's frayed top inside them. */
const LIME_OVER = 0.3;

/** A point on the bent line from a to b (sagging up in the middle by `lift`), at t. */
function bent(a: THREE.Vector3, b: THREE.Vector3, lift: number, t: number): THREE.Vector3 {
  const p = a.clone().lerp(b, t);
  p.y += lift * 4 * t * (1 - t);
  return p;
}

/** A random unit vector. */
function unit(rnd: () => number): THREE.Vector3 {
  let x: number, y: number, z: number, l: number;
  do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 0.02);
  return V(x, y, z).multiplyScalar(1 / Math.sqrt(l));
}

function grow(spec: Spec): THREE.BufferGeometry {
  const rnd = rng(spec.seed);
  const out = new Out();
  // The crown as a whole, for the shading normals and the shade inside it.
  const box = new THREE.Box3();
  for (const l of spec.lobes) box.expandByPoint(V(l.c.x - l.rx, l.c.y - l.ry, l.c.z - l.rx)).expandByPoint(V(l.c.x + l.rx, l.c.y + l.ry, l.c.z + l.rx));
  const centre = box.getCenter(V(0, 0, 0)), half = box.getSize(V(0, 0, 0)).multiplyScalar(0.5);

  // The clumps: each lobe broken into smaller ellipsoids round its middle and one on top, all within it.
  const clumps: Lobe[] = [];
  for (const l of spec.lobes) {
    if (l.clumps <= 1) { clumps.push(l); continue; }
    const turn = rnd() * 6.28, ring = l.clumps - 1;
    for (let k = 0; k < ring; k++) {
      const az = turn + (k + (rnd() - 0.5) * 0.7) * Math.PI * 2 / ring, d = 0.4 + rnd() * 0.2, r = 0.4 + rnd() * 0.24;
      clumps.push({ c: V(l.c.x + Math.cos(az) * l.rx * d, l.c.y + (rnd() - 0.55) * l.ry * (spec.leader ? 1.3 : 0.7), l.c.z + Math.sin(az) * l.rx * d), rx: l.rx * r, ry: l.ry * (spec.leader ? 0.75 + rnd() * 0.35 : 0.5 + rnd() * 0.3), clumps: 1, hang: l.hang });
    }
    clumps.push({ c: V(l.c.x + (rnd() - 0.5) * 0.3, l.c.y + l.ry * 0.3, l.c.z + (rnd() - 0.5) * 0.3), rx: l.rx * 0.6, ry: l.ry * 0.68, clumps: 1, hang: l.hang });
  }
  const inside = (p: THREE.Vector3, l: Lobe) => Math.hypot((p.x - l.c.x) / l.rx, (p.y - l.c.y) / l.ry, (p.z - l.c.z) / l.rx);
  /** How deep in the crown a point is: 0 at a clump's middle, 1 at the surface of the one it is deepest in. */
  const depth = (p: THREE.Vector3) => clumps.reduce((d, l) => Math.min(d, inside(p, l)), 9);
  const woodShade = (p: THREE.Vector3) => (p.y < box.min.y ? 1 : 0.7 + 0.3 * Math.min(1, Math.max(0, depth(p) - 0.3)));

  // The trunk: rings close together at the foot for the flare, at the lime's top, and every 70 cm above two
  // metres, where it leans and winds a little (below, it stands where the things that hit it expect it).
  let top = spec.trunk[spec.trunk.length - 1].clone();
  const limbsAt = spec.stems ?? spec.limbs ?? [];
  const leader: THREE.Vector3[] = [], trunkDir = V(0, 1, 0);
  if (!spec.bare && !spec.stems) {
    const pts: THREE.Vector3[] = [], radii: number[] = [];
    const len = spec.trunk.reduce((s, p, i) => (i ? s + p.distanceTo(spec.trunk[i - 1]) : 0), 0);
    const at = (d: number) => {
      let acc = 0;
      for (let i = 1; i < spec.trunk.length; i++) {
        const seg = spec.trunk[i].distanceTo(spec.trunk[i - 1]);
        if (d <= acc + seg || i === spec.trunk.length - 1) return spec.trunk[i - 1].clone().lerp(spec.trunk[i], Math.min(1, (d - acc) / seg));
        acc += seg;
      }
      return top.clone();
    };
    const stops = new Set<number>([0, 0.12, 0.3, 0.6, len]);
    if (spec.painted) stops.add(spec.painted + LIME_OVER);
    for (let d = 1.2; d < Math.min(len, 2.1); d += 0.8) stops.add(d);
    for (let d = 2.6; d < len - 0.4; d += spec.leader ? 1.5 : 0.7) stops.add(d);
    const wind = rnd() * 6.28, lean = rnd() * 6.28;
    for (const d of [...stops].sort((a, b) => a - b)) {
      const p = at(d);
      const up = THREE.MathUtils.smoothstep(d, 1.9, 3.2) * (spec.leader ? 0.5 : 1);
      p.x += up * (0.07 * Math.sin(d * 1.3 + wind) + 0.05 * (d - 2) * Math.cos(lean));
      p.z += up * (0.07 * Math.cos(d * 1.1 + wind * 1.7) + 0.05 * (d - 2) * Math.sin(lean));
      pts.push(p);
      // Tapering fastest low down, and swelling again under the fork.
      const swell = spec.limbs ? 1 + 0.2 * THREE.MathUtils.smoothstep(d, len - 0.7, len) : 1;
      radii.push((spec.r[0] + (spec.r[1] - spec.r[0]) * Math.pow(d / len, 0.6)) * swell);
    }
    top = pts[pts.length - 1].clone();
    leader.push(...pts);
    out.tube(pts, radii, 13, spec.bark, rnd, woodShade, true, spec.painted ? spec.painted + LIME_OVER : 0);
    trunkDir.copy(pts[pts.length - 1]).sub(pts[pts.length - 2]).normalize();
  } else if (spec.stems) {
    for (const end of spec.stems) {
      // Each stem up from the ground nearly upright, then leaning out, thinning as it goes.
      const foot = V(end.x * 0.12, 0, end.z * 0.12), sway = V((rnd() - 0.5) * 0.16, 0, (rnd() - 0.5) * 0.16);
      const at = (t: number) => foot.clone().lerp(end, t * t * 0.6 + t * 0.4).setY(end.y * t).addScaledVector(sway, Math.sin(t * Math.PI));
      out.tube([0, 0.2, 0.45, 0.72, 1].map(at), [spec.r[0] * 1.5, spec.r[0] * 1.05, spec.r[0] * 0.9, spec.r[1] * 1.1, spec.r[1]], 6, spec.bark, rnd, woodShade, true);
    }
  }
  if (!spec.bare) for (const end of spec.limbs ?? []) {
    // Leaving along the trunk and bending away, as thick there as the trunk nearly is.
    const len = top.distanceTo(end), out1 = top.clone().addScaledVector(trunkDir, len * 0.3).lerp(end, 0.12);
    const pts = [top.clone().addScaledVector(trunkDir, -0.12), out1, out1.clone().lerp(end, 0.5).add(V(0, len * 0.06, 0)), end];
    out.tube(pts, [spec.r[1] * 0.92, spec.r[1] * 0.74, spec.r[1] * 0.56, spec.r[1] * 0.38], 7, spec.bark, rnd, woodShade);
  }
  // A bough to every clump from the nearest limb's end (or the leader at the clump's height, or the trunk's top),
  // and two ribbons of twig on from the clump's middle towards its surface.
  if (!spec.bare) for (const l of clumps) {
    let root = top;
    if (spec.leader) {
      const y = Math.min(top.y - 0.2, Math.max(l.c.y - l.ry * 0.7, 2.2));
      root = leader.reduce((b, p) => (Math.abs(p.y - y) < Math.abs(b.y - y) ? p : b), leader[0]).clone();
      root.y = y;
    } else if (limbsAt.length) root = limbsAt.reduce((b, p) => (p.distanceTo(l.c) < b.distanceTo(l.c) ? p : b), limbsAt[0]);
    const rBough = Math.max(0.03, spec.r[1] * (limbsAt.length ? 0.3 : 0.5));
    const mid = l.c.clone().add(V(0, -l.ry * 0.25, 0));
    if (mid.distanceTo(root) > 0.3) out.tube([root, bent(root, mid, -0.12, 0.5), mid], [rBough, rBough * 0.7, rBough * 0.4], 3, spec.bark, rnd, woodShade);
    for (let k = 0; k < 2; k++) {
      const d = unit(rnd);
      d.y = Math.abs(d.y) * 0.6;
      const e = V(mid.x + d.x * l.rx * 0.7, mid.y + d.y * l.ry * 0.7, mid.z + d.z * l.rx * 0.7);
      out.tube([mid, e], [rBough * 0.4, rBough * 0.15], 2, spec.bark, rnd, woodShade);
    }
  }

  // Leaf cards, as many as the kind's triangles allow, shared among the clumps by their surface. Two in three lie
  // on a clump's surface, tilted this way and that like shingles; the rest stand on edge through it, so the
  // outline has leaves sticking out of it whichever side it is seen from. Where a clump is buried in its
  // neighbours no cards go: they would never be seen.
  const total = Math.min(spec.most ?? 1e9, Math.max(0, Math.floor((spec.old * TRIS - out.tris) / 2 * CARD_SHARE)));
  const area = clumps.map((l) => l.rx * (l.rx + 2 * l.ry));
  const areaSum = area.reduce((s, a) => s + a, 0);
  const tint = new THREE.Color();
  clumps.forEach((l, li) => {
    const n = Math.round(total * area[li] / areaSum);
    // A gap or two in every clump where the sky shows through: no card within reach of these directions.
    const gaps = [unit(rnd), unit(rnd), unit(rnd)];
    for (let i = 0; i < n; i++) {
      // (A clipped ball has few leaves standing out of it on edge: its outline is round, not spiked.)
      const fin = rnd() < (spec.bare ? 0.12 : 0.42);
      let dir = unit(rnd), p = V(0, 0, 0), tries = 0;
      for (; tries < 12; tries++) {
        dir = unit(rnd);
        if (l.hang) dir.y = Math.abs(dir.y) * 0.7 + 0.15;
        // (A shrub ball is clipped whole: no gaps.)
        else if (dir.y < -0.25 || (!spec.bare && tries < 9 && gaps.some((g) => g.dot(dir) > 0.8))) continue;
        const rho = fin ? 0.78 + rnd() * 0.34 : 0.78 + rnd() * 0.2;
        p.set(l.c.x + dir.x * l.rx * rho, l.c.y + dir.y * l.ry * rho, l.c.z + dir.z * l.rx * rho);
        // (Deep inside another clump: try another place.)
        if (clumps.every((o) => o === l || inside(p, o) > 0.62)) break;
      }
      const outward = V(dir.x / l.rx, dir.y / l.ry, dir.z / l.rx).normalize();
      // The card's plane: two unit vectors in it.
      let a: THREE.Vector3, b: THREE.Vector3;
      if (l.hang) {
        // (A curtain: hanging from p, turned any way round.)
        a = V(outward.z, 0, -outward.x).normalize().applyAxisAngle(V(0, 1, 0), (rnd() - 0.5) * 2.4);
        b = V((rnd() - 0.5) * 0.25, 1, (rnd() - 0.5) * 0.25).normalize();
      } else {
        const nrm = fin ? outward.clone().cross(unit(rnd)).normalize() : outward.clone().addScaledVector(unit(rnd), 1.0).normalize();
        a = nrm.clone().cross(Math.abs(nrm.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize().applyAxisAngle(nrm, rnd() * 6.28);
        b = nrm.clone().cross(a);
      }
      const size = (spec.card[0] + (spec.card[1] - spec.card[0]) * rnd()) * (fin ? 0.9 : 1) * (l.hang ? 0.7 + rnd() * 0.6 : 1);
      const cell = spec.cells[Math.floor(rnd() * spec.cells.length) % spec.cells.length];
      let [u0, v0, u1, v1] = cellUv(cell);
      if (rnd() < 0.5) [u0, u1] = [u1, u0];
      if (!l.hang && rnd() < 0.5) [v0, v1] = [v1, v0];
      // (A hanging card's top edge is at p.)
      const mid = l.hang ? p.clone().addScaledVector(b, -size * 0.7) : p;
      const wide = l.hang ? 0.6 : 1, tall = l.hang ? 1.5 : 1;
      // Each card a little its own green: yellower or bluer, lighter or darker.
      const warm = (rnd() - 0.5) * 0.2, light = 0.88 + rnd() * 0.22;
      const corner = (sa: number, sb: number) => {
        const q = mid.clone().addScaledVector(a, sa * size * 0.5 * wide).addScaledVector(b, sb * size * 0.5 * tall);
        const crown = V((q.x - centre.x) / half.x, (q.y - centre.y) / half.y + 0.3, (q.z - centre.z) / half.x).normalize();
        const own = V((q.x - l.c.x) / l.rx, (q.y - l.c.y) / l.ry + 0.2, (q.z - l.c.z) / l.rx).normalize();
        const nn = crown.multiplyScalar(0.4).addScaledVector(own, 0.6).normalize();
        // Shade: dark deep in the crown, in the folds between clumps and on the underside, full at the surface.
        const d = depth(q), up = (q.y - box.min.y) / (box.max.y - box.min.y);
        const under = THREE.MathUtils.smoothstep((q.y - l.c.y) / l.ry, -0.9, 0.3);
        const sh = light * (0.34 + 0.66 * THREE.MathUtils.smoothstep(d, 0.45, 1.0)) * (0.7 + 0.3 * Math.min(1, Math.max(0, up * 1.4))) * (0.62 + 0.38 * under);
        tint.setRGB(Math.min(1, sh * (1 + warm)), Math.min(1, sh), Math.min(1, sh * (1 - warm * 1.4)));
        return { q, nn, c: tint.clone(), u: sa < 0 ? u0 : u1, v: sb < 0 ? v0 : v1 };
      };
      const c00 = corner(-1, -1), c10 = corner(1, -1), c01 = corner(-1, 1), c11 = corner(1, 1);
      // (For the wind, wind.ts WIND_SWAY: how far below its hold each corner of a hanging card is, and the card's own
      // phase, from where it is, not the dice: the tree's shape stays as it was.)
      const seed = ((Math.sin(p.x * 12.9898 + p.y * 4.1414 + p.z * 78.233) * 43758.5453) % 1 + 1) % 1 * 6.283;
      for (const c of [c00, c10, c11, c00, c11, c01]) out.leaf(c.q, c.nn, c.c, c.u, c.v, l.hang ? Math.max(0, p.y - c.q.y) : 0, seed);
    }
  });
  return out.geometry();
}

const lobe = (x: number, y: number, z: number, rx: number, ry: number, clumps = 1, hang = false): Lobe => ({ c: V(x, y, z), rx, ry, clumps, hang });

/** The kinds grown anew, each within the ellipsoids its old cards filled (props.ts camphor(), plane() and so on). */
const SPECS: Partial<Record<TreeKind, () => Spec>> = {
  [TreeKind.Camphor]: () => ({
    seed: 11, bark: BARK.dark, old: 252, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.06, 2.9, -0.04)], r: [0.25, 0.17],
    limbs: [V(1.0, 4.1, 0.35), V(-0.85, 4.2, -0.6), V(-0.15, 4.3, 0.95)],
    lobes: [lobe(0, 4.4, 0, 2.9, 1.6, 6), lobe(0, 5.6, 0, 1.7, 0.9)],
    cells: CELL.camphor, card: [1.15, 1.55],
  }),
  [TreeKind.Plane]: () => {
    const limbs = [V(1.6, 5.6, 0.4), V(-1.5, 5.7, -0.5), V(0.3, 6.0, -1.6), V(-0.2, 5.8, 1.5)];
    return {
      seed: 23, bark: BARK.plane, old: 320, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.05, 3.4, 0.03)], r: [0.28, 0.2], limbs,
      lobes: [...limbs.map((e) => lobe(e.x * 1.15, e.y + 0.4, e.z * 1.15, 1.9, 1.2, 2)), lobe(0, 6.7, 0, 2.4, 1.3, 3)],
      cells: CELL.plane, card: [1.3, 1.75],
    };
  },
  [TreeKind.Ginkgo]: () => ({
    seed: 71, bark: BARK.dark, old: 226, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.05, 8.2, 0)], r: [0.2, 0.05], leader: true,
    lobes: [lobe(0, 3.9, 0, 2.1, 1.0, 3), lobe(0, 5.3, 0, 1.8, 1.0, 3), lobe(0.05, 6.6, 0, 1.3, 0.9, 2), lobe(0.05, 7.8, 0, 0.85, 0.7), lobe(0.05, 8.7, 0, 0.5, 0.5)],
    cells: CELL.ginkgo, card: [1.0, 1.35],
  }),
  [TreeKind.GinkgoGold]: () => ({
    seed: 73, bark: BARK.dark, old: 212, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.1, 7.6, 0)], r: [0.26, 0.07], leader: true,
    lobes: [lobe(0, 4.6, 0, 2.0, 1.2, 3), lobe(0, 6.3, 0, 1.6, 1.0, 3), lobe(0.1, 7.8, 0, 1.1, 0.8, 2), lobe(0.1, 8.9, 0, 0.6, 0.5)],
    cells: CELL.gold, card: [1.0, 1.35],
  }),
  [TreeKind.Osmanthus]: () => {
    const stems = [0, 1, 2].map((k) => V(Math.cos((k / 3) * Math.PI * 2 + 0.4) * 0.35, 1.3, Math.sin((k / 3) * Math.PI * 2 + 0.4) * 0.35));
    return {
      seed: 37, bark: BARK.dark, old: 198, trunk: [V(0, 0, 0), V(0, 1.3, 0)], r: [0.07, 0.05], stems,
      lobes: [lobe(0, 2.0, 0, 1.6, 1.25, 4), lobe(0, 3.0, 0, 1.05, 0.7)],
      cells: CELL.dense, card: [0.8, 1.1],
    };
  },
  [TreeKind.Maple]: () => ({
    seed: 61, bark: BARK.dark, old: 130, trunk: [V(0, 0, 0), V(0.1, 0.8, 0), V(0.2, 1.4, 0)], r: [0.11, 0.08],
    limbs: [V(0.75, 2.0, 0.2), V(-0.5, 2.1, -0.4)],
    lobes: [lobe(0.1, 2.4, 0, 1.6, 0.75, 3)],
    cells: CELL.maple, card: [0.85, 1.15],
  }),
  [TreeKind.Metasequoia]: () => ({
    seed: 97, bark: BARK.dark, old: 148, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.05, 13.2, 0)], r: [0.24, 0.05], leader: true,
    lobes: [lobe(0, 4.6, 0, 1.9, 1.3, 2), lobe(0, 7.0, 0, 1.55, 1.3, 2), lobe(0, 9.4, 0, 1.15, 1.2), lobe(0, 11.6, 0, 0.7, 1.0)],
    cells: CELL.dense, card: [1.1, 1.45],
  }),
};
// 黑松 in the two gardens (拙政园, 狮子林; ISSUES B219): a leaning, twisting trunk, its boughs out level at each pad, the
// pads flat clouds of dark needles broken into clumps, cards on edge through them so the rims are ragged. The town's
// Pine outside the gardens now takes the same (B269).
SPECS[TreeKind.GardenPine] = () => ({
  seed: 43, bark: BARK.dark, old: 300,
  trunk: [V(0, 0, 0), V(0.05, 2.0, 0.02), V(0.45, 3.0, 0.1), V(-0.1, 4.2, 0.05), V(0.2, 5.2, -0.15)], r: [0.2, 0.06], leader: true,
  lobes: [lobe(1.75, 2.55, 0.35, 1.3, 0.42, 3), lobe(-1.45, 3.45, -0.35, 1.2, 0.4, 3), lobe(0.3, 4.05, 0.95, 1.05, 0.38, 2),
    lobe(0.1, 4.45, -0.6, 1.2, 0.4, 3), lobe(0.25, 5.25, -0.1, 0.85, 0.36, 2)],
  cells: CELL.dense, card: [0.62, 0.85],
});
// (B269) The town's pines grown the same, not the stacked plates (盘子树) the judges kept picking out round the moat and on
// 道前街; only the far billboard (props.ts) is still shared.
SPECS[TreeKind.Pine] = SPECS[TreeKind.GardenPine];
// 柳: a leaning trunk forking in two, a low dome of leaves and curtains of hanging shoots all round it, ending 1.5 m or more up (B167).
SPECS[TreeKind.Willow] = () => ({
  seed: 29, bark: BARK.dark, old: 250, trunk: [V(0, 0, 0), V(0, 2.0, 0), V(0.3, 2.6, 0)], r: [0.2, 0.13],
  limbs: [V(1.1, 3.7, 0.3), V(-0.4, 3.8, -0.4)],
  lobes: [lobe(0.3, 4.1, 0, 1.7, 0.6, 1, true), lobe(0.3, 3.9, 0, 2.1, 1.0, 1, true)],
  cells: CELL.willow, card: [1.25, 1.6],
});
// A clipped shrub ball: leaves only.
SPECS[TreeKind.Shrub] = () => ({
  // (One round lobe and small cards, ISSUES B192: two lobes of big cards made a ball with a lump hanging out of one side.)
  seed: 83, bark: BARK.dark, old: 132, trunk: [V(0, 0, 0), V(0, 0.3, 0)], r: [0.03, 0.02], bare: true, most: 150,
  lobes: [lobe(0, 0.44, 0, 0.54, 0.42)],
  cells: CELL.dense, card: [0.32, 0.46],
});
SPECS[TreeKind.CamphorStreet] = () => ({ ...SPECS[TreeKind.Camphor]!(), painted: 1.3 });
SPECS[TreeKind.PlaneStreet] = () => ({ ...SPECS[TreeKind.Plane]!(), painted: 1.4 });
SPECS[TreeKind.GinkgoGoldStreet] = () => ({ ...SPECS[TreeKind.GinkgoGold]!(), painted: 1.4 });

/** The tree of a kind grown anew (null: this kind keeps its old shape and the old leaf material). */
export function realTree(kind: TreeKind): THREE.BufferGeometry | null {
  const spec = REAL_TREES ? SPECS[kind] : undefined;
  return spec ? grow(spec()) : null;
}

/**
 * The far stand-ins' crowns under ?real=1: [colour, size] by kind, measured as B86 did, kind by kind (the same view
 * with the kind's trees all in full and all as stand-ins, from the sun's side, against it and across it; the mean
 * colour of what they cover and how much they cover; scripts/real-tree-standins.mjs prints the table). A stand-in's crown vertices are recoloured to the
 * colour and spread from the crown's middle by the size. The kinds still drawn the old way are in it too: their
 * stand-ins never followed realLeaf's darker greens.
 */
const REAL_FAR: Partial<Record<TreeKind, [string, number]>> = {
  [TreeKind.Plane]: ['#50562e', 1.32],
  [TreeKind.Camphor]: ['#4f5a2f', 1.36],
  [TreeKind.Ginkgo]: ['#6c7431', 1.17],
  [TreeKind.PlaneStreet]: ['#4e542c', 1.33],
  [TreeKind.CamphorStreet]: ['#47532c', 1.34],
  [TreeKind.Osmanthus]: ['#525523', 1.23],
  [TreeKind.Maple]: ['#87462a', 1.12],
  [TreeKind.Willow]: ['#686f16', 1.16],
  [TreeKind.Pine]: ['#1d3019', 1.23],
  [TreeKind.CrapeMyrtle]: ['#58443f', 1.08],
  [TreeKind.Bamboo]: ['#41541c', 1.11],
  [TreeKind.GinkgoGoldStreet]: ['#cd9f2a', 1.13],
  [TreeKind.GinkgoGold]: ['#cb9d22', 1.13],
  [TreeKind.Metasequoia]: ['#4b5330', 1.08],
  [TreeKind.GardenPine]: ['#2a3a22', 1.15],
};
const WOOD = ['#4f4234', '#e9e7df', '#5a4a3a'].map((c) => new THREE.Color(c));
export function realFar(kind: TreeKind, geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const to = REAL_TREES ? REAL_FAR[kind] : undefined;
  if (!to) return geometry;
  const c = new THREE.Color(to[0]), col = geometry.getAttribute('color'), pos = geometry.getAttribute('position'), v = new THREE.Color();
  const crown: number[] = [];
  for (let i = 0; i < col.count; i++) {
    v.fromBufferAttribute(col, i);
    if (!WOOD.some((w) => Math.abs(w.r - v.r) + Math.abs(w.g - v.g) + Math.abs(w.b - v.b) < 0.01)) crown.push(i);
  }
  let cx = 0, cy = 0, cz = 0;
  for (const i of crown) { cx += pos.getX(i); cy += pos.getY(i); cz += pos.getZ(i); }
  cx /= crown.length || 1; cy /= crown.length || 1; cz /= crown.length || 1;
  for (const i of crown) {
    col.setXYZ(i, c.r, c.g, c.b);
    pos.setXYZ(i, cx + (pos.getX(i) - cx) * to[1], cy + (pos.getY(i) - cy) * to[1], cz + (pos.getZ(i) - cz) * to[1]);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/** GLSL: the sun on a leaf. `leafN` the leaf's normal on the viewer's side, `crownN` the crown's, `L` to the sun, `Vv` to the eye (view space). */
const LEAF_LIGHT = `
#define LEAF_THROUGH vec3( 0.86, 1.0, 0.26 )
#define LEAF_OWN 0.42
vec3 leafSun( vec3 leafN, vec3 crownN, vec3 L, vec3 Vv ) {
	float nl = dot( leafN, L ), crown = dot( crownN, L );
	// The crown's far side is in the shade of its near one.
	float occ = mix( 0.2, 1.0, smoothstep( -0.45, 0.55, crown ) );
	// A leaf seen from the side the sun is on reflects it; seen from behind it glows with what comes through, yellow-green.
	vec3 leaf = vec3( max( nl, 0.0 ) ) + max( - nl, 0.0 ) * LEAF_THROUGH;
	return mix( vec3( max( crown * 0.7 + 0.3, 0.0 ) ), leaf * 2.0, LEAF_OWN ) * occ * 1.45;
}`;
/** The same for a far stand-in, which has no leaves: the mean over leaves turned every way. */
const FAR_LIGHT = `
#define LEAF_THROUGH vec3( 0.86, 1.0, 0.26 )
#define LEAF_OWN 0.42
vec3 farSun( vec3 crownN, vec3 L, vec3 Vv ) {
	float crown = dot( crownN, L ), toSun = dot( Vv, L );
	float occ = mix( 0.2, 1.0, smoothstep( -0.45, 0.55, crown ) );
	vec3 leaf = mix( LEAF_THROUGH, vec3( 1.0 ), smoothstep( -0.6, 0.6, toSun ) ) * 0.5;
	return mix( vec3( max( crown * 0.7 + 0.3, 0.0 ) ), leaf * 2.0, LEAF_OWN ) * occ * 1.45;
}`;
/**
 * The light a crown's shaded side still gets (sky and the sunlit ground under it), as a share of the sun's (B274):
 * 0.13 left the inside and the far side of a crown near black against a bright sky (base2 day-plaza (28,28,22)); in a
 * photograph the shaded side of a camphor or plane is a dark green, a fifth of the lit side. `?rleaffill`; `?rcrown=0` as before.
 */
const LEAF_FILL_K = (() => { const p = new URLSearchParams(typeof location === 'undefined' ? '' : location.search); return p.has('rleaffill') ? Number(p.get('rleaffill')) : p.get('rcrown') === '0' ? 0.13 : 0.26; })();
const LEAF_FILL = `directionalLights[ 0 ].color * RECIPROCAL_PI * ${LEAF_FILL_K.toFixed(3)}`;
/**
 * GLSL: looking towards the sun, a crown's thin edge glows with the light through it (the shadow map has the whole
 * near side in the far side's shade, so this is not the sun's light but added). `crownN`, `Vv` as above.
 */
const LEAF_GLOW = (crownN: string, Vv: string) => `directionalLights[ 0 ].color * RECIPROCAL_PI * LEAF_THROUGH * pow( max( dot( directionalLights[ 0 ].direction, - ${Vv} ), 0.0 ), 1.5 ) * ( 0.12 + 0.88 * pow( 1.0 - abs( dot( ${crownN}, ${Vv} ) ), 2.0 ) ) * 0.9`;

/** The stand-ins' material lit as the new leaves are (props.ts calls it in the material's onBeforeCompile), so a crown keeps its light and dark sides at the switch. */
export function realFarShade(shader: { fragmentShader: string }): void {
  if (!REAL_TREES) return;
  shader.fragmentShader = unrollLights(shader.fragmentShader)
    .replace('#include <common>', `#include <common>${FAR_LIGHT}`)
    .replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		{
			directLight.color *= farSun( geometryNormal, directLight.direction, normalize( vViewPosition ) );
			directLight.direction = geometryNormal;
			// (Here, not after the colour: the stand-ins are flat-shaded and have no normal before the lights.)
			if ( UNROLLED_LOOP_INDEX == 0 ) totalEmissiveRadiance += material.diffuseColor * ( ${LEAF_FILL} + ${LEAF_GLOW('geometryNormal', 'normalize( vViewPosition )')} );
		}`);
}

/** The shadow pass drops the leaves where its noise is under this (about two in five of them). */
const SUN_HOLES = 0.46;
/** Metres towards the sun a leaf looks for its shadow from. */
const LEAF_PUSH = 1.0;
let material: THREE.MeshLambertMaterial | null = null;
/**
 * The wood in scanned bark (world/realScans.ts): the plane's flaking patches (bark_platanus) or the furrowed
 * grey-brown of every other tree (japanese_camphor_bark), wrapped once round the stem and run TILE (1.3 m) up it,
 * as tube() lays it. On a limed trunk the wash is off-white with the furrows under it showing through; its top edge
 * (1.35 m, a hand's width up or down round the trunk) is frayed, the wash worn through to the bark near that edge,
 * and splashed grey at the foot.
 */
const BARK_SCAN = `
      if ( isLeaf < 0.5 ) {
        vec2 barkAt = vBark.xy;
        float barkKind = floor( vBark.z + 0.5 );
        vec3 camphorS = texture2D( uScanCamphor, barkAt * vec2( 1.0, ${(TILE / SCAN.barkCamphor.m).toFixed(3)} ) ).rgb * 2.0;
        vec3 bark = vec3( 0.205, 0.180, 0.150 ) * camphorS;
        if ( barkKind == 0.0 || barkKind == 3.0 ) bark = vec3( 0.215, 0.192, 0.160 ) * texture2D( uScanPlane, barkAt * vec2( 1.0, ${(TILE / SCAN.barkPlane.m).toFixed(3)} ) ).rgb * 2.0;
        if ( barkKind > 1.5 ) {
          float furrow = dot( camphorS, vec3( 0.333 ) );
          float round = barkAt.x * 6.2832;
          float limeTop = 1.3 + 0.035 * sin( round * 2.0 + 1.3 ) + 0.02 * sin( round * 5.0 + 0.4 ) + ( furrow - 1.0 ) * 0.04;
          // Worn: through to the bark in the furrows near the top edge, less so lower down.
          float worn = smoothstep( limeTop - 0.12, limeTop, vTreeY ) * 0.5 + 0.1;
          float limed = step( vTreeY, limeTop ) * smoothstep( worn * 0.85, worn * 0.85 + 0.12, furrow * 0.62 );
          vec3 lime = vec3( 0.52, 0.51, 0.47 ) * mix( 1.0, furrow, 0.5 ) * mix( vec3( 1.0 ), camphorS, 0.15 );
          // Rain splash and dust at the foot.
          lime *= mix( vec3( 0.62, 0.58, 0.52 ), vec3( 1.0 ), smoothstep( 0.0, 0.4, vTreeY + ( furrow - 1.0 ) * 0.1 ) );
          bark = mix( bark, lime, limed );
        }
        // (Lighting round, B192: the foot of the trunk in the ground's own shade, the last hand's width darkest.)
        diffuseColor.rgb = bark * mix( 0.5, 1.0, smoothstep( 0.0, 0.32, vTreeY ) );
      }`;

/**
 * The new trees' one material: the leaf atlas cut out by alpha (to coverage on the multisampled tiers; the cut a
 * pixel wide, kept from thinning away with distance, and a card seen edge-on fades out instead of showing as a
 * streak), the wind and the lamps' light as on the old leaves (props.ts leafMaterial; `time` its clock, `lamp` its
 * share of the lamps), each leaf lit by its own normal from the atlas's normal picture turned into the card's plane
 * (LEAF_LIGHT), the sky's light by the crown's.
 */
export function realTreeMaterial(anisotropy: number, time: { value: number }, lamp: number): THREE.MeshLambertMaterial {
  if (material) return material;
  made = { anisotropy, time, lamp };
  material = leafCards(anisotropy, time, lamp, 'real-trees', 0);
  return material;
}
/** What realTreeMaterial was first asked for (props.ts): the hedges' material takes the same clock and textures. */
let made: { anisotropy: number; time: { value: number }; lamp: number } | null = null;
let hedgeMaterial: THREE.MeshLambertMaterial | null = null;
/**
 * The same material for the hedges' and flower boxes' leaves (world/realGreens.ts), which in the sun are `gain` times
 * lighter than a crown's (a clipped top open to it): the gain is on the sun's light alone, not on the sky's or the
 * lamps', so in shade and after dark they are as the trees beside them.
 */
export function realHedgeMaterial(gain: number, albedo: number): THREE.MeshLambertMaterial {
  if (!hedgeMaterial) {
    const m = made ?? { anisotropy: 1, time: { value: 0 }, lamp: 0 };
    // (`albedo`: how much lighter its cards are coloured than a crown's, which the sky's light in shade takes whole;
    // the sun's and the lamps' are brought back by as much.)
    hedgeFill = 0.28 / albedo;
    hedgeMaterial = leafCards(m.anisotropy, m.time, m.lamp / albedo, 'real-hedges', gain / albedo);
  }
  return hedgeMaterial;
}
/**
 * Metres towards the sun a hedge's leaf looks for its shadow from: past the hedge itself (the widest are two metres
 * and a half), so its own far side is not in its shadow and keeps the light scattered through it, while a
 * building's or a tree's shadow still falls on it.
 */
const HEDGE_PUSH = 2.6;
let hedgeFill = 0.28;
let leafMaps: [THREE.Texture, THREE.Texture] | null = null;
function leafCards(anisotropy: number, time: { value: number }, lamp: number, key: string, hedge: number): THREE.MeshLambertMaterial {
  if (!leafMaps) {
    const loader = new THREE.TextureLoader(), base = `${import.meta.env.BASE_URL}textures/scans/`;
    const picture = loader.load(`${base}tree-leaves.webp`);
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = anisotropy;
    const normalPicture = loader.load(`${base}tree-leaves-n.webp`);
    normalPicture.colorSpace = THREE.NoColorSpace;
    normalPicture.anisotropy = Math.min(4, anisotropy);
    leafMaps = [picture, normalPicture];
  }
  const [map, normals] = leafMaps;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, map, alphaTest: 0.55, alphaToCoverage: PBR, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uLeafN = { value: normals };
    if (SCANS) {
      shader.uniforms.uScanPlane = scan('barkPlane', anisotropy);
      shader.uniforms.uScanCamphor = scan('barkCamphor', anisotropy);
    }
    withLampLight(shader, 0.9, lamp);
    Object.assign(shader.uniforms, windUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nattribute vec3 bark;\nvarying vec3 vBark;\nvarying float vTreeY;${WIND_GLSL}${WIND_SWAY(TREE_SWAY_REACH)}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vBark = bark;
      vTreeY = position.y;
      ${TREE_WIND_GLSL}
      else {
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
      }`)
      // A leaf looks for its shadow LEAF_PUSH metres nearer the sun than it is: the shadow map would have every
      // leaf behind the crown's first layer in the dark, and a crown is not a solid (the sun gets a way in between
      // the leaves); what is further off than that (the crown's far side, a building) shades it as before.
      .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        if ( bark.z < -0.5 ) {
          for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
            mat4 toShadow = directionalShadowMatrix[ i ];
            vDirectionalShadowCoord[ i ].z -= ${(hedge ? HEDGE_PUSH : LEAF_PUSH).toFixed(2)} * length( vec3( toShadow[ 0 ][ 2 ], toShadow[ 1 ][ 2 ], toShadow[ 2 ][ 2 ] ) );
          }
        }
      #endif`);
    shader.fragmentShader = unrollLights(shader.fragmentShader)
      .replace('#include <common>', `#include <common>
uniform sampler2D uLeafN;
uniform sampler2D uScanPlane;
uniform sampler2D uScanCamphor;
varying vec3 vBark;
varying float vTreeY;${LEAF_LIGHT}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float isLeaf = step( vBark.z, -0.5 );
      vec3 leafView = normalize( vViewPosition );
      vec3 leafN = leafView;
      ${SCANS ? BARK_SCAN : ''}
      {
        // The card's own plane from the screen's derivatives: its tangents along the atlas's u and v, and its face.
        vec3 dpx = - dFdx( vViewPosition ), dpy = - dFdy( vViewPosition );
        vec2 dux = dFdx( vMapUv ), duy = dFdy( vMapUv );
        float det = dux.x * duy.y - duy.x * dux.y;
        vec3 tanU = ( dpx * duy.y - dpy * dux.y ) * sign( det ), tanV = ( dpy * dux.x - dpx * duy.x ) * sign( det );
        vec3 face = cross( dpx, dpy );
        float faceLen = length( face );
        if ( isLeaf > 0.5 && faceLen > 0.0 && dot( tanU, tanU ) > 0.0 && dot( tanV, tanV ) > 0.0 ) {
          tanU = normalize( tanU ); tanV = normalize( tanV );
          vec3 front = normalize( cross( tanU, tanV ) );
          vec3 tn = texture2D( uLeafN, vMapUv ).xyz * 2.0 - 1.0;
          leafN = normalize( tanU * tn.x + tanV * tn.y + front * max( tn.z, 0.2 ) );
          // (Seen from the card's back, the leaves' far faces.)
          if ( dot( front, leafView ) < 0.0 ) leafN = - leafN;
        }
        float facing = faceLen > 0.0 ? abs( dot( face / faceLen, leafView ) ) : 1.0;
        // Smaller on screen, the mip's averaged alpha would thin the crown away: lifted with the mip level, and
        // the cut kept a pixel wide. A card seen edge-on goes.
        vec2 texel = vMapUv * 2048.0;
        float lod = max( 0.0, 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ) );
        float a = diffuseColor.a * ( 1.0 + 0.16 * lod ) * smoothstep( 0.18, 0.55, facing );
        #ifdef ALPHA_TO_COVERAGE
          a = clamp( ( a - 0.4 ) / max( fwidth( a ), 0.0001 ) + 0.5, 0.0, 1.0 );
        #else
          a = step( 0.4, a );
        #endif
        diffuseColor.a = mix( 1.0, a, isLeaf );
      }`)
      .replace('#include <alphatest_fragment>', 'if ( diffuseColor.a < 0.02 ) discard;')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
	vec3 crownN = normalize( vNormal );
	// (The sky and the ground light a leaf by the crown's side it is on and a little by its own tilt.)
	normal = normalize( mix( crownN, mix( crownN, leafN, 0.4 ), isLeaf ) );`)
      .replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		if ( isLeaf > 0.5 ) {
			vec3 leafLit = leafSun( leafN, crownN, directLight.direction, leafView );
			// A glint off the leaves turned just so.
			float glint = pow( max( dot( leafN, normalize( directLight.direction + leafView ) ), 0.0 ), 40.0 ) * step( 0.0, dot( leafN, directLight.direction ) );
			leafLit += glint * 0.05 / max( material.diffuseColor, vec3( 0.02 ) ) * smoothstep( -0.6, 0.4, dot( crownN, directLight.direction ) );
			${hedge ? `// (A hedge, world/realGreens.ts: the sun on it stronger by its gain, and the light scattered among the leaves and
			// through its edge counted with the sun's, so a hedge in a building's or a tree's shadow has none of them.)
			leafLit = leafLit * ${hedge.toFixed(2)} + vec3( 0.8, 1.0, 0.6 ) * ${hedgeFill.toFixed(3)} + LEAF_THROUGH * ${(hedgeFill / 0.28).toFixed(3)} * pow( max( dot( directLight.direction, - leafView ), 0.0 ), 1.5 ) * ( 0.12 + 0.88 * pow( 1.0 - abs( dot( crownN, leafView ) ), 2.0 ) ) * 0.9;` : ''}
			directLight.color *= leafLit;
			directLight.direction = geometryNormal;
		}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        // The atlas's leaves are the dark olive of a crown in the shade; in the light a leaf is lighter and yellower
        // (the reference frames' crowns: half of a crown about (65, 60, 42), its sunlit patches (140, 135, 100)).
        float leafGreen = smoothstep( 0.0, 0.06, diffuseColor.g - diffuseColor.r );
        diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 1.25, 1.3, 1.5 ), vec3( 2.5, 1.72, 2.1 ), leafGreen ), isLeaf );
      }
      #if NUM_DIR_LIGHTS > 0
        // The sun scattered about inside a crown from leaf to leaf: its shaded side is dark, not black.
        ${hedge ? '' : `totalEmissiveRadiance += isLeaf * diffuseColor.rgb * ( vec3( 0.9, 1.0, 0.5 ) * ${LEAF_FILL} + ${LEAF_GLOW('normalize( vNormal )', 'leafView')} );`}
      #endif`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

let depth: THREE.MeshDepthMaterial | null = null;
/**
 * What the new trees give the shadow pass (props.ts sets it as their meshes' customDepthMaterial). Left to itself
 * the pass cuts the cards by the atlas's alpha, which that far off is a mip's mean: three layers of cards make a
 * solid blot on the ground. Here the leaves are cut by the atlas and then a good third of them dropped by a noise
 * over the plane square to the sun (world space, so the holes go right through the crown along the light and stay
 * put when the camera moves): flecks of sun on the ground under a tree and on the leaves inside it. The wood stays.
 */
export function realTreeDepth(): THREE.MeshDepthMaterial {
  if (depth) return depth;
  depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: realTreeMaterial(1, { value: 0 }, 0).map, alphaTest: 0.35, side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 bark;\nvarying vec3 vLeafSun;${WIND_GLSL}${WIND_SWAY(SHADOW_SWAY_REACH)}`)
      // (B273: the shadows sway with the crowns, ?rshsway=0 still; the near shadow map only (25 m round the eye, a
      // texel 2.4 cm), faded out by 22 m: in the far map a texel is as wide as the sway and the leaves' shadows would
      // only be cut anew every frame. The holes are reckoned from where the leaf stands still (preSway), or the
      // pattern of sun flecks would slide about inside the crown, as the user saw on 11-26.)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 preSway = transformed;
      ${SHADOW_SWAY ? TREE_WIND_GLSL : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 leafWorld = vec4( preSway, 1.0 );
        #ifdef USE_INSTANCING
          leafWorld = instanceMatrix * leafWorld;
        #endif
        leafWorld = modelMatrix * leafWorld;
        // (The shadow camera's right and up: the plane square to the sun, whatever the camera's place.)
        // (Measured from the tree's own foot, not the map's origin: the sun turns all day, and measured from the origin
        // the pattern of holes slid metres a second through every crown far from it, the shadows swimming on the ground
        // (the user, 11-26). From the foot it drifts a centimetre or two a second at the crown's edge, as the sun's own.)
        vec4 leafFoot = vec4( 0.0, 0.0, 0.0, 1.0 );
        #ifdef USE_INSTANCING
          leafFoot = instanceMatrix * leafFoot;
        #endif
        leafFoot = modelMatrix * leafFoot;
        vec3 leafRel = leafWorld.xyz - leafFoot.xyz;
        vec2 leafSeed = fract( leafFoot.xz * vec2( 0.137, 0.291 ) ) * 37.0;
        vLeafSun = vec3( dot( vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ), leafRel ) + leafSeed.x, dot( vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ), leafRel ) + leafSeed.y, bark.z );
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLeafSun;
float sunHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5453 ); }
float sunNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( sunHash( i ), sunHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( sunHash( i + vec2( 0.0, 1.0 ) ), sunHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}`)
      .replace('#include <alphatest_fragment>', `
      if ( vLeafSun.z < -0.5 ) {
        if ( diffuseColor.a < 0.35 ) discard;
        float holes = sunNoise( vLeafSun.xy * 2.6 ) * 0.6 + sunNoise( vLeafSun.xy * 6.5 + 7.0 ) * 0.4;
        if ( holes < ${SUN_HOLES.toFixed(2)} ) discard;
      }`);
  };
  depth.customProgramCacheKey = () => 'real-trees-depth';
  return depth;
}
