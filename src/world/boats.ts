import * as THREE from 'three';
import type { WorldData } from './types';
import { WATER_LEVEL, polyline, sampleAt, type Polyline, type Terrain } from './terrain';
import { DRIVING_CAB, FigureBatch, STANDING, randomLook, type Look, type Pose } from '../people/figures';
import { REAL_LAYERS } from './realLook';
import { BODY } from '../people/body';
import { CHARACTERS } from '../people/characters';

/** 平江河's boatwomen (characters.ts boatwoman, a straw 斗笠: B238). */
const BOATWOMAN = CHARACTERS.findIndex((c) => c.id === 'boatwoman');
import { pingjiangArchRoute } from './pingjiang';
import { WAKES } from './canals';
import { pjMooredHulls } from './pjMoorings';

// Canal boats: wooden boats with a black awning (乌篷船) moored along the
// banks, and a few rowed along the canals near the player, a boatman
// standing at the stern working the oar (摇橹).

const LENGTH = 7;
const BEAM = 1.7;
/** Hull bottom below the water line. */
const DRAFT = 0.25;
const MOVING = 7;
const RANGE = 260;

function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const geometry = g.index ? g.toNonIndexed() : g;
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** A 7 m boat, bow along local +z, keel at y = 0. */
function boatGeometry(): THREE.BufferGeometry {
  // Hull: pointed at both ends in plan, raised toward the bow and stern.
  const shape = new THREE.Shape();
  const h = LENGTH / 2, b = BEAM / 2;
  shape.moveTo(0, -h);
  shape.quadraticCurveTo(b * 1.1, -h * 0.55, b, 0);
  shape.quadraticCurveTo(b * 1.1, h * 0.55, 0, h);
  shape.quadraticCurveTo(-b * 1.1, h * 0.55, -b, 0);
  shape.quadraticCurveTo(-b * 1.1, -h * 0.55, 0, -h);
  // Plan in the shape's x/y, extruded up: shape y becomes the length along z.
  const hull = new THREE.ExtrudeGeometry(shape, { depth: 0.62, bevelEnabled: false, curveSegments: 3 }).rotateX(Math.PI / 2).translate(0, 0.62, 0);
  const deck = new THREE.BoxGeometry(BEAM * 0.8, 0.05, LENGTH * 0.62).translate(0, 0.6, 0);
  // Black awning (乌篷) over the middle, and a short one aft.
  // Half cylinders, arched over the deck.
  const awning = new THREE.CylinderGeometry(0.78, 0.78, 2.4, 6, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.62, 0.3);
  const awning2 = new THREE.CylinderGeometry(0.7, 0.7, 1.0, 5, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.62, -1.5);
  const rim = new THREE.BoxGeometry(BEAM * 0.9, 0.08, 0.08).translate(0, 0.66, 1.9);
  return merge([paint(hull, '#5e4632'), paint(deck, '#7a5c3e'), paint(awning, '#2b2825'), paint(awning2, '#34302c'), paint(rim, '#3a2c20')]);
}

/**
 * 平江河's tour boat (摇橹船; 一级清单第 12 项, pj_commons_13 _06 _36 _37 _12, B238): a varnished wooden hull, a cabin of
 * timber posts with low lattice-panelled sides open above, under a flat roof of weathered wood that overhangs a little,
 * red lanterns hung under its front edge, black tyres along the sides; the stern deck open, where the boatwoman stands
 * at the oar. Not the town's black-awninged 乌篷船 (判官 12-07: both read the old one as a 绍兴 boat). Its roof 1.43 m over
 * the water, under 平江河's slab bridges (1.74 m) and arches.
 */
const PJ_ROOF = 1.68;
/**
 * Three kinds, by place (判官 12-07 第 12 项: all one boat, flat-roofed and open; pj_commons_13 _36 _37): 0 the varnished
 * boat with a flat timber roof and low lattice sides open above; 1 an old dark one with a closed cabin, its windows a
 * row of lattice lights with arched heads, under a roof of woven matting (_36); 2 a light honey boat, its roof arched a
 * little, round-headed lattice between the posts under it (_13 right, _37). (B240.)
 */
export const PJ_BOAT_KINDS = 3;
function pingjiangBoatGeometry(kind = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const h = LENGTH / 2, b = BEAM / 2 + 0.05;
  // Fuller in plan than the 乌篷船, the bow and stern blunt.
  shape.moveTo(-b * 0.45, -h);
  shape.lineTo(b * 0.45, -h);
  shape.quadraticCurveTo(b * 1.05, -h * 0.75, b, -h * 0.2);
  shape.lineTo(b, h * 0.25);
  shape.quadraticCurveTo(b * 1.02, h * 0.8, b * 0.35, h);
  shape.lineTo(-b * 0.35, h);
  shape.quadraticCurveTo(-b * 1.02, h * 0.8, -b, h * 0.25);
  shape.lineTo(-b, -h * 0.2);
  shape.quadraticCurveTo(-b * 1.05, -h * 0.75, -b * 0.45, -h);
  const hull = new THREE.ExtrudeGeometry(shape, { depth: 0.62, bevelEnabled: false, curveSegments: 4 }).rotateX(Math.PI / 2).translate(0, 0.62, 0);
  const [WOOD, DARK, ROOF, PANEL, DECK] = [
    ['#8b5a2b', '#5a3a1f', '#a98a5c', '#7d5230', '#9a6a38'],
    ['#4a2c1d', '#2e1b12', '#b7ae99', '#5b3021', '#6e4a30'],
    ['#b07a3e', '#7a4f26', '#c29a62', '#a06a35', '#b98a52'],
  ][kind];
  const parts: THREE.BufferGeometry[] = [paint(hull, WOOD)];
  // Gunwale and the decks fore and aft.
  for (const x of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(0.09, 0.09, LENGTH * 0.82).translate(x * (b - 0.04), 0.66, 0), DARK));
  parts.push(paint(new THREE.BoxGeometry(b * 1.7, 0.04, 1.6).translate(0, 0.63, 2.55), DECK));
  parts.push(paint(new THREE.BoxGeometry(b * 1.6, 0.04, 1.5).translate(0, 0.63, -2.6), DECK));
  // The cabin: posts, low panelled sides with a rail, the roof.
  const z0 = -1.55, z1 = 1.65, px = b - 0.1, zl = z1 - z0, zm = (z0 + z1) / 2;
  for (const x of [-px, px]) {
    for (const z of [z0, zm, z1]) parts.push(paint(new THREE.BoxGeometry(0.07, PJ_ROOF - 0.62, 0.07).translate(x, (PJ_ROOF + 0.62) / 2, z), DARK));
    if (kind === 1) {
      // A closed cabin: boarded to 1.0 m, a row of lattice lights over it with arched heads, boards again to the roof.
      parts.push(paint(new THREE.BoxGeometry(0.05, 0.4, zl).translate(x, 0.82, zm), PANEL));
      parts.push(paint(new THREE.BoxGeometry(0.05, 0.16, zl).translate(x, PJ_ROOF - 0.08, zm), PANEL));
      const n = 5, wl = zl / n;
      for (let k = 0; k < n; k++) {
        const c = z0 + wl * (k + 0.5);
        // Dark glass behind, the lattice's bars over it, a little arched head of board.
        parts.push(paint(new THREE.BoxGeometry(0.02, 0.42, wl - 0.1).translate(x * 0.985, 1.23, c), '#1d1a17'));
        for (const dz of [-0.16, 0, 0.16]) parts.push(paint(new THREE.BoxGeometry(0.03, 0.42, 0.02).translate(x * 1.005, 1.23, c + dz * (wl / 0.62)), DARK));
        parts.push(paint(new THREE.BoxGeometry(0.03, 0.02, wl - 0.1).translate(x * 1.005, 1.23, c), DARK));
        for (const dz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(0.04, 0.1, (wl - 0.1) * 0.32).rotateX(dz * 0.5).translate(x * 1.0, 1.47, c + dz * (wl - 0.1) * 0.3), PANEL));
      }
      parts.push(paint(new THREE.BoxGeometry(0.07, 0.05, zl).translate(x, 1.0, zm), DARK));
    } else {
      parts.push(paint(new THREE.BoxGeometry(0.04, 0.34, zl).translate(x, 0.62 + 0.17, zm), PANEL));
      parts.push(paint(new THREE.BoxGeometry(0.07, 0.05, zl).translate(x, 0.98, zm), DARK));
      // Lattice over the panel: a few uprights and a cross bar (冰裂纹 read at a distance).
      for (let k = 1; k < 8; k++) parts.push(paint(new THREE.BoxGeometry(0.05, 0.3, 0.025).translate(x * 1.01, 0.79, z0 + (zl * k) / 8), DARK));
      // An arched rail under the roof between the posts; on the light boat round-headed lattice (a half ring per bay).
      parts.push(paint(new THREE.BoxGeometry(0.05, 0.06, zl).translate(x, PJ_ROOF - 0.14, zm), DARK));
      if (kind === 2) for (const c of [z0 + zl / 4, z0 + (3 * zl) / 4]) {
        const ring = new THREE.TorusGeometry(zl / 4 - 0.06, 0.025, 4, 12, Math.PI).rotateY(Math.PI / 2).translate(x, PJ_ROOF - 0.5, c);
        parts.push(paint(ring, DARK));
      }
    }
  }
  parts.push(paint(new THREE.BoxGeometry(2 * px, 0.05, 0.05).translate(0, PJ_ROOF - 0.14, z1), DARK));
  parts.push(paint(new THREE.BoxGeometry(2 * px, 0.05, 0.05).translate(0, PJ_ROOF - 0.14, z0), DARK));
  // A low back to the cabin aft, the seats along its sides.
  parts.push(paint(new THREE.BoxGeometry(2 * px, kind === 1 ? 1.0 : 0.42, 0.04).translate(0, kind === 1 ? 1.12 : 0.83, z0), PANEL));
  if (kind === 2) {
    // Roof arched a little across: four boards stepping down from the middle.
    for (const x of [-1, 1]) for (const [k, w] of [[0, 0.5], [1, 0.55]] as const) {
      const c = x * (0.25 + k * 0.52), tilt = -x * (0.08 + k * 0.22);
      parts.push(paint(new THREE.BoxGeometry(w, 0.05, zl + 0.4).rotateZ(tilt).translate(c, PJ_ROOF + 0.06 - k * 0.09, zm), ROOF));
    }
  } else {
    // Roof: two boards meeting a little high in the middle, over 0.12 m each way (the matting's a shade paler on the old boat).
    for (const x of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(px + 0.16, 0.05, zl + 0.4).rotateZ(-x * (kind === 1 ? 0.12 : 0.06)).translate(x * (px + 0.16) / 2, PJ_ROOF + 0.02, zm), ROOF));
    if (kind === 1) for (let k = -3; k <= 3; k++) parts.push(paint(new THREE.BoxGeometry(2 * px + 0.3, 0.02, 0.03).translate(0, PJ_ROOF + 0.07 - Math.abs(k) * 0.0, zm + (k * zl) / 7), '#8d856f'));
  }
  parts.push(paint(new THREE.BoxGeometry(0.1, 0.06, zl + 0.42).translate(0, PJ_ROOF + 0.06 + (kind === 2 ? 0.05 : kind === 1 ? 0.05 : 0), zm), DARK));
  // Red lanterns under the roof's front edge (and one aft).
  for (const [x, z] of [[-0.45, z1 - 0.12], [0.45, z1 - 0.12], [0, z0 + 0.12]]) {
    parts.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 6).translate(x, PJ_ROOF - 0.12, z), '#c9a23a'));
    parts.push(paint(new THREE.SphereGeometry(0.11, 8, 6).scale(1, 1.25, 1).translate(x, PJ_ROOF - 0.29, z), '#cf2a1e'));
    parts.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 6).translate(x, PJ_ROOF - 0.44, z), '#c9a23a'));
  }
  // Tyres hung along the sides as fenders.
  for (const x of [-1, 1]) for (const z of [-1.9, 0.1, 2.0]) parts.push(paint(new THREE.TorusGeometry(0.16, 0.05, 5, 10).rotateY(Math.PI / 2).translate(x * (b + 0.04), 0.42, z), '#1c1c1c'));
  return merge(parts);
}

/** Which kind a boat lying at (x, y) is: by place (B134). */
function pjKindAt(x: number, y: number): number {
  const v = Math.sin(Math.round(x * 2) * 12.9898 + Math.round(y * 2) * 78.233) * 43758.5453;
  return Math.floor((v - Math.floor(v)) * PJ_BOAT_KINDS);
}

/** Oar (橹): a long sweep over the stern, rotated per frame. */
function oarGeometry(): THREE.BufferGeometry {
  return merge([paint(new THREE.BoxGeometry(0.07, 0.07, 3.2).translate(0, 0, -1.6), '#6b5238'), paint(new THREE.BoxGeometry(0.03, 0.22, 0.9).translate(0, 0, -2.9), '#6b5238')]);
}

interface Mover {
  line: Polyline;
  s: number;
  dir: 1 | -1;
  speed: number;
  /** Sideways offset from the centreline (right of travel). */
  lane: number;
  look: Look;
  phase: number;
  x: number;
  y: number;
  heading: number;
}

/**
 * 平江河's rowed tourist boats (摇橹船, 用户 11-06, ISSUES B129): from the landing in the basin behind the visitor centre
 * by 白塔东路 down the river beside 平江路 to 干将路 and back, under the lanes' bridges; a boatwoman in blue-print cloth
 * standing on the stern working the oar, two to four visitors sitting under the black awning. A few more lie at the
 * landing, nose to tail. Slow (about 3 km/h), a long pause at each end before they turn round.
 */
interface Tour {
  route: Polyline;
  s: number;
  /** Speed along the route (m/s): taken up and let off slowly, a loaded wooden boat under one oar (CLAUDE.md 物理). */
  v: number;
  dir: 1 | -1;
  wait: number;
  look: Look;
  riders: { look: Look; x: number; z: number }[];
  phase: number;
  x: number;
  y: number;
  heading: number;
}
const TOUR = { boats: 3, speed: 0.8, wait: 25, moored: 5, accel: 0.08, bay: 10 };
const SEATED: Pose = { ...DRIVING_CAB, armL: -0.35, armR: -0.35, elbowL: -1.2, elbowR: -1.2, head: 0.1 };
/** Where the visitors sit under the awning (x across, z along: bow +z). */
const TOUR_SEATS: [number, number][] = [[-0.33, 0.9], [0.33, 0.9], [-0.33, -0.05], [0.33, -0.05]];

export class Boats {
  readonly group = new THREE.Group();
  private readonly lines: Polyline[] = [];
  private readonly movers: Mover[] = [];
  private readonly moving: THREE.InstancedMesh;
  private readonly oars: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly rower = new THREE.Matrix4();
  private readonly pose: Pose = { ...STANDING };
  private time = 0;
  private refill = 0;
  private readonly tours: Tour[] = [];
  /** 平江河's boats under way, one mesh per kind (B240); a tour's kind is its index's. */
  private readonly tourHulls: THREE.InstancedMesh[];
  /** 平江河's own boats lying at its landing and in the basin south of 白塔东路 (B238). */
  private readonly pjMoored: THREE.Matrix4[] = [];
  /** How many of them lie in the basin itself (not at the landing's edge): the log, and the checks (B239). */
  bayBoats = 0;
  private readonly tourOars: THREE.InstancedMesh;
  private readonly seat = new THREE.Matrix4();

  constructor(
    world: WorldData, private readonly terrain: Terrain, private readonly figures: FigureBatch, steps: { x: number; y: number; r: number }[] = [],
    /** Where no boat ties up (the station's quay and the ferry's landings, ISSUES B74). */
    keepOut: (x: number, y: number) => boolean = () => false,
  ) {
    this.group.name = 'boats';
    // Lambert, no highlight (art-style 定稿规则; ISSUES G11).
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const geometry = boatGeometry();
    // Wide enough canals, clear of the edges, carry the moving boats.
    for (const l of world.water.lines) if (l.w >= 6 && l.p.length >= 4) this.lines.push(polyline(l.p));

    // Moored boats: nose to tail along the banks here and there, clear of bridges.
    const moored: THREE.Matrix4[] = [];
    let seed = 1;
    const rand = () => {
      const x = Math.sin(seed++ * 12.9898) * 43758.5453;
      return x - Math.floor(x);
    };
    for (const r of terrain.banks) {
      if (r.underDeck || r.passable) continue;
      const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
      if (len < LENGTH + 1) continue;
      const ux = (r.bx - r.ax) / len, uy = (r.by - r.ay) / len;
      for (let s = LENGTH / 2 + 0.5; s < len - LENGTH / 2; s += 45) {
        if (rand() > 0.15) continue;
        const count = 1 + Math.floor(rand() * 2.2);
        for (let k = 0; k < count; k++) {
          const t = s + k * (LENGTH + 0.8);
          if (t > len - LENGTH / 2) break;
          const x = r.ax + ux * t + r.nx * (BEAM / 2 + 0.35), y = r.ay + uy * t + r.ny * (BEAM / 2 + 0.35);
          // Room left in the canal, and nothing (a deck) overhead.
          if (!terrain.inWater(x + r.nx * 2.5, y + r.ny * 2.5) || terrain.heightAt(x, y) !== WATER_LEVEL) continue;
          // Not over a flight of river steps (moored beside it, not on it).
          if (steps.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + LENGTH / 2)) continue;
          if (keepOut(x, y)) continue;
          const heading = Math.atan2(ux, -uy) + (rand() < 0.5 ? Math.PI : 0);
          this.e.set(0, heading, (rand() - 0.5) * 0.03);
          moored.push(new THREE.Matrix4().compose(this.p.set(x, WATER_LEVEL - DRAFT, -y), this.q.setFromEuler(this.e), this.one));
        }
      }
    }
    // 平江河's tourist boats on their way, spread along it; and the ones waiting at the landing.
    let k = 1;
    const rng = () => { const x = Math.sin(k++ * 78.233) * 43758.5453; return x - Math.floor(x); };
    const tmp = [0, 0, 0, 0];
    for (const t of world.rowBoats ?? []) {
      const route = polyline(pingjiangArchRoute(t.p, terrain));
      if (route.length < 20) continue;
      for (let i = 0; i < TOUR.boats; i++) {
        const s = route.length * (0.15 + (0.7 * i) / Math.max(1, TOUR.boats - 1));
        sampleAt(route, s, tmp);
        const n = 2 + Math.floor(rng() * 3);
        const riders = TOUR_SEATS.slice(0, n).map(([x, z]) => ({ look: randomLook(rng, 'walk'), x, z }));
        // (A boatwoman in blue print under a straw hat, pj_commons_13 _37: not the town's other rowers.)
        const look = BOATWOMAN >= 0 ? { type: BOATWOMAN, scale: 0.96 + rng() * 0.08 } : randomLook(rng, 'rower');
        this.tours.push({ route, s, v: TOUR.speed, dir: i % 2 ? -1 : 1, wait: 0, look, riders, phase: rng() * 6, x: tmp[0], y: tmp[1], heading: Math.atan2(tmp[2], -tmp[3]) });
      }
    }
    // Lying still at the landing, by its steps and in the basin: each by its whole outline, clear of banks and boats (B240).
    const still = pjMooredHulls(world, terrain, steps, rng);
    this.bayBoats = still.bay;
    for (const h of still.hulls) {
      this.e.set(0, Math.atan2(h.ux, -h.uy), (rng() - 0.5) * 0.03);
      this.pjMoored.push(new THREE.Matrix4().compose(this.p.set(h.x, WATER_LEVEL - DRAFT, -h.y), this.q.setFromEuler(this.e), this.one));
    }
    // In 800 m tiles, so frustum culling skips the ones out of view.
    const tiles = new Map<string, THREE.Matrix4[]>();
    const at = new THREE.Vector3();
    for (const m of moored) {
      at.setFromMatrixPosition(m);
      const key = `${Math.floor(at.x / 800)},${Math.floor(at.z / 800)}`;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key)!.push(m);
    }
    for (const list of tiles.values()) {
      const still = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((m, i) => still.setMatrixAt(i, m));
      still.receiveShadow = true;
      still.computeBoundingSphere();
      this.group.add(still);
    }

    // Hulls and oars move in separate instance matrices. Sample wear before either transform.
    const movingMaterial = REAL_LAYERS >= 2 && new URLSearchParams(location.search).get('rboatwear') !== '0'
      ? material.clone() : material;
    if (movingMaterial !== material) {
      movingMaterial.defines = { BOAT_LOCAL_WEAR: 1 };
      movingMaterial.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vBoatPosition;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoatPosition = position;');
      };
    }
    this.moving = new THREE.InstancedMesh(geometry, movingMaterial, MOVING);
    this.moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.moving.count = 0;
    this.moving.frustumCulled = false;
    this.moving.castShadow = true;
    this.oars = new THREE.InstancedMesh(oarGeometry(), movingMaterial, MOVING);
    this.oars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.oars.count = 0;
    this.oars.frustumCulled = false;
    this.group.add(this.moving, this.oars);

    const pjGeometries = Array.from({ length: PJ_BOAT_KINDS }, (_, k) => pingjiangBoatGeometry(k));
    for (let k = 0; k < PJ_BOAT_KINDS; k++) {
      const list = this.pjMoored.filter((m) => pjKindAt(m.elements[12], -m.elements[14]) === k);
      if (!list.length) continue;
      const still = new THREE.InstancedMesh(pjGeometries[k], material, list.length);
      list.forEach((m, i) => still.setMatrixAt(i, m));
      still.receiveShadow = still.castShadow = true;
      still.computeBoundingSphere();
      still.name = 'pingjiangMooredBoats';
      this.group.add(still);
    }
    this.tourHulls = pjGeometries.map((geo) => {
      const m = new THREE.InstancedMesh(geo, movingMaterial, Math.max(1, this.tours.length));
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      return m;
    });
    this.tourOars = new THREE.InstancedMesh(oarGeometry(), movingMaterial, Math.max(1, this.tours.length));
    this.tourOars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tourOars.count = 0;
    this.tourOars.frustumCulled = false;
    this.group.add(...this.tourHulls, this.tourOars);
    console.info(`[boats] ${moored.length} moored boats, ${this.lines.length} canals for boats under way, ${this.tours.length} tourist boats on 平江河, ${this.pjMoored.length} lying at its landing and basin (${this.bayBoats} alongside its banks)`);
  }

  /**
   * Puts 平江河's first tour boat under way at the point of its route nearest (x, y), heading away from (fromX, fromY), so
   * a still taken a few seconds later shows it just past there with the boatwoman at the oar (shot.mjs, names with
   * "rower": the judges' close look at 一级清单第 12 项, B240). Not used by the game itself.
   */
  showTourAt(x: number, y: number, fromX = x, fromY = y): void {
    const b = this.tours[0];
    if (!b) return;
    const tmp = [0, 0, 0, 0];
    let best = 0, bd = Infinity;
    for (let s = 0; s <= b.route.length; s += 0.5) { sampleAt(b.route, s, tmp); const d = Math.hypot(tmp[0] - x, tmp[1] - y); if (d < bd) { bd = d; best = s; } }
    // Heading away from the camera (stern and boatwoman toward it), from the point looked at.
    sampleAt(b.route, best, tmp);
    b.dir = tmp[2] * (x - fromX) + tmp[3] * (y - fromY) >= 0 ? 1 : -1;
    b.s = best;
    b.wait = 0;
    b.v = TOUR.speed;
    b.x = tmp[0]; b.y = tmp[1]; b.heading = Math.atan2(tmp[2] * b.dir, -tmp[3] * b.dir);
  }

  /** Where the rowed boats under way are (the ferry gives way to them). */
  positions(): { x: number; y: number }[] {
    return this.movers;
  }

  /** Clears the boats under way (after a teleport) so they refill around the new spot. */
  reset(): void {
    this.movers.length = 0;
  }

  private spawn(px: number, py: number): void {
    const tmp = [0, 0, 0, 0];
    for (let attempt = 0; attempt < 12; attempt++) {
      const line = this.lines[Math.floor(Math.random() * this.lines.length)];
      if (!line) return;
      const s = Math.random() * line.length;
      sampleAt(line, s, tmp);
      if (Math.hypot(tmp[0] - px, tmp[1] - py) > RANGE) continue;
      if (this.movers.some((m) => m.line === line && Math.abs(m.s - s) < 30)) continue;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      this.movers.push({ line, s, dir, speed: 0.9 + Math.random() * 0.6, lane: 1 + Math.random() * 0.6, look: randomLook(Math.random, 'rower'), phase: Math.random() * 6, x: tmp[0], y: tmp[1], heading: 0 });
      return;
    }
  }

  update(dt: number, px: number, py: number): void {
    this.time += dt;
    this.refill -= dt;
    if (this.refill <= 0 && this.movers.length < MOVING) {
      this.refill = 0.5;
      this.spawn(px, py);
    }
    const tmp = [0, 0, 0, 0];
    let n = 0;
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const b = this.movers[i];
      b.s += b.speed * b.dir * dt;
      if (b.s < 2 || b.s > b.line.length - 2) {
        b.dir = -b.dir as 1 | -1;
        b.s = Math.min(Math.max(b.s, 2), b.line.length - 2);
      }
      sampleAt(b.line, b.s, tmp);
      const tx = tmp[2] * b.dir, ty = tmp[3] * b.dir;
      // Keep right of the canal's centreline; stay in the water.
      let x = tmp[0] + ty * b.lane, y = tmp[1] - tx * b.lane;
      if (!this.terrain.inWater(x, y)) { x = tmp[0]; y = tmp[1]; }
      const want = Math.atan2(tx, -ty);
      let dh = want - b.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      b.heading += dh * Math.min(1, dt * 1.5);
      b.x += (x - b.x) * Math.min(1, dt * 2);
      b.y += (y - b.y) * Math.min(1, dt * 2);
      if (Math.hypot(b.x - px, b.y - py) > RANGE + 60) {
        this.movers.splice(i, 1);
        continue;
      }
      // Bobbing and a slight roll with each stroke of the oar.
      b.phase += dt * 1.6;
      const stroke = Math.sin(b.phase);
      this.e.set(Math.sin(this.time * 1.3 + i) * 0.01, b.heading, stroke * 0.02);
      this.m.compose(this.p.set(b.x, WATER_LEVEL - DRAFT + Math.sin(this.time * 1.7 + i) * 0.03, -b.y), this.q.setFromEuler(this.e), this.one);
      this.moving.setMatrixAt(n, this.m);
      // The boatman stands on the stern, working the oar over the side.
      this.rower.multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(Math.PI / 2 + stroke * 0.3).setPosition(0.15, 0.62, -2.55));
      this.pose.armL = this.pose.armR = -0.9 + stroke * 0.35;
      this.pose.tilt = 0.15 + stroke * 0.1;
      this.figures.add(this.rower, b.look, this.pose);
      this.oars.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(0.35 + stroke * 0.35).setPosition(0.3, 0.95, -2.9).multiply(new THREE.Matrix4().makeRotationX(-0.28))));
      n++;
    }
    this.moving.count = this.oars.count = n;
    this.moving.instanceMatrix.needsUpdate = true;
    this.oars.instanceMatrix.needsUpdate = true;
    this.updateTours(dt, px, py, tmp);
    this.writeWakes(px, py);
  }

  /** The nearest boats under way, for their wakes on the water (canals.ts WAKES, ISSUES B271 ⑫). */
  private writeWakes(px: number, py: number): void {
    const near: [number, number, number, number, number][] = [];
    for (const b of this.movers) near.push([Math.hypot(b.x - px, b.y - py), b.x, b.y, b.heading, b.speed]);
    for (const b of this.tours) if (b.v > 0.05) near.push([Math.hypot(b.x - px, b.y - py), b.x, b.y, b.heading, b.v]);
    near.sort((a, b) => a[0] - b[0]);
    WAKES.value.forEach((w, i) => {
      const b = near[i];
      if (b && b[0] < 180) w.set(b[1], b[2], b[3], b[4]);
      else w.set(0, 0, 0, 0);
    });
  }

  /** 平江河's tourist boats: along their way at a walking pace, a pause at each end, turning slowly round (B129). */
  private updateTours(dt: number, px: number, py: number, tmp: number[]): void {
    let n = 0;
    const kn = new Array<number>(PJ_BOAT_KINDS).fill(0);
    this.tours.forEach((b, i) => {
      const L = b.route.length;
      if (b.wait > 0) { b.wait -= dt; b.v = 0; }
      else {
        // Taken up slowly from rest, let off to come to a stop at the end (v² = 2·a·d).
        const ahead = b.dir > 0 ? L - b.s : b.s;
        const want = Math.min(TOUR.speed, Math.sqrt(2 * TOUR.accel * Math.max(ahead, 0)) + 0.02);
        b.v += Math.min(Math.max(want - b.v, -TOUR.accel * 2 * dt), TOUR.accel * dt);
        b.s += b.v * b.dir * dt;
        if (b.s <= 0 || b.s >= L) { b.s = Math.min(Math.max(b.s, 0), L); b.dir = -b.dir as 1 | -1; b.wait = TOUR.wait; b.v = 0; }
      }
      sampleAt(b.route, b.s, tmp);
      const tx = tmp[2] * b.dir, ty = tmp[3] * b.dir;
      // A little right of the middle (they keep right as they pass one another); on the water.
      let x = tmp[0] + ty * 0.7, y = tmp[1] - tx * 0.7;
      if (!this.terrain.inWater(x, y)) { x = tmp[0]; y = tmp[1]; }
      let dh = Math.atan2(tx, -ty) - b.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      // (Turning round at the ends is slow: the boat swings about under the oar.)
      b.heading += dh * Math.min(1, dt * (b.wait > 0 ? 0.25 : 1.0));
      b.x += (x - b.x) * Math.min(1, dt * 1.5);
      b.y += (y - b.y) * Math.min(1, dt * 1.5);
      if (Math.hypot(b.x - px, b.y - py) > RANGE + 60) return;
      b.phase += dt * (b.wait > 0 ? 0.4 : 1.4);
      const stroke = Math.sin(b.phase);
      this.e.set(Math.sin(this.time * 1.1 + i) * 0.008, b.heading, stroke * 0.015);
      this.m.compose(this.p.set(b.x, WATER_LEVEL - DRAFT + Math.sin(this.time * 1.5 + i) * 0.025, -b.y), this.q.setFromEuler(this.e), this.one);
      const hk = this.tourHulls[i % PJ_BOAT_KINDS];
      hk.setMatrixAt(kn[i % PJ_BOAT_KINDS]++, this.m);
      // The boatwoman on the stern at the oar; under a bridge she bends low.
      const low = this.terrain.deckAt(b.x, b.y) ? 0.5 : 0;
      this.rower.multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(Math.PI / 2 + stroke * 0.3).setPosition(0.15, 0.62 - low, -2.55));
      this.pose.armL = this.pose.armR = -0.9 + stroke * 0.35;
      this.pose.tilt = 0.15 + stroke * 0.1 + low;
      this.figures.add(this.rower, b.look, this.pose);
      // (摇橹: the blade sculls from side to side under the water, the loom rolling over at each end of the stroke.)
      this.tourOars.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(this.m, new THREE.Matrix4().makeRotationY(stroke * 0.3).setPosition(0.1, 1.0 - low, -2.25).multiply(new THREE.Matrix4().makeRotationX(-0.38)).multiply(new THREE.Matrix4().makeRotationZ(Math.cos(b.phase) * 0.5))));
      // The visitors on low benches in the hull's well, under the awning (its arch is 1.33 m up over them: sat on the
      // deck's height their heads and shoulders came up through it, 盲看 b234 img28, ISSUES B235).
      for (const r of b.riders) {
        this.seat.makeTranslation(r.x, 0.42 - BODY.hipY, r.z);
        this.figures.add(this.seat.premultiply(this.m), r.look, SEATED);
      }
      n++;
    });
    this.tourOars.count = n;
    this.tourHulls.forEach((m, k) => { m.count = kn[k]; m.instanceMatrix.needsUpdate = true; });
    this.tourOars.instanceMatrix.needsUpdate = true;
  }
}
