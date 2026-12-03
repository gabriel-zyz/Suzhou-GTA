import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three';
import { shizilinRockeryModel } from './beisiModel';
import { Facade } from './facadeAtlas';
import { inRing } from './junctionFills';
import { limestoneReliefMaterial } from './landmarks';
import { addFlatPolygon, releaseAfterUpload, ribbonEdges, type MeshBuilder } from './meshBuilder';
import { SCENIC, scenicGatesOf, type QueueLine } from './scenicGates';
import type { Platform } from './stationLayout';
import { ROCKERY_STRIDE, TREE_STRIDE, type WorldData } from './types';
import layout from './shizilinLayout.json';
import surfaces from './shizilinSurfaces.json';

type Point = [number, number];

const floor = layout.caveFloor;
const paving = new Color('#b7afa0');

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

  const floors: (Platform & { outline: Point[] })[] = surfaces.platforms.map(({ ring, a, b, h0, h1 }) => {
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
  const walls = surfaces.walls.flatMap(([u, w, U, W, top]) => [...at([u, w]), ...at([U, W]), top]);
  const roofs = surfaces.roofs.map(({ ring, h }) => ({ ring: ring.flatMap(at), h }));

  // Replace the map's solid proxy rocks exactly where the new model and approaches occupy their footprint.
  const inRockery = (x: number, y: number) => {
    const dx = x - f.ox, dy = y - f.oy, u = dx * f.ux + dy * f.uy, w = dy * f.ux - dx * f.uy;
    return u > 24 && u < 45 && w > 16.5 && w < 39;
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
    const dx = x - f.ox, dy = y - f.oy, u = dx * f.ux + dy * f.uy, w = dy * f.ux - dx * f.uy;
    if (onWalk(x, y) || (u > 30 && u < 44.4 && w > 24 && w < 31.2)) continue;
    world.trees.push(...oldTrees.slice(i, i + TREE_STRIDE));
  }

  const pause = (path: Point[], where: Point, lookAt: Point) => ({ leg: path.indexOf(where), lookAt });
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
      limit: 10, radius: 108,
      itineraries: [
        { path: pondLoop, pauses: [pause(pondLoop, pond[8], at([43.4, 39.5]))] },
        { path: upperLoop, pauses: [pause(upperLoop, upper[4], at([42, 36]))] },
      ],
    },
  };
  return {
    pads, floors, walls, queue, originalRocks: rocks,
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
      for (const { ring, y } of pads) {
        addFlatPolygon(chunkAt(ring[0], ring[1]), ring, undefined, y === floor ? y - 0.009 : y, paving, { kind: Facade.Paving, seed: 72, scale: 1 });
      }
    },
  };
}
