import { BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import { zhuozhengGardenModel, zhuozhengGateModel } from './beisiModel';
import { Facade } from './facadeAtlas';
import { addFlatPolygon, ribbonEdges, v3, type MeshBuilder } from './meshBuilder';
import { EAST_WALL, ZHONGWANG_GATE, scenicGatesOf, SCENIC, type QueueLine } from './scenicGates';
import { SegmentGrid } from './segmentGrid';
import { WATER_LEVEL, type Terrain } from './terrain';
import { TREE_STRIDE, TreeKind, type WorldData } from './types';
import { bridge, east, eastIsland, eastSouth, islands, liuyin, north, west, westHall } from './zhuozhengRoutes';
import { inRing } from './junctionFills';
import { clearOfGardenSolids, gardenWallSolids, type GardenSolid } from './gardenTrees';
import { latticeSurface, roofSurface, ROOF_TINT } from './gardenRoofs';
import { P } from './landmarkGates';
import type { Platform } from './stationLayout';
import exportedStructures from './zhuozhengStructures.json';
import westGarden from './zhuozhengWest.json';

type Point = [number, number];
type GardenStructure = {
  ring: number[][]; y: number; walls: number[][]; landing?: boolean; ceiling?: number; room?: number[][]; entries?: number[][][];
  /** A sloping landing ([u, w] of its axis' two ends and their heights; the 水廊's rises, ISSUES B218). */
  ramp?: number[];
};
/** The building or feature an exported piece belongs to: '水廊#3' to '水廊', the steps and terraces to their buildings. */
const ownerOf = (name: string) => name === '笠亭踏步' ? '笠亭' : name === '卅六鸳鸯馆西台' ? '卅六鸳鸯馆' : name.split('#')[0];
const structures: Record<string, GardenStructure> = exportedStructures;

/**
 * 卅六鸳鸯馆's windows (zz_commons_07, landmarks.md 拙政园 21; ISSUES B220): blue glass in white-edged diamonds in a dark
 * red timber lattice, a little clear glass between; one picture tile 0.36 m square (the model's pane uvs are metres).
 */
function diamondLattice(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(205,220,226,0.22)';
  g.fillRect(0, 0, 128, 128);
  const diamond = (x: number, y: number, rx: number, ry: number) => {
    g.beginPath(); g.moveTo(x, y - ry); g.lineTo(x + rx, y); g.lineTo(x, y + ry); g.lineTo(x - rx, y); g.closePath();
  };
  for (const [x, y] of [[64, 64], [0, 0], [128, 0], [0, 128], [128, 128]]) {
    diamond(x, y, 30, 46);
    g.fillStyle = 'rgba(238,240,236,0.9)';
    g.fill();
    diamond(x, y, 22, 36);
    g.fillStyle = 'rgba(28,62,190,0.88)';
    g.fill();
  }
  g.strokeStyle = '#4a1f17';
  g.lineWidth = 7;
  g.strokeRect(0, 0, 128, 128);
  g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 18); g.moveTo(64, 110); g.lineTo(64, 128);
  g.moveTo(0, 64); g.lineTo(34, 64); g.moveTo(94, 64); g.lineTo(128, 64); g.stroke();
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / 0.36, 1 / 0.36);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * 海棠春坞's 花街铺地 (landmarks.md 拙政园 17; ISSUES B220): grey pebbles set on edge, and in them crabapple flowers, five
 * round petals of pale pebbles round a pink-brown heart, in a dark tile-edged lattice; one tile 1.1 m (uvs in metres).
 */
function pebbleMosaic(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#6f6d66';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const x = r() * 256, y = r() * 256, s = 2 + r() * 2.5, v = 80 + r() * 70;
    g.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
    g.beginPath(); g.ellipse(x, y, s, s * 0.6, r() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  // The lattice of tiles set on edge, a diamond net.
  g.strokeStyle = '#3e3a35';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, 128); g.lineTo(128, 0); g.lineTo(256, 128); g.lineTo(128, 256); g.closePath();
  g.moveTo(0, 0); g.lineTo(6, 6); g.moveTo(256, 0); g.lineTo(250, 6); g.moveTo(0, 256); g.lineTo(6, 250); g.moveTo(256, 256); g.lineTo(250, 250);
  g.stroke();
  const flower = (cx: number, cy: number, R: number) => {
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + k * Math.PI * 2 / 5, px = cx + Math.cos(a) * R * 0.55, py = cy + Math.sin(a) * R * 0.55;
      g.fillStyle = '#a8a397';
      g.beginPath(); g.arc(px, py, R * 0.42, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#4a4540';
      g.lineWidth = 2;
      g.stroke();
      for (let j = 0; j < 9; j++) {
        const v = 140 + r() * 50;
        g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        g.beginPath(); g.arc(px + (r() - 0.5) * R * 0.6, py + (r() - 0.5) * R * 0.6, 2.2, 0, Math.PI * 2); g.fill();
      }
    }
    g.fillStyle = '#8b5a4e';
    g.beginPath(); g.arc(cx, cy, R * 0.2, 0, Math.PI * 2); g.fill();
  };
  flower(128, 128, 40);
  for (const [x, y] of [[0, 0], [256, 0], [0, 256], [256, 256]]) flower(x, y, 40);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(1 / 1.1, 1 / 1.1);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const geoUv = new Map<string, Float32Array>();

function hallInstance(parts: ReturnType<typeof zhuozhengGardenModel>, frame: Parameters<typeof P>[0]): Group {
  const group = new Group();
  group.name = 'zhuozheng-hall-glass';
  const clear = new MeshLambertMaterial({ color: '#c5d4ca', transparent: true, opacity: 0.17, depthWrite: false, side: DoubleSide });
  const blue = new MeshLambertMaterial({ map: diamondLattice(), transparent: true, depthWrite: false, side: DoubleSide });
  const pebble = new MeshLambertMaterial({ map: pebbleMosaic() });
  for (const part of parts ?? []) {
    const tint = part.name.endsWith('|bluePane') ? blue : part.name.endsWith('|clearPane') ? clear : part.name.endsWith('|pebble') ? pebble : null;
    if (!tint) continue;
    if ((tint === blue || tint === pebble) && part.uv) geoUv.set(part.name, part.uv);
    const vertices = new Float32Array(part.pos.length);
    for (let i = 0; i < vertices.length; i += 3) {
      const { x, y, z } = P(frame, part.pos[i], -part.pos[i + 2], part.pos[i + 1]);
      vertices.set([x, y, z], i);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    const uv = geoUv.get(part.name);
    if (uv) geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    group.add(new Mesh(geo, tint));
  }
  return group;
}

// The gate, the clear side of the entrance courts, the existing opening in the inner wall, and the bank
// north of the small pond. Distances are in the street gate's frame (u along the street, w toward the garden).
const WALK: Point[] = [
  [0, -1.3], [0, 3], [0, 10], [1, 12.8], [16.2, 12.8], [19, 16], [19.8, 21],
  [19.5, 28], [18.3, 37], [19.3, 47], [19.5, 56], [19.6, 58.5], [17, 60], [12.5, 61], [11.93, 63.75],
  [11.8, 67], [9.2, 71], [7.1, 75], [8, 79], [8.4, 81], [7, 85], [7.9, 88.1],
  [9, 88.7], [8.3, 90.5], [7.5, 93.5],
];

function pairs(flat: number[]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  return points;
}

const paving = new Color('#bfbab0');
const gardenPath = new Color('#b7af9f');
/** Shared by this area's paving mesh and its walking surface. */
const WALK_PAVING_Y = 0.09;
const lotusLeaf = [new Color('#668948'), new Color('#497043'), new Color('#759654')];
const lotusPetal = [new Color('#d48b95'), new Color('#e6afb2'), new Color('#e5c4ad')];
// Step through the north opening of 梧竹幽居 and look west through its moon gate.
const towerView: Point[] = [[29, 107], [28.77, 105.21], [28.15, 103.65]];
// From 梧竹幽居's west opening, these generated crowns close the line to the actual 北寺塔.
// Reduce them in place so the foreground and the two sides of the water retain their framing trees.
const towerViewTrimming = new Map([
  ['216.9,955.7', 0.72], ['163.6,939.6', 0.67], ['163.3,934.7', 0.75],
  ['161.7,936.3', 0.49], ['131.6,922.7', 0.76], ['121,929.8', 0.75],
]);

const reverse = (path: Point[]) => [...path].reverse();
const from = (path: Point[], u: number, w: number) => path.findIndex(([x, y]) => x === u && y === w);
const to = (path: Point[], u: number, w: number) => path.slice(0, from(path, u, w) + 1);

function combine(...parts: Point[][]): Point[] {
  const out: Point[] = [];
  for (const path of parts) for (const p of path) {
    const last = out.at(-1);
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

const fanWalk = westGarden.fanWalk as Point[];
const hatWalk = westGarden.hatWalk as Point[];
const fanApproach = westGarden.fanApproach as Point[];
const corridor = westGarden.corridor as Point[];
const gateApproach = westGarden.gateApproach as Point[];
const corridorExit = westGarden.corridorExit as Point[];
const westFeatures = ['与谁同坐轩', '笠亭', '别有洞天', '水廊'];
// Willow sprays touching the corridor rafters. The maple in front of the gate is replanted to one side.
const westWillows = new Map([['152.6,950.6', 0.66], ['163.3,934.7', 0.67], ['165.1,930.6', 0.69]]);

/**
 * Where 拙政园's shore is piled stone down to the waterline instead of the town's straight dressed-stone bank: first the
 * West Garden (B211), now every pond in the garden (the 中部 pond's straight wall with a row of stones on top, both
 * judges zz q13/q38 q18/q27, landmarks.md 拙政园 23; the pond shapes are the generator's, only the bank is drawn here).
 */
export function zhuozhengLedgeBank(world: WorldData): ((x: number, y: number) => boolean) | undefined {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  const garden = world.green.find((g) => world.names[g.n ?? -1] === '拙政园')?.p;
  if (!frame || !garden) return undefined;
  return (x, y) => inRing(x, y, garden);
}

/**
 * Where a 拙政园 building stands out over the pond on its own stone base (香洲's bow, 芙蓉榭's half over the water; ISSUES
 * B218): the bank stones keep out of it, the base being the bank there. Their exported floors, out by `pad` m.
 */
export function zhuozhengOverWater(world: WorldData, pad = 0.5): ((x: number, y: number) => boolean) | undefined {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  if (!frame || !zhuozhengGardenModel()) return undefined;
  const { ox, oy, ux, uy } = frame;
  const boxes = ['香洲', '芙蓉榭'].flatMap((name) => {
    const ring = structures[name]?.ring;
    if (!ring) return [];
    const us = ring.map(([u]) => u), ws = ring.map(([, w]) => w);
    return [[Math.min(...us) - pad, Math.max(...us) + pad, Math.min(...ws) - pad, Math.max(...ws) + pad]];
  });
  return (x, y) => {
    const dx = x - ox, dy = y - oy, u = ux * dx + uy * dy, w = ux * dy - uy * dx;
    return boxes.some(([u0, u1, w0, w1]) => u > u0 && u < u1 && w > w0 && w < w1);
  };
}

/**
 * The West Garden's rocks (zz_ylj_07; ISSUES B218), [x, y, tier, k] each: 浮翠阁's hill, a lower ring (tier 0) and an upper
 * one (1) round its raised plinth; and a skirt (2) along 与谁同坐轩's curved front, so it reads as set on rocks by the water.
 */
export function zhuozhengWestRocks(world: WorldData): [number, number, number, number][] {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  if (!frame || !zhuozhengGardenModel()) return [];
  const { ox, oy, ux, uy } = frame;
  const at = (u: number, w: number): [number, number] => [ox + ux * u - uy * w, oy + uy * u + ux * w];
  const out: [number, number, number, number][] = [];
  const [hu, hw] = [-69.8, 123.0];
  for (let k = 0; k < 11; k++) { const a = k / 11 * Math.PI * 2; out.push([...at(hu + Math.cos(a) * 3.0, hw + Math.sin(a) * 3.0), 0, k]); }
  for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; out.push([...at(hu + Math.cos(a) * 2.35, hw + Math.sin(a) * 2.35), 1, k + 3]); }
  const [cu, cw] = westGarden.fan.center, o = westGarden.fan.outwardDegrees * Math.PI / 180, tx = Math.sin(o), ty = -Math.cos(o);
  for (let k = 0; k <= 8; k++) {
    const a = (-36 + k * 9) * Math.PI / 180, x = 4.55 * Math.sin(a), y = -2.5 + 4.55 * Math.cos(a);
    out.push([...at(cu + tx * x - ty * y, cw + ty * x + tx * y), 2, k]);
  }
  // A lower outer ring stepping down to the lawn, so the raised 轩 stands on a rockery (第五轮 20 A; ISSUES B221).
  for (let k = 0; k <= 10; k++) {
    const a = (-44 + k * 8.8) * Math.PI / 180, x = 5.5 * Math.sin(a), y = -2.5 + 5.5 * Math.cos(a);
    out.push([...at(cu + tx * x - ty * y, cw + ty * x + tx * y), 3, k + 2]);
  }
  return out;
}

/** 海棠春坞's rockery flower bed (zhuozheng_garden.py; ISSUES B219): its lake stones, [x, y, size, turn] each, on the bed's top (0.42 m). */
export function zhuozhengHaitangBed(world: WorldData): [number, number, number, number][] {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  if (!frame || !zhuozhengGardenModel()) return [];
  const { ox, oy, ux, uy } = frame;
  return ([[25.65, 81.9, 1.05, 0.4], [26.35, 81.8, 0.8, 2.2], [26.95, 81.95, 0.6, 4.1], [25.6, 82.55, 0.65, 5.3]] as const)
    .map(([u, w, s, r]) => [ox + ux * u - uy * w, oy + uy * u + ux * w, s, r]);
}

/** 缀云峰, the tall lake stone peak by 兰雪堂 on the east garden's rockery (landmarks.md 拙政园, ISSUES B217): its foot. */
export function zhuozhengPeak(world: WorldData): Point | null {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  if (!frame || !zhuozhengGardenModel()) return null;
  const { ox, oy, ux, uy } = frame;
  return [ox + ux * 93 - uy * 25, oy + uy * 93 + ux * 25];
}

/**
 * What the garden's trees keep clear of (gardenTrees.ts, ISSUES B216): each Blender building and pavilion of the model, its
 * plan with the eaves out round it and its roof's heights, and the garden's own wall. Empty without the model.
 */
export function zhuozhengSolids(world: WorldData): { solids: GardenSolid[]; garden: number[] | null } {
  const g = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG);
  const garden = world.green.find((green) => world.names[green.n ?? -1] === '拙政园')?.p ?? null;
  const names = new Set((zhuozhengGardenModel() ?? []).map((part) => part.name.split('|')[0]));
  if (!g || !names.size) return { solids: [], garden };
  const { ox, oy, ux, uy } = g.f;
  const solids: GardenSolid[] = [];
  for (const [name, spec] of Object.entries(structures)) {
    const owner = ownerOf(name);
    if (!names.has(owner)) continue;
    const ring = spec.ring.flatMap(([u, w]) => [ox + ux * u - uy * w, oy + uy * u + ux * w]);
    // Open courts (海棠春坞's court, 枇杷园's cloud wall, the 鸳鸯馆 court): only their walls, no roof over them; as a roofed
    // block they cleared the court's own crabapple and shrubs (ISSUES B220).
    if (/庭院|云墙|洞门/.test(name)) {
      for (const [a, b, c, d, h] of spec.walls) solids.push(...gardenWallSolids([ox + ux * a - uy * b, oy + uy * a + ux * b, ox + ux * c - uy * d, oy + uy * c + ux * d], name, h));
      continue;
    }
    const eave = Math.max(0, ...spec.walls.map((wall) => wall[4]));
    // (A floor with no walls on it, the steps or a landing: only no trunk in it.)
    // (The 中部 galleries are open at the sides: no crown below their eaves either, through rails and posts; ISSUES B223.)
    solids.push(eave ? { ring, low: /直廊|柳阴路曲/.test(name) ? 0 : eave - 0.3, high: eave + 1.6, name, pad: 0.45 } : { ring, low: -1, high: 0.6, name });
  }
  // The model's roofed buildings that export no floor (the halls drawn by hall(): 倒影楼, 见山楼, 倚玉轩, 留听阁 …): their
  // roofs' plans and heights, read off the model, so no tree stands against their walls or through their eaves. Before, only
  // the exported floors were solids, and an osmanthus grew 0.5 m off 倒影楼's end wall and hid its roof, so the wall read
  // as a lone white slab on the lawn (day-zz-daoying, 第五轮 A; ISSUES B221).
  const roofs = new Map<string, { pts: [number, number][]; low: number; high: number }>();
  for (const part of zhuozhengGardenModel() ?? []) {
    const [owner, material] = part.name.split('|');
    if (material !== 'roof' || structures[owner] || /桥|廊/.test(owner)) continue;
    const r = roofs.get(owner) ?? { pts: [], low: Infinity, high: -Infinity };
    for (let i = 0; i < part.pos.length; i += 3) {
      const u = part.pos[i], h = part.pos[i + 1], w = -part.pos[i + 2];
      r.pts.push([ox + ux * u - uy * w, oy + uy * u + ux * w]);
      r.low = Math.min(r.low, h); r.high = Math.max(r.high, h);
    }
    roofs.set(owner, r);
  }
  for (const [name, r] of roofs) {
    const ring = planHull(r.pts);
    if (ring.length >= 6) solids.push({ ring, low: r.low - 0.3, high: r.high + 0.6, name, pad: 0.3 });
  }
  // 缀云峰: no crown over the peak (zz q10: hidden under a tree; ISSUES B219), the stone as tall as its head.
  const peak = zhuozhengPeak(world);
  if (peak) solids.push({ ring: Array.from({ length: 8 }, (_, k) => [peak[0] + 1.3 * Math.cos(k * Math.PI / 4), peak[1] + 1.3 * Math.sin(k * Math.PI / 4)]).flat(), low: 0, high: 6.2, name: '缀云峰', pad: 0.8 });
  if (garden) solids.push(...gardenWallSolids(garden, '拙政园园墙'));
  return { solids, garden };
}

/** The convex hull of points in plan, a flat ring [x, y, …] (monotone chain). */
function planHull(pts: [number, number][]): number[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1)).flat();
}

/** The public garden walks, in the existing walls and ponds of the compact map. */
/** The ends of the stone laid where 拙政园's paths had none, and those not reaching the paving they meet (unstuck check, ISSUES B216). */
export const zhuozhengPadEnds: { total: number; loose: Point[] } = { total: 0, loose: [] };

export function zhuozhengVisit(world: WorldData) {
  const g = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG);
  if (!g) return null;
  const { ox, oy, ux, uy } = g.f;
  const at = (u: number, w: number): Point => [ox + ux * u - uy * w, oy + uy * u + ux * w];
  const model = zhuozhengGardenModel() ?? [];
  const names = new Set(model.map((part) => part.name.split('|')[0]));
  const hasWest = westFeatures.every((name) => names.has(name));
  const tower = world.buildings.find((b) => b.pg && world.names[b.n ?? -1] === '北寺塔')?.pg;
  const borrow = tower && names.has('梧竹幽居') && new URLSearchParams(location.search).get('borrow') !== 'old';
  // Two generated 忠王府 gates landed in the garden's street frontage, over its board and ticket office.
  // Its inner gate, shared with the garden, is the passage used by the walk.
  const gates = world.gardenGates ?? [], kept: number[] = [];
  for (let i = 0; i + 5 < gates.length; i += 6) {
    const [x, y, , , , name] = gates.slice(i, i + 6);
    const dx = x - ox, dy = y - oy, u = ux * dx + uy * dy, w = ux * dy - uy * dx;
    if (world.names[name] === '太平天国忠王府' && u > 3 && u < 27 && Math.abs(w) < 1.1) continue;
    kept.push(...gates.slice(i, i + 6));
  }
  world.gardenGates = kept;
  const walk = WALK.map(([u, w]) => at(u, w));
  const westConnector = combine(gateApproach, corridor, corridorExit);
  // Each approach joins a surveyed path to the actual doorway exported by Blender.
  type HallWalk = { path: Point[]; view: [number, number, number, number] };
  const hall = (name: string, door: number, approach: Point[], stop: Point, look: Point): HallWalk | null => {
    const steps = structures[name]?.entries?.[door];
    return names.has(name) && steps ? { path: [...approach, ...steps.map(([u, w]): Point => [u, w]), stop], view: [...stop, ...look] } : null;
  };
  const centreHall = hall('远香堂', 1, [[0, 91.5], [-1, 90.5], [-3.0, 90]], [-3.46, 86.52], [-3.05, 106]);
  // In through the round doorway of the court before its east doors (zhuozheng_garden.py MOON_GATE, ISSUES B220).
  const summerHall = hall('卅六鸳鸯馆', 0, [[-53.05, 98.45], [-56.2, 94.4], [-57.69, 94.49], [-59.68, 94.64]], [-66.91, 95.90], [-66.2, 110]);
  const winterHall = hall('十八曼陀罗花馆', 1, [[-74.35, 91.35], [-73.78, 91.78]], [-67.16, 91.36], [-67.46, 86.8]);
  const riceHall = hall('秫香馆', 0, [[68, 95], [66.5, 96.5]], [67.17, 103.07], [66.3, 91.5]);
  const orchidHall = hall('兰雪堂', 0, [[86, 27], [88.0, 24.58]], [88.80, 18.84], [88.58, 16.31]);
  const spliceHall = (path: Point[], visit: HallWalk | null): Point[] => {
    if (!visit) return path;
    const i = from(path, ...visit.path[0]);
    return i < 0 ? path : combine(path.slice(0, i + 1), visit.path, reverse(visit.path), path.slice(i + 1));
  };
  const centreWalk = spliceHall(bridge, centreHall);
  const throughGate = spliceHall(spliceHall(westConnector, winterHall), summerHall);
  const hallPaths = [centreHall, summerHall, winterHall, riceHall, orchidHall].flatMap((visit) => visit ? [visit.path] : []);
  const allPaths = [bridge, islands, north, west, westHall, east, eastIsland, eastSouth, ...(names.has('柳阴路曲') ? [liuyin] : []),
    ...(borrow ? [towerView] : []), ...(hasWest ? [westConnector, fanApproach, fanWalk, hatWalk] : []), ...hallPaths];
  const ground = [[at(0, 0), ...walk.slice(1)], ...allPaths.map((path) => path.map(([u, w]) => at(u, w)))];
  const occupied = Object.entries(structures).filter(([name, spec]) => names.has(ownerOf(name)) && (spec.room || hasWest && westFeatures.includes(ownerOf(name))))
    .map(([, spec]) => spec.ring.flatMap(([u, w]) => at(u, w)));
  // 忠王府's gatehouse (scenicGates.ts zhongwangGate): no tree in it or with its crown through its roof.
  if (zhuozhengGateModel()) {
    const [g0, g1, gd] = ZHONGWANG_GATE;
    occupied.push([at(g0 - 1.5, -1), at(g1 + 1.5, -1), at(g1 + 1.5, gd + 1.5), at(g0 - 1.5, gd + 1.5)].flat());
  }
  const trunks = new SegmentGrid(8);
  ground.forEach((path, lane) => {
    for (let k = 1; k < path.length; k++) trunks.add(...path[k - 1], ...path[k], lane ? 0.85 : 1.15);
  });
  // Leave the surrounding planting in place. Only trunks within the paved strip are removed.
  const clear = (x: number, y: number) => {
    const data = trunks.data;
    for (const k of trunks.within(x - 1.15, y - 1.15, x + 1.15, y + 1.15)) {
      const [ax, ay, bx, by, reach] = data.slice(k, k + 5), dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < reach) return false;
    }
    return true;
  };
  const trees: number[] = [];
  for (let i = 0; i < world.trees.length; i += TREE_STRIDE) {
    const [x, y, size, kind] = world.trees.slice(i, i + TREE_STRIDE);
    const treeKey = `${x},${y}`;
    const [px, py] = hasWest && treeKey === '163.6,928.7' ? at(-46.55, 97.9) : [x, y];
    if (clear(px, py) && !occupied.some((ring) => inRing(px, py, ring))) {
      const towerScale = borrow ? towerViewTrimming.get(treeKey) ?? 1 : 1;
      const westScale = hasWest ? westWillows.get(treeKey) ?? 1 : 1;
      trees.push(px, py, size * Math.min(towerScale, westScale), kind);
    }
  }
  // The row of limed plane trees on 东北街 before the picture board (全景 at_434_1501 朝 20°、60°, landmarks.md 院外 3), and on
  // along the east wall (strip 478–533: a plane before every few bays).
  for (const u of [5.1, 10.2, 15.3]) trees.push(...at(u, -2.35), 0.95, TreeKind.PlaneStreet);
  if (zhuozhengGateModel()) {
    for (let u = 31; u < EAST_WALL[1] - 2; u += 7.5) trees.push(...at(u, -2.35), 0.9, TreeKind.PlaneStreet);
    // Behind the wall (the old houses' plots): crowns over the coping, as the strip shows, few roofs.
    for (const [u, w, size, kind] of [[33, 6, 1.1, TreeKind.Camphor], [41, 9, 1.0, TreeKind.Ginkgo], [47, 5.5, 0.9, TreeKind.Osmanthus],
      [53, 9.5, 1.15, TreeKind.Camphor], [60, 6, 0.95, TreeKind.Plane], [67, 10, 1.05, TreeKind.Camphor], [72, 5.5, 0.85, TreeKind.Osmanthus]]) trees.push(...at(u, w), size, kind);
  }
  // 海棠春坞's court (landmarks.md 拙政园 17; ISSUES B220): a crabapple (the town's flowering crape-myrtle tree, pink) in the
  // rockery bed and a low shrub in the far corner, where the model's flower bed had flat coloured discs.
  // (The map's own tree in the 4.6 m court, a big trunk filling it, goes: once the court stopped clearing trees as a roof
  // it stood there.)
  if (names.has('海棠春坞')) for (let i = trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) {
    const dx = trees[i] - ox, dy = trees[i + 1] - oy, u = ux * dx + uy * dy, w = ux * dy - uy * dx;
    if (u > 25.1 && u < 29.9 && w > 81.4 && w < 85.6) trees.splice(i, TREE_STRIDE);
  }
  // (The crape myrtle stands in for the crabapple; a camphor in its place stood its trunk square in front of the flower
  // bed, ISSUES B221. The crape myrtle's low-poly model is left for a real stand-in.)
  if (names.has('海棠春坞')) trees.push(...at(27.6, 83.3), 0.5, TreeKind.CrapeMyrtle, ...at(28.9, 82.2), 0.4, TreeKind.Shrub, ...at(25.8, 84.6), 0.38, TreeKind.Shrub);
  const { solids, garden } = zhuozhengSolids(world);
  world.trees = garden ? clearOfGardenSolids(trees, solids, (x, y) => inRing(x, y, garden)) : trees;
  const lanes = ribbonEdges(walk.flat(), 0.84);
  const there = pairs(lanes.left), back = pairs(lanes.right).reverse();
  const southBank = to(bridge, -18.5, 82);
  const towerJunction = from(islands, ...towerView[0]);
  const viaTower = borrow ? combine(islands.slice(0, towerJunction + 1), towerView, reverse(towerView), islands.slice(towerJunction)) : islands;
  // Out to 荷风四面亭, over its bridge and up 柳阴路曲, and back (ISSUES B223).
  const liuyinAt = from(viaTower, ...liuyin[0]);
  const islandsTour = names.has('柳阴路曲') && liuyinAt >= 0 ? combine(viaTower.slice(0, liuyinAt + 1), liuyin.slice(1), reverse(liuyin).slice(1), viaTower.slice(liuyinAt + 1)) : viaTower;
  const halfNorth = north.slice(from(north, -55.5, 139.5));
  const westStop = from(west, -68, 118);
  const westLoop = hasWest
    ? combine(west.slice(0, westStop + 1), fanApproach, fanWalk, reverse(fanWalk), hatWalk, reverse(hatWalk),
      reverse(fanApproach), westHall, throughGate)
    : combine(west.slice(0, westStop + 1), westHall, reverse(westHall), west.slice(westStop));
  const westViews: [number, number, number, number][] = [[-73, 95, -66, 97], [-83, 113, -79, 109]];
  if (hasWest) westViews.push([-62.38, 116.48, -49.25, 111], [-66.65, 119.15, -51.5, 119.7], [-51.5, 119.7, -62.4, 116.5]);
  else westViews.push([-60.5, 131, -55, 133]);
  if (summerHall) westViews.push(summerHall.view);
  if (winterHall) westViews.push(winterHall.view);
  const eastFromGate = reverse(east);
  const eastBranch = from(eastFromGate, 34, 73), southBranch = from(eastFromGate, 65, 43);
  const eastLoop = spliceHall(spliceHall(combine(eastFromGate.slice(0, eastBranch + 1), eastIsland,
    eastFromGate.slice(eastBranch, southBranch + 1), reverse(eastSouth), eastFromGate.slice(from(eastFromGate, 95, 55))), riceHall), orchidHall);
  const innerGate = WALK.findIndex(([u, w]) => u === 11.93 && w === 63.75);
  const pauseAt = (path: Point[], u: number, w: number, x: number, y: number) => {
    const [px, py] = at(u, w);
    return { leg: path.findIndex(([a, b]) => Math.hypot(a - px, b - py) < 0.01), lookAt: at(x, y) };
  };
  const tour = (path: Point[], views: [number, number, number, number][], towerStop = false) => {
    const pauses = views.map((v) => pauseAt(path, ...v));
    if (towerStop && borrow) {
      const [x, y] = at(...towerView[towerView.length - 1]);
      pauses.push({ leg: path.findIndex(([a, b]) => Math.hypot(a - x, b - y) < 0.01), lookAt: [tower[0], tower[1]] });
    }
    return { path, pauses: pauses.filter(({ leg }) => leg >= 0) };
  };
  const through = (path: Point[]) => path.map(([u, w]) => at(u, w));
  const returnToGate = [...back, at(2.6, -1.3)];
  const spots = Array.from({ length: 5 }, (_, i) => at(-0.42 - i * 0.85, -1.3));
  const queue: QueueLine = {
    spots, x: ox, y: oy, ux: -ux, uy: -uy,
    face: Math.atan2(-uy, -ux),
    inside: [],
    schedule: (minutes) => {
      const h = (((minutes % 1440) + 1440) % 1440) / 60;
      const moving = h >= 8 && h < 16.5;
      return { want: moving ? 5 : 0, moving };
    },
    visit: {
      limit: 24, radius: 195,
      itineraries: [
        tour(combine(there.slice(1), [walk.at(-1)!], returnToGate), [[7.5, 93.5, 5, 100]]),
        tour(combine(there.slice(1), through(combine(centreWalk, reverse(bridge), southBank, islandsTour, reverse(islands), reverse(southBank))), returnToGate),
          [[-27.5, 89, -30.9, 93.35], [12.5, 112, 11, 109], ...(centreHall ? [centreHall.view] : [])], true),
        tour(combine(there.slice(1), through(combine(southBank, islands, reverse(north), westLoop, halfNorth, reverse(islands), reverse(southBank))), returnToGate),
          westViews),
        tour(combine(there.slice(1, innerGate + 1), through(combine(eastLoop, reverse(islands), reverse(southBank))), returnToGate),
          [[99, 76, 96, 71], [68, 95, 67, 102], [86, 27, 83, 20], ...(riceHall ? [riceHall.view] : []), ...(orchidHall ? [orchidHall.view] : [])]),
      ],
    },
  };
  const replaced = new Set<number>();
  const open = new Set<number>();
  const walls: number[] = [];
  world.buildings.forEach((building, i) => {
    // The garden's pavilions without a name are drawn by Blender too, under 园内<index> (ISSUES B218).
    const name = world.names[building.n ?? -1] ?? '', generic = `园内${i}`;
    if (!name && names.has(generic)) {
      replaced.add(i);
      if (Object.hasOwn(structures, generic)) open.add(i);
      return;
    }
    if (!names.has(name)) return;
    const dx = building.p[0] - ox, dy = building.p[1] - oy, u = dx * ux + dy * uy, w = dy * ux - dx * uy;
    if (u > -110 && u < 130 && w > 13 && w < 146) {
      replaced.add(i);
      if (Object.hasOwn(structures, name)) open.add(i);
    }
  });
  // 东段沿街墙 (strip 东北街 478–559, landmarks.md 拙政园 5): from the ticket office to the garden's east gatehouse the
  // street front is the garden's long white wall (scenicGates.ts zhuozheng), not a row of houses: the filled-in houses
  // there and the generic pavilion in the wall's line (34) go, shops and all, and trees stand behind the wall instead.
  world.buildings.forEach((building, i) => {
    if (world.names[building.n ?? -1] || !zhuozhengGateModel()) return;
    const k = building.p.length / 2;
    let cx = 0, cy = 0;
    for (let j = 0; j < building.p.length; j += 2) { cx += building.p[j] / k; cy += building.p[j + 1] / k; }
    const dx = cx - ox, dy = cy - oy, u = dx * ux + dy * uy, w = dy * ux - dx * uy;
    if (u > EAST_WALL[0] && u < EAST_WALL[1] + 4 && w > -2 && w < 16) {
      replaced.add(i);
      open.add(i);
      delete building.fr;
    }
  });
  const pads: { ring: number[]; y: number }[] = [];
  const floors: typeof pads = [];
  const landings: Platform[] = [];
  const rooms: { ring: number[]; ceiling: number }[] = [];
  for (const [name, spec] of Object.entries(structures)) {
    if (!names.has(ownerOf(name)) || name === '笠亭踏步' && !hasWest) continue;
    if (spec.room && spec.ceiling !== undefined) rooms.push({ ring: spec.room.flatMap(([u, w]) => at(u, w)), ceiling: spec.ceiling });
    const outline = spec.ring.map(([u, w]) => at(u, w));
    if (spec.ramp) {
      // Along its axis from one end's height to the other's, its half length and width out to the outline.
      const [a, b] = [at(spec.ramp[0], spec.ramp[1]), at(spec.ramp[2], spec.ramp[3])];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      const hl = Math.max(...outline.map(([px, py]) => Math.abs((px - cx) * dx + (py - cy) * dy))) + 0.001;
      const hw = Math.max(...outline.map(([px, py]) => Math.abs((py - cy) * dx - (px - cx) * dy))) + 0.001;
      const grade = (spec.ramp[5] - spec.ramp[4]) / length, middle = (spec.ramp[4] + spec.ramp[5]) / 2;
      landings.push({ cx, cy, ux: dx, uy: dy, hl, hw, h0: middle - grade * hl, h1: middle + grade * hl, outline });
    } else if (spec.landing) {
      const xs = outline.map(([x]) => x), ys = outline.map(([, y]) => y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
      landings.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ux: 1, uy: 0,
        hl: (x1 - x0) / 2, hw: (y1 - y0) / 2, h0: spec.y, h1: spec.y, outline });
    } else floors.push({ ring: outline.flat(), y: spec.y });
    for (const [u, w, U, W, h] of spec.walls) walls.push(...at(u, w), ...at(U, W), h);
  }
  const pave = (path: Point[], width: number) => {
    const edge = ribbonEdges(path.flat(), width);
    pads.push({ ring: [...edge.left, ...reverse(pairs(edge.right)).flat()], y: WALK_PAVING_Y });
  };
  pave(ground[0], 1.9);
  let ponds: Terrain | null = null;
  return {
    pads, floors, landings, queue, replaced, open, walls,
    glass: () => hallInstance(model, g.f),
    ceilingAt: (x: number, y: number) => rooms.find(({ ring }) => inRing(x, y, ring))?.ceiling,
    connect(terrain: Terrain) {
      ponds = terrain;
      // Lay stone where paths are missing. The original paving and bridge decks carry the rest. Each run reaches 0.7 m
      // on under the paving at both ends, so it meets it rather than stopping short on the grass (zz q49 q50, ISSUES B216);
      // its ends are kept for the unstuck check (zhuozhengPadEnds).
      const paved = (x: number, y: number) => terrain.inWater(x, y) || terrain.deckAt(x, y) || terrain.platformAt(x, y) !== null || terrain.roadSurfaceAt(x, y) >= 0.065;
      const lay = (run: Point[], first: boolean, last: boolean) => {
        const stretch = (p: Point, q: Point): Point => {
          const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
          return [p[0] + (p[0] - q[0]) / L * 0.7, p[1] + (p[1] - q[1]) / L * 0.7];
        };
        const path = [...run];
        if (!first) path[0] = stretch(path[0], path[1]);
        if (!last) path[path.length - 1] = stretch(path[path.length - 1], path[path.length - 2]);
        for (const [end, open] of [[path[0], first], [path[path.length - 1], last]] as [Point, boolean][]) {
          zhuozhengPadEnds.total++;
          if (!open && !paved(...end)) zhuozhengPadEnds.loose.push(end);
        }
        pave(path, 1.35);
      };
      Object.assign(zhuozhengPadEnds, { total: 0, loose: [] });
      for (const path of ground.slice(1)) {
        let missing: Point[] = [];
        let first = false;
        for (let k = 1; k < path.length; k++) {
          const a = path[k - 1], b = path[k], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const count = Math.max(1, Math.ceil(length / 1.4));
          let from = a;
          for (let i = 1; i <= count; i++) {
            const end: Point = [a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count];
            const x = (from[0] + end[0]) / 2, y = (from[1] + end[1]) / 2;
            if (!paved(x, y)) {
              if (!missing.length) { missing.push(from); first = k === 1 && i === 1; }
              missing.push(end);
            } else if (missing.length) {
              lay(missing, first, false);
              missing = [];
            }
            from = end;
          }
        }
        if (missing.length) lay(missing, first, true);
      }
    },
    addTo(chunkAt: (x: number, y: number) => MeshBuilder) {
      pads.forEach(({ ring, y }, i) => {
        const texture = i ? undefined : { kind: Facade.Paving, seed: 31, scale: 1 };
        addFlatPolygon(chunkAt(ring[0], ring[1]), ring, undefined, y, i ? gardenPath : paving, texture);
      });
      for (const { name, pos, uv, color } of model) {
        if (name.endsWith('|bluePane') || name.endsWith('|clearPane') || name.endsWith('|pebble')) continue;
        const centre = at(pos[0], -pos[2]);
        const builder = chunkAt(...centre);
        // The roofs in the town's tiles, the hall windows in the garden halls' lattice (gardenRoofs.ts, ISSUES B220).
        const roof = name.endsWith('|roof'), lattice = name.endsWith('|lattice') && !!uv;
        for (let i = 0; i + 8 < pos.length; i += 9) {
          const a = P(g.f, pos[i], -pos[i + 2], pos[i + 1]);
          const b = P(g.f, pos[i + 3], -pos[i + 5], pos[i + 4]);
          const c = P(g.f, pos[i + 6], -pos[i + 8], pos[i + 7]);
          if (roof) {
            const surface = roofSurface(a, b, c, 3);
            builder.tri(a, b, c, surface ? ROOF_TINT : color, undefined, surface);
          } else if (lattice) builder.tri(a, b, c, ROOF_TINT, undefined, latticeSurface(uv!, i / 3 * 2, 41));
          else builder.tri(a, b, c, color);
        }
      }
      if (ponds) {
        let seed = 61409;
        const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        // Open water remains between clusters so the bridges and pavilions still reflect in the pond. The last is the lotus
        // pond in front of 芙蓉榭 (zz_ylj_02; ISSUES B218).
        for (const [u, w, reach] of [[-21, 103, 7], [-28, 115, 7], [-2, 103, 9], [13, 99, 7], [11, 120, 5], [75, 45, 5], [60, 68, 7], [-69, 109, 4], [92.5, 36, 3.5]]) {
          for (let i = 0; i < 52; i++) {
            const phi = rand() * Math.PI * 2, d = reach * Math.sqrt(rand());
            const [x, y] = at(u + Math.cos(phi) * d, w + Math.sin(phi) * d);
            if (!ponds.isOpenWater(x, y)) continue;
            const size = 0.20 + rand() * 0.18, elevation = WATER_LEVEL + 0.04 + rand() * 0.12;
            const builder = chunkAt(x, y), center = v3(x, y, elevation + 0.035);
            const leaf = lotusLeaf[i % lotusLeaf.length];
            for (let k = 0; k < 7; k++) {
              const a = phi + k * 0.81, b = a + 0.81;
              builder.tri(center, v3(x + Math.cos(a) * size, y + Math.sin(a) * size, elevation),
                v3(x + Math.cos(b) * size, y + Math.sin(b) * size, elevation), leaf);
            }
            if (i % 6 !== 0) continue;
            const h = elevation + 0.22 + rand() * 0.22, flower = v3(x, y, h);
            builder.tri(v3(x - 0.013, y, elevation), v3(x + 0.013, y, elevation), flower, leaf);
            for (let k = 0; k < 9; k++) {
              const a = phi + k * Math.PI * 2 / 9, b = a + 0.57;
              builder.tri(flower, v3(x + Math.cos(a) * 0.14, y + Math.sin(a) * 0.14, h + 0.08),
                v3(x + Math.cos(b) * 0.1, y + Math.sin(b) * 0.1, h + 0.14), lotusPetal[k % lotusPetal.length]);
            }
          }
        }
        // 芙蓉榭's lotus (zz_ylj_02, landmarks.md 拙政园 9; ISSUES B220): before it, a bed of standing lotus, the leaves
        // held up on their stalks as shallow cups, some taller than the rest, pink flowers among them; the floating pads
        // above were too low and too few to read from the bank (both judges: no lotus in front of it).
        let lotusSeed = 90127;
        const lr = () => ((lotusSeed = (Math.imul(lotusSeed, 1664525) + 1013904223) >>> 0) / 4294967296);
        for (let i = 0; i < 150; i++) {
          const [x, y] = at(94 + lr() * 7, 33.4 + lr() * 4.2);
          if (!ponds.isOpenWater(x, y)) continue;
          const builder = chunkAt(x, y), leaf = lotusLeaf[i % lotusLeaf.length];
          const tall = WATER_LEVEL + 0.25 + lr() * lr() * 0.75, size = 0.24 + lr() * 0.2, turn = lr() * Math.PI * 2;
          const lean = (lr() - 0.5) * 0.12, cx = x + Math.cos(turn) * lean, cy = y + Math.sin(turn) * lean;
          builder.tri(v3(x - 0.012, y, WATER_LEVEL), v3(x + 0.012, y, WATER_LEVEL), v3(cx, cy, tall), leaf);
          builder.tri(v3(x, y - 0.012, WATER_LEVEL), v3(x, y + 0.012, WATER_LEVEL), v3(cx, cy, tall), leaf);
          const centre = v3(cx, cy, tall - 0.03);
          for (let k = 0; k < 9; k++) {
            const a = turn + k * Math.PI * 2 / 9, b = a + Math.PI * 2 / 9, tilt = Math.cos(a - turn) * 0.07;
            builder.tri(centre, v3(cx + Math.cos(a) * size, cy + Math.sin(a) * size, tall + 0.06 + tilt),
              v3(cx + Math.cos(b) * size, cy + Math.sin(b) * size, tall + 0.06 + Math.cos(b - turn) * 0.07), leaf);
          }
          if (i % 4 !== 0) continue;
          const h = tall + 0.15 + lr() * 0.3, fx = x + (lr() - 0.5) * 0.3, fy = y + (lr() - 0.5) * 0.3, flower = v3(fx, fy, h);
          builder.tri(v3(fx - 0.01, fy, WATER_LEVEL), v3(fx + 0.01, fy, WATER_LEVEL), flower, leaf);
          for (let k = 0; k < 8; k++) {
            const a = k * Math.PI / 4, b = a + 0.6;
            builder.tri(flower, v3(fx + Math.cos(a) * 0.1, fy + Math.sin(a) * 0.1, h + 0.13),
              v3(fx + Math.cos(b) * 0.06, fy + Math.sin(b) * 0.06, h + 0.18), lotusPetal[k % lotusPetal.length]);
          }
        }
      }
    },
  };
}
