// The town's geometry as the game builds it (main.ts), without drawing it: for scripts/invariants.mjs, which loads
// this through Vite in Node and checks the invariants (docs/sweep-plan.md 第 2 步) in seconds instead of a browser.
import type { WorldData } from '../world/types';
import { expandInfill } from '../world/load';
import { Terrain } from '../world/terrain';
import { RampartIndex, rampartPads } from '../world/ramparts';
import { Boundary } from '../world/boundary';
import { Shops } from '../world/shops';
import { RoadIndex, WallCollider } from '../world/collision';
import { RoadGraph } from '../world/roadGraph';
import { Pavements } from '../world/pavements';
import { dockPads } from '../world/dockPads';
import { PAVEMENT_TOP } from '../world/surfaceLevels';
import { Signals } from '../vehicles/signals';
import { GreenBelts } from '../world/greenBelts';
import { PavedStreets } from '../world/pavedStreets';
import { ballShutRoads, beijuBalls, beijuTowerColliders, makeRoomForTowers } from '../world/beiju';
import { clearEastEaves } from '../world/taijian';
import { archwayColliders } from '../world/archways';
import { gongxiangColliders } from '../world/gongxiang';
import { yiyuanClearNeighbour, yiyuanColliders, yiyuanHedges, yiyuanHouse } from '../world/yiyuan';
import { wangshiClear, wangshiLamps, wangshiPads, wangshiReplaced } from '../world/wangshi';
import { canglangAprons, canglangClear, canglangColliders, canglangPads, canglangReplaced, canglangWestEnd, addGardenLamps } from '../world/canglang';
import { civicColliders } from '../world/civic';
import { keepWalkwaysClear } from '../world/walkways';
import { buildAmenities } from '../world/amenities';
import { planLaneClutter } from '../world/laneClutter';
import { buildPoles } from '../world/poles';
import { buildSites } from '../world/sites';
import { buildStreetFinds } from '../world/streetFinds';
import { buildDutySites } from '../world/dutySites';
import { ShopFronts } from '../world/shopfronts';
import { LaneFences } from '../world/laneFences';
import { buildProps, lanternsAshore } from '../world/props';
import { TurnLanes } from '../world/turnLanes';
import { Traffic } from '../vehicles/traffic';
import type { Fleet } from '../vehicles/fleet';
import type { FigureBatch } from '../people/figures';
import { addBankWorks } from '../world/canals';
import { ownBanks } from '../world/station';
import { MeshBuilder } from '../world/meshBuilder';
import { museumForecourtPad } from '../world/scenicGates';

export function buildNodeWorld(world: WorldData) {
  const times: Record<string, number> = {};
  let t = performance.now();
  const lap = (k: string) => { const n = performance.now(); times[k] = Math.round(n - t); t = n; };
  expandInfill(world);
  canglangAprons(world); // as main.ts (B247)
  canglangWestEnd(world); // as main.ts (B247 第二批)
  const terrain = new Terrain(world);
  if (world.mounds?.length) terrain.setMounds(world.mounds);
  { const pad = museumForecourtPad(world); terrain.setPads([...(pad ? [pad] : []), ...canglangPads(world), ...wangshiPads(world)]); } // (沧浪亭's landing as main.ts, B247)
  terrain.setRamparts(new RampartIndex(rampartPads(world)));
  lap('terrain');
  const boundary = world.boundary ? new Boundary(world.boundary) : null;
  clearEastEaves(world); // as main.ts (B244 第三批)
  makeRoomForTowers(world); // as main.ts (B244 第三批)
  yiyuanClearNeighbour(world); // as main.ts (B246 第二批)
  canglangClear(world); // as main.ts (B247)
  wangshiClear(world); // as main.ts (B248)
  addGardenLamps(world, wangshiLamps(world)); // as main.ts (B249)
  const shops = new Shops(world);
  const yyHouse = yiyuanHouse(world); // as main.ts: 怡园's gate house stands in its row's house (B246)
  const walls = new WallCollider(world, terrain, shops, undefined, new Set([...(yyHouse >= 0 ? [yyHouse] : []), ...canglangReplaced(world), ...wangshiReplaced(world)]));
  const roads = new RoadIndex(world, terrain.elevated);
  lap('walls');
  const graph = new RoadGraph(world, terrain.elevated, boundary ? (pts) => boundary.crossesLine(pts) : undefined);
  lap('graph');
  const pavements = new Pavements(graph, terrain);
  pavements.setVerges(world.verges); // the ground behind them paved or planted (沿街不留裸地, vergeFill.mjs)
  const pads = dockPads(world);
  terrain.setPavements({ contains: (x, y) => pavements.contains(x, y) || pads.contains(x, y) }, PAVEMENT_TOP);
  const signals = new Signals(graph, terrain, world.names);
  pavements.setGaps((x, y) => signals.onCrosswalk(x, y));
  lap('pavements+signals');
  const belts = new GreenBelts(graph, terrain, world, (x, y) => signals.onCrosswalk(x, y));
  walls.addHedges(belts.walls());
  const paved = new PavedStreets(graph, terrain, world, walls, pavements);
  paved.balls.push(...beijuBalls(world, graph)); // as main.ts: 太监弄's and 北局's ball rows, and their stubs gated (B244)
  walls.addSolid(paved.colliders());
  lap('belts+paved');
  // (main.ts from here on, in its order: what stands on the streets.)
  // What stands on the ground, by where it came from (invariants.mjs says which one is in the road).
  const solids: Record<string, number[]> = { 牌坊立柱: archwayColliders(world), 公建: civicColliders(world), 铺装街柱球: paved.colliders() };
  walls.addSolid(solids.牌坊立柱);
  walls.addSolid(solids.公建);
  solids.宫巷教堂门廊 = gongxiangColliders(world); // as main.ts (B245)
  walls.addSolid(solids.宫巷教堂门廊);
  solids.怡园墙栏 = yiyuanColliders(world); // as main.ts (B246)
  walls.addSolid(solids.怡园墙栏);
  walls.addHedges(yiyuanHedges(world));
  solids.沧浪亭廊亭 = canglangColliders(world); // as main.ts (B247)
  walls.addSolid(solids.沧浪亭廊亭);
  keepWalkwaysClear(world, pavements, graph, terrain);
  const amenities = buildAmenities(world, terrain, 1);
  walls.addSolid(amenities.colliders);
  solids.街道设施 = amenities.colliders;
  const poles = buildPoles(world, terrain, 1);
  walls.addSolid(poles.colliders);
  solids.电线杆 = poles.colliders;
  const sites = buildSites(world, terrain, 1);
  walls.addSolid(sites.colliders);
  solids.工地 = sites.colliders;
  const finds = buildStreetFinds(world, terrain, 1);
  walls.addSolid(finds.colliders);
  solids.扫街补的 = finds.colliders;
  const dutySites = buildDutySites(world, terrain, 1);
  walls.addSolid(dutySites.colliders);
  solids.执勤点 = dutySites.colliders;
  terrain.setPavements({ contains: (x, y) => pavements.contains(x, y) || belts.contains(x, y) || pads.contains(x, y) }, PAVEMENT_TOP);
  const planting = belts.planting();
  world.trees = world.trees.concat(planting.trees);
  pavements.setTrees(world.trees);
  walls.addSolid(beijuTowerColliders(world, (x, y) => terrain.heightAt(x, y))); // as main.ts's buildBeiju, before the shops' props (B244)
  const fronts = new ShopFronts(world, shops, graph, walls);
  walls.addSolid(fronts.colliders);
  solids.门面 = fronts.colliders;
  // As main.ts: what the lanes' people keep along their walls (laneClutter.ts, B273).
  const clutter = planLaneClutter(world, { graph, terrain, pavements, belts, shops, solidNear: (x, y, r, skip) => walls.solidNear(x, y, r, skip) });
  walls.addSolid(clutter.colliders);
  solids.巷子杂物 = clutter.colliders;
  world.vehicles = (world.vehicles ?? []).concat(clutter.parked);
  lap('furniture');
  const keepProp = (x: number, y: number) => !terrain.inWater(x, y) && !terrain.deckAt(x, y), keepLamp = (x: number, y: number) => !terrain.inWater(x, y) || !!terrain.deckAt(x, y);
  const lanterns = lanternsAshore(planting.lamps.concat(world.lanterns ?? []), (x, y) => terrain.isOpenWater(x, y));
  const props = buildProps(world, { keep: keepProp, keepLamp, heightAt: (x, y) => terrain.heightAt(x, y), lanterns, anisotropy: 1 });
  const fences = new LaneFences(graph, terrain, world.busStops ?? [], (x, y) => signals.onCrosswalk(x, y), world.roads, world.paintMarks ?? []);
  // Traffic only for which lanes a car can drive (canDrive: walls in the lane); no cars, no drivers.
  const turns = new TurnLanes(graph, signals);
  const traffic = new Traffic(graph, walls, terrain, {} as Fleet, {} as FigureBatch, signals, turns, world.busStops ?? [], world.names);
  lap('props+fences+traffic');
  // The canals' banks as main.ts lays them (the meshes thrown away): river steps, ladders and the railings left open over them.
  const sink = new MeshBuilder();
  const banks = addBankWorks(world, terrain, () => sink, () => sink, terrain.station ? ownBanks(world, terrain.station).railed : undefined);
  lap('banks');
  return { ballShutRoads, solids, clutter, traffic, turns, world, terrain, boundary, shops, walls, roads, graph, pavements, pads, signals, belts, paved, amenities, poles, sites, finds, dutySites, fronts, props, fences, lanterns, banks, times };
}
