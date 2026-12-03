import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial } from 'three';
import { zhuozhengGardenModel } from './beisiModel';
import { Facade } from './facadeAtlas';
import { addFlatPolygon, ribbonEdges, v3, type MeshBuilder } from './meshBuilder';
import { scenicGatesOf, SCENIC, type QueueLine } from './scenicGates';
import { SegmentGrid } from './segmentGrid';
import { WATER_LEVEL, type Terrain } from './terrain';
import { TREE_STRIDE, type WorldData } from './types';
import { bridge, east, eastIsland, eastSouth, islands, north, west, westHall } from './zhuozhengRoutes';
import { inRing } from './junctionFills';
import { P } from './landmarkGates';
import type { Platform } from './stationLayout';
import exportedStructures from './zhuozhengStructures.json';
import westGarden from './zhuozhengWest.json';

type Point = [number, number];
type GardenStructure = {
  ring: number[][]; y: number; walls: number[][]; landing?: boolean; ceiling?: number; room?: number[][]; entries?: number[][][];
};
const structures: Record<string, GardenStructure> = exportedStructures;

function hallInstance(parts: ReturnType<typeof zhuozhengGardenModel>, frame: Parameters<typeof P>[0]): Group {
  const group = new Group();
  group.name = 'zhuozheng-hall-glass';
  const clear = new MeshLambertMaterial({ color: '#c5d4ca', transparent: true, opacity: 0.17, depthWrite: false, side: DoubleSide });
  const blue = new MeshLambertMaterial({ color: '#5686dc', transparent: true, opacity: 0.38, depthWrite: false, side: DoubleSide });
  for (const part of parts ?? []) {
    const tint = part.name.endsWith('|bluePane') ? blue : part.name.endsWith('|clearPane') ? clear : null;
    if (!tint) continue;
    const vertices = new Float32Array(part.pos.length);
    for (let i = 0; i < vertices.length; i += 3) {
      const { x, y, z } = P(frame, part.pos[i], -part.pos[i + 2], part.pos[i + 1]);
      vertices.set([x, y, z], i);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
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

/** Shared extent of the layered West Garden shore. Coordinates follow the historic gate's frame. */
export function zhuozhengLedgeBank(world: WorldData): ((x: number, y: number) => boolean) | undefined {
  const frame = scenicGatesOf(world).find((gate) => gate.kind === SCENIC.ZHUOZHENG)?.f;
  const garden = world.green.find((g) => world.names[g.n ?? -1] === '拙政园')?.p;
  if (!frame || !garden) return undefined;
  const { ox, oy, ux, uy } = frame;
  return (x, y) => {
    const dx = x - ox, dy = y - oy, u = ux * dx + uy * dy, w = ux * dy - uy * dx;
    return u > -84 && u < -43 && w > 96 && w < 134 && inRing(x, y, garden);
  };
}

/** The public garden walks, in the existing walls and ponds of the compact map. */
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
  const summerHall = hall('卅六鸳鸯馆', 0, [[-53.05, 98.45], [-58, 98.5]], [-66.91, 95.90], [-66.2, 110]);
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
  const allPaths = [bridge, islands, north, west, westHall, east, eastIsland, eastSouth,
    ...(borrow ? [towerView] : []), ...(hasWest ? [westConnector, fanApproach, fanWalk, hatWalk] : []), ...hallPaths];
  const ground = [[at(0, 0), ...walk.slice(1)], ...allPaths.map((path) => path.map(([u, w]) => at(u, w)))];
  const occupied = Object.entries(structures).filter(([name, spec]) => names.has(name) && (spec.room || hasWest && westFeatures.includes(name)))
    .map(([, spec]) => spec.ring.flatMap(([u, w]) => at(u, w)));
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
  world.trees = trees;
  const lanes = ribbonEdges(walk.flat(), 0.84);
  const there = pairs(lanes.left), back = pairs(lanes.right).reverse();
  const southBank = to(bridge, -18.5, 82);
  const towerJunction = from(islands, ...towerView[0]);
  const islandsTour = borrow ? combine(islands.slice(0, towerJunction + 1), towerView, reverse(towerView), islands.slice(towerJunction)) : islands;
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
    const name = world.names[building.n ?? -1];
    if (!names.has(name)) return;
    const dx = building.p[0] - ox, dy = building.p[1] - oy, u = dx * ux + dy * uy, w = dy * ux - dx * uy;
    if (u > -110 && u < 130 && w > 13 && w < 146) {
      replaced.add(i);
      if (Object.hasOwn(structures, name)) open.add(i);
    }
  });
  const pads: { ring: number[]; y: number }[] = [];
  const floors: typeof pads = [];
  const landings: Platform[] = [];
  const rooms: { ring: number[]; ceiling: number }[] = [];
  for (const [name, spec] of Object.entries(structures)) {
    if (!names.has(name) && !(hasWest && name === '笠亭踏步') && !(name === '卅六鸳鸯馆西台' && names.has('卅六鸳鸯馆'))) continue;
    if (spec.room && spec.ceiling !== undefined) rooms.push({ ring: spec.room.flatMap(([u, w]) => at(u, w)), ceiling: spec.ceiling });
    const outline = spec.ring.map(([u, w]) => at(u, w));
    if (spec.landing) {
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
      // Lay stone where paths are missing. The original paving and bridge decks carry the rest.
      for (const path of ground.slice(1)) {
        let missing: Point[] = [];
        for (let k = 1; k < path.length; k++) {
          const a = path[k - 1], b = path[k], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const count = Math.max(1, Math.ceil(length / 1.4));
          let from = a;
          for (let i = 1; i <= count; i++) {
            const end: Point = [a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count];
            const x = (from[0] + end[0]) / 2, y = (from[1] + end[1]) / 2;
            if (!terrain.inWater(x, y) && !terrain.deckAt(x, y) && terrain.platformAt(x, y) === null && terrain.roadSurfaceAt(x, y) < 0.065) {
              if (!missing.length) missing.push(from);
              missing.push(end);
            } else if (missing.length) {
              pave(missing, 1.35);
              missing = [];
            }
            from = end;
          }
        }
        if (missing.length) pave(missing, 1.35);
      }
    },
    addTo(chunkAt: (x: number, y: number) => MeshBuilder) {
      pads.forEach(({ ring, y }, i) => {
        const texture = i ? undefined : { kind: Facade.Paving, seed: 31, scale: 1 };
        addFlatPolygon(chunkAt(ring[0], ring[1]), ring, undefined, y, i ? gardenPath : paving, texture);
      });
      for (const { name, pos, color } of model) {
        if (name.endsWith('|bluePane') || name.endsWith('|clearPane')) continue;
        const centre = at(pos[0], -pos[2]);
        const builder = chunkAt(...centre);
        for (let i = 0; i + 8 < pos.length; i += 9) {
          const a = P(g.f, pos[i], -pos[i + 2], pos[i + 1]);
          const b = P(g.f, pos[i + 3], -pos[i + 5], pos[i + 4]);
          const c = P(g.f, pos[i + 6], -pos[i + 8], pos[i + 7]);
          builder.tri(a, b, c, color);
        }
      }
      if (ponds) {
        let seed = 61409;
        const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        // Open water remains between clusters so the bridges and pavilions still reflect in the pond.
        for (const [u, w, reach] of [[-21, 103, 7], [-28, 115, 7], [-2, 103, 9], [13, 99, 7], [11, 120, 5], [75, 45, 5], [60, 68, 7], [-69, 109, 4]]) {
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
      }
    },
  };
}
