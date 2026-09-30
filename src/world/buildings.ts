import * as THREE from 'three';
import { BuildingStyle, Front, RoofKind, type BuildingData, type WorldData } from './types';
import { MeshBuilder, addFlatPolygon, v3, type Surface } from './meshBuilder';
import { FACADE_COLS, FACADE_LAYOUT, FACADE_ROWS, Facade, createFacadeAtlas, facadeLayoutUniform } from './facadeAtlas';
import { WATER_LEVEL } from './terrain';

// Textured surfaces use near-white vertex colours as a tint over the atlas;
// untextured ones (pagodas, flat roofs) use real colours.
const TINT = {
  plaster: ['#ffffff', '#f7f5f0', '#fbfaf6', '#f2efe8'].map((c) => new THREE.Color(c)),
  // Walk-up tile colours: beige, grey, pale pink, pale blue, cream.
  tile: ['#f2e6d2', '#e4e4e2', '#f0dcd4', '#dde5ec', '#f5edd8', '#e9e1d3'].map((c) => new THREE.Color(c)),
  roof: ['#ffffff', '#e8e8e8', '#f4f4f4'].map((c) => new THREE.Color(c)),
  neutral: new THREE.Color('#ffffff'),
};
const COLOR = {
  concreteRoof: new THREE.Color('#9d9b96'),
  parapet: new THREE.Color('#c3beb3'),
  housing: new THREE.Color('#d6d1c6'),
  panel: new THREE.Color('#2c3a4c'),
  tank: new THREE.Color('#d9dcdf'),
  coping: new THREE.Color('#3f4349'),
  ridge: new THREE.Color('#2c2f34'),
  pagodaBody: new THREE.Color('#d2c2a2'),
  pagodaEave: new THREE.Color('#3b3632'),
  pagodaBase: new THREE.Color('#8f8a80'),
  spire: new THREE.Color('#5c4b30'),
  plinth: new THREE.Color('#8e8a80'),
};

const UP = new THREE.Vector3(0, 1, 0);
const COPING = 0.45;

function pick<T>(list: T[], i: number): T {
  return list[((i * 2654435761) >>> 0) % list.length];
}

function wallKind(style: number, front: number, long: boolean): number {
  switch (style) {
    case BuildingStyle.Traditional:
      return front === Front.Shop ? Facade.TradShop : front === Front.Street ? Facade.TradHouse : Facade.TradSide;
    case BuildingStyle.Modern:
      return front === Front.Shop ? Facade.ResidentialShop : Facade.Residential;
    case BuildingStyle.Commercial:
      return Facade.Commercial;
    case BuildingStyle.Temple:
      // Halls show their lattice doors on the long sides.
      return front || long ? Facade.TempleFront : Facade.TempleSide;
    default:
      return Facade.None;
  }
}

function addWall(builder: MeshBuilder, ax: number, ay: number, bx: number, by: number, y0: number, y1: number, color: THREE.Color, kind: number, seed: number): void {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-3) return;
  // Outward normal: rings are CCW (outer) / CW (holes), so it is to the right of the edge.
  const out = v3(by - ay, -(bx - ax)).normalize();
  let surface: Surface | undefined;
  if (kind) {
    // Whole bays only, so windows never get cut at corners. From outside, a is on the left.
    const bays = Math.max(1, Math.round(len / FACADE_LAYOUT[kind].bay));
    surface = { kind, seed, uv: [[0, y0], [bays, y0], [bays, y1], [0, y1]] };
  }
  builder.quad(v3(ax, ay, y0), v3(bx, by, y0), v3(bx, by, y1), v3(ax, ay, y1), color, out, surface);
}

function addRing(builder: MeshBuilder, ring: number[], y0: number, y1: number, color: THREE.Color, kindOf: (edge: number, len: number) => number, seed: number): void {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
    addWall(builder, ax, ay, bx, by, y0, y1, color, kindOf(i, Math.hypot(bx - ax, by - ay)), seed);
  }
}

/** Box along the roof ridge (正脊), its ends swept up into points (the local 甘蔗脊 / 哺鸡脊 ends). */
function addRidge(builder: MeshBuilder, P: (u: number, v: number, y: number) => THREE.Vector3, half: number, y: number, axisV: THREE.Vector3): void {
  if (half <= 0.2) return;
  const w = 0.16, h = 0.32;
  const a = P(-half, -w, y), b = P(half, -w, y), c = P(half, w, y), d = P(-half, w, y);
  const at = P(-half, -w, y + h), bt = P(half, -w, y + h), ct = P(half, w, y + h), dt = P(-half, w, y + h);
  builder.quad(at, bt, ct, dt, COLOR.ridge, UP);
  builder.quad(a, b, bt, at, COLOR.ridge, axisV.clone().negate());
  builder.quad(d, c, ct, dt, COLOR.ridge, axisV);
  const lift = Math.min(0.75, 0.25 + half * 0.05);
  for (const sg of [1, -1]) builder.tri(P(sg * half, 0, y), P(sg * (half + 0.45), 0, y + h + lift), P(sg * (half - 0.35), 0, y + h), COLOR.ridge, axisV);
}

/** Area-weighted centroid of a ring, and whether it lies inside it. */
function centroid(ring: number[]): [number, number, boolean] {
  let a = 0, cx = 0, cy = 0;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const f = ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
    a += f;
    cx += (ring[j * 2] + ring[i * 2]) * f;
    cy += (ring[j * 2 + 1] + ring[i * 2 + 1]) * f;
  }
  if (Math.abs(a) < 1e-6) return [ring[0], ring[1], false];
  cx /= 3 * a;
  cy /= 3 * a;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2], yi = ring[i * 2 + 1], xj = ring[j * 2], yj = ring[j * 2 + 1];
    if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return [cx, cy, inside];
}

/** Box standing on a roof: centre (x, y), long side along angle `ang`. */
function addRoofBox(builder: MeshBuilder, x: number, y: number, ang: number, hl: number, hw: number, y0: number, y1: number, color: THREE.Color): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u: number, v: number, h: number) => v3(x + u * c - v * s, y + u * s + v * c, h);
  const corners: [number, number][] = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
  for (let i = 0; i < 4; i++) {
    const [u0, v0] = corners[i], [u1, v1] = corners[(i + 1) % 4];
    builder.quad(P(u0, v0, y0), P(u1, v1, y0), P(u1, v1, y1), P(u0, v0, y1), color, v3((u0 + u1) * c - (v0 + v1) * s, (u0 + u1) * s + (v0 + v1) * c));
  }
  builder.quad(P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), P(-hl, hw, y1), color, UP);
}

/**
 * The clutter on a flat concrete roof: a parapet round the edge, the stair
 * and lift housing, and on walk-up flats a row of solar water heaters (太阳能
 * 热水器) tilted to the south.
 */
function addRoofTop(builder: MeshBuilder, b: BuildingData, index: number): void {
  addRing(builder, b.p, b.h, b.h + 0.9, COLOR.parapet, () => Facade.None, 0);
  const [cx, cy, inside] = centroid(b.p);
  if (!inside) return;
  // Orientation and size from the longest wall.
  let longest = 0, ang = 0, area = 0;
  const n = b.p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const dx = b.p[i * 2] - b.p[j * 2], dy = b.p[i * 2 + 1] - b.p[j * 2 + 1];
    const len = Math.hypot(dx, dy);
    if (len > longest) { longest = len; ang = Math.atan2(dy, dx); }
    area += b.p[j * 2] * b.p[i * 2 + 1] - b.p[i * 2] * b.p[j * 2 + 1];
  }
  if (Math.abs(area) / 2 < 120 || b.h < 8) return;
  const r = ((index * 2654435761) >>> 0) / 4294967296;
  addRoofBox(builder, cx, cy, ang, 2.3, 1.7, b.h, b.h + 3, COLOR.housing);
  if (b.s !== BuildingStyle.Modern || b.h > 24 || r > 0.45 || longest < 14) return;
  // Heaters in a row along the long side, beside the stair housing; each a panel and a tank.
  const count = 2 + Math.floor(r * 8);
  const c = Math.cos(ang), s = Math.sin(ang);
  const off = 4.2;
  for (let k = 0; k < count; k++) {
    const u = (k - (count - 1) / 2) * 1.3;
    if (Math.abs(u) + 0.6 > longest / 2 - 1.5) continue;
    const x = cx + u * c - off * s, y = cy + u * s + off * c;
    const base = b.h;
    // Panel tilted up toward +v, tank along its top edge.
    const P = (du: number, dv: number, h: number) => v3(x + du * c - dv * s, y + du * s + dv * c, h);
    builder.quad(P(-0.5, -0.8, base + 0.3), P(0.5, -0.8, base + 0.3), P(0.5, 0.4, base + 1.3), P(-0.5, 0.4, base + 1.3), COLOR.panel, v3(-s, c).add(UP));
    // The tank: its top and the face toward the panel are all that shows.
    builder.quad(P(-0.6, 0.3, base + 1.6), P(0.6, 0.3, base + 1.6), P(0.6, 0.7, base + 1.6), P(-0.6, 0.7, base + 1.6), COLOR.tank, UP);
    builder.quad(P(-0.6, 0.3, base + 1.2), P(0.6, 0.3, base + 1.2), P(0.6, 0.3, base + 1.6), P(-0.6, 0.3, base + 1.6), COLOR.tank, v3(s, -c));
  }
}

/** Gable (硬山) or hip (庑殿) roof over the building's oriented bounding box. */
function addPitchedRoof(builder: MeshBuilder, g: NonNullable<BuildingData['g']>, base: number, wall: THREE.Color, gableKind: number, tint: THREE.Color, seed: number): void {
  const [cx, cy, ang, hl, hw, kind] = g;
  const overhang = kind === RoofKind.Hip ? 0.9 : 0.5;
  const L = hl + overhang, W = hw + overhang;
  const rise = kind === RoofKind.Hip ? Math.min(hw * 0.62, 7) : Math.min(hw * 0.58, 3.8);
  const slope = rise / W;
  // Eaves drop below the wall top so the slope meets the walls exactly.
  const eaveY = base - slope * overhang;
  const ridgeY = eaveY + rise;
  const slant = Math.hypot(W, rise);
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u: number, v: number, y: number) => v3(cx + u * c - v * s, cy + u * s + v * c, y);
  const axisU = v3(c, s);
  const axisV = v3(-s, c);
  const upV = axisV.clone().add(UP), downV = axisV.clone().negate().add(UP);
  const bay = FACADE_LAYOUT[Facade.Roof].bay;
  const roof = (uv: [number, number][]): Surface => ({ kind: Facade.Roof, seed, uv });

  if (kind === RoofKind.Gable) {
    const slopeUv: [number, number][] = [[-L / bay, 0], [L / bay, 0], [L / bay, slant], [-L / bay, slant]];
    builder.quad(P(-L, W, eaveY), P(L, W, eaveY), P(L, 0, ridgeY), P(-L, 0, ridgeY), tint, upV, roof(slopeUv));
    builder.quad(P(-L, -W, eaveY), P(L, -W, eaveY), P(L, 0, ridgeY), P(-L, 0, ridgeY), tint, downV, roof(slopeUv));
    // Gable ends continue the wall up to the ridge.
    const gableTop = base + slope * hw;
    const gBay = FACADE_LAYOUT[gableKind]?.bay ?? 3.6;
    const gUv: [number, number][] = [[0, base], [(2 * hw) / gBay, base], [hw / gBay, gableTop]];
    builder.tri(P(hl, -hw, base), P(hl, hw, base), P(hl, 0, gableTop), wall, axisU, { kind: gableKind, seed, uv: gUv });
    builder.tri(P(-hl, -hw, base), P(-hl, hw, base), P(-hl, 0, gableTop), wall, axisU.clone().negate(), { kind: gableKind, seed, uv: gUv });
    addRidge(builder, P, L - 0.1, ridgeY - 0.05, axisV);
  } else {
    const r = Math.max(L - W, 0);
    const sideUv: [number, number][] = [[-L / bay, 0], [L / bay, 0], [r / bay, slant], [-r / bay, slant]];
    const endUv: [number, number][] = [[-W / bay, 0], [W / bay, 0], [0, slant]];
    builder.quad(P(-L, W, eaveY), P(L, W, eaveY), P(r, 0, ridgeY), P(-r, 0, ridgeY), tint, upV, roof(sideUv));
    builder.quad(P(-L, -W, eaveY), P(L, -W, eaveY), P(r, 0, ridgeY), P(-r, 0, ridgeY), tint, downV, roof(sideUv));
    builder.tri(P(L, -W, eaveY), P(L, W, eaveY), P(r, 0, ridgeY), tint, axisU.clone().add(UP), roof(endUv));
    builder.tri(P(-L, -W, eaveY), P(-L, W, eaveY), P(-r, 0, ridgeY), tint, axisU.clone().negate().add(UP), roof(endUv));
    addRidge(builder, P, r + 0.3, ridgeY - 0.05, axisV);
  }
}

function octagon(r: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

/** Frustum between two concentric octagons (r0 at y0, r1 at y1), optionally capped. */
function addOctFrustum(builder: MeshBuilder, cx: number, cy: number, r0: number, y0: number, r1: number, y1: number, color: THREE.Color, cap: boolean): void {
  const a = octagon(r0), b = octagon(r1);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const mid = (a[i][0] + a[j][0]) / 2, midY = (a[i][1] + a[j][1]) / 2;
    const out = v3(mid, midY).normalize();
    out.y = (r0 - r1) / Math.max(y1 - y0, 0.01);
    builder.quad(
      v3(cx + a[i][0], cy + a[i][1], y0), v3(cx + a[j][0], cy + a[j][1], y0),
      v3(cx + b[j][0], cy + b[j][1], y1), v3(cx + b[i][0], cy + b[i][1], y1),
      color, out,
    );
  }
  if (cap) {
    const center = v3(cx, cy, y1);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      builder.tri(center, v3(cx + b[i][0], cy + b[i][1], y1), v3(cx + b[j][0], cy + b[j][1], y1), color, UP);
    }
  }
}

/** Tiered octagonal pagoda (北寺塔, 瑞光塔, 双塔...). */
function addPagoda(builder: MeshBuilder, pg: NonNullable<BuildingData['pg']>, height: number): void {
  const [cx, cy, footprintR, tiers] = pg;
  const r = THREE.MathUtils.clamp(footprintR * 0.6, 1.6, 8);
  const plinth = Math.min(1.2, height * 0.08);
  addOctFrustum(builder, cx, cy, r * 1.3, 0, r * 1.3, plinth, COLOR.pagodaBase, true);
  const bodyHeight = height * 0.84 - plinth;
  const tierH = bodyHeight / tiers;
  for (let i = 0; i < tiers; i++) {
    const ri = r * (1 - (0.38 * i) / tiers);
    const y0 = plinth + i * tierH;
    const eaveY = y0 + tierH * 0.74;
    addOctFrustum(builder, cx, cy, ri, y0, ri, eaveY, COLOR.pagodaBody, false);
    // Flared eave: wide at the bottom, sloping back to the next storey.
    const eaveOut = ri + Math.max(0.5, r * 0.3);
    addOctFrustum(builder, cx, cy, ri, eaveY, eaveOut, eaveY, COLOR.pagodaEave, false);
    addOctFrustum(builder, cx, cy, eaveOut, eaveY, ri * 0.86, y0 + tierH, COLOR.pagodaEave, i === tiers - 1);
  }
  const top = plinth + bodyHeight;
  addOctFrustum(builder, cx, cy, r * 0.3, top, 0.05, height, COLOR.spire, false);
}

/** `base` is where the walls start: 0, or below the water line for pavilions standing in a pond. */
function addBuilding(builder: MeshBuilder, b: BuildingData, index: number, base: number): void {
  if (b.s === BuildingStyle.Pagoda && b.pg) {
    addPagoda(builder, b.pg, b.h);
    return;
  }
  const seed = index % 4093;
  // Pavilions (水榭) standing in a pond sit on a stone plinth down to below the water line.
  if (base < 0) addRing(builder, b.p, base, 0, COLOR.plinth, () => Facade.None, seed);
  const fronts = new Map<number, number>();
  for (let i = 0; i + 1 < (b.fr?.length ?? 0); i += 2) fronts.set(b.fr![i], b.fr![i + 1]);
  let longest = 0;
  for (let i = 0; i < b.p.length / 2; i++) {
    const j = (i + 1) % (b.p.length / 2);
    longest = Math.max(longest, Math.hypot(b.p[j * 2] - b.p[i * 2], b.p[j * 2 + 1] - b.p[i * 2 + 1]));
  }
  const outerKind = (edge: number, len: number) => wallKind(b.s, fronts.get(edge) ?? Front.None, len > longest * 0.6);
  const holeKind = () => wallKind(b.s, Front.None, false);

  const traditional = b.s === BuildingStyle.Traditional;
  const wallTint = b.s === BuildingStyle.Modern ? pick(TINT.tile, index) : traditional ? pick(TINT.plaster, index) : TINT.neutral;

  if (b.g) {
    addRing(builder, b.p, 0, b.h, wallTint, outerKind, seed);
    for (const hole of b.hl ?? []) addRing(builder, hole, 0, b.h, wallTint, holeKind, seed);
    const gableKind = traditional ? Facade.TradSide : b.s === BuildingStyle.Temple ? Facade.TempleSide : Facade.None;
    addPitchedRoof(builder, b.g, b.h, wallTint, gableKind, pick(TINT.roof, index), seed);
    return;
  }

  if (traditional) {
    // Flat-topped low buildings get a dark tiled coping along the wall top.
    const top = b.h - COPING;
    addRing(builder, b.p, 0, top, wallTint, outerKind, seed);
    addRing(builder, b.p, top, b.h, COLOR.coping, () => Facade.None, seed);
    for (const hole of b.hl ?? []) {
      addRing(builder, hole, 0, top, wallTint, holeKind, seed);
      addRing(builder, hole, top, b.h, COLOR.coping, () => Facade.None, seed);
    }
    // Courtyard compounds and irregular footprints: tiled flat roof.
    addFlatPolygon(builder, b.p, b.hl, b.h, pick(TINT.roof, index), { kind: Facade.Roof, seed, scale: FACADE_LAYOUT[Facade.Roof].bay });
    return;
  }

  addRing(builder, b.p, 0, b.h, wallTint, outerKind, seed);
  for (const hole of b.hl ?? []) addRing(builder, hole, 0, b.h, wallTint, holeKind, seed);
  addFlatPolygon(builder, b.p, b.hl, b.h, b.s === BuildingStyle.Temple ? COLOR.coping : COLOR.concreteRoof);
  if (b.s === BuildingStyle.Modern || b.s === BuildingStyle.Commercial) addRoofTop(builder, b, index);
}

/** Patches MeshStandardMaterial to sample the facade atlas on surfaces with a facade kind. */
function applyFacadeShader(material: THREE.MeshStandardMaterial, atlas: THREE.Texture): void {
  const uniforms = {
    uFacadeMap: { value: atlas },
    uFacadeLayout: { value: facadeLayoutUniform() },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aFacade;\nattribute vec2 aFUV;\nvarying vec2 vFacade;\nvarying vec2 vFUV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = aFacade;\nvFUV = aFUV;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uFacadeMap;
        uniform vec4 uFacadeLayout[16];
        varying vec2 vFacade;
        varying vec2 vFUV;
        float facadeHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        int facadeKind = int(vFacade.x + 0.5);
        if (facadeKind > 0) {
          vec4 L = uFacadeLayout[facadeKind];
          float fy = vFUV.y;
          float row, lv, storey;
          if (fy < L.x) { row = L.z; lv = fy / L.x; storey = 0.0; }
          else { float t = (fy - L.x) / L.y; storey = 1.0 + floor(t); lv = fract(t); row = L.w; }
          float bay = floor(vFUV.x);
          float variant = floor(facadeHash(vec3(bay, storey, vFacade.y)) * ${FACADE_COLS.toFixed(1)});
          const vec2 grid = vec2(${FACADE_COLS.toFixed(1)}, ${FACADE_ROWS.toFixed(1)});
          vec2 cell = vec2(variant, grid.y - 1.0 - row);
          vec2 auv = (cell + vec2(fract(vFUV.x), lv)) / grid;
          vec2 cont = vec2(vFUV.x, fy / L.y);
          vec4 facadeTex = textureGrad(uFacadeMap, auv, dFdx(cont) / grid, dFdy(cont) / grid);
          diffuseColor.rgb *= facadeTex.rgb;
        }`,
      );
  };
}

/** Side of the square tiles buildings are grouped into, so frustum culling (and the shadow pass) skip distant ones. */
const CHUNK_SIZE = 200;

let facadeMaterial: THREE.MeshStandardMaterial | null = null;

/** The one material for every facade-atlas surface: buildings, canal embankments, bridges. */
export function getFacadeMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  if (facadeMaterial) return facadeMaterial;
  facadeMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  applyFacadeShader(facadeMaterial, createFacadeAtlas(anisotropy));
  return facadeMaterial;
}

export interface BuildingOptions {
  /** Lets buildings standing in water carry their walls down below the water line. */
  inWater?: (x: number, y: number) => boolean;
  /** Adds more facade-atlas geometry (canal walls, bridges) to the same chunks, so it costs no extra draw calls. */
  extra?: (chunkAt: (x: number, y: number) => MeshBuilder) => void;
}

export function buildBuildings(world: WorldData, anisotropy: number, { inWater, extra }: BuildingOptions = {}): THREE.Group {
  const chunks = new Map<string, MeshBuilder>();
  const chunkAt = (x: number, y: number) => {
    const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(y / CHUNK_SIZE)}`;
    let builder = chunks.get(key);
    if (!builder) chunks.set(key, (builder = new MeshBuilder()));
    return builder;
  };
  world.buildings.forEach((b, i) => {
    const builder = chunkAt(b.p[0], b.p[1]);
    let base = 0;
    if (inWater) for (let k = 0; k < b.p.length && !base; k += 2) if (inWater(b.p[k], b.p[k + 1])) base = WATER_LEVEL - 0.3;
    try {
      addBuilding(builder, b, i, base);
    } catch (err) {
      console.warn('[buildings] skipped building', i, err);
    }
  });
  extra?.(chunkAt);
  const material = getFacadeMaterial(anisotropy);
  const group = new THREE.Group();
  group.name = 'buildings';
  let triangles = 0;
  for (const builder of chunks.values()) {
    triangles += builder.triangleCount;
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  console.info(`[buildings] ${world.buildings.length} buildings in ${chunks.size} chunks, ${triangles} triangles`);
  return group;
}
