import * as THREE from 'three';
import './style.css';
import { ColourGrade } from './grade';
import { buildBuildings } from './world/buildings';
import { buildGround } from './world/ground';
import { WaterReflection, addCanalStone, addRiverSteps, buildCanals } from './world/canals';
import { addViaducts } from './world/viaducts';
import { buildSkyline } from './world/skyline';
import { buildMarkings } from './world/markings';
import { Pavements } from './world/pavements';
import { PAVEMENT_TOP } from './world/surfaceLevels';
import { Boats } from './world/boats';
import { DistanceCull } from './world/distanceCull';
import { Terrain } from './world/terrain';
import { TREE_DETAIL_DISTANCE, buildProps } from './world/props';
import { Signs } from './world/signs';
import { ShopFronts } from './world/shopfronts';
import { buildBusStops } from './world/busStops';
import { buildAmenities } from './world/amenities';
import { buildPoles } from './world/poles';
import { buildSites } from './world/sites';
import { addCompoundGates, addGardenWalls, addStreetWalls, addYardWalls, buildGardenDetails } from './world/gardenWalls';
import { addCampusGates, addCityWalls, addTempleHalls, buildGateSigns } from './world/landmarkGates';
import { buildStreetMarks } from './world/streetMarks';
import { buildBillboards } from './world/billboards';
import { buildWires } from './world/wires';
import { addArchways, archwayColliders } from './world/archways';
import { buildLandmarks } from './world/landmarks';
import { addCivic, civicColliders } from './world/civic';
import { loadWorld } from './world/load';
import { loadMocap } from './people/mocap';
import { loadAvatars, loadBodies } from './people/bodyMesh';
import { RoadIndex, WallCollider } from './world/collision';
import { Boundary, buildBarricades } from './world/boundary';
import { LaneFences } from './world/laneFences';
import { GreenBelts } from './world/greenBelts';
import { BALL_RADIUS, PavedStreets } from './world/pavedStreets';
import { LeafSpray } from './world/leafSpray';
import { LeafLitter } from './world/leafLitter';
import { addCorridors } from './world/corridors';
import { Input } from './player/input';
import { Player } from './player/player';
import { FrameProfile } from './dev/frameProfile';
import { Resolution } from './resolution';
import { ThirdPersonCamera } from './player/camera';
import { Minimap } from './minimap';
import { Shops } from './world/shops';
import { Interiors } from './world/interiors';
import { NIGHT, setNight } from './world/night';
import { Fleet, plateLamp, sizeOf, type Vehicle } from './vehicles/fleet';
import { Headlights } from './vehicles/headlights';
import { Driver } from './vehicles/drive';
import { BIKE, VehicleType } from './vehicles/models';
import { Traffic } from './vehicles/traffic';
import { Exhaust } from './vehicles/exhaust';
import { CARS, carLayout } from './vehicles/cars';
import { Signals } from './vehicles/signals';
import { RoadGraph } from './world/roadGraph';
import { DRIVING, DRIVING_CAB, FigureBatch, RIDING, pedalPose, randomLook } from './people/figures';
import { BODY } from './people/body';
import { Animals } from './people/animals';
import { Crowd } from './people/crowd';
import { CHARACTERS } from './people/characters';
import { Hud } from './hud';
import { RoadClass } from './world/types';

/** The compact old town, the only map the game loads (docs/ROADMAP.md). */
const REGION = 'suzhou-mini';
/** Stops for the T-key tour, in order. Names missing from the data are skipped. */
const TOUR = ['观前街', '拙政园', '狮子林', '苏州博物馆', '平江路', '北寺塔', '双塔', '沧浪亭', '网师园', '怡园', '苏州文庙', '盘门', '瑞光塔', '山塘街', '阊门'];
const LANDMARK_RADIUS = 80;
/** How close (m) to a vehicle's body the player must be to get in. */
const ENTER_REACH = 1.6;
/** How close to a bus the player must be to board it or take it. */
const BUS_REACH = 2.6;
/** What the fare box says as you get on. */
const FARES = ['嘀——苏州市民卡', '投币2元，不设找零', '嘀——学生卡', '嘀——老年卡？您看着不像啊', '扫码乘车，嘀'];
const WALK_CAMERA_HEIGHT = 1.6;
// Blue overhead, a blue-grey haze at the horizon (docs/art-style.html).
const SKY = { top: '#6f9bc9', horizon: '#bcc8d0' };
/** How strong the colour grade is (0-1); ?grade=0..100 overrides it. */
const GRADE = 0.75;
/** Where the city fog turns everything the horizon colour. */
const FOG_FAR = 2200;
/** Parked vehicles nearer than this show in full detail, further off as plain stand-ins. */
const VEHICLE_DETAIL_DISTANCE = 240;

function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { top: { value: new THREE.Color(SKY.top) }, horizon: { value: new THREE.Color(SKY.horizon) }, cloud: { value: new THREE.Color('#ffffff') } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // Thin streaks of cloud low over the horizon, drawn from value noise on a plane over the town.
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 cloud; varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        float up = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizon, top, pow(up, 0.55));
        vec2 p = vDir.xz / (vDir.y + 0.08) * vec2(0.6, 1.9);
        float n = noise(p) * 0.5 + noise(p * 2.1) * 0.3 + noise(p * 4.3) * 0.2;
        float streak = smoothstep(0.55, 0.85, n) * smoothstep(0.0, 0.06, up) * (1.0 - smoothstep(0.18, 0.5, up));
        gl_FragColor = vec4(mix(c, cloud, streak * 0.35), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2500, 32, 16), material);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

/** Yields so the loader text can paint; falls back to a timeout when the tab is hidden and rAF is paused. */
const nextFrame = () => new Promise<void>((r) => {
  const done = () => r();
  requestAnimationFrame(() => setTimeout(done, 0));
  setTimeout(done, 50);
});

/** Phones and tablets (iPadOS Safari calls itself a Mac, but has a touchscreen). */
function isHandheld(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod|Android|Mobile|HarmonyOS/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

async function main(): Promise<void> {
  const hud = new Hud();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  // There are no keys to play with on a phone, and the whole town takes more memory than a phone's
  // browser allows (Safari reloads the page): say so up front, and load only if asked to (or ?force).
  if (isHandheld() && !params.has('force')) {
    await hud.ask('暂不支持手机和平板：游戏要用键盘和鼠标操作，整座古城载入后也超出了手机浏览器的内存，页面会被关掉。请用电脑上的浏览器打开。', '仍然尝试载入');
  }

  // The motion-captured clips (people/mocap.ts) load alongside the town and are in before anyone
  // moves, so every run starts the same; without them people move by the made-up swing.
  const clips = loadMocap().catch((e) => console.warn('mocap: clips not loaded, moving by the swing', e));
  // The people's bodies (people/bodyMesh.ts); without them they're drawn from the old parts.
  const shapes = loadBodies().catch((e) => console.warn('body: bodies not loaded, drawing the parts', e));
  // The Rocketbox avatars people are drawn as (people/avatars.ts); without them, the painted bodies.
  const dressed = loadAvatars().catch((e) => console.warn('avatars: not loaded, drawing the painted bodies', e));
  const world = await loadWorld(REGION, (t) => hud.setLoading(t));
  await clips;
  await shapes;
  await dressed;
  hud.setLoading('正在生成街区…');
  await nextFrame();

  // The stencil buffer cuts the canals out of the ground (see world/canals.ts).
  // With the colour grade on, the scene is antialiased in its off-screen buffer (grade.ts), not on screen.
  const gradeParam = params.get('grade');
  const renderer = new THREE.WebGLRenderer({ antialias: gradeParam === '0', powerPreference: 'high-performance', stencil: true });
  // Drawing pixels per CSS pixel: as Resolution (resolution.ts) sets it, from 1 to start with.
  const resParam = params.has('res') ? Number(params.get('res')) : params.has('check') ? 1 : undefined;
  renderer.setPixelRatio(resParam ?? Math.min(window.devicePixelRatio, 1));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // No tone mapping: the lights are set for the plain colours, and the grade does the rest (grade.ts).
  renderer.toneMapping = THREE.NoToneMapping;
  document.getElementById('app')!.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(SKY.horizon, 220, FOG_FAR);
  const sky = createSky();
  scene.add(sky);

  const t0 = performance.now();
  const terrain = new Terrain(world);
  if (world.mounds?.length) terrain.setMounds(world.mounds);
  const boundary = world.boundary ? new Boundary(world.boundary) : null;
  const inTown = (x: number, y: number) => !boundary || boundary.contains(x, y);
  // Every shopfront is a shop with a room behind it: cut into the walls, walked into, fitted out.
  const shops = new Shops(world);
  const walls = new WallCollider(world, terrain, shops);
  const roads = new RoadIndex(world, terrain.elevated);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const dry = (x: number, y: number) => !terrain.inWater(x, y);
  // Traffic and walkers stay on their own side of the town's edge.
  const graph = new RoadGraph(world, terrain.elevated, boundary ? (pts) => boundary.crossesLine(pts) : undefined);
  // Raised pavements first: everything standing on them takes its height from the terrain.
  const pavements = new Pavements(graph, terrain);
  terrain.setPavements(pavements, PAVEMENT_TOP);
  // Traffic lights, and the zebra crossings through the medians at them.
  const signals = new Signals(graph, terrain);
  pavements.setGaps((x, y) => signals.onCrosswalk(x, y));
  // The planted belts between the motor lanes and the non-motor lanes (人民路), with their trees and lamps.
  const belts = new GreenBelts(graph, terrain, world, (x, y) => signals.onCrosswalk(x, y));
  walls.addHedges(belts.walls());
  // The pedestrian and stone streets, paved to the walls, with stone balls where traffic would come in.
  const paved = new PavedStreets(graph, terrain, world, walls, pavements);
  walls.addSolid(paved.colliders());
  // The stone archways' posts and the temple gates' piers round 观前街.
  walls.addSolid(archwayColliders(world));
  walls.addSolid(civicColliders(world));
  // The old estates' bike sheds, waste points, parcel lockers and fitness machines (ISSUES B65).
  const amenities = buildAmenities(world, terrain, anisotropy);
  walls.addSolid(amenities.colliders);
  // Concrete utility poles and their lines down the lanes (ISSUES B67).
  const poles = buildPoles(world, terrain, anisotropy);
  walls.addSolid(poles.colliders);
  // Walk-ups having their walls done up: scaffolding, netting, a hoarding (ISSUES B69).
  const sites = buildSites(world, terrain, anisotropy);
  walls.addSolid(sites.colliders);
  const leaves = new LeafSpray();
  scene.add(leaves.points);
  // People on a belt (its bus stop islands) stand a kerb up, as on the pavements.
  terrain.setPavements({ contains: (x, y) => pavements.contains(x, y) || belts.contains(x, y) }, PAVEMENT_TOP);
  const planting = belts.planting();
  world.trees = world.trees.concat(planting.trees);
  pavements.setTrees(world.trees);
  // Shop floors level with the pavement outside the door.
  for (const s of shops.list) s.floor = THREE.MathUtils.clamp(terrain.heightAt(s.cx + s.nx * 0.45, s.cy + s.ny * 0.45), 0, 0.3);
  terrain.setFloors((x, y) => shops.roomAt(x, y)?.floor ?? null);
  // What stands outside the shops (店面规范): solid, clear of where people walk; e-bikes for sale join
  // the parked vehicles and the lightboxes' lettering the signs, so both are planned before those.
  const fronts = new ShopFronts(world, shops, graph, walls);
  walls.addSolid(fronts.colliders);
  const ground = buildGround(world, terrain.elevated, anisotropy);
  const canals = buildCanals(world, terrain);
  let riverSteps: { x: number; y: number; r: number }[] = [];
  const { group: buildings, details: buildingDetails } = buildBuildings(world, anisotropy, {
    shops,
    inWater: (x, y) => terrain.inWater(x, y),
    extra: (chunkAt, detailAt) => {
      // Railings line the canals, not the garden ponds.
      const gardens = world.green.filter((g) => g.k === 1 && g.n != null).map((g) => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < g.p.length; i += 2) { minX = Math.min(minX, g.p[i]); maxX = Math.max(maxX, g.p[i]); minY = Math.min(minY, g.p[i + 1]); maxY = Math.max(maxY, g.p[i + 1]); }
        return { p: g.p, minX, minY, maxX, maxY };
      });
      const inGarden = (x: number, y: number) => gardens.some(({ p, minX, minY, maxX, maxY }) => {
        if (x < minX || x > maxX || y < minY || y > maxY) return false;
        let inside = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
        }
        return inside;
      });
      // River steps where houses stand on the bank (ISSUES G11): houses looked up on an 8 m grid of their boxes.
      const houseGrid = new Map<string, number[][]>();
      for (const h of world.buildings) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < h.p.length; i += 2) { minX = Math.min(minX, h.p[i]); maxX = Math.max(maxX, h.p[i]); minY = Math.min(minY, h.p[i + 1]); maxY = Math.max(maxY, h.p[i + 1]); }
        for (let cx = Math.floor(minX / 8); cx <= Math.floor(maxX / 8); cx++) for (let cy = Math.floor(minY / 8); cy <= Math.floor(maxY / 8); cy++) {
          const k = `${cx},${cy}`;
          if (!houseGrid.has(k)) houseGrid.set(k, []);
          houseGrid.get(k)!.push(h.p);
        }
      }
      const houseAt = (x: number, y: number) => (houseGrid.get(`${Math.floor(x / 8)},${Math.floor(y / 8)}`) ?? []).some((p) => {
        let inside = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
        }
        return inside;
      });
      riverSteps = addRiverSteps(terrain, (x, y) => houseAt(x, y) && !inGarden(x, y), chunkAt);
      // The bank railing opens over each flight of river steps.
      const onSteps = (x: number, y: number) => riverSteps.some((p) => Math.hypot(p.x - x, p.y - y) < p.r);
      addCanalStone(terrain, chunkAt, (x, y) => !inGarden(x, y) && !onSteps(x, y), detailAt);
      addViaducts(terrain, chunkAt);
      addGardenWalls(world, chunkAt);
      addYardWalls(world, chunkAt);
      addStreetWalls(world, chunkAt);
      addCompoundGates(world, chunkAt);
      addCityWalls(world, chunkAt);
      addCampusGates(world, chunkAt);
      addArchways(world, chunkAt);
      addTempleHalls(world, chunkAt);
      addCivic(world, chunkAt);
      addCorridors(world, terrain, chunkAt);
      pavements.addTo(chunkAt);
      paved.addTo(chunkAt);
      belts.addTo(chunkAt);
    },
  });
  const { group: landmarks, rocks } = buildLandmarks(world, terrain);
  const signs = new Signs(world, anisotropy);
  const props = buildProps(world, { keep: (x, y) => dry(x, y) && !terrain.deckAt(x, y), keepLamp: (x, y) => dry(x, y) || terrain.deckAt(x, y), heightAt: (x, y) => terrain.heightAt(x, y), lanterns: planting.lamps.concat(world.lanterns ?? []), anisotropy });
  // The leafy tops of the hedges, in the trees' material (after the props, which make it).
  const fringes = belts.fringes();
  // Fallen ginkgo leaves left lying along 道前街 by 饮马桥, also in the trees' material.
  const litter = new LeafLitter(graph, terrain, world);
  scene.add(
    fringes,
    litter.group,
    ground,
    canals,
    buildings,
    buildingDetails,
    signs.group,
    props.near,
    props.far,
    props.small,
    buildBusStops(world, terrain, anisotropy, (x, y) => belts.islandAt(x, y)),
    amenities.group,
    poles.poles,
    poles.cables,
    sites.group,
    buildGardenDetails(world, anisotropy),
    buildGateSigns(world, anisotropy),
    landmarks,
    rocks,
    // Towers beyond the moat, faded by their own haze rather than the city fog.
    buildSkyline(world, (scene.fog as THREE.Fog).color),
  );
  // Graffiti, tags and small ads on the walls (art-style「街头和破旧」, ISSUES B46).
  const marks = buildStreetMarks(world, anisotropy);
  if (marks) scene.add(marks);
  // LED screens and posters on the malls of 人民路's two shopping districts (art-style「广告」, ISSUES B49).
  const billboards = buildBillboards(world, anisotropy);
  if (billboards) scene.add(billboards.group);
  // Wires strung across the lanes and along their walls, meter boxes (art-style「街头和破旧」, ISSUES B50).
  const wires = buildWires(world);
  if (wires) scene.add(wires);
  if (boundary) scene.add(buildBarricades(boundary, world, terrain));
  // No parking within a few car lengths of a junction (as on real streets): cars parked there
  // block the lane where traffic queues and turns.
  const junctions = new Map<string, { x: number; y: number }[]>();
  const cell = (x: number, y: number) => `${Math.floor(x / 25)},${Math.floor(y / 25)}`;
  for (const n of graph.nodes) {
    if (n.edges.filter((id) => graph.edges[id].k <= RoadClass.Minor && !graph.edges[id].elevated).length < 3) continue;
    const k = cell(n.x, n.y);
    if (!junctions.has(k)) junctions.set(k, []);
    junctions.get(k)!.push(n);
  }
  const nearJunction = (x: number, y: number, r: number) => {
    for (let cx = -1; cx <= 1; cx++) {
      for (let cy = -1; cy <= 1; cy++) {
        for (const n of junctions.get(cell(x + cx * 25, y + cy * 25)) ?? []) if (Math.hypot(n.x - x, n.y - y) < r) return true;
      }
    }
    return false;
  };
  // Shared bikes only where the whole bike stands on a pavement (the data can't see where the
  // pavements are cut back at corners and crossings).
  const onPaving = (x: number, y: number) => terrain.heightAt(x, y) >= PAVEMENT_TOP - 0.01;
  const fleet = new Fleet(world, terrain, (x, y, type, a) => type === VehicleType.Bike
    ? onPaving(x, y) && onPaving(x + Math.cos(a) * 0.85, y + Math.sin(a) * 0.85) && onPaving(x - Math.cos(a) * 0.85, y - Math.sin(a) * 0.85)
    : type !== VehicleType.Car || !nearJunction(x, y, 22));
  scene.add(fleet.group);
  // Moving traffic and pedestrians around the player; riders and walkers share one set of figure meshes.
  const figures = new FigureBatch(320);
  const interiors = new Interiors(shops, anisotropy, fronts);
  scene.add(interiors.far, interiors.near);
  const markings = buildMarkings(graph, signals, terrain, anisotropy);
  scene.add(markings);
  const fences = new LaneFences(graph, terrain, world.busStops ?? [], (x, y) => signals.onCrosswalk(x, y));
  scene.add(fences.group);
  const traffic = new Traffic(graph, walls, terrain, fleet, figures, signals, world.busStops ?? [], world.names);
  // What traffic steers round (it doesn't collide with walls): the stone balls, the archways' posts, what stands outside the shops.
  const obstacles: number[] = [];
  for (let i = 0; i + 1 < paved.balls.length; i += 2) obstacles.push(paved.balls[i], paved.balls[i + 1], BALL_RADIUS);
  for (const list of [archwayColliders(world), fronts.colliders]) {
    // Each wall as a row of circles.
    for (let i = 0; i + 4 < list.length; i += 5) {
      const [x0, y0, x1, y1] = list.slice(i, i + 4), len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / 0.8));
      for (let k = 0; k < n; k++) obstacles.push(x0 + ((x1 - x0) * (k + 0.5)) / n, y0 + ((y1 - y0) * (k + 0.5)) / n, len / (2 * n) + 0.05);
    }
  }
  traffic.setObstacles(obstacles);
  const crowd = new Crowd(graph, walls, terrain, fleet, traffic, figures, signals, (x, y) => shops.roomAt(x, y) !== null);
  const animals = new Animals(figures.animals, crowd, terrain, walls);
  const boats = new Boats(world, terrain, figures, riverSteps);
  scene.add(boats.group);
  // Past the city fog, chunks would only be drawn in the horizon colour.
  const cull = new DistanceCull();
  cull.add(buildings, FOG_FAR + 200);
  cull.add(interiors.far, FOG_FAR + 200);
  cull.add(buildingDetails, 220);
  // Trees in full near the camera, as stand-ins further out.
  cull.add(props.near, TREE_DETAIL_DISTANCE);
  cull.add(props.small, 260);
  cull.add(fringes, 160);
  cull.add(litter.group, 260);
  cull.add(landmarks, 1000);
  cull.add(rocks, 450);
  cull.add(fleet.detailed, VEHICLE_DETAIL_DISTANCE);
  cull.add(fleet.plain, 900, VEHICLE_DETAIL_DISTANCE);
  cull.add(boats.group, 1200);
  cull.add(fences.group, 700);
  if (wires) cull.add(wires, 160);
  cull.add(poles.cables, 220);
  cull.add(poles.poles, 600);
  // Puffs from the tailpipes of the cars that burn petrol.
  const exhaust = new Exhaust();
  traffic.exhaust = exhaust;
  // After dark, the headlamps light the road ahead.
  const headlights = new Headlights();
  traffic.headlights = headlights;
  scene.add(traffic.group, figures.group, signals.group, exhaust.mesh, headlights.mesh);
  console.info(`[world] generated in ${Math.round(performance.now() - t0)} ms (${fleet.count} parked vehicles, road graph ${graph.nodes.length} nodes / ${graph.edges.length} edges)`);

  // Soft daylight: a strong sky light and a warm sun (docs/art-style.html, 全局参数).
  const skyLight = new THREE.HemisphereLight('#c9d6e2', '#8a826f', 2.2);
  scene.add(skyLight);
  // Late-afternoon sun from the south-west.
  const sunOffset = new THREE.Vector3(-0.55, 0.62, 0.56).normalize().multiplyScalar(400);
  const sun = new THREE.DirectionalLight('#fff0d6', 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 900 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.08;
  // Soft, light shadows.
  sun.shadow.intensity = 0.6;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  // ?night=1: the night, for checking what lights up after dark (ISSUES B55): moonlight and a little cold
  // sky light, a deep blue sky and fog. The clock and the change of light over the day are ROADMAP phase 8.
  if (params.get('night') === '1') {
    setNight(1);
    skyLight.color.set('#3a4a6a');
    skyLight.groundColor.set('#1a1814');
    skyLight.intensity = 0.55;
    sun.color.set('#9ab0d8');
    sun.intensity = 0.3;
    (scene.fog as THREE.Fog).color.set('#141c2c');
    const u = (sky.material as THREE.ShaderMaterial).uniforms;
    u.top.value.set('#05080f');
    u.horizon.value.set('#1a2236');
    u.cloud.value.set('#2e3850');
  }

  // Far enough for the skyline beyond the old town (the Industrial Park towers are 5-9 km out).
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 16000);
  // Mirror image for the canals, without the busy small things and the street surface (unseen from below anyway).
  // The street furniture, shop signs, poles and wires barely show in it either, broken up by the
  // ripples, and each is a draw call more (ISSUES F9).
  const reflection = params.has('noreflect') ? null : new WaterReflection(canals.getObjectByName('water') as THREE.Mesh, [
    ground, markings, fleet.group, traffic.group, figures.group, signals.group, fences.group, canals.getObjectByName('water-mask')!,
    buildingDetails, props.small, interiors.near, interiors.far,
    signs.group, amenities.group, poles.poles, poles.cables, sites.group, ...(wires ? [wires] : []),
    ...['busStops', 'landmarkGateSigns', 'barricades'].map((n) => scene.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o),
  ]);
  const drawSize = new THREE.Vector2();
  reflection?.setSize(...(renderer.getDrawingBufferSize(drawSize).toArray() as [number, number]));
  const grade = gradeParam === '0' ? null : new ColourGrade(gradeParam ? Number(gradeParam) / 100 : GRADE);
  grade?.setSize(drawSize.x, drawSize.y);
  const input = new Input();
  // On foot the player bumps into parked and moving vehicles alike.
  const player = new Player(walls, terrain, world.bounds, {
    resolveCircle: (pos, radius, z) => {
      fleet.resolveCircle(pos, radius, undefined, z);
      traffic.resolveCircle(pos, radius, false, z);
      fences.resolveCircle(pos, radius, z);
      interiors.resolveCircle(pos, radius);
    },
  });
  scene.add(player.object);
  // Built once and never moved (ISSUES F9): some 6,600 objects whose matrices three.js would
  // otherwise work out again every frame. Worked out now, and left; what's streamed in and out
  // (signs, shop rooms) and what moves or gets knocked about isn't in the list.
  const STATIC = new Set(['trees', 'trees-far', 'building-details', 'buildings', 'small-props', 'wires', 'poles', 'poleCables', 'garden-rocks', 'hedge-fringes', 'amenities', 'landmarks', 'landmarkGateSigns', 'busStops', 'ground', 'skyline', 'gardenWalls', 'sites', 'markings', 'streetMarks', 'shop-plugs']);
  for (const o of scene.children) {
    if (!STATIC.has(o.name)) continue;
    o.updateMatrixWorld(true);
    o.traverse((c) => { c.matrixAutoUpdate = false; });
    o.matrixWorldAutoUpdate = false;
    // three.js still walks every one of them on each update; nothing in there moves, so it needn't.
    o.updateMatrixWorld = () => {};
  }
  // And the scene is brought up to date once a frame (in the loop), not again for each view drawn
  // (the water's reflection, the main view).
  scene.matrixWorldAutoUpdate = false;
  const view = new ThirdPersonCamera(camera, renderer.domElement, walls);
  view.roof = (x, y) => shops.roomAt(x, y)?.ceiling ?? null;
  view.ground = (x, y, ref) => terrain.heightAt(x, y, ref);
  const minimap = new Minimap(world, hud.minimapCanvas);

  // ---------- tour / teleport ----------
  const nameToIndex = new Map(world.names.map((n, i) => [n, i]));
  /** A named landmark or street inside the town (places beyond its edge can't be reached). */
  const findPlace = (name: string): { x: number; y: number } | null => {
    const idx = nameToIndex.get(name);
    if (idx === undefined) return null;
    const poi = world.pois.find((p) => p.n === idx && inTown(p.x, p.y));
    if (poi) return { x: poi.x, y: poi.y };
    const mids = world.roads
      .filter((r) => r.n === idx)
      .sort((a, b) => b.p.length - a.p.length)
      .map((r) => { const mid = Math.floor(r.p.length / 4) * 2; return { x: r.p[mid], y: r.p[mid + 1] }; });
    return mids.find((m) => inTown(m.x, m.y)) ?? null;
  };
  // ---------- vehicles ----------
  let driver: Driver | null = null;
  /** The bus the player is riding in as a passenger (its traffic id), or 0. */
  let riding = 0;
  /** Last position inside the town, to put the player back if anything ever carries them past its edge. */
  const lastInside = { x: world.spawn.x, y: world.spawn.y };
  let walkDistance = view.distance;

  const enter = (v: Vehicle) => {
    const object = fleet.take(v);
    // The player's vehicle shoves AI traffic it hits.
    driver = new Driver(v, walls, fleet, terrain, [{
      resolveCircle: (pos, radius, z) => traffic.resolveCircle(pos, radius, true, z),
      strike: (pos, radius, z, vx, vy, type) => traffic.strike(pos, radius, z, vx, vy, type),
      soft: true,
    }, {
      resolveCircle: (pos, radius, z) => fences.resolveCircle(pos, radius, z),
      strike: (pos, radius, z, vx, vy, type) => fences.strike(pos, radius, z, vx, vy, type),
    }], {
      // The belts' hedges can be driven through, throwing up leaves.
      contains: (x, y) => belts.hedgeAt(x, y) > 0,
      trample: (x, y, z, vx, vy, dt) => leaves.emit(x, y, z, vx, vy, dt, belts.hedgeAt(x, y) === 2 ? 'red' : 'green'),
    });
    if (v.type === VehicleType.Ebike) player.mount(object, -0.32);
    else if (v.type === VehicleType.Bike) player.mount(object, BIKE.saddle[1], 0, pedalPose(player.pose, 0));
    else if (v.type === VehicleType.Car) {
      // Behind the wheel, seen through the glass; astride a three-wheeler.
      const l = carLayout(v.model), seat = l.seat;
      if (l.ride) player.mount(object, seat.z, seat.y, RIDING, seat.x);
      else player.mount(object, seat.z, seat.y - BODY.hipY, CARS[v.model]?.cab ? DRIVING_CAB : DRIVING, seat.x);
    } else player.object.visible = false;
    walkDistance = view.distance;
    view.distance = driver.handling.cameraDistance;
    view.targetHeight = driver.handling.cameraHeight;
  };

  const exit = () => {
    if (!driver) return;
    const v = driver.vehicle;
    const side = v.type === VehicleType.Bus ? 1.9 : v.type === VehicleType.Car ? 1.5 : 0.8;
    // Step out on the left of the nose if there's room, otherwise the right.
    const lx = Math.cos(v.heading), ly = Math.sin(v.heading);
    const spots = [1, -1].map((s) => {
      const spot = { x: v.x + lx * side * s, y: v.y + ly * side * s };
      const x0 = spot.x, y0 = spot.y;
      walls.resolveCircle(spot, 0.35, v.z);
      fleet.resolveCircle(spot, 0.35, undefined, v.z);
      traffic.resolveCircle(spot, 0.35, false, v.z);
      return { spot, moved: Math.hypot(spot.x - x0, spot.y - y0) };
    });
    const { spot } = spots[0].moved <= spots[1].moved ? spots[0] : spots[1];
    player.dismount(scene, spot.x, spot.y, v.heading, v.z);
    // Engine off: the lamps go out.
    v.lamps?.set(0, 0, 0, plateLamp(v));
    fleet.sync(v);
    driver = null;
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
  };

  /** Takes a moving vehicle (or the bus `only`): its driver or rider gets out and runs off, and the player drives on. */
  const hijack = (only = 0): boolean => {
    const px = player.position.x, py = -player.position.z;
    const taken = traffic.hijack(px, py, only ? 1e9 : ENTER_REACH, player.position.y, only);
    if (!taken) return false;
    const v = fleet.spawn(taken.type, taken.x, taken.y, taken.heading, taken.color, taken.z, taken.type !== VehicleType.Car && taken.rider ? CHARACTERS[taken.rider.type]?.box : undefined, taken.model, taken.green, taken.plate);
    // Out on the far side from the player.
    const lx = Math.cos(taken.heading), ly = Math.sin(taken.heading);
    const side = (px - taken.x) * lx + (py - taken.y) * ly > 0 ? -1 : 1;
    const reach = taken.type === VehicleType.Bus ? 1.9 : taken.type === VehicleType.Car ? 1.6 : 0.8;
    const spot = { x: taken.x + lx * reach * side, y: taken.y + ly * reach * side };
    walls.resolveCircle(spot, 0.35, taken.z);
    crowd.spawnFleeing(spot.x, spot.y, taken.rider ?? randomLook(), px, py);
    // A bus empties: the passengers pile out of the doors and run for it.
    if (taken.type === VehicleType.Bus) {
      const fx = Math.sin(taken.heading), fy = -Math.cos(taken.heading);
      for (let k = 0; k < 5; k++) {
        const along = k < 3 ? 4.6 : -0.4, out = 2 + Math.random();
        const q = { x: taken.x + fx * along + fy * out, y: taken.y + fy * along - fx * out };
        walls.resolveCircle(q, 0.35, taken.z);
        crowd.spawnFleeing(q.x, q.y, randomLook(), taken.x, taken.y);
      }
    }
    enter(v);
    hud.flash(taken.type === VehicleType.Car ? '抢到一辆车！' : taken.type === VehicleType.Bus ? '抢到一辆公交车！乘客们在尖叫' : '抢到一辆电动车！');
    return true;
  };

  /** Gets on a bus waiting at a stop, as a passenger: it carries on along its way with the player aboard. */
  const board = (id: number) => {
    riding = id;
    player.object.visible = false;
    walkDistance = view.distance;
    view.distance = 15;
    view.targetHeight = 3;
    hud.flash(FARES[Math.floor(Math.random() * FARES.length)]);
  };
  /** Steps off the bus by its front door (or wherever it was, if it has gone). */
  const alight = (at?: { x: number; y: number; z: number }) => {
    const door = traffic.busDoor(riding) ?? at ?? { x: player.position.x, y: -player.position.z, z: player.position.y };
    riding = 0;
    walls.resolveCircle(door, 0.35, door.z);
    player.object.visible = true;
    player.teleport(door.x, door.y, player.heading);
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
  };
  /** From a seat on the bus: throw the driver out and take the wheel. */
  const seizeWheel = () => {
    const id = riding;
    riding = 0;
    player.object.visible = true;
    if (!hijack(id)) alight();
  };
  const tour = TOUR.map((name) => ({ name, at: findPlace(name) })).filter((s) => s.at) as { name: string; at: { x: number; y: number } }[];
  let tourIndex = 0;
  const teleportTo = (name: string): boolean => {
    const at = findPlace(name);
    if (!at) return false;
    const spot = roads.snap(at.x, at.y) ?? at;
    if (driver) {
      // Bring the vehicle along.
      Object.assign(driver.vehicle, spot);
      driver.speed = driver.slip = 0;
      fleet.sync(driver.vehicle);
    } else {
      player.teleport(spot.x, spot.y);
    }
    // Traffic and crowds refill around the new spot.
    traffic.reset();
    crowd.reset();
    animals.reset();
    boats.reset();
    view.cut();
    hud.flash(`传送到 ${name}`);
    return true;
  };

  const { spawn } = world;
  // Scene heading 0 faces +z (south); map heading is measured from east, counter-clockwise.
  player.teleport(spawn.x, spawn.y, Math.PI / 2 + spawn.heading);
  view.yaw = player.heading + Math.PI;
  const spawnParam = params.get('spawn');
  if (spawnParam) teleportTo(spawnParam);
  {
    // A scooter waiting beside the player, so riding is one key press away.
    const h = player.heading;
    const bike = { x: player.position.x - Math.cos(h) * 1.4 + Math.sin(h) * 1.2, y: -player.position.z - Math.sin(h) * 1.4 - Math.cos(h) * 1.2 };
    walls.resolveCircle(bike, 0.6);
    fleet.spawn(VehicleType.Ebike, bike.x, bike.y, h, 2);
  }

  const fit = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    reflection?.setSize(...(renderer.getDrawingBufferSize(drawSize).toArray() as [number, number]));
    grade?.setSize(drawSize.x, drawSize.y);
  };
  window.addEventListener('resize', fit);
  // Fewer pixels when frames run long, more when there's room. The scene and its reflection are
  // drawn into part of their buffers (grade.ts setScale), which only ever grow: resizing them took
  // a 40 ms frame each time (ISSUES F8).
  let buffer = renderer.getPixelRatio();
  const resolution = new Resolution((scale) => {
    if (!grade || scale > buffer + 1e-3) {
      if (Math.abs(renderer.getPixelRatio() - scale) >= 1e-3) {
        renderer.setPixelRatio(scale);
        fit();
      }
      buffer = scale;
    }
    grade?.setScale(scale / buffer);
    reflection?.setScale(scale / buffer);
  }, resParam);

  /** For measuring (scripts/fps-compare.mjs): leave out the water's reflection or the colour grade. */
  const tweaks = { noReflection: false, noGrade: false };
  (window as unknown as { __game: unknown }).__game = {
    world, player, view, renderer, scene, camera, grade, resolution, tweaks, reflection, props, teleportTo, tour, fleet, enter, exit, hijack, board, alight, terrain, walls, graph, traffic, crowd, signals, figures, animals, boats, cull, boundary, fences, input, shops, interiors, belts, paved, litter, leaves, riverSteps,
    pavements, fronts, signs,
    get driver() { return driver; },
    get riding() { return riding; },
  };
  // The regression checks (npm run check): run once the town is built and before the game starts
  // moving, so every run starts from the same state; results left on window.__checks.
  if (params.has('check')) {
    const only = params.get('check')?.split(',').filter(Boolean);
    const out = window as unknown as { __game: Record<string, unknown>; __checks: unknown };
    try {
      const { runChecks } = await import('./dev/checks');
      out.__checks = await runChecks(out.__game, only?.length ? only : undefined);
    } catch (err) {
      out.__checks = { error: String((err as Error)?.stack ?? err) };
    }
  }

  hud.show(debug);
  // Not connected to Page Visibility: dt is clamped below, which already
  // absorbs the jump after a tab switch.
  const timer = new THREE.Timer();
  let locationTimer = 0;
  let waterTimer = 0, waterInView = true;
  const viewDir = new THREE.Vector3();

  // ?prof: how long each part of a frame takes (ms a frame, averaged since the last read of
  // window.__prof.read()), and the graphics card's time for the drawing where it can tell (ISSUES F9).
  const prof = params.has('prof') ? new FrameProfile(renderer) : null;
  (window as unknown as { __prof: unknown }).__prof = prof;
  renderer.setAnimationLoop(() => {
    prof?.start();
    // performance.now() rather than the rAF timestamp: a frame queued while
    // the page was hidden can carry a stale timestamp, giving a negative delta
    // that would run the simulation backwards.
    timer.update();
    const raw = timer.getDelta();
    resolution.tick(raw);
    const dt = THREE.MathUtils.clamp(raw, 0, 0.05);

    if (input.consume('KeyT') && tour.length) {
      if (riding) alight();
      const stop = tour[tourIndex++ % tour.length];
      teleportTo(stop.name);
    }
    if (input.consume('KeyH')) hud.toggleHelp();

    const ridden = riding ? traffic.bus(riding) : null;
    if (riding && !ridden) alight();
    const fPressed = input.consume('KeyF'), gPressed = input.consume('KeyG');
    if (ridden) {
      if (gPressed) seizeWheel();
      else if (fPressed) {
        if (Math.abs(ridden.speed) < 0.6) alight();
        else hud.flash('车还没停稳，师傅不开门');
      }
    } else if (fPressed || gPressed) {
      if (driver) { if (fPressed) exit(); }
      else {
        const px = player.position.x, py = -player.position.z, pz = player.position.y;
        const bus = traffic.busNear(px, py, BUS_REACH, pz);
        if (bus && gPressed) hijack(bus.id);
        else if (bus && fPressed) {
          if (Math.abs(bus.speed) < 0.8) board(bus.id);
          else hud.flash('车在开，按 G 抢车');
        } else if (fPressed) {
          const parked = fleet.nearest(px, py, ENTER_REACH, pz);
          const moving = traffic.nearest(px, py, ENTER_REACH, pz);
          if (moving && (!parked || moving.distance < fleet.distanceToBody(parked, px, py))) hijack();
          else if (parked) enter(parked);
        }
      }
    }

    let heading: number;
    if (ridden && riding) {
      // A passenger: the view rides along with the bus.
      player.position.set(ridden.x, ridden.z, -ridden.y);
      heading = ridden.heading;
      view.follow(dt, ridden.heading, ridden.speed);
      view.update(dt, player.position);
      hud.setSpeed(ridden.speed);
      const where = ridden.atStop ? `${ridden.atStop}站到了` : ridden.nextStop ? `下一站：${ridden.nextStop}` : '';
      hud.setPrompt(`乘坐 ${ridden.route} 路${where ? ` · ${where}` : ''}　按 F 下车 · G 抢方向盘`);
    } else if (driver) {
      driver.update(dt, input);
      const v = driver.vehicle;
      if (v.type === VehicleType.Bike) pedalPose(player.pose, driver.crank);
      // The player's position tracks the vehicle for the sun, map and labels.
      player.position.set(v.x, v.object?.position.y ?? 0, -v.y);
      heading = v.heading;
      view.follow(dt, v.heading, driver.speed);
      view.update(dt, player.position);
      hud.setSpeed(driver.speed);
      hud.setPrompt(Math.abs(driver.speed) < 1 ? '按 F 下车' : '');
    } else {
      player.update(dt, input, view.yaw);
      view.onFoot(player.heading, player.speed, player.bob, player.sprint);
      // A hard landing jolts the view.
      if (player.landed > 9) view.shake(Math.min(0.5, (player.landed - 9) * 0.05));
      player.landed = 0;
      view.update(dt, player.position);
      heading = player.heading;
      hud.setSpeed(null);
      const px = player.position.x, py = -player.position.z, pz = player.position.y;
      const near = fleet.nearest(px, py, ENTER_REACH, pz);
      const bus = traffic.busNear(px, py, BUS_REACH, pz);
      const moving = traffic.nearest(px, py, ENTER_REACH, pz);
      if (bus) hud.setPrompt(Math.abs(bus.speed) < 0.8 ? `${bus.route} 路${bus.atStop ? `（${bus.atStop}）` : ''}：按 F 上车 · 按 G 抢车` : '按 G 抢公交');
      else if (moving && (!near || moving.distance < fleet.distanceToBody(near, px, py))) hud.setPrompt(moving.type === VehicleType.Car ? '按 F 抢车' : moving.type === VehicleType.Bike ? '按 F 抢单车' : '按 F 抢电动车');
      else hud.setPrompt(near ? (near.type === VehicleType.Car ? '按 F 上车' : near.type === VehicleType.Bike ? '按 F 扫码骑单车' : '按 F 骑电动车') : '');
    }

    if (boundary) {
      const x = player.position.x, y = -player.position.z;
      if (inTown(x, y)) Object.assign(lastInside, { x, y });
      else if (driver) {
        Object.assign(driver.vehicle, lastInside);
        driver.speed = driver.slip = 0;
        fleet.sync(driver.vehicle);
        player.position.set(lastInside.x, player.position.y, -lastInside.y);
      } else player.teleport(lastInside.x, lastInside.y, player.heading);
    }

    const p = player.position;
    sun.position.copy(p).add(sunOffset);
    sun.target.position.copy(p);
    sky.position.copy(camera.position);

    const mapX = p.x, mapY = -p.z;
    prof?.lap('player, camera');
    locationTimer -= dt;
    if (locationTimer <= 0) {
      locationTimer = 0.25;
      const street = roads.nameAt(mapX, mapY);
      let landmark = '', best = LANDMARK_RADIUS;
      for (const poi of world.pois) {
        const d = Math.hypot(poi.x - mapX, poi.y - mapY);
        if (d < best) { best = d; landmark = world.names[poi.n]; }
      }
      // Inside a shop its name stands in for the landmark.
      const shop = driver || riding ? null : interiors.shopAt(mapX, mapY);
      hud.setLocation(street >= 0 ? world.names[street] : '', shop?.name ?? landmark);
    }
    prof?.lap('place name');
    minimap.draw(mapX, mapY, view.yaw, heading);
    prof?.lap('minimap');

    prof?.lap('signals');
    signals.update(dt);
    figures.begin(camera.position, timer.getElapsed());
    const who = ridden && riding
      ? { x: ridden.x, y: ridden.y, z: ridden.z, speed: ridden.speed, vehicle: null, riding }
      : { x: mapX, y: mapY, z: driver ? driver.vehicle.z : player.position.y, speed: driver ? driver.speed : player.speed, vehicle: driver ? driver.vehicle : null };
    traffic.update(dt, camera, who);
    prof?.lap('traffic');
    const knocked = crowd.update(dt, camera, who);
    prof?.lap('crowd');
    animals.update(dt, camera, who);
    boats.update(dt, mapX, mapY);
    fleet.update(dt, walls);
    fleet.lodUpdate(dt, camera.position);
    prof?.lap('animals, boats, fleet');
    // Anyone sat in a parked car that's been taken or shoved gets out and runs.
    for (const v of fleet.evicted.splice(0)) {
      const lx = Math.cos(v.heading), ly = Math.sin(v.heading), s = carLayout(v.model).seat.x > 0 ? 1 : -1;
      const spot = { x: v.x + lx * 1.4 * s, y: v.y + ly * 1.4 * s };
      walls.resolveCircle(spot, 0.35, v.z);
      crowd.spawnFleeing(spot.x, spot.y, traffic.occupantOf(v) ?? randomLook(), player.position.x, -player.position.z);
    }
    // Fallen leaves swirl up behind whatever the player drives over them, and a few round running feet.
    if (driver && Math.abs(driver.speed) > 1.5 && litter.at(driver.vehicle.x, driver.vehicle.y)) {
      const v = driver.vehicle;
      leaves.emit(v.x, v.y, v.z, Math.sin(v.heading) * driver.speed, -Math.cos(v.heading) * driver.speed, dt, 'gold');
    } else if (!driver && !riding && player.speed > 3 && litter.at(mapX, mapY)) {
      leaves.emit(mapX, mapY, player.position.y, Math.sin(player.heading) * player.speed, -Math.cos(player.heading) * player.speed, dt * 0.3, 'gold');
    }
    leaves.update(dt, (x, y) => terrain.heightAt(x, y));
    // The player's own car puffs too, if it burns petrol.
    if (driver && driver.vehicle.type === VehicleType.Car && !driver.vehicle.green) {
      const v = driver.vehicle, e = carLayout(v.model).exhaust;
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), lx = Math.cos(v.heading), ly = Math.sin(v.heading);
      exhaust.emit(v.x + lx * e.x + fx * e.z, v.y + ly * e.x + fy * e.z, v.z + e.y, fx * driver.speed, fy * driver.speed, -fx, -fy, Math.max(0, driver.accel), dt);
    }
    exhaust.update(dt, camera);
    // The player's own headlamps on the road (traffic has put down everyone else's).
    if (driver?.vehicle.object && (driver.vehicle.lamps?.x ?? (NIGHT.value > 0.3 ? 1 : 0)) >= 0.75 && driver.vehicle.type !== VehicleType.Bike) {
      const v = driver.vehicle, o = v.object!;
      o.updateMatrixWorld();
      const [hw, hl] = sizeOf(v);
      headlights.add(o.matrixWorld, hl, v.type === VehicleType.Ebike ? 0.45 : hw / 0.9, v.type === VehicleType.Ebike ? 0.55 : 1);
    }
    headlights.end();
    fences.update(dt, mapX, mapY);
    prof?.lap('leaves, exhaust, fences');
    interiors.update(dt, camera, figures, timer.getElapsed(), { x: mapX, y: mapY });
    prof?.lap('interiors');
    // The player is drawn with everyone else, wherever its transform is (on foot, or on a scooter).
    if (player.object.visible && player.object.parent) {
      player.object.updateWorldMatrix(true, false);
      figures.add(player.object.matrixWorld, player.look, player.pose, driver ? undefined : terrain.heightAt(player.position.x, -player.position.z, player.position.y));
    }
    figures.end();
    prof?.lap('figures');
    // Bowling people over costs a little speed.
    if (knocked && driver) {
      driver.speed *= 0.85;
      view.shake(0.15 * knocked);
    }

    camera.updateMatrixWorld();
    cull.update(dt, camera);
    prof?.lap('cull');
    props.updateFar(camera);
    prof?.lap('far trees');
    signs.update(dt, camera);
    prof?.lap('signs');
    billboards?.update(timer.getElapsed());
    // Only when some water is in view: most street views have none.
    waterTimer -= dt;
    if (waterTimer <= 0) {
      waterTimer = 0.25;
      camera.getWorldDirection(viewDir);
      const fx = viewDir.x, fz = viewDir.z, fl = Math.hypot(fx, fz) || 1;
      const ux = fx / fl, uz = fz / fl;
      waterInView = false;
      for (const d of [4, 12, 25, 45, 75, 120, 180, 260]) {
        for (const s of [-0.7, -0.35, 0, 0.35, 0.7]) {
          const x = camera.position.x + ux * d - uz * s * d, z = camera.position.z + uz * d + ux * s * d;
          if (terrain.inWater(x, -z)) { waterInView = true; break; }
        }
        if (waterInView) break;
      }
    }
    // Everything moved this frame (and whatever was streamed in) in place, once, for both views.
    scene.updateMatrixWorld();
    prof?.gpuBegin();
    if (!tweaks.noReflection) reflection?.render(renderer, scene, camera, waterInView);
    prof?.lap('reflection');
    if (grade && !tweaks.noGrade) grade.render(renderer, scene, camera);
    else renderer.render(scene, camera);
    prof?.gpuEnd();
    prof?.lap('render');
    hud.tick(dt, `${renderer.info.render.calls} calls · ${Math.round(renderer.info.render.triangles / 1000)}k tris · ${resolution.scale.toFixed(2)}x · (${mapX.toFixed(0)}, ${mapY.toFixed(0)})`);
    input.endFrame();
  });
}

main().catch((err: unknown) => {
  console.error(err);
  new Hud().fail(err instanceof Error ? err.message : String(err));
});
