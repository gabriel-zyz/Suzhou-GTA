import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three';
import { shizilinGardenModel, shizilinRockeryModel } from './beisiModel';
import { Facade } from './facadeAtlas';
import { inRing } from './junctionFills';
import { P, type Frame } from './landmarkGates';
import { limestoneReliefMaterial } from './landmarks';
import { addFlatPolygon, releaseAfterUpload, ribbonEdges, type MeshBuilder } from './meshBuilder';
import { SCENIC, scenicGatesOf, type QueueLine } from './scenicGates';
import type { Platform } from './stationLayout';
import { ROCKERY_STRIDE, TREE_STRIDE, TreeKind, type WorldData } from './types';
import layout from './shizilinLayout.json';
import surfaces from './shizilinSurfaces.json';
import garden from './shizilinGarden.json';
import gardenSurfaces from './shizilinGardenSurfaces.json';

type Point = [number, number];

const floor = layout.caveFloor;
const paving = new Color('#b7afa0');

const reverse = (path: Point[]) => [...path].reverse();

function route(...sections: Point[][]): Point[] {
  const path: Point[] = [];
  for (const section of sections) for (const point of section) {
    const last = path.at(-1);
    if (!last || Math.hypot(last[0] - point[0], last[1] - point[1]) > 0.005) path.push(point);
  }
  return path;
}

function local(f: Frame, x: number, y: number): Point {
  const dx = x - f.ox, dy = y - f.oy;
  return [dx * f.ux + dy * f.uy, dy * f.ux - dx * f.uy];
}

export function shizilinVisit(world: WorldData) {
  const gate = scenicGatesOf(world).find(({ kind }) => kind === SCENIC.SHIZILIN);
  const model = shizilinRockeryModel();
  if (!gate || !model?.length) return null;
  const { f } = gate;
  const at = ([u, w]: readonly number[]): Point => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
  const entrance = layout.entrance.map(at), pond = layout.pond.map(at), tunnel = layout.tunnel.map(at);
  const upper = layout.upper.map(at), back = layout.return.map(at);
  const home = [...entrance].reverse();
  const pondLoop = [...entrance, ...pond, ...tunnel, ...back, ...home.slice(1)];
  // The ascent starts at the fork in the lower path. Both itineraries share the cave exit.
  const upperLoop = [...entrance, ...pond.slice(0, 1), ...upper, ...pond.slice(5), ...tunnel, ...back, ...home.slice(1)];

  const hallsModel = shizilinGardenModel();
  const full = !!hallsModel?.length;
  const east = garden.east.map(at), west = garden.west.map(at), south = garden.south.map(at);
  const lake = garden.lake.map(at), boat = garden.boat.map(at), exit = garden.exit.map(at);
  const annex = garden.caveApproach.map(at), branch = garden.branch.map(at), branchExit = garden.branchReturn.map(at);
  const halls = garden.halls.map(at), cypress = garden.cypress.map(at);
  const lotus = garden.lotus.map(at), gallery = garden.gallery.map(at);
  const open = new Set<number>();
  const names = new Set([...garden.buildings.map(({ name }) => name), '五松园']);
  const buildingRings: number[][] = [];
  if (full) world.buildings.forEach((building, i) => {
    if (!names.has(world.names[building.n ?? -1])) return;
    const [u, w] = local(f, building.p[0], building.p[1]);
    if (u < 18 || u > 71 || w < 6 || w > 76) return;
    open.add(i);
    buildingRings.push(building.p);
  });

  const pads: { ring: number[]; y: number }[] = [];
  const pave = (path: Point[], width: number, y: number) => {
    const { left, right } = ribbonEdges(path.flat(), width);
    const ring = [...left];
    for (let i = right.length - 2; i >= 0; i -= 2) ring.push(right[i], right[i + 1]);
    pads.push({ ring, y });
  };
  pave([...entrance.slice(1), ...pond, tunnel[0]], 1.55, 0.09);
  pave([tunnel.at(-1)!, ...back], 1.55, 0.09);
  // Blender supplies the cave's flagstones. This backing closes their shallow mortar seams.
  pave(tunnel, 2.15, floor);

  if (full) {
    const bankPaths = [east, west, south, lake, boat, exit.slice(0, -1), annex, branchExit, halls, cypress, lotus, gallery];
    // Some branches double back into a hall or onto the boat. Pave each leg independently at those turns.
    for (const path of bankPaths) {
      for (let i = 1; i < path.length; i++) pave([path[i - 1], path[i]], 1.62, 0.09);
    }
    pave(branch, 2.03, floor);
  }
  const allPlatforms = full ? [...surfaces.platforms, ...gardenSurfaces.platforms] : surfaces.platforms;
  const floors: (Platform & { outline: Point[] })[] = allPlatforms.map(({ ring, a, b, h0, h1 }) => {
    const outline = ring.map(at);
    const [x, y] = at(a), [X, Y] = at(b);
    const length = Math.hypot(X - x, Y - y), ux = (X - x) / length, uy = (Y - y) / length;
    const cx = (x + X) / 2, cy = (y + Y) / 2;
    const hl = Math.max(...outline.map(([px, py]) => Math.abs((px - cx) * ux + (py - cy) * uy)));
    const hw = Math.max(...outline.map(([px, py]) => Math.abs((py - cy) * ux - (px - cx) * uy)));
    const grade = (h1 - h0) / length;
    const middle = (h0 + h1) / 2;
    return { cx, cy, ux, uy, hl: hl + 0.001, hw: hw + 0.001, h0: middle - grade * (hl + 0.001), h1: middle + grade * (hl + 0.001), outline };
  });
  const localWalls = full ? [...surfaces.walls, ...gardenSurfaces.walls] : surfaces.walls;
  const localRoofs = full ? [...surfaces.roofs, ...gardenSurfaces.roofs] : surfaces.roofs;
  const walls = localWalls.flatMap(([u, w, U, W, top]) => [...at([u, w]), ...at([U, W]), top]);
  const roofs = localRoofs.map(({ ring, h }) => ({ ring: ring.flatMap(at), h }));

  // Replace the map's solid proxy rocks exactly where the new model and approaches occupy their footprint.
  const inRockery = (x: number, y: number) => {
    const [u, w] = local(f, x, y);
    return u > 24 && u < 45 && w > 16.5 && w < 39
      || full && u > 48.5 && u < 51.6 && w > 20.5 && w < 25.5;
  };
  const rocks = world.rockeries ?? [];
  world.rockeries = [];
  for (let i = 0; i + ROCKERY_STRIDE <= rocks.length; i += ROCKERY_STRIDE) {
    const x = rocks[i], y = rocks[i + 1];
    if (inRockery(x, y) || pads.some(({ ring }) => inRing(x, y, ring))) continue;
    world.rockeries.push(...rocks.slice(i, i + ROCKERY_STRIDE));
  }
  const walkRings = [...pads.map(({ ring }) => ring), ...floors.map(({ outline }) => outline.flat())];
  const onWalk = (x: number, y: number) => walkRings.some((ring) => inRing(x, y, ring));
  const oldTrees = world.trees;
  world.trees = [];
  for (let i = 0; i + TREE_STRIDE <= oldTrees.length; i += TREE_STRIDE) {
    const [x, y] = oldTrees.slice(i, i + 2);
    const [u, w] = local(f, x, y);
    if (onWalk(x, y) || buildingRings.some((ring) => inRing(x, y, ring))
      || (u > 30 && u < 44.4 && w > 24 && w < 31.2)
      || (full && u > 31 && u < 41 && w > 35 && w < 43)) continue;
    world.trees.push(...oldTrees.slice(i, i + TREE_STRIDE));
  }
  if (full) {
    // Five Pines courtyard: the lane between the two gallery posts leads to the street gate.
    for (const [u, w, scale] of [[61.4, 45.8, 0.82], [62.75, 44.85, 0.88], [64.45, 45.8, 0.96], [66.5, 45.1, 0.86], [64.1, 40.2, 0.9]]) {
      world.trees.push(...at([u, w]), scale, TreeKind.Pine);
    }
  }

  const pause = (path: Point[], where: Point, lookAt: Point) => ({ leg: path.indexOf(where), lookAt });
  const throughHalls = route(halls.slice(0, -1), cypress, halls.slice(-1),
    east.slice(5, 7), lotus, reverse(lotus).slice(1), east.slice(7, 8));
  const climb = route(entrance, pond.slice(0, 1), upper, pond.slice(5, 7));
  const finish = route(east.slice(0, 8), exit);
  const arriveAtLake = route(east.slice(0, 9), lake);
  const boatLeg = east.findIndex(([x, y]) => Math.hypot(x - boat[0][0], y - boat[0][1]) < .005);
  const galleryLeg = east.findIndex(([x, y]) => Math.hypot(x - gallery[0][0], y - gallery[0][1]) < .005);
  const stoneBoat = route(east.slice(8, boatLeg + 1), boat, reverse(boat).slice(1),
    east.slice(boatLeg + 1, galleryLeg + 1), gallery, reverse(gallery).slice(1),
    east.slice(galleryLeg + 1), west.slice(1));
  const hallTour = route(entrance, throughHalls, exit);
  const rockTour = route(entrance, reverse(back), reverse(tunnel), reverse(pond.slice(6)), finish);
  const westTour = route(climb, east.slice(0, 9), stoneBoat, south, pond.slice(0, 7), finish);
  const islandTour = route(entrance, pond.slice(0, 9), annex, branch, branchExit, reverse(back).slice(0, 1),
    pond.slice(0, 7), arriveAtLake, reverse(east.slice(8)).slice(0, -1), exit);
  const queue: QueueLine = {
    x: f.ox, y: f.oy, ux: -f.ux, uy: -f.uy, face: Math.atan2(-f.uy, -f.ux),
    spots: [at([-0.42, -1.45]), at([-0.42, -2.15]), at([-0.42, -2.85])],
    inside: [],
    schedule(minutes) {
      const hour = (minutes % 1440) / 60;
      const moving = hour >= 8 && hour < 16.5;
      return { want: moving ? 3 : 0, moving };
    },
    visit: {
      limit: full ? 18 : 10, radius: full ? 132 : 108,
      itineraries: full ? [
        { path: hallTour, pauses: [pause(hallTour, halls[7], at([33, 16])), pause(hallTour, cypress[3], at([49, 23])), pause(hallTour, lotus[2], at([50, 39]))] },
        { path: rockTour, pauses: [pause(rockTour, tunnel[2], at([36.55, 28.55]))] },
        { path: westTour, pauses: [pause(westTour, boat.at(-1)!, at([49, 59])), pause(westTour, gallery[2], at([51, 65])), pause(westTour, west[12], at([48, 53]))] },
        { path: islandTour, pauses: [pause(islandTour, branch[3], at([35, 39])), pause(islandTour, lake[7], at([55, 60]))] },
      ] : [
        { path: pondLoop, pauses: [pause(pondLoop, pond[8], at([43.4, 39.5]))] },
        { path: upperLoop, pauses: [pause(upperLoop, upper[4], at([42, 36]))] },
      ],
    },
  };
  return {
    pads, floors, walls, queue, open, originalRocks: rocks,
    bankClear: (x: number, y: number, r: number) =>
      [[x, y], [x + r, y], [x - r, y], [x, y + r], [x, y - r]].every(([a, b]) => !onWalk(a, b)),
    rockery() {
      const outcrops = model.filter(({ name }) => name.startsWith('limestone-'));
      const flagstones = model.filter(({ name }) => !name.startsWith('limestone-'));
      const rockSize = outcrops.reduce((n, part) => n + part.pos.length, 0);
      const size = flagstones.reduce((n, part) => n + part.pos.length, rockSize);
      const positions = new Float32Array(size), normals = new Float32Array(size), colors = new Float32Array(size);
      let offset = 0;
      for (const part of [...outcrops, ...flagstones]) {
        const inputNormals = part.normals!;
        for (let i = 0; i < part.pos.length; i += 3) {
          const [x, y] = at([part.pos[i], -part.pos[i + 2]]);
          positions.set([x, part.pos[i + 1], -y], offset);
          const u = inputNormals[i], w = -inputNormals[i + 2];
          normals.set([f.ux * u - f.uy * w, inputNormals[i + 1], -f.uy * u - f.ux * w], offset);
          colors.set([part.color.r, part.color.g, part.color.b], offset);
          offset += 3;
        }
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(positions, 3));
      geo.setAttribute('normal', new BufferAttribute(normals, 3));
      geo.setAttribute('color', new BufferAttribute(colors, 3));
      geo.addGroup(0, rockSize / 3, 0);
      geo.addGroup(rockSize / 3, (size - rockSize) / 3, 1);
      geo.computeBoundingSphere();
      const mesh = new Mesh(releaseAfterUpload(geo), [limestoneReliefMaterial(false, true), limestoneReliefMaterial(false)]);
      mesh.name = 'shizilin-rockery';
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    },
    ceilingAt: (x: number, y: number) => roofs.find(({ ring }) => inRing(x, y, ring))?.h,
    addTo(chunkAt: (x: number, y: number) => MeshBuilder) {
      for (const part of hallsModel ?? []) {
        const { pos, color } = part;
        for (let i = 0; i + 8 < pos.length; i += 9) {
          const a = P(f, pos[i], -pos[i + 2], pos[i + 1]);
          const b = P(f, pos[i + 3], -pos[i + 5], pos[i + 4]);
          const c = P(f, pos[i + 6], -pos[i + 8], pos[i + 7]);
          chunkAt(a.x, -a.z).tri(a, b, c, color);
        }
      }
      for (const { ring, y } of pads) {
        addFlatPolygon(chunkAt(ring[0], ring[1]), ring, undefined, y === floor ? y - 0.009 : y, paving, { kind: Facade.Paving, seed: 72, scale: 1 });
      }
    },
  };
}
