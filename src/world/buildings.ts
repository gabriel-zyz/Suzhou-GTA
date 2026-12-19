import ROOF_RULES from './roofRules.json';
import * as THREE from 'three';
import { wallDetailTexture } from './surfaceDetail';
import { BuildingStyle, CivicLook, FaceWall, Front, RoofKind, type BuildingData, type WorldData } from './types';
import { MeshBuilder, addFlatPolygon, releaseAfterUpload, v3, type Surface } from './meshBuilder';
import { FACADE_COLS, FACADE_KINDS, FACADE_TILE, FACADE_LAYOUT, FACADE_ROWS, FACADE_ROWS2, Facade, RELIEF, createFacadeAtlas, facadeBayUniform, facadeGloss, facadeGlow, facadeLayoutUniform, facadeRelief, BRICK_GRID } from './facadeAtlas';
import { PBR, STREET, surface } from './shading';
import { FX, WATER_KNOB } from './waterFx';
import { BUILD_FX, BUILD_KNOB } from './buildLook';
/** B271 复修：湿铺装映街不上石作（Facade.Stone：凳面、压顶、墙顶），街面、广场、桥面照映（?rpavetop=0 回第一版）。 */
const PAVE_TOPS = typeof location === 'undefined' || new URLSearchParams(location.search).get('rpavetop') !== '0';
import { LAMPS, NIGHT, SHOPS_OPEN, WINDOWS } from './night';
import { FLOOD_FOOT, LAMP_DUSK_GLSL, LAMP_KNOB, LAMP_GROUND, LAMP_LIGHT, LAMP_LIGHT_GLSL, LAMP_TINT, SHOP_GROUND, shopLightUniforms } from './lampLight';
import { WET } from './weather';
import { REAL_T, TV_ON, WASHING_SWAY_GLSL, WIND_GLSL, WIND_ON, windUniforms } from './wind';
import { WATER_LEVEL, moundHeight } from './terrain';
import type { Shop, Shops } from './shops';
import { HALL_BOARD } from './danceHall';
import { HALL_FLOOR, RAIL_IN, RAIL_TOP, TERRACE_U, TERRACE_V, museumHallOf, type MuseumHall } from './museumHall';
import { beisiModel, fangtaModel, museumModel, ruiguangModel, sanqingModel, shuangtaModel, type ModelPart } from './beisiModel';
import { FACADE_SCAN, SCANS, SCAN_ARRAY_GLSL, facadeScans } from './realScans';
import { signTone } from './signWear';
import { LAUNDRY_STATS, REAL_LAUNDRY, WIRE as LAUNDRY_WIRE, garment, laundryDice } from './laundry';
import { INDIVIDUAL_AC, REAL_GLAZING, SIDE_WINDOW_PAINT, RESIDENTIAL_BALCONIES_ONLY, WINDOW_WALL_TRIAL } from './realLook';
import { RECESSED_FACE, WindowWallTrial } from './windowTrial';
import { GLASS_SEED, REAL_DETAIL_SHADOWS, REAL_DIRT_GLSL, REAL_DIRT_ON, REAL_WINDOWS, REAL_WINDOW_GLSL, WALL_KNOB, WIN_KNOB, WALL_SHADE, WALL_TOP, WallShade, copingOver, eavesOver, realFootShade, realWallShade, shadeBand, shadeInto, shadeSide } from './realWalls';
import { cornerRoofStyle } from './taijian';
import { CHURCH_PINK, PINK_TINT, TOWER_TOP, churchHallRing, isChurchShop, isNorthRow } from './gongxiang';
import { CANGLANG_HALL, CANGLANG_HALL_FLICK } from './canglang';

/** How strongly the street lamps light the walls round them at full strength (ISSUES B124). */
const LAMP_WALL = 1.6 * LAMP_KNOB.wall;
/**
 * How high up a wall the lamps' light is full, and where it is gone (m): the shopfronts' storey lit, the storeys over
 * it left to their windows. (lampLight.ts fades it from 5 to 11 m for the crowns; on walls that lit three storeys
 * evenly and a street of lanterns read as day.)
 */
const LAMP_WALL_FULL = 3, LAMP_WALL_GONE = 7.5;

// Textured surfaces use near-white vertex colours as a tint over the atlas;
// untextured ones (pagodas, flat roofs) use real colours.
const TINT = {
  plaster: ['#ffffff', '#f7f5f0', '#fbfaf6', '#f2efe8'].map((c) => new THREE.Color(c)),
  // Walk-up tile colours: beige, grey, pale pink, pale blue, cream.
  tile: ['#f2e6d2', '#e4e4e2', '#f0dcd4', '#dde5ec', '#f5edd8', '#e9e1d3'].map((c) => new THREE.Color(c)),
  roof: ['#ffffff', '#e8e8e8', '#f4f4f4'].map((c) => new THREE.Color(c)),
  neutral: new THREE.Color('#ffffff'),
  /** Clad stone (b.sc, B143) over the atlas's pale grey panels: cream (美罗、中国银行), grey (人民商场), red-brown granite (施相公弄). */
  stone: ['#fbf1dc', '#b9b8b4', '#b57a6c'].map((c) => new THREE.Color(c)),
  /** Laid over the grey brick picture: bare red brick (b.bk 2, a works on 前新街, B3 fourth re-sweep). */
  redBrick: new THREE.Color('#e08a6c'),
};
const COLOR = {
  concreteRoof: new THREE.Color('#9d9b96'),
  parapet: new THREE.Color('#c3beb3'),
  /** A flat roof's steel railing (b.rr). */
  roofRail: new THREE.Color('#c9cac5'),
  housing: new THREE.Color('#d6d1c6'),
  panel: new THREE.Color('#2c3a4c'),
  tank: new THREE.Color('#d9dcdf'),
  coping: new THREE.Color('#3f4349'),
  ridge: new THREE.Color('#2c2f34'),
  /** The swept-up corners of a temple's eaves, in the grey of the tiles. */
  tile: new THREE.Color('#62666c'),
  pagodaBody: new THREE.Color('#d2c2a2'),
  pagodaEave: new THREE.Color('#3b3632'),
  pagodaBase: new THREE.Color('#8f8a80'),
  /** 北寺塔 (百度全景 2022-09): ochre-red walls, red timber galleries, a white band under each gallery. */
  pagodaRedBody: new THREE.Color('#9a5a3e'),
  pagodaRail: new THREE.Color('#8e3a2a'),
  pagodaBand: new THREE.Color('#e6e0d4'),
  /** 瑞光塔 (百度全景 西二路 2022-01): dark red-brown storeys and galleries, wide grey eaves (B56). */
  ruiguangBody: new THREE.Color('#6e3a2c'),
  ruiguangRail: new THREE.Color('#7a3024'),
  ruiguangFloor: new THREE.Color('#4e2a20'),
  /** 方塔 (文星阁, 百度全景 苏大校园 2017-05): whitewashed, small arched windows, thin bands at the storeys (B56). */
  whitePagoda: new THREE.Color('#ebe8e1'),
  whitePagodaEave: new THREE.Color('#8e8a84'),
  spire: new THREE.Color('#5c4b30'),
  /** 甲辰巷砖塔 (Commons 2012, 2023): bare grey-black brick, corbelled brick eaves, a bluestone finial (ISSUES B60). */
  brickPagoda: new THREE.Color('#5f5d59'),
  brickPagodaEave: new THREE.Color('#4a4845'),
  stoneFinial: new THREE.Color('#6f716f'),
  plinth: new THREE.Color('#8e8a80'),
  // A bridging block's underside and columns (ISSUES B103): grey concrete, darker where the beams run, columns clad in dark stone.
  bridgeSoffit: new THREE.Color('#8f8d88'),
  bridgeBeam: new THREE.Color('#77756f'),
  bridgeColumn: new THREE.Color('#5a5955'),
  museumWall: new THREE.Color('#f3f2ee'),
  museumTrim: new THREE.Color('#4a4e54'),
  museumRoof: new THREE.Color('#3d4146'),
  museumEdge: new THREE.Color('#8a8f95'),
  glass: new THREE.Color('#9fb6c2'),
  glassDark: new THREE.Color('#3a4852'),
  stationRoof: new THREE.Color('#8e959b'),
  column: new THREE.Color('#4a2a20'),
  ceiling: new THREE.Color('#3a2c22'),
  fascia: new THREE.Color('#3b3029'),
  soffit: new THREE.Color('#5a4d42'),
  /** An ordinary house's eaves (RoofStyle.house): the drip tiles' ends, and the rafters' underside in shadow. */
  dripTile: new THREE.Color('#34373b'),
  eaveShade: new THREE.Color('#3e3d3a'),
  baseStone: new THREE.Color('#77746c'),
  /** A hotel canopy's underside, lit (B53); an arcade's white columns. */
  canopyUnder: new THREE.Color('#efe6cf'),
  arcade: new THREE.Color('#ece8df'),
  ac: new THREE.Color('#e4e4df'),
  acGrille: new THREE.Color('#9fa19d'),
  /** The AC unit's angle-iron bracket and its drain hose; downpipes; a 老新村's yellow gas pipe; a meter box (ISSUES B102). */
  bracket: new THREE.Color('#55585b'),
  rackSteel: new THREE.Color('#8b8f93'),
  rackDark: new THREE.Color('#62666a'),
  rackRust: new THREE.Color('#6e4a38'),
  bamboo: new THREE.Color('#a89868'),
  bambooDark: new THREE.Color('#7d6f48'),
  hose: new THREE.Color('#d6d6d0'),
  downpipe: new THREE.Color('#b9bcbd'),
  downpipeDark: new THREE.Color('#8f9395'),
  gasPipe: new THREE.Color('#d9b43a'),
  gasPipeDark: new THREE.Color('#a8871f'),
  meter: new THREE.Color('#aeb2b5'),
  meterFace: new THREE.Color('#878c90'),
  /** The floor-slab edge along an office block's storeys, and the coping on a flat roof's parapet. */
  ledge: new THREE.Color('#c9c7c0'),
  coping2: new THREE.Color('#d9d6cf'),
  slab: new THREE.Color('#cfcac0'),
  /** 封阳台 glazing (B43): grey glass in pale aluminium frames, some of it blue. */
  balconyGlass: new THREE.Color('#7f8c93'),
  balconyBlue: new THREE.Color('#6f93ad'),
  alu: new THREE.Color('#c9cccd'),
  rail: new THREE.Color('#6f7478'),
  awning: ['#2f5f9e', '#9e2f2a', '#2f7a4c', '#c7a23a', '#d8d8d2'].map((c) => signTone(new THREE.Color(c))),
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
    case BuildingStyle.Garden:
      return front || long ? Facade.GardenFront : Facade.TradSide;
    default:
      return Facade.None;
  }
}

/** Piers and lintels round the shop openings: dark timber on the old streets, granite or dark stone on the newer blocks. */
const SHOPFRONT_FRAME = {
  [BuildingStyle.Traditional]: new THREE.Color('#5b3b2b'),
  [BuildingStyle.Modern]: new THREE.Color('#a7a39b'),
  [BuildingStyle.Commercial]: new THREE.Color('#3b3f45'),
} as Record<number, THREE.Color>;
const shopWalls = new Map<string, THREE.Color>();
/**
 * The front round one shop's opening: in the newer blocks each shop fits out its own, in the colour the
 * 店面规范 gives its trade or chain (a café's dark front, a chain's brand colour); the old houses keep
 * their timber.
 */
function shopFrame(s: Shop, fallback: THREE.Color): THREE.Color {
  const wall = s.look?.wall;
  // (A chain fits out its own front in an old house too, unless it is an old-style timber one: ISSUES B53.)
  const own = s.look?.face && s.look.face.f !== 'trad';
  if ((s.style === BuildingStyle.Traditional && !own) || !wall) return SHOPFRONT_FRAME[s.style] ?? fallback;
  let c = shopWalls.get(wall);
  // (Toned down with the shop's board under the real look: signWear.ts.)
  if (!c) shopWalls.set(wall, (c = signTone(new THREE.Color(wall))));
  return c;
}

/**
 * A shopfront wall: above the shopfront band the facade as usual; in the
 * band, piers between the shops' openings and a lintel over each, the
 * openings left open onto the rooms behind (interiors.ts).
 */
function addShopfront(builder: MeshBuilder, ax: number, ay: number, bx: number, by: number, y0: number, y1: number, color: THREE.Color, kind: number, seed: number, shops: Shop[], top = 0): void {
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const out = v3(by - ay, -(bx - ax)).normalize();
  const band = Math.min(shops[0].band, y1);
  if (y1 > band + 0.01) {
    const bays = Math.max(1, Math.round(len / (FACADE_LAYOUT[kind]?.bay ?? 3.4)));
    builder.quad(v3(ax, ay, band), v3(bx, by, band), v3(bx, by, y1), v3(ax, ay, y1), color, out, kind ? { kind, seed, uv: [[0, band], [bays, band], [bays, y1], [0, y1]], top } : undefined);
  }
  const P = (t: number, y: number) => v3(ax + ux * t, ay + uy * t, y);
  const piece = (t0: number, t1: number, ya: number, yb: number, frame: THREE.Color) => {
    if (t1 - t0 > 0.01 && yb - ya > 0.01) builder.quad(P(t0, ya), P(t1, ya), P(t1, yb), P(t0, yb), frame, out);
  };
  // Each shop's pier on its left and its lintel; the last pier the last shop's.
  let t = 0;
  for (const s of shops) {
    const tc = (s.cx - ax) * ux + (s.cy - ay) * uy;
    const frame = shopFrame(s, color);
    piece(t, tc + s.open0, y0, band, frame);
    piece(tc + s.open0, tc + s.open1, Math.min(s.openTop, band), band, frame);
    t = tc + s.open1;
  }
  piece(t, len, y0, band, shopFrame(shops[shops.length - 1], color));
}

function addWall(builder: MeshBuilder, ax: number, ay: number, bx: number, by: number, y0: number, y1: number, color: THREE.Color, kind: number, seed: number, shops?: Shop[], top = 0): void {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-3) return;
  if (shops?.length && y0 <= 0.01) {
    addShopfront(builder, ax, ay, bx, by, y0, y1, color, kind, seed, shops, top);
    return;
  }
  // Outward normal: rings are CCW (outer) / CW (holes), so it is to the right of the edge.
  const out = v3(by - ay, -(bx - ax)).normalize();
  let surface: Surface | undefined;
  if (kind) {
    // Whole bays only, so windows never get cut at corners. From outside, a is on the left.
    const bays = Math.max(1, Math.round(len / FACADE_LAYOUT[kind].bay));
    surface = { kind, seed, uv: [[0, y0], [bays, y0], [bays, y1], [0, y1]], top };
  }
  builder.quad(v3(ax, ay, y0), v3(bx, by, y0), v3(bx, by, y1), v3(ax, ay, y1), color, out, surface);
}

/**
 * `shopsOn`: the shops along an edge, whose openings are cut into its ground floor. `color` and `seed` either the
 * ring's or edge by edge (a wall of its own, b.fw, ISSUES B151): all one facade material either way, no draw call more.
 */
function addRing(builder: MeshBuilder, ring: number[], y0: number, y1: number, color: THREE.Color | ((edge: number) => THREE.Color), kindOf: (edge: number, len: number) => number, seed: number | ((edge: number) => number), shopsOn?: (edge: number) => Shop[] | undefined, topOf?: (edge: number) => number, trial?: WindowWallTrial): void {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
    if (trial && ax === 82.8 && ay === -27.2 && bx === 80.7 && by === -19
        && !shopsOn?.(i)?.length && kindOf(i, Math.hypot(bx - ax, by - ay)) === Facade.ResidentialNew) {
      trial.add(ax, ay, bx, by, y1, typeof color === 'function' ? color(i) : color, typeof seed === 'function' ? seed(i) : seed, topOf?.(i) ?? 0);
      continue;
    }
    addWall(builder, ax, ay, bx, by, y0, y1, typeof color === 'function' ? color(i) : color, kindOf(i, Math.hypot(bx - ax, by - ay)), typeof seed === 'function' ? seed(i) : seed, shopsOn?.(i), topOf?.(i));
  }
}

/**
 * Box along the roof ridge (正脊), its ends swept up into points (the local 甘蔗脊 / 哺鸡脊 ends).
 * `low`: an ordinary house's ridge, lower, its ends only just lifted (桃花坞大街 全景 2022-09).
 */
function addRidge(builder: MeshBuilder, P: (u: number, v: number, y: number) => THREE.Vector3, half: number, y: number, axisV: THREE.Vector3, swept = true, low = false): void {
  if (half <= 0.2) return;
  const w = 0.16, h = low ? 0.24 : 0.32;
  if (low) {
    builder.quad(P(-half, -w, y + h), P(half, -w, y + h), P(half, w, y + h), P(-half, w, y + h), COLOR.ridge, UP);
    builder.quad(P(-half, -w, y), P(half, -w, y), P(half, -w, y + h), P(-half, -w, y + h), COLOR.ridge, axisV.clone().negate());
    builder.quad(P(-half, w, y), P(half, w, y), P(half, w, y + h), P(-half, w, y + h), COLOR.ridge, axisV);
    // Each end a short wedge rising 0.15 m over the last 0.6 m, a little past the gable.
    for (const sg of [1, -1]) builder.tri(P(sg * (half - 0.6), 0, y + h), P(sg * (half + 0.12), 0, y + h + 0.15), P(sg * half, 0, y), COLOR.ridge, axisV);
    return;
  }
  const a = P(-half, -w, y), b = P(half, -w, y), c = P(half, w, y), d = P(-half, w, y);
  const at = P(-half, -w, y + h), bt = P(half, -w, y + h), ct = P(half, w, y + h), dt = P(-half, w, y + h);
  builder.quad(at, bt, ct, dt, COLOR.ridge, UP);
  builder.quad(a, b, bt, at, COLOR.ridge, axisV.clone().negate());
  builder.quad(d, c, ct, dt, COLOR.ridge, axisV);
  if (!swept) return;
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
function addRoofTop(builder: MeshBuilder, b: BuildingData, index: number, detail = builder): void {
  if (b.sr) return;
  // (b.rr: a steel railing round the roof instead, streetFinds' RoofRail; only a low upstand at the edge. B3 fifth re-sweep.)
  const top = b.rr ? 0.18 : 0.9;
  addRing(builder, b.p, b.h, b.h + top, COLOR.parapet, () => Facade.None, 0);
  // The coping along the parapet, a little proud of it (ISSUES B102).
  forEdges(b.p, (_i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => addLedge(detail, ax, ay, ux, uy, nx, ny, -0.06, len + 0.06, b.h + top - 0.08, b.h + top + 0.02, 0.07, COLOR.coping2));
  // The railing on the upstand (韩衙庄 #1 全景 2022-09: white steel gone grey): a post every 1.5 m, a top and a middle rail.
  if (b.rr) forEdges(b.p, (_i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
    const y0 = b.h + top;
    for (const y of [0.5, 1.0]) addLedge(detail, ax, ay, ux, uy, nx, ny, 0, len, y0 + y - 0.03, y0 + y + 0.03, 0.06, COLOR.roofRail);
    for (let t = 0; t < len - 0.2; t += 1.5) addLedge(detail, ax, ay, ux, uy, nx, ny, t, t + 0.06, y0, y0 + 1.03, 0.06, COLOR.roofRail);
  });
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
    // Its steel stand (ISSUES B269: panel and tank hung in the air): a leg at each side under the panel's foot and under
    // the tank, a rail along the bottom on the roof.
    for (const du of [-0.47, 0.47]) {
      addRoofBox(builder, x + du * c - -0.75 * s, y + du * s + -0.75 * c, ang, 0.025, 0.025, base, base + 0.32, COLOR.housing);
      addRoofBox(builder, x + du * c - 0.5 * s, y + du * s + 0.5 * c, ang, 0.025, 0.025, base, base + 1.22, COLOR.housing);
      addRoofBox(builder, x + du * c - -0.12 * s, y + du * s + -0.12 * c, ang + Math.PI / 2, 0.64, 0.025, base, base + 0.05, COLOR.housing);
    }
    // The tank: its top and the face toward the panel are all that shows.
    builder.quad(P(-0.6, 0.3, base + 1.6), P(0.6, 0.3, base + 1.6), P(0.6, 0.7, base + 1.6), P(-0.6, 0.7, base + 1.6), COLOR.tank, UP);
    builder.quad(P(-0.6, 0.3, base + 1.2), P(0.6, 0.3, base + 1.2), P(0.6, 0.3, base + 1.6), P(-0.6, 0.3, base + 1.6), COLOR.tank, v3(s, -c));
  }
}

/** A swept-up eave corner (飞檐): a dark horn rising out from the corner at (u, v, y), signs su/sv pointing outward. */
/**
 * A swept-up eave corner (起翘): a dark tip on a garden hall; on a temple (`temple`) a broad
 * sheet of grey tiles curving up and out, with the hip's dark edge along it.
 */
export function addFlick(builder: MeshBuilder, P: (u: number, v: number, y: number) => THREE.Vector3, u: number, v: number, su: number, sv: number, y: number, size: number, temple = false): void {
  if (!temple) {
    const tip = P(su * (u + 0.55 * size), sv * (v + 0.45 * size), y + 0.75 * size);
    const a = P(su * u, sv * v, y), b = P(su * (u - 0.7 * size), sv * v, y + 0.04), c = P(su * u, sv * (v - 0.7 * size), y + 0.04);
    builder.tri(a, b, tip, COLOR.ridge, UP);
    builder.tri(a, c, tip, COLOR.ridge, UP);
    return;
  }
  // The two eave lines curve up over the last 1.6 sizes to a tip that lifts and reaches out past the
  // corner; the sheet closes back onto the roof a little way in. Seen from above and from the street.
  const at = (du: number, dv: number, dy: number) => P(su * (u + du * size), sv * (v + dv * size), y + dy * size);
  const b0 = at(-1.6, 0, 0.02), b1 = at(-0.6, 0.05, 0.16), c0 = at(0, -1.6, 0.02), c1 = at(0.05, -0.6, 0.16);
  const tip = at(0.5, 0.5, 0.85), inner = at(-0.7, -0.7, 0.4);
  const DOWN = UP.clone().negate();
  for (const [p, q, r] of [[b0, b1, inner], [b1, tip, inner], [tip, c1, inner], [c1, c0, inner]]) {
    builder.tri(p, q, r, COLOR.tile, UP);
    builder.tri(p, q, r, COLOR.bridgeSoffit, DOWN);
  }
  addHipLine(builder, inner, tip, 0.12);
}

/** Thin dark ridge (戗脊) from a to b, raised a little off the slope. */
function addHipLine(builder: MeshBuilder, a: THREE.Vector3, b: THREE.Vector3, w = 0.1): void {
  const d = b.clone().sub(a);
  const side = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(w);
  const lift = new THREE.Vector3(0, 0.12, 0);
  builder.quad(a.clone().sub(side).add(lift), b.clone().sub(side).add(lift), b.clone().add(side).add(lift), a.clone().add(side).add(lift), COLOR.ridge, UP);
}

/**
 * Pitched roof over the building's oriented bounding box: gable (硬山), hip
 * (庑殿), double-eaved hip (重檐) with a skirt roof round the walls lower down,
 * hip-and-gable (歇山) with its corners swept up, as on the garden halls, or
 * double-eaved hip-and-gable (重檐歇山), as on 玄妙观's gate hall and 三清殿.
 */
/**
 * Top edge of a parapet gable as (v, y) points from one side to the other, starting and ending at
 * wall height (closing the polygon with the bottom edge). 观音兜 sweeps up in a concave curve to a
 * point above the ridge; 马头墙 steps up in two flat-topped tiers.
 */
function gableProfile(style: number, W: number, hw: number, base: number, eaveY: number, ridgeY: number): [number, number][] {
  const pts: [number, number][] = [];
  const edge = Math.min(W, hw + 0.25);
  const eave = Math.max(base, eaveY) + 0.25;
  if (style === Gable.Guanyin) {
    const peak = ridgeY + 0.9;
    const half: [number, number][] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      // Concave rise: flat near the eaves, steep near the top.
      half.push([edge * (1 - t), eave + (peak - eave) * t * t]);
    }
    pts.push([edge, base]);
    for (const p of half) pts.push(p);
    for (let i = half.length - 2; i >= 0; i--) pts.push([-half[i][0], half[i][1]]);
    pts.push([-edge, base]);
    return pts;
  }
  // Stepped: the outer tier at eave height, a middle tier, and a flat top over the ridge.
  const mid = eave + (ridgeY - eave) * 0.55, top = ridgeY + 0.6;
  const x1 = edge * 0.62, x2 = edge * 0.28;
  pts.push([edge, base], [edge, eave], [x1, eave], [x1, mid], [x2, mid], [x2, top], [-x2, top], [-x2, mid], [-x1, mid], [-x1, eave], [-edge, eave], [-edge, base]);
  return pts;
}

/** Gable ends of a 硬山 roof: plain, 观音兜 (a curved parapet rising over the ridge), or 马头墙 (stepped parapets). */
export const Gable = { Plain: 0, Guanyin: 1, Stepped: 2 } as const;

export interface RoofStyle {
  gable?: number;
  /** Pitch as a share of the half width (default 0.58). */
  pitch?: number;
  /** A plain ridge, without the old houses' swept-up ends (the walk-ups' added roofs). */
  plainRidge?: boolean;
  /** A temple's hip-and-gable roof: its corners swept up high in grey tiles (玄妙观's gate hall). */
  temple?: boolean;
  /** A hip-and-gable roof whose eaves curl up to its corners drawn elsewhere (gongxiang.ts, 宫巷 北段): no corner horns here,
   *  its ridge plain at the ends (B245 第二批). */
  curl?: boolean;
  /** A hip-and-gable roof's corner horns this big (addFlick's size; default 1.1): a small hall's in step with it (B247 第三批). */
  flick?: number;
  /**
   * An ordinary old house (民居), gable roofs only: pitched by `slope` (rise over the eave-to-ridge run) instead of
   * `pitch`, eaves out 0.55 m with a shadowed underside, darker tiles, a low ridge (art-style「民居坡顶」, ISSUES B133).
   */
  house?: boolean;
  /** With `house`: tan of the roof's pitch (default 0.56, about 29°). */
  slope?: number;
  /** The least the roof rises over its eaves (a block squeezed shallow on the compact map, roofRules.json). */
  minRise?: number;
  /** With `house`: how far the eaves stand out (default 0.55). */
  eaves?: number;
  /** How far the long sides' eaves stand out, in place of the default; may be less than 0. (乐群社会堂: -0.1, its roof's
   *  half-width is 0.03 past the hall's sides and the towers' outer faces 0.02 inside them, so the eaves ran out across
   *  the towers' faces, B245 第二轮盲看 01/29; -0.1 keeps them 5 cm inside the towers (closer fought with their faces), at the hall's stepped-in wall.) */
  sideEaves?: number;
  /**
   * The gable ends' own wall, [tint, seed] at the +u end and the -u end: a corner house's end wall over a wall of its own
   * (b.fw) takes that wall's 墙, not the house's (ISSUES B151 left the triangle the house's; R6).
   */
  ends?: [[THREE.Color, number] | undefined, [THREE.Color, number] | undefined];
}

/** An ordinary house's tiles (`house`): laid over the 小青瓦 picture, so the slope reads dark grey from the street, not pale. */
// (#a9abae until B272: with the old multiply the slopes came out near black, 40 of 255, where 苏州's tiles read a mid
// grey in the panoramas, pj_commons_26 / _12; ?rtile=a9abae as before.)
const HOUSE_TILE = new THREE.Color(BUILD_KNOB.tile);

export function addPitchedRoof(builder: MeshBuilder, g: NonNullable<BuildingData['g']>, base: number, wall: THREE.Color, gableKind: number, tint: THREE.Color, seed: number, style: RoofStyle = {}, detail = builder): void {
  const [cx, cy, ang, hl, hw, kind] = g;
  const hipLike = kind !== RoofKind.Gable;
  const parapet = !hipLike && (style.gable ?? Gable.Plain) !== Gable.Plain && hw > 1.6;
  // An ordinary old house (民居, 桃花坞大街 全景 2022-09): the eaves well out over the street front and back, the
  // gable ends only a hand's breadth past the wall (硬山), the slope near 30° so it shows from the pavement.
  const house = style.house === true && kind === RoofKind.Gable;
  const overhang = style.sideEaves ?? (hipLike ? 0.9 : house ? style.eaves ?? 0.55 : 0.5);
  // Behind parapet gables the roof stops at the wall; the eaves still overhang front and back.
  const L = hl + (parapet ? 0 : house ? 0.22 : overhang), W = hw + overhang;
  // (A temple's hip-and-gable roof is steeper than a garden hall's.)
  const rise = hipLike ? Math.max(Math.min(hw * (style.temple ? 0.95 : 0.62), 7), style.minRise ?? 0)
    : Math.max(house ? Math.min(W * (style.slope ?? 0.56), 4.4) : Math.min(hw * (style.pitch ?? 0.58), 3.8), style.minRise ?? 0);
  if (house) tint = tint.clone().multiply(HOUSE_TILE);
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
  // (On a roof the tarred-foot flag means nothing, so it marks an ordinary house's matte tiles for the shader instead.)
  const tar = Math.floor((seed % OLD_WEAR) / TAR_FOOT) * TAR_FOOT;
  const tileSeed = seed - tar + (house ? TAR_FOOT : 0);
  const roof = (uv: [number, number][]): Surface => ({ kind: Facade.Roof, seed: tileSeed, uv });

  if (kind === RoofKind.Gable) {
    // 平江路 after dark (B184): the roof's outline in yellow light, along both eaves and up each gable.
    const gold = roofTrimAt(cx, cy);
    const goldStrip = (a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3) => {
      detail.quad(a.clone().setY(a.y - 0.1), b.clone().setY(b.y - 0.1), b, a, COLOR.fascia, out, { kind: 0, seed: TRIM_GOLD, uv: [[0, 0], [0, 0], [0, 0], [0, 0]] });
    };
    if (gold) {
      for (const sv of [1, -1]) goldStrip(P(-L, sv * (W + 0.03), eaveY + 0.07), P(L, sv * (W + 0.03), eaveY + 0.07), sv > 0 ? axisV : axisV.clone().negate());
    }
    const slopeUv: [number, number][] = [[-L / bay, 0], [L / bay, 0], [L / bay, slant], [-L / bay, slant]];
    builder.quad(P(-L, W, eaveY), P(L, W, eaveY), P(L, 0, ridgeY), P(-L, 0, ridgeY), tint, upV, roof(slopeUv));
    builder.quad(P(-L, -W, eaveY), P(L, -W, eaveY), P(L, 0, ridgeY), P(-L, 0, ridgeY), tint, downV, roof(slopeUv));
    // Gable ends continue the wall up to the ridge.
    const gableTop = base + slope * hw;
    const gBay = FACADE_LAYOUT[gableKind]?.bay ?? 3.6;
    const gUv: [number, number][] = [[0, base], [(2 * hw) / gBay, base], [hw / gBay, gableTop]];
    // Fascia boards (封檐板) along the front and back eaves.
    // (An ordinary house: no board, just the row of drip tiles (滴水) a thin dark edge, and the eaves' underside
    // in shadow, so from the street the tiles run on down to the eaves instead of stopping at a dark band.)
    const drop = house ? 0.1 : 0.2;
    for (const sv of [1, -1]) {
      // (B272: the drip tiles' row cut out by the shader, EAVE_DRIP; the underside's rafters, RAFTERS.)
      detail.quad(P(-L, sv * W, eaveY - drop), P(L, sv * W, eaveY - drop), P(L, sv * W, eaveY + 0.04), P(-L, sv * W, eaveY + 0.04), house ? COLOR.dripTile : COLOR.fascia, sv > 0 ? axisV : axisV.clone().negate(),
        house ? dripSurface(-L, L, drop + 0.04) : undefined);
      const sy = house && BUILD_KNOB.drip ? eaveY - DRIP_SOFFIT : eaveY - drop;
      detail.quad(P(-L, sv * W, sy), P(L, sv * W, sy), P(L, sv * hw, base - 0.05), P(-L, sv * hw, base - 0.05), house ? COLOR.eaveShade : COLOR.soffit, UP.clone().negate(),
        rafterSurface(-L, L, -L, L));
    }
    if (!parapet && BUILD_KNOB.verge) {
      // The gable ends' verges (B272; structure 0.0): the slope was a sheet of no thickness, and from the gable end one
      // looked up into the open wedge between it and the eaves' underside, two black triangles either side of every
      // house. Now the tiles' edge stands down a hand's breadth along each rake (deeper than the eaves' row, so it hides
      // the wedge's open end), and under the verge, from the gable wall out, its underside. Not a taller eave board: B133.
      const t = house ? 0.12 : drop + 0.03;
      for (const su of [1, -1]) {
        const out = su > 0 ? axisU : axisU.clone().negate(), u = su * L, uw = su * hl;
        for (const sv of [1, -1]) {
          detail.quad(P(u, sv * W, eaveY - t), P(u, 0, ridgeY - t), P(u, 0, ridgeY + 0.02), P(u, sv * W, eaveY + 0.02), house ? COLOR.dripTile : COLOR.fascia, out,
            house && BUILD_KNOB.drip ? { kind: 0, seed: VERGE, uv: [[0, 0], [slant, 0], [slant, 1], [0, 1]] } : undefined);
          detail.quad(P(uw, sv * W, eaveY - t), P(u, sv * W, eaveY - t), P(u, 0, ridgeY - t), P(uw, 0, ridgeY - t), house ? COLOR.eaveShade : COLOR.soffit, UP.clone().negate());
        }
      }
    }
    if (!parapet) {
      if (gold) {
        for (const su of [1, -1]) for (const sv of [1, -1]) goldStrip(P(su * (L + 0.03), sv * W, eaveY + 0.07), P(su * (L + 0.03), 0, ridgeY + 0.07), su > 0 ? axisU : axisU.clone().negate());
      }
      const [e0, e1] = style.ends ?? [];
      builder.tri(P(hl, -hw, base), P(hl, hw, base), P(hl, 0, gableTop), e0?.[0] ?? wall, axisU, { kind: gableKind, seed: e0?.[1] ?? seed, uv: gUv });
      builder.tri(P(-hl, -hw, base), P(-hl, hw, base), P(-hl, 0, gableTop), e1?.[0] ?? wall, axisU.clone().negate(), { kind: gableKind, seed: e1?.[1] ?? seed, uv: gUv });
      addRidge(builder, P, L - 0.1, ridgeY - 0.05, axisV, !style.plainRidge, house);
      return;
    }
    // Parapet gables: the end wall carries on above the roof, capped with dark tiles.
    const profile = gableProfile(style.gable!, W, hw, base, eaveY, ridgeY);
    for (const su of [1, -1]) {
      const out = su > 0 ? axisU : axisU.clone().negate();
      const u = su * (hl + 0.02);
      const bottom = P(u, 0, base);
      for (let i = 0; i + 1 < profile.length; i++) {
        const [va, ya] = profile[i], [vb, yb] = profile[i + 1];
        const end = style.ends?.[su > 0 ? 0 : 1];
        builder.tri(bottom, P(u, va, ya), P(u, vb, yb), end?.[0] ?? wall, out,
          { kind: gableKind, seed: end?.[1] ?? seed, uv: [[hw / gBay, base], [(va + hw) / gBay, ya], [(vb + hw) / gBay, yb]] });
      }
      if (gold) for (let i = 1; i + 2 < profile.length; i++) goldStrip(P(su * (hl + 0.05), profile[i][0], profile[i][1] + 0.04), P(su * (hl + 0.05), profile[i + 1][0], profile[i + 1][1] + 0.04), out);
      // The wall's thickness under its tile capping, a dark strip along the top edge (seen close up).
      for (let i = 1; i + 2 < profile.length; i++) {
        const [va, ya] = profile[i], [vb, yb] = profile[i + 1];
        const inU = su * (hl - 0.28);
        detail.quad(P(u, va, ya), P(u, vb, yb), P(inU, vb, yb), P(inU, va, ya), COLOR.coping, UP);
      }
    }
    addRidge(builder, P, hl - 0.25, ridgeY - 0.05, axisV, true, house);
    return;
  }
  if (kind === RoofKind.HipGable || kind === RoofKind.DoubleHipGable) {
    // The hips stop halfway up at a vertical gable (山花) set back from the ends.
    // (A temple's corners, 玄妙观's, sweep up much higher than a garden hall's; a narrow row's, 宫巷 北段's 3 m deep
    // houses, smaller than a hall's, in step with its roof: B245.)
    const temple = kind === RoofKind.DoubleHipGable || style.temple === true, flick = style.flick ?? (style.temple ? 2.1 : temple ? 1.6 : style.house === true ? Math.min(1.1, W * 0.22) : 1.1);
    // `half`: how far the gable stands in from the end, which is also how far up the slope the hips reach.
    const gx = Math.max(L - W * 0.5, L * 0.35), half = L - gx, midY = eaveY + (rise * half) / W;
    for (const sv of [1, -1]) {
      const facing = sv > 0 ? upV : downV;
      builder.quad(P(-L, sv * W, eaveY), P(L, sv * W, eaveY), P(gx, sv * (W - half), midY), P(-gx, sv * (W - half), midY), tint, facing,
        roof([[-L / bay, 0], [L / bay, 0], [gx / bay, slant / 2], [-gx / bay, slant / 2]]));
      builder.quad(P(-gx, sv * (W - half), midY), P(gx, sv * (W - half), midY), P(gx, 0, ridgeY), P(-gx, 0, ridgeY), tint, facing,
        roof([[-gx / bay, slant / 2], [gx / bay, slant / 2], [gx / bay, slant], [-gx / bay, slant]]));
    }
    for (const su of [1, -1]) {
      const out = su > 0 ? axisU : axisU.clone().negate();
      builder.quad(P(su * L, -W, eaveY), P(su * L, W, eaveY), P(su * gx, W - half, midY), P(su * gx, -(W - half), midY), tint, out.clone().add(UP),
        roof([[-W / bay, 0], [W / bay, 0], [(W - half) / bay, slant / 2], [-(W - half) / bay, slant / 2]]));
      const gBay = FACADE_LAYOUT[Facade.TradSide].bay;
      builder.tri(P(su * gx, -(W - half), midY), P(su * gx, W - half, midY), P(su * gx, 0, ridgeY), wall, out,
        { kind: Facade.TradSide, seed, uv: [[0, midY], [(2 * (W - half)) / gBay, midY], [(W - half) / gBay, ridgeY]] });
      for (const sv of [1, -1]) {
        addHipLine(builder, P(su * L, sv * W, eaveY), P(su * gx, sv * (W - half), midY));
        if (!style.curl) addFlick(builder, P, L, W, su, sv, eaveY, flick, temple);
      }
    }
    addRidge(builder, P, gx + 0.15, ridgeY - 0.05, axisV, !style.curl);
    if (!style.curl) addHipEaves(detail, P, L, W, hl, hw, eaveY, base, axisU, axisV);
    // 重檐歇山: a skirt of eaves round the walls lower down, high enough to hang the lanterns and the plaque under.
    if (kind === RoofKind.DoubleHipGable) addSkirt(builder, P, hl, hw, base * 0.62, 1.0, tint, axisU, upV, downV, bay, 1.3, true);
    return;
  }
  const r = Math.max(L - W, 0);
  const sideUv: [number, number][] = [[-L / bay, 0], [L / bay, 0], [r / bay, slant], [-r / bay, slant]];
  const endUv: [number, number][] = [[-W / bay, 0], [W / bay, 0], [0, slant]];
  builder.quad(P(-L, W, eaveY), P(L, W, eaveY), P(r, 0, ridgeY), P(-r, 0, ridgeY), tint, upV, roof(sideUv));
  builder.quad(P(-L, -W, eaveY), P(L, -W, eaveY), P(r, 0, ridgeY), P(-r, 0, ridgeY), tint, downV, roof(sideUv));
  builder.tri(P(L, -W, eaveY), P(L, W, eaveY), P(r, 0, ridgeY), tint, axisU.clone().add(UP), roof(endUv));
  builder.tri(P(-L, -W, eaveY), P(-L, W, eaveY), P(-r, 0, ridgeY), tint, axisU.clone().negate().add(UP), roof(endUv));
  addRidge(builder, P, r + 0.3, ridgeY - 0.05, axisV, !style.plainRidge);
  addHipEaves(detail, P, L, W, hl, hw, eaveY, base, axisU, axisV);
  if (kind !== RoofKind.DoubleHip) return;
  // 重檐: hip lines and swept corners, and a second, skirt roof round the walls further down.
  for (const su of [1, -1]) for (const sv of [1, -1]) {
    addHipLine(builder, P(su * L, sv * W, eaveY), P(su * r, 0, ridgeY));
    addFlick(builder, P, L, W, su, sv, eaveY, 1.3);
  }
  addSkirt(builder, P, hl, hw, base * 0.55, 1.1, tint, axisU, upV, downV, bay, 1.1);
}

/**
 * B272 (ISSUES): the seeds that mark an untextured face for the facades' shader. EAVE_DRIP: an eave's row of drip tiles
 * (滴水) and round cover-tile ends (勾头), cut out against what is behind it, aFUV.x metres along the eave in the roof's
 * own frame (so the tiles fall under the slope's columns), aFUV.y 0 at its foot to 1 at its top. VERGE: a gable's rake,
 * the courses' edges, aFUV.x metres up the rake. RAFTERS: an eave's underside, rafters 0.23 m apart over grey 望砖,
 * aFUV.x metres along the eave, aFUV.y 0 at the eave's edge to 1 at the wall. PLINTH_FACE: a 勒脚's face and top, damp,
 * moss and patching by world position. (Past every house's seed, as NO_SHADOW.)
 */
const EAVE_DRIP = 40003, VERGE = 40004, RAFTERS = 40005, PLINTH_FACE = 40006;
/** (`h`: the strip's height, m; aFUV.y runs −h at its foot to 0 at its top, so the shader lays the tiles out in metres.) */
const dripSurface = (a: number, b: number, h: number): Surface | undefined =>
  BUILD_KNOB.drip ? { kind: 0, seed: EAVE_DRIP, uv: [[a, -h], [b, -h], [b, 0], [a, 0]] } : undefined;
/**
 * How far below the slope's edge an eave's underside meets the drip strip, where the strip is cut to the drip tiles
 * (B272 评审): just under the row of tile ends, so the drips hang free below it, as on a real eave, and the open slots
 * between them show the rafters behind, not the sky through the hollow of the eave.
 */
const DRIP_SOFFIT = 0.01;
/** The soffit's quad (outer a, outer b, inner b, inner a): `a0`..`b0` metres along its outer edge, `a1`..`b1` along its inner. */
const rafterSurface = (a0: number, b0: number, a1: number, b1: number): Surface | undefined =>
  BUILD_KNOB.rafter ? { kind: 0, seed: RAFTERS, uv: [[a0, 0], [b0, 0], [b1, 1], [a1, 1]] } : undefined;

/**
 * A hipped roof's eaves (B272): the row of drip tiles round all four sides and the underside from it back to the walls,
 * mitred at the corners; without them the slopes ended in an edge of no thickness, and under them one saw the tiles'
 * own backs.
 */
function addHipEaves(detail: MeshBuilder, P: (u: number, v: number, y: number) => THREE.Vector3, L: number, W: number, hl: number, hw: number, eaveY: number, base: number, axisU: THREE.Vector3, axisV: THREE.Vector3): void {
  if (!BUILD_KNOB.verge) return;
  const t = 0.11, down = UP.clone().negate(), st = BUILD_KNOB.drip ? DRIP_SOFFIT : t;
  for (const sv of [1, -1]) {
    detail.quad(P(-L, sv * W, eaveY - t), P(L, sv * W, eaveY - t), P(L, sv * W, eaveY + 0.02), P(-L, sv * W, eaveY + 0.02), COLOR.dripTile, sv > 0 ? axisV : axisV.clone().negate(), dripSurface(-L, L, t + 0.02));
    detail.quad(P(-L, sv * W, eaveY - st), P(L, sv * W, eaveY - st), P(hl, sv * hw, base - 0.05), P(-hl, sv * hw, base - 0.05), COLOR.soffit, down, rafterSurface(-L, L, -hl, hl));
  }
  for (const su of [1, -1]) {
    detail.quad(P(su * L, -W, eaveY - t), P(su * L, W, eaveY - t), P(su * L, W, eaveY + 0.02), P(su * L, -W, eaveY + 0.02), COLOR.dripTile, su > 0 ? axisU : axisU.clone().negate(), dripSurface(-W, W, t + 0.02));
    detail.quad(P(su * L, -W, eaveY - st), P(su * L, W, eaveY - st), P(su * hl, hw, base - 0.05), P(su * hl, -hw, base - 0.05), COLOR.soffit, down, rafterSurface(-W, W, -hw, hw));
  }
}

/** The lower roof of a double-eaved hall (重檐): a band of eaves round the walls at height ys, dropping `drop` over 1.8 m. */
export function addSkirt(
  builder: MeshBuilder, P: (u: number, v: number, y: number) => THREE.Vector3, hl: number, hw: number, ys: number, drop: number, tint: THREE.Color,
  axisU: THREE.Vector3, upV: THREE.Vector3, downV: THREE.Vector3, bay: number, flick: number, temple = false,
): void {
  const out = 1.8;
  const skUv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const roof = (uv: [number, number][]): Surface => ({ kind: Facade.Roof, seed: 3, uv });
  for (const sv of [1, -1]) {
    builder.quad(P(-hl - out, sv * (hw + out), ys - drop), P(hl + out, sv * (hw + out), ys - drop), P(hl, sv * hw, ys), P(-hl, sv * hw, ys), tint, sv > 0 ? upV : downV,
      roof(skUv.map(([a, b]) => [a * (2 * (hl + out)) / bay, b * Math.hypot(out, drop)] as [number, number])));
  }
  for (const su of [1, -1]) {
    builder.quad(P(su * (hl + out), -hw - out, ys - drop), P(su * (hl + out), hw + out, ys - drop), P(su * hl, hw, ys), P(su * hl, -hw, ys), tint, (su > 0 ? axisU : axisU.clone().negate()).add(UP),
      roof(skUv.map(([a, b]) => [a * (2 * (hw + out)) / bay, b * Math.hypot(out, drop)] as [number, number])));
    for (const sv of [1, -1]) addFlick(builder, P, hl + out, hw + out, su, sv, ys - drop, flick, temple);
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
  const [cx, cy, footprintR, tiers, look = 0] = pg;
  // look: 0 plain, 1 北寺塔, 2 瑞光塔, 3 方塔, 4 甲辰巷砖塔 (scripts/build-mini.mjs PAGODA_LOOK).
  const red = look === 1 || look === 2, ruiguang = look === 2, white = look === 3, brick = look === 4;
  const body = ruiguang ? COLOR.ruiguangBody : red ? COLOR.pagodaRedBody : white ? COLOR.whitePagoda : brick ? COLOR.brickPagoda : COLOR.pagodaBody;
  // (甲辰巷砖塔 is only 1.2 m across: 6.8 m high, 5 storeys.)
  const r = brick ? footprintR : THREE.MathUtils.clamp(footprintR * 0.6, 1.6, 8);
  const plinth = brick ? 0.35 : Math.min(1.2, height * 0.08);
  addOctFrustum(builder, cx, cy, r * 1.3, 0, r * 1.3, plinth, COLOR.pagodaBase, true);
  const bodyHeight = height * 0.84 - plinth;
  const tierH = bodyHeight / tiers;
  for (let i = 0; i < tiers; i++) {
    const ri = r * (1 - (0.38 * i) / tiers);
    const y0 = plinth + i * tierH;
    const eaveY = y0 + tierH * 0.74;
    addOctFrustum(builder, cx, cy, ri, y0, ri, eaveY, body, false);
    // Flared eave: wide at the bottom, sloping back to the next storey (瑞光塔's wider, 方塔's narrow).
    const eaveOut = ri + (brick ? r * 0.32 : Math.max(0.5, r * (ruiguang ? 0.4 : white ? 0.14 : 0.3)));
    if (red && i > 0) {
      // The timber gallery standing out on the eave below: a floor edge (white on 北寺塔, dark timber on 瑞光塔), then a red railing.
      const gr = ri + Math.max(0.4, r * 0.22), floor = y0 + 0.05, edge = ruiguang ? COLOR.ruiguangFloor : COLOR.pagodaBand;
      addOctFrustum(builder, cx, cy, gr, floor - 0.35, gr, floor, edge, false);
      addOctFrustum(builder, cx, cy, ri, floor, gr, floor, edge, false);
      addOctFrustum(builder, cx, cy, gr, floor, gr, floor + 1.1, ruiguang ? COLOR.ruiguangRail : COLOR.pagodaRail, false);
    }
    const eave = white ? COLOR.whitePagodaEave : brick ? COLOR.brickPagodaEave : COLOR.pagodaEave;
    addOctFrustum(builder, cx, cy, ri, eaveY, eaveOut, eaveY, eave, false);
    addOctFrustum(builder, cx, cy, eaveOut, eaveY, ri * 0.86, y0 + tierH, eave, i === tiers - 1);
  }
  const top = plinth + bodyHeight;
  addOctFrustum(builder, cx, cy, r * 0.3, top, 0.05, height, brick ? COLOR.stoneFinial : COLOR.spire, false);
}

// ----- 北寺塔 (ISSUES B191): the Blender model in place of addPagoda's look 1 -----
/**
 * The model's triangles laid into the buildings' chunk at the pagoda's middle, turned so its octagon's corners sit on
 * the footprint's (the model has them at 22.5° + 45°k): flat-shaded like the rest of the town, the eaves and the top
 * roof in the town's roof tiles, the plinth in its granite, the rest in the model's own colours.
 */
function addBeisi(builder: MeshBuilder, b: BuildingData, parts: ModelPart[]): void {
  const [cx, cy] = b.pg!;
  // Floodlit by night (ISSUES B191 夜景): the facade shader lights everything within the footprint's corners.
  // (?flood=0: unlit, for the before-and-after pictures.)
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('flood') !== '0') BEISI_FLOOD.value.set(cx, -cy, Math.hypot(b.p[0] - cx, b.p[1] - cy) + 0.3);
  // The footprint corner nearest the octagon's, the turn to put the model's there (within ±22.5°).
  const a0 = Math.atan2(b.p[1] - cy, b.p[0] - cx) - Math.PI / 8;
  const turn = a0 - Math.round(a0 / (Math.PI / 4)) * (Math.PI / 4);
  layPagodaModel(builder, cx, cy, turn, parts);
}

/**
 * A Blender pagoda's triangles (beisiModel.ts) laid into the buildings' chunk at (cx, cy), turned by `turn`: flat-shaded
 * like the rest of the town, the tiles (`tile`) in the town's roof tiles, the plinth (`stone`) in its granite, the rest
 * in the model's own colours; the parts named in `marked` carry `seed` for the facade shader (瑞光塔's eave undersides).
 */
export function layPagodaModel(builder: MeshBuilder, cx: number, cy: number, turn: number, parts: ModelPart[], marked: readonly string[] = [], seed = 0, tag?: { plain: number; roof: number; stone: number }, tints: Readonly<Record<string, THREE.Color>> = {}, kinds: Readonly<Record<string, number>> = {}): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  const at = (pos: Float32Array, k: number) => {
    const e = pos[k], n = -pos[k + 2];
    return v3(cx + e * c - n * s, cy + e * s + n * c, pos[k + 1]);
  };
  const mark: Surface = { kind: 0, seed, uv: [[0, 0], [0, 0], [0, 0]] };
  const own: Surface | undefined = tag && { kind: 0, seed: tag.plain, uv: [[0, 0], [0, 0], [0, 0]] };
  for (const part of parts) {
    // ('tile_f': 瑞光塔's 副阶 tiles, the same atlas under its own tint.)
    // (kinds: another atlas picture for a material, 瑞光塔's pale plinth and its paving.)
    const kind = kinds[part.name] ?? (part.name === 'tile' || part.name === 'tile_f' ? Facade.Roof : part.name === 'stone' ? Facade.Stone : Facade.None);
    const bay = kind ? FACADE_LAYOUT[kind].bay : 1;
    const color = tints[part.name] ?? (kind === Facade.Roof ? TINT.roof[0] : kind ? TINT.neutral : part.color);
    const plain = marked.includes(part.name) ? mark : own;
    const { pos, uv } = part;
    for (let k = 0; k + 8 < pos.length; k += 9) {
      const t = k / 3 * 2;
      const surface: Surface | undefined = kind && uv
        ? { kind, seed: kind === Facade.Roof ? tag?.roof ?? 3 : tag?.stone ?? 5, uv: [[uv[t] / bay, uv[t + 1]], [uv[t + 2] / bay, uv[t + 3]], [uv[t + 4] / bay, uv[t + 5]]] }
        : plain;
      builder.tri(at(pos, k), at(pos, k + 3), at(pos, k + 6), color, undefined, surface);
    }
  }
}

/**
 * 北寺塔's floodlights (B191 夜景; 数艺网 2021-11「苏州报恩寺夜景亮化提升」: the 2021 lighting, white light thrown
 * from far off on the finial, the body tier by tier, the foot and the tiles): three's x and z of the middle and the
 * reach; reach 0, no pagoda model, nothing lit.
 */
const BEISI_FLOOD = { value: new THREE.Vector3(0, 0, 0) };

// ----- 瑞光塔 (ISSUES B196): the Blender model in place of addPagoda's look 2 -----
/**
 * Laid at the pagoda's middle unturned: the model's straight sides already face east, south, west and north, its front
 * to the east (卫星图 rg_sat_tower.png; the footprint is a 19-sided ring, its corners say nothing of the octagon's).
 */
function addRuiguang(builder: MeshBuilder, b: BuildingData, parts: ModelPart[]): void {
  const [cx, cy] = b.pg!;
  // Floodlit by night (B196 夜景): the reach is the model's widest eave corner (8.8 m) and a little; the ground takes
  // only a faint glow from the plinth out to the 园路 (第三轮: the tower stood on black grass). (?flood=0: unlit, for
  // the before-and-after pictures.)
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('flood') !== '0') {
    RUIGUANG_FLOOD.value.set(cx, -cy, 9.1);
    FLOOD_FOOT.value.set(cx, -cy, 7.8, 12.5);
  }
  // The model also brings the paving from the four flights of steps out to the 园路 (第三轮; the 园路 are the
  // generator's, left as they are: ruiguang_pagoda.py WALKS).
  // (第四轮: the rafters lit as the brackets, the boarding between them left darker; the plinth pale fine granite with
  // its 须弥座 mouldings, not the embankments' grey 条石; the paving 青石板.)
  layPagodaModel(builder, cx, cy, 0, parts, ['bracket', 'rafter'], RUIGUANG_UNDER, { plain: RUIGUANG_UNDER + 1, roof: RUIGUANG_UNDER + 2, stone: RUIGUANG_UNDER + 3 },
    { tile_f: RUIGUANG_LOW_TILE, stone: RUIGUANG_PLINTH }, { stone: Facade.Granite, paving: Facade.Paving });
}

/**
 * 瑞光塔's floodlights (B196 夜景; Wikimedia「20240803 Ruiguang Ta」20:58, 扬子晚报 2026-10-21「见光不见灯」): warm
 * gold-orange light thrown up from below, the bracketed undersides of the eaves brightest, walls and railings gold, the
 * tiles darker, the 副阶 and the finial lit too: three's x and z of the middle and the reach (0: nothing lit).
 */
const RUIGUANG_FLOOD = { value: new THREE.Vector3(0, 0, 0) };
/** How much of the floodlight is on (1 always, but for 瑞光塔's midnight legend, ISSUES B197, ruiguangLegend.ts, which dims it). */
export const RUIGUANG_DIM = { value: 1 };
/** The facade seed on 瑞光塔's brackets and eave undersides (untextured), the brightest under the floodlights. */
const RUIGUANG_UNDER = 781;
/**
 * Over the 副阶's tiles (第三轮): the same atlas as the tiers' eaves, a little warmer; its shallow slope faces the sky
 * and came out blue-grey beside the others.
 */
const RUIGUANG_LOW_TILE = new THREE.Color('#ffead2');
/** Over the plinth's fine granite (第四轮: the 条石 came out dark; rg_commons_08 shows a pale, nearly white 须弥座). */
const RUIGUANG_PLINTH = new THREE.Color('#fbf6ee');
/**
 * Where each tier starts (m: the plinth's top, the 2nd to 7th floors, the roof's tip), as ruiguang_pagoda.py prints
 * them (「RG floors」; copy them here when the model's storeys change): the floodlights are on each tier's platform,
 * so a wall is brightest at its foot (第三轮).
 */
const RUIGUANG_FLOORS = [0, 1.2, 8.0, 15.2, 21.6, 27.2, 32.0, 36.3, 44.0];

// ----- 双塔 (ISSUES B199): the Blender model in place of addPagoda's look 0, at both towers -----
/**
 * The two towers by name: the generator gives them no look of their own (serialise.mjs PAGODA_LOOKS has only 北寺塔,
 * 瑞光塔 and 方塔) and the generator is not to be touched for this, so the model is chosen here (a landmark's own code,
 * CLAUDE.md 规范).
 */
const SHUANGTA_NAMES: readonly string[] = ['双塔（东塔）', '双塔（西塔）'];
/**
 * One model laid at each tower's middle unturned: its straight sides face east, south, west and north, a door in the
 * middle of the south face (st_commons_08, _24). Unlit at night: no floodlight on 双塔 could be found (landmarks.md
 * 「清单：双塔」), so no tag and no flood.
 */
/**
 * Over the eaves' tiles (第二轮: the town's roof picture came out a pale grey-brown in the sun, and from afar the eaves
 * all but vanished; st_commons_28 from the air: every eave a broad dark blue-grey band).
 */
const SHUANGTA_TILE = new THREE.Color('#a4a9b3');
function addShuangta(builder: MeshBuilder, b: BuildingData, parts: ModelPart[]): void {
  const [cx, cy] = b.pg!;
  // (第二轮: the stone apron round the foot and the walk out of the south door take the town's paving picture.)
  layPagodaModel(builder, cx, cy, 0, parts, [], 0, undefined, { tile: SHUANGTA_TILE }, { paving: Facade.Paving });
}

// ----- 方塔 (ISSUES B200): the Blender model in place of addPagoda's look 3 -----
/**
 * Laid at the pagoda's middle, turned to the footprint: 方塔 is square and its OSM footprint is the tower's own square
 * (10 m a side, each side about 8° off north-south; ft_sat_tower.png), so the model's straight sides are laid along
 * the footprint's, its door (the middle of the south face, where the steps are) on the side nearest south. Unlit at
 * night: no floodlight on 方塔 could be found (landmarks.md「清单：方塔」), so no flood.
 */
function addFangta(builder: MeshBuilder, b: BuildingData, parts: ModelPart[]): void {
  const [cx, cy] = b.pg!;
  // (The walls on the town's ordinary weathering, rain streaks and damp patches, not OLD_WEAR: that grade's wandering
  // cracks read on the tower as wires or contour lines, 盲判第二轮. The ledges in the same plaster picture, pressed grey,
  // so they are as matte as the wall instead of a bright pale edge catching the sky.)
  layPagodaModel(builder, cx, cy, squareTurn(b.p), parts, [], 0, undefined, FANGTA_TINTS,
    { paving: Facade.Paving, cap: Facade.Stone, wall: Facade.WallPlain, stain: Facade.WallPlain, ledge: Facade.WallPlain });
}

/**
 * (盲判第一轮) The walls in the town's whitewash picture (weathered, rain-streaked, patchy) pressed down to
 * ft_commons_04's grey-white, not a fresh white; under each ledge a darker band of it. The plinth's faces a little
 * darker than its copings and treads, so the three tiers count from the air.
 */
const FANGTA_TINTS: Readonly<Record<string, THREE.Color>> = {
  wall: new THREE.Color('#c6c0b6'),
  stain: new THREE.Color('#9a948a'),
  ledge: new THREE.Color('#8e8a84'),
  stone: new THREE.Color('#aeaca8'),
  cap: new THREE.Color('#f2f0ec'),
};

// ----- 三清殿 (ISSUES B201): the Blender model in place of the generated temple hall -----
/**
 * 玄妙观's main hall, chosen by its name: the generator gives it Temple style and the same g[5] as six other halls, and
 * the generator is not to be touched for this (a landmark's own code, CLAUDE.md 规范). ?hall=old: the old hall.
 */
const SANQING_NAME = '三清殿';
/** The facade seed on the hall's brackets and eave undersides (untextured), the brightest under the floodlights; +1 its
 * other plain faces, +2 its tiles, +3 its walls, doors, columns and stone. */
const SANQING_UNDER = 791;
/**
 * 三清殿's floodlights (B201 夜景; sq_commons_34, 2007-08: the front lit warm, the brackets under the eaves bright, the
 * tiles dark, the stone railings pale; red-poled floodlights in the court in _07, 2013, and _33, 2006; nothing newer
 * found): three's x and z of the middle and the reach (0: nothing lit). Only the hall's own faces (seeds 791–794).
 */
const SANQING_FLOOD = { value: new THREE.Vector3(0, 0, 0) };
/**
 * Halls whose windows stay dark by night (沧浪亭's on the water, the garden shut: B247 第二批 第 10 项): up to four boxes,
 * each map x, y, half length, half width (0: none), and its long axis's cos, sin in map space.
 */
const DARK_HALLS = { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) };
const DARK_HALL_DIRS = { value: [0, 1, 2, 3].map(() => new THREE.Vector2(1, 0)) };
/** Sets DARK_HALLS (canglang.ts canglangClosedBoxes: [x, y, angle, half length, half width] each; past four ignored). */
export function setDarkHalls(boxes: readonly (readonly [number, number, number, number, number])[]): void {
  DARK_HALLS.value.forEach((v, i) => { const b = boxes[i]; v.set(b?.[0] ?? 0, b?.[1] ?? 0, b?.[3] ?? 0, b?.[4] ?? 0); DARK_HALL_DIRS.value[i].set(Math.cos(b?.[2] ?? 0), Math.sin(b?.[2] ?? 0)); });
}
/** The hall's front (the model's -y) as a world x, z direction: the floodlights stand in the court in front only. */
const SANQING_FRONT = { value: new THREE.Vector2(0, 1) };
/**
 * Over the atlas pictures: the tiles pressed to the dark blue-grey of 双塔's (the town's roof picture comes out pale
 * grey-brown in the sun); the plinth's stone grey, its copings and the railings near white (sq_commons_12, _34); the
 * octagonal columns a mid grey (_33); the walls the temple yellow a little warmer (_15).
 */
const SANQING_TINTS: Readonly<Record<string, THREE.Color>> = {
  tile: new THREE.Color('#a4a9b3'),
  stone: new THREE.Color('#b8b6b2'),
  cap: new THREE.Color('#e6e3de'),
  granite: new THREE.Color('#f4f1ea'),
  column: new THREE.Color('#a6a4a0'),
  // (The 月台's slabs paler than the court's paving round them: dark, it read as a pit, 盲判第一轮.)
  moon: new THREE.Color('#d6d2ca'),
};
/** Which atlas picture each of the model's materials takes (sanqing_hall.py names them). */
const SANQING_KINDS: Readonly<Record<string, number>> = {
  stone: Facade.Stone, cap: Facade.Stone, paving: Facade.Paving, moon: Facade.Granite, granite: Facade.Granite, column: Facade.Granite,
  wall: Facade.TempleSide, door: Facade.TempleFront,
};
/** The footprint the hall was laid on (one hall in the town: a second is a mistake in the names, warned of). */
let sanqingAt = '';
/**
 * Laid at the footprint's middle along its long side (about 9° off east-west), the front (the model's -y) to the
 * south, toward 山门. The footprint is the plinth; the 月台's outline and the steps come 5 m and 1.2 m out in front of
 * it on the ground (sanqing_hall.py; the raised 月台 waits for a bigger footprint, 待办 ②).
 */
function addSanqing(builder: MeshBuilder, b: BuildingData, parts: ModelPart[]): void {
  const box = orientedBox(b.p);
  const turn = Math.cos(box.ang) < 0 ? box.ang + Math.PI : box.ang;
  const key = b.p.join(',');
  if (sanqingAt && sanqingAt !== key) console.warn('[buildings] a second 三清殿: only the first is meant', b.p);
  sanqingAt ||= key;
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('flood') !== '0') SANQING_FLOOD.value.set(box.cx, -box.cy, 27);
  SANQING_FRONT.value.set(Math.sin(turn), Math.cos(turn));
  layPagodaModel(builder, box.cx, box.cy, turn, parts, ['soffit', 'bracket'], SANQING_UNDER,
    { plain: SANQING_UNDER + 1, roof: SANQING_UNDER + 2, stone: SANQING_UNDER + 3 }, SANQING_TINTS, SANQING_KINDS);
}

// ----- 盘门 (ISSUES B204): the Blender tower on the barbican's west wall, laid by landmarkGates.ts -----
/** The facade seed on 盘门's eave undersides and brackets; +1 its other plain faces, +2 its tiles, +3 its stone, brick
 * and columns; +4 the base itself (landmarkGates.ts draws it with this seed when the model is in). */
export const PANMEN_UNDER = 811;
/**
 * 盘门's night lights (B204 夜景, the task's list): warm light on the tower's back (west, 「吴中锁钥」) only, inside the
 * inner land gate from its west mouth, and two warm uplights on the ground either side of that mouth washing the wall;
 * no fittings drawn, the rest dark. Three's x and z of the tower's middle and 1 when on; the frame's u as three's x, z.
 */
const PANMEN_FLOOD = { value: new THREE.Vector3(0, 0, 0) };
const PANMEN_U = { value: new THREE.Vector2(1, 0) };
/**
 * 盘门's walls weathered by day (B204 盲判第一轮后, landmarks.md 一级清单 第 12 项; pm_commons_07, _58): streaks of damp run
 * down from under the parapets, the brick blotched darker here and lighter there, patches of yellow-brown rubble where it
 * was mended, dark at the foot. On the upright stone faces in this box only (three's x0, z0, x1, z1: the barbican, the
 * water gates and wall 7's first 70 m east of it); zero, none (?panmen=old).
 */
const PANMEN_WEATHER = { value: new THREE.Vector4(0, 0, 0, 0) };
/** The two water gates (all granite), kept clear of the rubble patches: x0, z0, x1, z1 in three's x, z. */
const PANMEN_WATER = { value: new THREE.Vector4(0, 0, 0, 0) };
/** The inner land gate in the tower's frame (ramparts.ts PAN_BASES 盘门): u of its middle, its half width, its crown, the base's half width and height. */
const PANMEN_DOOR = { u: 2.6, half: 2.1, crown: 5.3, W: 6.5, H: 8.2 };
/** Where the two uplights stand along u, a metre outside each jamb. */
const PANMEN_UPLIGHTS = [PANMEN_DOOR.u - PANMEN_DOOR.half - 1.0, PANMEN_DOOR.u + PANMEN_DOOR.half + 1.0];
/**
 * The red lanterns on the black lamp posts along 盘门's wall tops (B204 盲判第一轮后; pm_commons_05, _63): untextured faces
 * under this seed glow after dark as the street lamps' heads do (landmarks.md 夜景规则: they count as street lamps).
 */
export const LANTERN_GLOW = PANMEN_UNDER + 20;
/** Over the atlas pictures: the tiles the dark blue-grey of the other models'; the base's granite pale, its brick the wall's grey. */
const PANMEN_TINTS: Readonly<Record<string, THREE.Color>> = {
  tile: new THREE.Color('#a4a9b3'),
  stone: new THREE.Color('#b8b6b2'),
  granite: new THREE.Color('#e4e0d8'),
  brick: new THREE.Color('#c2c2bd'),
  column: new THREE.Color('#9a3a2c'),
};
/** Which atlas picture each of the model's materials takes (panmen.py names them). */
const PANMEN_KINDS: Readonly<Record<string, number>> = {
  stone: Facade.Stone, granite: Facade.Granite, brick: Facade.Stone, column: Facade.Granite,
};
/**
 * Lays 盘门's model (beisiModel.ts panmenModel) on its base: the model's x along the frame's -u, its y along -w (the
 * west, outside), so it is turned by the angle of -u; the origin on the ground at the base's middle.
 */
export function layPanmen(builder: MeshBuilder, ox: number, oy: number, ux: number, uy: number, parts: ModelPart[]): void {
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('flood') !== '0') PANMEN_FLOOD.value.set(ox, -oy, 1);
  PANMEN_U.value.set(ux, -uy);
  PANMEN_WEATHER.value.set(ox - 8, -(oy + 17), ox + 72, -(oy - 31));
  PANMEN_WATER.value.set(ox - 1.5, -(oy - 13.1), ox + 19.5, -(oy - 30.6));
  layPagodaModel(builder, ox, oy, Math.atan2(-uy, -ux), parts, ['soffit', 'bracket'], PANMEN_UNDER,
    { plain: PANMEN_UNDER + 1, roof: PANMEN_UNDER + 2, stone: PANMEN_UNDER + 3 }, PANMEN_TINTS, PANMEN_KINDS);
}

// ----- 苏州博物馆 (ISSUES B202): the Blender model in place of addMuseum's 38 buildings -----
/**
 * The museum's 38 buildings (style Museum) are one model (suzhou_museum.py), built from their footprints and roof boxes
 * as the map has them now: laid once, at 中央大厅's roof box middle, unturned, and every other museum building draws
 * nothing. If the map's museum is not the one the model was made from (another count, or no 中央大厅), the old
 * generated museum is drawn instead, with a warning. ?museum=old: the old museum.
 */
const MUSEUM_HALL = '中央大厅';
/** How many museum buildings the model was made from (suzhou_museum.py prints it: MUSEUM buildings 38). */
const MUSEUM_BUILDINGS = 38;
let museumWhole = false;
/** 中央大厅's lobby (ISSUES B203), with the model only. */
let museumLobby: MuseumHall | null = null;
function checkMuseum(world: WorldData): void {
  const all = world.buildings.filter((b) => b.s === BuildingStyle.Museum);
  const halls = all.filter((b) => b.n != null && world.names[b.n] === MUSEUM_HALL && b.g);
  museumWhole = all.length === MUSEUM_BUILDINGS && halls.length === 1;
  museumLobby = museumWhole && museumModel() ? museumHallOf(world) : null;
  if (!museumWhole && museumModel()) console.warn(`[buildings] 苏州博物馆: the map has ${all.length} museum buildings and ${halls.length} 中央大厅, the model was made from ${MUSEUM_BUILDINGS} and 1: drawing the old museum (run blender -b -P scripts/blender/suzhou_museum.py)`);
}
/**
 * The walls plain white, no atlas picture (盲判第一轮: on the whitewash picture, even lifted, the town's streaks and damp
 * read as an old cement wall; the museum's plaster is new and clean, _31, _79, _80): untextured faces take none of the
 * facade shader's weathering. The frames, plinths, copings and eaves and the roofs' stone slabs plain matte greys
 * too (盲判第二、三轮: on the granite and paving pictures the sun's warmth and highlight read beige and tan).
 */
const MUSEUM_TINTS: Readonly<Record<string, THREE.Color>> = {
  wall: new THREE.Color('#ecebe6'),
  // (盲判第二轮: #62666b on the granite picture read nearly black by day; the frames are a mid-dark grey, _31, _80. The
  // roofs read tan in the sun on any atlas picture, its highlight not its colour (#404040 barely darker), so they are a
  // plain matte dark grey, no picture. 盲判第三轮: the frames on the granite picture read beige-grey in the sun, its
  // warmth again; now plain matte too, a little blue in the colour so the warm sun leaves them a neutral dark grey.)
  trim: new THREE.Color('#5c6670'),
  roof: new THREE.Color('#5d5f61'),
};
const MUSEUM_KINDS: Readonly<Record<string, number>> = {};
/**
 * The museum's glass (untextured, its uv metres along the pane and up from the ground): MUSEUM_GLASS mirrors the street
 * and the sky over a dark room by day and stays dark by night; MUSEUM_GLASS + 1, the glass at the back of 中央大厅
 * toward the pond, the same by day and by night the lit hall seen through it (sb_commons_77, 2025): a warm wood ceiling
 * with rows of lights, brighter up under it, people dark against the lower half. The street side stays dark: no night
 * photograph or lighting report of it found (landmarks.md「一级清单：苏州博物馆（院外）」).
 */
const MUSEUM_GLASS = 801;
const MUSEUM_GLASS_SEEDS: Readonly<Record<string, number>> = { pane: MUSEUM_GLASS, glass: MUSEUM_GLASS, lit: MUSEUM_GLASS + 1, front: MUSEUM_GLASS + 2 };
/**
 * 中央大厅's lobby (ISSUES B203): its inner walls, ceilings, louvres and floor (MUSEUM_ROOM), and the skylight's frosted
 * glass (MUSEUM_ROOM + 1). Under the roof the sun never reaches them: the shader gives them the daylight coming in by the
 * glass walls and the skylight, and by night the lobby's warm lights (_77; the glass at the back already shows them).
 */
const MUSEUM_ROOM = 805;
const MUSEUM_ROOM_SEEDS: Readonly<Record<string, number>> = { inwall: MUSEUM_ROOM, ceil: MUSEUM_ROOM, wood: MUSEUM_ROOM, woodback: MUSEUM_ROOM, sky: MUSEUM_ROOM + 1 };
/** The lobby's surfaces carry how far north they are in the hall (its frame's v, -7 at the street front to 7 at the pond) for the night light. */
function roomUv(hall: MuseumHall | null, ...xy: number[]): [number, number][] {
  const v = (i: number) => (hall ? hall.local(xy[i * 2], xy[i * 2 + 1])[1] : 0);
  return [[v(0), 0], [v(1), 0], [v(2), 0]];
}
/** How much of its own colour the lobby gives back by day (the light in by the glass and the skylight) and by night (its lamps). */
const MUSEUM_DAYFILL = 0.35;
const MUSEUM_NIGHTFILL = 0.5;
function addMuseumModel(builder: MeshBuilder, b: BuildingData, parts: ModelPart[], hall: MuseumHall | null): void {
  const cx = b.g![0], cy = b.g![1];
  const at = (pos: Float32Array, k: number) => v3(cx + pos[k], cy - pos[k + 2], pos[k + 1]);
  for (const part of parts) {
    const kind = MUSEUM_KINDS[part.name] ?? Facade.None;
    const glass = MUSEUM_GLASS_SEEDS[part.name];
    const room = MUSEUM_ROOM_SEEDS[part.name];
    const bay = kind ? FACADE_LAYOUT[kind].bay : 1;
    const color = MUSEUM_TINTS[part.name] ?? (kind ? TINT.neutral : part.color);
    const { pos, uv } = part;
    for (let k = 0; k + 8 < pos.length; k += 9) {
      const t = (k / 3) * 2;
      const surface: Surface | undefined = kind && uv
        ? { kind, seed: 5, uv: [[uv[t] / bay, uv[t + 1]], [uv[t + 2] / bay, uv[t + 3]], [uv[t + 4] / bay, uv[t + 5]]] }
        : glass && uv ? { kind: 0, seed: glass, uv: [[uv[t], uv[t + 1]], [uv[t + 2], uv[t + 3]], [uv[t + 4], uv[t + 5]]] }
        : room ? { kind: 0, seed: room, uv: roomUv(hall, cx + pos[k], cy - pos[k + 2], cx + pos[k + 3], cy - pos[k + 5], cx + pos[k + 6], cy - pos[k + 8]) } : undefined;
      builder.tri(at(pos, k), at(pos, k + 3), at(pos, k + 6), color, undefined, surface);
    }
  }
  if (hall) addMuseumLobbyFloor(builder, b, hall);
}

/** The lobby's floor tiles (_15: dark blue-grey polished stone, a lighter band now and then), 0.8 m in the hall's frame. */
const LOBBY_TILES = [new THREE.Color('#3b4149'), new THREE.Color('#434a53')];
const LOBBY_BAND = new THREE.Color('#6d737a');
/** The terrace (_73, _20): pale granite deck and edge, a low grey stone kerb and a dark steel rail on posts. */
const TERRACE_STONE = new THREE.Color('#9a9c9b');
const TERRACE_SIDE = new THREE.Color('#77797a');
const TERRACE_RAIL = new THREE.Color('#4a4d50');
/**
 * 中央大厅's lobby floor and the terrace behind it over the pond (ISSUES B203), at the heights museumHall.ts gives the
 * terrain (HALL_FLOOR, from surfaceLevels). The floor: the footprint's ring clipped into tiles in the hall's frame. The
 * terrace: deck from the back wall out over the water, its sides down into the water, a kerb and a rail round it.
 */
function addMuseumLobbyFloor(builder: MeshBuilder, b: BuildingData, hall: MuseumHall): void {
  const y = HALL_FLOOR;
  // The footprint in the hall's frame, then each 0.8 m tile clipped to it (Sutherland–Hodgman against its convex hull:
  // the ring's notches are a few centimetres, under the walls).
  const pts: [number, number][] = [];
  for (let i = 0; i < b.p.length; i += 2) pts.push(hall.local(b.p[i], b.p[i + 1]));
  const hull = convexHull(pts);
  const clip = (poly: [number, number][]): [number, number][] => {
    let out = poly;
    for (let i = 0; i < hull.length && out.length; i++) {
      const [ax, ay] = hull[i], [bx, by] = hull[(i + 1) % hull.length];
      const side = (p: [number, number]) => (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax);
      const inp = out;
      out = [];
      for (let k = 0; k < inp.length; k++) {
        const p = inp[k], q = inp[(k + 1) % inp.length], sp = side(p), sq = side(q);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
    }
    return out;
  };
  const T = 0.8;
  for (let u = -6; u < 6; u += T) {
    for (let v = -7.2; v < 7.2; v += T) {
      const iu = Math.round(u / T), iv = Math.round(v / T);
      const band = iv % 4 === 0;
      const tile = clip([[u, v], [u + T, v], [u + T, v + T], [u, v + T]]);
      if (tile.length < 3) continue;
      const color = band ? LOBBY_BAND : LOBBY_TILES[(iu + iv) & 1];
      const p = tile.map(([tu, tv]) => { const [x, yy] = hall.at(tu, tv); return v3(x, yy, y); });
      for (let k = 1; k + 1 < p.length; k++) {
        builder.tri(p[0], p[k + 1], p[k], color, UP, { kind: 0, seed: MUSEUM_ROOM, uv: [[tile[0][1], 0], [tile[k + 1][1], 0], [tile[k][1], 0]] });
      }
    }
  }
  // The terrace.
  const P = (u: number, v: number, z: number) => { const [x, yy] = hall.at(u, v); return v3(x, yy, z); };
  const U = TERRACE_U, V0 = 7.0, V1 = TERRACE_V, low = WATER_LEVEL - 0.4;
  builder.quad(P(-U, V0, y), P(U, V0, y), P(U, V1, y), P(-U, V1, y), TERRACE_STONE, UP);
  const sides: [number, number, number, number][] = [[-U, V1, U, V1], [U, V1, U, V0 - 0.5], [-U, V0 - 0.5, -U, V1]];
  for (const [u0, v0, u1, v1] of sides) builder.quad(P(u0, v0, low), P(u1, v1, low), P(u1, v1, y), P(u0, v0, y), TERRACE_SIDE);
  // Kerb (0.3 wide, 0.16 high) along the three water sides, and the rail: posts every metre or so and a top bar.
  const K = 0.3, kz = y + 0.16, ru = U - RAIL_IN, rv = V1 - RAIL_IN, top = y + RAIL_TOP;
  const kerb = (u0: number, v0: number, u1: number, v1: number) => {
    const a = [P(u0, v0, y), P(u1, v0, y), P(u1, v1, y), P(u0, v1, y)], c = [P(u0, v0, kz), P(u1, v0, kz), P(u1, v1, kz), P(u0, v1, kz)];
    builder.quad(c[0], c[1], c[2], c[3], TERRACE_STONE, UP);
    for (let i = 0; i < 4; i++) builder.quad(a[i], a[(i + 1) % 4], c[(i + 1) % 4], c[i], TERRACE_SIDE);
  };
  kerb(-U, V1 - K, U, V1);
  kerb(-U, 6.6, -U + K, V1 - K);
  kerb(U - K, 6.6, U, V1 - K);
  const bar = (u0: number, v0: number, u1: number, v1: number, z0: number, z1: number) => {
    const a = [P(u0, v0, z0), P(u1, v0, z0), P(u1, v1, z0), P(u0, v1, z0)], c = [P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1)];
    builder.quad(c[0], c[1], c[2], c[3], TERRACE_RAIL, UP);
    for (let i = 0; i < 4; i++) builder.quad(a[i], a[(i + 1) % 4], c[(i + 1) % 4], c[i], TERRACE_RAIL);
  };
  const w = 0.03;
  bar(-ru - w, rv - w, ru + w, rv + w, top - 0.05, top);
  bar(-ru - w, 6.6, -ru + w, rv + w, top - 0.05, top);
  bar(ru - w, 6.6, ru + w, rv + w, top - 0.05, top);
  const posts: [number, number][] = [];
  for (let k = 0; k <= 6; k++) posts.push([-ru + (2 * ru * k) / 6, rv]);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) posts.push([s * ru, 6.8 + ((rv - 6.8) * k) / 3]);
  for (const [pu, pv] of posts) bar(pu - w, pv - w, pu + w, pv + w, kz, top - 0.05);
}

/** Convex hull of points (monotone chain), counter-clockwise. */
function convexHull(pts: [number, number][]): [number, number][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** A square footprint's turn off the axes (-45° to 45°): the mean of its sides' angles, each folded to a quarter turn. */
function squareTurn(ring: number[]): number {
  const n = ring.length / 2;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j * 2] - ring[i * 2], dy = ring[j * 2 + 1] - ring[i * 2 + 1];
    // (Four times the angle: the four sides of a square all point the same way.)
    const a = Math.atan2(dy, dx) * 4, l = Math.hypot(dx, dy);
    sx += Math.cos(a) * l;
    sy += Math.sin(a) * l;
  }
  return Math.atan2(sy, sx) / 4;
}

/** Minimum-area oriented box of a flat ring: centre, angle of the long side, half extents. */
function orientedBox(ring: number[]): { cx: number; cy: number; ang: number; hl: number; hw: number } {
  const n = ring.length / 2;
  let best = { area: Infinity, ang: 0, minU: 0, maxU: 0, minV: 0, maxV: 0 };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ang = Math.atan2(ring[j * 2 + 1] - ring[i * 2 + 1], ring[j * 2] - ring[i * 2]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], y = ring[k * 2 + 1];
      const u = x * c + y * s, v = -x * s + y * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) best = { area, ang, minU, maxU, minV, maxV };
  }
  let { ang } = best;
  const cu = (best.minU + best.maxU) / 2, cv = (best.minV + best.maxV) / 2;
  const c = Math.cos(ang), s = Math.sin(ang);
  let hl = (best.maxU - best.minU) / 2, hw = (best.maxV - best.minV) / 2;
  const cx = cu * c - cv * s, cy = cu * s + cv * c;
  if (hw > hl) { [hl, hw] = [hw, hl]; ang += Math.PI / 2; }
  return { cx, cy, ang, hl, hw };
}

/**
 * Suzhou Museum (贝聿铭, 2006): white walls framed in dark grey stone along
 * their tops, bases and corners, under grey geometric roofs that stop short
 * of a ridge in a glass skylight. The entrance hall (`tiered`) carries a
 * second, diamond-set glass pyramid on top.
 */
/**
 * The museum's main gate on 东北街: a white gatehouse whose deep portal is
 * framed in dark granite, with glass doors at the back of the recess, under a
 * grey gabled roof whose street-facing gable is glazed and steel-framed in
 * stepped triangles, the old gatehouse (门楼) redrawn in Pei's geometry.
 * Box from b.g; the street is on its -v side.
 */
function addMuseumGate(builder: MeshBuilder, b: BuildingData): void {
  const [cx, cy, ang, hl, hw] = b.g!;
  const H = b.h;
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u: number, v: number, y: number) => v3(cx + u * c - v * s, cy + u * s + v * c, y);
  const N = (du: number, dv: number, dy = 0) => v3(du * c - dv * s, du * s + dv * c, dy);
  const wall = COLOR.museumWall, trim = COLOR.museumTrim, roof = COLOR.museumRoof;
  /** Box from (u0, v0, y0) to (u1, v1, y1), all six faces but the bottom. */
  const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, color: THREE.Color) => {
    builder.quad(P(u0, v0, y0), P(u1, v0, y0), P(u1, v0, y1), P(u0, v0, y1), color, N(0, -1));
    builder.quad(P(u1, v1, y0), P(u0, v1, y0), P(u0, v1, y1), P(u1, v1, y1), color, N(0, 1));
    builder.quad(P(u1, v0, y0), P(u1, v1, y0), P(u1, v1, y1), P(u1, v0, y1), color, N(1, 0));
    builder.quad(P(u0, v1, y0), P(u0, v0, y0), P(u0, v0, y1), P(u0, v1, y1), color, N(-1, 0));
    builder.quad(P(u0, v0, y1), P(u1, v0, y1), P(u1, v1, y1), P(u0, v1, y1), color, UP);
  };
  const pw = Math.min(hl * 0.9, 6.4) / 2, ph = Math.min(4.4, H - 1.6), depth = Math.min(1.6, hw * 0.4);
  const front = -hw;
  // Back and side walls; the front is two piers and a lintel round the portal.
  builder.quad(P(hl, hw, 0), P(-hl, hw, 0), P(-hl, hw, H), P(hl, hw, H), wall, N(0, 1));
  builder.quad(P(hl, front, 0), P(hl, hw, 0), P(hl, hw, H), P(hl, front, H), wall, N(1, 0));
  builder.quad(P(-hl, hw, 0), P(-hl, front, 0), P(-hl, front, H), P(-hl, hw, H), wall, N(-1, 0));
  builder.quad(P(-hl, front, 0), P(-pw, front, 0), P(-pw, front, H), P(-hl, front, H), wall, N(0, -1));
  builder.quad(P(pw, front, 0), P(hl, front, 0), P(hl, front, H), P(pw, front, H), wall, N(0, -1));
  builder.quad(P(-pw, front, ph), P(pw, front, ph), P(pw, front, H), P(-pw, front, H), wall, N(0, -1));
  // The recess: granite cheeks and soffit, glass doors at the back with steel mullions and a transom.
  const back = front + depth;
  builder.quad(P(-pw, back, 0), P(-pw, front, 0), P(-pw, front, ph), P(-pw, back, ph), trim, N(1, 0));
  builder.quad(P(pw, front, 0), P(pw, back, 0), P(pw, back, ph), P(pw, front, ph), trim, N(-1, 0));
  builder.quad(P(-pw, back, ph), P(pw, back, ph), P(pw, front, ph), P(-pw, front, ph), trim, N(0, 0, -1));
  builder.quad(P(-pw, back, 0), P(pw, back, 0), P(pw, back, ph), P(-pw, back, ph), COLOR.glassDark, N(0, -1));
  const bays = Math.max(2, Math.round((2 * pw) / 1.3));
  for (let k = 0; k <= bays; k++) {
    const u = -pw + (2 * pw * k) / bays;
    box(u - 0.06, u + 0.06, back - 0.08, back, 0, ph, trim);
  }
  box(-pw, pw, back - 0.08, back, 2.7, 2.82, trim);
  // Granite surround standing proud of the wall, a band along the top, the plinth, and a step.
  const f = 0.5, proud = 0.22;
  box(-pw - f, -pw, front - proud, front, 0, ph + f, trim);
  box(pw, pw + f, front - proud, front, 0, ph + f, trim);
  box(-pw - f, pw + f, front - proud, front, ph, ph + f, trim);
  box(-hl - 0.03, hl + 0.03, front - 0.06, hw + 0.03, H - 0.5, H, trim);
  box(-hl - 0.03, hl + 0.03, front - 0.06, hw + 0.03, 0, 0.4, trim);
  box(-pw - 1, pw + 1, front - 1.6, front - proud, 0, 0.16, COLOR.baseStone);
  // Gabled roof, ridge running back from the street, eaves overhanging a little.
  const o = 0.45, R = Math.min(hl * 0.62, 3.6), top = H + R;
  const v0 = front - 0.35, v1 = hw + 0.35;
  builder.quad(P(-hl - o, v0, H), P(-hl - o, v1, H), P(0, v1, top), P(0, v0, top), roof, N(-R, 0, hl + o));
  builder.quad(P(hl + o, v1, H), P(hl + o, v0, H), P(0, v0, top), P(0, v1, top), roof, N(R, 0, hl + o));
  builder.quad(P(-hl - o, v0, H - 0.25), P(hl + o, v0, H - 0.25), P(hl + o, v1, H - 0.25), P(-hl - o, v1, H - 0.25), trim, N(0, 0, -1));
  for (const [u, du] of [[-hl - o, -1], [hl + o, 1]] as const) builder.quad(P(u, v0, H - 0.25), P(u, v1, H - 0.25), P(u, v1, H), P(u, v0, H), trim, N(du, 0));
  box(-0.12, 0.12, v0, v1, top - 0.05, top + 0.16, COLOR.museumEdge);
  // The gables: glass in front, set in stepped steel triangles; white at the back.
  builder.tri(P(-hl, front, H), P(hl, front, H), P(0, front, top), COLOR.glass, N(0, -1));
  builder.tri(P(hl, hw, H), P(-hl, hw, H), P(0, hw, top), wall, N(0, 1));
  const rake = (k: number, w: number) => {
    // A triangle frame k of the way in from the gable's edges, its members w thick.
    const bl = P(-hl * k, front - 0.05, H + (R * (1 - k)) * 0.35), br = P(hl * k, front - 0.05, H + (R * (1 - k)) * 0.35);
    const ap = P(0, front - 0.05, top - (R * (1 - k)) * 0.55);
    const n = N(0, -1);
    for (const [a, z] of [[bl, br], [br, ap], [ap, bl]] as const) {
      // A flat member lying in the gable's plane.
      const side = z.clone().sub(a).cross(n).normalize().multiplyScalar(w / 2);
      builder.quad(a.clone().sub(side), z.clone().sub(side), z.clone().add(side), a.clone().add(side), trim, n);
    }
  };
  for (const [k, w] of [[1, 0.22], [0.66, 0.1], [0.34, 0.08]] as const) rake(k, w);
  box(-0.05, 0.05, front - 0.1, front - 0.02, H, top - 0.1, trim);
}

function addMuseum(builder: MeshBuilder, b: BuildingData, tiered: boolean): void {
  if (b.g?.[5] === RoofKind.Gate) {
    addMuseumGate(builder, b);
    return;
  }
  const H = b.h;
  for (const ring of [b.p, ...(b.hl ?? [])]) {
    addRing(builder, ring, 0, H, COLOR.museumWall, () => Facade.None, 0);
    // Stone trim, standing just proud of the wall.
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.3) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, ox = uy * 0.03, oy = -ux * 0.03;
      const out = v3(uy, -ux);
      const band = (t0: number, t1: number, y0: number, y1: number) => builder.quad(
        v3(ax + ux * t0 + ox, ay + uy * t0 + oy, y0), v3(ax + ux * t1 + ox, ay + uy * t1 + oy, y0),
        v3(ax + ux * t1 + ox, ay + uy * t1 + oy, y1), v3(ax + ux * t0 + ox, ay + uy * t0 + oy, y1), COLOR.museumTrim, out);
      band(0, len, H - 0.42, H);
      band(0, len, 0, 0.3);
      const w = Math.min(0.32, len / 4);
      band(0, w, 0.3, H - 0.42);
      band(len - w, len, 0.3, H - 0.42);
      // Long gallery walls get a horizontal grey line at sill height, as the museum's do.
      if (len > 12) band(0, len, H * 0.45, H * 0.45 + 0.14);
    }
  }
  if (!b.g) {
    addFlatPolygon(builder, b.p, b.hl, H, COLOR.museumRoof);
    return;
  }
  const [cx, cy, ang, hl, hw] = b.g;
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u: number, v: number, y: number) => v3(cx + u * c - v * s, cy + u * s + v * c, y);
  const o = 0.3, L = hl + o, W = hw + o;
  const rise = Math.min(hw * 0.8, 4.2);
  const t = tiered ? 0.5 : 0.65;
  const iL = Math.max(L - W * t, 0.3), iW = W * (1 - t), topY = H + rise * t;
  // Fascia round the eaves.
  for (const [u0, v0, u1, v1, du, dv] of [[-L, -W, L, -W, 0, -1], [L, -W, L, W, 1, 0], [L, W, -L, W, 0, 1], [-L, W, -L, -W, -1, 0]] as const) {
    builder.quad(P(u0, v0, H - 0.3), P(u1, v1, H - 0.3), P(u1, v1, H + 0.05), P(u0, v0, H + 0.05), COLOR.museumTrim, v3(du * c - dv * s, du * s + dv * c));
  }
  builder.quad(P(-L, -W, H - 0.3), P(L, -W, H - 0.3), P(L, W, H - 0.3), P(-L, W, H - 0.3), COLOR.museumTrim, UP.clone().negate());
  // Four planes up to the skylight, with light hip lines.
  const sideN = (du: number, dv: number) => v3(du * c - dv * s, du * s + dv * c).add(UP);
  builder.quad(P(-L, -W, H + 0.05), P(L, -W, H + 0.05), P(iL, -iW, topY), P(-iL, -iW, topY), COLOR.museumRoof, sideN(0, -1));
  builder.quad(P(-L, W, H + 0.05), P(L, W, H + 0.05), P(iL, iW, topY), P(-iL, iW, topY), COLOR.museumRoof, sideN(0, 1));
  builder.quad(P(L, -W, H + 0.05), P(L, W, H + 0.05), P(iL, iW, topY), P(iL, -iW, topY), COLOR.museumRoof, sideN(1, 0));
  builder.quad(P(-L, -W, H + 0.05), P(-L, W, H + 0.05), P(-iL, iW, topY), P(-iL, -iW, topY), COLOR.museumRoof, sideN(-1, 0));
  for (const su of [1, -1]) for (const sv of [1, -1]) {
    const a = P(su * L, sv * W, H + 0.05), bb = P(su * iL, sv * iW, topY);
    const d = bb.clone().sub(a);
    const side = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(0.07);
    const lift = new THREE.Vector3(0, 0.04, 0);
    builder.quad(a.clone().sub(side).add(lift), bb.clone().sub(side).add(lift), bb.clone().add(side).add(lift), a.clone().add(side).add(lift), COLOR.museumEdge, UP);
  }
  // Frame round the skylight.
  for (const [u0, v0, u1, v1] of [[-iL, -iW, iL, -iW], [iL, -iW, iL, iW], [iL, iW, -iL, iW], [-iL, iW, -iL, -iW]]) {
    builder.quad(P(u0, v0, topY), P(u1, v1, topY), P(u1, v1, topY + 0.18), P(u0, v0, topY + 0.18), COLOR.museumEdge, v3(1, 0));
  }
  if (!tiered) {
    // A low glazed ridge.
    const gy = topY + Math.min(1.1, iW * 0.8);
    builder.quad(P(-iL, -iW, topY + 0.18), P(iL, -iW, topY + 0.18), P(iL, 0, gy), P(-iL, 0, gy), COLOR.glass, sideN(0, -1));
    builder.quad(P(-iL, iW, topY + 0.18), P(iL, iW, topY + 0.18), P(iL, 0, gy), P(-iL, 0, gy), COLOR.glass, sideN(0, 1));
    for (const su of [1, -1]) builder.tri(P(su * iL, -iW, topY + 0.18), P(su * iL, iW, topY + 0.18), P(su * iL, 0, gy), COLOR.glass, v3(su * c, su * s));
    for (let k = -iL; k <= iL + 0.01; k += Math.max(1.2, (2 * iL) / Math.max(1, Math.round(iL)))) {
      for (const sv of [1, -1]) addHipLine(builder, P(k, sv * iW, topY + 0.2), P(k, 0, gy), 0.03);
    }
    return;
  }
  // The entrance hall: grey corners round a diamond-set glass pyramid.
  const ty = topY + 0.18;
  for (const su of [1, -1]) for (const sv of [1, -1]) builder.tri(P(su * iL, sv * iW, ty), P(su * iL, 0, ty), P(0, sv * iW, ty), COLOR.museumRoof, UP);
  const apex = P(0, 0, ty + Math.max(iL, iW) * 1.1);
  const corners = [P(iL, 0, ty), P(0, iW, ty), P(-iL, 0, ty), P(0, -iW, ty)];
  for (let i = 0; i < 4; i++) {
    const a = corners[i], bb = corners[(i + 1) % 4];
    builder.tri(a, bb, apex, COLOR.glass, a.clone().add(bb).multiplyScalar(0.5).sub(P(0, 0, ty)).setY(0.6));
    addHipLine(builder, a, apex, 0.06);
  }
}

/**
 * 苏州站: glass-walled halls under a row of big grey pitched roofs, their
 * white gable ends to the town, as the station's roofline echoes the old
 * town's.
 */
function addStation(builder: MeshBuilder, b: BuildingData, index: number): void {
  const wallH = Math.min(14, b.h * 0.6);
  addRing(builder, b.p, 0, wallH, TINT.neutral, () => Facade.Commercial, index);
  addFlatPolygon(builder, b.p, b.hl, wallH, COLOR.concreteRoof);
  const o = orientedBox(b.p);
  const c = Math.cos(o.ang), s = Math.sin(o.ang);
  const P = (u: number, v: number, y: number) => v3(o.cx + u * c - v * s, o.cy + u * s + v * c, y);
  const n = Math.max(1, Math.round((2 * o.hl) / 22));
  const span = (2 * o.hl) / n;
  const rise = Math.min(span * 0.42, b.h - wallH);
  const ring = b.p, m = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const uc = -o.hl + (i + 0.5) * span;
    // Where the line u = uc crosses the footprint.
    let v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const ax = ring[k * 2] - o.cx, ay = ring[k * 2 + 1] - o.cy, bx = ring[j * 2] - o.cx, by = ring[j * 2 + 1] - o.cy;
      const au = ax * c + ay * s, av = -ax * s + ay * c, bu = bx * c + by * s, bv = -bx * s + by * c;
      if ((au - uc) * (bu - uc) > 0 || au === bu) continue;
      const v = av + ((uc - au) / (bu - au)) * (bv - av);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    if (!(v1 - v0 > 8)) continue;
    const a = uc - span / 2 + 0.4, z = uc + span / 2 - 0.4, va = v0 + 1, vz = v1 - 1;
    const slant = Math.hypot(span / 2, rise);
    for (const su of [-1, 1]) {
      const e = su < 0 ? a : z;
      builder.quad(P(e, va - 1.5, wallH), P(e, vz + 1.5, wallH), P(uc, vz + 1.5, wallH + rise), P(uc, va - 1.5, wallH + rise), COLOR.stationRoof, v3(su * c, su * s).add(UP),
        { kind: Facade.Roof, seed: index, uv: [[0, 0], [(vz - va + 3) / 2, 0], [(vz - va + 3) / 2, slant], [0, slant]] });
    }
    for (const v of [va - 1.5, vz + 1.5]) {
      const facing = v3(-s * Math.sign(v), c * Math.sign(v));
      const bays = (z - a) / FACADE_LAYOUT[Facade.Commercial].bay;
      builder.tri(P(a, v, wallH), P(z, v, wallH), P(uc, v, wallH + rise), TINT.neutral, facing,
        { kind: Facade.Commercial, seed: index, uv: [[0, wallH], [bays, wallH], [bays / 2, wallH + rise]] });
    }
    const vm = (va + vz) / 2;
    addRidge(builder, (u, v, y) => P(uc + v, vm + u, y), (vz - va) / 2 + 1.4, wallH + rise - 0.05, v3(c, s));
  }
}

/**
 * Garden pavilion (亭): columns on a stone base, open all round, under a
 * pointed roof (攒尖) with swept-up corners and a finial; long ones get a
 * hip-and-gable roof instead.
 */
function addPavilion(builder: MeshBuilder, b: BuildingData, index: number, base: number): void {
  const ring = b.p, n = ring.length / 2;
  const [cx, cy] = centroid(ring);
  const plinth = 0.35;
  addRing(builder, ring, base < 0 ? base : 0, plinth, COLOR.plinth, () => Facade.None, 0);
  addFlatPolygon(builder, ring, undefined, plinth, COLOR.plinth);
  const colTop = Math.max(2.7, Math.min(b.h - 0.5, 3.2));
  for (let i = 0; i < n; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1];
    const d = Math.hypot(cx - x, cy - y) || 1, k = Math.min(0.25, d * 0.3) / d;
    addRoofBox(builder, x + (cx - x) * k, y + (cy - y) * k, 0, 0.11, 0.11, plinth, colTop, COLOR.column);
  }
  // Beam round the column tops, and the ceiling.
  addRing(builder, ring, colTop - 0.3, colTop, COLOR.column, () => Facade.None, 0);
  addFlatPolygon(builder, ring, undefined, colTop - 0.02, COLOR.ceiling);
  const o = orientedBox(ring);
  if (o.hl > o.hw * 1.7 && o.hw > 0.8) {
    addPitchedRoof(builder, [o.cx, o.cy, o.ang, o.hl, o.hw, RoofKind.HipGable], colTop, COLOR.column, Facade.None, pick(TINT.roof, index), index % 4093);
    return;
  }
  // Eave corners pushed out from the centre; the roof rises to a point.
  let radius = 0;
  for (let i = 0; i < n; i++) radius = Math.max(radius, Math.hypot(ring[i * 2] - cx, ring[i * 2 + 1] - cy));
  const eaveY = colTop - 0.1, apexY = colTop + radius * 0.9 + 0.6;
  const eave: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1], d = Math.hypot(x - cx, y - cy) || 1;
    eave.push(v3(x + ((x - cx) / d) * 0.75, y + ((y - cy) / d) * 0.75, eaveY));
  }
  const apex = v3(cx, cy, apexY);
  const bay = FACADE_LAYOUT[Facade.Roof].bay;
  for (let i = 0; i < n; i++) {
    const a = eave[i], bb = eave[(i + 1) % n];
    const w = a.distanceTo(bb) / bay, h = a.clone().add(bb).multiplyScalar(0.5).distanceTo(apex);
    builder.tri(a, bb, apex, pick(TINT.roof, index), a.clone().add(bb).multiplyScalar(0.5).sub(apex).setY(0).normalize().setY(0.8),
      { kind: Facade.Roof, seed: index % 4093, uv: [[0, 0], [w, 0], [w / 2, h]] });
    addHipLine(builder, a, apex, 0.08);
    // The corner sweeps up and out.
    const out = a.clone().sub(apex).setY(0).normalize();
    builder.tri(a, a.clone().addScaledVector(out, 0.6).setY(eaveY + 0.65), a.clone().lerp(apex, 0.18), COLOR.ridge, UP);
  }
  addOctFrustum(builder, cx, cy, 0.22, apexY - 0.05, 0.05, apexY + 0.7, COLOR.ridge, false);
}

/** A per-building random number in [0, 1) for choice `k`. */
/**
 * A building's dice seed from where it stands (its corners' mean, to 0.5 m), not its place in the list: removing or
 * adding one building in build-mini used to shift every later index and re-roll roofs, walls and shutters across the
 * whole town (ISSUES B134). 21 bits, so pick()'s product stays exact. Copied in scripts/lib/geometry.mjs positionSeed.
 */
export function positionSeed(p: ArrayLike<number>): number {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) { x += p[i * 2]; y += p[i * 2 + 1]; }
  const h = Math.imul(Math.round((x / n) * 2), 73856093) ^ Math.imul(Math.round((y / n) * 2), 19349663);
  return (h >>> 0) & 0x1fffff;
}

function rand(index: number, k: number): number {
  return ((Math.imul(index + 1, 2654435761) ^ Math.imul(k + 7, 40503)) >>> 0) / 4294967296;
}

/** Calls fn for each edge of a ring: endpoints, length, unit direction and outward normal (right of the edge). */
function forEdges(ring: number[], fn: (i: number, ax: number, ay: number, bx: number, by: number, len: number, ux: number, uy: number, nx: number, ny: number) => void): void {
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    fn(i, ax, ay, bx, by, len, ux, uy, uy, -ux);
  }
}

/** The plinths' cement greys (B272), one a house. */
const PLINTH_GREYS = [new THREE.Color('#77746c'), new THREE.Color('#6b6a65'), new THREE.Color('#858278')];

/** Stone base course (勒脚) standing just proud of the walls, broken by the shop openings; not on the edges `skip` says. */
function addPlinth(builder: MeshBuilder, ring: number[], height: number, shopsOn?: (edge: number) => Shop[] | undefined, skip?: (edge: number) => boolean, index?: number): void {
  // (B272, structure 0.7: one height, one grey and 4 cm proud on every house, a flat band meeting the wall in a hard
  // line. Now each house its own, by its position (dice-by-position): up to 6 cm higher (more would cover the doors painted over it), 4–7 cm proud, one of three
  // cement greys, and a sloped top back to the wall, which catches the sky; the shader puts damp, moss and patching on it.)
  const vary = BUILD_KNOB.plinth && index !== undefined;
  if (vary) height += 0.06 * rand(index, 951);
  const o = vary ? 0.04 + 0.03 * rand(index, 952) : 0.04;
  const color = vary ? PLINTH_GREYS[Math.floor(rand(index, 953) * PLINTH_GREYS.length)] : COLOR.baseStone;
  // (aFUV.y the height over the plinth's foot on its face, 0 at its outer edge to 1 at the wall on its top: the damp
  // measured from the ground the house stands on, not from the world's zero; B272 评审.)
  const mark = (y0: number, y1: number): Surface | undefined => (vary ? { kind: 0, seed: PLINTH_FACE, uv: [[0, y0], [0, y0], [0, y1], [0, y1]] } : undefined);
  forEdges(ring, (i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
    if (skip?.(i)) return;
    const run = (t0: number, t1: number) => {
      if (t1 - t0 < 0.02) return;
      const x0 = ax + ux * t0 + nx * o, y0 = ay + uy * t0 + ny * o, x1 = ax + ux * t1 + nx * o, y1 = ay + uy * t1 + ny * o;
      builder.quad(v3(x0, y0, 0), v3(x1, y1, 0), v3(x1, y1, height), v3(x0, y0, height), color, v3(nx, ny), mark(0, height));
      if (vary) {
        // The top, sloped back up to the wall (wall side 3 cm higher), so the rain runs off it.
        const wx0 = ax + ux * t0, wy0 = ay + uy * t0, wx1 = ax + ux * t1, wy1 = ay + uy * t1;
        builder.quad(v3(x0, y0, height), v3(x1, y1, height), v3(wx1, wy1, height + 0.03), v3(wx0, wy0, height + 0.03), color, v3(nx * 0.6, ny * 0.6).add(UP), mark(0, 1));
      }
    };
    let t = 0;
    for (const s of shopsOn?.(i) ?? []) {
      const tc = (s.cx - ax) * ux + (s.cy - ay) * uy;
      run(t, tc + s.open0);
      t = tc + s.open1;
    }
    run(t, len);
  });
}

/** Box on a wall: centre (x, y) on the wall line, `along`/`up`/`depth` half sizes, sticking out along (nx, ny). */
function addWallBox(builder: MeshBuilder, x: number, y: number, ux: number, uy: number, nx: number, ny: number, z0: number, z1: number, along: number, depth: number, color: THREE.Color, face?: THREE.Color): void {
  const P = (a: number, d: number, z: number) => v3(x + ux * a + nx * d, y + uy * a + ny * d, z);
  builder.quad(P(-along, depth, z0), P(along, depth, z0), P(along, depth, z1), P(-along, depth, z1), face ?? color, v3(nx, ny));
  builder.quad(P(-along, 0, z1), P(along, 0, z1), P(along, depth, z1), P(-along, depth, z1), color, UP);
  builder.quad(P(-along, 0, z0), P(along, 0, z0), P(along, depth, z0), P(-along, depth, z0), color, UP.clone().negate());
  builder.quad(P(along, 0, z0), P(along, depth, z0), P(along, depth, z1), P(along, 0, z1), color, v3(ux, uy));
  builder.quad(P(-along, 0, z0), P(-along, depth, z0), P(-along, depth, z1), P(-along, 0, z1), color, v3(-ux, -uy));
  // (?real=1: the wall under it darker, as far down as it stands out; nothing without, realWalls.ts shadeBand.)
  if (z0 > 0.3) shadeBand(x, y, ux, uy, nx, ny, -along, along, z0, Math.min(1.0, 0.15 + depth * 1.3), 0.68, Math.min(0.2, depth));
}

/**
 * A bar of square section (a pipe, a bracket's angle iron) from a to b, both on the wall: it stands out `depth` along
 * `out` and spans `r` either side along `side`; the face against the wall is left out (ISSUES B102).
 */
function addBar(builder: MeshBuilder, a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3, side: THREE.Vector3, r: number, depth: number, color: THREE.Color, dark = color, surface?: Surface): void {
  const o = out.clone().multiplyScalar(depth), s = side.clone().multiplyScalar(r);
  const af = a.clone().add(o), bf = b.clone().add(o);
  builder.quad(af.clone().sub(s), bf.clone().sub(s), bf.clone().add(s), af.clone().add(s), color, out, surface);
  builder.quad(a.clone().add(s), b.clone().add(s), bf.clone().add(s), af.clone().add(s), dark, side, surface);
  builder.quad(a.clone().sub(s), b.clone().sub(s), bf.clone().sub(s), af.clone().sub(s), dark, side.clone().negate(), surface);
}

/**
 * The seed that marks an untextured face as casting no shadow (the drying racks' bars, laundry.ts): a 3 cm bar is thinner
 * than a texel of the sun's shadow map, and its shadow on the wall came out as a row of dashes. The washing on it casts.
 */
// (Past every house's seed, which with its marks stays under 32768: a gable of no facade carries the house's seed, kind 0.)
const NO_SHADOW = 40001;
const THIN: Surface = { kind: 0, seed: NO_SHADOW, uv: [[0, 0], [0, 0], [0, 0], [0, 0]] };
/**
 * The seed that marks an untextured face as washing: taken in when it rains (the facade shader and the shadow pass drop
 * it once the town is wetter than the face's own aFUV.x, weather.ts WET). Each rack has its own, so the households take
 * their washing in one after another as the rain comes on, and put it out again one after another as the town dries.
 */
const WASHING = 40002;
/** The washing moves in the wind (wind.ts, B273; ?rwind=0 or ?rwashwind=0: still, as before). */
const WASHING_WIND = REAL_LAUNDRY && WIND_ON !== 0 && new URLSearchParams(location.search).get('rwashwind') !== '0';
/** The sway on a washing face's vertex at begin_vertex (`nrm`: the shader's name for the face's normal). */
const WASHING_SWAY_LINE = (nrm: string) => `
  if ( aFacade.x < 0.5 && abs( aFacade.y - ${WASHING.toFixed(1)} ) < 0.5 && aFUV.y > 0.001 ) {
    vec3 washW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
    transformed += washingSway( washW, ( mat3( modelMatrix ) * ${nrm} ).xz, aFUV.y, fract( aFUV.x * 91.7 ) * 6.283 );
  }`;
const FADE_WASHING = REAL_LAUNDRY && new URLSearchParams(location.search).get('rlaundryfade') !== '0';
// Player x/z and the tier's streaming radius, shared by the colour and sun passes.
const washingView = { value: new THREE.Vector3() };
function fadeWashing(shader: THREE.WebGLProgramParametersWithUniforms): void {
  if (!FADE_WASHING) return;
  shader.uniforms.uWashingView = washingView;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uWashingView; varying float vWashingFade;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vWashingFade = 1.0;
      if (aFacade.x < 0.5 && abs(aFacade.y - ${WASHING.toFixed(1)}) < 0.5) {
        float remaining = uWashingView.z - distance(position.xz, uWashingView.xy);
        vWashingFade = smoothstep(0.0, 24.0, remaining);
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vWashingFade;')
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (vWashingFade < 1.0 && vWashingFade <= fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;`);
}
/** How wet the town is when the first and the last household take their washing in. */
const TAKEN_IN = [0.15, 0.6];
let thinDepth: THREE.MeshDepthMaterial | null = null;
/** What the houses' details give the shadow pass under ?real=1 with the racks on: all but the faces marked NO_SHADOW. */
function detailDepth(): THREE.MeshDepthMaterial {
  if (thinDepth) return thinDepth;
  thinDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  thinDepth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aFacade;\nattribute vec2 aFUV;\nuniform float uWet;${WASHING_WIND ? WIND_GLSL + WASHING_SWAY_GLSL : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WASHING_WIND ? WASHING_SWAY_LINE('normal') : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n  if ( aFacade.x < 0.5 && ( abs( aFacade.y - ${NO_SHADOW.toFixed(1)} ) < 0.5 || ( abs( aFacade.y - ${WASHING.toFixed(1)} ) < 0.5 && uWet > aFUV.x ) ) ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );`);
    fadeWashing(shader);
    shader.uniforms.uWet = WET;
    if (WASHING_WIND) Object.assign(shader.uniforms, windUniforms());
  };
  return thinDepth;
}

/** A ledge along a wall from t0 to t1 (string course, slab edge, coping): its front `depth` out, its top and its underside. */
function addLedge(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, t0: number, t1: number, z0: number, z1: number, depth: number, color: THREE.Color): void {
  if (t1 - t0 < 0.1) return;
  const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
  builder.quad(P(t0, depth, z0), P(t1, depth, z0), P(t1, depth, z1), P(t0, depth, z1), color, v3(nx, ny));
  builder.quad(P(t0, 0, z1), P(t1, 0, z1), P(t1, depth, z1), P(t0, depth, z1), color, UP);
  builder.quad(P(t0, 0, z0), P(t1, 0, z0), P(t1, depth, z0), P(t0, depth, z0), color, UP.clone().negate());
}

/**
 * An air conditioner's outdoor unit on a wall (ISSUES B102, art-style「立体和细节」): the box, the two angle irons of
 * its bracket from the wall to its front edge, and the drain hose hanging down the wall beside it.
 */
function addAcUnit(builder: MeshBuilder, x: number, y: number, ux: number, uy: number, nx: number, ny: number, z: number): void {
  addWallBox(builder, x, y, ux, uy, nx, ny, z, z + 0.55, 0.42, 0.3, COLOR.ac, COLOR.acGrille);
  const P = (a: number, d: number, h: number) => v3(x + ux * a + nx * d, y + uy * a + ny * d, h);
  const out = v3(nx, ny), side = v3(ux, uy), down = UP.clone().negate();
  for (const a of [-0.3, 0.3]) addBar(builder, P(a, 0, z - 0.005), P(a, 0.3, z - 0.005), down, side, 0.02, 0.035, COLOR.bracket);
  addBar(builder, P(0.36, 0.03, z + 0.1), P(0.36, 0.03, z - 0.6), out, side, 0.012, 0.025, COLOR.hose, COLOR.bracket);
}

/** The seed that marks an untextured face as a light strip (lit after dark by the facade shader, B181). */
const TRIM_SEED = 777;
/**
 * 平江路's roof lines after dark (the user's night photograph, 11-21; ISSUES B184): a yellow strip along the eaves and up
 * the gables of the houses on the street and across its river, each roof drawn in light. TRIM_GOLD marks those strips;
 * `roofTrimAt` says whether a roof at a map point is one of them (set from the map in buildBuildings).
 */
const TRIM_GOLD = 778;
const TRIM_REACH = 34;
let roofTrimAt: (x: number, y: number) => boolean = () => false;
/** 太监弄 east stretch's hipped roofs (landmark, taijian.ts cornerRoofStyle, B244 第七批): plain ridges, 五芳斋's from one base. */
let cornerStyle = new Map<BuildingData, { base?: number }>();
function setRoofTrim(world: WorldData): void {
  const n = world.names.indexOf('平江路'), pts: number[] = [];
  for (const r of world.roads) {
    if (n < 0 || r.n !== n) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const d = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]), k = Math.max(1, Math.ceil(d / 8));
      for (let j = 0; j <= k; j++) pts.push(r.p[i] + ((r.p[i + 2] - r.p[i]) * j) / k, r.p[i + 1] + ((r.p[i + 3] - r.p[i + 1]) * j) / k);
    }
  }
  roofTrimAt = (x, y) => {
    for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i] - x) < TRIM_REACH && Math.abs(pts[i + 1] - y) < TRIM_REACH && Math.hypot(pts[i] - x, pts[i + 1] - y) < TRIM_REACH) return true;
    return false;
  };
}

/**
 * ?real=1 (ISSUES B192 round 9): the tiled coping of a flat-topped old house standing out over its walls, a short slope
 * of tiles from the coping's top down to a drip edge 0.42 m out, with its underside: built with the details, so it casts
 * the sun's shadow down the wall as real eaves do. Without it these houses' roofs stopped flush with the wall.
 */
function addCopingEave(builder: MeshBuilder, ring: number[], top: number, tint: THREE.Color, seed: number): void {
  const depth = 0.42, bay = FACADE_LAYOUT[Facade.Roof].bay, y1 = top + COPING, y0 = top + 0.08, slant = Math.hypot(depth, y1 - y0);
  forEdges(ring, (_i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
    // (Run on past both ends by the depth, so the eaves of two walls meet round an outer corner.)
    const a = -depth, b = len + depth;
    const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
    builder.quad(P(a, 0, y1), P(b, 0, y1), P(b, depth, y0), P(a, depth, y0), tint, v3(nx, ny).add(UP), { kind: Facade.Roof, seed, uv: [[a / bay, slant], [b / bay, slant], [b / bay, 0], [a / bay, 0]] });
    builder.quad(P(a, depth, y0 - 0.07), P(b, depth, y0 - 0.07), P(b, depth, y0 + 0.02), P(a, depth, y0 + 0.02), COLOR.dripTile, v3(nx, ny), dripSurface(a, b, 0.09));
    const sy = BUILD_KNOB.drip ? y0 - DRIP_SOFFIT : y0 - 0.07;
    builder.quad(P(a, 0, top - 0.02), P(b, 0, top - 0.02), P(b, depth, sy), P(a, depth, sy), COLOR.eaveShade, UP.clone().negate(),
      BUILD_KNOB.rafter ? { kind: 0, seed: RAFTERS, uv: [[a, 1], [b, 1], [b, 0], [a, 0]] } : undefined);
  });
}

/** 披檐: a narrow tiled pent roof over a shopfront, between the ground floor and the one above. */
/** (`shortest`: the least length worth a roof.) */
function addPentRoof(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, len: number, y: number, depth: number, tint: THREE.Color, seed: number, shortest = 1.5): void {
  const a = 0.15, b = len - 0.15;
  if (b - a < shortest) return;
  const drop = depth * 0.45;
  const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
  const bay = FACADE_LAYOUT[Facade.Roof].bay, slant = Math.hypot(depth, drop);
  builder.quad(P(a, 0, y), P(b, 0, y), P(b, depth, y - drop), P(a, depth, y - drop), tint, v3(nx, ny).add(UP),
    { kind: Facade.Roof, seed, uv: [[a / bay, slant], [b / bay, slant], [b / bay, 0], [a / bay, 0]] });
  builder.quad(P(a, depth, y - drop - 0.16), P(b, depth, y - drop - 0.16), P(b, depth, y - drop + 0.03), P(a, depth, y - drop + 0.03), COLOR.fascia, v3(nx, ny));
  // The light strip along the eave after dark (the user, 11-21: 古建筑上的灯光带; ISSUES B181): a thin band on the
  // fascia's lower edge, plain by day, lit by the facade shader where it finds TRIM_SEED on an untextured face.
  builder.quad(P(a, depth + 0.015, y - drop - 0.16), P(b, depth + 0.015, y - drop - 0.16), P(b, depth + 0.015, y - drop - 0.1), P(a, depth + 0.015, y - drop - 0.1), COLOR.fascia, v3(nx, ny),
    { kind: 0, seed: TRIM_SEED, uv: [[0, 0], [0, 0], [0, 0], [0, 0]] });
  builder.quad(P(a, 0, y - 0.2), P(b, 0, y - 0.2), P(b, depth, y - drop - 0.16), P(a, depth, y - drop - 0.16), COLOR.soffit, UP.clone().negate(),
    BUILD_KNOB.rafter ? { kind: 0, seed: RAFTERS, uv: [[a, 1], [b, 1], [b, 0], [a, 0]] } : undefined);
  // Ends.
  for (const t of [a, b]) builder.tri(P(t, 0, y), P(t, depth, y - drop), P(t, 0, y - 0.2), COLOR.fascia, v3(t === a ? -ux : ux, t === a ? -uy : uy));
  shadeBand(ax, ay, ux, uy, nx, ny, a, b, y - 0.2, 0.35 + depth * 1.0, 0.7);
}

/**
 * Where a walk-up's shop signboards hang on an edge, as streetscape.mjs puts them: [t0, t1, bottom, top]
 * along the wall. Over the door, or up on the floor of a shop up the stairs. A balcony may not stand out
 * over one: seen from the street, from above, its slab and parapet hide the board (ISSUES B47).
 */
type SignBand = [number, number, number, number];
function signBands(list: Shop[] | undefined, ax: number, ay: number, ux: number, uy: number, h: number): SignBand[] {
  const out: SignBand[] = [];
  for (const s of list ?? []) {
    const tc = (s.cx - ax) * ux + (s.cy - ay) * uy;
    const [bottom, top] = s.look?.hall ? [HALL_BOARD[0], HALL_BOARD[1]] : s.look?.door === 'stairs' ? (h >= 9.6 ? [6.75, 7.75] : h >= 6.6 ? [3.55, 4.35] : [2.38, 3.2]) : [2.38, 3.2];
    out.push([tc - s.half - 0.4, tc + s.half + 0.4, bottom, top]);
  }
  return out;
}
/** Whether a balcony from t=a to b along the wall, floor at z, would hide a signboard: on it, or just over it. */
const hidesSign = (bands: SignBand[], a: number, b: number, z: number) => bands.some(([t0, t1, bottom, top]) => a < t1 && b > t0 && z < top + 0.8 && z + 1.1 > bottom);

/** A run of balconies (阳台) on the upper floors of a walk-up's street side: slab, and a solid parapet or a railing. */
function addBalconies(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, len: number, h: number, ground: number, upper: number, index: number, bands: SignBand[]): [number, number] | undefined {
  const floors = Math.floor((h - ground) / upper);
  if (floors < 1 || len < 6) return undefined;
  const share = 0.35 + rand(index, 31) * 0.4;
  const w = len * share, t0 = (len - w) / 2 + (rand(index, 32) - 0.5) * (len - w) * 0.6;
  const depth = 0.9 + rand(index, 33) * 0.4;
  const solid = rand(index, 34) < 0.55;
  const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
  for (let f = 0; f < floors; f++) {
    const z = ground + f * upper;
    if (z + 1.2 > h) break;
    const a = t0, b = t0 + w;
    if (hidesSign(bands, a, b, z)) continue;
    builder.quad(P(a, 0, z + 0.14), P(b, 0, z + 0.14), P(b, depth, z + 0.14), P(a, depth, z + 0.14), COLOR.slab, UP);
    builder.quad(P(a, 0, z), P(b, 0, z), P(b, depth, z), P(a, depth, z), COLOR.slab, UP.clone().negate());
    const top = z + 1.05;
    const front = solid ? COLOR.slab : COLOR.rail;
    builder.quad(P(a, depth, z), P(b, depth, z), P(b, depth, top), P(a, depth, top), front, v3(nx, ny));
    builder.quad(P(a, 0, z), P(a, depth, z), P(a, depth, top), P(a, 0, top), front, v3(-ux, -uy));
    builder.quad(P(b, 0, z), P(b, depth, z), P(b, depth, top), P(b, 0, top), front, v3(ux, uy));
    // (?real=1: the wall under the slab darker, and the wall behind the parapet, which the parapet keeps the sky off.)
    shadeBand(ax, ay, ux, uy, nx, ny, a, b, z, 1.3, 0.72);
    shadeBand(ax, ay, ux, uy, nx, ny, a, b, z + 0.14, -1.2, 0.5, 0);
    // (laundry.ts: a pole hung under the slab of the balcony above, the washing showing over the parapet.)
    const above = z + upper;
    if (REAL_LAUNDRY && f + 1 < floors && above + 1.2 <= h && !hidesSign(bands, a, b, above) && w > 2 && laundryDice(index, 73e6 + f) < 0.45 && rackClear(ax, ay, ux, uy, nx, ny, a, b, depth, z + 1.2)) {
      const span = Math.min(w - 0.6, 1.6 + laundryDice(index, 74e6 + f) * 1.2), ta = a + 0.3 + laundryDice(index, 75e6 + f) * (w - 0.6 - span);
      addDryingRack(builder, ax, ay, ux, uy, nx, ny, ta, ta + span, z + 2.3, depth * 0.6, 2, index, 76e6 + f, 1.0, above - (z + 2.3));
    }
  }
  return [t0, t0 + w];
}

/**
 * Whether a point of the map at height z is inside a house (any house: the next one along the row, one standing before
 * the wall, the house's own other wing), up to a roof's height over its eaves: nothing is hung out there (laundry.ts).
 * Set from the map in buildBuildings.
 */
let insideHouse: (x: number, y: number, z: number) => boolean = () => false;
function setInsideHouse(world: WorldData): void {
  const CELL = 24, grid = new Map<number, BuildingData[]>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (const b of world.buildings) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]); }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
      const list = grid.get(key(i, j));
      if (list) list.push(b); else grid.set(key(i, j), [b]);
    }
  }
  insideHouse = (x, y, z) => {
    for (const b of grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
      if (z > b.h + 2.5) continue;
      let inside = false;
      for (let k = 0, n = b.p.length, j = n - 2; k < n; j = k, k += 2) {
        if (b.p[k + 1] > y !== b.p[j + 1] > y && x < ((b.p[j] - b.p[k]) * (y - b.p[k + 1])) / (b.p[j + 1] - b.p[k + 1]) + b.p[k]) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };
}
/** Whether a yard wall, a garden wall or a temple's street wall runs within `reach` m of a point of the map (set with insideHouse). */
let nearWall: (x: number, y: number, reach: number) => boolean = () => false;
function setNearWall(world: WorldData): void {
  const CELL = 16, grid = new Map<number, number[]>(), segs: number[] = [];
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  const seg = (x0: number, y0: number, x1: number, y1: number) => {
    const at = segs.length;
    segs.push(x0, y0, x1, y1);
    for (let i = Math.floor((Math.min(x0, x1) - 6) / CELL); i <= Math.floor((Math.max(x0, x1) + 6) / CELL); i++) for (let j = Math.floor((Math.min(y0, y1) - 6) / CELL); j <= Math.floor((Math.max(y0, y1) + 6) / CELL); j++) {
      const list = grid.get(key(i, j));
      if (list) list.push(at); else grid.set(key(i, j), [at]);
    }
  };
  const yw = world.yardWalls ?? [], sw = world.streetWalls ?? [];
  for (let i = 0; i + 3 < yw.length; i += 4) seg(yw[i], yw[i + 1], yw[i + 2], yw[i + 3]);
  for (let i = 0; i + 4 < sw.length; i += 5) seg(sw[i], sw[i + 1], sw[i + 2], sw[i + 3]);
  for (const w of world.gardenWalls ?? []) for (let i = 0; i + 3 < w.length; i += 2) seg(w[i], w[i + 1], w[i + 2], w[i + 3]);
  nearWall = (x, y, reach) => {
    for (const at of grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? []) {
      const x0 = segs[at], y0 = segs[at + 1], dx = segs[at + 2] - x0, dy = segs[at + 3] - y0, l2 = dx * dx + dy * dy;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0;
      if (Math.hypot(x - x0 - dx * t, y - y0 - dy * t) < reach) return true;
    }
    return false;
  };
}
/** The height a yard wall's tiled top is taken to reach, m (the racks keep clear of it). */
const WALL_TOP_AT = 3.3;
/**
 * Whether a rack from t = ta to tb along a wall, out to `d` from it, its washing down to `bottom`, hangs clear: no house
 * under it or close before it whose roof comes within a metre and a half of the washing (the next house along, a low
 * one in front, a pent roof's own house), no wall's tiled top that near under it.
 */
function rackClear(ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, ta: number, tb: number, d: number, bottom: number): boolean {
  for (const t of [ta - 0.1, (ta + tb) / 2, tb + 0.1]) {
    for (const e of [d * 0.5, d + 0.15, d + 0.9, d + 1.7]) if (insideHouse(ax + ux * t + nx * e, ay + uy * t + ny * e, bottom - 1.5)) return false;
    // (A wall some metres before the house still reads as right under the rack from the lane outside it.)
    if (bottom - 1.5 < WALL_TOP_AT && nearWall(ax + ux * t, ay + uy * t, d + 3.0)) return false;
  }
  return true;
}

/** Whether what hangs from t=a to b along the wall, between the heights z0 and z1, would hang over a signboard. */
const overSign = (bands: SignBand[], a: number, b: number, z0: number, z1: number) => bands.some(([t0, t1, bottom, top]) => a < t1 && b > t0 && z0 < top + 0.15 && z1 > bottom - 0.15);

/**
 * 晾衣架 and what is on it (laundry.ts; ?real=1, not with ?rlaundry=0), from t = ta to tb along the wall at height z, `d0` out
 * from the wall line. `style` 0: the steel frame of the walk-ups (北园路, 全景 2019-04): two arms out from under the sill on
 * their braces, three poles across them; 1: a bamboo pole on two short brackets, an old house's; 2: a pole hung from the
 * slab above (`hang` m up), inside a balcony. Whether anything is out to dry, how many things, which and in what colours
 * are the wall's own dice (`index`, `key`): no two windows the same, and many racks empty.
 */
function addDryingRack(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, ta: number, tb: number, z: number, d0: number, style: number, index: number, key: number, maxDrop = 1.1, hang = 0): void {
  // (Nothing to do where the details are thrown away: the walls' own pass at loading.)
  if (builder === DISCARD) return;
  const P = (t: number, d: number, h: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, h);
  const out = v3(nx, ny), along = v3(ux, uy), down = UP.clone().negate();
  // (Each rack its own run of dice.)
  const own = Math.floor(laundryDice(index, key) * 4294967296);
  const r = (k: number) => laundryDice(own, k);
  // (A household's own rack: how long, how far out, two to four poles, new or gone to rust.)
  if (style === 0) {
    const span = (tb - ta) * (0.72 + 0.28 * r(11)), t0 = ta + (tb - ta - span) * r(12);
    ta = t0; tb = t0 + span;
  }
  const rust = style === 1 ? 0 : r(13) < 0.3 ? 0.35 + 0.5 * r(14) : r(14) * 0.12;
  const color = (style === 1 ? COLOR.bamboo : COLOR.rackSteel).clone().lerp(COLOR.rackRust, rust), dark = (style === 1 ? COLOR.bambooDark : COLOR.rackDark).clone().lerp(COLOR.rackRust, rust).multiplyScalar(0.85);
  const reach = style === 0 ? 0.5 + r(1) * 0.42 : style === 1 ? 0.34 : 0;
  const count = style === 0 ? 2 + Math.floor(r(15) * 3) : 1;
  const poles: number[] = [];
  for (let k = 0; k < count; k++) poles.push(d0 + reach * (count === 1 ? 1 : 0.5 + (0.5 * k) / (count - 1)));
  const pr = style === 1 ? 0.02 : 0.015;
  if (style === 2) {
    for (const t of [ta + 0.12, tb - 0.12]) addBar(builder, P(t, d0 - 0.008, z), P(t, d0 - 0.008, z + hang), out, along, 0.008, 0.016, dark, dark, THIN);
  } else {
    // (An old house's pole on a bracket at each end, a hand in from its tips.)
    const [aa, bb] = style === 0 ? [ta, tb] : [ta + 0.12, tb - 0.12];
    for (const t of [aa, bb]) {
      addBar(builder, P(t, d0, z), P(t, d0 + reach + 0.04, z), down, along, 0.014, 0.028, color, dark, THIN);
      // The brace under the arm, from the wall.
      const run = reach * 0.6, drop = style === 0 ? 0.3 : 0.2, l = Math.hypot(run, drop);
      addBar(builder, P(t, d0, z - drop - 0.028), P(t, d0 + run, z - 0.028), v3(nx * drop / l, ny * drop / l, -run / l), along, 0.014, 0.028, dark, dark, THIN);
    }
  }
  const over = style === 1 ? 0 : 0.05;
  for (const d of poles) addBar(builder, P(ta - over, d, z + pr * 2), P(tb + over, d, z + pr * 2), down, out, pr, pr * 2, color, dark, THIN);
  LAUNDRY_STATS.racks++;
  if (r(2) < (style === 0 ? 0.35 : style === 1 ? 0.2 : 0.25)) return;
  const top = z + pr * 2;
  LAUNDRY_STATS.hung++;
  const takenIn = TAKEN_IN[0] + (TAKEN_IN[1] - TAKEN_IN[0]) * r(16);
  const CLOTH: Surface = { kind: 0, seed: WASHING, uv: [[takenIn, 0], [takenIn, 0], [takenIn, 0], [takenIn, 0]] };
  // (The washing between the arms, never past them: on the outer pole, a second row further in on some.)
  const lo = ta + (style === 1 ? 0.16 : 0.04), hi = tb - (style === 1 ? 0.16 : 0.04);
  const rows = style === 0 && poles.length > 2 && r(3) < 0.35 ? [poles[poles.length - 1], poles[0]] : [poles[poles.length - 1]];
  rows.forEach((d, j) => {
    const n = 1 + Math.floor(r(5 + j) * r(7 + j) * ((hi - lo) / 0.33));
    let t = lo + r(9 + j) * Math.max(0.02, (hi - lo) * 0.25);
    for (let k = 0; k < n; k++) {
      const base = 20 + j * 400 + k * 9;
      const g = garment((q) => r(base + q));
      if (g.h > maxDrop) continue;
      const yaw = g.hanger ? (r(base + 6) < 0.5 ? -1 : 1) * (0.25 + r(base + 7) * 0.55) : (r(base + 6) - 0.5) * 0.14;
      const c = Math.cos(yaw), s = Math.sin(yaw), wide = (g.w + g.side * 2) * (g.hanger ? Math.max(0.45, c) : 1);
      if (t + wide > hi) continue;
      const tc = t + wide / 2, o = P(tc, d, g.hanger ? z : top);
      const a = v3(ux * c + nx * s, uy * c + ny * s), m = v3(nx * c - ux * s, ny * c - uy * s);
      const at = ([x, y, e]: [number, number, number]) => o.clone().addScaledVector(a, x - g.w / 2).addScaledVector(m, e).addScaledVector(UP, -y);
      // (aFUV.y: how far below the pole each corner hangs, for the wind, wind.ts WASHING_SWAY_GLSL; B273. A hanger's
      // hook is 0 there, so it stays on the pole.)
      const drop0 = g.hanger ? 0 : top - z;
      for (const piece of g.pieces) {
        const cloth: Surface = WASHING_WIND ? { ...CLOTH, uv: piece.p.map(([, y]) => [takenIn, Math.max(0, y + drop0)]) as Surface['uv'] } : CLOTH;
        builder.quad(at(piece.p[0]), at(piece.p[1]), at(piece.p[2]), at(piece.p[3]), piece.wire ? LAUNDRY_WIRE : g.color.clone().multiplyScalar(piece.k), m, cloth);
      }
      LAUNDRY_STATS.items++;
      t += wide + 0.03 + r(base + 8) * 0.22;
    }
  });
}

/**
 * 封阳台 on a 老新村 walk-up's long side (art-style「老新村」, ISSUES B43): about two bays in three, on each upper
 * floor a box standing out 1.1 m, its lower half a white parapet striped grey, its upper half aluminium
 * glazing (some of it blue); the ground floor stays clear for the shops or the garages.
 */
function addEnclosedBalconies(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, len: number, h: number, index: number, bands: SignBand[]): void {
  const { bay, ground, upper } = FACADE_LAYOUT[Facade.Xincun];
  const bays = Math.floor(len / bay);
  if (bays < 2) return;
  const t0 = (len - bays * bay) / 2, depth = 1.1;
  const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
  const out = v3(nx, ny);
  for (let k = 0; k < bays; k++) {
    if (k % 3 === 2 || rand(index, 90 + k) < 0.12) continue;
    const a = t0 + k * bay + 0.25, b = t0 + (k + 1) * bay - 0.25;
    for (let z = ground; z + upper <= h - 0.2; z += upper) {
      if (rand(index, 200 + k * 7 + Math.round(z)) < 0.15 || hidesSign(bands, a, b, z)) continue;
      const mid = z + 1.0, top = z + upper - 0.35;
      const glass = rand(index, 300 + k * 7 + Math.round(z)) < 0.35 ? COLOR.balconyBlue : COLOR.balconyGlass;
      // Floor and roof of the box.
      builder.quad(P(a, 0, z), P(b, 0, z), P(b, depth, z), P(a, depth, z), COLOR.slab, UP.clone().negate());
      builder.quad(P(a, 0, top + 0.12), P(b, 0, top + 0.12), P(b, depth, top + 0.12), P(a, depth, top + 0.12), COLOR.slab, UP);
      // Parapet with its grey stripe, then the glazing, front and ends.
      // Each face from (t0, d0) to (t1, d1) along the wall and out from it.
      for (const [t0, d0, t1, d1, n] of [[a, depth, b, depth, out], [a, 0, a, depth, v3(-ux, -uy)], [b, depth, b, 0, v3(ux, uy)]] as const) {
        // (`lift`: a hair out from the face, so the stripe doesn't fight the parapet it lies on, ISSUES B102.)
        const face = (z0: number, z1: number, c: THREE.Color, lift = 0, surface?: Surface) => {
          const ox = n.x * lift, oz = n.z * lift;
          const Q = (t: number, d: number, zz: number) => { const p = P(t, d, zz); p.x += ox; p.z += oz; return p; };
          builder.quad(Q(t0, d0, z0), Q(t1, d1, z0), Q(t1, d1, z1), Q(t0, d0, z1), c, n, surface);
        };
        // (?real=1 windows, realWalls.ts GLASS_SEED: the glazing marked as glass, its uv counting the panes, three across
        // the front and one each end, numbered by the wall, the bay and the floor so each has its own room and curtain.)
        // (Kept a hair inside the whole numbers, and the numbers small: at a pane's very edge the count tipped over into
        // the next pane's, a dotted line of its curtain down the box's corner.)
        const u0 = ((index % 61) * 16 + (k % 16)) * 4 + (d0 === d1 ? 0 : 3) + 0.01, u1 = u0 + (d0 === d1 ? 3 : 1) - 0.02, v0 = (Math.round(z * 4) % 64) + 0.01, v1 = v0 + 0.98;
        const pane: Surface | undefined = REAL_WINDOWS ? { kind: 0, seed: GLASS_SEED, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] } : undefined;
        face(z, mid, COLOR.slab);
        face(z + 0.45, z + 0.55, COLOR.rail, 0.008);
        face(mid, top, glass, 0, pane);
        face(top, top + 0.12, COLOR.slab);
      }
      // Aluminium frames across the front: a sill rail and two uprights.
      const f = depth + 0.015;
      builder.quad(P(a, f, mid), P(b, f, mid), P(b, f, mid + 0.07), P(a, f, mid + 0.07), COLOR.alu, out);
      for (const t of [(2 * a + b) / 3, (a + 2 * b) / 3]) builder.quad(P(t, f, mid), P(t + 0.06, f, mid), P(t + 0.06, f, top), P(t, f, top), COLOR.alu, out);
      // (?real=1: the wall under the box and in the corners either side of it darker.)
      shadeBand(ax, ay, ux, uy, nx, ny, a, b, z, 1.2, 0.72);
      shadeSide(ax, ay, ux, uy, nx, ny, a, -0.6, z, top + 0.12, 0.55);
      shadeSide(ax, ay, ux, uy, nx, ny, b, 0.6, z, top + 0.12, 0.55);
      // (laundry.ts: the rack out from the parapet's top, under the glazing.)
      if (REAL_LAUNDRY && laundryDice(index, 71e6 + k * 1000 + Math.round(z)) < 0.5 && !overSign(bands, a, b, mid - 1.15, mid) && rackClear(ax, ay, ux, uy, nx, ny, a + 0.4, b - 0.4, depth + 0.95, mid - 1.1)) addDryingRack(builder, ax, ay, ux, uy, nx, ny, a + 0.4, b - 0.4, mid - 0.06, depth + 0.015, 0, index, 72e6 + k * 1000 + Math.round(z), 1.0);
    }
  }
}

/** 雨棚: a coloured canopy over a shopfront, striped in a second colour if given (帆布遮阳棚). */
function addAwning(builder: MeshBuilder, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, len: number, y: number, color: THREE.Color, stripe?: THREE.Color): void {
  const a = 0.3, b = len - 0.3;
  if (b - a < 1.5) return;
  const depth = 1.0, drop = 0.25;
  const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
  builder.quad(P(a, 0, y), P(b, 0, y), P(b, depth, y - drop), P(a, depth, y - drop), color, v3(nx, ny).add(UP));
  builder.quad(P(a, 0, y - 0.02), P(b, 0, y - 0.02), P(b, depth, y - drop - 0.02), P(a, depth, y - drop - 0.02), color, UP.clone().negate());
  builder.quad(P(a, depth, y - drop - 0.2), P(b, depth, y - drop - 0.2), P(b, depth, y - drop), P(a, depth, y - drop), color, v3(nx, ny));
  shadeBand(ax, ay, ux, uy, nx, ny, a, b, y - 0.02, 1.0, 0.6);
  if (!stripe) return;
  // Stripes down the slope and over the valance, a hair proud of the canvas.
  for (let t = a; t + 0.15 < b; t += 0.5) {
    const t1 = Math.min(b, t + 0.25);
    builder.quad(P(t, 0, y + 0.005), P(t1, 0, y + 0.005), P(t1, depth, y - drop + 0.005), P(t, depth, y - drop + 0.005), stripe, v3(nx, ny).add(UP));
    builder.quad(P(t, depth + 0.005, y - drop - 0.2), P(t1, depth + 0.005, y - drop - 0.2), P(t1, depth + 0.005, y - drop), P(t, depth + 0.005, y - drop), stripe, v3(nx, ny));
  }
}

/**
 * What a chain's shopfront (chainFaces.mjs, art-style「连锁店门面」, ISSUES B53) shows from afar: the strip
 * above its board (brand stripes, a band, a check), upright stripes on its piers, a hotel's canopy over the
 * door, the square white columns of an arcade. The board itself is signs.ts's, the door shopfronts.ts's.
 */
function addChainFront(builder: MeshBuilder, s: Shop, ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, h: number): void {
  const face = s.look!.face!;
  const tc = (s.cx - ax) * ux + (s.cy - ay) * uy;
  const P = (t: number, d: number, z: number) => v3(ax + ux * (tc + t) + nx * d, ay + uy * (tc + t) + ny * d, z);
  const out = v3(nx, ny);
  const flat = (t0: number, t1: number, z0: number, z1: number, c: THREE.Color, d = 0.012) => {
    if (t1 - t0 > 0.01 && z1 - z0 > 0.01) builder.quad(P(t0, d, z0), P(t1, d, z0), P(t1, d, z1), P(t0, d, z1), c, out);
  };
  const at = (t: number) => ({ x: ax + ux * (tc + t), y: ay + uy * (tc + t) });
  const [kind, c1, c2] = face.t ?? [];
  if (kind === 'stripes' || kind === 'band' || kind === 'check') {
    // Just over the board, across the shop's frontage, below the next floor's sills.
    const y0 = (s.board?.top ?? s.band - 0.4) + 0.06, y1 = Math.min(y0 + 0.3, h - 0.15);
    const a = -s.half + 0.08, b = s.half - 0.08;
    if (y1 - y0 > 0.1) {
      const m = at((a + b) / 2);
      addWallBox(builder, m.x, m.y, ux, uy, nx, ny, y0, y1, (b - a) / 2, 0.05, awningColor(kind === 'stripes' ? c2 ?? '#ffffff' : kind === 'check' ? '#ffffff' : c1));
      if (kind === 'stripes') for (let t = a; t < b - 0.05; t += 0.6) flat(t, Math.min(b, t + 0.3), y0, y1, awningColor(c1), 0.062);
      if (kind === 'check') {
        const sq = (y1 - y0) / 2;
        for (let r = 0; r < 2; r++) for (let t = a + (r ? sq : 0); t < b - 0.02; t += sq * 2) flat(t, Math.min(b, t + sq), y0 + r * sq, y0 + (r + 1) * sq, awningColor(c1), 0.062);
      }
    }
  }
  const [pk, p1, p2] = face.p ?? [];
  if (pk === 'stripes') {
    // Upright stripes up the piers either side of the opening (丝芙兰).
    for (const [a, b] of [[-s.half + 0.02, s.open0], [s.open1, s.half - 0.02]]) {
      for (let t = a, i = 0; t < b - 0.01; t += 0.12, i++) flat(t, Math.min(b, t + 0.12), 0, s.openTop + 0.1, awningColor(i % 2 ? p2 : p1));
    }
  }
  if (face.f === 'hotel') {
    // 门廊: a flat canopy cantilevered out over the door, lit from below.
    // Under the board, over the door's head; high enough to walk under.
    const w = Math.min(3.4, s.open1 - s.open0) / 2, m = at((s.open0 + s.open1) / 2);
    const top = Math.min((s.board?.bottom ?? s.band) - 0.03, s.band - 0.05), y = Math.max(2.12, top - 0.25);
    const clad = awningColor(s.look!.wall ?? '#3a3a3a');
    addWallBox(builder, m.x, m.y, ux, uy, nx, ny, y, top, w, 1.7, clad, COLOR.fascia);
    builder.quad(P((s.open0 + s.open1) / 2 - w, 0, y - 0.005), P((s.open0 + s.open1) / 2 + w, 0, y - 0.005), P((s.open0 + s.open1) / 2 + w, 1.7, y - 0.005), P((s.open0 + s.open1) / 2 - w, 1.7, y - 0.005), COLOR.canopyUnder, UP.clone().negate());
  }
  if (face.f === 'arcade') {
    // 骑楼: square white columns standing on the piers, under the tiled eave.
    for (const t of [-s.half + 0.2, s.open0 - 0.05, s.open1 + 0.05, s.half - 0.2]) {
      const m = at(t);
      addWallBox(builder, m.x, m.y, ux, uy, nx, ny, 0, Math.min(s.band, 2.4), 0.16, 0.12, COLOR.arcade);
    }
  }
}

const awningColors = new Map<string, THREE.Color>();
function awningColor(c: string): THREE.Color {
  let col = awningColors.get(c);
  // (A shop's own colours, toned down with its board under the real look: signWear.ts.)
  if (!col) awningColors.set(c, (col = signTone(new THREE.Color(c))));
  return col;
}

/** `base` is where the walls start: 0, or below the water line for pavilions standing in a pond. */
/** `xincun`: a walk-up of the old town's estates (老新村), repainted white with grey trim and roofed over. */
function addBuilding(builder: MeshBuilder, b: BuildingData, _slot: number, base: number, name: string, detail: MeshBuilder, xincun = false, shopsOn?: (edge: number) => Shop[] | undefined, trial?: WindowWallTrial): void {
  // (The dice go by where the building stands, B134; _slot is its place in the list, for the shops.)
  const index = positionSeed(b.p);
  if (b.lm) {
    addCivic(builder, detail, b, index % 4093);
    return;
  }
  if (b.s === BuildingStyle.Pagoda && b.pg) {
    const beisi = b.pg[4] === 1 ? beisiModel() : null;
    const ruiguang = b.pg[4] === 2 ? ruiguangModel() : null;
    const shuangta = SHUANGTA_NAMES.includes(name) ? shuangtaModel() : null;
    const fangta = b.pg[4] === 3 ? fangtaModel() : null;
    if (beisi) addBeisi(builder, b, beisi);
    else if (ruiguang) addRuiguang(builder, b, ruiguang);
    else if (shuangta) addShuangta(builder, b, shuangta);
    else if (fangta) addFangta(builder, b, fangta);
    else addPagoda(builder, b.pg, b.h);
    return;
  }
  const sanqing = name === SANQING_NAME ? sanqingModel() : null;
  if (sanqing) {
    if (builder !== DISCARD) addSanqing(builder, b, sanqing);
    return;
  }
  if (b.s === BuildingStyle.Museum) {
    const museum = museumWhole ? museumModel() : null;
    if (museum) {
      if (name === MUSEUM_HALL && builder !== DISCARD) addMuseumModel(builder, b, museum, museumLobby);
      return;
    }
    addMuseum(builder, b, name === MUSEUM_HALL);
    return;
  }
  if (b.s === BuildingStyle.Station) {
    addStation(builder, b, index);
    return;
  }
  if (b.s === BuildingStyle.Pavilion) {
    addPavilion(builder, b, index, base);
    return;
  }
  // (8192 marks the old wear grade for the facade shader, B44: OLD_WEAR; 4096 the tarred foot, b.dk: TAR_FOOT.)
  const seed = (index % 4093) + (b.dk ? TAR_FOOT : 0) + (b.od ? OLD_WEAR : 0) + (b.nw ? FRESH : 0);
  if (b.rh) {
    addRenheng(builder, detail, b, seed, shopsOn);
    return;
  }
  if (b.lf) {
    addBridgeBlock(builder, detail, b, seed);
    return;
  }
  if (b.tg) addTempleGateFront(detail, b);
  if (b.rp) addRoofPavilion(detail, b.rp, b.h, index);
  // Pavilions (水榭) standing in a pond sit on a stone plinth down to below the water line.
  if (base < 0) addRing(builder, b.p, base, 0, COLOR.plinth, () => Facade.None, seed);
  const fronts = new Map<number, number>();
  for (let i = 0; i + 1 < (b.fr?.length ?? 0); i += 2) fronts.set(b.fr![i], b.fr![i + 1]);
  let longest = 0;
  for (let i = 0; i < b.p.length / 2; i++) {
    const j = (i + 1) % (b.p.length / 2);
    longest = Math.max(longest, Math.hypot(b.p[j * 2] - b.p[i * 2], b.p[j * 2 + 1] - b.p[i * 2 + 1]));
  }
  const traditional = b.s === BuildingStyle.Traditional;
  const modern = b.s === BuildingStyle.Modern;
  // Variety from house to house: timber upper floors, bare brick side walls, newer white-tiled flats, shuttered shops.
  // (Whitewashed frontages, b.wt, keep their white walls: 人民路's 仿古 rows, 观前街's arcades. ISSUES B29.)
  const timber = traditional && (b.tm === 1 || (!b.wt && rand(index, 1) < 0.4));
  const brick = traditional && (!!b.bk || (!b.ww && rand(index, 2) < 0.22));
  const newFlats = modern && rand(index, 3) < 0.45;
  // (Not on the pedestrian streets, where every shop is open: b.op.)
  const shutters = modern && !b.op && (b.sh === 1 || rand(index, 4) < 0.5);
  // (Walls of their own, b.fw: a corner house shows each street the 墙 and 檐 of that street's 现实表 row, ISSUES B151.)
  const faces = new Map<number, [number, number]>();
  for (let i = 0; i + 2 < (b.fw?.length ?? 0); i += 3) faces.set(b.fw![i], [b.fw![i + 1], b.fw![i + 2]]);
  /** The facade of a wall with a 墙 of its own (FaceWall): the house's dice for shutters and its shops shut stay. */
  const faceKind = (wall: number, front: number) => {
    const street = front === Front.Shop || front === Front.Street;
    let kind: number;
    switch (wall) {
      case FaceWall.Cement: return Facade.WallCement;
      case FaceWall.Brick: return Facade.BrickSide;
      case FaceWall.Glass: return Facade.GlassWall;
      case FaceWall.StoneCream: case FaceWall.StoneGrey: case FaceWall.StoneRed: return street ? Facade.StoneClad : Facade.StoneCladSide;
      case FaceWall.Metal: return street ? Facade.MetalClad : Facade.MetalCladSide;
      case FaceWall.Tile: kind = front === Front.Shop ? Facade.ResidentialShop : Facade.Residential; break;
      // White: an old house's whitewash (no timber, no bare brick), a walk-up's white paint.
      default: kind = traditional ? (front === Front.Shop ? Facade.TradShopWhite : front === Front.Street ? (b.vc ? Facade.TradVacant : Facade.TradHouse) : Facade.TradSide) : front === Front.Shop ? Facade.ResidentialShop : Facade.Residential;
    }
    if (b.cl && (kind === Facade.TradShopWhite || kind === Facade.ResidentialShop)) return Facade.ShutterShut;
    if (kind === Facade.ResidentialShop && shutters) return Facade.ShutterShop;
    return kind;
  };
  const outerKind = (edge: number, len: number) => {
    const front = fronts.get(edge) ?? Front.None;
    // (A temple's gate hall, b.tg: yellow plaster all round, its doorway and windows laid on below, ISSUES B152.)
    if (b.tg) return Facade.TempleSide;
    const own = faces.get(edge)?.[0];
    if (own) return faceKind(own, front);
    // (现实表 walls, B3 spot-check 11-10: bare cement all round, b.cm; street walls blank, b.bw.)
    if (b.cm) return Facade.WallCement;
    // (A garden hall whose back is the street front, b.wt from the 现实表 (潘儒巷's 狮子林 halls, B152): white house wall
    // on its street sides, blank where the table has 围墙, the garden sides keep their lattice.)
    if (b.s === BuildingStyle.Garden && b.wt) {
      if (front === Front.Street || front === Front.Shop) return b.bw ? Facade.TradSide : Facade.TradHouse;
      return wallKind(b.s, front, len > longest * 0.6);
    }
    if (b.bw) return traditional ? Facade.TradSide : Facade.WallPlain;
    if (b.bk) return Facade.BrickSide;
    // (A glass curtain wall all round, b.gw: 美罗商城, ISSUES B105.)
    if (b.gw) return Facade.GlassWall;
    // (Stone or aluminium cladding, b.sc / b.mp: the street fronts with their shops below, the rest clad to the ground, B143.)
    if (b.sc || b.mp) {
      const street = front === Front.Shop || front === Front.Street || (front === Front.None && len > longest * 0.6 && !fronts.size);
      return b.sc ? (street ? Facade.StoneClad : Facade.StoneCladSide) : street ? Facade.MetalClad : Facade.MetalCladSide;
    }
    const kind = wallKind(b.s, front, len > longest * 0.6);
    if (xincun && kind === Facade.Residential) return len > longest * 0.6 ? Facade.Xincun : Facade.XincunSide;
    // (Shops long shut, b.cl: their roller shutters down, not the open shopfront the picture paints with no shop let in
    // it — 韩衙庄's 卷帘关 houses looked like open shops, B3 spot-check 11-10. Every shutter down, ShutterShut: ShutterShop's
    // open variants showed lit shelves of goods all along 宝城桥街 南27 and 韩衙庄 南30, B3 spot-check 11-10 evening.)
    if (b.cl && (kind === Facade.TradShop || kind === Facade.ResidentialShop)) return Facade.ShutterShut;
    if (kind === Facade.TradShop && b.wt) return Facade.TradShopWhite;
    // (An empty old house, b.vc: its front bricked up and nailed shut, ISSUES B50.)
    if (kind === Facade.TradHouse && b.vc) return Facade.TradVacant;
    if (kind === Facade.TradHouse && timber) return Facade.TradTimber;
    if (kind === Facade.TradSide && brick) return Facade.BrickSide;
    if (kind === Facade.Residential && newFlats) return Facade.ResidentialNew;
    if (kind === Facade.ResidentialShop && shutters) return Facade.ShutterShop;
    return kind;
  };
  const holeKind = () => (xincun ? Facade.Xincun : wallKind(b.s, Front.None, false));

  // Many walk-ups in the old town are whitewashed, under grey pitched roofs, to match the old houses.
  let roofG = b.g;
  let whiteFlats = false;
  if (!roofG && modern && !b.fl && b.h <= 24 && !b.hl?.length && rand(index, 5) < (xincun ? 0.85 : 0.6)) {
    const o = orientedBox(b.p);
    let area = 0;
    for (let i = 0, j = b.p.length / 2 - 1; i < b.p.length / 2; j = i++) area += b.p[j * 2] * b.p[i * 2 + 1] - b.p[i * 2] * b.p[j * 2 + 1];
    if (Math.abs(area) / 2 > 0.82 * 4 * o.hl * o.hw && o.hw > 3 && o.hw < 14) {
      roofG = [o.cx, o.cy, o.ang, o.hl, o.hw, rand(index, 6) < (xincun ? 0.25 : 0.5) ? RoofKind.Hip : RoofKind.Gable];
      whiteFlats = xincun || rand(index, 7) < 0.7;
    }
  }
  if (xincun || b.wt) whiteFlats = true;
  // (乐群社会堂's pink shop against its north side, E6 宫巷:18: the church's pink, gongxiang.ts isChurchShop, B245 第二批.)
  const wallTint = isChurchShop(b) ? new THREE.Color(PINK_TINT) : b.sc ? TINT.stone[b.sc - 1] : b.mp ? TINT.neutral : b.cm ? TINT.neutral : b.bk === 2 ? TINT.redBrick : modern ? (whiteFlats ? pick(TINT.plaster, index) : pick(TINT.tile, index)) : traditional || b.s === BuildingStyle.Garden ? pick(TINT.plaster, index) : TINT.neutral;
  // (A wall of its own, b.fw: its tint and its wear, B151; the dice are the house's, by where it stands, B134.)
  const tintOf = (edge: number): THREE.Color => {
    const w = faces.get(edge)?.[0];
    if (!w) return wallTint;
    if (w >= FaceWall.StoneCream && w <= FaceWall.StoneRed) return TINT.stone[w - FaceWall.StoneCream];
    if (w === FaceWall.Tile) return pick(TINT.tile, index);
    return w <= FaceWall.WhiteOld ? pick(TINT.plaster, index) : TINT.neutral;
  };
  const seedOf = (edge: number): number => {
    const w = faces.get(edge)?.[0];
    return w ? (index % 4093) + (b.dk ? TAR_FOOT : 0) + (w === FaceWall.WhiteOld ? OLD_WEAR : 0) + (w === FaceWall.WhiteNew ? FRESH : 0) : seed;
  };
  const ringTint = faces.size ? tintOf : wallTint, ringSeed = faces.size ? seedOf : seed;
  /** A wall of its own clad, glazed or cemented: no stone base course, no balconies. */
  const bare = (edge: number) => { const w = faces.get(edge)?.[0] ?? 0; return w === FaceWall.Brick || w >= FaceWall.Glass; };

  // Street-side details: pent roofs over old shopfronts, canopies over new ones, balconies, AC units.
  const ground = xincun ? 2.6 : modern ? (shutters ? 3.6 : 3.2) : 3.4;
  forEdges(b.p, (i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
    const front = fronts.get(i) ?? Front.None;
    // (A wall of its own, b.fw, has its own row's 檐 — on that street's side whether the house fronts it there or not —
    // and the rest the house's, B151.)
    const face = faces.get(i), ownEaves = !!face && face[1] >= 0, ev = ownEaves ? face![1] : b.ev ?? 0;
    if (traditional && b.h >= 5.5 && !ev && (front === Front.Shop || (front === Front.Street && timber))) {
      addPentRoof(detail, ax, ay, ux, uy, nx, ny, len, ground - 0.05, 0.85, pick(TINT.roof, index), seed);
    }
    // Grey tiled pent eaves from the 现实表 (b.ev, B144; 全景 2022 人民路 苏州口腔医院, 景德路): over the ground floor, at every
    // floor line up the street fronts, and round the roof's edge on every side; at the facade's own floor lines.
    if (ev) {
      const { ground: g0, upper } = FACADE_LAYOUT[outerKind(i, len)] ?? { ground, upper: 3 };
      const tint = pick(TINT.roof, index);
      if ((front !== Front.None || ownEaves) && ev & 3) {
        // (Clear of the shop signboards, 2.38–3.2 m up.)
        // (A one-storey house's runs just under its roof's edge: 桃花坞大街's flat-roofed shops, a railing above.)
        const first = Math.min(Math.max(g0, 3.4), b.h - 0.35);
        for (let z = first, k = 0; (k === 0 || z < b.h - 1.2) && (k === 0 || ev & 2); z = first + ++k * upper) {
          addPentRoof(detail, ax, ay, ux, uy, nx, ny, len, z - 0.05, k === 0 ? 0.9 : 0.55, tint, seed);
        }
      }
      if (ev & 4 && !roofG) addPentRoof(detail, ax, ay, ux, uy, nx, ny, len, b.h + 0.05, 0.6, tint, seed);
    }
    if (modern && front === Front.Shop) {
      // Over each shop as the 店面规范 has it: a canvas awning in its colours, a tiled pent eave
      // (仿古门头) for the old trades; elsewhere about half the newer shopfronts have a plain canopy.
      // All low over the door, so the signboard above stays in view.
      const plain = rand(index, 10 + i) < 0.55, color = pick(COLOR.awning, index + i);
      const list = shopsOn?.(i);
      if (!list?.length) {
        // (Not over shops long shut, b.cl: 宝城桥街's roller shutters have none, B3 fifth re-sweep.)
        if (plain && !b.cl) addAwning(detail, ax, ay, ux, uy, nx, ny, len, 2.32, color);
      } else {
        for (const s of list) {
          const awn = s.look?.awn, form = s.look?.face?.f;
          if (s.look?.door === 'stairs' || form === 'hotel') continue;
          const tc = (s.cx - ax) * ux + (s.cy - ay) * uy, t0 = tc + s.open0 - 0.15, t1 = tc + s.open1 + 0.15;
          // (A chain's tiled eave over its board, 仿古 or 骑楼: chainFaces.mjs.)
          if (awn === 'tile' || s.look?.face?.t?.[0] === 'eave' || form === 'arcade') addPentRoof(detail, ax + ux * (t0 - 0.15), ay + uy * (t0 - 0.15), ux, uy, nx, ny, t1 - t0 + 0.3, 2.36, 0.6, pick(TINT.roof, index), seed);
          else if (Array.isArray(awn)) addAwning(detail, ax + ux * (t0 - 0.3), ay + uy * (t0 - 0.3), ux, uy, nx, ny, t1 - t0 + 0.6, 2.32, awningColor(awn[0]), awn[1] ? awningColor(awn[1]) : undefined);
          else if (plain) addAwning(detail, ax + ux * (t0 - 0.3), ay + uy * (t0 - 0.3), ux, uy, nx, ny, t1 - t0 + 0.6, 2.32, color);
        }
      }
    }
    if (modern) {
      // The rolled-up shutter's box (卷帘盒) over each opening, under the signboard.
      for (const s of shopsOn?.(i) ?? []) {
        // (Not over 精气旺座舞厅's stone-framed doors, ISSUES B121.)
        if (s.look?.hall) continue;
        const tc = (s.cx - ax) * ux + (s.cy - ay) * uy + (s.open0 + s.open1) / 2;
        addWallBox(detail, ax + ux * tc, ay + uy * tc, ux, uy, nx, ny, s.openTop, s.openTop + 0.12, (s.open1 - s.open0) / 2, 0.1, COLOR.ac);
      }
    }
    if (front === Front.Shop) for (const s of shopsOn?.(i) ?? []) if (s.look?.face) addChainFront(detail, s, ax, ay, ux, uy, nx, ny, b.h);
    // 现实表「一楼白方柱廊」(b.ac, E5 太监弄 支弄 西/东 143–204, the user 12-08「照表改白方柱」, B244 第三批): a square white
    // column on every pier between the shops, up to the tiled pent eave over the ground floor; on its own street's
    // fronts only, not on a wall another street's table gives it (b.fw: 观前街's fronts of the corner houses).
    if (b.ac && front === Front.Shop && !faces.has(i)) {
      const list = shopsOn?.(i) ?? [];
      const { ground: g0 } = FACADE_LAYOUT[outerKind(i, len)] ?? { ground };
      const zTop = (b.ev && b.ev & 1 ? Math.min(Math.max(g0, 3.4), b.h - 0.35) : Math.min(3.4, b.h - 0.35)) - 0.06;
      const piers: [number, number][] = [];
      let t = 0;
      for (const s of list) {
        const tc = (s.cx - ax) * ux + (s.cy - ay) * uy;
        piers.push([t, tc + s.open0]);
        t = tc + s.open1;
      }
      piers.push([t, len]);
      for (const [p0, p1] of piers) {
        if (p1 - p0 < 0.05) continue;
        const half = Math.max(0.17, (p1 - p0) / 2 + 0.02), mid = Math.min(Math.max((p0 + p1) / 2, half), len - half);
        addWallBox(detail, ax + ux * mid, ay + uy * mid, ux, uy, nx, ny, 0, zTop, half, 0.2, COLOR.arcade);
      }
    }
    // (Only on the side facing a street: on every long side they cost some 100 MB and 5 ms a frame.)
    const bands = modern ? signBands(shopsOn?.(i), ax, ay, ux, uy, b.h) : [];
    const kind = outerKind(i, len);
    // Retail below flats is common. The upper facade and whole-block cladding decide what can hang here.
    const businessFacade = b.s === BuildingStyle.Commercial || b.gw || b.sc || b.mp
      || kind === Facade.GlassWall || kind === Facade.StoneClad || kind === Facade.StoneCladSide
      || kind === Facade.MetalClad || kind === Facade.MetalCladSide;
    const allowBalcony = !RESIDENTIAL_BALCONIES_ONLY || !businessFacade;
    const boxed = allowBalcony && xincun && front !== Front.None && len > longest * 0.6 && b.h >= 8;
    if (boxed) addEnclosedBalconies(detail, ax, ay, ux, uy, nx, ny, len, b.h, index + i, bands);
    let balcony: [number, number] | undefined;
    const acs: [number, number][] = [];
    // (Not on a clad block, b.sc / b.mp: its windows sit flush in the stone or the band, B143.)
    if (allowBalcony && modern && !xincun && !b.sc && !b.mp && !(ev & 2) && !bare(i) && front !== Front.None && b.h < 30 && rand(index, 20 + i) < 0.7) {
      balcony = addBalconies(detail, ax, ay, ux, uy, nx, ny, len, b.h - 0.3, ground, 3.0, index + i, bands);
    }
    // Air conditioners on the old houses, a few to a wall, on their brackets (ISSUES B102).
    if (traditional && b.h >= 5.5 && len > 3 && rand(index, 40 + i) < (front !== Front.None ? 0.4 : 0.2)) {
      const n = 1 + Math.floor(rand(index, 50 + i) * Math.min(3, len / 3));
      for (let k = 0; k < n; k++) {
        const t = len * (0.2 + 0.6 * rand(index, 60 + i * 5 + k));
        // Clear of the shop signboards on the wall just above the shopfront.
        const z = ground + 1.0 + Math.floor(rand(index, 70 + k) * Math.max(1, (b.h - ground - 1.8) / 3)) * 3;
        if (z + 0.6 > b.h - 0.2) continue;
        addAcUnit(detail, ax + ux * t, ay + uy * t, ux, uy, nx, ny, z);
        acs.push([t, z]);
      }
    }
    // The kit a real street has on its walls (ISSUES B102, art-style「立体和细节」): on the walk-ups an air conditioner
    // under about two windows in five, on its bracket with its drain hose; downpipes at the corners; a gas pipe along a
    // 老新村's front with a drop every other bay; meter boxes by the doors; the floor slabs' edges along an office block.
    // (laundry.ts: an old house's bamboo pole under an upstairs window, on its street side; clear of its air conditioners
    // and of the signboards.)
    if (REAL_LAUNDRY && traditional && front !== Front.None && !ev && b.h >= ground + 2.2 && len >= 3 && (kind === Facade.TradHouse || kind === Facade.TradShop || kind === Facade.TradShopWhite || kind === Facade.TradTimber)) {
      const bays = Math.max(1, Math.round(len / FACADE_LAYOUT[kind].bay)), bayW = len / bays, z = ground + 0.98;
      for (let k = 0; k < bays; k++) {
        if (laundryDice(index, 5e8 + i * 1e6 + k * 1000) > 0.16) continue;
        const ta = (k + 0.18) * bayW, tb = (k + 0.82) * bayW;
        if (acs.some(([t, za]) => t > ta - 0.6 && t < tb + 0.6 && za > z - 1.5 && za < z + 0.4) || overSign(bands, ta, tb, z - 0.9, z + 0.1) || !rackClear(ax, ay, ux, uy, nx, ny, ta, tb, 0.4, z - 0.8)) continue;
        addDryingRack(detail, ax, ay, ux, uy, nx, ny, ta, tb, z, 0, 1, index, 6e8 + i * 1e6 + k * 1000, 0.8);
      }
    }
    // (And the walk-ups' steel racks under the windows: on a street side, on a 老新村's long sides; not where the wall has
    // its 封阳台 (theirs are on the boxes), a run of balconies (a pole inside them), or pent eaves at the floor lines.)
    const racks = REAL_LAUNDRY && allowBalcony && !boxed && !ev && kind !== Facade.XincunSide && (front !== Front.None || (xincun && len > longest * 0.6));
    const walkUp = kind === Facade.Residential || kind === Facade.ResidentialNew || kind === Facade.ResidentialShop || kind === Facade.ShutterShop || kind === Facade.ShutterShut || kind === Facade.Xincun || kind === Facade.XincunSide;
    if (walkUp && b.h >= 5.5 && len >= 3.3) {
      const { upper, ground: g0, bay } = FACADE_LAYOUT[kind];
      const bays = Math.max(1, Math.round(len / bay)), bayW = len / bays;
      const share = front !== Front.None ? 0.4 : kind === Facade.XincunSide ? 0.12 : 0.22;
      // The old hash returns nearly the same value in adjacent bays. Each flat decides separately.
      const acDice = INDIVIDUAL_AC ? laundryDice : rand;
      for (let z = g0; z + upper <= b.h + 0.01; z += upper) {
        const zi = Math.round(z * 10);
        for (let k = 0; k < bays; k++) {
          if (acDice(index, 400 + i * 97 + k * 13 + zi) > share) continue;
          const t = (k + 0.14 + 0.72 * acDice(index, 500 + i * 97 + k * 13 + zi)) * bayW;
          if (t < 0.6 || t > len - 0.6) continue;
          // The lowest window grille ends 66/256 of a storey above its floor (ResUpper).
          // Mount the whole 55 cm unit below it, with space above the floor band.
          const heightRoll = acDice(index, 600 + k * 31 + zi);
          const zz = INDIVIDUAL_AC ? z + 0.07 + heightRoll * 0.08 : z + 0.5 + heightRoll * 0.9;
          if (zz + 0.6 > b.h - 0.2 || hidesSign(bands, t - 0.5, t + 0.5, zz)) continue;
          addAcUnit(detail, ax + ux * t, ay + uy * t, ux, uy, nx, ny, zz);
          acs.push([t, zz]);
        }
      }
      // (Then the racks, laundry.ts: under the window, its arms, its braces and its washing clear of every air
      // conditioner on the wall, this bay's and the floor's below; in the widest clear stretch of the bay, or not at all.)
      for (let z = g0; racks && z + upper <= b.h + 0.01; z += upper) {
        const zi = Math.round(z * 10), zr = z + upper * 0.29;
        for (let k = 0; k < bays; k++) {
          if (laundryDice(index, 7e8 + i * 1e6 + k * 1000 + zi) > 0.45) continue;
          const near = acs.filter(([t, za]) => t > (k - 0.2) * bayW && t < (k + 1.2) * bayW && za + 0.55 > zr - 1.6 && za < zr + 0.45).map(([t]) => t).sort((p, q) => p - q);
          let ta = (k + 0.22) * bayW, tb = (k + 0.78) * bayW;
          if (near.some((t) => t > ta - 0.8 && t < tb + 0.8)) {
            const l0 = (k + 0.1) * bayW - 0.8, r1 = (k + 0.9) * bayW + 0.8, stops = [l0, ...near.filter((t) => t > l0 && t < r1), r1];
            let best = 0;
            for (let q = 0; q + 1 < stops.length; q++) if (stops[q + 1] - stops[q] - 1.6 > best) { best = stops[q + 1] - stops[q] - 1.6; ta = stops[q] + 0.8; tb = stops[q + 1] - 0.8; }
            if (best < 1.1) continue;
            if (tb - ta > 1.9) { const mid = (ta + tb) / 2; ta = mid - 0.95; tb = mid + 0.95; }
          }
          if (ta < 0.25 || tb > len - 0.25 || zr + 1.6 > b.h || (balcony && ta < balcony[1] + 0.2 && tb > balcony[0] - 0.2) || overSign(bands, ta, tb, zr - 1.15, zr + 0.1) || !rackClear(ax, ay, ux, uy, nx, ny, ta, tb, 0.92, zr - 1.1)) continue;
          addDryingRack(detail, ax, ay, ux, uy, nx, ny, ta, tb, zr, 0, 0, index, 8e8 + i * 1e6 + k * 1000 + zi);
        }
      }
    }
    const P = (t: number, d: number, z: number) => v3(ax + ux * t + nx * d, ay + uy * t + ny * d, z);
    const out = v3(nx, ny), along = v3(ux, uy);
    if ((traditional || modern) && b.s !== BuildingStyle.Commercial && b.h >= 4.5 && len > 2.5 && rand(index, 700 + i) < 0.45) {
      // A downpipe just in from the corner, from under the eaves to a shoe near the ground.
      const t = 0.22 + rand(index, 710 + i) * 0.2;
      addBar(detail, P(t, 0.03, b.h - 0.12), P(t, 0.03, 0.18), out, along, 0.045, 0.09, COLOR.downpipe, COLOR.downpipeDark);
      addBar(detail, P(t, 0.03, 0.18), P(t + 0.32, 0.03, 0.06), out, UP, 0.045, 0.09, COLOR.downpipe, COLOR.downpipeDark);
    }
    if (kind === Facade.Xincun && front !== Front.None && len >= 6 && rand(index, 720 + i) < 0.7) {
      // The gas main along the front at the ground floor's ceiling, a riser dropping from it every other bay.
      const zg = FACADE_LAYOUT[kind].ground + 0.16, bayW = len / Math.max(1, Math.round(len / FACADE_LAYOUT[kind].bay));
      addBar(detail, P(0.25, 0.05, zg), P(len - 0.25, 0.05, zg), out, UP, 0.024, 0.048, COLOR.gasPipe, COLOR.gasPipeDark);
      for (let t = bayW * 1.5; t < len - 0.5; t += bayW * 2) addBar(detail, P(t, 0.05, zg), P(t, 0.05, 0.4), out, along, 0.024, 0.048, COLOR.gasPipe, COLOR.gasPipeDark);
    }
    if ((walkUp || (traditional && kind !== Facade.TradShop && kind !== Facade.TradShopWhite)) && front !== Front.None && !shopsOn?.(i)?.length && len > 4 && rand(index, 730 + i) < 0.3) {
      // An electricity meter box on the wall by the doors.
      const t = len * (0.15 + 0.7 * rand(index, 740 + i));
      addWallBox(detail, ax + ux * t, ay + uy * t, ux, uy, nx, ny, 1.45, 1.95, 0.18, 0.11, COLOR.meter, COLOR.meterFace);
    }
    if (b.s === BuildingStyle.Commercial && len > 3 && b.h >= 8) {
      // The floor slabs' edges, a hand's breadth proud, along each storey line.
      const { upper, ground: g0 } = FACADE_LAYOUT[Facade.Commercial];
      for (let z = g0 + upper; z < b.h - 0.6; z += upper) {
        addLedge(detail, ax, ay, ux, uy, nx, ny, 0.03, len - 0.03, z - 0.22, z, 0.1, COLOR.ledge);
        // (?real=1: the wall under the slab's edge darker. Here, not in addLedge: the roofs' rails and a temple gate's lattice are ledges too.)
        shadeBand(ax, ay, ux, uy, nx, ny, 0.03, len - 0.03, z - 0.22, 0.35, 0.6, 0);
      }
    }
  });
  if (traditional || (modern && whiteFlats)) addPlinth(detail, b.p, traditional ? 0.45 : 0.6, shopsOn, faces.size ? bare : undefined, index);

  if (roofG) {
    addRing(builder, b.p, 0, b.h, ringTint, outerKind, ringSeed, shopsOn, eavesOver(b.p, roofG, b.h), trial);
    for (const hole of b.hl ?? []) addRing(builder, hole, 0, b.h, wallTint, holeKind, seed);
    const gableKind = traditional || b.s === BuildingStyle.Garden ? (brick ? Facade.BrickSide : Facade.TradSide) : b.s === BuildingStyle.Temple ? Facade.TempleSide : xincun ? Facade.XincunSide : modern ? (newFlats ? Facade.ResidentialNew : Facade.Residential) : Facade.None;
    const gr = rand(index, 8);
    // Ordinary old houses (民居; temples, garden halls and the civic buildings are other styles): plain 硬山 gables near 30°, a 观音兜 one in ten; no random
    // 马头墙, which the panoramas of the old town's streets don't show (桃花坞大街 2022-09, ISSUES B133).
    const house = traditional;
    const style: RoofStyle = traditional && b.h < 10
      ? { gable: gr < (house ? 0.9 : 0.5) ? Gable.Plain : gr < 0.82 || house ? Gable.Guanyin : Gable.Stepped, pitch: 0.5 + rand(index, 9) * 0.14, house, slope: 0.52 + rand(index, 9) * 0.08 }
      : traditional ? { pitch: 0.58, house, slope: 0.55 }
      // (老新村's added roofs end in 观音兜 gables rising over the ridge, art-style「老新村」, B43.)
      : xincun ? { pitch: 0.4, plainRidge: true, gable: Gable.Guanyin } : { pitch: modern ? 0.45 : 0.58 };
    // (A block of two storeys or more keeps a roof that shows from across the street however shallow the compact map
    // left it; three or more, deeper eaves: 桃花桥路, 人民路 浦发, B141 → B145.)
    if (b.h >= ROOF_RULES.tallFrom && !xincun) style.minRise = ROOF_RULES.minRise;
    if (b.h >= ROOF_RULES.tallEavesFrom && style.house) style.eaves = ROOF_RULES.tallEaves;
    // (Each gable end over a wall of its own, b.fw: that wall's tint and wear, the edge facing most squarely along the
    // roof's axis that way, R6.)
    if (faces.size) {
      const ux = Math.cos(roofG[2]), uy = Math.sin(roofG[2]);
      const endOf = (sg: number): [THREE.Color, number] | undefined => {
        let e = -1, best = 0.7;
        forEdges(b.p, (i, _ax, _ay, _bx, _by, _len, _ux, _uy, nx, ny) => { const c = (nx * ux + ny * uy) * sg; if (c > best) { best = c; e = i; } });
        return e >= 0 && faces.has(e) ? [tintOf(e), seedOf(e)] : undefined;
      };
      style.ends = [endOf(1), endOf(-1)];
    }
    // (太监弄's east stretch hipped roofs: a plain ridge; 五芳斋's two wings of one roof from one base, so their eaves meet
    // level, in one tile shade; taijian.ts cornerRoofStyle.)
    const corner = cornerStyle.get(b);
    if (corner) style.plainRidge = true;
    // (宫巷 北段's two 仿古 rows: the eaves curl up to the corners, drawn by gongxiang.ts; no horns here, a plain ridge.)
    if (isNorthRow(b)) { style.plainRidge = true; style.curl = true; }
    // (沧浪亭's 面水轩, a small hall 3.6 m high: its corners turn up a hand, not the 1.1 m horns of a big hall's, which by the
    // bank read as a black spike half the roof long, blind looks b2 第 10 条; fulang_2019_h215_z45. B247 第三批.)
    if (b.s === BuildingStyle.Garden && name === CANGLANG_HALL) style.flick = CANGLANG_HALL_FLICK;
    addPitchedRoof(builder, roofG, corner?.base ?? b.h, wallTint, gableKind, corner?.base != null ? TINT.roof[0] : pick(TINT.roof, index), seed, style, detail);
    return;
  }

  if (traditional || b.s === BuildingStyle.Garden) {
    // Flat-topped low buildings get a dark tiled coping along the wall top.
    const top = b.h - COPING;
    addRing(builder, b.p, 0, top, ringTint, outerKind, ringSeed, shopsOn, copingOver(top));
    addRing(builder, b.p, top, b.h, COLOR.coping, () => Facade.None, seed);
    // (?real=1: the coping's tiles stand out over the wall and cast their shadow down it, where there is no pent eave already.)
    if (WALL_TOP && !(b.ev && b.ev & 4)) addCopingEave(detail, b.p, top, pick(TINT.roof, index), seed);
    for (const hole of b.hl ?? []) {
      addRing(builder, hole, 0, top, wallTint, holeKind, seed);
      addRing(builder, hole, top, b.h, COLOR.coping, () => Facade.None, seed);
    }
    // Courtyard compounds and irregular footprints: tiled flat roof.
    addFlatPolygon(builder, b.p, b.hl, b.h, pick(TINT.roof, index), { kind: Facade.Roof, seed, scale: FACADE_LAYOUT[Facade.Roof].bay });
    return;
  }

  addRing(builder, b.p, 0, b.h, ringTint, outerKind, ringSeed, shopsOn, undefined, trial);
  for (const hole of b.hl ?? []) addRing(builder, hole, 0, b.h, wallTint, holeKind, seed);
  addFlatPolygon(builder, b.p, b.hl, b.h, b.s === BuildingStyle.Temple ? COLOR.coping : COLOR.concreteRoof);
  if (b.s === BuildingStyle.Modern || b.s === BuildingStyle.Commercial) addRoofTop(builder, b, index, detail);
}

const DOWN = new THREE.Vector3(0, -1, 0);
/**
 * A block bridging a lane (过街楼, ISSUES B103: 第一百货's annex carried over 九胜巷 on columns, the two-storey arch over
 * 泗通桥弄): its ring runs along the lane (edges 0→1 and 2→3 are the long sides, build-mini lays it so), walls of the
 * block's kind from `lf` up under a flat roof, a concrete soffit underneath, and square columns along the two long
 * sides every 6 m, a metre in from the edge where the pavements run; the carriageway between them stays clear.
 */
function addBridgeBlock(builder: MeshBuilder, detail: MeshBuilder, b: BuildingData, seed: number): void {
  const lf = b.lf!;
  const kind = b.s === BuildingStyle.Commercial ? Facade.Commercial : b.s === BuildingStyle.Modern ? Facade.Residential : Facade.TradHouse;
  addRing(builder, b.p, lf, b.h, b.s === BuildingStyle.Commercial ? TINT.neutral : pick(TINT.plaster, seed), () => kind, seed);
  addFlatPolygon(builder, b.p, b.hl, b.h, COLOR.concreteRoof);
  // The soffit, seen from below: the roof's triangles turned over.
  const contour: THREE.Vector2[] = [];
  for (let i = 0; i + 1 < b.p.length; i += 2) contour.push(new THREE.Vector2(b.p[i], b.p[i + 1]));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const [a, c, d] = [contour[i], contour[j], contour[k]];
    builder.tri(v3(a.x, a.y, lf), v3(d.x, d.y, lf), v3(c.x, c.y, lf), COLOR.bridgeSoffit, DOWN);
  }
  // A beam's edge along the underside, and the columns.
  addRing(builder, b.p, lf - 0.5, lf, COLOR.bridgeBeam, () => Facade.None, seed);
  if (b.arcade) {
    // Retain the pitched roof of the shop row above a recessed metro door.
    if (b.g) addPitchedRoof(builder, b.g, b.h, pick(TINT.plaster, seed), kind, pick(TINT.roof, seed), seed, {pitch:.5}, detail);
    return;
  }
  const column = (x: number, y: number, ux: number, uy: number) => {
    const nx = -uy, ny = ux, r = 0.3;
    const P = (a: number, d: number, z: number) => v3(x + ux * a + nx * d, y + uy * a + ny * d, z);
    builder.quad(P(-r, -r, 0), P(r, -r, 0), P(r, -r, lf), P(-r, -r, lf), COLOR.bridgeColumn, v3(-nx, -ny));
    builder.quad(P(r, r, 0), P(-r, r, 0), P(-r, r, lf), P(r, r, lf), COLOR.bridgeColumn, v3(nx, ny));
    builder.quad(P(r, -r, 0), P(r, r, 0), P(r, r, lf), P(r, -r, lf), COLOR.bridgeColumn, v3(ux, uy));
    builder.quad(P(-r, r, 0), P(-r, -r, 0), P(-r, -r, lf), P(-r, r, lf), COLOR.bridgeColumn, v3(-ux, -uy));
  };
  for (const e of [0, 2]) {
    const ax = b.p[e * 2], ay = b.p[e * 2 + 1], bx = b.p[(e + 1) * 2], by = b.p[(e + 1) * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
    // Inward: the ring is counter-clockwise, so the inside lies to the left of each edge.
    const nx = -uy, ny = ux;
    const n = Math.max(1, Math.round((len - 2) / 6));
    for (let k = 0; k <= n; k++) {
      const t = 1 + ((len - 2) * k) / n;
      column(ax + ux * t + nx * 1.0, ay + uy * t + ny * 1.0, ux, uy);
    }
  }
  void detail;
}

const RENHENG = {
  soffit: new THREE.Color('#e9e8e3'),
  edge: new THREE.Color('#dcdbd6'),
  roof: new THREE.Color('#ffffff'),
  museumTop: new THREE.Color('#bfc3c2'),
};
/**
 * 仁恒仓街 (2023, ISSUES B52), as the opening photos and the satellite have it: two-storey blocks, glass shopfronts
 * below and white ceramic louvres woven in diamonds above (Facade.Renheng), under low hipped roofs of dark standing-seam
 * metal that overhang 1.4 m on white soffits, a thin white fascia round the eaves. `rh` 2 is 狮子口遗址馆: curving
 * walls of white glass brick under a flat roof.
 */
function addRenheng(builder: MeshBuilder, detail: MeshBuilder, b: BuildingData, seed: number, shopsOn?: (edge: number) => Shop[] | undefined): void {
  if (b.rh === 2) {
    addRing(builder, b.p, 0, b.h, TINT.neutral, () => Facade.GlassBrick, seed);
    addFlatPolygon(builder, b.p, undefined, b.h, RENHENG.museumTop);
    return;
  }
  addRing(builder, b.p, 0, b.h, TINT.neutral, () => Facade.Renheng, seed, shopsOn);
  addFlatPolygon(builder, b.p, undefined, b.h - 0.02, RENHENG.soffit);
  const o = orientedBox(b.p);
  const c = Math.cos(o.ang), s = Math.sin(o.ang);
  const P = (u: number, v: number, y: number) => v3(o.cx + u * c - v * s, o.cy + u * s + v * c, y);
  const out = 1.4, L = o.hl + out, W = o.hw + out, eave = b.h + 0.15, rise = Math.min(W * 0.2, 3), ridge = eave + rise;
  const half = Math.max(0, L - W);
  const bay = FACADE_LAYOUT[Facade.MetalRoof].bay;
  const roofUv = (us: number[], vs: number[]): Surface => ({ kind: Facade.MetalRoof, seed, uv: us.map((u, i) => [u / bay, vs[i] / bay]) });
  const slant = Math.hypot(W, rise), endSlant = Math.hypot(L - half, rise);
  const axisU = v3(c, s), axisV = v3(-s, c);
  // Long slopes and hipped ends.
  builder.quad(P(-L, W, eave), P(L, W, eave), P(half, 0, ridge), P(-half, 0, ridge), RENHENG.roof, axisV.clone().add(UP), roofUv([-L, L, half, -half], [0, 0, slant, slant]));
  builder.quad(P(L, -W, eave), P(-L, -W, eave), P(-half, 0, ridge), P(half, 0, ridge), RENHENG.roof, axisV.clone().negate().add(UP), roofUv([L, -L, -half, half], [0, 0, slant, slant]));
  builder.tri(P(L, W, eave), P(L, -W, eave), P(half, 0, ridge), RENHENG.roof, axisU.clone().add(UP), roofUv([W, -W, 0], [0, 0, endSlant]));
  builder.tri(P(-L, -W, eave), P(-L, W, eave), P(-half, 0, ridge), RENHENG.roof, axisU.clone().negate().add(UP), roofUv([W, -W, 0], [0, 0, endSlant]));
  // The white soffit under the overhang and a thin fascia round the eaves.
  builder.quad(P(-L, -W, eave - 0.01), P(L, -W, eave - 0.01), P(L, W, eave - 0.01), P(-L, W, eave - 0.01), RENHENG.soffit, UP.clone().negate());
  const corners: [number, number][] = [[-L, -W], [L, -W], [L, W], [-L, W]];
  for (let i = 0; i < 4; i++) {
    const [u0, v0] = corners[i], [u1, v1] = corners[(i + 1) % 4];
    const n = v0 === v1 ? axisV.clone().multiplyScalar(Math.sign(v0)) : axisU.clone().multiplyScalar(Math.sign(u0));
    detail.quad(P(u0, v0, eave - 0.28), P(u1, v1, eave - 0.28), P(u1, v1, eave + 0.02), P(u0, v0, eave + 0.02), RENHENG.edge, n);
  }
}

const CIVIC = {
  /** 苏州图书馆's thin roof slabs, grey, standing out over the stone walls; their undersides pale. */
  slab: new THREE.Color('#8e9094'),
  slabUnder: new THREE.Color('#d5d2ca'),
  /** 东吴大学: the clock faces, white with black hands; the flag on the tower (Commons). */
  clockFace: new THREE.Color('#f1eee6'),
  clockRim: new THREE.Color('#2a2c30'),
  flagPole: new THREE.Color('#c8cacc'),
  flag: new THREE.Color('#c8281e'),
  /** The stand's concrete steps and blue seats, its steel roof (dark trusses under grey sheeting). */
  concrete: new THREE.Color('#bdb9b1'),
  seat: new THREE.Color('#2f62a8'),
  seatPale: new THREE.Color('#dcdcd8'),
  truss: new THREE.Color('#33363b'),
  /** The granite podium's coping, and the planting on it (the parks' lawn green). */
  ashlarTop: new THREE.Color('#9c8b78'),
  podiumGreen: new THREE.Color('#5f7d48'),
};
const CIVIC_KIND: Record<number, number> = {
  [CivicLook.Stone]: Facade.CivicStone, [CivicLook.White]: Facade.CivicWhite, [CivicLook.Colonial]: Facade.Colonial,
  [CivicLook.Clock]: Facade.Colonial, [CivicLook.Stand]: Facade.Stand, [CivicLook.Ashlar]: Facade.Ashlar,
  [CivicLook.ChurchGrey]: Facade.ChurchGrey, [CivicLook.ChurchPink]: Facade.ChurchPink, [CivicLook.ChurchRed]: Facade.ChurchRed,
  [CivicLook.Silk]: Facade.SilkStone, [CivicLook.RedBrick]: Facade.ChurchRed,
};
const CHURCH_WALLS = [Facade.ChurchGrey, Facade.ChurchPink, Facade.ChurchRed];
/** The colours of a temple gate's front (城隍庙's 头门): lacquer, lattice, the board, the lions' stone. */
const TEMPLE_GATE = { door: new THREE.Color('#5a2620'), lattice: new THREE.Color('#6a2418'), bars: new THREE.Color('#3a2a20'), board: new THREE.Color('#2b1f18'), stone: new THREE.Color('#9a958b') };

/**
 * 城隍庙's 头门 (百度全景 2022-01, ISSUES B152): on the yellow front (edge b.tg - 1) a dark lacquered doorway in the
 * middle, a lattice window either side, a dark board over the door, a pair of stone lions before it.
 */
function addTempleGateFront(detail: MeshBuilder, b: BuildingData): void {
  forEdges(b.p, (i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
    if (i !== b.tg! - 1) return;
    const m = len / 2;
    addLedge(detail, ax, ay, ux, uy, nx, ny, m - 1.2, m + 1.2, 0, 3.1, 0.05, TEMPLE_GATE.door);
    addLedge(detail, ax, ay, ux, uy, nx, ny, m - 0.9, m + 0.9, 3.35, 3.95, 0.08, TEMPLE_GATE.board);
    for (const sg of [-1, 1]) {
      const c = m + sg * Math.min(2.8, len / 2 - 1.2);
      addLedge(detail, ax, ay, ux, uy, nx, ny, c - 0.75, c + 0.75, 1.3, 2.8, 0.05, TEMPLE_GATE.lattice);
      for (let k = 1; k < 4; k++) {
        addLedge(detail, ax, ay, ux, uy, nx, ny, c - 0.75 + k * 0.375 - 0.03, c - 0.75 + k * 0.375 + 0.03, 1.3, 2.8, 0.07, TEMPLE_GATE.bars);
        addLedge(detail, ax, ay, ux, uy, nx, ny, c - 0.75, c + 0.75, 1.3 + k * 0.375 - 0.03, 1.3 + k * 0.375 + 0.03, 0.07, TEMPLE_GATE.bars);
      }
      const t = m + sg * 1.9;
      addRoofBox(detail, ax + ux * t + nx * 1.0, ay + uy * t + ny * 1.0, Math.atan2(uy, ux), 0.35, 0.5, 0, 1.3, TEMPLE_GATE.stone);
    }
  });
}

/**
 * A small octagonal pavilion of two eaves on a roof (园林路 × 白塔东路's corner house, 百度全景 2019-04; ISSUES B152): a
 * white drum from the wall top, the lower eave of tiles, a narrower drum, the upper roof to a point, the corners turned up.
 */
function addRoofPavilion(builder: MeshBuilder, [x, y, r, h]: [number, number, number, number], z0: number, index: number): void {
  const ring = (rad: number) => { const p: number[] = []; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; p.push(x + Math.cos(a) * rad, y + Math.sin(a) * rad); } return p; };
  const tint = pick(TINT.roof, index);
  const skirt = (rOut: number, rIn: number, zOut: number, zIn: number) => {
    const o = ring(rOut), n = ring(rIn);
    for (let k = 0; k < 8; k++) {
      const j = (k + 1) % 8, a = v3(o[2 * k], o[2 * k + 1], zOut), bb = v3(o[2 * j], o[2 * j + 1], zOut), c = v3(n[2 * j], n[2 * j + 1], zIn), d = v3(n[2 * k], n[2 * k + 1], zIn);
      const mid = a.clone().add(bb).multiplyScalar(0.5), out = new THREE.Vector3(mid.x - x, 0, mid.z + y).normalize().setY(0.9).normalize();
      builder.quad(a, bb, c, d, tint, out);
      addHipLine(builder, a, d, 0.07);
      const flare = new THREE.Vector3(o[2 * k] - x, 0, -(o[2 * k + 1] - y)).normalize().multiplyScalar(0.45).setY(0.4);
      builder.tri(a, a.clone().add(flare), a.clone().lerp(d, 0.3), COLOR.ridge, UP);
    }
  };
  const z1 = z0 + h * 0.4, z2 = z0 + h * 0.55, z3 = z0 + h * 0.72;
  addRing(builder, ring(r), z0, z1, COLOR.museumWall, () => Facade.None, 0);
  skirt(r + 0.6, r * 0.7, z1, z2);
  addRing(builder, ring(r * 0.7), z2, z3, COLOR.column, () => Facade.None, 0);
  const o = ring(r * 0.7 + 0.5), apex = v3(x, y, z0 + h);
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8, a = v3(o[2 * k], o[2 * k + 1], z3), bb = v3(o[2 * j], o[2 * j + 1], z3);
    builder.tri(a, bb, apex, tint, a.clone().add(bb).multiplyScalar(0.5).sub(apex).setY(0).normalize().setY(0.8).normalize());
    addHipLine(builder, a, apex, 0.07);
  }
}

/** 乐群社会堂's towers' small top windows (B245 第二批): white surround and bars, dark glass. */
const CIVIC_WHITE = new THREE.Color('#f3eee4'), CIVIC_GLASS = new THREE.Color('#2b3035');
const CHURCH = { roof: new THREE.Color('#4a4c50'), spire: new THREE.Color('#3f4246'), cross: new THREE.Color('#e9e6de'), crossRed: new THREE.Color('#c62a2a') };

/** A cross standing at (x, y, z), its arms across `ang` (map angle), `h` tall. */
function addCross(builder: MeshBuilder, x: number, y: number, z: number, ang: number, h: number, color: THREE.Color): void {
  addRoofBox(builder, x, y, ang, 0.08, 0.08, z, z + h, color);
  addRoofBox(builder, x, y, ang, h * 0.32, 0.08, z + h * 0.58, z + h * 0.72, color);
}

/** A flat slab (box) over an oriented rectangle, its underside drawn too. */
function addSlab(builder: MeshBuilder, x: number, y: number, ang: number, hl: number, hw: number, y0: number, y1: number, color: THREE.Color, under: THREE.Color): void {
  addRoofBox(builder, x, y, ang, hl, hw, y0, y1, color);
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u: number, v: number) => v3(x + u * c - v * s, y + u * s + v * c, y0);
  builder.quad(P(-hl, hw), P(hl, hw), P(hl, -hw), P(-hl, -hw), under, UP.clone().negate());
}

/**
 * The landmarks drawn each in its own way (ISSUES B60; b.lm, CivicLook):
 * - Stone, 苏州图书馆 (2001; Commons 2015, 百度全景 2022-09): light stone panels, the entrance glass between stone
 *   piers; a thin grey slab standing out over the flat roof, and on it a top storey set back under a slab of its own.
 * - White: whitewash, grey aluminium windows, a grey plinth, under the grey tiled roof `g` (or a flat roof with a tiled coping).
 * - Colonial, 东吴大学 (林堂 1903): grey brick with red-brick arches and arcades under a grey hipped roof.
 * - Clock, 林堂's square tower: the same brick, a clock on each face near the top, a crenellated parapet, the flag.
 * - Stand, 苏州市体育场's grandstand: the street sides its offices and shops (Facade.Stand), on the side facing the
 *   field (edge `lmf`) concrete steps of blue seats down to a low wall, a steel roof over them on two masts.
 * - Ashlar, 吴宫泛太平洋's podium on 新市路 and 苏州公园's gate piers: rough granite blocks, a coping, planting on top.
 */
function addCivic(builder: MeshBuilder, detail: MeshBuilder, b: BuildingData, seed: number): void {
  const look = b.lm!, kind = CIVIC_KIND[look] ?? Facade.CivicWhite;
  const o = orientedBox(b.p);
  if (look === CivicLook.Toilet || look === CivicLook.ToiletOld) {
    addToilet(builder, detail, b, seed);
    return;
  }
  if (look === CivicLook.Substation) {
    // 配电房 (B67): bare brick, the door's face on `lmf`, a flat roof behind a concrete coping.
    addRing(builder, b.p, 0, b.h, TINT.neutral, (e) => (e === (b.lmf ?? 0) ? Facade.Substation : Facade.BrickSide), seed);
    addRing(builder, b.p, b.h, b.h + COPING, COLOR.coping, () => Facade.None, seed);
    addFlatPolygon(builder, b.p, b.hl, b.h + COPING, COLOR.concreteRoof);
    return;
  }
  if (look === CivicLook.Stand) {
    addStand(builder, detail, b, seed);
    return;
  }
  if (look === CivicLook.Tower) {
    // A bell tower: its walls as the church's, a cornice, a steep pyramid spire, a cross on the point (ISSUES B78).
    const wall = CHURCH_WALLS[b.lmf ?? 0] ?? Facade.ChurchGrey;
    addRing(builder, b.p, 0, b.h, TINT.neutral, () => wall, seed);
    // (No spire, b.tf: 宫巷's two square towers either side of 乐群社会堂's front, 百度全景 2019-04, B152. Over the four
    // storeys a band of small square windows, then flat under a thin cornice of the wall's own colour, no grey slab, no
    // parapet: church_2019_front_h79, _front_h79_up; B245 第二批, 判官 chhigh_top, chSW_top.)
    if (b.tf) {
      const top = b.h + TOWER_TOP.band, pink = new THREE.Color(CHURCH_PINK);
      addRing(builder, b.p, b.h, top, pink, () => Facade.None, seed);
      addRing(builder, b.p, b.h - 0.02, b.h + 0.06, pink.clone().multiplyScalar(0.94), () => Facade.None, seed);
      forEdges(b.p, (_i, ax, ay, _bx, _by, len, ux, uy, nx, ny) => {
        const m = len / 2, z = b.h + TOWER_TOP.band * 0.45, w = TOWER_TOP.win / 2;
        addLedge(detail, ax, ay, ux, uy, nx, ny, m - w - 0.1, m + w + 0.1, z - w - 0.1, z + w + 0.1, 0.03, CIVIC_WHITE);
        addLedge(detail, ax, ay, ux, uy, nx, ny, m - w, m + w, z - w, z + w, 0.045, CIVIC_GLASS);
        addLedge(detail, ax, ay, ux, uy, nx, ny, m - 0.03, m + 0.03, z - w, z + w, 0.06, CIVIC_WHITE);
        addLedge(detail, ax, ay, ux, uy, nx, ny, m - w, m + w, z - 0.03, z + 0.03, 0.06, CIVIC_WHITE);
      });
      const cs = Math.cos(o.ang), sn = Math.sin(o.ang), hl = o.hl + TOWER_TOP.out, hw = o.hw + TOWER_TOP.out;
      const lip = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([u, v]) => [o.cx + u * cs - v * sn, o.cy + u * sn + v * cs]);
      addRing(builder, lip, top - TOWER_TOP.cornice, top, pink, () => Facade.None, seed);
      addFlatPolygon(builder, lip, undefined, top, pink.clone().multiplyScalar(0.8));
      return;
    }
    addSlab(detail, o.cx, o.cy, o.ang, o.hl + 0.3, o.hw + 0.3, b.h, b.h + 0.4, CIVIC.slab, CIVIC.slabUnder);
    const c = Math.cos(o.ang), s = Math.sin(o.ang), top = b.h + 0.4, apex = top + Math.max(o.hl, o.hw) * 2.2;
    const at = (u: number, v: number, z: number) => v3(o.cx + u * c - v * s, o.cy + u * s + v * c, z);
    const tip = at(0, 0, apex);
    const corners: [number, number][] = [[-o.hl, -o.hw], [o.hl, -o.hw], [o.hl, o.hw], [-o.hl, o.hw]];
    for (let k = 0; k < 4; k++) {
      const [u0, v0] = corners[k], [u1, v1] = corners[(k + 1) % 4];
      const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
      builder.tri(at(u0, v0, top), at(u1, v1, top), tip, CHURCH.spire, v3(mu * c - mv * s, mu * s + mv * c, Math.max(o.hl, o.hw) * 0.5).normalize());
    }
    addCross(detail, o.cx, o.cy, apex - 0.1, o.ang, 2.2, b.lmf === 1 ? CHURCH.crossRed : CHURCH.cross);
    return;
  }
  if (look === CivicLook.ChurchGrey || look === CivicLook.ChurchPink || look === CivicLook.ChurchRed) {
    if (look === CivicLook.ChurchPink && b.g) {
      // (乐群社会堂, B245 第二批: its sides stepped in off the towers' outer faces, gongxiang.ts churchHallRing; the sides and
      // back plain pink render, the windows on 莲目巷's side square dark lattice ones drawn by gongxiang.ts, church_2019_SE_h330,
      // not the front's round-headed ones.)
      // (Flat render of the towers' pink, no atlas: Facade.WallPlain's grime came out brown and streaky beside the clean
      // towers, b2-ch-SE first proof.)
      const front = b.lmf ?? 0, pinkWall = new THREE.Color(CHURCH_PINK);
      addRing(builder, churchHallRing(b), 0, b.h, (e) => (e === front ? TINT.neutral : pinkWall), (e) => (e === front ? kind : Facade.None), seed);
    } else addRing(builder, b.p, 0, b.h, TINT.neutral, () => kind, seed);
    if (b.g) {
      // (乐群社会堂's broad gable between its towers, 12.9 m: 5 m of rise, as steep as the real one's under the towers'
      // tops (church_2019_front_h79_up), not the 3.8 m the steep roofs stop at; its cross on that apex. B245.)
      const pink = look === CivicLook.ChurchPink, pinkRise = 5.0;
      addPitchedRoof(builder, b.g, b.h, TINT.neutral, kind, CHURCH.roof, seed, { pitch: 0.95, plainRidge: true, ...(pink ? { minRise: pinkRise, sideEaves: -0.1 } : {}) }, detail);
      // The cross on the front gable: the end of the ridge nearest the front edge's middle, on the ridge as addPitchedRoof
      // caps it (3.8 m): on the wide halls (圣约翰堂 hw 6.9) it had stood 1–3 m clear above it (ISSUES B269).
      const [gx, gy, ga, ghl, ghw] = b.g;
      const e = (b.lmf ?? 0) * 2, n = b.p.length;
      const fx = (b.p[e % n] + b.p[(e + 2) % n]) / 2, fy = (b.p[(e + 1) % n] + b.p[(e + 3) % n]) / 2;
      const sg = (fx - gx) * Math.cos(ga) + (fy - gy) * Math.sin(ga) >= 0 ? 1 : -1;
      addCross(detail, gx + Math.cos(ga) * ghl * sg, gy + Math.sin(ga) * ghl * sg, b.h + (pink ? Math.max(Math.min(ghw * 0.95, 3.8), pinkRise) : Math.min(ghw * 0.95, 3.8)), ga + Math.PI / 2, 2.0, pink ? CHURCH.crossRed : CHURCH.cross);
    } else {
      addRing(builder, b.p, b.h, b.h + COPING, COLOR.coping, () => Facade.None, seed);
      addFlatPolygon(builder, b.p, b.hl, b.h + COPING, COLOR.concreteRoof);
    }
    return;
  }
  if (look === CivicLook.Silk) {
    addRing(builder, b.p, 0, b.h, TINT.neutral, () => kind, seed);
    addSlab(builder, o.cx, o.cy, o.ang, o.hl + 0.4, o.hw + 0.4, b.h - 0.05, b.h + 0.3, CIVIC.slab, CIVIC.slabUnder);
    return;
  }
  addRing(builder, b.p, 0, b.h, TINT.neutral, () => kind, seed);
  if (look === CivicLook.Stone) {
    addFlatPolygon(builder, b.p, b.hl, b.h, COLOR.concreteRoof);
    addSlab(builder, o.cx, o.cy, o.ang, o.hl + 1.2, o.hw + 1.2, b.h - 0.05, b.h + 0.35, CIVIC.slab, CIVIC.slabUnder);
    // The top storey, set back 3-4 m, under its own slab.
    const inset = Math.min(4, o.hw * 0.3), top = b.h + 0.35 + 3.6;
    const c = Math.cos(o.ang), s = Math.sin(o.ang), hl = o.hl - inset, hw = o.hw - inset;
    if (hl > 2 && hw > 2) {
      const ring: number[] = [];
      for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) ring.push(o.cx + u * c - v * s, o.cy + u * s + v * c);
      addRing(builder, ring, b.h + 0.35, top, TINT.neutral, () => Facade.CivicStone, seed + 1);
      addSlab(builder, o.cx, o.cy, o.ang, hl + 0.9, hw + 0.9, top - 0.05, top + 0.3, CIVIC.slab, CIVIC.slabUnder);
    }
    return;
  }
  if (look === CivicLook.Ashlar) {
    addRing(builder, b.p, b.h, b.h + 0.3, CIVIC.ashlarTop, () => Facade.None, seed);
    // A podium is planted on top; a gate pier is capped with stone.
    addFlatPolygon(builder, b.p, b.hl, b.h + 0.3, o.hl * o.hw > 30 ? CIVIC.podiumGreen : CIVIC.ashlarTop);
    return;
  }
  if (look === CivicLook.Clock) {
    addFlatPolygon(builder, b.p, b.hl, b.h, COLOR.concreteRoof);
    // A cornice of red brick, the parapet's merlons round the top.
    addSlab(detail, o.cx, o.cy, o.ang, o.hl + 0.25, o.hw + 0.25, b.h - 0.45, b.h - 0.15, new THREE.Color('#8b3f2f'), new THREE.Color('#6d3a2e'));
    const c = Math.cos(o.ang), s = Math.sin(o.ang);
    const at = (u: number, v: number): [number, number] => [o.cx + u * c - v * s, o.cy + u * s + v * c];
    for (const [hl, hw, along] of [[o.hl, o.hw, true], [o.hw, o.hl, false]] as [number, number, boolean][]) {
      const n = Math.max(2, Math.round((2 * hl) / 1.1));
      for (const sv of [1, -1]) for (let k = 0; k <= n; k += 2) {
        const t = -hl + (2 * hl * k) / n;
        const [mx, my] = along ? at(t, sv * (hw - 0.2)) : at(sv * (hw - 0.2), t);
        addRoofBox(detail, mx, my, o.ang, 0.28, 0.2, b.h, b.h + 0.9, new THREE.Color('#77746e'));
      }
    }
    // A clock face high on each side: a white disc in a dark rim, the hands at ten past ten.
    const r = Math.min(1.3, Math.min(o.hl, o.hw) * 0.42), cy = b.h - 2.4;
    for (const [du, dv] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const off = du ? o.hl + 0.06 : o.hw + 0.06;
      const [fx, fy] = at(du * off, dv * off);
      const nx = du * c - dv * s, ny = du * s + dv * c, tx = -ny, ty = nx;
      const out = v3(nx, ny);
      const pt = (a: number, rr: number, d = 0) => v3(fx + tx * Math.cos(a) * rr + nx * d, fy + ty * Math.cos(a) * rr + ny * d, cy + Math.sin(a) * rr);
      for (let k = 0; k < 16; k++) {
        const a0 = (k / 16) * Math.PI * 2, a1 = ((k + 1) / 16) * Math.PI * 2;
        detail.tri(pt(0, 0, 0.01), pt(a0, r + 0.14, 0.01), pt(a1, r + 0.14, 0.01), CIVIC.clockRim, out);
        detail.tri(pt(0, 0, 0.03), pt(a0, r, 0.03), pt(a1, r, 0.03), CIVIC.clockFace, out);
      }
      for (const [a, len, w] of [[Math.PI * 0.83, r * 0.55, 0.09], [Math.PI * 0.17, r * 0.85, 0.06]] as [number, number, number][]) {
        const ex = Math.cos(a), ey = Math.sin(a);
        const q = (sx: number, sy: number) => v3(fx + tx * sx + nx * 0.05, fy + ty * sx + ny * 0.05, cy + sy);
        detail.quad(q(-ey * w, ex * w), q(ex * len - ey * w, ey * len + ex * w), q(ex * len + ey * w, ey * len - ex * w), q(ey * w, -ex * w), CIVIC.clockRim, out);
      }
    }
    // The flag on its pole.
    addRoofBox(detail, o.cx, o.cy, o.ang, 0.05, 0.05, b.h, b.h + 6, CIVIC.flagPole);
    const [px, py] = [o.cx, o.cy], fl = 2.2;
    detail.quad(v3(px, py, b.h + 5.9), v3(px + c * fl, py + s * fl, b.h + 5.8), v3(px + c * fl, py + s * fl, b.h + 4.5), v3(px, py, b.h + 4.4), CIVIC.flag, v3(-s, c));
    detail.quad(v3(px + c * fl, py + s * fl, b.h + 5.8), v3(px, py, b.h + 5.9), v3(px, py, b.h + 4.4), v3(px + c * fl, py + s * fl, b.h + 4.5), CIVIC.flag, v3(s, -c));
    return;
  }
  // White, Colonial and RedBrick: a tiled roof over `g`, or a flat roof behind a tiled coping.
  if (b.g) {
    const style: RoofStyle = look === CivicLook.Colonial || look === CivicLook.RedBrick ? { pitch: 0.42, plainRidge: true } : { pitch: 0.5 };
    addPitchedRoof(builder, b.g, b.h, TINT.neutral, kind, pick(TINT.roof, seed), seed, style, detail);
    return;
  }
  addRing(builder, b.p, b.h, b.h + COPING, COLOR.coping, () => Facade.None, seed);
  addFlatPolygon(builder, b.p, b.hl, b.h + COPING, COLOR.concreteRoof);
}

/**
 * A public toilet (ISSUES B64), its door on edge `lmf`: the front one tile of Facade.Toilet (or ToiletOld) across, so
 * the modelled pieces stand where that tile paints the door and windows. The new 苏式 one (学士街, 百步街, 十全街):
 * white ends and back, a tiled gable roof, small tiled hoods over the door and the two windows, a granite step. The
 * older one: whitewashed ends, a lower roof, a cement step.
 */
function addToilet(builder: MeshBuilder, detail: MeshBuilder, b: BuildingData, seed: number): void {
  const old = b.lm === CivicLook.ToiletOld, n = b.p.length / 2, f = b.lmf ?? 0;
  addRing(builder, b.p, 0, b.h, TINT.neutral, (e) => (e === f ? (old ? Facade.ToiletOld : Facade.Toilet) : old ? Facade.TradSide : Facade.ToiletSide), seed);
  // (The gables plain whitewash: the side tile's plinth would come again up there.)
  if (b.g) addPitchedRoof(builder, b.g, b.h, TINT.neutral, Facade.TradSide, pick(TINT.roof, seed), seed, { pitch: old ? 0.42 : 0.55, plainRidge: old }, detail);
  else addFlatPolygon(builder, b.p, b.hl, b.h, COLOR.concreteRoof);
  const ax = b.p[f * 2], ay = b.p[f * 2 + 1], bx = b.p[((f + 1) % n) * 2], by = b.p[((f + 1) % n) * 2 + 1];
  const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
  // Metres along the painted front (6.4 or 5.0 m) to metres along this edge.
  const k = len / (old ? 5.0 : 6.4);
  const at = (t: number) => [ax + ux * t * k, ay + uy * t * k] as const;
  if (!old) {
    // Hoods: over the door (2.75..3.95 m on the tile), the windows (0.55..2.05, 4.85..5.85).
    const tint = pick(TINT.roof, seed + 1);
    for (const [t0, t1, y] of [[2.45, 4.25, 2.62], [0.3, 2.3, 2.52], [4.6, 6.1, 2.52]]) {
      const [hx, hy] = at(t0);
      addPentRoof(detail, hx, hy, ux, uy, nx, ny, (t1 - t0) * k, y, 0.42, tint, seed, 0.8);
    }
  }
  const [sx, sy] = at(old ? 2.5 : 3.35);
  addWallBox(detail, sx, sy, ux, uy, nx, ny, 0, 0.12, (old ? 2.2 : 1.0) * k, old ? 0.5 : 0.85, old ? TOILET.cement : TOILET.step);
}
const TOILET = { step: new THREE.Color('#b9b5ac'), cement: new THREE.Color('#9a978f') };

/**
 * 苏州市体育场's grandstand (百度全景 环体路 2019-04, satellite): its back to the street, two storeys of offices and
 * shops (Facade.Stand); facing the field, concrete steps of blue seats rising from a low wall at the track to the
 * top of the back, the end walls cut to the slope; over the seats a cantilevered steel roof, dark trusses under grey
 * sheeting, rising toward the field, hung from two masts at the back.
 */
function addStand(builder: MeshBuilder, detail: MeshBuilder, b: BuildingData, seed: number): void {
  const n = b.p.length / 2, f = b.lmf ?? 0;
  const ax = b.p[f * 2], ay = b.p[f * 2 + 1], bx = b.p[((f + 1) % n) * 2], by = b.p[((f + 1) % n) * 2 + 1];
  const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
  // The ring is counter-clockwise: the inside is to the left of the field edge.
  const ix = -uy, iy = ux;
  let depth = 0;
  for (let i = 0; i < n; i++) depth = Math.max(depth, (b.p[i * 2] - ax) * ix + (b.p[i * 2 + 1] - ay) * iy);
  const front = 1.1, back = 2.6, rows = Math.max(3, Math.floor((depth - back) / 0.85));
  const tread = (depth - back) / rows, riser = (b.h - 0.6 - front) / rows;
  const P = (t: number, d: number, h: number) => v3(ax + ux * t + ix * d, ay + uy * t + iy * d, h);
  // The height of the seating at a depth d from the field edge.
  const slope = (d: number) => (d >= depth - back ? b.h : front + Math.min(rows, Math.ceil(d / tread)) * riser);
  // Street sides: walls to the full height, but the two ends, which follow the slope of the seats.
  for (let i = 0; i < n; i++) {
    if (i === f) continue;
    const j = (i + 1) % n;
    const x0 = b.p[i * 2], y0 = b.p[i * 2 + 1], x1 = b.p[j * 2], y1 = b.p[j * 2 + 1];
    const d0 = (x0 - ax) * ix + (y0 - ay) * iy, d1 = (x1 - ax) * ix + (y1 - ay) * iy;
    const h0 = Math.abs(d0 - d1) > 1 ? slope(d0) : b.h, h1 = Math.abs(d0 - d1) > 1 ? slope(d1) : b.h;
    const L = Math.hypot(x1 - x0, y1 - y0), bays = Math.max(1, Math.round(L / FACADE_LAYOUT[Facade.Stand].bay));
    const out = v3(y1 - y0, -(x1 - x0)).normalize();
    if (Math.abs(h0 - h1) < 0.01) builder.quad(v3(x0, y0, 0), v3(x1, y1, 0), v3(x1, y1, h1), v3(x0, y0, h0), TINT.neutral, out, { kind: Facade.Stand, seed, uv: [[0, 0], [bays, 0], [bays, h1], [0, h0]] });
    else {
      // Stepped down the end: one quad per row, so the top follows the seats.
      const steps = 12;
      for (let k = 0; k < steps; k++) {
        const ta = k / steps, tb = (k + 1) / steps;
        const da = d0 + (d1 - d0) * ta, db = d0 + (d1 - d0) * tb, h = Math.max(slope(da), slope(db));
        builder.quad(v3(x0 + (x1 - x0) * ta, y0 + (y1 - y0) * ta, 0), v3(x0 + (x1 - x0) * tb, y0 + (y1 - y0) * tb, 0), v3(x0 + (x1 - x0) * tb, y0 + (y1 - y0) * tb, h), v3(x0 + (x1 - x0) * ta, y0 + (y1 - y0) * ta, h), TINT.neutral, out,
          { kind: Facade.Stand, seed, uv: [[bays * ta, 0], [bays * tb, 0], [bays * tb, h], [bays * ta, h]] });
      }
    }
  }
  // The low wall at the track, the steps and seats, the walkway at the back.
  builder.quad(P(0, 0, 0), P(len, 0, 0), P(len, 0, front), P(0, 0, front), CIVIC.concrete, v3(-ix, -iy));
  for (let k = 0; k < rows; k++) {
    const d0 = k * tread, d1 = (k + 1) * tread, h = front + k * riser, h2 = front + (k + 1) * riser;
    builder.quad(P(0, d0, h), P(len, d0, h), P(len, d1, h), P(0, d1, h), CIVIC.concrete, UP);
    builder.quad(P(0, d1, h), P(len, d1, h), P(len, d1, h2), P(0, d1, h2), CIVIC.concrete, v3(-ix, -iy));
    // A row of seats along the back of each step: blue, the aisles left pale.
    for (let t = 0.6; t < len - 0.6; t += 9) {
      const t1 = Math.min(t + 7.6, len - 0.6);
      detail.quad(P(t, d1 - 0.35, h), P(t1, d1 - 0.35, h), P(t1, d1 - 0.12, h + 0.42), P(t, d1 - 0.12, h + 0.42), CIVIC.seat, v3(-ix, -iy).add(UP));
    }
  }
  builder.quad(P(0, depth - back, b.h), P(len, depth - back, b.h), P(len, depth, b.h), P(0, depth, b.h), COLOR.concreteRoof, UP);
  // The roof: from over the back of the stand out past the front, rising toward the field.
  const r0 = depth + 0.5, r1 = -1.5, y0 = b.h + 2.4, y1 = b.h + 4.6;
  const sheet = (u: number, d: number, y: number) => P(u, d, y);
  const roofUv = (a: number, c: number, e: number, g: number): Surface => ({ kind: Facade.MetalRoof, seed, uv: [[a, c], [e, c], [e, g], [a, g]] });
  const bay = FACADE_LAYOUT[Facade.MetalRoof].bay;
  builder.quad(sheet(0, r0, y0 + 0.5), sheet(len, r0, y0 + 0.5), sheet(len, r1, y1 + 0.5), sheet(0, r1, y1 + 0.5), TINT.neutral, UP, roofUv(0, 0, len / bay, (r0 - r1) / bay));
  builder.quad(sheet(0, r1, y1), sheet(len, r1, y1), sheet(len, r0, y0), sheet(0, r0, y0), CIVIC.truss, UP.clone().negate());
  builder.quad(sheet(0, r1, y1), sheet(len, r1, y1), sheet(len, r1, y1 + 0.5), sheet(0, r1, y1 + 0.5), CIVIC.truss, v3(-ix, -iy));
  builder.quad(sheet(len, r0, y0), sheet(0, r0, y0), sheet(0, r0, y0 + 0.5), sheet(len, r0, y0 + 0.5), CIVIC.truss, v3(ix, iy));
  // Trusses across under the sheeting, and the posts and masts holding it up at the back.
  for (let t = 0; t <= len + 0.01; t += len / Math.max(2, Math.round(len / 6))) {
    detail.quad(sheet(t - 0.12, r1, y1), sheet(t + 0.12, r1, y1), sheet(t + 0.12, r0, y0), sheet(t - 0.12, r0, y0), CIVIC.truss, UP.clone().negate());
    detail.quad(sheet(t, r1, y1 - 0.9), sheet(t, r0, y0 - 0.6), sheet(t, r0, y0), sheet(t, r1, y1), CIVIC.truss, v3(ux, uy));
  }
  for (const t of [len * 0.22, len * 0.78]) {
    const [mx, my] = [ax + ux * t + ix * (depth - 0.6), ay + uy * t + iy * (depth - 0.6)];
    addRoofBox(detail, mx, my, Math.atan2(uy, ux), 0.25, 0.25, b.h, b.h + 11, CIVIC.truss);
    // Stays from the mast head down to the roof's front edge and to its back.
    for (const [d, y] of [[r1, y1 + 0.5], [r0 - 1, y0 + 0.5]]) {
      const tx = ax + ux * t + ix * d, ty = ay + uy * t + iy * d;
      detail.quad(v3(mx, my, b.h + 10.8), v3(mx + ux * 0.06, my + uy * 0.06, b.h + 10.8), v3(tx + ux * 0.06, ty + uy * 0.06, y), v3(tx, ty, y), CIVIC.truss, v3(ix, iy));
    }
  }
  void seed;
}

/** Patches the facade material to sample the facade atlas on surfaces with a facade kind. */
/**
 * ?real=1 (world/realScans.ts, ISSUES B192), spliced in where the facade shader has read the atlas:
 *  - 步行广场的花岗岩板 (Facade.PedTiles): the atlas keeps the slabs, their joints and each slab's tone; the scanned
 *    granite's grain is laid over them by the world metre, turned and shifted tile by tile so it never repeats.
 *  - 城墙 (landmarkGates.ts: Facade.Stone in the wall's own grey, CITY_BRICK; the canals' and bridges' ashlar is
 *    Facade.Stone too and stays as it is): the atlas's ashlar courses and their relief give way to scanned brick, by
 *    the metre along and up the wall (the courses level whichever way the wall runs), 10.5 cm a course as the 城砖 are;
 *    weathered in broad patches and in streaks down the face so the 2.4 m picture is not read as a pattern; its
 *    joints sunk a little (the normal tilted by the scan's own brightness).
 */
const CITY_BRICK = new THREE.Color('#c2c2bd');
function realScanSurfaces(): string {
  const f = (v: number) => v.toFixed(4);
  return `
          if (facadeKind == ${Facade.PedTiles}) {
            // (Twice: the crystals up close, and the same picture 5 m across for the cloudy patches seen from further off.)
            float grain = scanGrainA(uWallDetail, 0.0, vLampW.xz / ${f(FACADE_SCAN.granite)}).g * 2.0;
            float cloud = scanGrainA(uWallDetail, 0.0, vLampW.xz / 5.3 + 0.37).g * 2.0;
            facadeTex.rgb *= mix(1.0, grain, 0.6) * mix(1.0, cloud, 0.3);
          }
          #ifdef USE_COLOR
          else if (facadeKind == ${Facade.Stone} && distance(vColor.rgb, vec3(${f(CITY_BRICK.r)}, ${f(CITY_BRICK.g)}, ${f(CITY_BRICK.b)})) < 0.02) {
            vec2 wm = vec2(vFUV.x * uFacadeBay[facadeKind], fy);
            vec2 bq = wm / ${f(FACADE_SCAN.brick)};
            float brick = texture(uWallDetail, vec3(bq, 0.0)).b * 2.0;
            float wear = scanNoise(wm * 0.19) * 0.55 + scanNoise(wm * 0.7 + 3.7) * 0.2 + scanNoise(wm * vec2(1.4, 0.11) + 7.0) * 0.25;
            vec3 tone = vec3(0.330, 0.334, 0.338) * (0.66 + 0.68 * wear);
            facadeTex.rgb = tone * mix(1.0, brick, 0.85);
            // (No ashlar relief under the brick; the brick's own joints instead.)
            facadeDN = vec3(0.0);
            facadeSun = 1.0;
            facadeCavity = 1.0;
            if (bumpK > 0.0) {
              float e = 0.006;
              float bl = texture(uWallDetail, vec3(bq - vec2(e / ${f(FACADE_SCAN.brick)}, 0.0), 0.0)).b;
              float br = texture(uWallDetail, vec3(bq + vec2(e / ${f(FACADE_SCAN.brick)}, 0.0), 0.0)).b;
              float bd = texture(uWallDetail, vec3(bq - vec2(0.0, e / ${f(FACADE_SCAN.brick)}), 0.0)).b;
              float bu = texture(uWallDetail, vec3(bq + vec2(0.0, e / ${f(FACADE_SCAN.brick)}), 0.0)).b;
              vec2 slope = clamp(vec2(br - bl, bu - bd) * 0.012 / (2.0 * e), -1.2, 1.2);
              facadeDN = -(slope.x * rT + slope.y * rB) * bumpK;
            }
          }
          #endif`;
}

function applyFacadeShader(material: THREE.MeshLambertMaterial, atlas: THREE.Texture, atlas2: THREE.Texture): void {
  const uniforms = {
    uFacadeMap: { value: atlas },
    uFacadeMap2: { value: atlas2 },
    // The night glow painted with each page (ISSUES B55).
    uGlowMap: { value: facadeGlow(0) },
    uGlowMap2: { value: facadeGlow(1) },
    uGlossMap: { value: facadeGloss(0) },
    uGlossMap2: { value: facadeGloss(1) },
    // The relief painted with each page (ISSUES B102): parallax on the PBR tiers, the slope's normal on all.
    uReliefMap: { value: facadeRelief(0) },
    uReliefMap2: { value: facadeRelief(1) },
    uReliefScale: { value: RELIEF.scale },
    uPom: { value: PBR ? 1 : 0 },
    // The street's reflection in the glass (shading.ts StreetCube, B102).
    uStreet: STREET.map,
    uStreetK: STREET.k,
    uFxWet: FX.wetcube,
    uBuildFx: BUILD_FX,
    uNight: NIGHT,
    uWindows: WINDOWS,
    uRealT: REAL_T,
    uTvOn: TV_ON,
    uShops: SHOPS_OPEN,
    uWet: WET,
    uLamps: LAMPS,
    uLampMap: LAMP_LIGHT.map,
    uLampRect: LAMP_LIGHT.rect,
    uLampTint: { value: LAMP_TINT },
    uBeisiFlood: BEISI_FLOOD,
    uRuiguangFlood: RUIGUANG_FLOOD,
    uRuiguangDim: RUIGUANG_DIM,
    uSanqingFlood: SANQING_FLOOD,
    uSanqingFront: SANQING_FRONT,
    uDarkHalls: DARK_HALLS,
    uDarkHallDirs: DARK_HALL_DIRS,
    uPanmenFlood: PANMEN_FLOOD,
    uPanmenWeather: PANMEN_WEATHER,
    uPanmenWater: PANMEN_WATER,
    uPanmenU: PANMEN_U,
    ...shopLightUniforms(),
    uFacadeLayout: { value: facadeLayoutUniform() },
    uFacadeBay: { value: facadeBayUniform() },
  };
  // (?real=1 windows, realWalls.ts REAL_WINDOWS.) The relief read at `uv`, the footprint `dx`, `dy`.
  const WIN = REAL_WINDOWS;
  /**
   * Lit windows by night (ISSUES B270, 12-18): no ring of dots round them, each room a little brighter or dimmer, and
   * nothing of the street's mirror over a lit pane (it laid a blue-white sheen over it). `?rwinlit=0` as before;
   * `?rwinvar=` how much dimmer the dimmest room is (0.45).
   */
  const LIT_WIN = new URLSearchParams(location.search).get('rwinlit') !== '0';
  /** B273: televisions flickering in a few lit windows, a failing tube in fewer (?rflicker=0 none; ?rtv the share). */
  const TV_FLICKER = new URLSearchParams(location.search).get('rflicker') !== '0';
  const TV_SHARE = Number(new URLSearchParams(location.search).get('rtv') ?? 0.035), TUBE_SHARE = 0.006;
  const LIT_WIN_VAR = Number(new URLSearchParams(location.search).get('rwinvar') ?? 0.45);
  const rel = (uv: string, dx = 'gx', dy = 'gy') => `(page2 ? textureGrad(uReliefMap2, ${uv}, ${dx}, ${dy}).r : textureGrad(uReliefMap, ${uv}, ${dx}, ${dy}).r)`;
  const HOME_KINDS = [Facade.TradHouse, Facade.TradShop, Facade.Residential, Facade.ResidentialShop, Facade.TradTimber, Facade.ResidentialNew, Facade.ShutterShop, Facade.ShutterShut, Facade.Xincun, Facade.XincunSide, Facade.TradShopWhite]
    .map((k) => `facadeKind == ${k}`).join(' || ');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // (?real=1, world/realScans.ts: in the painted grain's place a picture of three scans, the walls' grain in R, the
    // squares' granite in G, the city walls' brick in B; this shader has no texture unit to spare for more.)
    shader.uniforms.uWallDetail = SCANS ? facadeScans(atlas.anisotropy) : { value: wallDetailTexture(atlas.anisotropy) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute ${WALL_TOP ? 'vec3' : 'vec2'} aFacade;\nattribute vec2 aFUV;\nvarying ${WALL_TOP ? 'vec3' : 'vec2'} vFacade;\nvarying vec2 vFUV;\nvarying vec3 vLampW;\nvarying vec3 vLampN;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = aFacade;\nvFUV = aFUV;\nvLampW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLampN = normalize(mat3(modelMatrix) * objectNormal);')
    // (laundry.ts: the washing is taken in when it rains.)
    if (REAL_LAUNDRY) shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWet;${WASHING_WIND ? WIND_GLSL + WASHING_SWAY_GLSL : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WASHING_WIND ? WASHING_SWAY_LINE('objectNormal') : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n  if ( aFacade.x < 0.5 && abs( aFacade.y - ${WASHING.toFixed(1)} ) < 0.5 && uWet > aFUV.x ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );`);
    fadeWashing(shader);
    // (REAL_ENV_GLOSS_KEEP, realLook.ts shadeFill: the facades' glass keeps the sky's sheen it was judged with, B192 第十三轮.)
    shader.fragmentShader = ('#define REAL_ENV_GLOSS_KEEP\n' + shader.fragmentShader)
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uFacadeMap;
        uniform sampler2D uFacadeMap2;
        uniform sampler2D uGlowMap;
        uniform vec3 uBeisiFlood;
        uniform vec3 uRuiguangFlood;
        uniform float uRuiguangDim;
        uniform vec3 uSanqingFlood;
        uniform vec2 uSanqingFront;
        uniform vec4 uDarkHalls[4];
        uniform vec2 uDarkHallDirs[4];
        uniform vec3 uPanmenFlood;
        uniform vec4 uPanmenWeather;
        uniform vec4 uPanmenWater;
        uniform vec2 uPanmenU;
        uniform sampler2D uGlowMap2;
        uniform sampler2D uGlossMap;
        uniform sampler2D uGlossMap2;
        uniform sampler2D uReliefMap;
        uniform sampler2D uReliefMap2;
        uniform float uReliefScale;
        uniform float uPom;
        uniform samplerCube uStreet;
        uniform float uStreetK;
        uniform float uFxWet;
        uniform float uBuildFx;
        uniform float uNight;
        uniform float uWindows;
        uniform float uRealT;
        uniform float uTvOn;
        uniform float uShops;
        uniform float uWet;
        uniform vec4 uFacadeLayout[${FACADE_KINDS}];
        uniform float uFacadeBay[${FACADE_KINDS}];
        uniform ${SCANS ? 'sampler2DArray' : 'sampler2D'} uWallDetail;
        ${SCANS ? SCAN_ARRAY_GLSL : ''}
        uniform float uLamps;
        uniform vec3 uLampTint;
        varying ${WALL_TOP ? 'vec3' : 'vec2'} vFacade;
        varying vec2 vFUV;
        varying vec3 vLampW;
        varying vec3 vLampN;
        ${LAMP_LIGHT_GLSL}
        ${WALL_TOP ? REAL_DIRT_GLSL : ''}
        float facadeHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float facadeNoise(vec2 p, float seed) {
          vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
          return mix(mix(facadeHash(vec3(i, seed)), facadeHash(vec3(i + vec2(1.0, 0.0), seed)), u.x),
                     mix(facadeHash(vec3(i + vec2(0.0, 1.0), seed)), facadeHash(vec3(i + vec2(1.0, 1.0), seed)), u.x), u.y);
        }
        ${WIN ? REAL_WINDOW_GLSL : ''}
        // The joints the shader draws (ISSUES B101): the grey bricks' lime joints and the glazed tiles' grey ones, as
        // masks on their own grids, antialiased by the footprint aw; sampled either side too for the bump (B102).
        float brickJoint(vec2 bk, vec2 aw) {
          float jx = 1.0 - smoothstep(0.045 - aw.x, 0.045 + aw.x, fract(bk.x)), jy = 1.0 - smoothstep(0.13 - aw.y, 0.13 + aw.y, fract(bk.y));
          return max(jx, jy);
        }
        float tileJoint(vec2 tk, vec2 aw) {
          float jx = 1.0 - smoothstep(0.08 - aw.x, 0.08 + aw.x, fract(tk.x)), jy = 1.0 - smoothstep(0.16 - aw.y, 0.16 + aw.y, fract(tk.y));
          return max(jx, jy);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 facadeGlow = vec3(0.0);
        vec3 trimGlow = vec3(0.0);
        float streetLampK = 1.0;   // 0 indoors (苏州博物馆's lobby, B203: the street lamps' light would come through its walls)
        float facadeGloss = 0.0;
        // (B271 ⑥: 1 on the paving laid from this atlas (平江路's slabs, 观前街's granite, the pavements), for its wet sheen.)
        float facadePave = 0.0;
        // The relief's tilt of the normal (normal_fragment_maps) and the sun's self-shadow in its hollows (lights_fragment_begin).
        vec3 facadeDN = vec3(0.0);
        float facadeSun = 1.0;
        float facadeCavity = 1.0;
        // How much sky and sun the surface gives back as sheen (1 as three shades it).
        float facadeSheen = 1.0;
        // (?real=1 windows, B192 第十二轮: how much a hollow's own edges keep the sky off the point seen, 0 none; 1 on
        // the side of a hollow, a window's reveal; the pane's own tilt, for what it mirrors.)
        float winOcc = 0.0;
        float winSide = 0.0;
        vec3 winTilt = vec3(0.0);
        // (How much of the street a pane mirrors and how blurred: a home's window sharp; an office's, a shop's and a
        // curtain wall's faint and blurred, the 128 px cube being no mirror for a wall of glass seen close.)
        float winMirror = 1.0;
        float winLod = 0.5;
        // (How deep the parallax found the point, -1 where it did not run: the glass's gloss is kept to a pane's own depth.)
        float winH = -1.0;
        // How matte the surface is on the PBR tiers (B102): render and brick matte, glazed tiles and dressed stone
        // with a sheen, the paving's worn granite a little, glass near a mirror (the gloss map).
        float facadeRough = 0.92;
        int facadeKind = int(vFacade.x + 0.5);
        ${WINDOW_WALL_TRIAL ? `bool recessed = facadeKind == ${RECESSED_FACE};
        if (recessed) facadeKind = ${Facade.ResidentialNew};` : ''}
        if (facadeKind > 0) {
          vec4 L = uFacadeLayout[facadeKind];
          float fy = vFUV.y;
          float row, lv, storey;
          if (fy < L.x) { row = L.z; lv = fy / L.x; storey = 0.0; }
          else { float t = (fy - L.x) / L.y; storey = 1.0 + floor(t); lv = fract(t); row = L.w; }
          float bay = floor(vFUV.x);
          // (Freshly whitewashed, b.nw: FRESH over all the rest.)
          bool fresh = vFacade.y >= ${FRESH.toFixed(1)};
          float fseed0 = mod(vFacade.y, ${FRESH.toFixed(1)});
          bool oldWear = fseed0 >= ${OLD_WEAR.toFixed(1)};
          float fseed = mod(fseed0, ${OLD_WEAR.toFixed(1)});
          // (The tarred foot, b.dk: TAR_FOOT under OLD_WEAR.)
          bool tarFoot = fseed >= ${TAR_FOOT.toFixed(1)};
          fseed = mod(fseed, ${TAR_FOOT.toFixed(1)});
          float variant = floor(facadeHash(vec3(bay, storey, fseed)) * ${FACADE_COLS.toFixed(1)});
          // (Shops long shut, ShutterShut: the shutter row's shut variants only, 0 and 2.)
          if (facadeKind == ${Facade.ShutterShut} && storey < 0.5) variant = floor(variant * 0.5) * 2.0;
          // (Rows past the first page's are on the second texture.)
          bool page2 = row >= ${FACADE_ROWS.toFixed(1)} - 0.5;
          if (page2) row -= ${FACADE_ROWS.toFixed(1)};
          vec2 grid = vec2(${FACADE_COLS.toFixed(1)}, page2 ? ${FACADE_ROWS2.toFixed(1)} : ${FACADE_ROWS.toFixed(1)});
          vec2 cell = vec2(variant, grid.y - 1.0 - row);
          // Kept half a pixel inside the cell, so the filtering never takes in the cell next to it (a pale
          // line where herringbone pavers wrap, from the granite row above them).
          const float inset = ${(0.5 / FACADE_TILE).toFixed(6)};
          vec2 auv = (cell + clamp(vec2(fract(vFUV.x), lv), inset, 1.0 - inset)) / grid;
          vec2 cont = vec2(vFUV.x, fy / L.y);
          // (The gradients scaled by 0.85, a quarter of a mip level sharper than the footprint asks, so the windows
          // of a wall 200-400 m off still read as dark holes instead of averaging into the plaster; 0.75 made the far
          // windows shimmer as the camera moved, far-flicker.mjs; ISSUES B98.)
          vec2 gx = dFdx(cont) * 0.85 / grid, gy = dFdy(cont) * 0.85 / grid;
          // The relief (ISSUES B102; facadeAtlas.ts RELIEF): near the camera the view ray is marched through the
          // painted relief (parallax occlusion), so the windows are hollows and the sills and cages stand out; the
          // sun's self-shadow is cast in the hollows; and the normal is tilted by the relief's slope (joints, tiles,
          // the window reveals). Faded out as a metre of wall shrinks to a few pixels, where none of it would show.
          vec2 rUv = auv, winUv = auv;
          vec2 winFace = vec2(1.0);
          vec3 rT = vec3(0.0), rB = vec3(0.0);
          float bumpK = 0.0, storeyM = storey < 0.5 ? L.x : L.y;
          {
            vec2 mM = vec2(vFUV.x * uFacadeBay[facadeKind], fy);
            float mpp = max(fwidth(mM.x), fwidth(mM.y));
            // (Parallax and the self-shadow out to about 130 m at 1280 px, the slope's shading further: ISSUES B102.)
            float pomK = 1.0 - smoothstep(0.05, 0.16, mpp);
            bumpK = 1.0 - smoothstep(0.06, 0.24, mpp);
            vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
            vec3 P = -vViewPosition;
            vec3 dp1 = dFdx(P), dp2 = dFdy(P);
            vec2 duv1 = dFdx(mM), duv2 = dFdy(mM);
            vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
            vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
            vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
            float lT = dot(T, T), lB = dot(B, B);
            if (bumpK > 0.0 && lT > 1e-12 && lB > 1e-12) {
              T *= inversesqrt(lT);
              B *= inversesqrt(lB);
              rT = T;
              rB = B;
              // Atlas uv per metre along and up the cell; the cell's bounds; a relief texel.
              vec2 perM = vec2(1.0 / uFacadeBay[facadeKind], 1.0 / storeyM) / grid;
              vec2 cellMin = (cell + inset) / grid, cellMax = (cell + 1.0 - inset) / grid;
              float rH = 1.0;
              if (uPom > 0.5 && pomK > 0.0${WINDOW_WALL_TRIAL ? ' && !recessed' : ''}) {
                vec3 V = normalize(vViewPosition);
                vec3 Vt = vec3(dot(V, T), dot(V, B), dot(V, N));
                if (Vt.z > 0.12) {
                  // The uv the ray moves for a unit of relief depth; eight steps down from the quad (the wall itself is
                  // met by the second), then the crossing found between the last two samples.
                  vec2 ray = Vt.xy / Vt.z * uReliefScale * perM;
                  float h = 1.0, texH = page2 ? textureGrad(uReliefMap2, auv, gx, gy).r : textureGrad(uReliefMap, auv, gx, gy).r;
                  if (texH < 1.0) {
                    float prevH = h, prevTex = texH;
                    vec2 uv = auv;
                    ${WIN ? `// (?real=1 windows: a ray that goes in over a deep hollow's floor, a pane or a door, takes more steps the more
                    // it slants, one every 3.5 cm across the wall, 32 at most: with eight, along a lane's wall, the far reveal
                    // came out ragged and crawled as the camera moved. Over the wall or a cage's shallow plane eight as ever:
                    // a cage's bars marched any finer shimmer.)
                    float pomN = texH < 0.5 && ${WIN_KNOB.steps.toFixed(1)} > 0.5 ? clamp(ceil(length(Vt.xy) / Vt.z * uReliefScale / 0.035), 8.0, 32.0) : 8.0, pomD = 1.0 / pomN;
                    // (A ray that goes in over the wall itself and is still over it where it comes down to the wall's level has
                    // met the wall there: read once. The eight steps, 2.7 cm of depth apart, stepped past that level and, by a
                    // window's near edge at a slant, on into the opening: a dark band and a broken pale line outside the frame.)
                    if (texH >= 0.78 && texH < 0.9 && ${WIN_KNOB.wall.toFixed(1)} > 0.5) {
                      float tw0 = ${rel(`clamp(auv - ray * ${(1 - RELIEF.wall).toFixed(2)}, cellMin, cellMax)`)};
                      if (tw0 >= 0.78 && tw0 < 0.9) { pomN = 0.0; h = ${RELIEF.wall.toFixed(2)}; prevH = h; texH = tw0; prevTex = tw0; }
                    }
                    for (int i = 0; i < 32; i++) {
                      if (float(i) >= pomN) break;
                      prevH = h; prevTex = texH;
                      h -= pomD;` : `for (int i = 0; i < 8; i++) {
                      prevH = h; prevTex = texH;
                      h -= 0.125;`}
                      uv = clamp(auv - ray * (1.0 - h), cellMin, cellMax);
                      texH = page2 ? textureGrad(uReliefMap2, uv, gx, gy).r : textureGrad(uReliefMap, uv, gx, gy).r;
                      if (texH >= h) break;
                    }
                    float d0 = prevTex - prevH, d1 = texH - h;
                    float t = d0 - d1 < -1e-6 ? clamp(d0 / (d0 - d1), 0.0, 1.0) : 1.0;
                    ${WIN ? `// (?real=1) Where the ray has run into the side of a hollow, from over its floor (a pane, a door) into the wall,
                    // a frame or a trim: the edge found by halving (the straight line between the two samples smeared the
                    // frame down the reveal in steps), and the reveal takes the colour of the wall a hand's width beyond the
                    // edge, so the opening reads as a hole through the wall's thickness. Told by the relief either side of the
                    // point found, a hand beyond it and a little before (the two march samples' own heights depend on where
                    // the steps happen to fall: by them the reveal came out in teeth). Not a cage's window: its plane is
                    // shallow, and its bars, marched any finer, shimmer as the camera moves.
                    // (Looked for anywhere under the wall's own level, not by what the march's last sample happened to stand over:
                    // by that a reveal a few pixels wide came out as a dashed line. The paving's joints lie above it.)
                    bool winUp = texH - prevTex > 0.03;
                    if (winUp && prevTex < 0.5) {
                      float ha = prevH, hb = h;
                      for (int j = 0; j < 4; j++) {
                        float hm = 0.5 * (ha + hb);
                        if (${rel('clamp(auv - ray * (1.0 - hm), cellMin, cellMax)')} >= hm) hb = hm; else ha = hm;
                      }
                      h = hb;
                    } else h = mix(prevH, h, t);
                    uv = clamp(auv - ray * (1.0 - h), cellMin, cellMax);
                    vec2 rd = ray / perM;
                    float rl = length(rd);
                    ${WIN_KNOB.side > 0 ? `                    if (winUp && h < 0.79 && rl > 1e-6 && pomK > 0.5) {
                      winUv = clamp(uv - rd / rl * 0.11 * perM, cellMin, cellMax);
                      float tw = ${rel('winUv')}, tb = ${rel('clamp(uv + rd / rl * 0.045 * perM, cellMin, cellMax)')};
                      winSide = smoothstep(0.02, 0.06, tw - h) * smoothstep(0.02, 0.06, h - tb) * step(0.78, tw) * step(tw, 0.95) * step(tb, 0.5) * step(1.0, rl * 0.5 / mpp) * ${WIN_KNOB.side.toFixed(2)};
                      // (Which way the reveal faces, for how much of the wall's light it gets, winFace: the sun's share, the sky's.
                      // Told by the relief a little ahead of the point up or down the wall only, and along it only: the wall
                      // ahead upward is the soffit under the lintel, no sun and six tenths of the sky; downward the sill, all
                      // of both; sideways a jamb, three quarters of the sun. By the light and not the colour: a sunlit wall is so
                      // bright that its colour at half still came out as white as the wall. The slope's own normal at the
                      // point would not say which way: at the reveal's foot it is all but level.)
                      if (winSide > 0.5) {
                        vec2 fs = -sign(rd) * 0.045 * perM;
                        float hy = ${rel('clamp(uv + vec2(0.0, fs.y), cellMin, cellMax)')}, hx = ${rel('clamp(uv + vec2(fs.x, 0.0), cellMin, cellMax)')};
                        // (Up or down by the world's own up, not by the atlas's v.)
                        vec2 faceY = dot(-(Vt.x * T + Vt.y * B), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) > 0.0 ? vec2(0.0, 0.6) : vec2(1.0);
                        winFace = hy > 0.7 ? (hx > 0.7 ? 0.5 * (vec2(0.75, 0.9) + faceY) : faceY) : vec2(0.75, 0.9);
                      }
                    }` : ''}` : `h = mix(prevH, h, t);
                    uv = clamp(auv - ray * (1.0 - h), cellMin, cellMax);`}
                    rUv = mix(auv, uv, pomK);
                    ${WIN ? 'winH = h;' : ''}
                    rH = mix(1.0, h, pomK);
                    // The hollow's ambient occlusion (B102): the deeper the point lies under the wall the less sky it sees,
                    // and whatever stands over it within 6 cm (a reveal, a sill, a cage bar) takes more of it away.
                    float cavity = ${WALL_TOP ? '0.62' : '0.4'} * clamp((${RELIEF.wall.toFixed(2)} - rH) / ${RELIEF.wall.toFixed(2)}, 0.0, 1.0);
                    ${WIN ? `// (?real=1 windows.) In a deep hollow, a window's or a door's (never the paving, the tiles or a cage's shallow
                    // plane: those keep the ring below, as ever), the hollow's own shade without the sun: the relief blurred over
                    // about the hollow's depth, read here and a little way up the wall; where that stands over the point
                    // (under the lintel most, then by the sides) less of the sky reaches it, and the glass's mirror is dimmed by
                    // it too. The even darkening by depth alone is eased to 0.45 to leave room for it.
                    float under = ${RELIEF.wall.toFixed(2)} - rH;
                    if (under > 0.3) {
                      cavity *= ${(0.45 / 0.62).toFixed(3)};
                      float dM = under * uReliefScale;
                      vec2 bx = vec2(dM * perM.x, 0.0), by = vec2(0.0, dM * perM.y);
                      float hC = ${rel('rUv', 'bx', 'by')};
                      float hU = ${rel('clamp(rUv + 0.7 * by, cellMin, cellMax)', 'bx', 'by')};
                      winOcc = (0.3 * clamp((hC - rH) / under, 0.0, 1.0) + 0.7 * clamp((hU - rH) / under, 0.0, 1.0)) * pomK * ${WIN_KNOB.occ.toFixed(2)};
                      facadeCavity = 1.0 - cavity * pomK - (1.0 - cavity) * 0.5 * winOcc;
                    } else {` : ''}
                    vec2 ring = 0.06 * perM;
                    float over = 0.0;
                    over += clamp((${'(page2 ? textureGrad(uReliefMap2, clamp(rUv + vec2(ring.x, 0.0), cellMin, cellMax), gx, gy).r : textureGrad(uReliefMap, clamp(rUv + vec2(ring.x, 0.0), cellMin, cellMax), gx, gy).r)'} - rH) * 6.0, 0.0, 1.0);
                    over += clamp((${'(page2 ? textureGrad(uReliefMap2, clamp(rUv - vec2(ring.x, 0.0), cellMin, cellMax), gx, gy).r : textureGrad(uReliefMap, clamp(rUv - vec2(ring.x, 0.0), cellMin, cellMax), gx, gy).r)'} - rH) * 6.0, 0.0, 1.0);
                    over += clamp((${'(page2 ? textureGrad(uReliefMap2, clamp(rUv + vec2(0.0, ring.y), cellMin, cellMax), gx, gy).r : textureGrad(uReliefMap, clamp(rUv + vec2(0.0, ring.y), cellMin, cellMax), gx, gy).r)'} - rH) * 6.0, 0.0, 1.0);
                    over += clamp((${'(page2 ? textureGrad(uReliefMap2, clamp(rUv - vec2(0.0, ring.y), cellMin, cellMax), gx, gy).r : textureGrad(uReliefMap, clamp(rUv - vec2(0.0, ring.y), cellMin, cellMax), gx, gy).r)'} - rH) * 6.0, 0.0, 1.0);
                    facadeCavity = 1.0 - (cavity + 0.45 * over * 0.25) * pomK;
                    ${WIN ? '}' : ''}
                  }
                }
                #if NUM_DIR_LIGHTS > 0
                // The sun's shadow in the hollows (a window's reveal, a doorway, a joint): five steps back up towards
                // it from the point hit; anything of the relief standing over that path shades it. The wall itself,
                // a few centimetres under the quad, is left alone: what stands on it is too low to shade it.
                {
                  vec3 Ld = directionalLights[0].direction;
                  vec3 Lt = vec3(dot(Ld, T), dot(Ld, B), dot(Ld, N));
                  // (?real=1 windows, where this shadow is in use at last: in the deep hollows only, a pane's or a door's, not a
                  // cage's shallow plane, whose bars' shadows would crawl; and not on a reveal, which takes the sun by the
                  // way it faces, winFace.)
                  if (Lt.z > 0.05 && rH < ${WIN ? '0.5' : (RELIEF.wall - 0.03).toFixed(3)}${WIN ? ` && winSide < 0.5 && ${WIN_KNOB.sun.toFixed(1)} > 0.5` : ''}) {
                    vec2 lray = Lt.xy / Lt.z * uReliefScale * perM;
                    ${WIN ? `// (?real=1 windows: one read where the sun's ray comes up to the wall's own level. Under the wall there, or
                    // under what stands on it, the point is in the lintel's or a jamb's shadow: for an opening with upright
                    // sides that is the whole test, and its edge is the relief's own, where the five steps drew it in stairs.)
// Only the wall's own edge shades (a frame or a trim with it): what hangs before the opening at the quad, washing, a
                    // sill, a cage's bars, would throw its stepped double into the hollow (the clothes' second layer); and the
                    // wall must go on a hand further, which a garment's thin edge, passing through the wall's level, does not.
                    vec2 winE = clamp(rUv + lray * (${RELIEF.wall.toFixed(2)} - rH), cellMin, cellMax), winLd = lray / perM;
                    float winLl = length(winLd);
                    float e1 = ${rel('winE')}, e2 = ${rel('clamp(winE + (winLl > 1e-5 ? winLd / winLl : vec2(0.0)) * 0.06 * perM, cellMin, cellMax)')};
                    float sh = smoothstep(0.70, 0.78, e1) * (1.0 - smoothstep(0.93, 0.96, e1)) * smoothstep(0.70, 0.78, e2) * (1.0 - smoothstep(0.93, 0.96, e2));` : `float climb = 1.0 - rH, sh = 0.0;
                    for (int i = 1; i <= 5; i++) {
                      float dh = climb * float(i) * 0.2;
                      vec2 p = clamp(rUv + lray * dh, cellMin, cellMax);
                      float th = page2 ? textureGrad(uReliefMap2, p, gx, gy).r : textureGrad(uReliefMap, p, gx, gy).r;
                      sh = max(sh, clamp((th - (rH + dh)) * 30.0, 0.0, 1.0));
                    }`}
                    facadeSun = 1.0 - ${(WALL_TOP ? WALL_KNOB.reveal : 0.8).toFixed(2)} * sh * pomK;
                  }
                }
                #endif
              }
              // The slope at the point hit, from the relief half a texel either side, as metres of height per metre.
              vec2 texel = 0.5 / (grid * ${(FACADE_TILE / 2).toFixed(1)});
              float hl = page2 ? textureGrad(uReliefMap2, rUv - vec2(texel.x, 0.0), gx, gy).r : textureGrad(uReliefMap, rUv - vec2(texel.x, 0.0), gx, gy).r;
              float hr = page2 ? textureGrad(uReliefMap2, rUv + vec2(texel.x, 0.0), gx, gy).r : textureGrad(uReliefMap, rUv + vec2(texel.x, 0.0), gx, gy).r;
              float hd = page2 ? textureGrad(uReliefMap2, rUv - vec2(0.0, texel.y), gx, gy).r : textureGrad(uReliefMap, rUv - vec2(0.0, texel.y), gx, gy).r;
              float hu = page2 ? textureGrad(uReliefMap2, rUv + vec2(0.0, texel.y), gx, gy).r : textureGrad(uReliefMap, rUv + vec2(0.0, texel.y), gx, gy).r;
              vec2 mPerTexel = vec2(uFacadeBay[facadeKind], storeyM) / ${FACADE_TILE.toFixed(1)};
              vec2 slope = clamp(vec2(hr - hl, hu - hd) * uReliefScale / (2.0 * mPerTexel), -2.5, 2.5);
              facadeDN = -(slope.x * T + slope.y * B) * bumpK;
              ${WIN ? `// (?real=1 windows: a reveal is the wall turned in, so it is lit as the wall beside it is, without the slope's
              // normal or the hollow's shade, which left it a grey casing stuck round the opening on a sunlit cream wall;
              // then less of the sun and the sky by the way it faces (winFace, where the reveal is found).)
              if (winSide > 0.5) {
                facadeDN = vec3(0.0);
                facadeSun = winFace.x;
                facadeCavity = winFace.y;
                winOcc = 0.0;
              }` : ''}
            } else bumpK = 0.0;
          }
          ${WIN ? '// (?real=1: a reveal in the colour of the wall beyond its edge. One or the other: blended by winSide, the seam between a reveal and the frame at its back crawled as the camera moved.)\n          if (winSide > 0.5) rUv = winUv;' : ''}
          vec4 facadeTex = page2 ? textureGrad(uFacadeMap2, rUv, gx, gy) : textureGrad(uFacadeMap, rUv, gx, gy);
          ${SCANS ? realScanSurfaces() : ''}
          ${WIN ? `// (?real=1 windows.) The glass first (not on a reveal), then what shows behind each pane: winPane, realWalls.ts.
          // (The clear panes are in the gloss's blue, facadeAtlas.ts glassPane; the old timber windows' half gloss in its
          // red counts as glass too: their wooden bars mask the gloss.)
          vec2 winRB = page2 ? textureGrad(uGlossMap2, rUv, gx, gy).rb : textureGrad(uGlossMap, rUv, gx, gy).rb;
          facadeGloss = winSide > 0.5 ? 0.0 : max(winRB.x, winRB.y);
          // (Glass only at a pane's own depth, a window's or a curtain wall's: on a frame's or a mullion's flank, where the
          // parallax hits half way down and the gloss is half its neighbour's, the mirror drew blue fringes and dotted mullions.)
          if (winH >= 0.0) {
            float mpq = max(fwidth(vFUV.x * uFacadeBay[facadeKind]), fwidth(fy));
            facadeGloss *= mix(1.0, (1.0 - smoothstep(0.36, 0.42, winH)) + smoothstep(0.66, 0.70, winH) * (1.0 - smoothstep(0.75, 0.79, winH)), 1.0 - smoothstep(0.05, 0.16, mpq));
          }
          float winGlass = smoothstep(0.3, 0.9, facadeGloss);
          vec3 winCol = facadeTex.rgb;
          if (winGlass > 0.0) {
            bool winHome = (${HOME_KINDS}) && (storey > 0.5 || L.z == L.w || facadeKind == ${Facade.TradHouse} || facadeKind == ${Facade.Residential} || facadeKind == ${Facade.ResidentialNew} || facadeKind == ${Facade.Xincun} || facadeKind == ${Facade.XincunSide});
            vec3 pane = winPane(facadeTex.rgb, vec3(bay, storey, fseed), (rUv * grid - cell).x, fwidth(vFUV.x), 150.0, winHome ? 1.0 : 0.0, winTilt);
            winCol = mix(winCol, pane, winGlass);
            winTilt *= winGlass;
            if (!winHome) { winMirror = 0.4; winLod = 3.5; }
          }
          diffuseColor.rgb *= winCol;` : `diffuseColor.rgb *= facadeTex.rgb;
          // Glass (the gloss painted with the atlas, ISSUES B94): the PBR facade mirrors the sky there.
          facadeGloss = page2 ? texture2D(uGlossMap2, rUv).r : texture2D(uGlossMap, rUv).r;`}
          // Weathering over the whole wall, so the repeated bays and storeys don't all look alike
          // (docs/art-style.html, step 3): rain streaks running down from the top, broad dirty
          // patches, and the foot of the wall darkened by damp and splashes. Walls only, not the
          // roofs and the paving that share the atlas.
          bool paving = facadeKind == ${Facade.Roof} || facadeKind == ${Facade.Stone} || facadeKind == ${Facade.Paving}
            || facadeKind == ${Facade.Sidewalk} || facadeKind == ${Facade.PedTiles} || facadeKind == ${Facade.Setts}
            || facadeKind == ${Facade.Hedge} || facadeKind == ${Facade.Granite} || facadeKind == ${Facade.Herringbone}
            || facadeKind == ${Facade.BrickBond} || facadeKind == ${Facade.BrickAlong} || facadeKind == ${Facade.BrickOld}
            || facadeKind == ${Facade.MetalRoof};
          // At night (art-style「昼夜」): the shopfronts' ground floor lit right across, going dark three bays
          // at a time as the shops close after ten; of the windows the clock's share lit (six in ten in the
          // evening), each window of a bay's storey on its own by its number in the gloss's green (ISSUES B124);
          // an empty old house dark.
          // The light strip along the foot of a clipped hedge after dark (the user, 11-21: 绿化带里的灯光带; ISSUES B180),
          // on with the street lamps. (A band under the 仿古 shop rows' eaves was tried here too and never showed: the
          // skirt roof over the shopfront hides that course of the wall.)
          if (uLamps > 0.01 && facadeKind == ${Facade.Hedge} && abs(vLampN.y) < 0.5 && fy < 0.34) trimGlow = vec3(1.0, 0.83, 0.56) * 0.8 * uLamps;
          // (Not 三清殿's doors, B201: the town's lit windows, white, warm and dark mixed, read as flats; the floodlight
          // lights them, one warm. Gated by the flood circle too: other houses whose seed lands on 794 keep their windows.)
          bool sanqingDoor = abs(fseed - ${(SANQING_UNDER + 3).toFixed(1)}) < 0.5 && uSanqingFlood.z > 0.0 && distance(vLampW.xz, uSanqingFlood.xy) < uSanqingFlood.z;
          bool darkHall = false;
          for (int k = 0; k < 4; k++) {
            vec2 dd = vec2(vLampW.x, -vLampW.z) - uDarkHalls[k].xy;
            float al = dot(dd, uDarkHallDirs[k]), ac = dot(dd, vec2(-uDarkHallDirs[k].y, uDarkHallDirs[k].x));
            if (uDarkHalls[k].z > 0.0 && abs(al) < uDarkHalls[k].z && abs(ac) < uDarkHalls[k].w) darkHall = true;
          }
          if (!paving && uNight > 0.001 && facadeKind != ${Facade.TradVacant} && !sanqingDoor && !darkHall) {
            vec3 lightTex = page2 ? textureGrad(uGlowMap2, rUv, dFdx(cont) / grid, dFdy(cont) / grid).rgb
              : textureGrad(uGlowMap, rUv, dFdx(cont) / grid, dFdy(cont) / grid).rgb;
            bool shopFloor = storey < 0.5 && (facadeKind == ${Facade.TradShop} || facadeKind == ${Facade.ResidentialShop}
              || facadeKind == ${Facade.Commercial} || facadeKind == ${Facade.TradShopWhite} || facadeKind == ${Facade.Renheng}
              || facadeKind == ${Facade.StoneClad} || facadeKind == ${Facade.MetalClad});
            ${LIT_WIN ? `// (The window's number from the texel it falls in, not filtered (ISSUES B270): blended with the wall's 0 along a
            // window's edge it gave every pixel there a number of its own, lit or dark at random, a ring of dots round the panes.)
            float windowId = floor(255.0 * (page2 ? texelFetch(uGlossMap2, ivec2(fract(rUv) * vec2(textureSize(uGlossMap2, 0))), 0).g
              : texelFetch(uGlossMap, ivec2(fract(rUv) * vec2(textureSize(uGlossMap, 0))), 0).g) + 0.5);` : `float windowId = floor(255.0 * (page2 ? textureGrad(uGlossMap2, rUv, dFdx(cont) / grid, dFdy(cont) / grid).g
              : textureGrad(uGlossMap, rUv, dFdx(cont) / grid, dFdy(cont) / grid).g) + 0.5);`}
            float lit = shopFloor ? step(facadeHash(vec3(floor(bay / 3.0), 0.0, fseed + 91.0)), uShops)
              : step(facadeHash(vec3(bay + windowId * 0.613, storey, fseed + 57.0)), uWindows);
            // (A shopfront's glass at 0.55 of its glow by night since B182: in full, under the night's exposure, it was a
            // flat white pane; the windows upstairs as they were.)
            facadeGlow = lightTex * lit * (shopFloor ? 0.55 : 1.0);
            ${LIT_WIN ? `// (B270: each lit room its own brightness, and brighter towards the ceiling light than at the sill: lit all
            // alike, the windows upstairs were flat white cards.)
            if (!shopFloor) {
              float roomK = facadeHash(vec3(bay + windowId * 0.613, storey, fseed + 13.0));
              facadeGlow *= mix(${(1 - LIT_WIN_VAR).toFixed(2)}, 1.1, roomK) * mix(0.78, 1.08, smoothstep(0.15, 0.85, (rUv * grid - cell).y));
            }` : ''}
            ${TV_FLICKER ? `// (B273: a few rooms with the television on, the window a cool blue-white that jumps as the picture cuts, a
            // shot every second or two; and one window in a couple of hundred with a tube going, a stutter of dark now and
            // then. Real seconds, by the window's own number, so no two keep time together.)
            if (!shopFloor && lit > 0.5 && uTvOn > 0.5 && vViewPosition.z < 220.0) {
              float tvK = facadeHash(vec3(bay + windowId * 0.613, storey, fseed + 23.0));
              if (tvK < ${TV_SHARE.toFixed(3)}) {
                float tvT = uRealT * (0.6 + tvK * 12.0) + tvK * 97.0;
                float cut = facadeHash(vec3(floor(tvT), tvK * 31.0, fseed + 29.0));
                // (B273 复修: only the screen lights the room, the ceiling light off: about half a lit room's light and
                // plainly blue. At a lit room's brightness and a pale tint it came out the same white as the rooms beside
                // it under the night's exposure, and at ?rtv=0.5 not one window could be told apart, gq, spawn, flats.)
                float glow = mix(0.7, 1.0, cut) * (0.93 + 0.07 * sin(uRealT * 17.0 + tvK * 50.0));
                facadeGlow = vec3(dot(facadeGlow, vec3(0.3, 0.5, 0.2))) * mix(vec3(0.24, 0.36, 0.72), vec3(0.4, 0.46, 0.66), cut) * glow;
              } else if (tvK > ${(1 - TUBE_SHARE).toFixed(4)}) {
                float tb = uRealT * 9.0 + tvK * 400.0;
                float stutter = step(0.88, facadeHash(vec3(floor(tb), tvK * 7.0, fseed + 31.0))) * step(0.5, fract(tb * 3.0));
                facadeGlow *= 1.0 - 0.85 * stutter;
              }
            }` : ''}
          }
          // Wet from the rain (world/weather.ts): the paving three tenths darker, the roofs a little.
          // An ordinary house's tiles (RoofStyle.house; TAR_FOOT marks them on a roof): fired clay, matte. Seen at a
          // glancing angle from the street the sky's sheen otherwise turns the dark grey slope pale beige and it reads
          // as a flat top (桃花坞大街 全景 2022-09, ISSUES B133); wet, they shine again.
          if (facadeKind == ${Facade.Roof} && tarFoot) facadeSheen = mix(0.25, 1.0, uWet);
          // (B271 复修: not the stone of a bench's seat, a parapet's coping or a wall's top: the street's sky came out on
          // those narrow tops as pale blocks on dark wet stone, each block one piece of the top, rain-pj1's canal-side
          // bench. The streets, squares and bridges are laid in the paving kinds, never in this one. ?rpavetop=0 as first made.)
          if (paving && vLampN.y >= 0.5 && facadeKind != ${Facade.Roof} && facadeKind != ${Facade.MetalRoof} && facadeKind != ${Facade.Hedge}${PAVE_TOPS ? ` && facadeKind != ${Facade.Stone}` : ''}) facadePave = 1.0;
          if (paving) diffuseColor.rgb *= 1.0 - (facadeKind == ${Facade.Hedge} ? 0.1 : facadeKind == ${Facade.Roof} || facadeKind == ${Facade.MetalRoof} ? 0.15 : 0.3) * uWet;
          facadeRough = facadeKind == ${Facade.Residential} || facadeKind == ${Facade.ResidentialNew} || facadeKind == ${Facade.ShutterShop} || facadeKind == ${Facade.ShutterShut} || facadeKind == ${Facade.ResidentialShop} ? 0.66
            : facadeKind == ${Facade.Commercial} || facadeKind == ${Facade.CivicStone} || facadeKind == ${Facade.SilkStone} || facadeKind == ${Facade.Renheng} || facadeKind == ${Facade.GlassBrick} || facadeKind == ${Facade.GlassWall} || facadeKind == ${Facade.StoneClad} || facadeKind == ${Facade.StoneCladSide} ? 0.74
            : facadeKind == ${Facade.Sidewalk} || facadeKind == ${Facade.PedTiles} || facadeKind == ${Facade.Paving} || facadeKind == ${Facade.Granite} ? 0.8
            : facadeKind == ${Facade.MetalRoof} || facadeKind == ${Facade.MetalClad} || facadeKind == ${Facade.MetalCladSide} ? 0.55 : 0.92;
          ${BUILD_KNOB.tileVar ? `// (B272 ④: the tiles one by one, by their column and course on the slope: one in twenty a newer, paler tile, one in
          // twenty-five broken or sunk and dark, stretches re-laid paler, and moss in the pans, most near the eaves, as
          // pj_commons_12 / _26 show; gone where a tile is under a couple of pixels, so the far roofs keep their grey.)
          if (facadeKind == ${Facade.Roof} && uBuildFx > 0.5) {
            float txm = vFUV.x * uFacadeBay[facadeKind];
            vec2 tc = vec2(floor(txm / 0.25), floor(fy / 0.125));
            float tfar = 1.0 - smoothstep(0.06, 0.16, max(fwidth(txm), fwidth(fy)));
            float th = facadeHash(vec3(tc, fseed + 61.0));
            float tv = th < 0.05 ? 1.3 : th < 0.09 ? 0.6 : 0.9 + 0.2 * facadeHash(vec3(tc, fseed + 63.0));
            float relaid = smoothstep(0.72, 0.8, facadeNoise(vec2(txm, fy) * 0.3, fseed + 65.0));
            diffuseColor.rgb *= mix(1.0, tv, tfar) * (1.0 + 0.16 * relaid);
            float tpan = 1.0 - smoothstep(0.5, 0.6, fract(txm / 0.25));
            float mossN = facadeNoise(vec2(txm * 0.7, fy * 0.45), fseed + 67.0) + 0.5 * facadeNoise(vec2(txm, fy) * 2.3, fseed + 69.0);
            float moss = smoothstep(0.95, 1.3, mossN + 0.4 * (1.0 - smoothstep(0.0, 2.0, fy))) * mix(0.45, 1.0, tpan) * (1.0 - 0.7 * relaid);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.0, 1.32, 0.62) + vec3(0.004, 0.008, 0.0), moss * 0.75);
          }` : ''}
          ${BUILD_KNOB.paveWear ? `// (B272 ⑤: the paving's tops dirtied and worn smooth in broad patches by world position, across the slabs' joints,
          // so the street reads as one worn floor and not as a board of tiles each its own shade.)
          if (paving && uBuildFx > 0.5 && vLampN.y > 0.5 && facadeKind != ${Facade.Roof} && facadeKind != ${Facade.MetalRoof} && facadeKind != ${Facade.Hedge}) {
            // (One fetch of the walls' scanned blotches, 7 m and 2.3 m a picture, a soft mip: cheaper than two noises over
            // the whole street, timed in pj1, ISSUES B272.)
            float pw = ${SCANS ? 'texture(uWallDetail, vec3(vLampW.xz / 7.0 + 0.31, 1.0), 2.0).g * 0.6 + texture(uWallDetail, vec3(vLampW.xz / 2.3, 1.0), 1.0).g * 0.4' : 'texture2D(uWallDetail, vLampW.xz / 7.0).r'};
            // (Half as strong on the pedestrian streets' granite (观前街): over their slabs the full dirt hid the joints, B272 评审.)
            float pwk = facadeKind == ${Facade.PedTiles} ? 0.5 : 1.0;
            diffuseColor.rgb *= 1.0 + pwk * (${SCANS ? '0.34 * pw - 0.28' : '0.24 * pw - 0.16'});
            facadeRough *= mix(1.0, 0.72, smoothstep(${SCANS ? '0.86, 0.97' : '0.55, 0.8'}, pw));
          }` : ''}
          if (!paving) {
            float xm = vFUV.x * uFacadeBay[facadeKind];
            float seed = fseed;
            // Grain by the metre (ISSUES B100): render a metre a tile, brick finer, glazed tile faint; fading out where
            // a metre is under a couple of pixels, so the far walls keep their flat colour.
            {
              bool render = facadeKind == ${Facade.TradSide} || facadeKind == ${Facade.TradHouse} || facadeKind == ${Facade.TempleSide}
                || facadeKind == ${Facade.TempleFront} || facadeKind == ${Facade.Xincun} || facadeKind == ${Facade.XincunSide}
                || facadeKind == ${Facade.WallPlain} || facadeKind == ${Facade.WallCement} || facadeKind == ${Facade.TradVacant} || facadeKind == ${Facade.TradShopWhite};
              bool brick = facadeKind == ${Facade.BrickSide};
              float gs = render ? 1.0 : brick ? 0.5 : 0.7, ga = render ? 0.2 : brick ? 0.14 : 0.08;
              vec2 gp = vec2(xm, fy) / gs;
              float gfade = 1.0 - smoothstep(0.3, 1.2, fwidth(gp.x) * gs * 2.0);
              float wd = ${SCANS ? `texture(uWallDetail, vec3(gp / ${FACADE_SCAN.render.toFixed(1)}, 0.0))` : 'texture2D(uWallDetail, gp)'}.r * 2.0;
              diffuseColor.rgb *= 1.0 + (wd - 1.0) * ga * 4.0 * gfade;
            }
            ${BUILD_KNOB.wood ? `// (B272 ⑨: the timber fronts, where the picture is brown wood: a vertical grain, oil paint's sheen (roughness 0.55),
            // and at the foot, where the rain splashes, gone silver-grey and matte; pj_commons_26 / _07.)
            if (facadeKind == ${Facade.TradShop} || facadeKind == ${Facade.TradTimber} || facadeKind == ${Facade.TradHouse} || facadeKind == ${Facade.TradShopWhite}) {
              vec3 ft = facadeTex.rgb;
              float woodK = smoothstep(0.03, 0.09, ft.r - ft.b) * (1.0 - smoothstep(0.45, 0.7, dot(ft, vec3(0.333)))) * (1.0 - smoothstep(0.2, 0.5, facadeGloss));
              if (woodK > 0.01 && uBuildFx > 0.5) {
                float gfar = 1.0 - smoothstep(0.25, 0.7, fwidth(xm * 55.0));
                float grain = facadeNoise(vec2(xm * 55.0, fy * 2.2), seed + 81.0) * 0.6 + facadeNoise(vec2(xm * 150.0, fy * 7.0), seed + 83.0) * 0.4;
                diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * grain, woodK * gfar);
                float wfoot = 1.0 - smoothstep(0.25, 0.85, fy + 0.3 * facadeNoise(vec2(xm * 1.3, 0.0), seed + 85.0));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.45, 0.25))) * 1.3 + 0.008, wfoot * woodK * 0.65);
                facadeRough = mix(facadeRough, 0.55, woodK * (1.0 - wfoot));
              }
            }` : ''}
            // Joints drawn here rather than in the atlas (ISSUES B101; gap 6B): hard lines however near, on the
            // atlas's own grid, so they never fight the picture; fading out where a course is under two pixels.
            // The grey bricks' lime joints, 15 bricks and 50 courses a tile (facadeAtlas.ts BRICK_GRID), staggered
            // as the atlas staggers them; not over the window set in the wall (the dark of the picture).
            if (facadeKind == ${Facade.BrickSide}) {
              float course = floor(lv * ${BRICK_GRID[1].toFixed(1)});
              vec2 bk = vec2(fract(vFUV.x) * ${BRICK_GRID[0].toFixed(1)} - 0.5 * (1.0 - mod(course, 2.0)), lv * ${BRICK_GRID[1].toFixed(1)});
              vec2 aw = fwidth(bk);
              float thin = 1.0 - smoothstep(0.3, 0.6, aw.y);
              float joint = brickJoint(bk, aw) * thin * smoothstep(0.08, 0.16, dot(facadeTex.rgb, vec3(0.333)));
              diffuseColor.rgb = mix(diffuseColor.rgb, min(vec3(1.0), diffuseColor.rgb * 1.5 + 0.03), joint);
              if (bumpK > 0.0) {
                // The joints sunk 12 mm: the mask 6 mm either side gives the slope, which tilts the normal (B102).
                vec2 e = vec2(0.006) / vec2(uFacadeBay[facadeKind] / ${BRICK_GRID[0].toFixed(1)}, storeyM / ${BRICK_GRID[1].toFixed(1)});
                float jl = brickJoint(bk - vec2(e.x, 0.0), aw), jr = brickJoint(bk + vec2(e.x, 0.0), aw);
                float jd = brickJoint(bk - vec2(0.0, e.y), aw), ju = brickJoint(bk + vec2(0.0, e.y), aw);
                facadeDN += ((jr - jl) * rT + (ju - jd) * rB) * bumpK * thin;
              }
            }
            // 面砖 on the walk-ups: 95 x 45 mm strips in staggered courses with 8 mm grey joints, by the metre on the
            // wall; not over the windows, balconies and air conditioners (the dark parts of the picture) or the glass.
            bool glazed = facadeKind == ${Facade.Residential} || facadeKind == ${Facade.ResidentialNew} || facadeKind == ${Facade.ShutterShop} || facadeKind == ${Facade.ShutterShut}
              || (facadeKind == ${Facade.ResidentialShop} && storey > 0.5);
            if (glazed) {
              float course = floor(fy / 0.05);
              vec2 tk = vec2(xm / 0.1 - 0.5 * mod(course, 2.0), fy / 0.05);
              vec2 aw = fwidth(tk);
              float thin = 1.0 - smoothstep(0.3, 0.6, aw.y), onTile = smoothstep(0.4, 0.55, dot(facadeTex.rgb, vec3(0.333))) * (1.0 - facadeGloss);
              float joint = tileJoint(tk, aw) * thin * onTile;
              diffuseColor.rgb *= 1.0 - 0.14 * joint;
              if (bumpK > 0.0) {
                // The joints sunk 4 mm between the tiles' glazed edges (B102).
                vec2 e = vec2(0.004) / vec2(0.1, 0.05);
                float jl = tileJoint(tk - vec2(e.x, 0.0), aw), jr = tileJoint(tk + vec2(e.x, 0.0), aw);
                float jd = tileJoint(tk - vec2(0.0, e.y), aw), ju = tileJoint(tk + vec2(0.0, e.y), aw);
                facadeDN += 0.5 * ((jr - jl) * rT + (ju - jd) * rB) * bumpK * thin * onTile;
              }
            }
            // Streaks 25 cm apart, ten times longer than wide; faded out where they would shimmer.
            vec2 sp = vec2(xm * 4.0, fy * 0.4);
            float fade = 1.0 - smoothstep(0.25, 0.9, fwidth(sp.x));
            float streak = smoothstep(0.5, 0.9, facadeNoise(sp, seed)) * (0.4 + 0.6 * facadeNoise(vec2(xm * 0.3, 0.0), seed + 7.0));
            float patches = facadeNoise(vec2(xm, fy) * 0.22, seed + 3.0) + 0.5 * facadeNoise(vec2(xm, fy) * 0.6, seed + 5.0);
            // Whitewash and plain walls show damp the most; shopfronts and glass less.
            bool plain = facadeKind == ${Facade.TradSide} || facadeKind == ${Facade.TradHouse} || facadeKind == ${Facade.TempleSide}
              || facadeKind == ${Facade.BrickSide} || facadeKind == ${Facade.TradTimber} || facadeKind == ${Facade.XincunSide} || facadeKind == ${Facade.Xincun}
              || facadeKind == ${Facade.WallPlain} || facadeKind == ${Facade.WallCement} || facadeKind == ${Facade.TradVacant};
            // The damp creeps up unevenly over the brick plinth: 0.4-1.4 m more on whitewash, along the wall.
            float footH = plain ? 0.4 + facadeNoise(vec2(xm * 0.8, 0.0), seed + 11.0) : 0.7;
            vec3 foot = plain
              ? mix(vec3(0.6, 0.65, 0.6), vec3(1.0), smoothstep(0.45, 0.55 + footH, fy))
              : mix(vec3(0.86), vec3(1.0), smoothstep(0.0, footH, fy));
            // Mould in the rain streaks and patches is a green-grey, not a plain shadow.
            vec3 mould = vec3(0.7, 0.75, 0.71);
            float dirt = 0.9 * streak * fade + 0.3 * smoothstep(0.75, 1.3, patches);
            // (The old grade's walls are streaked black from the eaves down, as in the lanes' panoramas, B44.)
            if (oldWear && plain) { mould = vec3(0.42, 0.45, 0.42); dirt = min(1.0, dirt * 1.25 + 0.25 * smoothstep(0.6, 1.2, patches)); }
            // (A wall whitewashed lately keeps only a trace of the streaks and the damp foot: 桃花坞大街, B3 road re-sweep.)
            if (fresh) { dirt *= 0.12; foot = mix(foot, vec3(1.0), 0.85); patches = 0.75; }
            ${WALL_TOP ? '// (?real=1: the scanned dirt of realWallShade in most of their place.)\n            if (' + REAL_DIRT_ON + ') { dirt *= 0.3; foot = mix(foot, vec3(1.0), 0.6); }' : ''}
            diffuseColor.rgb *= foot * mix(vec3(1.0), mould, dirt) * (0.94 + 0.08 * (patches / 1.5));
            // The foot of the wall tarred black a metre up, its top edge a little uneven, worn grey in patches (b.dk:
            // the lanes' homes, 无名巷 2014-05 #1; B3 fourth re-sweep).
            if (tarFoot && fy < 1.3) {
              float tarTop = 0.95 + 0.06 * facadeNoise(vec2(xm * 1.7, 0.0), seed + 31.0);
              float tar = 1.0 - smoothstep(tarTop - 0.015, tarTop + 0.015, fy);
              float worn = smoothstep(0.9, 1.3, facadeNoise(vec2(xm, fy) * 1.6, seed + 33.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.072, 0.075) + 0.08 * worn, tar);
            }
            // The old grade (houses on the lanes, art-style「街头和破旧」, B44), on whitewash and plain render only:
            // big patches where the whitewash has come off down to the grey render and, deeper in, the grey brick,
            // a light lifted edge round them; a few cracks; and within reach of the ground, the darker grey
            // blocks where the small ads were painted out.
            bool render = facadeKind == ${Facade.TradSide} || facadeKind == ${Facade.TradHouse} || facadeKind == ${Facade.XincunSide}
              || facadeKind == ${Facade.WallPlain} || facadeKind == ${Facade.TradShop} || facadeKind == ${Facade.TradShopWhite}
              || facadeKind == ${Facade.TradVacant};
            if (oldWear && render) {
              float pn = facadeNoise(vec2(xm, fy) * 0.8, seed + 21.0) + 0.45 * facadeNoise(vec2(xm, fy) * 2.2, seed + 23.0);
              ${WALL_TOP ? '// (?real=1: the patch smaller, its edge the ragged one of the scanned peeling whitewash, realScans.ts SCAN.walls.)\n              pn += (texture(uWallDetail, vec3(vec2(xm, fy) / 2.3, 1.0)).b - 0.8) * 0.4 - 0.02;' : ''}
              float peel = smoothstep(1.0, 1.02, pn), brick = smoothstep(1.12, 1.15, pn);
              ${WALL_TOP ? '// (?real=1: not over the dark foot painted in the picture, where it showed as pale chips hanging over the plinth.)\n              peel *= smoothstep(0.2, 0.36, dot(facadeTex.rgb, vec3(0.333)));' : ''}
              float edge = smoothstep(0.95, 0.99, pn) * (1.0 - peel);
              // Brick courses: 6 cm, staggered 12 cm bricks, dark mortar.
              vec2 bk = vec2(xm / 0.24 + 0.5 * mod(floor(fy / 0.06), 2.0), fy / 0.06);
              float mortar = max(step(0.86, fract(bk.y)), step(0.92, fract(bk.x)));
              vec3 brickCol = mix(vec3(0.56, 0.56, 0.54), vec3(0.36, 0.36, 0.35), mortar);
              vec3 grey = vec3(0.74, 0.73, 0.69);
              vec3 bare = mix(grey, brickCol, brick);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(facadeTex.rgb, vec3(0.2)) * bare, peel * fade);
              diffuseColor.rgb *= 1.0 + 0.12 * edge * fade;
              // Cracks: thin dark wandering lines from the corners of the openings, a few per wall.
              float cr = abs(facadeNoise(vec2(xm * 1.3, fy * 0.5), seed + 31.0) - 0.5);
              float crack = (1.0 - smoothstep(0.0, 0.012, cr)) * step(0.62, facadeNoise(vec2(xm * 0.15, fy * 0.2), seed + 33.0));
              diffuseColor.rgb *= 1.0 - 0.45 * crack * fade;
              // Painted-out ads: grey blocks 0.5-1.2 m wide between 1.0 and 1.9 m up, about one in three bays.
              float slot = floor(xm / 2.2);
              float has = step(0.66, facadeHash(vec3(slot, 7.0, seed)));
              float x0 = slot * 2.2 + 0.3 + facadeHash(vec3(slot, 8.0, seed)) * 0.7, w = 0.5 + facadeHash(vec3(slot, 9.0, seed)) * 0.7;
              float y0 = 1.0 + facadeHash(vec3(slot, 10.0, seed)) * 0.35, hgt = 0.35 + facadeHash(vec3(slot, 11.0, seed)) * 0.5;
              // (Only on the blank walls: gables, side walls, compound walls, not over windows and doors.)
              bool blank = facadeKind == ${Facade.TradSide} || facadeKind == ${Facade.XincunSide} || facadeKind == ${Facade.WallPlain};
              float blockMask = (blank ? 1.0 : 0.0) * has * step(x0, xm) * step(xm, x0 + w) * step(y0, fy) * step(fy, y0 + hgt);
              ${SIDE_WINDOW_PAINT ? `// The gloss's green channel identifies each actual window, including its grille.
              if (blockMask > 0.0) {
                float opening = page2 ? textureGrad(uGlossMap2, rUv, gx, gy).g : textureGrad(uGlossMap, rUv, gx, gy).g;
                if (opening > 0.0) blockMask = 0.0;
              }` : ''}
              ${WALL_TOP ? '// (?real=1: the grey paint thin and worn through in places, not a hard new patch.)\n              blockMask *= 0.25 + 0.5 * texture(uWallDetail, vec3(vec2(xm, fy) / 1.7, 1.0)).r;' : ''}
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(facadeTex.rgb, vec3(0.2)) * vec3(0.62, 0.62, 0.6), 0.85 * blockMask);
            }${realWallShade()}
          }
        }${WIN ? ` else if (abs(vFacade.y - ${GLASS_SEED.toFixed(1)}) < 0.5) {
          // (?real=1) 封阳台的玻璃 (addEnclosedBalconies; aFUV counts its panes): glass, each pane with its own room and curtain.
          facadeGloss = 1.0;
          diffuseColor.rgb = winPane(diffuseColor.rgb, vec3(floor(vFUV), 5.0), fract(vFUV.x), fwidth(vFUV.x), 70.0, 1.0, winTilt);
          ${REAL_GLAZING ? `// Across the street a bank of windows reflects the same broad patch of sky.
          float distant = smoothstep(28.0, 95.0, length(vViewPosition));
          winTilt *= 1.0 - 0.82 * distant;
          winLod = mix(0.5, 4.5, distant);` : ''}
        }` : ''} else if (vFacade.x < 0.5 && abs(vFacade.y - ${(MUSEUM_GLASS + 1).toFixed(1)}) < 1.5) {
          // 苏州博物馆's glass (ISSUES B202 盲判第一轮后; vFUV metres along the pane and up from the ground): a dark room
          // behind a mirror by day, a little lighter up under its ceiling (_73: not a black board); MUSEUM_GLASS + 1, the
          // back of 中央大厅, by night the lit hall through it (_77): warm, brighter up toward the wood ceiling, a row of
          // lights under it, people dark against the lower half; the high triangle over it dimmer.
          // (B203: from inside the lobby the glass is clear, the courtyard and the sky through it, not the painted room.)
          if (!gl_FrontFacing) discard;
          facadeGloss = 1.0;
          float mz = vFUV.y, mx = vFUV.x;
          diffuseColor.rgb = vec3(0.05, 0.055, 0.06) * (1.0 + 0.8 * smoothstep(3.0, 5.2, mz));
          if (vFacade.y > ${(MUSEUM_GLASS + 1.5).toFixed(1)}) {
            // MUSEUM_GLASS + 2, the hall's front (the way in, and its round door): not lit at night (landmarks.md: the
            // street side has no lighting, only the back glass glows; 盲判第三轮 took back the lobby light), but not a hole
            // either: dark grey glass giving back a little of the night sky, more of it higher up.
            if (uLamps > 0.01) trimGlow += vec3(0.03, 0.034, 0.042) * (0.55 + 0.45 * smoothstep(0.5, 6.0, mz)) * uLamps;
          } else if (vFacade.y > ${(MUSEUM_GLASS + 0.5).toFixed(1)} && uLamps > 0.01) {
            vec3 room;
            if (mz > 5.8) room = vec3(1.0, 0.8, 0.56) * (0.3 + 0.25 * smoothstep(6.0, 8.2, mz));
            else {
              float warm = 0.22 + 0.45 * smoothstep(1.0, 5.2, mz);
              float wood = smoothstep(4.55, 4.75, mz);
              vec2 sc = vec2(fract(mx / 1.05) - 0.5, (mz - 4.3) * 0.7);
              float spot = exp(-dot(sc, sc) * 60.0);
              float pc = mx / 0.5, col = floor(pc);
              float head = 1.5 + 0.3 * facadeHash(vec3(col, 5.0, 802.0));
              float person = step(0.6, facadeHash(vec3(col, 3.0, 802.0))) * (1.0 - smoothstep(head, head + 0.12, mz))
                * smoothstep(0.08, 0.16, fract(pc)) * (1.0 - smoothstep(0.78, 0.9, fract(pc)));
              room = vec3(1.0, 0.78, 0.5) * warm * (1.0 - wood) + vec3(0.62, 0.36, 0.18) * wood + vec3(1.0, 0.92, 0.75) * 1.4 * spot;
              room *= 1.0 - 0.8 * person;
            }
            trimGlow += room * 1.15 * uLamps;
            diffuseColor.rgb *= 1.0 - 0.7 * uLamps;
          }
        } else if (vFacade.x < 0.5 && abs(vFacade.y - ${(MUSEUM_ROOM + 0.5).toFixed(1)}) < 1.0) {
          // 中央大厅's lobby (ISSUES B203; _15): under the roof the sun's shadow leaves it only the sky's ambient, darker
          // than the bright room in the photograph; by day the light from the glass walls and the skylight (its frosted
          // glass, MUSEUM_ROOM + 1, bright itself); by night the lobby's warm lights (_77), the skylight dim.
          // (By night the lamps light the back half, toward the pond and the glowing glass; the street half, seen through
          // the open front doors, is left dim: landmarks.md, the street side unlit. vFUV.x: the hall's v, -7 front to 7 back.)
          bool skylight = vFacade.y > ${(MUSEUM_ROOM + 0.5).toFixed(1)};
          streetLampK = 0.0;
          float backHalf = mix(0.06, 1.0, smoothstep(1.0, 7.0, vFUV.x));
          trimGlow += diffuseColor.rgb * (skylight ? 1.2 : ${MUSEUM_DAYFILL.toFixed(2)}) * (1.0 - uLamps);
          trimGlow += diffuseColor.rgb * (skylight ? vec3(0.25, 0.22, 0.18) : vec3(1.0, 0.82, 0.6) * ${MUSEUM_NIGHTFILL.toFixed(2)} * backHalf) * uLamps;
          // (Indoors the night sky's ambient doesn't reach: the unlit front of the lobby darker than the plaster outside.)
          if (!skylight) diffuseColor.rgb *= 1.0 - 0.75 * uLamps * (1.0 - backHalf);
        }${realFootShade()}
        // B272 (buildLook.ts): the roofs' edges, the eaves' undersides and the plinths, untextured faces marked by seed.
        if (vFacade.x < 0.5 && abs(vFacade.y - ${EAVE_DRIP.toFixed(1)}) < 0.5 && uBuildFx > 0.5) {
          // The drip tiles (滴水) hanging under the pans, each a rounded point, and the round ends (勾头) of the cover tiles
          // between them a little higher: the strip cut to their shape against the sky or the wall behind; whole where a
          // tile is under a couple of pixels, so the far eaves don't crawl.
          // (B272 评审: laid out in metres down from the strip's top (aFUV.y −h..0). The tile ends a solid band 5 cm deep,
          // the round cover-tile ends (勾头) in it as discs; under it, one pointed 滴水 a pan, 13 cm wide and 5 cm deep at
          // most, hanging free below the eave's underside (DRIP_SOFFIT); below the drips nothing. In the roof tiles' own
          // shade, none lighter: lobes a strip deep and 1.35× bright read as a pale lace pelmet under the garden's
          // eaves and as black saw teeth against a dusk sky.)
          float dt = -vFUV.y;
          float dcol = vFUV.x / 0.25, dph = fract(dcol), dfw = fwidth(dcol);
          float dcut = 1.0 - smoothstep(0.3, 0.6, dfw);
          float dband = 0.05, dD = 0.05;
          float dd = abs(dph - 0.5) / 0.26;
          // (A point at the tip, its shoulders rounding into the band: depth D·(1 − d)(1 + 0.6 d).)
          float dripDepth = dd < 1.0 ? dD * (1.0 - dd) * (1.0 + 0.6 * dd) : 0.0;
          if (dt > dband + mix(dD * 0.4, dripDepth, dcut)) discard;
          float dh = facadeHash(vec3(floor(dcol), 5.0, 0.0));
          float dshade;
          if (dt <= dband) {
            // The band: each cover tile's round end, a disc 9 cm across with its rim catching a little light, a dark
            // line under the band where the drips start.
            vec2 cq = vec2(min(dph, 1.0 - dph) * 0.25, dt - 0.026);
            float cr = length(cq) / 0.045;
            dshade = cr < 1.0 ? 0.95 + 0.08 * smoothstep(0.7, 0.95, cr) - 0.12 * smoothstep(0.95, 1.0, cr) : 0.88;
            dshade *= 1.0 - 0.25 * smoothstep(dband - 0.008, dband, dt);
          } else {
            // A drip's face: a touch darker toward its point, turned a little down from the light.
            dshade = 0.9 - 0.15 * (dt - dband) / dD;
          }
          dshade *= 0.94 + 0.12 * dh;
          diffuseColor.rgb *= mix(0.95, dshade, dcut);
        }
        if (vFacade.x < 0.5 && abs(vFacade.y - ${VERGE.toFixed(1)}) < 0.5 && uBuildFx > 0.5) {
          // A gable's rake: the courses' lips every 12.5 cm up it, a little light catching each, the joints dark.
          float vc = fract(vFUV.x / 0.125), vfar = 1.0 - smoothstep(0.3, 0.6, fwidth(vFUV.x / 0.125));
          diffuseColor.rgb *= mix(1.25, (0.95 + 0.4 * smoothstep(0.0, 0.25, vc) * (1.0 - smoothstep(0.7, 0.92, vc))) * mix(1.0, 0.6, smoothstep(0.92, 1.0, vc)), vfar)
            * (0.85 + 0.25 * vFUV.y);
        }
        if (vFacade.x < 0.5 && abs(vFacade.y - ${RAFTERS.toFixed(1)}) < 0.5 && uBuildFx > 0.5) {
          // Under the eaves (pj_commons_07): round rafters 23 cm apart, dark wood, over the grey-white 望砖 laid on them,
          // darker deeper in; more of the sky's light kept than under a balcony (realFootShade's soffit share, times rafterLift).
          float rp = vFUV.x / 0.23, rw = fwidth(rp);
          float rnear = 1.0 - smoothstep(0.3, 0.6, rw);
          float rd = abs(fract(rp) - 0.5) / 0.16;
          float rafter = 1.0 - smoothstep(1.0 - min(rw * 3.0, 0.5), 1.0 + min(rw * 3.0, 0.5), rd);
          vec3 wood = vec3(0.105, 0.072, 0.046) * (0.8 + 0.35 * facadeHash(vec3(floor(rp), 3.0, 1.0))) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - rd * rd)));
          vec3 brick = vec3(0.29, 0.28, 0.255) * (1.0 - 0.3 * smoothstep(0.9, 0.97, fract(vFUV.y * 3.0 + 0.5 * mod(floor(rp), 2.0))));
          vec3 rc = mix(brick, wood, rafter * rnear);
          diffuseColor.rgb = mix(rc, mix(brick, vec3(0.105, 0.072, 0.046), 0.32), 1.0 - rnear);
          facadeCavity *= ${BUILD_KNOB.rafterLift.toFixed(3)} * mix(1.0, 0.6, smoothstep(0.1, 1.0, vFUV.y));
        }
        if (vFacade.x < 0.5 && abs(vFacade.y - ${PLINTH_FACE.toFixed(1)}) < 0.5 && uBuildFx > 0.5) {
          // A plinth (勒脚): cement, uneven, patched lighter here and there, the damp rising in a wandering band from the
          // ground, darker and green-grey, moss in it and on the sloped top (仓街-2, pj_commons_26).
          // (B272 评审: the height from the plinth's foot (aFUV.y, 0 at the house's base, under the street: the lanes' surface
          // stands 0.11–0.13 over it, the pavements' 0.27, so what shows starts there). The damp one continuous band up
          // from the ground with a wavering top 0.22–0.40 m over the base (some 10–28 cm over a lane, a few to 13 over a
          // pavement), a faint pale salt line along it, not dark blots floating halfway up; no pale repair ellipses; the
          // moss fine and only low down (under 0.26–0.32 m) and in the top's inner angle, multiplied into the cement at
          // about a quarter, not near-black paint.)
          bool ptop = vLampN.y > 0.3;
          vec2 ptn = normalize(vec2(-vLampN.z, vLampN.x) + 1e-5);
          float pa = dot(vLampW.xz, ptn), ph = ptop ? 0.3 : vFUV.y;
          float pfar = 1.0 - smoothstep(0.02, 0.08, fwidth(pa));
          float p1 = facadeNoise(vec2(pa * 0.9, ph * 2.0), 41.0), p2 = facadeNoise(vec2(pa * 3.1, ph * 5.0), 43.0);
          float dampH = 0.24 + 0.14 * facadeNoise(vec2(pa * 0.5, 0.0), 47.0) + 0.035 * (facadeNoise(vec2(pa * 3.7, 0.0), 48.0) - 0.5);
          float pdamp = ptop ? 0.0 : 1.0 - smoothstep(dampH - 0.025, dampH + 0.025, ph);
          vec3 pc = diffuseColor.rgb * (0.88 + 0.22 * mix(0.5, p1, pfar));
          pc *= mix(vec3(1.0), vec3(0.74, 0.76, 0.71), pdamp * (0.75 + 0.25 * p2));
          float psalt = ptop ? 0.0 : exp(-pow((ph - dampH - 0.02) / 0.012, 2.0)) * pfar;
          pc *= 1.0 + 0.07 * psalt;
          float p3 = facadeNoise(vec2(pa * 22.0, ph * 26.0), 45.0);
          float pzone = ptop ? smoothstep(0.6, 0.95, vFUV.y) : 1.0 - smoothstep(0.26, 0.32, ph);
          float pmoss = smoothstep(0.55, 0.8, p3 * 0.75 + p2 * 0.25) * pzone * pfar;
          diffuseColor.rgb = mix(pc, pc * vec3(0.62, 0.7, 0.5), pmoss * 0.6);
        }`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += facadeGlow * uNight;
        totalEmissiveRadiance += trimGlow;
        // 北寺塔 floodlit (B191 夜景): white light thrown on the walls from far off, the eaves' undersides in their shadow
        // (a dark band parting each tier), the tiles caught more faintly; the finial lit brightest. (Not the ground round it.)
        if (uLamps > 0.01 && uBeisiFlood.z > 0.0 && vLampW.y > 0.05 && distance(vLampW.xz, uBeisiFlood.xy) < uBeisiFlood.z) {
          float up = vLampN.y;
          float flood = up < -0.3 ? 0.3 : up > 0.5 ? 0.35 : 0.8;
          if (vLampW.y > 64.0) flood = max(flood, 1.4);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.97, 0.93) * flood * 1.4 * uLamps;
        }
        // 瑞光塔 floodlit (B196 夜景; 第三轮 rg_commons_02): warm gold-yellow thrown up from below, by lamps on each tier's
        // platform: a wall brightest at its foot and dimmer up to the eave, the whole tower dimmer toward the top; the
        // bracketed undersides brightest, the tiles dim; the plinth a pale stone, not yellow; the iron finial and its
        // chains lit but darker than the body (about half). Only the tower's own faces (seeds 781–784, addRuiguang: the
        // 盘门 ticket hall's walls stand inside the circle too), and not the paving at its foot (the ground's glow, FLOOD_FOOT).
        if (uLamps > 0.01 && uRuiguangFlood.z > 0.0 && abs(vFacade.y - ${(RUIGUANG_UNDER + 1.5).toFixed(1)}) < 2.0 && vLampW.y > 0.15 && distance(vLampW.xz, uRuiguangFlood.xy) < uRuiguangFlood.z) {
          bool under = vFacade.x < 0.5 && abs(vFacade.y - ${RUIGUANG_UNDER.toFixed(1)}) < 0.5;
          bool stone = abs(vFacade.y - ${(RUIGUANG_UNDER + 3).toFixed(1)}) < 0.5;
          float up = vLampN.y, h = vLampW.y;
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          vec3 lit = mix(diffuseColor.rgb, vec3(lum), 0.35);
          if (under) lit = mix(lit, vec3(0.3), 0.4);
          // (第四轮: the boarding between the rafters, plain and facing down, 0.7 → 0.4: the undersides read rafter by
          // rafter, not as one beige sheet.)
          float flood = under ? (up < -0.3 ? 0.7 : 1.0) : up < -0.3 ? 0.4 : up > 0.5 ? 0.2 : 0.8;
          float f0 = 0.0, f1 = 1.2;
          ${RUIGUANG_FLOORS.slice(1, -1).map((f, k) => `if (h >= ${f.toFixed(2)}) { f0 = ${f.toFixed(2)}; f1 = ${RUIGUANG_FLOORS[k + 2].toFixed(2)}; }`).join('\n          ')}
          if (!under) flood *= mix(1.0, 0.5, clamp((h - f0) / (f1 - f0), 0.0, 1.0));
          flood *= mix(1.0, 0.6, smoothstep(2.0, 40.0, h));
          vec3 tint = vec3(1.0, 0.64, 0.16);
          if (stone) { lit = vec3(lum * 0.9); tint = vec3(1.0, 0.88, 0.7); flood = up > 0.5 ? 0.22 : 0.4; }
          // The iron finial and the chains (dark, above the top eave): an iron grey, not gold, about 0.4–0.5 of the
          // top tier's walls (第四轮: as bright and as golden as the undersides).
          if (h > 39.0 && lum < 0.08) { lit = vec3(0.2); tint = mix(tint, vec3(0.85), 0.65); flood = 0.13; }
          totalEmissiveRadiance += lit * tint * flood * uLamps * uRuiguangDim;
        }
        // 三清殿 floodlit (B201 夜景; sq_commons_34): warm light thrown on the hall from the court, the bracketed eave
        // undersides brightest, the walls and doors lit, the tiles left dark; only the hall's own faces (seeds 791–794,
        // addSanqing), not the court or the lanes beside it.
        // The lights stand on the ground, so the lower eave shades all above it (盲判第一轮: the upper gable and eaves lit
        // red were wrong; _34 has them dark): full up to the lower eave (lip 5.6 m), its brackets and underside included
        // (盲判第二轮: they were black, _34 has them the brightest), gone by the 围脊 (9.6 m); the 月台 in front lit too.
        // Walls, doors and columns lit from below: bright at the foot, a sixth of that by the beam (盲判第二轮: evenly lit, the
        // wall looked as if it glowed of itself).
        if (uLamps > 0.01 && uSanqingFlood.z > 0.0 && abs(vFacade.y - ${(SANQING_UNDER + 1.5).toFixed(1)}) < 2.0 && distance(vLampW.xz, uSanqingFlood.xy) < uSanqingFlood.z) {
          bool under = vFacade.x < 0.5 && abs(vFacade.y - ${SANQING_UNDER.toFixed(1)}) < 0.5;
          bool tiles = abs(vFacade.y - ${(SANQING_UNDER + 2).toFixed(1)}) < 0.5;
          float up = vLampN.y;
          // The lights are in the front court only (盲判第三轮: the eave undersides glowed alike on all four sides, the back
          // too): by where the face is, front 1 (its brackets stand 10–12 m out), the sides fading from their front corner
          // to nothing by the middle, the back nothing; a wall by which way it faces (the sides' walls a fifth, the back's
          // none).
          float facing = dot(vLampW.xz - uSanqingFlood.xy, uSanqingFront) / 10.0;
          float toward = smoothstep(0.2, 1.15, facing);
          bool wallish = abs(up) <= 0.5;
          if (wallish && !under) toward *= clamp(0.2 + 0.8 * dot(normalize(vLampN.xz + vec2(1e-4)), uSanqingFront), 0.0, 1.0);
          // The eave's underside a dark brown, only the brackets catching the light (_34; 盲判第三轮: the underside an
          // orange-red like neon).
          bool soffit = under && up < -0.5;
          float flood = soffit ? 0.3 : under ? 0.8 : tiles ? 0.0 : up > 0.5 ? 0.6 : up < -0.3 ? 0.5 : 0.7;
          flood *= toward * (1.0 - smoothstep(6.2, 9.2, vLampW.y));
          if (soffit) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), 0.55 * uLamps) * (1.0 - 0.35 * uLamps);
          bool side = !under && wallish && vLampW.y < 5.8;   // the lower body's walls, doors, columns only
          if (side) flood *= 1.25 - 1.1 * smoothstep(1.0, 4.4, vLampW.y);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.76, 0.46) * flood * uLamps;
          // The night's own ambient on the bright yellow wall is as strong as the flood and even top to foot; dim the
          // wall's colour upward (night only) so the light reads as thrown from below.
          if (side) diffuseColor.rgb *= 1.0 - 0.55 * uLamps * smoothstep(1.5, 4.4, vLampW.y);
        }
        // 盘门's walls weathered (PANMEN_WEATHER): along the face (al) and up it (h); the wall tops at ${PANMEN_DOOR.H.toFixed(1)}.
        if (uPanmenWeather.z != 0.0 && abs(vFacade.x - ${Facade.Stone.toFixed(1)}) < 0.5 && abs(vLampN.y) < 0.35 && vLampW.y > -1.7 && vLampW.y < 10.3
            && vLampW.x > uPanmenWeather.x && vLampW.x < uPanmenWeather.z && vLampW.z > uPanmenWeather.y && vLampW.z < uPanmenWeather.w) {
          vec2 nn = normalize(vLampN.xz + vec2(1e-4));
          float al = dot(vLampW.xz, vec2(-nn.y, nn.x)), h = vLampW.y, top = ${PANMEN_DOOR.H.toFixed(1)};
          // Streaks: narrow columns of damp, each its own length, fading out downward and ragged at their sides.
          float len = 1.2 + 5.0 * facadeNoise(vec2(al * 0.7, 2.5), 832.0);
          float col = facadeNoise(vec2(al * 2.2, h * 0.15), 831.0) * 0.75 + facadeNoise(vec2(al * 6.0, h * 0.4), 835.0) * 0.25;
          float streak = smoothstep(0.52, 0.72, col) * smoothstep(top - len, top - 0.35 * len, h) * step(h, top + 0.05);
          // Blotches, and the foot dark from the damp ground and the water.
          float blotch = facadeNoise(vec2(al * 0.32, h * 0.42), 833.0);
          float foot = 1.0 - smoothstep(-0.3, 1.4, h);
          // Rubble patches (a few, between 1 and 6.5 m up): the brick's grey turned a yellow-brown.
          // (Ragged at the edge stone by stone, and each stone its own shade.)
          float edge = facadeNoise(vec2(al * 5.0, h * 6.5), 836.0) - 0.5;
          float rub = smoothstep(0.785, 0.8, facadeNoise(vec2(al * 0.5, h * 0.62), 834.0) + 0.07 * edge) * step(1.0, h) * step(h, 6.5);
          // (Not on the water gates: on their pale granite they read as yellow smears.)
          if (vLampW.x > uPanmenWater.x && vLampW.x < uPanmenWater.z && vLampW.z > uPanmenWater.y && vLampW.z < uPanmenWater.w) rub = 0.0;
          diffuseColor.rgb *= (1.0 - 0.42 * streak) * (0.86 + 0.24 * blotch) * (1.0 - 0.22 * foot);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 0.96, 0.74) * (0.85 + 0.4 * (edge + 0.5)), rub);
        }
        // 盘门 at night (B204 夜景): only the tower's back (west, 「吴中锁钥」) lit warm, inside the inner land gate from
        // its west mouth, and two warm uplights on the ground by that mouth washing the wall up; nothing else (seeds
        // 811–815: the model's faces 811–814, the base 815).
        if (uLamps > 0.01 && uPanmenFlood.z > 0.0 && abs(vFacade.y - ${(PANMEN_UNDER + 2).toFixed(1)}) < 2.6 && distance(vLampW.xz, uPanmenFlood.xy) < 16.0) {
          vec2 dq = vLampW.xz - uPanmenFlood.xy;
          vec2 wq = vec2(uPanmenU.y, -uPanmenU.x);   // the frame's w (east, the courtyard) in three's x, z
          float mu = dot(dq, uPanmenU), mw = dot(dq, wq), h = vLampW.y;
          vec2 nq = vLampN.xz;
          float west = -dot(nq, wq);                 // how much a face looks west
          bool under = vFacade.x < 0.5 && abs(vFacade.y - ${PANMEN_UNDER.toFixed(1)}) < 0.5;
          bool tiles = abs(vFacade.y - ${(PANMEN_UNDER + 2).toFixed(1)}) < 0.5;
          vec3 warm = vec3(1.0, 0.72, 0.4);
          // (盲判第一轮后: the base's own faces, 815, never take the tower's light; its west face's top few cm did, a
          // bright line along the wall under the parapet.)
          bool baseFace = abs(vFacade.y - ${(PANMEN_UNDER + 4).toFixed(1)}) < 0.5;
          float flood = 0.0;
          vec3 lit = diffuseColor.rgb;
          if (!baseFace && h > ${(PANMEN_DOOR.H - 0.05).toFixed(2)}) {
            // The tower: its west faces, the undersides of its west eaves and its west slopes of tiles, warm gold
            // (pm_commons_04: the red woodwork reads gold-white under the lights, not red; 盲判第一轮后).
            lit = mix(diffuseColor.rgb, vec3(0.72, 0.6, 0.44), 0.45);
            warm = vec3(1.0, 0.71, 0.33) * 0.75;
            // (盲判第二轮后: the hip ends' undersides west of the middle took it too, and showed round the lower eaves' corners
            // from the courtyard: only the west eaves' own undersides, short of the hip ends round the corners.)
            if (under) flood = 0.55 * (1.0 - smoothstep(-2.2, -1.2, mw)) * (1.0 - smoothstep(4.8, 5.8, abs(mu)));   // (the lower storey 5.4 m each way, ramparts.ts PAN_TOWER.hl)
            else if (tiles) flood = 0.28 * smoothstep(0.1, 0.5, west) * (1.0 - smoothstep(-0.5, 1.0, mw));
            else flood = 0.75 * smoothstep(0.25, 0.8, west) * (1.0 - smoothstep(-0.5, 1.0, mw)) * mix(1.0, 0.6, smoothstep(${PANMEN_DOOR.H.toFixed(1)}, ${(PANMEN_DOOR.H + 7.5).toFixed(1)}, h));
          } else {
            // Inside the gateway: the vault and the jambs, full at the west mouth, gone by the middle.
            bool inGate = abs(mu - ${PANMEN_DOOR.u.toFixed(2)}) < ${PANMEN_DOOR.half.toFixed(2)} + 0.05 && abs(mw) < ${PANMEN_DOOR.W.toFixed(2)} - 0.03 && h < ${PANMEN_DOOR.crown.toFixed(2)} + 0.05;
            if (inGate) flood = 0.85 * (1.0 - smoothstep(-${PANMEN_DOOR.W.toFixed(2)}, 0.5, mw));
            // The west face either side of the mouth: two lamps on the ground, only a pool of light round each foot on
            // the brick (pm_commons_04; 盲判第一轮后: the wedges washed up most of the wall), the wall above all but dark.
            else if (west > 0.6 && mw < -${PANMEN_DOOR.W.toFixed(2)} + 0.3) {
              ${PANMEN_UPLIGHTS.map((u) => `{ float d = length(vec2(mu - ${u.toFixed(2)}, h * 1.25)); flood += 0.9 * (1.0 - smoothstep(0.2, 1.3, d)) + 0.1 * (1.0 - smoothstep(0.5, 1.8, abs(mu - ${u.toFixed(2)}))) * (1.0 - smoothstep(0.8, 3.5, h)); }`).join('\n              ')}
            }
          }
          totalEmissiveRadiance += lit * warm * flood * uLamps;
        }
        if (uLamps > 0.01 && vFacade.x < 0.5 && abs(vFacade.y - ${TRIM_SEED.toFixed(1)}) < 0.5) totalEmissiveRadiance += vec3(1.0, 0.8, 0.54) * 1.2 * uLamps;
        if (uLamps > 0.01 && vFacade.x < 0.5 && abs(vFacade.y - ${TRIM_GOLD.toFixed(1)}) < 0.5) totalEmissiveRadiance += vec3(1.0, 0.72, 0.16) * 1.5 * uLamps;
        // 盘门's lamp posts' red lanterns, lit with the street lamps (LANTERN_GLOW).
        if (uLamps > 0.01 && vFacade.x < 0.5 && abs(vFacade.y - ${LANTERN_GLOW.toFixed(1)}) < 0.5) totalEmissiveRadiance += (diffuseColor.rgb * vec3(2.4, 1.5, 1.2) + vec3(0.35, 0.12, 0.05)) * uLamps;
        // The street lamps' light on the walls round them (lampLight.ts, ISSUES B124), and on the pavements and paving
        // drawn from this atlas (B125: the pools alone left the ground between them black); roofs are above its reach.
        if (uLamps > 0.01) totalEmissiveRadiance += streetLampK * diffuseColor.rgb * uLampTint * uLamps * (abs(vLampN.y) < 0.5 ? lampLightAt(vLampW, vLampN) * (1.0 - smoothstep(${LAMP_WALL_FULL.toFixed(1)}, ${LAMP_WALL_GONE.toFixed(1)}, vLampW.y)) * ${LAMP_WALL.toFixed(2)} : (LAMP_SCATTER + lampGroundAt(vLampW.xz) * ${LAMP_DUSK_GLSL}) * (1.0 - smoothstep(1.0, 4.0, vLampW.y)) * ${LAMP_GROUND.toFixed(3)});
        // The lit shopfronts' light on the paving before them (lampLight.ts SHOP_LIGHT, ISSUES B173).
        if (abs(vLampN.y) >= 0.5) totalEmissiveRadiance += streetLampK * diffuseColor.rgb * uShopTint * shopGroundAt(vLampW.xz) * (1.0 - smoothstep(1.0, 4.0, vLampW.y)) * ${SHOP_GROUND.toFixed(3)};`)
      // The street in the glass (B102): where the facade is glass, the street cube's reflection replaces a share of
      // the lit colour, more at grazing angles; the sky's own sheen (the environment map) stays for the rest.
      .replace('#include <opaque_fragment>', `
      // (B271 ⑥: wet paving mirrors the street, blurred (the street cube along the reflected ray, lod 3.5; a joint's
      // low relief a little sharper), by Fresnel, over the environment's even grey sky: a lit shop or a car's lamps
      // come out as soft light on the stones in front of them.)
      if (facadePave > 0.5 && uWet > 0.01 && uFxWet > 0.5 && uStreetK > 0.0) {
        vec3 Nw = inverseTransformDirection( normal, viewMatrix );
        vec3 Vw = inverseTransformDirection( normalize( vViewPosition ), viewMatrix );
        vec3 Rw = reflect( -Vw, Nw );
        // (Turned up by the eye's height over the point, as on the asphalt: surfaceDetail.ts wetMirrorGlsl.)
        float eyeUp = -( vec4( -vViewPosition, 0.0 ) * viewMatrix ).y;
        Rw = normalize( vec3( Rw.x, abs( Rw.y ) + max( eyeUp, 0.0 ) * ${WATER_KNOB.eyeUp.toFixed(4)}, Rw.z ) );
        float F = 0.03 + 0.97 * pow( 1.0 - clamp( dot( Vw, Nw ), 0.0, 1.0 ), 5.0 );
        vec3 street = textureLod( uStreet, Rw, 4.0 ).rgb;
        outgoingLight = mix( outgoingLight, street, F * uWet * ${(WATER_KNOB.wet * 0.75).toFixed(3)} * uStreetK );
      }
      if (facadeGloss > 0.02 && uStreetK > 0.0) {
        vec3 Nw = inverseTransformDirection( normal, viewMatrix );
        ${WIN ? 'Nw = normalize( Nw + winTilt );' : ''}
        vec3 Vw = inverseTransformDirection( normalize( vViewPosition ), viewMatrix );
        vec3 Rw = reflect( -Vw, Nw );
        float fres = pow( 1.0 - clamp( dot( Vw, Nw ), 0.0, 1.0 ), 3.0 );
        ${WIN ? `// (?real=1 windows: sharper; dimmed under the lintel as the hollow's own shade is; and a lit window by night keeps
        // its light, which the mirrored street otherwise took three to eight tenths of.)
        vec3 street = textureLod( uStreet, Rw, winLod ).rgb * ( 1.0 - 0.55 * winOcc );
        ${REAL_GLAZING ? `float streetY = dot(street, vec3(0.2126, 0.7152, 0.0722));
        // A sky reflection keeps its blue. Red street-level objects should not tint a whole block of windows.
        float skyBlue = smoothstep(0.0, max(0.08, streetY * 0.4), street.b - street.r);
        float chroma = mix(0.15, 0.72, skyBlue);
        street = mix(vec3(streetY), street, chroma);` : ''}
        float winLit = clamp( max( facadeGlow.r, max( facadeGlow.g, facadeGlow.b ) ) * uNight * 2.0, 0.0, 1.0 );
        outgoingLight = mix( outgoingLight, street, facadeGloss * ( 0.16 + 0.55 * fres ) * uStreetK * ${WIN_KNOB.mirror.toFixed(2)} * winMirror * ( 1.0 - ${LIT_WIN ? '1.0' : '0.85'} * winLit ) );`
        : `vec3 street = textureLod( uStreet, Rw, 1.0 ).rgb;
        outgoingLight = mix( outgoingLight, street, facadeGloss * ( 0.3 + 0.5 * fres ) * uStreetK );`}
      }
      #include <opaque_fragment>`)
      // The relief's slope tilts the normal (ISSUES B102); its hollows shade the sun.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tnormal = normalize( normal + facadeDN );')
      // The hollows see less of the sky: the deeper the point hit lies under the wall, the less indirect light (B102).
      // (?real=1 windows: the mirror's share of the sky dimmed in a hollow as the rest is; and the sun's own glint on glass,
      // now that every pane is marked glossy, all but taken off: at the mirror angle it burnt a whole 封阳台 pane white.)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= facadeCavity;\n\treflectedLight.indirectSpecular *= facadeSheen${WIN ? ' * ( 1.0 - 0.5 * winOcc )' : ''};\n\treflectedLight.directSpecular *= facadeSheen${WIN ? ' * ( 1.0 - 0.95 * facadeGloss )' : ''};`)
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= facadeSun;')
      // (The line above has never matched since B102: at onBeforeCompile the lighting is still the one line
      // 「#include <lights_fragment_begin>」, so facadeSun, the relief's self-shadow from the sun, was worked out and never
      // used (read off the compiled shader, ISSUES B192 第十二轮返工). It is left as it was, so the picture without
      // ?real=1 windows does not change; with them the chunk is written out here and every directional light takes it.)
      .replace('#include <lights_fragment_begin>', WIN
        ? THREE.ShaderChunk.lights_fragment_begin.split('getDirectionalLightInfo( directionalLight, directLight );').join('getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= facadeSun;')
        : '#include <lights_fragment_begin>')
      // (PBR tiers only: the Lambert shader has no roughness.) Walls matte, glass near a mirror, everything glossier wet.
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(facadeRough, 0.16, facadeGloss), 0.3, uWet * 0.8);');
  };
}

/** Added to a building's facade seed for the old wear grade (b.od); the shader takes it off again. */
const OLD_WEAR = 8192;
/** Added to a building's facade seed for a fresh coat of whitewash (b.nw): over OLD_WEAR and the rest. */
const FRESH = 16384;
/** Added to a building's facade seed for a tarred black foot (b.dk); under OLD_WEAR, over the house's own seed (< 4093). */
const TAR_FOOT = 4096;

/** Side of the square tiles buildings are grouped into, so frustum culling (and the shadow pass) skip distant ones. */
const CHUNK_SIZE = 200;

let facadeMaterial: THREE.MeshLambertMaterial | null = null;

/** The one material for every facade-atlas surface: buildings, canal embankments, bridges. */
export function getFacadeMaterial(anisotropy: number): THREE.MeshLambertMaterial {
  if (facadeMaterial) return facadeMaterial;
  facadeMaterial = surface({ vertexColors: true, side: THREE.DoubleSide }, { roughness: 0.92 });
  applyFacadeShader(facadeMaterial, createFacadeAtlas(anisotropy), createFacadeAtlas(anisotropy, 1));
  return facadeMaterial;
}

export interface BuildingOptions {
  /** Lets buildings standing in water carry their walls down below the water line. */
  inWater?: (x: number, y: number) => boolean;
  /**
   * Adds more facade-atlas geometry (canal walls, bridges) to the same chunks, so it costs no extra
   * draw calls; small things go in the detail chunks (`detailAt`), drawn only nearby.
   */
  extra?: (chunkAt: (x: number, y: number) => MeshBuilder, detailAt: (x: number, y: number) => MeshBuilder) => void;
  /** Shops whose openings are cut into the shopfront walls. */
  shops?: Shops;
  /** Mapped building outlines whose Blender meshes are drawn by `extra`. */
  replaced?: ReadonlySet<number>;
}

/** Detail chunks are smaller: they are only drawn up close. */
const DETAIL_CHUNK = 100;
/** House details show this far from the camera (m, from the chunk's edge; times the picture tier's view). */
export const DETAIL_SHOWN = 220;
/** They're built this much further out than shown, and let go further out still (m), so walking about doesn't rebuild the same chunk back and forth. */
const DETAIL_BUILD_MARGIN = 40;
const DETAIL_DROP_MARGIN = 120;
/** Milliseconds a frame spent building house details, at most (the nearest chunk first; one always). */
const DETAIL_BUDGET = 3;

/** A MeshBuilder that keeps nothing: for running a building's generator for its details alone, or its walls alone. */
class DiscardBuilder extends MeshBuilder {
  override tri(): void {}
}
const DISCARD = new DiscardBuilder();

export interface Buildings {
  /** Walls and roofs (plus canal stone, viaducts, pavements), in 200 m chunks. */
  group: THREE.Group;
  /** Small things on the houses (AC units, balconies, pent roofs, eave boards), drawn only nearby; they cast no shadow, but under ?real=1 (realWalls.ts REAL_DETAIL_SHADOWS). */
  details: THREE.Group;
  /** The houses' details, built near the camera and let go away from it (call update once a frame). */
  streamer: BuildingDetails;
}

/** What a building's generator needs besides the building, worked out once at loading. */
interface BuildingPlace {
  base: number;
  xincun: boolean;
  onHill: number;
  name: string;
}

/**
 * The houses' small details (AC units, balconies, pent roofs, eave boards), built for the 100 m chunks
 * near the camera and let go as it moves away, rather than all at loading: they were some 190 MB of
 * the JS heap waiting for their first draw (ISSUES F10, F17). Each is the building generator run
 * again with its walls thrown away; it draws the same for a building every time (no Math.random).
 */
export class BuildingDetails {
  /** Building indices by chunk key. */
  private readonly byChunk = new Map<number, number[]>();
  /** ?real=1: the boxed shop boards (indices into world.signs) by chunk key, for the bands under them. */
  private readonly signsBy = new Map<number, number[]>();
  /** Chunks built (mesh null: none of its buildings has any detail, so nothing to draw). */
  private readonly live = new Map<number, { mesh: THREE.Mesh | null; shade?: THREE.Mesh; cx: number; cy: number; r: number }>();
  /** Chunks building, nearest first: refilled when the camera has moved a chunk. */
  private wanted: number[] = [];
  private lastCx = NaN;
  private lastCy = NaN;
  private lastReach = NaN;
  /** Every distance times this (the picture tier's view, quality.ts). */
  scale = 1;

  constructor(
    private readonly world: WorldData,
    private readonly places: BuildingPlace[],
    private readonly material: THREE.Material,
    readonly group: THREE.Group,
    private readonly shops?: Shops,
    replaced?: ReadonlySet<number>,
  ) {
    world.buildings.forEach((b, i) => {
      if (replaced?.has(i)) return;
      const k = BuildingDetails.key(Math.floor(b.p[0] / DETAIL_CHUNK), Math.floor(b.p[1] / DETAIL_CHUNK));
      let list = this.byChunk.get(k);
      if (!list) this.byChunk.set(k, (list = []));
      list.push(i);
    });
    // (?real=1: the shop boards that are boxes on the wall, signs.ts, by the chunk their middle is in: a dark band is
    // laid on the wall under each. Their own shadow, cast from a box 10 cm thick, came out as a stipple on the 5 cm map.)
    if (WALL_SHADE) {
      const s = world.signs ?? [], looks = world.signLooks ?? [];
      for (let i = 0; i + 7 < s.length; i += 8) {
        const L = looks[s[i + 6]];
        // (Not the big names high on a building, flat on the wall: signs.ts BIG.)
        if (!L || L.bg === 'none' || L.blade || L.up || L.roof || s[i + 5] >= 1.5 || Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) < 0.2) continue;
        const k = BuildingDetails.key(Math.floor((s[i] + s[i + 2]) / 2 / DETAIL_CHUNK), Math.floor((s[i + 1] + s[i + 3]) / 2 / DETAIL_CHUNK));
        if (!this.byChunk.has(k)) continue;
        let list = this.signsBy.get(k);
        if (!list) this.signsBy.set(k, (list = []));
        list.push(i);
      }
    }
  }

  private static key(cx: number, cy: number): number {
    return (cx + 4096) * 8192 + cy + 4096;
  }

  /** How many chunks are built now (for scripts). */
  get count(): number {
    return this.live.size;
  }

  /**
   * Builds the chunks near map point (x, y) still missing, nearest first, for at most `budget` ms
   * (all of them with Infinity), lets go of those far off, and shows those near enough.
   */
  update(x: number, y: number, budget = DETAIL_BUDGET): void {
    const shown = DETAIL_SHOWN * this.scale, reach = shown + DETAIL_BUILD_MARGIN, drop = reach + DETAIL_DROP_MARGIN;
    if (FADE_WASHING) washingView.value.set(x, -y, shown);
    const half = DETAIL_CHUNK / 2, radius = half * Math.SQRT2;
    for (const [k, c] of this.live) {
      const d = Math.hypot(c.cx - x, c.cy - y) - radius;
      if (d > drop) {
        if (c.mesh) {
          this.group.remove(c.mesh);
          c.mesh.geometry.dispose();
        }
        if (c.shade) {
          this.group.remove(c.shade);
          c.shade.geometry.dispose();
        }
        this.live.delete(k);
        continue;
      }
      if (c.mesh) c.mesh.visible = Math.hypot(c.cx - x, c.cy - y) - c.r < shown;
      if (c.shade) c.shade.visible = !!c.mesh?.visible;
    }
    const cx = Math.floor(x / DETAIL_CHUNK), cy = Math.floor(y / DETAIL_CHUNK);
    if (cx !== this.lastCx || cy !== this.lastCy || reach !== this.lastReach) {
      this.lastCx = cx;
      this.lastCy = cy;
      this.lastReach = reach;
      const n = Math.ceil((reach + radius) / DETAIL_CHUNK);
      const list: [number, number][] = [];
      for (let i = cx - n; i <= cx + n; i++) {
        for (let j = cy - n; j <= cy + n; j++) {
          const d = Math.hypot((i + 0.5) * DETAIL_CHUNK - x, (j + 0.5) * DETAIL_CHUNK - y) - radius;
          const k = BuildingDetails.key(i, j);
          if (d <= reach && this.byChunk.has(k) && !this.live.has(k)) list.push([d, k]);
        }
      }
      list.sort((a, b) => a[0] - b[0]);
      this.wanted = list.map(([, k]) => k);
    }
    const t0 = performance.now();
    while (this.wanted.length) {
      const k = this.wanted.shift()!;
      if (this.live.has(k)) continue;
      this.buildChunk(k, x, y, shown);
      if (performance.now() - t0 > budget) break;
    }
  }

  private buildChunk(k: number, x: number, y: number, shown: number): void {
    const builder = new MeshBuilder();
    const shops = this.shops;
    // (?real=1: the dark bands on the walls under the details, laid by the same generator run, realWalls.ts WallShade.)
    const shade = WALL_SHADE ? new WallShade() : null;
    shadeInto(shade);
    for (const i of this.byChunk.get(k)!) {
      const b = this.world.buildings[i], at = this.places[i], mark = builder.mark, shadeMark = shade?.mark ?? 0;
      try {
        addBuilding(DISCARD, b, i, at.base, at.name, builder, at.xincun, shops && ((edge) => shops.onWall(i, edge)));
        if (at.onHill > 0.05) { builder.lift(mark, at.onHill); shade?.lift(shadeMark, at.onHill); }
      } catch (err) {
        console.warn('[buildings] skipped details of building', i, err);
      }
    }
    for (const i of this.signsBy.get(k) ?? []) {
      const s = this.world.signs!;
      const xl = s[i], yl = s[i + 1], xr = s[i + 2], yr = s[i + 3], bottom = s[i + 4], h = s[i + 5], w = Math.hypot(xr - xl, yr - yl);
      const ux = (xr - xl) / w, uy = (yr - yl) / w;
      // (The street is to the right of the board's left-to-right, signs.ts.)
      shadeBand(xl, yl, ux, uy, uy, -ux, 0, w, bottom, 0.32, 0.6, 0.1);
      shadeSide(xl, yl, ux, uy, uy, -ux, 0, -0.14, bottom, bottom + h, 0.4);
      shadeSide(xl, yl, ux, uy, uy, -ux, w, 0.14, bottom, bottom + h, 0.4);
    }
    shadeInto(null);
    const i = Math.floor(k / 8192) - 4096, j = (k % 8192) - 4096;
    const cx = (i + 0.5) * DETAIL_CHUNK, cy = (j + 0.5) * DETAIL_CHUNK;
    // (A chunk none of whose buildings has any detail gets no mesh: an empty geometry has no normals, so three drew it
    // flat-shaded, where the facade shader's vNormal doesn't exist, and the console showed a shader compile error, B169.)
    if (!builder.triangleCount) {
      this.live.set(k, { mesh: null, cx, cy, r: 0 });
      return;
    }
    const mesh = new THREE.Mesh(builder.build(), this.material);
    mesh.receiveShadow = true;
    // (?real=1: the balconies, canopies, AC units, ledges and pipes cast the sun's shadow on the wall; never without.)
    mesh.castShadow = REAL_DETAIL_SHADOWS;
    if (REAL_DETAIL_SHADOWS && REAL_LAUNDRY) mesh.customDepthMaterial = detailDepth();
    mesh.matrixAutoUpdate = false;
    mesh.geometry.computeBoundingSphere();
    const sphere = mesh.geometry.boundingSphere;
    const r = sphere ? sphere.radius + Math.hypot(sphere.center.x - cx, -sphere.center.z - cy) : 0;
    mesh.visible = Math.hypot(cx - x, cy - y) - r < shown;
    this.group.add(mesh);
    let bands: THREE.Mesh | undefined;
    if (shade && !shade.empty) {
      bands = shade.build();
      bands.visible = mesh.visible;
      this.group.add(bands);
    }
    this.live.set(k, { mesh, shade: bands, cx, cy, r });
  }
}

export function buildBuildings(world: WorldData, anisotropy: number, { inWater, extra, shops, replaced }: BuildingOptions = {}): Buildings {
  setRoofTrim(world);
  cornerStyle = cornerRoofStyle(world);
  checkMuseum(world);
  if (REAL_LAUNDRY) { setInsideHouse(world); setNearWall(world); }
  const chunker = (size: number) => {
    const map = new Map<string, MeshBuilder>();
    const at = (x: number, y: number) => {
      const key = `${Math.floor(x / size)},${Math.floor(y / size)}`;
      let builder = map.get(key);
      if (!builder) map.set(key, (builder = new MeshBuilder()));
      return builder;
    };
    return { map, at };
  };
  const main = chunker(CHUNK_SIZE), fine = chunker(DETAIL_CHUNK);
  // Inside the moat, walk-ups of up to six storeys are the old estates (老新村).
  const ring = world.boundary ?? null;
  const inTown = (x: number, y: number) => {
    if (!ring) return true;
    let inside = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  // The walls and roofs now; the details near the camera as it goes (BuildingDetails).
  const trial = WINDOW_WALL_TRIAL ? new WindowWallTrial(getFacadeMaterial(anisotropy)) : undefined;
  const places: BuildingPlace[] = world.buildings.map((b, i) => {
    const builder = main.at(b.p[0], b.p[1]);
    let base = 0;
    if (inWater) for (let k = 0; k < b.p.length && !base; k += 2) if (inWater(b.p[k], b.p[k + 1])) base = WATER_LEVEL - 0.3;
    // (b.ti: a white-tiled block over shops, not an estate's walk-up.)
    const xincun = b.s === BuildingStyle.Modern && !b.ti && b.h <= 21 && inTown(b.p[0], b.p[1]);
    // On a garden hill (沧浪亭's pavilion): the whole building stands at the lowest of its corners' heights.
    let onHill = 0;
    if (world.mounds?.length) {
      onHill = Infinity;
      for (let k = 0; k < b.p.length; k += 2) onHill = Math.min(onHill, moundHeight(world.mounds, b.p[k], b.p[k + 1]));
    }
    const name = b.n != null ? world.names[b.n] ?? '' : '';
    const mark = builder.mark;
    try {
      if (!replaced?.has(i)) addBuilding(builder, b, i, base, name, DISCARD, xincun, shops && ((edge) => shops.onWall(i, edge)), onHill <= 0.05 && b.p[0] === 77.6 && b.p[1] === -28.6 ? trial : undefined);
      if (onHill > 0.05) builder.lift(mark, onHill);
    } catch (err) {
      console.warn('[buildings] skipped building', i, err);
    }
    return { base, xincun, onHill, name };
  });
  extra?.(main.at, fine.at);
  const material = getFacadeMaterial(anisotropy);
  const build = (map: Map<string, MeshBuilder>, name: string, shadow: boolean) => {
    const group = new THREE.Group();
    group.name = name;
    let triangles = 0;
    for (const builder of map.values()) {
      if (!builder.triangleCount) continue;
      triangles += builder.triangleCount;
      const mesh = new THREE.Mesh(builder.build(), material);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return { group, triangles };
  };
  /**
   * The chunks as one BatchedMesh (ISSUES F21): one draw call for the whole town's walls (multi-draw, each chunk
   * still frustum-culled on its own) instead of one a chunk, some eighty a frame; the same material and attributes.
   */
  const batch = (map: Map<string, MeshBuilder>, name: string, shadow: boolean) => {
    const group = new THREE.Group();
    group.name = name;
    const geometries = [...map.values()].filter((b) => b.triangleCount > 0).map((b) => b.build());
    let triangles = 0;
    if (geometries.length) {
      const verts = geometries.reduce((n, g) => n + g.getAttribute('position').count, 0);
      const mesh = new THREE.BatchedMesh(geometries.length, verts, 0, material);
      const m = new THREE.Matrix4();
      for (const g of geometries) {
        mesh.setMatrixAt(mesh.addInstance(mesh.addGeometry(g)), m);
        triangles += g.getAttribute('position').count / 3;
        g.dispose();
      }
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.sortObjects = false;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      mesh.name = name;
      // (The arrays let go once on the card, as the chunks' were: nothing is added later.)
      releaseAfterUpload(mesh.geometry);
      group.add(mesh);
    }
    return { group, triangles };
  };
  // (The detail chunks built now hold the canals' railings and the like from `extra`, not the houses'.)
  const walls = batch(main.map, 'buildings', true), details = build(fine.map, 'building-details', REAL_DETAIL_SHADOWS);
  console.info(`[buildings] ${world.buildings.length} buildings in ${main.map.size} chunks, ${walls.triangles} triangles; railings and the like ${details.triangles} triangles, house details built near the camera`);
  if (trial) walls.group.add(trial.group);
  const streamer = new BuildingDetails(world, places, material, details.group, shops, replaced);
  return { group: walls.group, details: details.group, streamer };
}
