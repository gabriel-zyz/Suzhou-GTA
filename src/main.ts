import { stationName } from './metro/network';
import { Metro } from './metro/metro';
import { reserveEntrances } from './metro/sites';
import * as THREE from 'three';
import './style.css';
import { ColourGrade } from './grade';
import { Environment, PBR, SKY_BAKE, STREET_LAYER, StreetCube, surface as shadedSurface, swapKit } from './world/shading';
import { hedgeSample } from './world/realGreens';
import { installCascades, nearCascadeLight } from './world/cascades';
import { CLOUD_SHADE, CLOUD_SHADE_ON, HAZE_NEW, KNOB as REAL_KNOB, REAL, installReal, realEnv, realLight, softRadius } from './world/realLook';
import { MeshBuilder, batchStatic } from './world/meshBuilder';
import { groundDetail } from './world/surfaceDetail';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { buildBuildings, setDarkHalls } from './world/buildings';
import { loadBeisi, loadFangta, loadMuseum, loadPanmen, loadRuiguang, loadSanqing, loadShizilinGarden, loadShizilinRockery, loadShuangta, loadZhuozhengGarden, loadZhuozhengGate, museumModel } from './world/beisiModel';
import { shizilinVisit } from './world/shizilinVisit';
import { zhuozhengLedgeBank, zhuozhengVisit } from './world/zhuozhengVisit';
import { museumHallOf, museumOpenAt, museumShutDoors } from './world/museumHall';
import { RuiguangLegend } from './world/ruiguangLegend';
import { buildGround } from './world/ground';
import { PJ_BENCH_TOP, WaterReflection, addBankWorks, buildCanals, collectDeckTarmac, pjBenchSpots, type BankLadder, type RiverStep } from './world/canals';
import { addViaducts } from './world/viaducts';
import { buildSkyline, CBD_LIT, CBD_SHOW, cbdAt, loadSkylineData, SHOW_ON, SHOW_TIME, showOnAt, SKY_HORIZON, SKY_TOP } from './world/skyline';
const SHOW_T0 = Number(new URLSearchParams(location.search).get('showt') ?? -1);
import { buildMarkings } from './world/markings';
import { Pavements } from './world/pavements';
import { PAVEMENT_TOP } from './world/surfaceLevels';
import { Boats } from './world/boats';
import { DistanceCull } from './world/distanceCull';
import { HorizonCull } from './world/horizonCull';
import { gridCell, splitInstanced } from './world/splitMesh';
import { Terrain, WATER_LEVEL } from './world/terrain';
import { TREE_DETAIL_DISTANCE, buildProps, lanternsAshore } from './world/props';
import { Signs, signGlows } from './world/signs';
import { ShopFronts, STEP } from './world/shopfronts';
import { LANTERN_SWAY, buildLanternCaps, buildLanternGlow } from './world/frontKit';
import { buildBusStops } from './world/busStops';
import { buildAmenities } from './world/amenities';
import { keepWalkwaysClear } from './world/walkways';
import { dockPads } from './world/dockPads';
import { buildPoles } from './world/poles';
import { TurnLanes } from './world/turnLanes';
import { buildLaneSigns } from './world/laneSigns';
import { buildSites } from './world/sites';
import { buildStreetFinds } from './world/streetFinds';
import { GUSTS, TV_ON, updateGusts } from './world/wind';
import { buildDutySites } from './world/dutySites';
import { addCompoundGates, addGardenWalls, addStreetWalls, addYardWalls, buildGardenDetails } from './world/gardenWalls';
import { addEstateGates, buildEstateGatePlaques } from './world/estateGates';
import { addScenicGates, buildScenicBoards, clearMuseumForecourt, clearShizilinGateFront, gardenNameAt, gardensShut, museumForecourtPad, museumQueue, scenicLanding } from './world/scenicGates';
import { buildDanceHall } from './world/danceHall';
import { addCampusGates, addCityWalls, addTempleHalls, buildGateSigns, clearPanmenTrees, panmenPads, passageVaults } from './world/landmarkGates';
import { Overhead } from './world/overhead';
import { RampartIndex, rampartPads } from './world/ramparts';
import { buildStreetMarks } from './world/streetMarks';
import { boxesInTown, buildBillboards, chainLooks } from './world/billboards';
import { AD_SCREENS, paintBusAd } from './world/adPaint';
import { buildWires } from './world/wires';
import { addArchways, archwayColliders, buildArchwayPlaques } from './world/archways';
import { buildGuanqianOutlines } from './world/guanqianNight';
import { GuanqianSitters, guanqianBusy } from './world/guanqianSitters';
import { buildXuanmiaoCourt, xuanmiaoShadeTrees, xuanmiaoWorship } from './world/xuanmiao';
import { buildMeiluo } from './world/meiluo';
import { buildTaijianSigns, clearEastEaves } from './world/taijian';
import { beijuBalls, buildBeiju, makeRoomForTowers } from './world/beiju';
import { buildGongxiang, gongxiangColliders } from './world/gongxiang';
import { addYiyuan, buildYiyuan, yiyuanClearNeighbour, yiyuanColliders, yiyuanHedges, yiyuanHouse } from './world/yiyuan';
import { WS_WALK_QUIET, wangshiClear, wangshiLamps, wangshiPads, wangshiReplaced, wangshiWalkRoads } from './world/wangshi';
import { addCanglang, buildCanglang, canglangAprons, canglangClear, canglangClosedBoxes, canglangWestEnd, canglangColliders, canglangPads, canglangReplaced, addGardenLamps } from './world/canglang';
import { buildDaoxiang } from './world/daoxiang';
import { buildGuanqianTileShop } from './world/guanqianTileShop';
import { buildPingjiangBanners, buildPingjiangFronts, buildPingjiangGalleries, buildPingjiangNight, buildPingjiangPosts, buildPingjiangGate, buildPingjiangBackWalls, pingjiangSigns, pingjiangShadeTrees } from './world/pingjiang';
import { buildLandmarks, loadZhuozhengRocks } from './world/landmarks';
import { addCivic, civicColliders } from './world/civic';
import { loadWorld } from './world/load';
import { loadMocap } from './people/mocap';
import { loadAvatars, loadBodies, setAvatarHdGpu } from './people/bodyMesh';
import { RoadIndex, WallCollider } from './world/collision';
import { Boundary, buildBarricades } from './world/boundary';
import { LaneFences } from './world/laneFences';
import { GreenBelts } from './world/greenBelts';
import { BALL_RADIUS, PavedStreets } from './world/pavedStreets';
import { LeafSpray } from './world/leafSpray';
import { LeafLitter } from './world/leafLitter';
import { addCorridors } from './world/corridors';
import { reflectInRail, railReflection } from './world/railwayLight';
import { RailwayCrowd } from './world/railwayCrowd';
import { loadRailway, moveRailway } from './world/railway';
import { buildStationSquare, ownBanks, stationMap } from './world/station';
import { Ferry } from './world/ferry';
import { Input } from './player/input';
import { FOOT_BRAKE, Player } from './player/player';
import { Rescue } from './player/rescue';
import { FrameProfile } from './dev/frameProfile';
import { Resolution } from './resolution';
import { quality } from './quality';
import { halveFresh, halveTextures, halved } from './world/textureSize';
import { NEAR_FOLLOW, ThirdPersonCamera } from './player/camera';
import { GroundBits } from './world/groundBits';
import { Minimap } from './minimap';
import { BigMap } from './bigmap';
import { PauseMenu } from './pause';
import type { ControlMode } from './controls';
import { Router } from './world/router';
import { Shops } from './world/shops';
import { Interiors } from './world/interiors';
import { HEADLAMPS, LAMPS, NIGHT, SHOPS_OPEN, WINDOWS, setNight } from './world/night';
import { CLOUD, FOG, MIST, PUDDLE, RAIN, Weather, mistAt, parseWeather, weatherName } from './world/weather';
import { FX_ON, WATER_KNOB, WIND, updateWind } from './world/waterFx';
import { CarShadows } from './vehicles/carShadow';
import { L, place as placeName, route as routeName } from './lang';
import { RainStreaks } from './world/rain';
import { RainCover } from './world/rainCover';
import { Clock, Daylight, MINUTES_PER_SECOND, dayOfYear, parseTime } from './world/clock';
import { LampPools, SignStreaks } from './world/lampPools';
import { LampLight, ShopLight, withLampLight } from './world/lampLight';
import { buildClutterShadows, buildLaneClutter, planLaneClutter } from './world/laneClutter';
import { Steam } from './world/steam';
import { FallingLeaves } from './world/fallingLeaves';
import { NightTrim } from './world/nightTrim';
import { CruiseBoats } from './world/cruise';
import { Fleet, addKick, contact, plateLamp, sizeOf, type Mover, type Vehicle } from './vehicles/fleet';
import { Headlights } from './vehicles/headlights';
import { Driver, type Collidable } from './vehicles/drive';
import { BIKE, VehicleType, isCycle, lieLift, wheelSpots } from './vehicles/models';
import { BUS, BUS_ADS, BUS_DRIVER, BUS_SEATS, BUS_STANDS, paintBusAds } from './vehicles/bus';
import { BUS_SEATED, TRAFFIC_CLOCK, Traffic, WAITING } from './vehicles/traffic';
import { Exhaust } from './vehicles/exhaust';
import { Skids } from './vehicles/skids';
import { Undershadows } from './vehicles/undershadow';
import { Bits, Flames } from './vehicles/fire';
import { Wrecks, holdDoor } from './vehicles/wreck';
import { CARS, PEDICAB_SHIFT, carLayout, carShape } from './vehicles/cars';
import { Signals } from './vehicles/signals';
import { RoadGraph, type GraphEdge } from './world/roadGraph';
import { DRIVING, DRIVING_CAB, EBIKE_SEAT, FOOT_LEAN, FigureBatch, RIDING, newFooting, pedalPose, randomLook, ridePose, standPose, uploadSkinRows, type Footing, type Look, type Pose } from './people/figures';
import { cycleKind } from './vehicles/cycles';
import { BUS_DOOR_SPOT, DOOR_OPEN, busJack, busOff, busOn, carIn, carOut, cycleLift, cycleOff, cycleOn, liftSpot, standing, startSpot, type BusPlace, type CycleKind, type Move, type Walker } from './people/boarding';
import { copyMocap, newMocapPose } from './people/mocap';
import { BODY } from './people/body';
import { Animals } from './people/animals';
import { Crowd, PERSON_MASS } from './people/crowd';
import { Ragdoll, Ragdolls, seatedRest } from './people/ragdoll';
import type { WaterExits } from './people/swim';
import { StreetPosts } from './world/posts';
import { Hud } from './hud';
import { TitleCamera, TitleScreen } from './title';
import { BUS_STOP_STRIDE, BuildingStyle, RoadClass } from './world/types';

/** The compact old town, the only map the game loads (docs/ROADMAP.md). */
const REGION = 'suzhou-mini';
/** Stops for the T-key tour, in order. Names missing from the data are skipped. */
/**
 * Stops for the T-key tour, in order; each lands before the place's real gate, facing it (ISSUES B126, scenicGates.ts).
 * 盘门 and 瑞光塔 share 盘门景区's one way in from the town. Names missing from the data are skipped.
 */
const TOUR = ['观前街', '拙政园', '狮子林', '苏州博物馆', '平江路', '北寺塔', '双塔', '沧浪亭', '网师园', '怡园', '苏州文庙', '盘门景区', '山塘街', '阊门'];
const LANDMARK_RADIUS = 80;
/** How close (m) to a vehicle's body the player must be to get in. */
const ENTER_REACH = 1.6;
/** How near the middle of a bike or scooter lying in the road (it lies a metre to one side of it) F picks it up from (m). */
const FALLEN_REACH = 2.4;
/** How close to a bus the player must be to board it or take it. */
const BUS_REACH = 2.6;
/** Within this (m) of a taxi with no fare in it, G hails it (ISSUES P49). */
const TAXI_REACH = 4;
/** Average speeds (m/s) a skipped ride is reckoned at, to put the clock on by it (ISSUES B124): a town bus with its stops
 * and lights (about 18 km/h), a taxi through the old town (about 25 km/h). */
const BUS_PACE = 5, TAXI_PACE = 7;
/** Riding a bus: the camera this far from the seat (m), this far over the hips, and round to the side they sit on (rad, a little back from square on, clear of the window posts): to see in through the windows (ISSUES P49). */
const BUS_RIDE_CAMERA = [4.6, 0.25, Math.PI / 2 + 0.3];
/**
 * A taxi's fare (元) for a ride of `km`: 10 for the first 3 km and 3 fuel surcharge, 1.8 a km on, half as much
 * again past 5 km (the empty run back). As 吴江区政府 put it in 2025-12 (its taxis joined the 苏州城区 tariff;
 * ISSUES B124; the old guide of about 2012 had no surcharge).
 */
const taxiFare = (km: number) => Math.round(10 + 3 + Math.max(0, Math.min(km, 5) - 3) * 1.8 + Math.max(0, km - 5) * 2.7);
/** Seconds between looks at whether there's something ahead to climb over (the key hint, ISSUES P48); within this (m) of river steps or a ladder, swimming, they're pointed out. */
const VAULT_HINT_EVERY = 0.12;
const SHORE_HINT = 8;
/** Getting out going faster than this (m/s) is jumping out (ISSUES P26). */
const BAIL_SPEED = 2.5;
/** Drivers can be pulled out of cars and buses going no faster than this (m/s), riders off scooters and bikes this. */
const JACK_SPEED = 3.5;
const JACK_RIDER_SPEED = 6;
/**
 * Traffic going slower than this (m/s: stopped at the lights) is held up: the player walks to the
 * door and pulls the driver out by the collar, or a rider off sideways (ISSUES P29); moving, they're
 * yanked out on the spot as before.
 */
const JACK_STILL = 0.8;
/** Off a bike or scooter faster than this (m/s) the legs can't run it out: down they go (ISSUES P30). */
const RUN_OFF = 6;
/** Walking up to a vehicle to get in (ISSUES P29): how fast (m/s), and how long before setting off on the move from wherever they've got to (s). */
const APPROACH_PACE = 1.6, APPROACH_TIME = 4;
/** Getting no nearer the spot to get on from than this (m) for this long (s): start the move from there. */
const STALL_NEAR = 0.4, STALL_TIME = 0.12;
/** A bus's door can be stepped up into from further off (a flower box or a post on the kerb in the way, ISSUES P49). */
const BUS_STALL_NEAR = 1.2;
/** A car door with less room to open than this (rad: a wall, a car alongside) can't be got in or out of. */
const DOOR_ROOM = 0.75;
/** What the fare box says as you get on. */
const FARES: [string, string][] = [['嘀——苏州市民卡', 'Beep — Suzhou citizen card'], ['投币2元，不设找零', '¥2 in the box, no change given'], ['嘀——学生卡', 'Beep — student card'], ['嘀——老年卡？您看着不像啊', 'Beep — senior card? You don’t look it'], ['扫码乘车，嘀', 'Scan the QR code… beep']];
const WALK_CAMERA_HEIGHT = 1.6;
/**
 * Where the bonnet view sits (V, ISSUES P46): over a car's bonnet just ahead of the windscreen; ahead of a
 * bus's windscreen at the driver's eyes; over the bars of a two- or three-wheeler, at the rider's eyes.
 */
/** The eyes' view riding: on a bus seat, from the hips (m forward, up); on the ferry, at the bow from the deck amidships (ISSUES P46). */
const SEAT_HOOD = { fwd: 0.1, up: 0.72 }, FERRY_HOOD = { fwd: 4.2, up: 1.6 };
function hoodOf(v: Vehicle, handling: { hl: number }): { fwd: number; up: number } {
  if (v.type === VehicleType.Bus) return { fwd: handling.hl + 0.05, up: 2.25 };
  if (v.type !== VehicleType.Car) return { fwd: 0.4, up: 1.45 };
  const def = CARS[v.model], l = carLayout(v.model);
  if (l.ride || def?.trike) return { fwd: l.hl * 0.45, up: 1.5 };
  return { fwd: l.hl * 0.36, up: (def?.h ?? 1.45) * 0.74 };
}
// Blue overhead, a blue-grey haze at the horizon (docs/art-style.html; world/clock.ts's day look).
const SKY = { top: '#5a8fc8', horizon: '#9db4ca', fog: '#8fa7c2' };
/** How strong the colour grade is (0-1); ?grade=0..100 overrides it. */
const GRADE = 0.6;
/** How much brighter the picture is exposed by night (the eye used to the dark, ISSUES B125). */
const NIGHT_EXPOSURE = 0.8;
/** How far the city is drawn (the buildings' cull distance). */
const FOG_FAR = 2200;
/**
 * The clear-weather fog (art-style「远处的简化」, ISSUES B86): the air's blue from 30 m on, everything the haze's
 * colour by 1900 m, so the far streets go bluer and fainter, layer on layer.
 */
const AIR = { near: 60, far: 1900 };
/** The morning mist (weather.ts MIST): 25 m clear to all mist by 800 m. */
const MIST_AT = { near: 25, far: 800 };
/** Parked vehicles nearer than this show in full detail, further off as plain stand-ins. */
const VEHICLE_DETAIL_DISTANCE = 240;

/** How much the night's clouds show (B125 0.75; B274 fainter, ?rncloud; ?rnight=0 as before). */
const NIGHT_CLOUD = Number(new URLSearchParams(location.search).get('rncloud') ?? (new URLSearchParams(location.search).get('rnight') === '0' ? 0.75 : 0.4));
/** The day the cloud shadows' layer was placed for (B274). */
let cloudShadeDay = -1;
/** The sky's sun, small clouds and evening band (createSky, ISSUES B270); `?rsky2=0` as before. */
const SKY2 = new URLSearchParams(location.search).get('rsky2') !== '0';
/** How much of a clear sky the small clouds take: where their noise starts (?rcloudat: 0.62, lower more cloud) and how opaque (?rcloud). */
const SKY_CLOUD_AT = Number(new URLSearchParams(location.search).get('rcloudat') ?? 0.64);
const SKY_CLOUD = Number(new URLSearchParams(location.search).get('rcloud') ?? 0.85);
/** The sun's disc and glow, a multiplier (?rsunvis). */
const SKY_SUN = Number(new URLSearchParams(location.search).get('rsunvis') ?? 1);

function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color(SKY.top) }, horizon: { value: new THREE.Color(SKY.horizon) }, cloud: { value: new THREE.Color('#ffffff') }, cover: { value: 0 },
      night: { value: 0 }, drift: { value: new THREE.Vector2() },
      moonDir: { value: new THREE.Vector3(0, -1, 0) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonVis: { value: 0 },
      sky2: { value: SKY2 ? 1 : 0 }, skyBake: SKY_BAKE, sunVis: { value: 0 }, sunCol: { value: new THREE.Color() }, twi: { value: 0 },
      drift2: { value: new THREE.Vector2() }, cumulus: { value: new THREE.Vector2(SKY_CLOUD_AT, 0) },
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // Thin streaks of cloud low over the horizon, drawn from value noise on a plane over the town.
    // Overcast (world/weather.ts): the cloud spread over the whole sky, in heavier and lighter patches.
    // By night (ISSUES B125): broken cloud over the whole sky, lit from below by the town and drifting, and the
    // moon where it is that night, its phase drawn from where the sun is, behind the clouds.
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 cloud; uniform float cover; varying vec3 vDir;
      uniform float night; uniform vec2 drift; uniform vec3 moonDir; uniform vec3 sunDir; uniform float moonVis;
      uniform float sky2; uniform float skyBake; uniform float sunVis; uniform vec3 sunCol; uniform float twi; uniform vec2 drift2; uniform vec2 cumulus;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        float up = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizon, top, pow(up, 0.45));
        vec2 p = vDir.xz / (vDir.y + 0.08) * vec2(0.6, 1.9) + drift2 * vec2(1.7, 4.0) * sky2;
        float n = noise(p) * 0.5 + noise(p * 2.1) * 0.3 + noise(p * 4.3) * 0.2;
        // Kept low over the horizon and thin (ISSUES B95): a clear day mustn't read as overcast.
        float streak = smoothstep(0.55, 0.85, n) * smoothstep(0.0, 0.06, up) * (1.0 - smoothstep(0.10, 0.28, up));
        c = mix(c, cloud, streak * 0.2);
        vec3 d = normalize(vDir);
        // The sky since 12-18 (ISSUES B270; ?rsky2=0 as before): the sun's disc and its glow, a few small clouds drifting
        // with the wind on a clear day, and the warm band over where the sun is at sunset and in the blue hour after.
        // None of it in the environment map's bake (skyBake 2), the sun not in the street cube's (1): the shade's light
        // and the windows' sheen as they were judged.
        float cum = 0.0;
        if (sky2 > 0.5) {
          vec2 hz = normalize(sunDir.xz + vec2(1e-4)), dz = normalize(d.xz + vec2(1e-4));
          float az = max(dot(dz, hz), 0.0);
          c += vec3(0.85, 0.36, 0.12) * twi * pow(az, 3.0) * exp(-max(d.y, 0.0) * 6.0) * 0.6;
          float dayK = (1.0 - night) * (1.0 - cover) * step(skyBake, 1.5);
          if (dayK > 0.0 && d.y > 0.0) {
            vec2 cp = d.xz / (d.y + 0.1) * 1.1 + drift2;
            float cn = noise(cp) * 0.5 + noise(cp * 2.03 + 1.7) * 0.25 + noise(cp * 4.1 + 3.1) * 0.15 + noise(cp * 8.3 + 5.3) * 0.1;
            cum = smoothstep(cumulus.x, cumulus.x + 0.09, cn) * smoothstep(0.03, 0.16, d.y) * cumulus.y * dayK;
            float towardSun = 0.5 + 0.5 * dot(d, sunDir);
            // (Brighter than the pale sky round them, most on the side toward the sun; grey where thickest, underneath.)
            vec3 cc = cloud * mix(0.95, 1.4, towardSun) * mix(1.0, 0.8, smoothstep(0.08, 0.25, cn - cumulus.x));
            c = mix(c, cc, cum);
          }
          float sunK = sunVis * step(skyBake, 0.5);
          if (sunK > 0.0) {
            float ang = acos(clamp(dot(d, sunDir), -1.0, 1.0));
            float disc = 1.0 - smoothstep(0.0085, 0.011, ang);
            c += sunCol * sunK * ((exp(-ang / 0.045) * 0.5 + exp(-ang / 0.3) * 0.12) + disc * 8.0) * (1.0 - 0.85 * cum);
          }
        }
        // The moon: a disc about twice its real size (as games draw it), its lit side towards the sun, grey seas
        // on it, a soft halo round it; warmer and dimmer low down in the haze.
        float toMoon = dot(d, moonDir);
        float glowAt = moonVis * exp(-acos(clamp(toMoon, -1.0, 1.0)) / 0.06);
        c += vec3(0.5, 0.48, 0.44) * 0.1 * glowAt;
        if (moonVis > 0.0 && toMoon > 0.999) {
          const float R = 0.011;
          vec3 t = d - moonDir * toMoon;
          float rr = length(t) / R;
          vec3 a = normalize(cross(moonDir, abs(moonDir.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
          vec2 st = vec2(dot(t, a), dot(t, cross(a, moonDir))) / R;
          vec3 n = t / R - moonDir * sqrt(max(0.0, 1.0 - rr * rr));
          float lit = smoothstep(-0.04, 0.06, dot(n, sunDir));
          float seas = noise(st * 2.2 + 7.0) * 0.6 + noise(st * 5.0 + 3.0) * 0.4;
          float low = smoothstep(0.0, 0.25, moonDir.y);
          vec3 face = mix(vec3(1.3, 0.85, 0.55), vec3(1.0, 0.97, 0.9), low) * (0.95 - 0.4 * smoothstep(0.4, 0.7, seas));
          float disc = 1.0 - smoothstep(0.88, 1.0, rr);
          c = mix(c, face * (0.4 + 0.6 * low), disc * lit * moonVis);
        }
        // Broken cloud by night, paler where the town's glow catches it near the horizon, brighter by the moon.
        vec2 r = d.xz / (d.y + 0.12) * 0.55 + drift;
        float k = noise(r) * 0.5 + noise(r * 2.2) * 0.3 + noise(r * 4.7) * 0.2;
        float lump = smoothstep(0.42, 0.72, k) * smoothstep(-0.02, 0.1, d.y);
        vec3 lit = cloud * (0.7 + 0.45 * k) * (0.8 + 0.4 * (1.0 - up)) + vec3(0.6, 0.6, 0.62) * 0.6 * glowAt;
        c = mix(c, lit, night * lump * ${NIGHT_CLOUD.toFixed(3)} * (1.0 - cover));
        vec2 q = vDir.xz / (vDir.y + 0.15) * 0.9 + drift2 * 1.5 * sky2;
        float m = noise(q) * 0.55 + noise(q * 2.3) * 0.3 + noise(q * 5.1) * 0.15;
        c = mix(c, cloud * (0.82 + 0.25 * m), cover * smoothstep(-0.05, 0.08, vDir.y));
        gl_FragColor = vec4(c, 1.0);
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
  // Where the loading's time goes, ms from the page's start (scripts/load-profile.mjs prints them; ISSUES F25).
  const loadMarks: Record<string, number> = ((window as unknown as { __loadMarks: Record<string, number> }).__loadMarks = { main: Math.round(performance.now()) });
  const hud = new Hud();
  const title = new TitleScreen();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  // There are no keys to play with on a phone, and the whole town takes more memory than a phone's
  // browser allows (Safari reloads the page): say so up front, and load only if asked to (or ?force).
  if (isHandheld() && !params.has('force')) {
    await hud.ask(L('暂不支持手机和平板：游戏要用键盘和鼠标操作，整座古城载入后也超出了手机浏览器的内存，页面会被关掉。请用电脑上的浏览器打开。', 'Phones and tablets aren’t supported: the game needs a keyboard and mouse, and the whole old town is more than a phone browser’s memory can hold, so the page would be closed. Please open it in a desktop browser.'), L('仍然尝试载入', 'Try loading anyway'));
  }

  // The stencil buffer cuts the canals out of the ground (see world/canals.ts).
  // With the colour grade on, the scene is antialiased in its off-screen buffer (grade.ts), not on screen.
  // (Made before the loading starts: the compressed textures are transcoded for this card, ISSUES F20.)
  const gradeParam = params.get('grade');
  const renderer = new THREE.WebGLRenderer({ antialias: gradeParam === '0', powerPreference: 'high-performance', stencil: true });
  // Drawing pixels per CSS pixel: as Resolution (resolution.ts) sets it, from 1 to start with.
  const resParam = params.has('res') ? Number(params.get('res')) : params.has('check') ? 1 : undefined;
  renderer.setPixelRatio(resParam ?? Math.min(window.devicePixelRatio, 1));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The shadow maps are drawn once a frame, for the main pass (needsUpdate below); the canals' mirror pass, drawn
  // before it, keeps the last frame's (ISSUES B102: with two cascades a second drawing of them each frame showed).
  renderer.shadowMap.autoUpdate = false;
  // No tone mapping here: the scene is drawn in linear light into the pass's buffer, which maps it (ACES, grade.ts).
  renderer.toneMapping = THREE.NoToneMapping;
  // The KTX2 textures' loader (three's Basis transcoder, in public/basis); ?ktx2=0 for the WebP files.
  const ktx2 = params.get('ktx2') === '0' ? Promise.resolve(null) : Promise.resolve(new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer));
  // The motion-captured clips (people/mocap.ts) load alongside the town and are in before anyone
  // moves, so every run starts the same; without them people move by the made-up swing.
  const clips = loadMocap().catch((e) => console.warn('mocap: clips not loaded, moving by the swing', e));
  // The people's bodies (people/bodyMesh.ts); without them they're drawn from the old parts.
  const shapes = loadBodies().catch((e) => console.warn('body: bodies not loaded, drawing the parts', e));
  // The Rocketbox avatars people are drawn as (people/avatars.ts); without them, the painted bodies.
  const dressed = loadAvatars(undefined, ktx2).catch((e) => console.warn('avatars: not loaded, drawing the painted bodies', e));
  // The Industrial Park's real towers for the skyline (world/skyline.ts); without them, generated ones.
  const park = loadSkylineData();
  // 北寺塔's Blender model (world/beisiModel.ts, ISSUES B191), in before the streets are built; without it the old pagoda.
  const beisi = loadBeisi();
  // 瑞光塔's the same way (ISSUES B196).
  const ruiguang = loadRuiguang();
  // 双塔's, one model for both towers (ISSUES B199).
  const shuangta = loadShuangta();
  // 方塔's (ISSUES B200).
  const fangta = loadFangta();
  // 玄妙观三清殿's (ISSUES B201; ?hall=old: the old generated hall).
  const sanqing = loadSanqing();
  // 苏州博物馆's, the whole museum in one model (ISSUES B202; ?museum=old: the old generated museum).
  const museum = loadMuseum();
  const stationBuilding = loadRailway();
  // 盘门's tower (ISSUES B204; ?panmen=old: the old generated tower).
  const panmen = loadPanmen();
  const zhuozhengGate = loadZhuozhengGate();
  const zhuozhengGarden = loadZhuozhengGarden();
  const zhuozhengRocks = loadZhuozhengRocks();
  const shizilinRockery = loadShizilinRockery();
  const shizilinGarden = loadShizilinGarden();
  const world = await loadWorld(REGION, (t, f) => {
    hud.setLoading(t);
    if (f !== undefined) title.progress(f * 0.6);
  });
  await clips;
  await shapes;
  await dressed;
  await beisi;
  await ruiguang;
  await shuangta;
  await fangta;
  await sanqing;
  await museum;
  await stationBuilding;
  await panmen;
  await zhuozhengGate;
  await zhuozhengGarden;
  await shizilinRockery;
  await shizilinGarden;
  loadMarks.data = Math.round(performance.now());
  // 苏州博物馆's forecourt open paving, as photographed (ISSUES B202).
  clearMuseumForecourt(world);
  clearShizilinGateFront(world);
  // 盘门: no trees on the water gates' piers and the paved strip between them (ISSUES B204 盲判第一轮后).
  clearPanmenTrees(world);
  reserveEntrances(world);
  hud.setLoading(L('正在生成街区…', 'Building the streets…'));
  title.progress(null);
  await nextFrame();

  document.getElementById('app')!.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // The loops bring the world matrices up to date once a frame themselves (before the mirror and the picture
  // passes): the renderer needn't walk the scene's few thousand objects again on each of its passes (ISSUES F21).
  scene.matrixWorldAutoUpdate = false;
  scene.fog = new THREE.Fog(SKY.fog, AIR.near, AIR.far);
  const sky = createSky();
  // What the PBR surfaces mirror (world/shading.ts, ISSUES B94): the sky over a plain ground, re-baked as the sky changes.
  const environment = PBR ? new Environment(renderer, sky) : null;
  // The street in the glass (ISSUES B102): a small cube map of the town round the camera, a face a frame.
  const SHARE_PIPES = params.has('sharepipes');
  const streetCube = PBR ? new StreetCube() : null;
  scene.add(sky);

  // Soft daylight: a strong sky light and a warm sun (docs/art-style.html, 全局参数).
  const skyLight = new THREE.HemisphereLight('#c9d6e2', '#8a826f', 1.5);
  // Late-afternoon sun from the south-west.
  const sunOffset = new THREE.Vector3(-0.55, 0.62, 0.56).normalize().multiplyScalar(400);
  const shadowAhead = new THREE.Vector3(), shadowAt = new THREE.Vector3(), shadowU = new THREE.Vector3(), shadowV = new THREE.Vector3(), UP_Y = new THREE.Vector3(0, 1, 0);
  /** Half the near cascade's box (m). */
  const NEAR_SHADOW_REACH = 25;
  const sun = new THREE.DirectionalLight('#fff0d6', 4.2);
  sun.castShadow = true;
  // The map's size and reach go with the picture tier (applyQuality).
  sun.shadow.mapSize.set(2048, 2048);
  // (The light stands 400 m off along sunOffset: a slab 220 m either side of the target holds every caster that can
  // shade the box, instead of a 900 m column of the town through it; ISSUES B102.)
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 180, far: 620 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.08;
  // Dark shadows with a soft edge (the sun is most of the light now; the pass's tone mapping keeps the lit side).
  sun.shadow.intensity = 0.9;
  sun.shadow.radius = 2;
  // The near cascade of the sun's shadow (world/cascades.ts, ISSUES B102): a second map over the 50 m round the camera.
  installCascades();
  installReal();
  const sunNear = nearCascadeLight(quality.settings.shadowNear, NEAR_SHADOW_REACH);
  // The picture's buffer and pass (grade.ts), made before the town: the early compiles below are into its kind of buffer.
  const grade = gradeParam === '0' ? null : new ColourGrade(gradeParam ? Number(gradeParam) / 100 : GRADE, quality.settings.samples, quality.settings.post);
  // The town's shader programs asked of the graphics driver while the town is still being built (ISSUES F27): group by
  // group as each is made, so the driver's own threads compile them during the seconds the main thread spends on the
  // rest, instead of all at the end with the loading waiting on them (F25). Everything a program depends on has to be
  // as it will be when the picture is drawn, or another set is compiled and this one wasted: the patched chunks
  // (installCascades, installReal, above), the three lights (in the scene only for the call: their place among its
  // children is further down), the fog, the environment map's kind (a first bake, baked over by lightByClock), the
  // picture's buffer. scripts/load-fingerprint.mjs's programs and programSources say whether it was the same set.
  // Not on the tiers without shadows, which load as before (?noearly: so everywhere).
  const earlyDone = new Set<THREE.Object3D>();
  /** Groups folded into batched meshes further down (batchStatic): compiled after that, or their unbatched programs would be compiled for nothing. */
  const earlyHold = new Set<THREE.Object3D>();
  const EARLY = params.has('early') && !params.has('noprecompile') && quality.settings.shadows; // 试验（F27 未完成：程序数会变），默认关
  // (?check's fixed day never bakes the environment map: the programs there are the ones without it.)
  const earlyEnv = !(params.has('check') && parseTime(params.get('time')) === null && params.get('night') !== '1');
  const earlyCamera = new THREE.PerspectiveCamera();
  const earlyCompile = (...extra: THREE.Object3D[]) => {
    if (!EARLY) return;
    const fresh = [...scene.children, ...extra].filter((o) => !earlyDone.has(o) && !earlyHold.has(o));
    if (!fresh.length) return;
    const began = performance.now();
    if (environment && earlyEnv && !scene.environment) environment.update(renderer, scene, '(early)', (scene.fog as THREE.Fog).color, 1);
    const lights = [skyLight, sun, sun.target, sunNear, sunNear.target];
    scene.add(...lights);
    const out = renderer.getRenderTarget();
    if (grade) renderer.setRenderTarget(grade.target);
    for (const o of fresh) { earlyDone.add(o); renderer.compile(o, earlyCamera, scene); }
    renderer.setRenderTarget(out);
    scene.remove(...lights);
    // (Sent now: the commands would otherwise wait in the page's buffer until the main thread next comes up for air.)
    renderer.getContext().flush();
    loadMarks.early = (loadMarks.early ?? 0) + Math.round(performance.now() - began);
  };
  const t0 = performance.now();
  canglangAprons(world); // 沧浪亭街's herringbone on to the water, before anything reads the strips (canglang.ts, B247)
  canglangWestEnd(world); // the houses west of 沧浪亭: no doors on the water, windows only (canglang.ts, B247 第二批)
  setDarkHalls(canglangClosedBoxes(world)); // 沧浪亭's halls on the water dark by night (buildings.ts, B247 第二批)
  // 苏州博物馆's lobby, walked into, and its terrace over the pond (ISSUES B203): with the model only (the old drawn museum has no doors).
  const museumHall = museumModel() ? museumHallOf(world) : null;
  const gardenVisit = zhuozhengVisit(world);
  const lionVisit = shizilinVisit(world);
  // (怡园's 现实表 house for its gate row: the gate house stands in its place, yiyuan.ts, B246.)
  const yyHouse = yiyuanHouse(world);
  // (沧浪亭's 观鱼处: canglang.ts's pavilion stands in its place, B247.)
  const clReplaced = [...canglangReplaced(world), ...wangshiReplaced(world)]; // (and 网师园's office: wangshi.ts, B249)
  const gardenRooms = new Set([...(gardenVisit?.open ?? []), ...(lionVisit?.open ?? []), ...(yyHouse >= 0 ? [yyHouse] : []), ...clReplaced]);
  if (gardenVisit) scene.add(gardenVisit.glass());
  const lionRocks = lionVisit?.rockery();
  if (lionRocks) scene.add(lionRocks);
  const terrain = new Terrain(world, [...(museumHall ? [museumHall.terrace] : []), ...(gardenVisit?.landings ?? []), ...(lionVisit?.floors ?? [])]);
  gardenVisit?.connect(terrain);
  if (world.mounds?.length) terrain.setMounds(world.mounds);
  { const pad = museumForecourtPad(world); terrain.setPads([...(pad ? [pad] : []), ...(museumHall ? [museumHall.floorPad] : []), ...(gardenVisit?.pads ?? []), ...(gardenVisit?.floors ?? []), ...(lionVisit?.pads ?? []), ...panmenPads(world), ...canglangPads(world), ...wangshiPads(world)]); }
  terrain.setRamparts(new RampartIndex(rampartPads(world)));
  const boundary = world.boundary ? new Boundary(world.boundary) : null;
  const inTown = (x: number, y: number) => !boundary || boundary.contains(x, y);
  // Every shopfront is a shop with a room behind it: cut into the walls, walked into, fitted out.
  clearEastEaves(world); // 太监弄东段's tall lamps out past the tiled eave (taijian.ts, B244 第三批)
  makeRoomForTowers(world); // 人民商场's lift towers: the shops before them give way (beiju.ts, B244 第三批)
  yiyuanClearNeighbour(world); // 卡萨帝's boards come down: its sign band carries its name (yiyuan.ts, B246 第二批)
  canglangClear(world); // 沧浪亭's gallery and pavilion: the street's trees, lamps and poles out of them (canglang.ts, B247)
  wangshiClear(world); // 网师园's gate row, its paving and greens, its north door: what stood there out of the way (wangshi.ts, B248)
  addGardenLamps(world, wangshiLamps(world)); // 阔家头巷's lamps by the gate (wangshi.ts, B249)
  const shops = new Shops(world);
  const walls = new WallCollider(world, terrain, shops, museumHall, gardenRooms);
  if (gardenVisit) walls.addSolid(gardenVisit.walls);
  if (lionVisit) walls.addSolid(lionVisit.walls);
  // 苏州博物馆's front glass doors shut out of opening hours (ISSUES B203, 用户 12-02), never on the player inside.
  const museumDoors = museumHall ? museumShutDoors(museumHall) : null;
  if (museumDoors) scene.add(museumDoors);
  const roads = new RoadIndex(world, terrain.elevated);
  const anisotropy = Math.min(quality.loaded.anisotropy, renderer.capabilities.getMaxAnisotropy());
  const dry = (x: number, y: number) => !terrain.inWater(x, y);
  // Traffic and walkers stay on their own side of the town's edge.
  const graph = new RoadGraph(world, terrain.elevated, boundary ? (pts) => boundary.crossesLine(pts) : undefined);
  // 苏州站南广场 across the moat (ISSUES B74): reached by Line 4 or the ferry from 平门码头; walked over by travellers.
  const station = terrain.station;
  const square = station ? buildStationSquare(station, terrain, world, anisotropy) : null;
  const stationBanks = station ? ownBanks(world, station) : null;
  if (square) {
    graph.addPaths(square.paths);
    walls.addSolid(square.colliders);
    world.trees = world.trees.concat(square.trees);
  }
  /** Where the player may be: in the town, or on the station's square and its landing. */
  const atStation = (x: number, y: number) => !!station && !inTown(x, y) && station.contains(x, y);
  // Raised pavements first: everything standing on them takes its height from the terrain.
  const pavements = new Pavements(graph, terrain);
  pavements.setVerges(world.verges); // the ground behind them paved or planted (沿街不留裸地, vergeFill.mjs)
  // (And the public bike docks' pads, flush with the pavement: ISSUES V39.)
  const pads = dockPads(world);
  terrain.setPavements({ contains: (x, y) => pavements.contains(x, y) || pads.contains(x, y) }, PAVEMENT_TOP);
  // Traffic lights, and the zebra crossings through the medians at them.
  const signals = new Signals(graph, terrain, world.names);
  // Which way each lane into a junction goes: the arrows, the lane signs and the traffic all go by it (ISSUES R49).
  const turns = new TurnLanes(graph, signals);
  const laneSigns = buildLaneSigns(graph, signals, turns, terrain, anisotropy);
  scene.add(laneSigns.group);
  pavements.setGaps((x, y) => signals.onCrosswalk(x, y));
  // The planted belts between the motor lanes and the non-motor lanes (人民路), with their trees and lamps.
  const belts = new GreenBelts(graph, terrain, world, (x, y) => signals.onCrosswalk(x, y));
  walls.addHedges(belts.walls());
  // The pedestrian and stone streets, paved to the walls, with stone balls where traffic would come in.
  const paved = new PavedStreets(graph, terrain, world, walls, pavements);
  // 太监弄's and 北局's rows of stone balls at 邵磨针巷 (二级地标, beiju.ts; B244), with the rest.
  paved.balls.push(...beijuBalls(world, graph));
  walls.addSolid(paved.colliders());
  // The stone archways' posts and the temple gates' piers round 观前街.
  walls.addSolid(archwayColliders(world));
  walls.addSolid(gongxiangColliders(world)); // 乐群社会堂's porch and steps (gongxiang.ts, B245)
  walls.addSolid(yiyuanColliders(world)); // 怡园's corner and north walls, its fences, the kerb's rail (yiyuan.ts, B246)
  walls.addHedges(yiyuanHedges(world));
  walls.addSolid(canglangColliders(world)); // 沧浪亭's gallery, pavilion and its platform, the gate's trees (canglang.ts, B247)
  walls.addSolid(civicColliders(world));
  // The old estates' bike sheds, waste points, parcel lockers and fitness machines (ISSUES B65). (The street
  // furniture first measured on the pavements as drawn, slid along or left out where it leaves no room: T28.)
  const cleared = keepWalkwaysClear(world, pavements, graph, terrain);
  if (cleared.moved || cleared.dropped) console.info(`[walkways] ${cleared.moved} moved along, ${cleared.dropped} left out`);
  const amenities = buildAmenities(world, terrain, anisotropy);
  walls.addSolid(amenities.colliders);
  // Concrete utility poles and their lines down the lanes (ISSUES B67).
  const poles = buildPoles(world, terrain, anisotropy);
  walls.addSolid(poles.colliders);
  // Walk-ups having their walls done up: scaffolding, netting, a hoarding (ISSUES B69).
  const sites = buildSites(world, terrain, anisotropy);
  walls.addSolid(sites.colliders);
  // Hoardings, wall adverts and stalls the grid sweep found on the streets (ISSUES B115).
  const finds = buildStreetFinds(world, terrain, anisotropy);
  walls.addSolid(finds.colliders);
  // Hospitals, police and fire stations: their signs, bands and canopies (ISSUES B76).
  const dutySites = buildDutySites(world, terrain, anisotropy);
  walls.addSolid(dutySites.colliders);
  const leaves = new LeafSpray();
  scene.add(leaves.points);
  // People on a belt (its bus stop islands) stand a kerb up, as on the pavements.
  terrain.setPavements({ contains: (x, y) => pavements.contains(x, y) || belts.contains(x, y) || pads.contains(x, y) }, PAVEMENT_TOP);
  const planting = belts.planting();
  // (平江路's riverside row grown into one shade, B239: before the trunks are made things to hit and the trees drawn.)
  const shade = pingjiangShadeTrees(world, terrain);
  console.info(`[pingjiang] riverside trees: ${shade.grown} grown, ${shade.added} added`);
  // (玄妙观's court camphors grown into clumps of shade, B243: likewise before they are drawn.)
  const xmShade = xuanmiaoShadeTrees(world);
  console.info(`[xuanmiao] court trees: ${xmShade.grown} grown, ${xmShade.added} added`);
  world.trees = world.trees.concat(planting.trees);
  pavements.setTrees(world.trees);
  // Shop floors a step (STEP) above the pavement outside the door, the threshold slab drawn with the door (shopfronts.ts,
  // ISSUES B101); a shut shop's shutter comes down to the ground. A room over a park or a plaza is drawn clear of that
  // surface (shops.ts lift, absolute until now; from here relative to the floor).
  for (const s of shops.list) {
    s.floor = THREE.MathUtils.clamp(terrain.heightAt(s.cx + s.nx * 0.45, s.cy + s.ny * 0.45) + (s.closed ? 0 : STEP), 0, 0.45);
    if (s.lift !== undefined) s.lift = Math.max(0, s.lift - s.floor);
  }
  terrain.setFloors((x, y) => shops.roomAt(x, y)?.floor ?? station?.floorAt(x, y) ?? null);
  // What stands outside the shops (店面规范): solid, clear of where people walk; e-bikes for sale join
  // the parked vehicles and the lightboxes' lettering the signs, so both are planned before those.
  // 人民商场's lift towers stand before the shops are fitted out, so nothing put out on 北局 lands inside their glass (B244).
  const beiju = buildBeiju(world, (x, y) => terrain.heightAt(x, y), walls);
  const fronts = new ShopFronts(world, shops, graph, walls);
  walls.addSolid(fronts.colliders);
  // What the lanes' people keep along their walls: pots, bikes, a bucket and mop (laneClutter.ts, B273; ?rclutter=0 none).
  const clutter = planLaneClutter(world, { graph, terrain, pavements, belts, shops, solidNear: (x, y, r, skip) => walls.solidNear(x, y, r, skip) });
  walls.addSolid(clutter.colliders);
  // (Its e-bikes are parked ones, rideable, as the town's others: into the data before the fleet is made from it.)
  world.vehicles = (world.vehicles ?? []).concat(clutter.parked);
  console.info(`[clutter] ${clutter.items.length} things along the lanes' walls, ${clutter.parked.length / 5} e-bikes`);
  const clutterMesh = buildLaneClutter(clutter.items, (shader) => withLampLight(shader, 0.9));
  if (clutterMesh) scene.add(clutterMesh);
  // (Their soft dark on the ground, B273 review; ?rclutterao=0 none. A mesh a 300 m cell, hidden past 150 m.)
  let clutterShade: THREE.InstancedMesh[] = [];
  {
    const shade = buildClutterShadows(clutter.items);
    if (shade) { scene.add(shade); clutterShade = splitInstanced(shade, gridCell(300)); }
  }
  // Steam off the steamers out front, smoke off the grills (steam.ts, B273; ?rsteam=0 none).
  const steam = new Steam(fronts.steamers);
  scene.add(steam.mesh);
  // The shopfront lanterns glowing after dark (B238).
  let lanternCaps: THREE.InstancedMesh[] = [];
  {
    // (A mesh a 300 m cell, ISSUES F24: the whole town's lanterns were drawn every frame as one.)
    const glow = buildLanternGlow(fronts.lanterns);
    scene.add(glow);
    splitInstanced(glow, gridCell(300));
    // (Swinging, B273: the lanterns' caps, tassels and cords out of the shops' kits; the globe is the glow's shell.)
    if (LANTERN_SWAY && fronts.lanterns.length) {
      // (A mesh a 300 m cell as the glow's, hidden past 200 m: 1777 lanterns' caps drawn all together cost 0.4 ms at pj1,
      // in 100 m cells the draws cost as much, B273.)
      const caps = buildLanternCaps(fronts.lanterns);
      scene.add(caps);
      lanternCaps = splitInstanced(caps, gridCell(300));
    }
  }
  console.info(`[fronts] lanterns ${fronts.lanterns.length / 3}`);
  const ground = buildGround(world, terrain.elevated, anisotropy);
  const canals = buildCanals(world, terrain);
  let riverSteps: RiverStep[] = [];
  let ladders: BankLadder[] = [];
  const gardenStones = await zhuozhengRocks;
  const roughBankAt = gardenStones?.ledge.length ? zhuozhengLedgeBank(world) : undefined;
  const replacedHouses = new Set([...(gardenVisit?.replaced ?? []), ...(lionVisit?.open ?? []), ...(yyHouse >= 0 ? [yyHouse] : []), ...clReplaced]);
  // (B271 复修: the road bridges' tarmac in the street's asphalt material, wet as the street is; canals.ts collectDeckTarmac.)
  const deckTarmac = new MeshBuilder();
  const { group: buildings, details: buildingDetails, streamer: houseDetails } = buildBuildings(world, anisotropy, {
    shops,
    replaced: replacedHouses,
    inWater: (x, y) => terrain.inWater(x, y),
    extra: (chunkAt, detailAt) => {
      // River steps, ladders, embankments, railings, benches and bridges, laid out as the checks lay them (nodeWorld.ts).
      collectDeckTarmac(deckTarmac);
      ({ riverSteps, ladders } = addBankWorks(world, terrain, chunkAt, detailAt, stationBanks?.railed, roughBankAt));
      collectDeckTarmac(null);
      addViaducts(terrain, chunkAt);
      addGardenWalls(world, chunkAt);
      addYiyuan(world, chunkAt);
      addCanglang(world, chunkAt, terrain.decks);
      addYardWalls(world, chunkAt);
      addStreetWalls(world, chunkAt);
      addCompoundGates(world, chunkAt);
      addEstateGates(world, chunkAt);
      addScenicGates(world, chunkAt);
      gardenVisit?.addTo(chunkAt);
      lionVisit?.addTo(chunkAt);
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
  if (deckTarmac.triangleCount) {
    const deck = new THREE.Mesh(deckTarmac.build(), groundDetail(shadedSurface({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { roughness: 0.88 }), 'asphalt', anisotropy));
    deck.name = 'deck-tarmac';
    deck.receiveShadow = true;
    deck.matrixAutoUpdate = false;
    ground.add(deck);
  }
  earlyCompile(ground, canals, buildings, buildingDetails);
  const { group: landmarks, rocks } = buildLandmarks(world, terrain, gardenStones, lionVisit ?? undefined);
  // (平江路: one kind of sign to a shop, B237; before the signs are drawn.)
  const pjBanners = pingjiangSigns(world, shops);
  const signs = new Signs(world, anisotropy);
  // Lettered off the main thread (ISSUES F18); the checks count the boards drawn at once, so not for them.
  if (!params.has('check')) signs.paintOffThread();
  const keepProp = (x: number, y: number) => dry(x, y) && !terrain.deckAt(x, y), keepLamp = (x: number, y: number) => dry(x, y) || !!terrain.deckAt(x, y);
  const lanterns = lanternsAshore(planting.lamps.concat(world.lanterns ?? []), (x, y) => terrain.isOpenWater(x, y));
  const props = buildProps(world, { keep: keepProp, keepLamp, heightAt: (x, y) => terrain.heightAt(x, y), lanterns, anisotropy });
  // The trunks, lamp posts, signal poles and street furniture as things to hit (ISSUES V14): the big
  // trees and poles stand, the rest snap off.
  const posts = new StreetPosts(world, terrain, props, amenities, { keep: keepProp, keepLamp, lanterns, poles: signals.poles });
  scene.add(posts.group);
  // The street lamps' light on the ground after dark; a knocked-down lamp's goes out.
  const lampPools = new LampPools(props.heads, props.fitPool);
  // And on the walls, trees and people round them, from a map baked from the lamps (ISSUES B124).
  const lampLight = new LampLight(props.heads);
  // On a wet street at night, the shop signs' reflections too (ISSUES B82).
  const shopFronts = signGlows(world);
  const signStreaks = new SignStreaks(shopFronts, (x, y) => terrain.heightAt(x, y));
  signStreaks.lit = (ex, ey, r, fn) => signals.forEachLit(ex, ey, r, fn);
  // The lit shopfronts' light on the ground before them, from a map baked from the same signs (ISSUES B173).
  const shopLight = new ShopLight(shopFronts);
  // The light strips outlining the city walls and gate towers after dark (ISSUES B179).
  const nightTrim = new NightTrim(world);
  // The moat's sightseeing boats, by day and by night (ISSUES B185).
  const cruise = new CruiseBoats(world, terrain.decks);
  scene.add(cruise.group);
  scene.add(lampPools.mesh, lampPools.streaks, signStreaks.mesh, nightTrim.mesh);

  posts.onLamp = (kind, start, down) => { lampPools.setDown(kind, start, down); lampLight.setDown(kind, start, down); };
  // The leafy tops of the hedges, in the trees' material (after the props, which make it).
  const fringes = belts.fringes();
  // Fallen ginkgo leaves left lying along 道前街 by 饮马桥, also in the trees' material.
  const litter = new LeafLitter(graph, terrain, world);
  // The gold ginkgos' leaves, lying a few under each and coming down in the wind (fallingLeaves.ts, B273; ?rleaffall=0).
  const leafFall = new FallingLeaves(world, graph, terrain);
  scene.add(leafFall.group);
  const groundBits = new GroundBits(graph, terrain, world, signals);
  {
    // The buses' adverts (ISSUES V27): chains with shops in town, as their screens and light boxes show them.
    const looks = chainLooks(world), seen = new Set<string>();
    const ads = [...AD_SCREENS, ...boxesInTown(world)].filter((ad) => ad.n && ad.head && looks.has(ad.n) && !seen.has(ad.n) && seen.add(ad.n)).slice(0, BUS_ADS);
    if (ads.length) paintBusAds((g, i, w, h) => paintBusAd(g, w, h, ads[i % ads.length], looks.get(ads[i % ads.length].n!)));
  }
  // 观前街's two fronts drawn over their houses (B233), and their piers to bump into.
  const daoxiang = buildDaoxiang(world, (x, y) => terrain.heightAt(x, y)), tileShop = buildGuanqianTileShop(world, (x, y) => terrain.heightAt(x, y));
  for (const g of [daoxiang, tileShop]) walls.addSolid(g.userData.colliders ?? []);
  // 平江路 (B234): the floors over its timber shopfronts, the warm strip under its banks' copings after dark, 寿安桥's posts.
  const pjFronts = buildPingjiangFronts(world, shops, (x, y) => terrain.heightAt(x, y)), pjPosts = buildPingjiangPosts(terrain);
  walls.addSolid(pjPosts.userData.colliders ?? []);
  // 玄妙观's court (B243): the burner pavilion, lanterns, stele, hedge, kiosks, the rings round its trees.
  const xmCourt = buildXuanmiaoCourt(world, terrain);
  walls.addSolid(xmCourt.group.userData.colliders ?? []);
  scene.add(xmCourt.group);
  const pjGate = buildPingjiangGate(world, terrain);
  walls.addSolid(pjGate.userData.colliders ?? []);
  scene.add(pjGate);
  scene.add(pjFronts, pjPosts, buildPingjiangNight(world, terrain), buildPingjiangGalleries(world, terrain), buildPingjiangBackWalls(world, terrain), buildPingjiangBanners(pjBanners, (x, y) => terrain.heightAt(x, y)));
  const shopSigns = [
    buildArchwayPlaques(world, anisotropy),
    buildGuanqianOutlines(world, (x, y) => terrain.heightAt(x, y)),
    buildMeiluo(world, (x, y) => terrain.heightAt(x, y)),
    buildTaijianSigns(world, (x, y) => terrain.heightAt(x, y), fronts.lanterns),
    beiju,
    buildGongxiang(world, (x, y) => terrain.heightAt(x, y)),
  ];
  scene.add(
    fringes,
    litter.group,
    groundBits.group,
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
    finds.group,
    dutySites.group,
    buildGardenDetails(world, anisotropy),
    ...shopSigns,
    buildYiyuan(world, anisotropy),
    buildCanglang(world, anisotropy),
    daoxiang,
    tileShop,
    buildEstateGatePlaques(world, anisotropy),
    buildScenicBoards(world, anisotropy),
    buildGateSigns(world, anisotropy, terrain.decks),
    landmarks,
    rocks,
    // Towers beyond the moat, faded by their own haze rather than the city fog.
    buildSkyline(world, (scene.fog as THREE.Fog).color, await park),
  );
  for (const g of [poles.poles, poles.cables, amenities.group]) earlyHold.add(g);
  earlyCompile();
  // Graffiti, tags and small ads on the walls (art-style「街头和破旧」, ISSUES B46).
  const marks = buildStreetMarks(world, anisotropy);
  if (marks) scene.add(marks);
  // LED screens and posters on the malls of 人民路's two shopping districts (art-style「广告」, ISSUES B49).
  const billboards = buildBillboards(world, anisotropy);
  if (billboards) scene.add(billboards.group);
  // Wires strung across the lanes and along their walls, meter boxes (art-style「街头和破旧」, ISSUES B50).
  const wires = buildWires(world);
  if (wires) { earlyHold.add(wires); scene.add(wires); }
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
  // Nor on a sharp bend (more than 45°) of a street cars use, within 8 m of it: a car parked on the
  // corner of a narrow lane leaves nobody a way round they can see past (ISSUES V31).
  const bends: { x: number; y: number }[] = [];
  const turnAt = (ax: number, ay: number, vx: number, vy: number, bx: number, by: number) => {
    const a1 = Math.atan2(vy - ay, vx - ax), a2 = Math.atan2(by - vy, bx - vx);
    return Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
  };
  const carStreet = (e: (typeof graph.edges)[number]) => e.k <= RoadClass.Minor && !e.elevated;
  for (const e of graph.edges) {
    if (!carStreet(e)) continue;
    const P = e.line.pts;
    for (let i = 2; i + 3 < P.length; i += 2) if (turnAt(P[i - 2], P[i - 1], P[i], P[i + 1], P[i + 2], P[i + 3]) > Math.PI / 4) bends.push({ x: P[i], y: P[i + 1] });
  }
  // Where just two streets meet end to end at a corner.
  for (const [id, n] of graph.nodes.entries()) {
    const two = n.edges.map((id) => graph.edges[id]).filter(carStreet);
    if (two.length !== 2 || n.edges.length !== 2) continue;
    const beside = two.map((e) => { const P = e.line.pts, end = e.a === id; return end ? [P[2], P[3]] : [P[P.length - 4], P[P.length - 3]]; });
    if (turnAt(beside[0][0], beside[0][1], n.x, n.y, beside[1][0], beside[1][1]) > Math.PI / 4) bends.push(n);
  }
  const bendCells = new Map<string, { x: number; y: number }[]>();
  for (const b of bends) { const k = cell(b.x, b.y); if (!bendCells.has(k)) bendCells.set(k, []); bendCells.get(k)!.push(b); }
  const nearBend = (x: number, y: number) => {
    for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) {
      for (const b of bendCells.get(cell(x + cx * 25, y + cy * 25)) ?? []) if (Math.hypot(b.x - x, b.y - y) < 8) return true;
    }
    return false;
  };
  // Shared bikes only where the whole bike stands on a pavement (the data can't see where the
  // pavements are cut back at corners and crossings).
  const onPaving = (x: number, y: number) => terrain.heightAt(x, y) >= PAVEMENT_TOP - 0.01;
  const fleet = new Fleet(world, terrain, (x, y, type, a) => type === VehicleType.Bike
    ? onPaving(x, y) && onPaving(x + Math.cos(a) * 0.85, y + Math.sin(a) * 0.85) && onPaving(x - Math.cos(a) * 0.85, y - Math.sin(a) * 0.85)
    : type !== VehicleType.Car || (!nearJunction(x, y, 22) && !nearBend(x, y)));
  scene.add(fleet.group);
  // Moving traffic and pedestrians around the player; riders and walkers share one set of figure meshes.
  const figures = new FigureBatch(384);
  // The HD avatars streamed in up close: textures sent to the card and programs compiled off the frame (ISSUES F23).
  setAvatarHdGpu({ initTexture: (t) => renderer.initTexture(t), compile: (mesh) => renderer.compileAsync(mesh, camera, scene) });
  reflectInRail(figures.group);
  const railCrowd = station ? new RailwayCrowd(station,scene) : null;
  // 瑞光塔's midnight legend (world/ruiguangLegend.ts, ISSUES B197): once a night at one o'clock, or ?legend=<s>.
  const guanqianSitters = new GuanqianSitters(world, terrain);
  guanqianSitters.addPingjiang(pjBenchSpots, PJ_BENCH_TOP);
  guanqianSitters.addSeats(xmCourt.seats);
  guanqianSitters.addStanders(xuanmiaoWorship(world, terrain));
  const ruiguangAt = RuiguangLegend.at(world), ruiguangLegend = ruiguangAt ? new RuiguangLegend(scene, terrain, ruiguangAt[0], ruiguangAt[1], params) : null;
  const interiors = new Interiors(shops, anisotropy, fronts);
  earlyHold.add(interiors.far);
  scene.add(interiors.far, interiors.near);
  // 精气旺座舞厅's front after the user's photo, its lights from seven to ten (ISSUES B121).
  const danceHall = buildDanceHall(shops, anisotropy);
  if (danceHall) scene.add(danceHall.group);
  const markings = buildMarkings(graph, signals, terrain, turns, anisotropy, world.yellowBoxes, world.paintMarks);
  scene.add(markings);
  const fences = new LaneFences(graph, terrain, world.busStops ?? [], (x, y) => signals.onCrosswalk(x, y), world.roads, world.paintMarks ?? []);
  scene.add(fences.group);
  earlyCompile();
  const carShadows = new CarShadows(scene, terrain);
  const traffic = new Traffic(graph, walls, terrain, fleet, figures, signals, turns, world.busStops ?? [], world.names);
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
  const crowd = new Crowd(graph, walls, terrain, fleet, traffic, figures, signals, (x, y) => shops.roomAt(x, y) !== null || !!museumHall?.inside(x, y));
  // (网师园's walk west of the tablet wall: quiet, B250.)
  const wsQuiet = wangshiWalkRoads(world);
  crowd.busy = { ...guanqianBusy(world), road: (r) => (wsQuiet.has(r) ? WS_WALK_QUIET : 1) };
  crowd.shut = gardensShut(world);
  // Inside 拙政园 and 狮子林 the HUD names the garden (ISSUES B221).
  const inGarden = gardenNameAt(world);
  // Someone fighting back lands one (ISSUES P44): only on foot, out of any vehicle.
  crowd.onPlayerHit = (vx, vy) => {
    if (driver || boarding || riding || (ferry && ferry.riding >= 0)) return;
    player.punched(vx, vy);
    view.shake(0.1);
  };
  // People knocked off their feet go limp (ISSUES P25); riders thrown off get up as people in the street.
  const ragdolls = new Ragdolls();
  crowd.ragdolls = ragdolls;
  crowd.posts = posts;
  crowd.setProps(fronts.colliders);
  crowd.setBusStops(world.busStops ?? [], BUS_STOP_STRIDE, (x, y) => belts.islandAt(x, y));
  if (danceHall) crowd.setHalls([danceHall.way]);
  // The queue outside 苏州博物馆 by day, none on its Mondays (ISSUES B126).
  const weekdayOf = [-1, -1];
  {
    const q = museumQueue(world);
    // (On in by the lobby's west glass door and into the west galleries, ISSUES B203, not gone in the middle of the forecourt.)
    if (q && museumHall) q.inside = [...q.inside.slice(0, -1), ...museumHall.walkIn];
    crowd.setQueues([q, gardenVisit?.queue, lionVisit?.queue].filter((line) => line != null));
  }
  traffic.ragdolls = ragdolls;
  // Riders knocked off and up again: at the player if they did it (ISSUES P39).
  traffic.onRiderUp = (look, x, y, heading, byPlayer) => crowd.spawnRider(x, y, look, heading, byPlayer);
  traffic.onRiderDown = (rag) => crowd.gatherRound(rag);
  // What slides into the trunks and posts stops or snaps them; what lies across a road traffic steers round.
  fleet.posts = posts;
  traffic.posts = posts;
  posts.traffic = traffic;
  const animals = new Animals(figures.animals, crowd, terrain, walls);
  animals.perches = poles.perches;
  const boats = new Boats(world, terrain, figures, riverSteps, stationBanks?.mooring);
  scene.add(boats.group);
  // The ferry between 南广场码头 and 平门码头, its landings (ISSUES B74).
  const ferry = station ? new Ferry(station.data, figures, anisotropy) : null;
  if (ferry) ferry.clock = () => clock.minutes;
  if (ferry) {
    scene.add(ferry.group);
    walls.addSolid(ferry.colliders);
    ferry.others = () => boats.positions();
  }
  if (square) scene.add(square.group);
  // Past the city fog, chunks would only be drawn in the horizon colour.
  const cull = new DistanceCull();
  // The static groups nothing reaches into, folded into one draw a material (meshBuilder.ts batchStatic, ISSUES F21).
  // (The amenities' tiles too: what's knocked down is hidden by the shader, batching-aware, ISSUES F21; the
  // pieces that fall are built apart. The signs' far tiles are batched in signs.ts.)
  for (const g of [poles.poles, poles.cables, interiors.far, amenities.group, ...(wires ? [wires] : [])]) batchStatic(g);
  earlyHold.clear();
  cull.add(buildings, FOG_FAR + 200);
  cull.add(interiors.far, FOG_FAR + 200);
  cull.add(buildingDetails, 220);
  // Trees in full near the camera, as stand-ins further out.
  cull.add(props.near, TREE_DETAIL_DISTANCE);
  cull.add(props.small, 260);
  cull.add(fringes, 160);
  cull.add(litter.group, 260);
  cull.add(groundBits.group, 150);
  for (const c of lanternCaps) cull.add(c, 200);
  if (clutterMesh) cull.add(clutterMesh, 110);
  for (const c of clutterShade) cull.add(c, 150);
  cull.add(landmarks, 1000);
  cull.add(rocks, 450);
  // The dense relief inside the Lion Grove follows the other garden stones.
  // A turn to look out of a basement should not upload it from across town.
  if (lionRocks) cull.add(lionRocks, 450);
  cull.add(fleet.detailed, VEHICLE_DETAIL_DISTANCE);
  cull.add(fleet.plain, 900, VEHICLE_DETAIL_DISTANCE);
  cull.add(boats.group, 1200);
  // The station and its square past the city fog (ISSUES B74; the ferry's boats move, so they aren't culled here).
  if (square) cull.add(square.group, FOG_FAR + 200);
  cull.add(fences.group, 700);
  if (wires) cull.add(wires, 160);
  cull.add(poles.cables, 220);
  cull.add(poles.poles, 600);
  // What the houses by the camera hide of the town behind them is left out of the main view (world/horizonCull.ts,
  // ISSUES F24; ?nohorizon draws it all, for before-and-after pictures). The plain houses and blocks hide: walls from
  // the ground to their height all round, not the halls, pagodas, pavilions, blocks over lanes or modelled landmarks.
  const horizon = new HorizonCull(world.buildings, (b, i) => !replacedHouses.has(i) && (b.s === BuildingStyle.Traditional || b.s === BuildingStyle.Modern || b.s === BuildingStyle.Commercial)
    && !b.lm && !b.pg && !b.lf && !b.rh && !b.tg && !b.rp && !b.arcade);
  horizon.enabled = !params.has('nohorizon');
  for (const g of [buildings, interiors.far, poles.poles, amenities.group]) horizon.add(g);
  { const far = scene.getObjectByName('skyline'); if (far) horizon.add(far, true); }
  // Puffs from the tailpipes of the cars that burn petrol.
  const exhaust = new Exhaust();
  traffic.exhaust = exhaust;
  // Skid marks where the player's tyres scrub the road; the dark under every vehicle near (ISSUES V21).
  const skids = new Skids();
  scene.add(skids.mesh);
  const undershadows = new Undershadows();
  scene.add(undershadows.mesh);
  traffic.undershadows = undershadows;
  // After dark, the headlamps light the road ahead.
  const headlights = new Headlights();
  traffic.headlights = headlights;
  // Crashes beyond the dents (ISSUES V16): windows, panels, tyres, fire; the flames and bits they throw.
  const flames = new Flames();
  const bits = new Bits();
  const wrecks = new Wrecks(() => fleet.standalone, terrain, walls, flames, bits);
  scene.add(traffic.group, figures.group, signals.group, exhaust.mesh, headlights.mesh, headlights.tails, headlights.streaks, flames.group, bits.mesh, wrecks.group);
  earlyCompile();
  loadMarks.built = Math.round(performance.now());
  console.info(`[world] generated in ${Math.round(performance.now() - t0)} ms (${fleet.count} parked vehicles, road graph ${graph.nodes.length} nodes / ${graph.edges.length} edges)`);

  // (The lights themselves are made before the town, for the early compiles; into the scene here, where they always were.)
  scene.add(skyLight);
  // What the street's reflection shows: the walls and roofs, the ground, the sky, the far trees' stand-ins.
  streetCube?.include(buildings, ground, sky, props.far, props.near, traffic.group, fleet.group, figures.group, signs.group);
  // (Not the towers' searchlights, ISSUES B276 ⑨: each beam turns to face whichever camera draws it, so the cube's six
  // drew it broadside across a face and the balcony glass and wet road mirrored a broad white smear, not a thin beam.)
  scene.getObjectByName('skyline-beams')?.layers.disable(STREET_LAYER);
  scene.add(sun, sun.target);
  scene.add(sunNear, sunNear.target);
  // The game's clock (ROADMAP phase 8, art-style「昼夜」): a game minute a second, from ten in the morning of
  // today's date, or ?time=HH:MM (?night=1 is ten at night; ?timestop holds it there). The checks keep the
  // day's fixed light as it always was, unless given a time.
  const startAt = parseTime(params.get('time')) ?? (params.get('night') === '1' ? 22 * 60 : null);
  // ?day=N: the day of the year (0 = 1 January), for trying another season or moon (ISSUES B125).
  const dayParam = Number(params.get('day'));
  const clock = new Clock(startAt ?? 10 * 60, params.has('day') && dayParam >= 0 && dayParam < 365 ? Math.floor(dayParam) : dayOfYear(new Date()));
  const fixedDay = params.has('check') && startAt === null;
  clock.stopped = fixedDay || params.has('timestop');
  const daylight = new Daylight();
  // The weather (ISSUES B81): changing every few hours, or held by ?weather=晴|阴|雨|雾 (clear, cloudy, rain, fog);
  // clear for the checks.
  const weather = new Weather(parseWeather(params.get('weather')) ?? (fixedDay ? 'clear' : null));
  let weatherAt = clock.minutes;
  /** The weather's grey, by day and (darker, bluer) by night. */
  const overcast = new THREE.Color(), GREY = new THREE.Color('#9aa2aa');
  /** An overcast night's cloud base, lit orange-brown from below by the town (ISSUES B125). */
  const NIGHT_OVERCAST = new THREE.Color('#40382f');
  /** The mist's pale grey (lightByClock). */
  const MIST_WHITE = new THREE.Color('#d3d8db');
  const skyUniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  /** Sets the sun, the sky light, the sky, the fog and what lights up after dark by the clock. */
  const realSun = new THREE.Vector3(0, 1, 0), realGlow = new THREE.Color();
  const SUN_HOLD = Number(params.get('sunhold') ?? 0);
  /** Where the shadow maps' texel grids are measured from (the frame loop), and the point less it. */
  const SHADOW_ANCHOR = params.get('shadowanchor') !== '0';
  const shadowAnchor = new THREE.Vector3(), shadowAnchorNear = new THREE.Vector3(), shadowRel = new THREE.Vector3();
  const lightByClock = () => {
    // (?sunhold=<game minutes>, a test: the sun's direction only moves every so many minutes; its colour as ever.)
    if (SUN_HOLD > 0) sunOffset.copy(daylight.at(clock.day, Math.floor(clock.minutes / SUN_HOLD) * SUN_HOLD, clock.year).direction).multiplyScalar(400);
    const L = daylight.at(clock.day, clock.minutes, clock.year);
    if (SUN_HOLD <= 0) sunOffset.copy(L.direction).multiplyScalar(400);
    sun.color.copy(L.sun);
    sun.intensity = L.sunI;
    sun.shadow.intensity = L.shadow;
    skyLight.color.copy(L.sky);
    skyLight.groundColor.copy(L.ground);
    skyLight.intensity = L.skyI;
    // (The skyline's haze is this same colour, world/skyline.ts.)
    (scene.fog as THREE.Fog).color.copy(L.fog);
    skyUniforms.top.value.copy(L.top);
    skyUniforms.horizon.value.copy(L.horizon);
    skyUniforms.cloud.value.copy(L.cloud);
    // Overcast, rain and fog over the time of day's light (art-style「阴天」「下雨」「雾」): the sun weak and its
    // shadows gone, the sky and the haze grey, the haze drawn in close; by day in rain or fog the lamps and
    // headlamps on early.
    const c = CLOUD.value, r = RAIN.value, f = FOG.value;
    overcast.copy(GREY).lerp(L.fog, 0.15 * (1 - L.night)).lerp(NIGHT_OVERCAST, 0.9 * L.night);
    // (B271 ⑧: in rain the sun is gone behind the cloud; at 28 % of its light, with the shadows already gone, it still
    // laid a white glare on the wet paving and walls against the light (base2 rain-river1, (253,250,245)). Now 5 %
    // (WATER_KNOB.rainSun) in full rain, and the sky light a quarter stronger to make up the walls' light. ?rrainsun=0
    // as before; B81's「太阳强度降到四成以下」still holds.)
    const rainSunCut = FX_ON.rainSun ? 0.28 - WATER_KNOB.rainSun : 0;
    sun.intensity = L.sunI * Math.max(0, 1 - 0.62 * c - (0.1 + rainSunCut) * r);
    // (B274: the night's darker sky, moon, env and exposure come in on night², so the blue hour just after sunset keeps
    // most of its sky light and the street is not black under a still-bright sky.)
    if (REAL) sun.intensity *= THREE.MathUtils.lerp(1, REAL_KNOB.nightMoon, L.night * L.night);
    sun.shadow.intensity = L.shadow * (1 - 0.92 * c);
    // (On the PBR tiers the environment map lights the surfaces too, so the sky light does less of it, ISSUES B94.)
    skyLight.intensity = L.skyI * (1 + 0.1 * c) * (environment ? 0.55 : 1) * (1 + (FX_ON.rainSun ? 0.25 : 0) * r)
      * (REAL ? THREE.MathUtils.lerp(1, REAL_KNOB.nightSky, L.night * L.night) : 1);
    skyLight.color.lerp(overcast, 0.35 * c);
    const fog = scene.fog as THREE.Fog;
    fog.color.lerp(overcast, 0.6 * c * (1 - 0.6 * L.night));
    skyUniforms.top.value.lerp(overcast, 0.75 * c);
    skyUniforms.horizon.value.lerp(overcast, 0.55 * c);
    skyUniforms.cloud.value.lerp(overcast, c).multiplyScalar(1 + 0.08 * (1 - L.night));
    skyUniforms.cover.value = c;
    // The night's clouds drift with the game's clock (a few degrees of sky a game minute); the moon shows by
    // night, faintly by day, not through overcast or fog (ISSUES B125).
    skyUniforms.night.value = L.night;
    skyUniforms.drift.value.set(clock.minutes * 0.004, clock.minutes * 0.0015);
    skyUniforms.moonDir.value.copy(L.moonDir);
    skyUniforms.sunDir.value.copy(L.sunDir);
    skyUniforms.moonVis.value = THREE.MathUtils.smoothstep(L.moonEl, -1, 4) * (0.25 + 0.75 * L.night) * (1 - c) * (1 - f) * Math.min(1, L.moonLit * 6);
    // (createSky's sun, clouds and evening band, B270: the clouds drift with the game's clock as the night's do, so a
    // stopped clock's pictures match.)
    {
      const sunEl = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(L.sunDir.y, -1, 1)));
      // (Counted on across midnight, B270 第二轮: on the minutes alone every cloud jumped at 24:00, and each day had the
      // same sky at the same hour; the day of the year carries on, so a new day brings new clouds.)
      const skyT = clock.day * 1440 + clock.minutes;
      skyUniforms.drift2.value.set(skyT * 0.0032, skyT * 0.0012);
      skyUniforms.sunCol.value.copy(L.sun);
      skyUniforms.sunVis.value = SKY_SUN * THREE.MathUtils.smoothstep(sunEl, -1, 1.5) * (1 - c) * (1 - f) * (1 - 0.5 * MIST.value);
      skyUniforms.twi.value = (1 - THREE.MathUtils.smoothstep(sunEl, 1, 10)) * THREE.MathUtils.smoothstep(sunEl, -11, -3) * (1 - c) * (1 - f);
      skyUniforms.cumulus.value.y = SKY_CLOUD;
    }
    // In fog the sky is the fog.
    skyUniforms.top.value.lerp(fog.color, f);
    skyUniforms.horizon.value.lerp(fog.color, f);
    skyUniforms.cloud.value.lerp(fog.color, f);
    // (Nearer on the low picture tier, quality.ts: the clear-weather fog only, rain and fog close in as they do.)
    // The morning mist (weather.ts MIST) paler than the haze; the dusk's keeps the dusk's warm haze. Under the
    // rain and the fog.
    MIST.value = mistAt(clock.day, clock.minutes) * (1 - L.night);
    const m = MIST.value;
    if (clock.minutes < 12 * 60) fog.color.lerp(MIST_WHITE, 0.35 * m * (1 - c));
    skyUniforms.horizon.value.lerp(fog.color, 0.7 * m);
    const view = quality.settings.view;
    const near = THREE.MathUtils.lerp(AIR.near * view, MIST_AT.near, m), far = THREE.MathUtils.lerp(AIR.far * view, MIST_AT.far, m);
    fog.near = THREE.MathUtils.lerp(THREE.MathUtils.lerp(near, 40, r), 6, f);
    fog.far = THREE.MathUtils.lerp(THREE.MathUtils.lerp(far, 650, r), 110, f);
    // (?real=1, world/realLook.ts: the sun against the sky, the pale sky and haze.)
    realLight(sun, skyLight, skyUniforms.top.value, skyUniforms.horizon.value, fog.color, L.night, c);
    realSun.copy(L.sunDir);
    SKY_HORIZON.value.copy(skyUniforms.horizon.value);
    SKY_TOP.value.copy(skyUniforms.top.value);
    // Puddles mirror the sky (world/surfaceDetail.ts), a shade darker.
    PUDDLE.value.copy(skyUniforms.horizon.value).lerp(skyUniforms.top.value, 0.35).multiplyScalar(0.85);
    const murk = Math.max(r, f);
    L.lamps = Math.max(L.lamps, murk * THREE.MathUtils.smoothstep(L.night, 0.02, 0.2));
    HEADLAMPS.value = Math.max(L.night, 0.6 * r, 0.8 * f);
    if (Math.abs(L.night - NIGHT.value) > 0.002 || (L.night === 0) !== (NIGHT.value === 0) || (L.night === 1) !== (NIGHT.value === 1)) setNight(L.night);
    // The reflections' sky, to a shade (16 steps a channel), so a dusk re-bakes every so often, not every frame.
    if (environment) {
      const q = (c: THREE.Color) => (c.getHex() >> 4) & 0x0f0f0f;
      environment.update(renderer, scene, `${q(skyUniforms.top.value)}|${q(skyUniforms.horizon.value)}|${c.toFixed(1)}|${f.toFixed(1)}`, fog.color, 0.55 * (1 - 0.2 * L.night) * realEnv() * (REAL ? THREE.MathUtils.lerp(1, REAL_KNOB.nightEnv, L.night * L.night) : 1));
    }
    WINDOWS.value = L.windows;
    SHOPS_OPEN.value = L.shops;
    LAMPS.value = L.lamps;
  };
  // The day's fixed light as the checks have it, to go back to after trying the clock's (dev/checks.ts day-night).
  const fixedLight = {
    offset: sunOffset.clone(), sun: sun.color.clone(), sunI: sun.intensity, shadow: sun.shadow.intensity,
    sky: skyLight.color.clone(), ground: skyLight.groundColor.clone(), skyI: skyLight.intensity, fog: (scene.fog as THREE.Fog).color.clone(),
    top: skyUniforms.top.value.clone(), horizon: skyUniforms.horizon.value.clone(), cloud: skyUniforms.cloud.value.clone(),
    windows: WINDOWS.value, shops: SHOPS_OPEN.value, lamps: LAMPS.value,
  };
  const resetLight = () => {
    const f = fixedLight;
    sunOffset.copy(f.offset); sun.color.copy(f.sun); sun.intensity = f.sunI; sun.shadow.intensity = f.shadow;
    skyLight.color.copy(f.sky); skyLight.groundColor.copy(f.ground); skyLight.intensity = f.skyI;
    (scene.fog as THREE.Fog).color.copy(f.fog);
    skyUniforms.top.value.copy(f.top); skyUniforms.horizon.value.copy(f.horizon); skyUniforms.cloud.value.copy(f.cloud);
    WINDOWS.value = f.windows; SHOPS_OPEN.value = f.shops; LAMPS.value = f.lamps;
    (scene.fog as THREE.Fog).near = AIR.near * quality.settings.view; (scene.fog as THREE.Fog).far = AIR.far * quality.settings.view;
    skyUniforms.cover.value = 0; skyUniforms.night.value = 0; skyUniforms.moonVis.value = 0; HEADLAMPS.value = 0; MIST.value = 0;
    setNight(0);
  };
  if (!fixedDay) lightByClock();

  /** The clock time a boat waiting `wait` s (game minutes) at its landing goes, "9:15". */
  const ferryFirst = (wait: number) => {
    const m = Math.round(clock.minutes + wait) % 1440;
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  };

  // Far enough for the skyline beyond the old town (the Industrial Park's towers are 2-11 km out).
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 16000);
  // Mirror image for the canals, without the busy small things and the street surface (unseen from below anyway).
  // The street furniture, shop signs, poles and wires barely show in it either, broken up by the
  // ripples, and each is a draw call more (ISSUES F9).
  const reflection = params.has('noreflect') ? null : new WaterReflection(canals.getObjectByName('water') as THREE.Mesh, [
    ground, markings, fleet.group, traffic.group, figures.group, signals.group, fences.group, canals.getObjectByName('water-mask')!,
    buildingDetails, props.small, interiors.near, interiors.far,
    signs.group, amenities.group, poles.poles, poles.cables, sites.group, finds.group, dutySites.group, bits.mesh, wrecks.group, ...(wires ? [wires] : []),
    ...['busStops', 'landmarkGateSigns', 'barricades'].map((n) => scene.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o),
  ]);
  // (Read on its own line, ISSUES F24: inside `reflection?.setSize(...)` it was never read with ?noreflect, the picture
  // pass was then sized 0 x 0 and drew nothing, and the game looked 2.4 times faster for it.)
  const drawSize = renderer.getDrawingBufferSize(new THREE.Vector2());
  reflection?.setSize(drawSize.x, drawSize.y);
  // ?ao=0..1, ?exposure= for trying the pass's settings (ISSUES B93).
  if (grade && params.has('ao')) grade.setPost({ ...quality.settings.post, ao: Number(params.get('ao')) });
  if (grade && params.has('exposure')) grade.exposure = Number(params.get('exposure'));
  grade?.setSize(drawSize.x, drawSize.y);
  const gradeAmount = grade?.amount ?? 0, gradeExposure = grade?.exposure ?? 1;
  const input = new Input();
  // On foot the player bumps into parked and moving vehicles alike.
  // Only the station building extends beyond the original terrain tile.
  // footFence and atStation still check the precise walkable polygons.
  const footBounds = station ? {...world.bounds,maxY:Math.max(world.bounds.maxY,station.frame.at(112,240)[1])} : world.bounds;
  const player = new Player(walls, terrain, footBounds, {
    resolveCircle: (pos, radius, z) => {
      fleet.resolveCircle(pos, radius, undefined, z);
      traffic.resolveCircle(pos, radius, false, z);
      fences.resolveCircle(pos, radius, z);
      interiors.resolveCircle(pos, radius);
      posts.resolveCircle(pos, radius, z);
    },
    // What can be climbed over (ISSUES P43): railings, flower boxes and posts; vehicles can't.
    topAt: (pos, radius, z) => Math.max(fences.topAt(pos, radius, z), posts.topAt(pos, radius, z)),
  });
  scene.add(player.object);
  // Blows aimed at the nearest person in front (ISSUES P44).
  player.aimer = (within) => crowd.target(player.position.x, -player.position.z, player.position.y, player.heading, within);
  // Built once and never moved (ISSUES F9): some 6,600 objects whose matrices three.js would
  // otherwise work out again every frame. Worked out now, and left; what's streamed in and out
  // (signs, shop rooms) and what moves or gets knocked about isn't in the list.
  const STATIC = new Set(['station', 'trees', 'trees-far', 'building-details', 'buildings', 'small-props', 'wires', 'poles', 'poleCables', 'garden-rocks', 'hedge-fringes', 'amenities', 'landmarks', 'landmarkGateSigns', 'busStops', 'ground', 'skyline', 'gardenWalls', 'sites', 'streetFinds', 'dutySites', 'markings', 'streetMarks', 'shop-plugs']);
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
  if (params.get('cam') === 'near') Object.assign(view, NEAR_FOLLOW);
  view.foyer=(x,y,h,yaw)=>metro.framing(x,y,h,yaw)??station?.stairCamera(x,y,yaw);
  view.roof = (x, y) => metro.ceilingAt(x, y) ?? station?.ceilingAt(x, y) ?? shops.roomAt(x, y)?.ceiling ?? museumHall?.ceilingAt(x, y) ?? gardenVisit?.ceilingAt(x, y) ?? lionVisit?.ceilingAt(x, y) ?? null;
  // (Swimming under a bridge, the ground behind is the water, not the deck overhead: ISSUES P46.)
  view.ground = (x, y, ref) => {
    const h = terrain.heightAt(x, y, ref);
    return h > ref + 1 && terrain.inWater(x, y) && terrain.deckAt(x, y) ? WATER_LEVEL : h;
  };
  // Under the 乐桥 deck, through a gateway, swimming under a bridge: the camera follows in (ISSUES P46).
  const overhead = new Overhead(terrain, passageVaults(world));
  view.overhead = overhead;
  // Nor into the vehicles round the player (a bus they get on or off by its door, a car parked by them; ISSUES P49).
  view.vehicles = (x0, y0, h0, x1, y1, h1) => {
    let best = 1;
    const box = (vx: number, vy: number, vz: number, heading: number, hw: number, hl: number) => {
      const fx = Math.sin(heading), fy = -Math.cos(heading);
      const a0 = (x0 - vx) * fx + (y0 - vy) * fy, b0 = (x0 - vx) * fy - (y0 - vy) * fx;
      const a1 = (x1 - vx) * fx + (y1 - vy) * fy, b1 = (x1 - vx) * fy - (y1 - vy) * fx;
      // (Starting inside it: in it, or the camera's the one getting out of it.)
      if (Math.abs(a0) < hl && Math.abs(b0) < hw) return;
      let t0 = 0, t1 = 1;
      for (const [p, d, lim] of [[a0, a1 - a0, hl], [b0, b1 - b0, hw]]) {
        if (Math.abs(d) < 1e-9) { if (Math.abs(p) >= lim) return; continue; }
        let ta = (-lim - p) / d, tb = (lim - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) return;
      }
      // Under its roof where the ray goes in.
      if (h0 + (h1 - h0) * t0 > vz + (hl > 4 ? BUS.top : 1.6)) return;
      best = Math.min(best, Math.max(0, t0 - 0.3 / Math.max(0.5, Math.hypot(x1 - x0, y1 - y0))));
    };
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2 + 7;
    const own = driver?.vehicle;
    // (Cars and buses: a bike or a scooter going by between doesn't pull the camera in.)
    traffic.forEachNear(mx, my, r, (vx, vy, heading, hw, hl) => { if (hl > 1.8) box(vx, vy, terrain.heightAt(vx, vy, h0), heading, hw, hl); }, h0 - 1.5);
    for (const v of fleet.standalone) {
      if (v === own || (v.type !== VehicleType.Car && v.type !== VehicleType.Bus) || Math.abs(v.x - mx) > r || Math.abs(v.y - my) > r) continue;
      const [hw, hl] = sizeOf(v);
      box(v.x, v.y, v.z, v.heading, hw, hl);
    }
    return best;
  };
  // Rain round the camera (ISSUES B81), not under the roofs, eaves, bridges and gateways (B82).
  const rain = new RainStreaks(new RainCover(world, overhead), terrain);
  scene.add(rain.mesh);
  const minimap = new Minimap(world, hud.minimapCanvas, station ? stationMap(station) : undefined);

  // ---------- waypoint and route (ISSUES P47) ----------
  const router = new Router(graph);
  /** Seconds till the route is worked out again (it follows the player as they go, and the vehicle they are in). */
  let routeTimer = 0;
  /**
   * The way from (x, y) to the waypoint: driving along what the vehicle can use, else on foot. Between the
   * town and station square favour the ferry. A trip to or from the railway
   * building uses the Line 4 crossing and a walk at each end.
   */
  const planRoute = (x: number, y: number) => {
    const t = minimap.target;
    if (!t) {
      minimap.route = [];
      metro.guide.clear();
      bigMap.draw();
      return;
    }
    const v = driver?.vehicle;
    const drivable = v ? (e: GraphEdge) => traffic.canDrive(v.type, e) : undefined;
    const fromSquare = atStation(x, y), toSquare = atStation(t.x, t.y);
    let route: number[] | null;
    const train=metro.service||station&&fromSquare!==toSquare&&
      (station.inHall(x,y)||station.inHall(t.x,t.y)||clock.minutes<540||clock.minutes>=1050);
    const trip=train&&metro.guide.plan({x,y},t,fromSquare,toSquare,metro.service);
    if(!train)metro.guide.clear();
    if(trip){
      const {from,to,path}=trip;
      const a=metro.service?[]:router.route(x,y,from.x,from.y);
      const b=router.route(to.x,to.y,t.x,t.y);
      route=[...(a??[]),from.x,from.y,...path,to.x,to.y,...(b??[])];
    } else if (ferry && station && fromSquare !== toSquare) {
      // Landing 0 is 南广场's, 1 平门's; the ferry's first round runs from 南广场 to 平门.
      const here = ferry.gates[fromSquare ? 0 : 1], there = ferry.gates[fromSquare ? 1 : 0];
      const across = [...station.data.routes[0]];
      if (!fromSquare) for (let i = 0, j = across.length - 2; i < j; i += 2, j -= 2) {
        [across[i], across[j]] = [across[j], across[i]];
        [across[i + 1], across[j + 1]] = [across[j + 1], across[i + 1]];
      }
      const a = router.route(x, y, here.x, here.y), b = router.route(there.x, there.y, t.x, t.y);
      route = a && b ? [...a, here.x, here.y, ...across, there.x, there.y, ...b] : null;
    } else route = router.route(x, y, t.x, t.y, drivable);
    minimap.route = route ?? [];
    bigMap.draw();
  };
  const bigMap = new BigMap(minimap, (at, name) => {
    minimap.target = at;
    routeTimer = 0;
    const p=metro.service?metro.surface:player.position;
    planRoute(p.x, -p.z);
    if (at) hud.flash(name ? L(`目的地：${name}`, `Waypoint: ${name}`) : L('标好目的地了', 'Waypoint set'));
  });
  const openMap = () => {
    const p=metro.service?metro.surface:player.position;
    if(metro.service&&minimap.target)planRoute(p.x,-p.z);
    bigMap.open(p.x, -p.z, metro.service ? metro.mapHeading : driver ? driver.vehicle.heading : player.heading);
  };

  // ---------- pause (ISSUES P48) ----------
  const pause = new PauseMenu(view, openMap, () => {
    // Back to the game: the mouse again (refused if asked for too soon after Esc let it go; a click on the view then).
    try { void (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* a click on the view */ }
  });
  /** The game has started (after the loader and the checks): only then does losing the mouse or the tab pause it. */
  let playing = false;
  let mouseHeld = false;
  document.addEventListener('pointerlockchange', () => {
    const held = document.pointerLockElement === renderer.domElement;
    // Esc lets go of the mouse (the browser's way, and the key itself may never reach the page); the big map lets go of it itself.
    if (mouseHeld && !held && playing && !bigMap.isOpen) pause.open();
    mouseHeld = held;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing && !bigMap.isOpen) pause.open();
  });

  // ---------- tour / teleport ----------
  const nameToIndex = new Map(world.names.map((n, i) => [n, i]));
  /** A named landmark or street inside the town (places beyond its edge can't be reached). */
  const findPlace = (name: string): { x: number; y: number; heading?: number } | null => {
    // Before its gate, where it has one (ISSUES B126).
    const landing = scenicLanding(world, name === '盘门' || name === '瑞光塔' ? '盘门景区' : name);
    if (landing) return landing;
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
  /** Vehicles rolling on with nobody at the wheel since the player got out, until they stop (ISSUES V13). */
  const loose: Driver[] = [];
  /** The bus the player is riding in as a passenger (its traffic id), or 0. */
  let riding = 0;
  /** Last position inside the town, to put the player back if anything ever carries them past its edge. */
  const lastInside = { x: world.spawn.x, y: world.spawn.y };
  /** Times the player (in a vehicle, on foot or swimming) was put back over the town's edge (boundaryBrake, footFence didn't stop them): for the checks. */
  let boundaryPulls = 0;
  /**
   * The player's vehicle heading out over the town's edge (the moat bridges, ISSUES V45 甲批收尾): its brakes go on
   * as it nears the line, so it comes to a stop with its nose short of it, no harder than it can brake (Driver.fence),
   * where before it stood dead at the line from any speed. Braking starts once half its brakes are needed, so it
   * slows over 20–40 m from top speed; at a stop the pedal toward the line does nothing. Nothing is put on the
   * carriageway (the traffic drives on over the bridges, user 11-17).
   */
  const boundaryBrake = (d: Driver): void => {
    d.fence = 0;
    if (!boundary || d.air || d.overturned) return;
    const v = d.vehicle;
    if (!inTown(v.x, v.y)) return;
    const half = sizeOf(v)[1], brake = d.handling.brake, ahead = d.speed >= 0 ? 1 : -1;
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    let vx = d.vx, vy = d.vy;
    const sp = Math.hypot(vx, vy);
    // (At a crawl or standing: the way it would go, the way it faces or backs.)
    if (sp < 0.5) { vx = fx * ahead; vy = fy * ahead; }
    const ux = vx / (Math.hypot(vx, vy) || 1), uy = vy / (Math.hypot(vx, vy) || 1);
    const reach = (sp * sp) / brake + half + 4;
    const t = boundary.crossing(v.x, v.y, v.x + ux * reach, v.y + uy * reach);
    if (t < 0) {
      // Stood with the line just behind (backing off it after the stop): reversing toward it does nothing.
      if (sp < 0.5 && boundary.crossing(v.x, v.y, v.x - ux * (half + 2), v.y - uy * (half + 2)) >= 0) { d.fence = brake; d.fenceDir = (-ahead) as 1 | -1; }
      return;
    }
    const room = t * reach - half - 0.5;
    const need = room > 0.05 ? (sp * sp) / (2 * room) : brake;
    if (sp >= 0.5 && need < 0.5 * brake) return;
    d.fence = sp < 0.5 ? brake : Math.min(brake, need);
    d.fenceDir = ahead as 1 | -1;
  };
  /** The town's edge as the last footFence found it: the crossed stretch's normal. How far short of it the feet stop (m): the body's half width and a little. */
  const edgeNormal = [0, 0], FOOT_SHORT = 0.4;
  /**
   * On foot or swimming toward the town's edge (the moat bridges' carriageways, the moat itself, ISSUES V45 甲批收尾二):
   * where the line is ahead, for Player.fence to slow the player to a stand short of it (FOOT_BRAKE, no harder than
   * the legs stop), as boundaryBrake does a vehicle; before, they stood dead at the line from a run and were put
   * back over it every frame. Looked for along the way they're going, far enough to stop from that speed, else
   * a step along the way they face. Nothing is put on the carriageway (user 11-17).
   */
  const footFence = (): void => {
    player.fence = null;
    if (!boundary) return;
    const x = player.position.x, y = -player.position.z;
    if (!inTown(x, y)) return;
    const sp = Math.hypot(player.mapVx, player.mapVy);
    let ux = sp > 0.3 ? player.mapVx / sp : Math.sin(player.heading), uy = sp > 0.3 ? player.mapVy / sp : -Math.cos(player.heading);
    let len = (sp * sp) / (2 * FOOT_BRAKE) + 2;
    let t = boundary.crossing(x, y, x + ux * len, y + uy * len, edgeNormal);
    if (t < 0) {
      // (Going along it, or standing: a step along the way they face.)
      ux = Math.sin(player.heading);
      uy = -Math.cos(player.heading);
      len = 2;
      t = boundary.crossing(x, y, x + ux * len, y + uy * len, edgeNormal);
    }
    if (t < 0) return;
    let nx = edgeNormal[0], ny = edgeNormal[1];
    if (nx * ux + ny * uy < 0) { nx = -nx; ny = -ny; }
    player.fence = { nx, ny, room: t * len * (nx * ux + ny * uy) - FOOT_SHORT };
  };
  // Fallen out of the world, inside a house, boxed in (ISSUES P45): back onto the nearest pavement.
  const rescue = new Rescue(world, terrain, walls, roads, (pos, radius, z) => {
    fleet.resolveCircle(pos, radius, undefined, z);
    fences.resolveCircle(pos, radius, z);
    interiors.resolveCircle(pos, radius);
    posts.resolveCircle(pos, radius, z);
  }, pavements,
  (x, y) => shops.roomAt(x, y) !== null || (station?.floorAt(x, y) ?? null) !== null || !!museumHall?.inside(x, y),
  (x, y) => inTown(x, y) || atStation(x, y), gardenRooms);
  const metro = new Metro(scene, rescue, minimap, inTown, figures, player, station, view, sun, skyLight);
  if(station){
    const [x,y]=station.frame.at(0,150);
    rain.cover?.shelter(x,y,station.data.a,228,208,24);
  }
  for(const e of metro.entries){
    if(e.hub||e.architecture==='basin'||e.architecture==='cut')continue;
    rain.cover?.shelter(e.x-2*Math.sin(e.angle),e.y+2*Math.cos(e.angle),e.angle,3.4*(e.widthScale??1),4.27,e.z+3.56);
  }
  terrain.setFloors((x,y)=>shops.roomAt(x,y)?.floor ?? station?.floorAt(x,y) ?? metro.floors.at(x,y));
  walls.addSolid(metro.barriers);
  crowd.pits = (x, y) => metro.floors.opening(x, y, 0.8);
  crowd.rims = (p) => metro.floors.pushOut(p);
  traffic.addObstacles(metro.obstacles);
  const rescueFoot = (trouble: string) => {
    const x = player.position.x, y = -player.position.z;
    player.recover();
    const spot = rescue.placeNear(Number.isFinite(x) ? x : lastInside.x, Number.isFinite(y) ? y : lastInside.y, lastInside);
    player.teleport(spot.x, spot.y, player.heading, spot.z);
    rescue.reset();
    view.cut();
    hud.flash(trouble === 'trapped' ? L('卡住了，送回人行道', 'Stuck: back to the pavement') : L('掉出地图了，送回人行道', 'Fell off the map: back to the pavement'));
  };
  let walkDistance = view.distance;

  // What the player's vehicle hits besides walls, parked vehicles and posts: traffic (shoved, riders
  // knocked off), and the railings (knocked over).
  const others: Collidable[] = [{
    resolveCircle: (pos, radius, z) => traffic.resolveCircle(pos, radius, true, z),
    strike: (pos, radius, z, vx, vy, type, mass, kick) => traffic.strike(pos, radius, z, vx, vy, type, mass, kick),
    soft: true,
  }, {
    resolveCircle: (pos, radius, z) => fences.resolveCircle(pos, radius, z),
    strike: (pos, radius, z, vx, vy, type, mass, kick) => {
      const keep = fences.strike(pos, radius, z, vx, vy, type);
      if (keep < 1) addKick(kick, -(1 - keep) * mass * vx, -(1 - keep) * mass * vy, pos.x, pos.y);
    },
  }];
  // The belts' hedges can be driven through, throwing up leaves.
  const hedges = {
    contains: (x: number, y: number) => belts.hedgeAt(x, y) > 0,
    trample: (x: number, y: number, z: number, vx: number, vy: number, dt: number) => leaves.emit(x, y, z, vx, vy, dt, belts.hedgeAt(x, y) === 2 ? 'red' : 'green'),
  };

  const enter = (v: Vehicle) => {
    const object = fleet.take(v);
    // Back into one still rolling: the wheel again, as it goes.
    const rolling = loose.findIndex((d) => d.vehicle === v);
    if (rolling >= 0) {
      driver = loose[rolling];
      loose.splice(rolling, 1);
      driver.loose = null;
    } else driver = new Driver(v, walls, fleet, terrain, others, hedges, posts);
    const stood = standOn(v);
    if (stood) player.mount(object, 0, stood.deck ?? 0.12, standPoseOf(stood, player.pose));
    else if (v.type === VehicleType.Ebike) player.mount(object, EBIKE_SEAT.z, EBIKE_SEAT.y);
    else if (v.type === VehicleType.Bike) player.mount(object, BIKE.saddle[1], 0, pedalPose(player.pose, 0));
    else if (v.type === VehicleType.Car) {
      // Behind the wheel, seen through the glass; astride a three-wheeler.
      const l = carLayout(v.model), seat = l.seat;
      // A pedicab pedalled as a bike, on BIKE's numbers PEDICAB_SHIFT forward.
      if (CARS[v.model]?.trike === 'pedicab') player.mount(object, PEDICAB_SHIFT + BIKE.saddle[1], 0, pedalPose(player.pose, 0));
      else if (l.ride) player.mount(object, seat.z, seat.y, RIDING, seat.x);
      else player.mount(object, seat.z, seat.y - BODY.hipY, CARS[v.model]?.cab ? DRIVING_CAB : DRIVING, seat.x);
    } else if (v.type === VehicleType.Bus) {
      // At a bus's wheel, seen through its windscreen (ISSUES P49).
      player.mount(object, BUS_DRIVER.z, BUS_DRIVER.y - BODY.hipY, DRIVING_CAB, BUS_DRIVER.x);
    } else player.object.visible = false;
    walkDistance = view.distance;
    view.distance = driver.handling.cameraDistance;
    view.targetHeight = driver.handling.cameraHeight;
    view.hood = hoodOf(v, driver.handling);
  };

  /**
   * Out of the vehicle (ISSUES P26). Stopped or at a crawl, the player steps out and it stays (the
   * handbrake on); going faster, they jump: out of the door at the speed it was going, rolling over
   * the road (ragdoll), while a car runs on with nobody at the wheel until it stops or hits
   * something, and a scooter or bike, let go, topples over. `thrown`: thrown off a bike or scooter in
   * a crash, going at (vx, vy) (map m/s) when it hit. `now`: out on the spot, no getting out (the
   * regression checks tidying up).
   */
  const exit = (thrown?: { vx: number; vy: number }, now = false) => {
    if (!driver) return;
    const d = driver, v = d.vehicle;
    const speed = Math.hypot(d.vx, d.vy);
    // At a stop or a crawl, out properly (ISSUES P29): brought to a stop first (a foot down off a
    // bike), then the door opened and out, or off over the frame.
    if (!thrown && !now && speed <= BAIL_SPEED && v.type !== VehicleType.Bus && !v.overturned && !d.rolling) {
      if (Math.abs(d.speed) > 0.08 || (isCycle(v.type) && d.footing.down < 0.95)) {
        d.halt = true;
        return;
      }
      if (beginExit(d)) return;
    }
    // Off a bike or scooter on the move: a hop off and a run, or too fast for that, a fall (ISSUES P30).
    if (!thrown && !now && speed > BAIL_SPEED && isCycle(v.type)) {
      bail(d);
      return;
    }
    const side = v.type === VehicleType.Bus ? 1.75 : v.type === VehicleType.Car ? 1.5 : 0.8;
    // Step out on the left of the nose if there's room, otherwise the right.
    const lx = Math.cos(v.heading), ly = Math.sin(v.heading);
    const spots = [1, -1].map((s) => {
      const spot = { x: v.x + lx * side * s, y: v.y + ly * side * s, s };
      const x0 = spot.x, y0 = spot.y;
      walls.resolveCircle(spot, 0.35, v.z);
      fleet.resolveCircle(spot, 0.35, undefined, v.z);
      traffic.resolveCircle(spot, 0.35, false, v.z);
      posts.resolveCircle(spot, 0.35, v.z);
      return { spot, moved: Math.hypot(spot.x - x0, spot.y - y0) };
    });
    const { spot } = spots[0].moved <= spots[1].moved ? spots[0] : spots[1];
    const vx = thrown?.vx ?? d.vx, vy = thrown?.vy ?? d.vy, fast = !!thrown || Math.hypot(vx, vy) > BAIL_SPEED;
    player.dismount(scene, spot.x, spot.y, v.heading, v.z);
    // Engine off: the lamps go out.
    v.lamps?.set(0, 0, 0, plateLamp(v));
    driver = null;
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
    if (isCycle(v.type)) {
      d.release();
      // Let go of at speed it runs on and falls over; at a stop it stands where it was left.
      if (fast) fleet.topple(v, d.vx, d.vy);
      else {
        // Left standing (no room to get off properly): on its kickstand, falling over onto it (ISSUES V33).
        if (v.type === VehicleType.Bike) v.stand = 0;
        fleet.sync(v, 0);
        if (isCycle(v.type)) fleet.settle(v, 0);
      }
    } else {
      d.loose = fast ? 'coast' : 'brake';
      loose.push(d);
      fleet.sync(v);
    }
    if (fast) {
      // Out of the door, or over the bars, with the speed it was going, and a push off from it.
      const out = thrown ? 0.6 : 2;
      const sp = Math.hypot(vx, vy);
      // Over the bars the head goes first along the way it was going; out of a door, sideways.
      const dive = thrown ? { x: (vx / (sp || 1)) * 1.2, y: (vy / (sp || 1)) * 1.2 } : { x: lx * spot.s * 0.9, y: ly * spot.s * 0.9 };
      player.knockDown(ragdolls, vx * (thrown ? 0.9 : 0.85) + lx * spot.s * out, vy * (thrown ? 0.9 : 0.85) + ly * spot.s * out, thrown ? 1.5 + sp * 0.08 : 0.8, 0, 2,
        { x: thrown ? v.x : spot.x, y: thrown ? v.y : spot.y, z: v.z + (thrown ? 0.6 : 0.3), heading: v.heading }, dive);
      hud.flash(thrown ? L('摔出去了！', 'Thrown off!') : L('跳车！', 'Bailed out!'));
    }
  };

  /**
   * Off a bike or scooter on the move (ISSUES P30): hopped off to its left and run out, or, faster
   * than legs can run it out, feet first onto the road and over; the bike runs on and falls.
   */
  const bail = (d: Driver) => {
    const v = d.vehicle, h = v.heading;
    const lx = Math.cos(h), ly = Math.sin(h);
    const spot = { x: v.x + lx * 0.45, y: v.y + ly * 0.45 };
    walls.resolveCircle(spot, 0.35, v.z);
    posts.resolveCircle(spot, 0.35, v.z);
    const vx = d.vx * 0.95, vy = d.vy * 0.95, sp = Math.hypot(vx, vy);
    // The body as it sat, about where the feet come down: it comes out of that into the run.
    const seated = player.pose.mocap ? copyMocap(newMocapPose(), player.pose.mocap) : null;
    if (seated) {
      const o = v.type === VehicleType.Bike ? [0, 0, BIKE.saddle[1]] : [0, EBIKE_SEAT.y, EBIKE_SEAT.z];
      seated.hip.x += o[0] - 0.45;
      seated.hip.y += o[1];
      seated.hip.z += o[2];
    }
    player.dismount(scene, spot.x, spot.y, h, v.z);
    v.lamps?.set(0, 0, 0, plateLamp(v));
    driver = null;
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
    d.release();
    fleet.topple(v, d.vx, d.vy);
    if (sp <= RUN_OFF) {
      player.runOff(vx, vy, h, seated);
      hud.flash(L('跳下车！', 'Jumped off!'));
    } else {
      player.stumble(ragdolls, vx, vy, { x: spot.x, y: spot.y, z: v.z, heading: h });
      hud.flash(L('跳车！', 'Bailed out!'));
    }
  };

  // ---------- getting in and out at a stop (ISSUES P29) ----------

  /**
   * Getting into or out of a vehicle that stands still: walking up to its door (or a bike's left)
   * first, then the move (people/boarding.ts), and anyone sat in it pulled out.
   */
  interface Boarding {
    v: Vehicle;
    kind: 'car' | CycleKind | 'bus';
    /** A bus still in traffic (its id; `v` stands in for it, kept where it is): getting on or off, or taking it (ISSUES P49). */
    bus?: { id: number; place: number; jack: boolean };
    side: number;
    /** Getting in: the walk up to where the move starts (map points, the last that place), and for how long. */
    path: { x: number; y: number }[];
    walk: number;
    /** How long the walk up may take before giving up (s): longer the further round it goes. */
    limit: number;
    /** On the last leg: the nearest it has come, and for how long it has come no nearer (held off by the vehicle itself). */
    closest: number;
    stall: number;
    move: Move | null;
    t: number;
    /** How far its door can open (rad). */
    room: number;
    /** Someone sat in it, pulled out: who, sat how about where (m, the vehicle's frame), and limp once let go. */
    victim: { look: Look; pose: Pose; origin: [number, number, number]; scale: number } | null;
    victimDown: boolean;
    /** The vehicle's lean as it stood (a bike leant onto a stopped rider's foot). */
    tip: number;
    /** A fallen bike or scooter, picked up first: how it lies (its roll, rad; 0 standing). */
    lie: number;
    /** A shared bike's kickstand as the move found it (0 down .. 1 up), swung as the move says (ISSUES V20). */
    stand: number;
    /** Getting out: the Driver it was driven by, let go at the end. */
    driver: Driver | null;
  }
  let boarding: Boarding | null = null;
  const victimPose: Pose = { ...DRIVING };
  const boardRoot = new THREE.Vector3(), boardAt = { door: 0, tip: 0 };
  const level = new THREE.Matrix4(), seatM = new THREE.Matrix4();

  /** A map point in a vehicle's frame (m: to its left, ahead), and back. */
  const toLocal = (v: Vehicle, x: number, y: number) => {
    const dx = x - v.x, dy = y - v.y, c = Math.cos(v.heading), s = Math.sin(v.heading);
    return { x: dx * c + dy * s, z: dx * s - dy * c };
  };
  const toMap = (v: Vehicle, lx: number, lz: number) => {
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    return { x: v.x + lx * c + lz * s, y: v.y + lx * s - lz * c };
  };
  /** Whether a circle of radius r at a map point is clear of walls, posts and other vehicles. */
  const clear = (x: number, y: number, z: number, r: number, self: Vehicle) => {
    const p = { x, y };
    walls.resolveCircle(p, r, z);
    posts.resolveCircle(p, r, z);
    fleet.resolveCircle(p, r, self, z);
    traffic.resolveCircle(p, r, false, z);
    return Math.hypot(p.x - x, p.y - y) < 0.03;
  };
  /** How far the front door on `side` can swing open before it meets something (rad). */
  const doorRoom = (v: Vehicle, side: number): number => {
    const sh = carShape(v.model);
    if (!sh?.doors) return DOOR_OPEN;
    const half = sh.half, z2 = sh.doors[2], len = z2 - sh.doors[1];
    let room = 0;
    for (let a = 0.15; a <= DOOR_OPEN + 1e-3; a += 0.1) {
      for (const k of [0.55, 1]) {
        const p = toMap(v, side * (half + len * k * Math.sin(a)), z2 - len * k * Math.cos(a));
        if (!clear(p.x, p.y, v.z, 0.1, v)) return room;
      }
      room = Math.min(a, DOOR_OPEN);
    }
    return DOOR_OPEN;
  };
  /** A kick scooter or a balance scooter (cycles.ts): stood on, not sat on. */
  const standOn = (v: Vehicle) => {
    if (!isCycle(v.type) || !v.variant) return null;
    const k = cycleKind(v.type, v.variant);
    return k.ride === 'kick' || k.ride === 'board' ? k : null;
  };
  /** Stood on one: the feet on its deck, the hands on its grips (from the deck). */
  const standPoseOf = (k: ReturnType<typeof cycleKind>, out: Pose, scale = 1, lean = 0) =>
    standPose(out, k.feet!, k.grips ? [k.grips[0], k.grips[1] - (k.deck ?? 0), k.grips[2]] : null, scale, lean);
  const kindOf = (v: Vehicle): 'car' | CycleKind | null =>
    v.type === VehicleType.Bike ? 'bike' : v.type === VehicleType.Ebike ? 'ebike' : v.type === VehicleType.Car ? (carLayout(v.model).ride ? 'trike' : 'car') : null;
  /** A stopped rider's footing: the left foot down, the bike leant onto it (Driver's footwork at rest). */
  const stoppedFooting = (): Footing => ({ ...newFooting(), down: 1, roll: FOOT_LEAN });
  /** How someone sits in a vehicle (for being pulled out of it): the pose, about where (vehicle frame). */
  const seatedIn = (v: Vehicle, look: Look, waiting = false): Boarding['victim'] => {
    const kind = kindOf(v), scale = Ragdoll.scaleOf(look);
    const pose: Pose = { ...DRIVING };
    if (kind === 'bike') return { look, scale, pose: pedalPose(pose, BIKE.ready, scale, stoppedFooting()), origin: [0, 0, BIKE.saddle[1]] };
    const stood = standOn(v);
    if (stood) return { look, scale, pose: standPoseOf(stood, pose, scale), origin: [0, stood.deck ?? 0.12, 0] };
    if (kind === 'ebike') return { look, scale, pose: ridePose(pose, scale, stoppedFooting()), origin: [0, EBIKE_SEAT.y, EBIKE_SEAT.z] };
    const l = carLayout(v.model), seat = l.seat;
    if (kind === 'trike') return { look, scale, pose: ridePose(pose, scale), origin: [seat.x, seat.y, seat.z] };
    Object.assign(pose, CARS[v.model]?.cab ? DRIVING_CAB : waiting ? WAITING : DRIVING);
    return { look, scale, pose, origin: [seat.x, seat.y - BODY.hipY, seat.z] };
  };

  /**
   * Starts getting into a vehicle that stands still (ISSUES P29), `victim` sat at its wheel (pulled
   * out first); false if there's no way in (its doors blocked), and nothing has changed.
   */
  const getIn = (v: Vehicle, victim: Boarding['victim'] = null, tip = 0): boolean => {
    const kind = kindOf(v);
    if (!kind) return false;
    // A kick or balance scooter standing: just stepped onto (no seat to swing a leg over).
    if (standOn(v) && !fleet.lying(v)) { enter(v); return true; }
    // Still rolling (left to roll on after jumping out): in as it goes, no stopping to open the door.
    const rolling = loose.find((d) => d.vehicle === v);
    if (rolling && Math.hypot(rolling.vx, rolling.vy) > 0.4) return false;
    const px = player.position.x, py = -player.position.z;
    // Lying on its side: picked up first, from where its saddle and bars point (ISSUES P32).
    const lie = kind === 'bike' || kind === 'ebike' ? fleet.lying(v) : 0;
    let side = 1, room = DOOR_OPEN;
    if (lie && (kind === 'bike' || kind === 'ebike')) {
      const at = liftSpot(kind, lie), p = toMap(v, at.x, at.z);
      if (!clear(p.x, p.y, v.z, 0.25, v)) return false;
      side = Math.sign(at.x);
    } else if (kind === 'car') {
      // The door on the player's side, unless it's blocked; pulling a driver out, theirs.
      const sides = victim ? [1] : toLocal(v, px, py).x >= 0 ? [1, -1] : [-1, 1];
      const free = sides.find((sd) => {
        const at = startSpot('car', v.model, sd), p = toMap(v, at.x, at.z);
        return (room = doorRoom(v, sd)) >= DOOR_ROOM && clear(p.x, p.y, v.z, 0.3, v);
      });
      if (free === undefined) return false;
      side = free;
    } else {
      const at = startSpot(kind, v.model, 1, kind === 'trike' ? carLayout(v.model).seat : undefined), p = toMap(v, at.x, at.z);
      if (!clear(p.x, p.y, v.z, 0.25, v)) return false;
    }
    // Round the front or the back to the door, if the way there goes through the vehicle (lying
    // down, the way it lies: from just short of where it's lifted from to its tyres).
    const at = lie && (kind === 'bike' || kind === 'ebike') ? liftSpot(kind, lie) : startSpot(kind, v.model, side, kind === 'trike' ? carLayout(v.model).seat : undefined);
    const [hw, hl] = sizeOf(v);
    const lo = !lie ? -hw - 0.25 : side > 0 ? -0.35 : at.x + 0.15, hi = !lie ? hw + 0.25 : side > 0 ? at.x - 0.15 : 0.35;
    const here = toLocal(v, px, py), path: { x: number; y: number }[] = [];
    const crosses = (ax: number, az: number, bx: number, bz: number) => {
      for (let k = 1; k < 10; k++) {
        const x = ax + ((bx - ax) * k) / 10, z = az + ((bz - az) * k) / 10;
        if (x > lo && x < hi && Math.abs(z) < hl + 0.25) return true;
      }
      return false;
    };
    if (crosses(here.x, here.z, at.x, at.z)) {
      const cz = here.z >= 0 ? hl + 0.55 : -hl - 0.55, near = side > 0 ? hi + 0.3 : lo - 0.3, far = side > 0 ? lo - 0.3 : hi + 0.3;
      if (Math.sign(here.x) !== side && crosses(here.x, here.z, near, cz)) path.push(toMap(v, far, cz));
      path.push(toMap(v, near, cz));
    }
    path.push(toMap(v, at.x, at.z));
    let way = 0;
    path.forEach((q, i) => { way += i ? Math.hypot(q.x - path[i - 1].x, q.y - path[i - 1].y) : Math.hypot(q.x - px, q.y - py); });
    const limit = Math.max(APPROACH_TIME, way / APPROACH_PACE + 1.5);
    // (A fallen one stays down until it's taken hold of.)
    if (!lie) fleet.take(v);
    // Whoever was waiting in it is pulled out (not sent running from the far door).
    const evicted = fleet.evicted.indexOf(v);
    if (evicted >= 0) fleet.evicted.splice(evicted, 1);
    // (Stood on its kickstand it leans on it, ISSUES V33: the move takes it from there.)
    const stood = tip || (v.roll ?? 0);
    boarding = { v, kind, side, path, walk: 0, limit, closest: Infinity, stall: 0, move: null, t: 0, room, victim, victimDown: false, tip: lie || stood, lie, stand: v.stand ?? 0, driver: null };
    if (kind !== 'car' && !lie) fleet.sync(v, stood);
    return true;
  };

  /** Starts getting out of a vehicle stopped with the player at the wheel (ISSUES P29); false if there's no way out that way. */
  const beginExit = (d: Driver): boolean => {
    const v = d.vehicle, kind = kindOf(v);
    if (!kind) return false;
    let side = 1, room = DOOR_OPEN;
    if (kind === 'car') {
      // The driver's door, or (blocked) across the passenger's seat and out of theirs.
      const free = [1, -1].find((sd) => {
        const at = startSpot('car', v.model, sd), p = toMap(v, at.x, at.z);
        return (room = doorRoom(v, sd)) >= DOOR_ROOM && clear(p.x, p.y, v.z, 0.3, v);
      });
      if (free === undefined) return false;
      side = free;
    } else {
      const at = startSpot(kind, v.model, 1, kind === 'trike' ? carLayout(v.model).seat : undefined), p = toMap(v, at.x, at.z);
      if (!clear(p.x, p.y, v.z, 0.25, v)) return false;
    }
    const trikeSeat = kind === 'trike' ? carLayout(v.model).seat : undefined;
    const move = kind === 'car' ? carOut(v.model, side, 1, room) : cycleOff(kind, 1, kind === 'trike' ? null : { ...d.footing }, trikeSeat);
    // Engine off, the lamps out; the camera back to walking.
    v.lamps?.set(0, 0, 0, plateLamp(v));
    d.halt = false;
    driver = null;
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
    boarding = { v, kind, side, path: [], walk: 0, limit: APPROACH_TIME, closest: Infinity, stall: 0, move, t: 0, room, victim: null, victimDown: false, tip: d.footing.roll, lie: 0, stand: v.stand ?? 1, driver: d };
    return true;
  };

  /** One frame of getting in or out: the walk up, then the move; done, the player is at the wheel or on foot. */
  const stepBoarding = (dt: number) => {
    const b = boarding!, v = b.v;
    if (b.bus) {
      // The bus stays where it is, its front door open, till they're on (or off).
      const info = traffic.bus(b.bus.id);
      if (!info || !traffic.holdBus(b.bus.id, 1.5)) { abortBoarding(); return; }
      Object.assign(v, { x: info.x, y: info.y, z: info.z, heading: info.heading });
    }
    level.makeRotationY(v.heading).setPosition(v.x, v.z, -v.y);
    if (!b.move) {
      // Walking up to it.
      b.walk += dt;
      const px = player.position.x, py = -player.position.z;
      // (There already, waiting for a bus's door to open: nothing left to walk.)
      const to = b.path[0] ?? { x: px, y: py }, dx = to.x - px, dy = to.y - py, d = Math.hypot(dx, dy), last = b.path.length === 1;
      // Near enough, or as near as it gets: a bike's or a car's own bulk keeps the feet some 10–20 cm
      // off the spot, and the move steps in from wherever they stand (no waiting out the clock, ISSUES P31).
      if (last) {
        if (d < b.closest - 0.01) { b.closest = d; b.stall = 0; }
        else b.stall += dt;
      }
      if (d < (last ? 0.1 : 0.35) || (last && d < (b.kind === 'bus' ? BUS_STALL_NEAR : STALL_NEAR) && b.stall > STALL_TIME)) b.path.shift();
      // Held up on the way (a post, a wall, someone's bike): no getting in from here.
      if (b.walk >= b.limit && b.path.length && Math.hypot(b.path[b.path.length - 1].x - px, b.path[b.path.length - 1].y - py) > 0.6) {
        abortBoarding();
        hud.flash(L('过不去', 'Can’t get through'));
        return;
      }
      if (b.path.length && b.walk < b.limit) {
        player.update(dt, input, view.yaw, { x: dx / (d || 1), y: dy / (d || 1), pace: last ? Math.min(APPROACH_PACE, Math.max(0.6, d * 2.2)) : APPROACH_PACE });
        if (player.rag) { abortBoarding(); return; }
        view.onFoot(player.heading, player.speed, player.bob, 0);
        view.update(dt, player.position);
        hud.setPrompt('');
        return;
      }
      // There: the move, from just as they stand.
      const here = toLocal(v, player.position.x, -player.position.z);
      const walker: Walker = player.pose.mocap
        ? { mp: copyMocap(newMocapPose(), player.pose.mocap), bend: player.pose.bend ?? 0, nod: player.pose.head, x: here.x, z: here.z, yaw: player.heading - v.heading, tip: b.tip }
        : { ...standing(here.x, here.z, player.heading - v.heading), tip: b.tip };
      const victim = b.victim ? { pose: b.victim.pose, scale: b.victim.scale } : undefined;
      const trikeSeat = b.kind === 'trike' ? carLayout(v.model).seat : undefined;
      if (b.lie && (b.kind === 'bike' || b.kind === 'ebike')) {
        // Taken hold of: up off the ground as they lift it.
        b.move = cycleLift(b.kind, walker, 1, stoppedFooting(), b.lie);
        fleet.raise(v);
      } else if (b.kind === 'bus') {
        // Up the step once the door is open (ISSUES P49).
        if (b.bus && traffic.busDoors(b.bus.id) < 0.8) { view.update(dt, player.position); return; }
        if (b.bus?.jack && b.victim) {
          // The driver, out of traffic's hands into the move's.
          const look = traffic.dropDriver(b.bus.id);
          if (look) Object.assign(b.victim, { look, scale: Ragdoll.scaleOf(look) });
        }
        b.move = b.bus?.jack && b.victim ? busJack(walker, 1, { pose: b.victim.pose, scale: b.victim.scale }) : busOn(walker, 1, busPlace(b.bus!.place));
      } else b.move = b.kind === 'car' ? carIn(v.model, b.side, walker, 1, b.room, victim) : cycleOn(b.kind, walker, 1, b.kind === 'trike' ? null : stoppedFooting(), trikeSeat, victim);
      b.t = 0;
    }
    b.t += dt;
    const move = b.move, t = Math.min(b.t, move.duration);
    move.pose(t, player.pose, boardRoot, boardAt);
    // The figure in the vehicle's level frame, about the ground under its hips.
    if (player.object.parent !== scene) scene.add(player.object);
    player.object.position.copy(boardRoot).applyMatrix4(level);
    player.object.rotation.set(0, v.heading, 0);
    player.object.scale.setScalar(1);
    player.object.visible = true;
    player.position.copy(player.object.position);
    if (move.door) holdDoor(v, move.door, boardAt.door);
    // A shared bike's kickstand flicked up getting on, kicked down getting off.
    if (move.stand && v.type === VehicleType.Bike) {
      const k = THREE.MathUtils.smoothstep(t, move.stand.t0, move.stand.t1);
      v.stand = b.stand + (move.stand.to - b.stand) * k;
    }
    // (Lifted off its side, it comes up off its bars onto its tyres: lieLift.)
    if (b.kind !== 'car' && b.kind !== 'bus') fleet.sync(v, boardAt.tip, lieLift(boardAt.tip));
    // Someone pulled out: drawn as the move has them until let go, then limp, and up and away.
    if (b.victim && move.victim && !b.victimDown && b.t >= move.victim.letGo) {
      b.victimDown = true;
      move.victimAt(move.victim.letGo, victimPose);
      const look = b.victim.look;
      const rag = ragdolls.spawn(look, false, (r) => crowd.spawnFleeing(r.feet.x, -r.feet.z, look, player.position.x, -player.position.z));
      const f = move.victim.fling, c = Math.cos(v.heading), sn = Math.sin(v.heading);
      // (The vehicle's frame into the scene: its left is (cos h, 0, -sin h), ahead (sin h, 0, cos h).)
      rag.start(new THREE.Vector3(v.x, v.z, -v.y), v.heading, victimPose.mocap, f.x * c + f.z * sn, f.y, -f.x * sn + f.z * c);
    }
    view.onFoot(v.heading, 0, 0, 0);
    view.update(dt, player.position);
    hud.setPrompt('');
    if (b.t >= move.duration) finishBoarding();
  };

  /** The one being pulled out, drawn as they sit (walking up) or as the move has them; and the player at the end. */
  const drawBoarding = () => {
    const b = boarding;
    if (!b?.victim || b.victimDown) return;
    // A bus's driver is drawn in traffic till they're taken hold of.
    if (b.kind === 'bus' && !b.move) return;
    if (b.move?.victim) {
      b.move.victimAt(b.t, victimPose);
      figures.add(level, b.victim.look, victimPose, b.v.z);
    } else {
      // Still sat, as they were drawn in traffic: about their seat, leant with the bike.
      const o = b.victim.origin;
      if (b.v.object && b.kind !== 'car') {
        b.v.object.updateWorldMatrix(true, false);
        seatM.copy(b.v.object.matrixWorld);
      } else seatM.copy(level);
      seatM.multiply(new THREE.Matrix4().makeTranslation(o[0], o[1], o[2]));
      figures.add(seatM, b.victim.look, b.victim.pose);
    }
  };

  const finishBoarding = () => {
    const b = boarding!, v = b.v;
    boarding = null;
    if (b.bus) {
      const id = b.bus.id;
      if (b.move?.kind === 'bus-off') {
        const end = b.move.end!, at = toMap(v, end.x, end.z);
        player.dismount(scene, at.x, at.y, v.heading + end.yaw, v.z);
        traffic.holdBus(id, 1.2);
      } else if (b.bus.jack) {
        // At the wheel: the bus comes out of traffic as the player's, its passengers piling out (ISSUES P49).
        if (!hijack(id, true)) alight();
      } else if (traffic.seatPlayer(id, b.bus.place)) {
        if (player.object.parent !== scene) scene.add(player.object);
        ridingPlace = b.bus.place;
        board(id);
      } else player.dismount(scene, player.position.x, -player.position.z, player.heading, player.position.y);
      return;
    }
    if (b.move?.door) holdDoor(v, b.move.door, 0);
    if (b.move?.kind === 'car-out' || b.move?.kind === 'cycle-off') {
      const end = b.move.end!, at = toMap(v, end.x, end.z);
      player.dismount(scene, at.x, at.y, v.heading + end.yaw, v.z);
      const d = b.driver!;
      if (isCycle(v.type)) {
        d.release();
        // Let go of with its kickstand down: over onto it (ISSUES V33).
        v.roll = boardAt.tip;
        fleet.sync(v);
        if (v.type === VehicleType.Bike && (v.stand ?? 1) < 0.01) fleet.settle(v, boardAt.tip);
        // An e-bike pulled back up onto its centre stand.
        if (v.type === VehicleType.Ebike) fleet.settle(v, 0);
      } else {
        d.loose = 'brake';
        loose.push(d);
        fleet.sync(v);
      }
      return;
    }
    // In: at the wheel, sat as the move left them (a bike's rider with a foot down, the pedals set).
    enter(v);
    if (b.victim) hud.flash(b.kind === 'car' ? L('抢到一辆车！', 'Car jacked!') : b.kind === 'bike' ? L('抢到一辆单车！', 'Bike nicked!') : b.kind === 'ebike' ? L('抢到一辆电动车！', 'E-bike nicked!') : L('抢到一辆三轮车！', 'Tricycle nicked!'));
    if (driver && isCycle(v.type)) {
      Object.assign(driver.footing, stoppedFooting());
      driver.crank = BIKE.ready;
      fleet.sync(v, driver.footing.roll);
    }
  };

  /** Getting in or out cut short (knocked down, a teleport): the door shut, the vehicle left as it is, anyone held let go. */
  const abortBoarding = () => {
    const b = boarding;
    if (!b) return;
    boarding = null;
    if (b.move?.door) holdDoor(b.v, b.move.door, 0);
    // A fallen one let go of on the way up falls back down; nearly up, it's left standing.
    if (b.lie && b.move && Math.abs(boardAt.tip) > 0.35) fleet.drop(b.v, boardAt.tip);
    else if (b.kind !== 'car' && b.kind !== 'bus') fleet.sync(b.v);
    if (b.driver) {
      if (isCycle(b.v.type)) b.driver.release();
      else {
        b.driver.loose = 'brake';
        loose.push(b.driver);
      }
    }
    if (b.victim && !b.victimDown) {
      const p = b.kind === 'bus' ? toMap(b.v, BUS_DOOR_SPOT.x - 0.5, BUS_DOOR_SPOT.z) : toMap(b.v, b.v.type === VehicleType.Car ? 1.4 : 0.6, 0);
      crowd.spawnFleeing(p.x, p.y, b.victim.look, player.position.x, -player.position.z);
    }
    if (player.object.parent !== scene) scene.add(player.object);
    if (!player.rag && b.move) player.dismount(scene, player.position.x, -player.position.z, player.heading, player.position.y);
  };

  /** A bike or scooter lying where it fell in traffic (Traffic.fallenNear): the player's to pick up and ride (ISSUES P32). */
  const pickUp = (index: number) => {
    const f = traffic.takeFallen(index);
    if (!f) return;
    const v = fleet.spawn(f.type, f.x, f.y, f.heading, f.color, f.z, f.loadColor ?? undefined, 0, false, undefined, undefined, f.variant, f.load);
    v.transient = true;
    // It was being ridden: the kickstand up.
    if (isCycle(f.type)) { v.stand = 1; v.roll = 0; }
    fleet.lay(v, f.side);
    if (!getIn(v)) hud.flash(L('过不去', 'Can’t get through'));
  };

  /** Lets go of a vehicle nobody drives any more (rolled to a stop): parked where it is. */
  const settle = (d: Driver) => {
    d.release();
    const i = loose.indexOf(d);
    if (i >= 0) loose.splice(i, 1);
    d.vehicle.lamps?.set(0, 0, 0, plateLamp(d.vehicle));
    fleet.sync(d.vehicle);
  };

  /**
   * Takes a vehicle from traffic (or the bus `only`): only one going slowly (ISSUES P26). Its
   * driver or rider is pulled out on the far side and falls, limp, then gets up and runs; the
   * player drives on from there at the speed it was going.
   */
  /** `pulled`: the driver has been pulled out already, by the move (a bus, ISSUES P49). */
  const hijack = (only = 0, pulled = false): boolean => {
    const px = player.position.x, py = -player.position.z;
    const near = only ? traffic.bus(only) : traffic.nearest(px, py, ENTER_REACH, player.position.y);
    if (!near) return false;
    const limit = isCycle('type' in near ? near.type : VehicleType.Bus) ? JACK_RIDER_SPEED : JACK_SPEED;
    if (Math.abs(near.speed) > limit) {
      hud.flash(L('车开得太快，抢不上', 'Too fast to hijack'));
      return false;
    }
    const taken = traffic.hijack(px, py, only ? 1e9 : ENTER_REACH, player.position.y, only);
    if (!taken) return false;
    // (With what was on its rack: a delivery rider's box, a top case, a carton; ISSUES V42.)
    const v = fleet.spawn(taken.type, taken.x, taken.y, taken.heading, taken.color, taken.z, isCycle(taken.type) ? taken.loadColor ?? undefined : undefined, taken.model, taken.green, taken.plate, taken.traits, taken.variant, taken.load);
    v.transient = true;
    v.health = taken.health;
    if (isCycle(taken.type)) { v.stand = 1; v.roll = 0; }
    if (v.dents && taken.dent.w > 0) v.dents[0].copy(taken.dent);
    // A car's passengers get out of the far side and run (a bus's below).
    if (taken.type !== VehicleType.Bus) taken.passengers.forEach((look, k) => {
      const fx = Math.sin(taken.heading), fy = -Math.cos(taken.heading), lx2 = Math.cos(taken.heading), ly2 = Math.sin(taken.heading);
      const q = { x: taken.x - lx2 * 1.5 + fx * (0.4 - k * 0.9), y: taken.y - ly2 * 1.5 + fy * (0.4 - k * 0.9) };
      walls.resolveCircle(q, 0.35, taken.z);
      crowd.spawnFleeing(q.x, q.y, look, player.position.x, -player.position.z);
    });
    // Stopped (at the lights): held up, the player walks to the door and pulls them out (ISSUES P29).
    if (Math.abs(near.speed) < JACK_STILL && taken.type !== VehicleType.Bus) {
      const look = taken.rider ?? randomLook();
      if (getIn(v, seatedIn(v, look), isCycle(taken.type) ? FOOT_LEAN : 0)) return true;
    }
    // Pulled out on the far side from the player (a rider pushed off it), falling.
    const lx = Math.cos(taken.heading), ly = Math.sin(taken.heading);
    if (!pulled) {
    const side = (px - taken.x) * lx + (py - taken.y) * ly > 0 ? -1 : 1;
    const reach = taken.type === VehicleType.Bus ? 1.6 : taken.type === VehicleType.Car ? 1.2 : 0.5;
    const spot = { x: taken.x + lx * reach * side, y: taken.y + ly * reach * side };
    walls.resolveCircle(spot, 0.35, taken.z);
    const look = taken.rider ?? randomLook();
    const rag = ragdolls.spawn(look, false, (r) => crowd.spawnFleeing(r.feet.x, -r.feet.z, look, player.position.x, -player.position.z));
    // Off a bike or scooter from where they sat on it (ISSUES P38), out of a car from standing up out of the door.
    if (isCycle(taken.type)) rag.start(new THREE.Vector3(spot.x, taken.z, -spot.y), taken.heading, null, 0, 0, 0, seatedRest(taken.type === VehicleType.Bike ? 0.92 : 0.8));
    else rag.start(new THREE.Vector3(spot.x, taken.z + 0.25, -spot.y), taken.heading, null, 0, 0, 0);
    rag.hit(taken.vx * 0.8 + lx * side * 1.6, 1, -(taken.vy * 0.8 + ly * side * 1.6), 0, 2, 1);
    // Yanked out by the collar: the shoulders go first and they land on their back.
    rag.tilt(lx * side, ly * side, 0.9);
    rag.hit(lx * side * 0.9, 0.3, -ly * side * 0.9, 0.3, 1.4, 3);
    }
    // A bus empties: the passengers that were in it pile out of the two doors and run for it.
    if (taken.type === VehicleType.Bus) {
      const fx = Math.sin(taken.heading), fy = -Math.cos(taken.heading);
      taken.passengers.forEach((look, k) => {
        const along = (k % 2 ? BUS.middleDoor : BUS.frontDoor) + (Math.random() - 0.5) * 0.8, out = 1.8 + Math.random();
        const q = { x: taken.x + fx * along + fy * out, y: taken.y + fy * along - fx * out };
        walls.resolveCircle(q, 0.35, taken.z);
        crowd.spawnFleeing(q.x, q.y, look, taken.x, taken.y);
      });
    }
    enter(v);
    // On at the speed it was going.
    if (driver) {
      const fx = Math.sin(taken.heading), fy = -Math.cos(taken.heading);
      driver.speed = taken.vx * fx + taken.vy * fy;
    }
    hud.flash(taken.type === VehicleType.Car ? L('抢到一辆车！', 'Car jacked!') : taken.type === VehicleType.Bus ? L('抢到一辆公交车！乘客们在尖叫', 'Bus jacked! The passengers are screaming') : L('抢到一辆电动车！', 'E-bike nicked!'));
    return true;
  };

  /** Gets on a bus waiting at a stop, as a passenger: it carries on along its way with the player aboard. */
  const board = (id: number) => {
    riding = id;
    player.object.visible = false;
    walkDistance = view.distance;
    view.distance = BUS_RIDE_CAMERA[0];
    view.targetHeight = BUS_RIDE_CAMERA[1];
    hud.flash(L(...FARES[Math.floor(Math.random() * FARES.length)]));
  };
  /** Steps off the bus by its front door (or wherever it was, if it has gone). */
  const alight = (at?: { x: number; y: number; z: number }) => {
    const door = traffic.busDoor(riding) ?? at ?? { x: player.position.x, y: -player.position.z, z: player.position.y };
    traffic.unseatPlayer(riding);
    riding = 0;
    wantOff = false;
    walls.resolveCircle(door, 0.35, door.z);
    player.object.visible = true;
    player.teleport(door.x, door.y, player.heading);
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
  };
  // ---------- on and off a bus, by its front door (ISSUES P49) ----------
  /** Where the player sits (or stands) on the bus they ride, and whether they've asked to get off. */
  let ridingPlace = -1, wantOff = false;
  /** A place on a bus (traffic's seat numbers: 100 and up, standing) as the moves take it. */
  const busPlace = (place: number): BusPlace => {
    if (place >= 0 && place < 100) { const h = BUS_SEATS[place]; return { hip: [h.x, h.y, h.z], pose: BUS_SEATED, face: 0 }; }
    const st = BUS_STANDS[Math.max(0, place - 100)] ?? BUS_STANDS[0];
    return { hip: [st.at.x, st.at.y, st.at.z], pose: null, face: st.face };
  };
  /** A bus in traffic as the boarding moves see it: where it stands (kept up to date while they're at it). */
  const busStandIn = (id: number): Vehicle | null => {
    const info = traffic.bus(id);
    return info ? ({ type: VehicleType.Bus, model: 0, x: info.x, y: info.y, z: info.z, heading: info.heading } as unknown as Vehicle) : null;
  };
  /**
   * Off to a bus's front door (round its nose if it's on the far side), held there by the driver, and
   * up its step: to a seat, or (`jack`) to pull the driver out and take the wheel. False if it can't be.
   */
  const startBus = (id: number, jack: boolean): boolean => {
    const v = busStandIn(id);
    if (!v) return false;
    const place = jack ? -1 : traffic.placeFor(id);
    if (place === null) { hud.flash(L('车上挤满了，等下一班', 'The bus is full: wait for the next one')); return false; }
    traffic.holdBus(id, 6);
    const px = player.position.x, py = -player.position.z, here = toLocal(v, px, py);
    const path: { x: number; y: number }[] = [];
    // On the far side (the driver's): round the front.
    if (here.x > -BUS.hw) {
      if (here.x > BUS.hw - 0.2) path.push(toMap(v, BUS.hw + 0.7, BUS.hl + 0.7));
      path.push(toMap(v, -BUS.hw - 0.7, BUS.hl + 0.7));
    }
    path.push(toMap(v, BUS_DOOR_SPOT.x, BUS_DOOR_SPOT.z));
    let way = 0;
    path.forEach((q, i) => { way += i ? Math.hypot(q.x - path[i - 1].x, q.y - path[i - 1].y) : Math.hypot(q.x - px, q.y - py); });
    const look = randomLook();
    const victim = jack ? { look, scale: Ragdoll.scaleOf(look), pose: { ...DRIVING_CAB }, origin: [BUS_DRIVER.x, BUS_DRIVER.y - BODY.hipY, BUS_DRIVER.z] as [number, number, number] } : null;
    boarding = { v, kind: 'bus', bus: { id, place, jack }, side: -1, path, walk: 0, limit: Math.max(APPROACH_TIME, way / APPROACH_PACE + 1.5), closest: Infinity, stall: 0, move: null, t: 0, room: 0, victim, victimDown: false, tip: 0, lie: 0, stand: 0, driver: null };
    traffic.holdBus(id, way / APPROACH_PACE + 4);
    return true;
  };
  /** Off the bus the player rides, once it has stopped with its door open: up out of the seat and down the step. */
  const leaveBus = () => {
    const id = riding, v = busStandIn(id);
    if (!v) { alight(); return; }
    traffic.unseatPlayer(id);
    riding = 0;
    wantOff = false;
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
    // Out on the door's side, looking on at it from the pavement.
    view.yaw = v.heading - Math.PI / 2 - 0.5;
    view.cut();
    boarding = { v, kind: 'bus', bus: { id, place: ridingPlace, jack: false }, side: -1, path: [], walk: 0, limit: APPROACH_TIME, closest: Infinity, stall: 0, move: busOff(1, busPlace(ridingPlace)), t: 0, room: 0, victim: null, victimDown: false, tip: 0, lie: 0, stand: 0, driver: null };
  };

  /**
   * A taxi (ISSUES P49), hailed with G: to the waypoint, the ride skipped. The fare goes by the way it
   * would drive (the router, cars' roads, one-ways), and the player is set down on the pavement there.
   */
  const hailTaxi = (id: number) => {
    const t = minimap.target, px = player.position.x, py = -player.position.z;
    if (!t) { hud.flash(L('先按 M 在地图上标好目的地，再打车', 'Set a waypoint on the map (M) first, then hail a taxi')); return; }
    if (atStation(t.x, t.y) || atStation(px, py)) { hud.flash(L('出租车去不了南广场，请乘 4 号线或摆渡船', 'To South Square, take Line 4 or the ferry')); return; }
    const route = router.route(px, py, t.x, t.y, (e: GraphEdge) => traffic.canDrive(VehicleType.Car, e));
    if (!route || route.length < 4) { hud.flash(L('师傅说那儿开不进去', 'The driver says he can’t get in there')); return; }
    let length = 0;
    for (let i = 2; i < route.length; i += 2) length += Math.hypot(route[i] - route[i - 2], route[i + 1] - route[i - 1]);
    if (length < 300) { hud.flash(L('这么近，走过去吧', 'It’s that close? Walk')); return; }
    const km = length / 1000, fare = taxiFare(km);
    hud.fade(() => {
      traffic.remove(id);
      const ex = route[route.length - 2], ey = route[route.length - 1];
      const spot = rescue.placeNear(ex, ey, lastInside);
      player.recover();
      player.teleport(spot.x, spot.y, player.heading, spot.z);
      rescue.reset();
      view.cut();
      // (The clock on by the ride, at a taxi's pace through the old town: ISSUES B124.)
      clock.advance((length / TAXI_PACE) * MINUTES_PER_SECOND);
      hud.flash(L(`到了，${km.toFixed(1)} 公里，车费 ${fare} 元`, `Here you are: ${km.toFixed(1)} km, fare ¥${fare}`));
    });
  };

  /** A taxi to hail within reach (a few times a second; ISSUES P49). */
  let taxiTimer = 0, taxiSeen = 0;
  const taxiAhead = (x: number, y: number, z: number) => {
    if ((taxiTimer -= 1 / 60) <= 0) { taxiTimer = 0.15; taxiSeen = traffic.taxiNear(x, y, TAXI_REACH, z); }
    return taxiSeen;
  };

  /** Onto the ferry at its landing (ISSUES B74): sat by a window till it comes alongside the other side. */
  /** The landing the player got on at (to tell waiting to go from having got there). */
  let boardedAt = '';
  const boardFerry = (i: number) => {
    if (!ferry) return;
    ferry.board(i);
    boardedAt = Ferry.from(ferry.boats[i].route);
    player.object.visible = false;
    walkDistance = view.distance;
    view.distance = 17;
    view.targetHeight = 3.2;
    hud.flash(L(`上船了，开往${Ferry.to(ferry.boats[i].route)}（免费）`, `On board for ${placeName(Ferry.to(ferry.boats[i].route))} (free)`));
  };
  /** Off the ferry by its gate, onto the landing. */
  const alightFerry = () => {
    const at = ferry?.alight();
    if (!at) return;
    player.object.visible = true;
    player.teleport(at.x, at.y, at.heading, at.z);
    view.distance = walkDistance;
    view.targetHeight = WALK_CAMERA_HEIGHT;
    view.hood = null;
    Object.assign(lastInside, { x: at.x, y: at.y });
    view.yaw = player.heading + Math.PI;
  };
  /** From a seat on the bus: throw the driver out and take the wheel. */
  const seizeWheel = () => {
    const id = riding;
    traffic.unseatPlayer(id);
    riding = 0;
    wantOff = false;
    player.object.visible = true;
    if (!hijack(id)) alight();
  };
  const tour = TOUR.map((name) => ({ name, at: findPlace(name) })).filter((s) => s.at) as { name: string; at: { x: number; y: number } }[];
  // The town bicycles keep to round the sights (ISSUES V21).
  traffic.sights = tour.map((t) => t.at);
  let tourIndex = 0;
  const teleportTo = (name: string): boolean => {
    const at = findPlace(name);
    if (!at) return false;
    // A landing before a gate is on foot ground: taken as it is, facing the gate (a vehicle goes onto the road by it).
    const spot = at.heading !== undefined && !driver ? at : roads.snap(at.x, at.y) ?? at;
    // Up off the ground, and whatever was rolling on left where it stopped; getting in or out cut short.
    abortBoarding();
    player.recover();
    for (const d of [...loose]) settle(d);
    if (driver) {
      // Bring the vehicle along.
      Object.assign(driver.vehicle, spot);
      driver.speed = driver.slip = 0;
      fleet.sync(driver.vehicle);
    } else {
      player.teleport(spot.x, spot.y, at.heading ?? player.heading);
      if (at.heading !== undefined) view.yaw = at.heading + Math.PI;
    }
    // Traffic and crowds refill around the new spot.
    traffic.reset();
    crowd.reset();
    ragdolls.clear();
    wrecks.reset();
    skids.reset();
    bits.reset();
    flames.reset();
    animals.reset();
    boats.reset();
    view.cut();
    hud.flash(L(`传送到 ${name}`, `Teleported to ${placeName(name)}`));
    return true;
  };

  const { spawn } = world;
  // Scene heading 0 faces +z (south); map heading is measured from east, counter-clockwise.
  player.teleport(spawn.x, spawn.y, Math.PI / 2 + spawn.heading);
  view.yaw = player.heading + Math.PI;
  const spawnParam = params.get('spawn');
  const metroSpawn = metro.entries.find(e => spawnParam === stationName(e.station) + e.number + '口');
  if (metroSpawn) {
    view.yaw = metroSpawn.angle;
    player.teleport(metroSpawn.x + 1.6 * Math.sin(view.yaw), metroSpawn.y - 1.6 * Math.cos(view.yaw), view.yaw + Math.PI, metroSpawn.z);
    Object.assign(lastInside, { x: metroSpawn.x, y: metroSpawn.y });
    view.cut();
  } else if (spawnParam) teleportTo(spawnParam);
  if (!metroSpawn) {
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
    renderer.getDrawingBufferSize(drawSize);
    reflection?.setSize(drawSize.x, drawSize.y);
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
  }, quality.settings.res, resParam);

  // The picture tier and the power saver (quality.ts, ISSUES F15): all but the texture size change at
  // once (that from the next visit: textureSize.ts).
  const applyQuality = () => {
    const q = quality.settings;
    resolution.configure(q.res, quality.fps);
    grade?.setSamples(q.samples);
    // (?sharepipes, a trial, ISSUES F26: the mirror image and the street cube drawn into buffers of the same make as
    // the picture's, so the three passes share their Metal pipelines.)
    if (grade && SHARE_PIPES) { reflection?.setSamples(q.samples); streetCube?.setSamples(q.samples); }
    grade?.setPost(q.post);
    // No shadow pass on the low tier (F21): the soft spots under people and vehicles stand in.
    renderer.shadowMap.enabled = q.shadows;
    sun.castShadow = q.shadows;
    if (reflection) reflection.enabled = q.reflection;
    sunNear.castShadow = q.shadowNear > 0;
    if (q.shadowNear > 0 && sunNear.shadow.mapSize.x !== q.shadowNear) {
      sunNear.shadow.mapSize.set(q.shadowNear, q.shadowNear);
      sunNear.shadow.map?.dispose();
      sunNear.shadow.map = null;
    }
    if (sun.shadow.mapSize.x !== q.shadowMap) {
      sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    const r = q.shadowReach;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r });
    sun.shadow.camera.updateProjectionMatrix();
    cull.scale = q.view;
    houseDetails.scale = q.view;
    if (fixedDay) resetLight();
  };
  applyQuality();
  quality.onChange(applyQuality);
  // Big textures at half size on the low tier, those streamed in later as well (halveFresh in the loop).
  halveTextures(scene);

  // The physics of knocks (ISSUES V13, V14, P25): what's moving this frame, what can hit the player,
  // where bodies are thrown, the hydrants knocked over and spraying, and when to tidy up.
  const movers: Mover[] = [], hitters: Mover[] = [], touch = [0, 0, 0, 0];
  const ragWorld = {
    ground: (x: number, y: number, ref: number) => terrain.heightAt(x, y, ref),
    solid: (pos: { x: number; y: number }, radius: number, z: number) => {
      walls.resolveCircle(pos, radius, z);
      posts.resolveCircle(pos, radius, z);
    },
    bowl: (rag: Ragdoll, x: number, y: number, z: number, vx: number, vy: number) => ragBowl(rag, x, y, z, vx, vy),
    // Into a canal (ISSUES P41): the bodies float and swim out.
    water: (x: number, y: number, ref: number) => terrain.isOpenWater(x, y, ref),
    splash: (x: number, y: number, speed: number) => exhaust.splash(x, y, WATER_LEVEL, speed),
  };
  // The ways out of the water: the river steps, or a bank clear of walls and railings behind its coping.
  const waterExits: WaterExits = {
    terrain,
    steps: riverSteps,
    ladders,
    splash: (x, y, speed) => { if (Math.abs(x - player.position.x) < 80 && Math.abs(y + player.position.z) < 80) exhaust.splash(x, y, WATER_LEVEL, speed); },
    clear: (fx, fy, x, y, z) => {
      for (let k = 1; k <= 4; k++) {
        const q = { x: fx + ((x - fx) * k) / 4, y: fy + ((y - fy) * k) / 4 };
        const ox = q.x, oy = q.y;
        walls.resolveCircle(q, 0.2, z);
        posts.resolveCircle(q, 0.2, z);
        if (Math.hypot(q.x - ox, q.y - oy) > 0.02) return false;
      }
      return true;
    },
  };
  fleet.onSplash = (x, y, speed) => exhaust.splash(x, y, WATER_LEVEL, speed);
  crowd.exits = waterExits;
  player.exits = waterExits;
  ragdolls.onSwim = (r) => { if (r.look) crowd.addSwimmer(r.x, r.y, 0, r.look); };
  // A body flying into people bowls them over (ISSUES P27): the crowd, and the player on foot.
  const ragBowl = (rag: Ragdoll, x: number, y: number, z: number, vx: number, vy: number): number => {
    let lost = crowd.bowl(rag, x, y, z, vx, vy);
    if (!driver && !riding && !player.rag) {
      const px = player.position.x, py = -player.position.z, pz = player.position.y, d = Math.hypot(px - x, py - y);
      if (d < 0.65 && z > pz - 0.2 && z < pz + 1.9) {
        const sp = Math.hypot(vx, vy), nx = d > 1e-3 ? (px - x) / d : vx / (sp || 1), ny = d > 1e-3 ? (py - y) / d : vy / (sp || 1);
        const closing = (vx - player.mapVx) * nx + (vy - player.mapVy) * ny;
        if (closing > 1.5) {
          const dv = closing * 0.55;
          if (dv > 2.2) player.knockDown(ragdolls, player.mapVx + nx * dv, player.mapVy + ny * dv, 0.5, 1.2, 1.8);
          lost += dv / (sp || 1);
        }
      }
    }
    return lost;
  };
  // What a post going over comes down on: vehicles' roofs and bonnets, people (ISSUES V17 P27).
  posts.under = {
    top: (x, y, z) => Math.max(fleet.topAt(x, y, z), traffic.topAt(x, y, z)),
    crush: (x, y, z, dv) => { if (!fleet.crush(x, y, z, dv)) traffic.crush(x, y, z, dv); },
    people: (x, y, z, r, vx, vy, vz) => {
      let any = crowd.crushed(x, y, z, r, vx, vy, vz);
      if (!driver && !riding && !player.rag) {
        const px = player.position.x, py = -player.position.z, pz = player.position.y;
        if (Math.hypot(px - x, py - y) < r + 0.35 && z > pz && z < pz + 1.8) {
          player.knockDown(ragdolls, vx, vy, vz, 1.8, 2);
          view.shake(0.3);
          any = true;
        }
      }
      return any;
    },
  };
  /** How far a car's blast reaches (m). */
  const BLAST = 9;
  /** A car going up at map point (x, y), height z (ISSUES V16): everything near it thrown, the view shaken. */
  const blast = (x: number, y: number, z: number, v: Vehicle) => {
    crowd.blast(x, y, z, BLAST, 1);
    ragdolls.blast(x, y, z, BLAST, 1);
    fleet.blast(x, y, z, BLAST, 1, v);
    traffic.blast(x, y, z, BLAST, 1);
    posts.blast(x, y, z, BLAST, 1);
    animals.blast(x, y, z, BLAST, 1);
    const px = player.position.x, py = -player.position.z, d = Math.hypot(px - x, py - y);
    // The player on foot near it: off their feet.
    if (!driver && !riding && !player.rag && d < BLAST && Math.abs(player.position.y - z) < 3) {
      const f = 1 - d / BLAST, go = 12 * f;
      player.knockDown(ragdolls, ((px - x) / (d || 1)) * go, ((py - y) / (d || 1)) * go, 2 + 4 * f, 5, 6);
    }
    view.shake(Math.max(0, Math.min(1, 1.2 * (1 - d / 60))));
  };
  wrecks.onExplode = (v) => {
    const x = v.x, y = v.y, z = v.z;
    // Still at the wheel: blown out of the door (knocked down, ISSUES V16).
    if (driver?.vehicle === v) {
      const out = Math.cos(v.heading), side = Math.sin(v.heading);
      exit({ vx: driver.vx + out * 6, vy: driver.vy + side * 6 });
    }
    // Up it goes, as a box tumbling (it lands on its wheels, its side or its roof).
    let d = loose.find((o) => o.vehicle === v);
    if (!d) {
      fleet.unshove(v);
      d = new Driver(v, walls, fleet, terrain, others, hedges, posts);
      d.loose = 'coast';
      loose.push(d);
    }
    const r = () => Math.random() - 0.5;
    d.blast(d.vx + r() * 2, d.vy + r() * 2, 5.5 + Math.random() * 2, new THREE.Vector3(r() * 4, r() * 1.5, r() * 4));
    blast(x, y, z, v);
    if (Math.hypot(x - player.position.x, y + player.position.z) < 80) hud.flash(L('轰！', 'BOOM!'));
  };
  // Fires spread (ISSUES V36): into what's parked beside them, onto the people near them. The player's
  // clothes catch as anyone's do (they burn a few seconds; no health to lose, but the warning).
  let playerScorch = 0, playerBurn = 0;
  crowd.flames = flames;
  wrecks.around = {
    near: (x, y, r, fn) => fleet.near(x, y, r, fn),
    distance: (v, x, y) => fleet.distanceToBody(v, x, y),
    size: (v) => sizeOf(v),
    take: (v) => { fleet.take(v); },
    smoke: (x, y, h, level, dt) => exhaust.smoke(x, y, h, 0, 0, level, dt),
    people: (x, y, z, power, reach, dt) => {
      crowd.fire(x, y, z, power, reach, dt);
      // (And the traffic held up beside it: ISSUES V40.)
      traffic.heat(x, y, z, power, reach, dt);
      if (driver || riding || player.rag) return;
      const px = player.position.x, py = -player.position.z;
      if (Math.abs(player.position.y - z) > 2.5 || Math.max(0, Math.hypot(px - x, py - y) - reach) > 0.35 + power * 0.5) return;
      playerScorch += dt * power * 2.5;
      if (playerScorch > 1 && playerBurn <= 0) {
        playerBurn = 4;
        hud.flash(L('身上着火了！', 'You’re on fire!'));
      }
    },
  };
  /** The vehicles near a body thrown about (ragdoll.ts): traffic, whatever is on the move, and the parked cars. */
  const ragNear = (x: number, y: number, z: number, out: Mover[]) => {
    traffic.movers(x, y, 8, z, out);
    for (const m of movers) if (Math.abs(m.x - x) < 9 && Math.abs(m.y - y) < 9 && Math.abs(m.z - z) < 2.5 && !out.includes(m)) out.push(m);
    fleet.near(x, y, 6, (v) => {
      if (v.driven || v.knocked || isCycle(v.type) || Math.abs(v.z - z) > 2.5) return;
      const [hw, hl] = sizeOf(v);
      out.push({ x: v.x, y: v.y, z: v.z, heading: v.heading, hw, hl, vx: 0, vy: 0, spin: 0, mass: 1, type: v.type, model: v.model, kick: () => {} });
    });
  };
  /** What the player is doing, for the keys H shows (ISSUES P48). */
  const controlMode = (): ControlMode =>
    metro.service ? 'metro' :
    player.swim ? 'swim' : ferry && ferry.riding >= 0 ? 'boat' : riding ? 'ride' : driver ? (isCycle(driver.vehicle.type) ? 'cycle' : 'drive') : 'foot';
  /** Facing something to climb over (ISSUES P48), looked at a few times a second; and how long they've been in the water. */
  let vaultHint: 'over' | 'up' | null = null, vaultTimer = 0, swimTime = 0;
  /** Swimming: the way out when it's near (river steps, a ladder up the bank), and at first where to look for one. */
  const swimPrompt = (x: number, y: number) => {
    let ladder = Infinity, steps = Infinity;
    for (const l of ladders) ladder = Math.min(ladder, Math.hypot(l.x - x, l.y - y));
    for (const p of riverSteps) steps = Math.min(steps, Math.hypot(p.x - x, p.y - y) - p.r);
    if (steps < SHORE_HINT && steps <= ladder) return L('前面是河埠头：游到台阶上就上岸', 'Waterside steps ahead: swim onto them to climb out');
    if (ladder < SHORE_HINT) return L('前面有爬梯：游过去就爬上岸', 'Ladder ahead: swim to it to climb out');
    return swimTime < 6 ? L('在水里：游到河埠头或岸边的爬梯，就能上岸', 'In the water: swim to waterside steps or a ladder to climb out') : '';
  };
  /** For measuring (scripts/fps-compare.mjs): leave out the water's reflection or the colour grade. */
  const tweaks = { noReflection: false, noGrade: false, noWaterCull: params.has('nowatercull') };
  hud.setLoading(L('正在准备地铁站和列车…', 'Preparing metro stations and trains…'));
  await Promise.all([nextFrame(), cruise.ready]);
  loadMarks.set = Math.round(performance.now());
  traffic.prepareRoutes();
  cull.apply(player.position);
  for (const light of [sun, sunNear]) {
    light.position.copy(player.position).add(sunOffset);
    light.target.position.copy(player.position);
  }
  // These small static groups have their own sign, glass and stencil materials.
  // A single turn at a street opening can bring them all into the frustum.
  const streetDetails: THREE.Object3D[] = [canals, xmCourt.group, ...shopSigns, daoxiang, tileShop];
  if (danceHall) streetDetails.push(danceHall.group);
  // One batch per material is enough to initialise the street lamps and
  // foliage. Drawing every tile in a loading pass exhausts smaller GPUs.
  const batches = new Set<THREE.Material>();
  for (const group of [props.near, props.far, props.small]) group.traverse((part) => {
    if (part instanceof THREE.InstancedMesh && !batches.has(part.material)) {
      batches.add(part.material);
      streetDetails.push(part);
    }
  });
  const samples = [hedgeSample(), interiors.glassSample()];
  for (const sample of samples) if (sample) {
    scene.add(sample);
    streetDetails.push(sample);
  }
  // Every program the scene's materials need asked of the graphics driver at once, before the drawings below ask for
  // them one by one and wait on each (ISSUES F25): with KHR_parallel_shader_compile the driver builds them side by
  // side on its own threads. Into the picture's own kind of buffer: the programs differ by it. (?noprecompile: as before.)
  if (!params.has('noprecompile')) {
    const out = renderer.getRenderTarget();
    if (grade) renderer.setRenderTarget(grade.target);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(out);
  }
  try {
    metro.prepare(renderer, streetCube, grade?.target.samples ?? 0, streetDetails, square?.railway);
  } finally {
    for (const sample of samples) {
      sample?.removeFromParent();
      sample?.geometry.dispose();
    }
  }
  loadMarks.ready = Math.round(performance.now());
  // (How many shader programs the loading made: scripts/load-fingerprint.mjs holds the next change to this, ISSUES F27.)
  loadMarks.programs = renderer.info.programs?.length ?? 0;
  (window as unknown as { __game: unknown }).__game = {
    metro, world, player, view, renderer, scene, camera, grade, resolution, tweaks, reflection, streetCube, props, horizon, teleportTo, tour, fleet, enter, exit, hijack, board, alight, terrain, walls, graph, traffic, crowd, signals, turns, laneSigns, markings, figures, ruiguangLegend, animals, boats, cull, boundary, fences, input, shops, interiors, belts, paved, litter, leaves, riverSteps, ladders, ferry, station, boardFerry, alightFerry,
    pavements, fronts, signs, posts, danceHall, amenities, finds, sites, ragdolls, loose, exhaust, ragWorld, ragNear, wrecks, flames, bits, rescue, rescueFoot,
    getIn, seatedIn, stepBoarding, abortBoarding, pickUp,
    minimap, bigMap, router, planRoute, pause, hud, controlMode, swimPrompt, startBus, leaveBus, hailTaxi, busPlace,
    quality, halved, houseDetails, clock, daylight, lightByClock, resetLight, lampPools, lampLight, shopLight, nightTrim, cruise, sun, skyLight, weather, sky, rain, signStreaks, overhead, gusts: GUSTS, tvOn: TV_ON, cloudShade: CLOUD_SHADE, kitSwap: (on: boolean) => swapKit(scene, on), steam, clutterMesh, leafFall,
    get ridingPlace() { return ridingPlace; },
    get boarding() { return boarding; },
    get driver() { return driver; },
    get riding() { return riding; },
    get boundaryPulls() { return boundaryPulls; },
    get waterInView() { return waterInView; },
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

  // The title (ISSUES P50): the menu over the town till 开始游戏, the view then down to the player.
  // Straight in with ?play or ?spawn, and for the scripts (?force, ?check); ?title has it all the same.
  let titleView: TitleCamera | null = null;
  if (['play', 'spawn', 'force', 'check'].some((k) => params.has(k)) && !params.has('title')) {
    title.stop();
    hud.show(debug);
    playing = true;
  } else {
    titleView = new TitleCamera(title.dim, traffic, world.spawn);
    title.open(view, () => {
      titleView?.leave(camera);
      hud.show(debug);
      playing = true;
      // From the click or key that chose it, so the browser lets the game have the mouse (else a click on the view).
      try { void (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* a click on the view */ }
    });
  }
  // Not connected to Page Visibility: dt is clamped below, which already
  // absorbs the jump after a tab switch.
  const timer = new THREE.Timer();
  let frameNo = 0;
  let locationTimer = 0;
  let waterTimer = 0, waterInView = true;
  const viewDir = new THREE.Vector3();
  const fountains: { x: number; y: number; z: number; t: number }[] = [];
  let pruneTimer = 0;
  posts.onBreak = (kind, x, y, z, vx, vy) => {
    if (kind === 'tree') leaves.emit(x, y, z + 1.5, vx * 0.5, vy * 0.5, 0.6, 'green');
    else if (kind === 'hydrant') fountains.push({ x, y, z, t: 25 });
  };

  // ?prof: how long each part of a frame takes (ms a frame, averaged since the last read of
  // window.__prof.read()), and the graphics card's time for the drawing where it can tell (ISSUES F9).
  const prof = params.has('prof') ? new FrameProfile(renderer) : null;
  (window as unknown as { __prof: unknown }).__prof = prof;
  // The power saver draws every other frame of a 60 Hz screen (or every fourth of 120 Hz); frames left
  // out run nothing, the time they took going into the next one drawn.
  let drawnAt = -Infinity;
  renderer.setAnimationLoop(() => {
    if (quality.saver) {
      const now = performance.now();
      if (now - drawnAt < 1000 / 30 - 4) return;
      drawnAt = now;
    }
    halveFresh();
    prof?.start();
    // performance.now() rather than the rAF timestamp: a frame queued while
    // the page was hidden can carry a stale timestamp, giving a negative delta
    // that would run the simulation backwards.
    timer.update();
    const raw = timer.getDelta();
    resolution.tick(raw);
    const dt = THREE.MathUtils.clamp(raw, 0, 0.05);
    // Under the title the keys are the menu's (ISSUES P50): the player stands, the town goes on.
    if (!playing) input.clear();

    // Paused (Esc, P, the mouse let go, the tab left; ISSUES P48): the game stands still.
    const esc = input.consume('Escape'), pKey = input.consume('KeyP');
    if (pause.isOpen) {
      // The frame as it stood, once more, copied in behind the menu.
      if (pause.needsShot && grade && !tweaks.noGrade) {
        grade.present(renderer);
        pause.snap(renderer.domElement);
      } else if (pause.needsShot && metro.visible) {
        metro.render(renderer, camera, null);
        pause.snap(renderer.domElement);
      } else if (pause.needsShot) {
        scene.updateMatrixWorld();
        uploadSkinRows(renderer);
        if (!tweaks.noReflection) reflection?.render(renderer, scene, camera, waterInView);
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
        pause.snap(renderer.domElement);
      }
      if (esc || pKey) pause.key();
      input.endFrame();
      prof?.lap('paused');
      return;
    }
    let underground = !!metro.service;
    let emerged = false;
    if (underground) {
      if(input.consume('KeyM')||(bigMap.isOpen&&esc)){
        if(bigMap.isOpen)bigMap.close();else openMap();
        input.endFrame();return;
      }
      if(bigMap.isOpen){input.endFrame();return;}
      if (esc || pKey) { pause.open(); input.endFrame(); return; }
      const exit = metro.update(dt, input);
      if (exit) {
        routeTimer = locationTimer = 0;
        player.resumeWalk(exit.x, exit.y, exit.heading, exit.z, exit.pace, exit.phase, dt);
        Object.assign(lastInside, { x: exit.x, y: exit.y });
        rescue.reset();
        // The last station step already spent dt. Draw the street in this same frame.
        underground = false;
        emerged = true;
      }
    }
    // The big map (M, ISSUES P47): while it is open the game stands still.
    if (!underground && (input.consume('KeyM') || (bigMap.isOpen && esc))) {
      if (bigMap.isOpen) bigMap.close();
      else openMap();
    } else if ((esc || pKey) && !bigMap.isOpen) pause.open();
    if (bigMap.isOpen) {
      input.endFrame();
      prof?.lap('big map');
      return;
    }
    // The time of day goes on (and with it the weather and the light), but not while paused or on the map.
    clock.tick(dt);
    if (station) {
      // The street walker stays at the departure stop during a ride.
      // Stream the halls at the current stop before the first glimpse
      // through the stairs, without opening surface doors from below.
      const at = underground ? metro.surface : player.position;
      moveRailway(station, dt, at.x, -at.z, clock.minutes, crowd.peds, !underground);
    }
    weather.tick((clock.minutes - weatherAt + 1440) % 1440, clock.day, clock.minutes);
    weatherAt = clock.minutes;
    danceHall?.update(clock.minutes, dt);
    crowd.minutes = clock.minutes;
    if (museumHall && museumDoors) {
      const shut = !museumOpenAt(clock.minutes);
      if (shut !== walls.museumShut && (!shut || !museumHall.within(player.position.x, -player.position.z))) walls.museumShut = museumDoors.visible = shut;
    }
    TRAFFIC_CLOCK.minutes = clock.minutes;
    if (clock.day !== weekdayOf[0] || clock.year !== weekdayOf[1]) { weekdayOf[0] = clock.day; weekdayOf[1] = clock.year; crowd.weekday = new Date(clock.year, 0, 1 + clock.day).getDay(); }
    if (!fixedDay) lightByClock();
    // Overcast, the colours a little less saturated.
    if (grade) grade.amount = gradeAmount * (1 - 0.3 * CLOUD.value);
    // The eye getting used to the dark (ISSUES B125): by night the picture is exposed brighter, so the roads
    // and walls between the lamps read as they do to someone walking the street, not as black.
    if (grade) grade.exposure = gradeExposure * (1 + (REAL ? THREE.MathUtils.lerp(NIGHT_EXPOSURE, REAL_KNOB.nightExp, NIGHT.value * NIGHT.value) : NIGHT_EXPOSURE) * NIGHT.value) * (REAL ? REAL_KNOB.exposure : 1);
    // (?showt=<seconds>: the lakeside screens' clock set, so a shot can catch one of the Gate's pictures; ISSUES B260.)
    SHOW_TIME.value = SHOW_T0 >= 0 ? SHOW_T0 : performance.now() / 1000;
    SHOW_ON.value = showOnAt(clock.minutes);
    [CBD_LIT.value, CBD_SHOW.value] = cbdAt(clock.minutes);
    hud.setClock(`${clock.text}　${weatherName(weather.kind)}`);

    // On the ferry (ISSUES B74): sat aboard till it comes alongside, then off by its gate.
    let sailing = ferry && ferry.riding >= 0 ? ferry.ride() : null;
    if (!underground && input.consume('KeyT') && tour.length) {
      // The guided tour cannot take the player off the station island.
      if (sailing || atStation(player.position.x, -player.position.z)) hud.flash(L('乘地铁 4 号线或摆渡船回古城', 'Take Line 4 or the ferry back to Old Town'));
      else {
        if (riding) alight();
        const stop = tour[tourIndex++ % tour.length];
        teleportTo(stop.name);
      }
    }
    if (input.consume('KeyH')) hud.toggleHelp(controlMode());
    else if (hud.helpShown) hud.setHelpMode(controlMode());
    // The camera (ISSUES P46): V steps through the views, C held looks back, [ and ] the mouse's sensitivity.
    if (input.consume('KeyV')) hud.flash(`${L('视角：', 'View: ')}${view.cycleView()}`);
    view.lookBack = input.isDown('KeyC');
    if (input.consume('BracketLeft')) hud.flash(`${L('镜头灵敏度', 'Mouse sensitivity')} ${view.nudgeSensitivity(false)}%`);
    if (input.consume('BracketRight')) hud.flash(`${L('镜头灵敏度', 'Mouse sensitivity')} ${view.nudgeSensitivity(true)}%`);
    // E: a duty vehicle's beacons and sirens on or off (ISSUES V21).
    if (input.consume('KeyE') && driver && driver.vehicle.type === VehicleType.Car && CARS[driver.vehicle.model]?.beacons) {
      driver.sirens = !driver.sirens;
      hud.flash(driver.sirens ? L('警灯开了', 'Sirens on') : L('警灯关了', 'Sirens off'));
    }

    const ridden = riding ? traffic.bus(riding) : null;
    if (riding && !ridden) alight();
    const swimming = !!player.swim, fPressed = !underground && input.consume('KeyF') && !swimming, gPressed = !underground && input.consume('KeyG') && !swimming;
    // Space on a bus or the ferry: on to the next stop, across to the other side (ISSUES P49).
    const skip = (sailing || ridden) && !boarding && input.consume('Space');
    if (sailing) {
      if (fPressed) {
        if (sailing.docked) { alightFerry(); sailing = null; }
        else hud.flash(L('船还在开，坐稳了', 'Still sailing: sit tight'));
      } else if (skip && sailing.docked && sailing.wait > 20) {
        // Waiting out the night aboard (the boats run 9:00-17:30): on to the morning's first crossing.
        hud.fade(() => {
          const skipped = ferry!.hurry();
          if (skipped > 0) { clock.advance(skipped); hud.flash(L(`${clock.text}，开船了`, `${clock.text}: casting off`)); }
        });
      } else if (skip && !sailing.docked) {
        if (!ferry!.canSkip()) hud.flash(L('对岸码头还靠着一条船，等它开了', 'A boat is still moored at the far pier: wait for it to leave'));
        else hud.fade(() => {
          // (The clock goes on by the crossing skipped, as if sat through: ISSUES B124.)
          const took = ferry!.skip();
          if (took) { clock.advance(took * MINUTES_PER_SECOND); view.cut(); hud.flash(L(`到${ferry!.ride()?.at || '对岸'}了`, `Arrived at ${placeName(ferry!.ride()?.at || '') || 'the far pier'}`)); }
        });
      }
    } else if (ridden) {
      if (gPressed) seizeWheel();
      else if (fPressed && !wantOff) {
        // The driver's asked to stop; off once it has, the door open.
        wantOff = true;
        traffic.holdBus(ridden.id, 12);
        if (Math.abs(ridden.speed) > 0.6) hud.flash(L('师傅，下车！', 'Driver, let me off!'));
      } else if (skip && !wantOff) {
        const id = ridden.id;
        hud.fade(() => {
          const got = traffic.skipToStop(id);
          // (The clock on by the ride skipped, at a town bus's pace stops and lights included: ISSUES B124.)
          if (got) { clock.advance((got.distance / BUS_PACE) * MINUTES_PER_SECOND); view.cut(); hud.flash(L(`${got.stop}站到了`, `${placeName(got.stop)}: your stop`)); }
          else hud.flash(L('前面一时没有站', 'No stop ahead for a while'));
        });
      }
      if (wantOff && Math.abs(ridden.speed) < 0.15 && traffic.busDoors(ridden.id) >= 0.8) leaveBus();
    } else if (boarding) {
      // Walking up to a vehicle: F again and they think better of it.
      if (fPressed && !boarding.move) abortBoarding();
    } else if ((fPressed || gPressed) && !player.rag) {
      if (driver) { if (fPressed && !driver.rolling) exit(); }
      else {
        const px = player.position.x, py = -player.position.z, pz = player.position.y;
        const bus = traffic.busNear(px, py, BUS_REACH, pz);
        const boat = fPressed ? ferry?.boardable(px, py, pz) ?? null : null;
        if (boat) boardFerry(boat.boat);
        const taxi = !bus && gPressed ? traffic.taxiNear(px, py, TAXI_REACH, pz) : 0;
        // A bus: up its front door to a seat, or to pull the driver out (ISSUES P49).
        if (bus && gPressed) {
          if (Math.abs(bus.speed) > JACK_SPEED) hud.flash(L('车开得太快，抢不上', 'Too fast to hijack'));
          else startBus(bus.id, true);
        } else if (bus && fPressed) {
          if (Math.abs(bus.speed) < 0.8) startBus(bus.id, false);
          else hud.flash(L('车在开，按 G 抢车', 'It’s moving: press G to hijack'));
        } else if (taxi) hailTaxi(taxi);
        else if (fPressed) {
          const parked = fleet.nearest(px, py, ENTER_REACH, pz);
          const moving = traffic.nearest(px, py, ENTER_REACH, pz);
          const fallen = traffic.fallenNear(px, py, FALLEN_REACH, pz);
          if (moving && (!parked || moving.distance < fleet.distanceToBody(parked, px, py))) hijack();
          // A bike or scooter knocked over in traffic, its rider gone: picked up and ridden (ISSUES P32).
          else if (fallen && (!parked || fallen.distance - FALLEN_REACH + ENTER_REACH < fleet.distanceToBody(parked, px, py))) pickUp(fallen.index);
          else if (parked?.wreck?.blown) hud.flash(L('车烧没了，开不了', 'Burnt out: it won’t go'));
          else if (parked?.overturned) hud.flash(L('车翻了，开不了', 'It’s on its roof: it won’t go'));
          // Up to its door and in, the way people do (ISSUES P29); whoever sits waiting in it is pulled out.
          else if (parked && !getIn(parked, parked.occupied ? seatedIn(parked, traffic.occupantOf(parked) ?? randomLook(), true) : null)) enter(parked);
        }
      }
    }

    // On a bike the legs do the work: standing on the pedals takes breath, sitting gets it back (ISSUES V37).
    if (driver && !boarding && driver.vehicle.type === VehicleType.Bike) driver.fresh = player.pedal(dt, driver.rise > 0.5 && !driver.air && driver.speed > 2);
    hud.setStamina(boarding || sailing || ridden || (driver && driver.vehicle.type !== VehicleType.Bike) ? null : player.stamina);
    let heading: number;
    if (underground) {
      metro.focusStreet(camera, dt);
      heading = metro.mapHeading;
    }
    else if (boarding) {
      if (player.rag) abortBoarding();
      else stepBoarding(dt);
      heading = boarding?.v.heading ?? player.heading;
      hud.setSpeed(null);
    } else if (sailing) {
      // On the ferry: the view rides along with the boat.
      player.position.set(sailing.x, sailing.z, -sailing.y);
      heading = sailing.heading;
      // (V to the view from the bow too, standing at the rail, ISSUES P46.)
      view.hood = FERRY_HOOD;
      view.follow(dt, sailing.heading, sailing.speed);
      view.update(dt, player.position);
      hud.setSpeed(null);
      const to = placeName(sailing.to);
      hud.setPrompt(!sailing.docked ? L(`摆渡船开往${sailing.to} · 还有 ${Math.max(0, Math.round(sailing.left))} 米　按 空格 直接到对岸`, `Ferry to ${to} · ${Math.max(0, Math.round(sailing.left))} m to go　Press Space to skip across`)
        : sailing.at === boardedAt ? (sailing.wait > 60 ? L(`末班已过，明早 ${ferryFirst(sailing.wait)} 开往${sailing.to} · 按 空格 等到开船　按 F 下船`, `Last boat gone: next to ${to} at ${ferryFirst(sailing.wait)} tomorrow · Press Space to wait for it　Press F to get off`)
          : L(`${Math.ceil(sailing.wait)} 秒后开往${sailing.to} · 按 F 下船`, `Leaves for ${to} in ${Math.ceil(sailing.wait)} s · Press F to get off`)) : L(`${sailing.at}到了：按 F 下船`, `${placeName(sailing.at)}: Press F to get off`));
    } else if (ridden && riding) {
      // A passenger: the view rides along with the bus, round where they sit, to be seen through the windows (ISSUES P49).
      const hip = busPlace(ridingPlace).hip, at = toMap(ridden as unknown as Vehicle, hip[0], hip[2]);
      player.position.set(at.x, ridden.z + hip[1], -at.y);
      heading = ridden.heading;
      // (V to their own eyes too, from the seat looking forward down the bus, ISSUES P46.)
      view.hood = SEAT_HOOD;
      view.follow(dt, view.inHood ? ridden.heading : ridden.heading - (hip[0] >= 0 ? 1 : -1) * BUS_RIDE_CAMERA[2], ridden.speed);
      view.update(dt, player.position);
      hud.setSpeed(ridden.speed);
      const where = ridden.atStop ? L(`${ridden.atStop}站到了`, `At ${placeName(ridden.atStop)}`) : ridden.nextStop ? L(`下一站：${ridden.nextStop}`, `Next stop: ${placeName(ridden.nextStop)}`) : '';
      hud.setPrompt(wantOff ? L('师傅，下车！车停稳开门就下', 'Driver, let me off! Out when it stops and the doors open')
        : L(`乘坐 ${ridden.route} 路${where ? ` · ${where}` : ''}　按 F 下车 · 空格 直接到下一站 · G 抢方向盘`, `On ${routeName(ridden.route)}${where ? ` · ${where}` : ''}　Press F to get off · Space next stop · G grab the wheel`));
    } else if (driver) {
      // Stopping to get out: the throttle again and they think better of it.
      if (driver.halt && input.isDown('KeyW', 'ArrowUp')) driver.halt = false;
      boundaryBrake(driver);
      driver.update(dt, input);
      const v = driver.vehicle;
      // A crash shakes the view; a hard one on a bike or scooter throws the rider off (ISSUES P25).
      if (driver.knock > 3) view.shake(Math.min(0.7, (driver.knock - 3) * 0.06));
      if (driver.landed > 3) view.shake(Math.min(0.5, (driver.landed - 3) * 0.06));
      if (driver.freed) hud.flash(L('车卡住了，挪出来', 'Stuck: nudged free'));
      if (driver.thrown) exit(driver.thrown);
      // Getting out at a crawl: brought to a stop (a foot down off a bike), then out (ISSUES P29).
      else if (driver.halt && Math.abs(driver.speed) < 0.08 && (!isCycle(v.type) || driver.footing.down > 0.95)) exit();
      heading = v.heading;
      if (driver && !boarding) {
        // Riding: the feet on the pedals or the footboard, or down on the road at a stop (ISSUES P29 P30).
        const stood = standOn(v);
        if (stood) standPoseOf(stood, player.pose, 1, THREE.MathUtils.clamp(driver.accel * 0.03, -0.1, 0.15));
        else if (v.type === VehicleType.Bike) pedalPose(player.pose, driver.crank, 1, driver.footing, driver.rise);
        else if (v.type === VehicleType.Ebike) ridePose(player.pose, 1, driver.footing);
        else if (v.type === VehicleType.Car && CARS[v.model]?.trike === 'pedicab') pedalPose(player.pose, driver.crank, 1, driver.footing);
        else if (v.type === VehicleType.Car && carLayout(v.model).ride) ridePose(player.pose, 1);
        // The player's position tracks the vehicle for the sun, map and labels.
        player.position.set(v.x, v.object?.position.y ?? 0, -v.y);
        view.follow(dt, v.heading, driver.speed, isCycle(v.type) ? driver.lean : 0);
        view.update(dt, player.position);
        hud.setSpeed(driver.speed);
        const still = Math.abs(driver.speed) < 1;
        hud.setPrompt(driver.rocking ? L('按住 A / D 晃，车会翻回来', 'Hold A / D to rock it back over') : driver.rolling || driver.halt || driver.working ? '' : (v.wreck?.fire ?? -1) >= 0 ? L('着火了！快按 F 下车', 'It’s on fire! Press F to get out') : driver.overturned ? (v.type === VehicleType.Car && driver.handling.mass <= 1.5 ? L('车翻了：按住 A / D 晃回来 · 按 F 爬出来', 'Overturned: Hold A / D to rock it back · Press F to climb out') : L('车翻了：按 F 爬出来', 'Overturned: Press F to climb out')) : still && isCycle(v.type) ? L('按 F 下车 · 按住 S 往后挪', 'Press F to get off · Hold S to shuffle back') : still ? L('按 F 下车', 'Press F to get out') : Math.abs(driver.speed) > BAIL_SPEED ? L('按 F 跳车', 'Press F to bail out') : '');
      }
    } else {
      // Fists (ISSUES P44): a punch (the left button, or R; again for the next of a jab, hook, uppercut) or a shove (the right button, or Q), at whoever is nearest in front.
      if (input.consume('Mouse0') || input.consume('KeyR')) player.attack('punch');
      if (input.consume('Mouse2') || input.consume('KeyQ')) player.attack('shove');
      footFence();
      if (!emerged) player.update(dt, input, view.yaw);
      player.fence = null;
      if (player.strike) {
        const s = player.strike;
        player.strike = null;
        if (crowd.hitFrom(s.kind, s.x, s.y, s.z, s.fx, s.fy, s.reach, s.dv)) view.shake(s.kind === 'upper' ? 0.1 : 0.05);
      }
      view.onFoot(player.heading, player.speed, player.bob, player.sprint);
      // A hard landing jolts the view; off something high, or into a wall at a sprint, they go down (ISSUES P43).
      if (player.landed > 9) view.shake(Math.min(0.5, (player.landed - 9) * 0.05));
      player.landed = 0;
      if (player.fall) {
        const f = player.fall;
        player.fall = null;
        player.knockDown(ragdolls, f.vx, f.vy, f.vz, f.low, f.high);
      }
      view.update(dt, player.position);
      heading = player.heading;
      hud.setSpeed(null);
      const px = player.position.x, py = -player.position.z, pz = player.position.y;
      const near = fleet.nearest(px, py, ENTER_REACH, pz);
      const bus = traffic.busNear(px, py, BUS_REACH, pz);
      const moving = traffic.nearest(px, py, ENTER_REACH, pz);
      const fallen = traffic.fallenNear(px, py, FALLEN_REACH, pz);
      const boat = ferry?.boardable(px, py, pz) ?? null;
      const landing = station && !player.rag ? station.dockAt(px, py, 0.3) : -1;
      const gate = metro.near(px, py, pz);
      if (player.rag) hud.setPrompt('');
      else if (player.swim) hud.setPrompt(player.afloat ? swimPrompt(px, py) : '');
      else if (gate) {
        hud.setPrompt(metro.entrancePrompt(gate));
        if (playing && !emerged) metro.approach(gate);
      }
      else if (boat) hud.setPrompt(boat.wait > 60 ? L(`摆渡船 9:00–17:30 开，末班已过 · 明早 ${ferryFirst(boat.wait)} 开往${boat.to}：按 F 上船等`, `Ferry runs 9:00–17:30, last boat gone · next to ${placeName(boat.to)} at ${ferryFirst(boat.wait)} tomorrow: Press F to board and wait`)
        : L(`摆渡船开往${boat.to}（免费）· ${Math.ceil(boat.wait)} 秒后开船：按 F 上船`, `Ferry to ${placeName(boat.to)} (free) · leaves in ${Math.ceil(boat.wait)} s: Press F to board`));
      else if (landing === 0 || landing === 1) {
        const lying = ferry?.waitingAt(landing as 0 | 1);
        const to = lying ? Ferry.to(lying.route) : '';
        hud.setPrompt(lying ? (lying.wait > 60 ? L(`摆渡船 9:00–17:30 开，末班已过 · 明早 ${ferryFirst(lying.wait)} 开往${to}`, `Ferry runs 9:00–17:30, last boat gone · next to ${placeName(to)} at ${ferryFirst(lying.wait)} tomorrow`)
          : L(`摆渡船 ${Math.ceil(lying.wait)} 秒后开往${to}：走到船的舱门边上船`, `Ferry leaves for ${placeName(to)} in ${Math.ceil(lying.wait)} s: walk to its door to board`)) : L('等摆渡船靠岸 · 南广场码头 ⇄ 平门码头 · 免费', 'Wait for the ferry · South Square Pier ⇄ Ping Gate Pier · free'));
      } else if (bus) hud.setPrompt(Math.abs(bus.speed) < 0.8 ? L(`${bus.route} 路${bus.atStop ? `（${bus.atStop}）` : ''}：按 F 上车 · 按 G 抢车`, `${routeName(bus.route)}${bus.atStop ? ` (${placeName(bus.atStop)})` : ''}: Press F to board · Press G to hijack`) : L('按 G 抢公交', 'Press G to hijack the bus'));
      else if (taxiAhead(px, py, pz)) hud.setPrompt(minimap.target ? L('出租车：按 G 打车去目的地 · 按 F 抢车', 'Taxi: Press G to ride to the waypoint · Press F to hijack') : L('出租车：先按 M 标目的地，再按 G 打车', 'Taxi: set a waypoint (M), then Press G to hail'));
      else if (moving && (!near || moving.distance < fleet.distanceToBody(near, px, py))) hud.setPrompt(moving.type === VehicleType.Car ? L('按 F 抢车', 'Press F to hijack') : moving.type === VehicleType.Bike ? L('按 F 抢单车', 'Press F to grab the bike') : L('按 F 抢电动车', 'Press F to grab the e-bike'));
      else if (fallen && (!near || fallen.distance - FALLEN_REACH + ENTER_REACH < fleet.distanceToBody(near, px, py))) hud.setPrompt(L('按 F 扶起来骑', 'Press F to pick it up and ride'));
      else if (near) hud.setPrompt(near.wreck?.blown ? L('车烧没了', 'Burnt out') : fleet.lying(near) ? L('按 F 扶起来骑', 'Press F to pick it up and ride') : near.type === VehicleType.Car ? L('按 F 上车', 'Press F to get in') : near.type === VehicleType.Bike ? L('按 F 扫码骑单车', 'Press F to scan and ride') : L('按 F 骑电动车', 'Press F to ride'));
      else {
        // Up to a low wall, a railing, a flower box, facing it (ISSUES P48).
        if ((vaultTimer -= dt) <= 0) {
          vaultTimer = VAULT_HINT_EVERY;
          vaultHint = player.vaultAhead();
        }
        hud.setPrompt(vaultHint === 'up' ? L('按 空格 爬上去', 'Press Space to climb up') : vaultHint ? L('按 空格 翻过去', 'Press Space to vault') : '');
      }
      swimTime = player.swim ? swimTime + dt : 0;
    }

    if (!underground && boundary && !sailing) {
      const x = player.position.x, y = -player.position.z;
      // In the town, or on the station precinct (the ferry and Line 4 cross the moat).
      if (inTown(x, y) || atStation(x, y)) Object.assign(lastInside, { x, y });
      else if (driver) {
        // (Only what boundaryBrake can't stop: off the ground, tumbling, knocked over the line.)
        boundaryPulls++;
        Object.assign(driver.vehicle, lastInside);
        driver.speed = driver.slip = 0;
        fleet.sync(driver.vehicle);
        player.position.set(lastInside.x, player.position.y, -lastInside.y);
      } else {
        // (On foot only what footFence can't stop: knocked flying over the line.)
        boundaryPulls++;
        player.teleport(lastInside.x, lastInside.y, player.heading, player.position.y);
      }
    }
    if (!underground && !driver && !boarding && !sailing && !riding && !player.swim) {
      const pressing = !player.rag && input.isDown('KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight');
      const trouble = rescue.watch(dt, player.position.x, -player.position.z, player.position.y, pressing);
      if (trouble) rescueFoot(trouble);
    } else rescue.reset();
    // The title's shots, and the way down from them to the player once the game starts (ISSUES P50):
    // before the traffic, the crowd and the rest look at the camera for what's in view.
    if (titleView) {
      titleView.place(camera, dt);
      camera.updateMatrixWorld();
      if (titleView.done) titleView = null;
    }

    const p = underground ? metro.surface : player.position;
    // The sun's shadow box slid a third of its reach ahead of the camera (ISSUES B102): most of it then covers
    // what is in view instead of the street behind, a third finer where it shows; its centre snapped to a texel
    // of the map in the sun's own frame, so the shadows' edges don't crawl as the player walks or turns.
    {
      camera.getWorldDirection(shadowAhead);
      shadowAhead.y = 0;
      const reach = quality.settings.shadowReach;
      if (shadowAhead.lengthSq() > 1e-6) shadowAhead.normalize().multiplyScalar(reach * 0.35);
      shadowAt.copy(p).add(shadowAhead);
      const texel = (2 * reach) / sun.shadow.mapSize.x;
      shadowU.crossVectors(UP_Y, sunOffset).normalize();
      shadowV.crossVectors(sunOffset, shadowU).normalize();
      // (Measured from an anchor, not from the map's origin: the sun turns every frame (a game minute a second), and
      // the grid of texels, turning with it about wherever it is measured from, swept past the player at his distance
      // from that point times the turn: 3 cm a frame at the spawn, 20 at the town's edge, so every shadow's edge was
      // cut afresh each frame and jumped back and forth fourteen times as far as it really moved (the user, 11-27;
      // ?shadowanchor=0 is the old way). The anchor is the box's own centre as it was when last taken, each map its
      // own, taken again when the centre has moved 25 m (the near map's 10): about it the grid moves a millimetre or
      // two a frame where the player is. Taking it again is one frame's step of the edges, as any snap is.)
      if (SHADOW_ANCHOR && shadowAnchor.distanceToSquared(shadowAt) > 25 * 25) shadowAnchor.copy(shadowAt);
      shadowRel.copy(shadowAt).sub(shadowAnchor);
      const du = shadowRel.dot(shadowU), dv = shadowRel.dot(shadowV);
      shadowAt.addScaledVector(shadowU, Math.round(du / texel) * texel - du).addScaledVector(shadowV, Math.round(dv / texel) * texel - dv);
      sun.position.copy(shadowAt).add(sunOffset);
      sun.target.position.copy(shadowAt);
      // The near cascade: its box round the camera, a little ahead, snapped to its own texel.
      camera.getWorldDirection(shadowAhead);
      shadowAhead.y = 0;
      if (shadowAhead.lengthSq() > 1e-6) shadowAhead.normalize().multiplyScalar(NEAR_SHADOW_REACH * 0.3);
      shadowAt.copy(camera.position).add(shadowAhead);
      const nearTexel = (2 * NEAR_SHADOW_REACH) / sunNear.shadow.mapSize.x;
      if (SHADOW_ANCHOR && shadowAnchorNear.distanceToSquared(shadowAt) > 10 * 10) shadowAnchorNear.copy(shadowAt);
      shadowRel.copy(shadowAt).sub(shadowAnchorNear);
      const nu = shadowRel.dot(shadowU), nv = shadowRel.dot(shadowV);
      shadowAt.addScaledVector(shadowU, Math.round(nu / nearTexel) * nearTexel - nu).addScaledVector(shadowV, Math.round(nv / nearTexel) * nearTexel - nv);
      sunNear.position.copy(shadowAt).add(sunOffset);
      sunNear.target.position.copy(shadowAt);
    }
    sky.position.copy(camera.position);

    const mapX = p.x, mapY = -p.z;
    prof?.lap('player, camera');
    locationTimer -= dt;
    if (underground && metro.updateHud(hud)) locationTimer = 0;
    else if (locationTimer <= 0) {
      locationTimer = 0.25;
      const street = roads.nameAt(mapX, mapY);
      let landmark = inGarden(mapX, mapY), best = landmark ? 0 : LANDMARK_RADIUS;
      for (const poi of world.pois) {
        const d = Math.hypot(poi.x - mapX, poi.y - mapY);
        if (d < best) { best = d; landmark = world.names[poi.n]; }
      }
      // Inside a shop its name stands in for the landmark.
      const shop = driver || riding ? null : interiors.shopAt(mapX, mapY);
      // Across the moat: the station's square, or out on the water on the ferry (ISSUES B74).
      const place = ferry && ferry.riding >= 0 ? '外城河' : station?.inHall(mapX,mapY) ? '苏州火车站' : atStation(mapX, mapY) ? '苏州站南广场' : street >= 0 ? world.names[street] : '';
      // (A shop's name is its sign's: Chinese either way, ISSUES P52.)
      hud.setLocation(placeName(place), shop?.name ?? (place === '苏州站南广场' && landmark === place ? '' : placeName(landmark)), place === '苏州站南广场' || place === '苏州火车站' ? L('苏州站 · SUZHOU RAILWAY STATION', 'SUZHOU RAILWAY STATION') : undefined);
    }
    prof?.lap('place name');
    // The route follows the player; there, the waypoint goes.
    if (!underground && minimap.target) {
      if (Math.hypot(minimap.target.x - mapX, minimap.target.y - mapY) < (driver ? 25 : 12)) {
        minimap.target = null;
        minimap.route = [];
        hud.flash(L('到达目的地', 'You have arrived'));
      } else if ((routeTimer -= dt) <= 0) {
        routeTimer = 1;
        planRoute(mapX, mapY);
      }
    }
    minimap.draw(mapX, mapY, metro.mapYaw, heading, underground ? metro.speed : driver ? driver.speed : ridden && riding ? ridden.speed : sailing ? sailing.speed : player.speed, dt);
    prof?.lap('minimap');

    prof?.lap('signals');
    signals.update(dt);
    figures.begin(camera.position, timer.getElapsed());
    ruiguangLegend?.frame(dt, clock, figures);
    guanqianSitters.frame(camera.position, clock.minutes, timer.getElapsed(), figures, camera);
    const who = underground ? { x: mapX, y: mapY, z: p.y - 14, speed: 0, vehicle: null } : ridden && riding
      ? { x: ridden.x, y: ridden.y, z: ridden.z, speed: ridden.speed, vehicle: null, riding }
      : { x: mapX, y: mapY, z: driver ? driver.vehicle.z : player.position.y, speed: driver ? driver.speed : player.speed, vehicle: driver ? driver.vehicle : null };
    traffic.update(dt, camera, who);
    prof?.lap('traffic');
    // Vehicles rolling on with nobody at the wheel, until they stop.
    for (let i = loose.length - 1; i >= 0; i--) {
      const d = loose[i];
      d.update(dt, null);
      if (d.still > 1) settle(d);
    }
    // Everything on the move that can run someone down (ISSUES P25): the player's vehicle, any
    // rolling on driverless, cars sliding after a crash.
    movers.length = 0;
    if (driver) movers.push(driver.mover(true));
    for (const d of loose) movers.push(d.mover());
    fleet.movers(movers);
    traffic.movers(mapX, mapY, 120, underground ? p.y : who.z, movers, true);
    // The player on foot: run into by any of them, or by traffic, hard enough, and down they go.
    if (!underground && !driver && !riding && !player.rag) {
      const px = mapX, py = mapY, pz = player.position.y;
      hitters.length = 0;
      traffic.movers(px, py, 0.35, pz, hitters, false, true);
      for (const m of movers) if (Math.abs(m.x - px) < 10 && Math.abs(m.y - py) < 10 && Math.abs(m.z - pz) < 2.5) hitters.push(m);
      for (const m of hitters) {
        if (!contact(px, py, 0.35, m.x, m.y, m.heading, m.hw, m.hl, touch)) continue;
        const nx = -touch[2], ny = -touch[3];
        const wx = m.vx - m.spin * (touch[1] - m.y), wy = m.vy + m.spin * (touch[0] - m.x);
        const closing = (wx - player.mapVx) * nx + (wy - player.mapVy) * ny;
        if (closing < 2.5) continue;
        const j = (1.1 * closing) / (1 / m.mass + 1 / PERSON_MASS), dv = j / PERSON_MASS;
        m.kick(-nx * j, -ny * j, touch[0], touch[1]);
        player.knockDown(ragdolls, player.mapVx + nx * dv, player.mapVy + ny * dv, Math.min(3, dv * 0.12), isCycle(m.type) ? 0.35 : 0.55, isCycle(m.type) ? 1 : 1.5);
        view.shake(Math.min(0.6, dv * 0.04));
        break;
      }
      // Sprinting into someone bowls them over.
      // Sprinting into someone bowls them over, and the player reels or goes down too (ISSUES P43).
      const shouldered = player.speed > 5.5 ? crowd.shoulder(px, py, player.mapVx, player.mapVy, pz) : 0;
      if (shouldered > 0) {
        view.shake(0.12);
        player.bump(shouldered);
      }
    }
    prof?.lap('movers');
    const knocked = crowd.update(dt, camera, who, movers);
    prof?.lap('crowd');
    // Bodies thrown about: the ground, walls and posts, and the vehicles near them.
    ragdolls.update(dt, ragWorld, ragNear);
    // Riders lying hurt far behind (ISSUES P39) are left there.
    ragdolls.prune(mapX, mapY, 150);
    ragdolls.draw((m, look, pose, ground) => figures.add(m, look, pose, ground));
    posts.update(dt, mapX, mapY);
    prof?.lap('ragdolls, posts');
    animals.update(dt, camera, who, movers);
    boats.update(dt, mapX, mapY);
    ferry?.update(dt, camera.position);
    lampPools.update(camera.position);
    nightTrim.update();
    cruise.update(dt);
    updateWind(dt, RAIN.value);
    if (CLOUD_SHADE_ON) {
      // (B274: the clouds' shadows drift with the wind aloft, some 8 m/s, by the real second; still under ?timestop.
      // A clear day's alone: overcast has no sun to take, the night none.)
      const A = CLOUD_SHADE.a, B = CLOUD_SHADE.b, sd = sunOffset, up = Math.max(sd.y / sd.length(), 0.12);
      if (cloudShadeDay !== clock.day) { cloudShadeDay = clock.day; A[0] = (clock.day * 7919) % 40000; A[1] = (clock.day * 3571) % 40000; }
      if (!clock.stopped) { A[0] -= WIND.dir.x * 8 * dt; A[1] -= WIND.dir.y * 8 * dt; }
      B[0] = sd.x / sd.length() / up; B[1] = -sd.z / sd.length() / up; B[2] = CLOUD_SHADE.at;
      A[3] = CLOUD_SHADE.on ? CLOUD_SHADE.k * (1 - NIGHT.value) * (1 - CLOUD.value) * (1 - FOG.value) * THREE.MathUtils.smoothstep(sd.y / sd.length(), 0.02, 0.12) : 0;
    }
    rain.update(dt, camera.position);
    rain.viewHeight(renderer.domElement.height);
    signStreaks.update(camera.position);
    fleet.update(dt, walls);
    fleet.lodUpdate(dt, camera.position);
    // (B271 复修: the soft dark under every car and rider, carShadow.ts.)
    carShadows.begin(sun.shadow.intensity, camera.position);
    traffic.bodies(carShadows.put);
    fleet.bodies(mapX, mapY, 90, carShadows.put);
    carShadows.end();
    // Loose panels swinging and torn off, fires, cars going up (ISSUES V16).
    wrecks.update(dt, mapX, mapY);
    if (player.swim) playerBurn = 0;
    if (playerBurn > 0) {
      playerBurn -= dt;
      if (playerBurn <= 0) playerScorch = 0;
      else flames.flame(player.position.x, -player.position.z, player.position.y + (player.rag ? 0.05 : 0.55), 0.3 * Math.min(1, playerBurn / 1.5), dt);
    } else playerScorch = Math.max(0, playerScorch - dt * 0.5);
    prof?.lap('animals, boats, fleet');
    // Anyone sat in a parked car that's been taken or shoved gets out and runs.
    for (const v of fleet.evicted.splice(0)) {
      const lx = Math.cos(v.heading), ly = Math.sin(v.heading), s = carLayout(v.model).seat.x > 0 ? 1 : -1;
      if (v.type === VehicleType.Bus) {
        // Off a bus by its doors, on the right: the driver by the front one, the rest by either.
        const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), out = BUS.hw + 0.7;
        [v.occupant ?? randomLook(), ...(v.passengers?.splice(0) ?? [])].forEach((look, k) => {
          const along = (k % 2 ? BUS.middleDoor : BUS.frontDoor) + (k > 1 ? (Math.random() - 0.5) * 0.8 : 0);
          const q = { x: v.x + fx * along - lx * out, y: v.y + fy * along - ly * out };
          walls.resolveCircle(q, 0.35, v.z);
          crowd.spawnFleeing(q.x, q.y, look, player.position.x, -player.position.z);
        });
        v.occupant = undefined;
        continue;
      }
      const spot = { x: v.x + lx * 1.4 * s, y: v.y + ly * 1.4 * s };
      walls.resolveCircle(spot, 0.35, v.z);
      crowd.spawnFleeing(spot.x, spot.y, v.occupant ?? traffic.occupantOf(v) ?? randomLook(), player.position.x, -player.position.z);
      v.occupant = undefined;
      // Whoever rode with them gets out of the other side.
      for (const look of v.passengers?.splice(0) ?? []) {
        const q = { x: v.x - lx * 1.4 * s, y: v.y - ly * 1.4 * s };
        walls.resolveCircle(q, 0.35, v.z);
        crowd.spawnFleeing(q.x, q.y, look, player.position.x, -player.position.z);
      }
    }
    // Done-with cars out of traffic go once far off; a few a second is plenty.
    pruneTimer -= dt;
    if (pruneTimer <= 0) {
      pruneTimer = 2;
      fleet.prune(mapX, mapY, 320, (v) => v === driver?.vehicle || loose.some((d) => d.vehicle === v));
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
    // Skid marks and tyre smoke where the player's tyres scrub (ISSUES V21): behind the back wheels,
    // and the front ones too when it's sliding or braking hard.
    if (driver && driver.vehicle.type === VehicleType.Car && driver.skid > 0) {
      const v = driver.vehicle, spots = wheelSpots(v.type, v.model);
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), lx = Math.cos(v.heading), ly = Math.sin(v.heading);
      spots.forEach((w, i) => {
        const front = i < spots.length / 2;
        const amount = front ? driver!.skid * (Math.abs(driver!.slip) > 2 ? 0.8 : 0.4) : driver!.skid;
        const x = v.x + lx * w.x + fx * w.z, y = v.y + ly * w.x + fy * w.z;
        skids.wheel(i, x, y, v.z, amount);
        if (!front && amount > 0.3) exhaust.tyre(x, y, v.z, driver!.vx, driver!.vy, amount, dt);
      });
    } else if (driver) for (let i = 0; i < 4; i++) skids.wheel(i, 0, 0, 0, 0);
    skids.update(dt);
    // Smoke from engines knocked about (ISSUES V13; from 0.6 down since V30), from the bonnet; water from burst hydrants.
    for (const v of fleet.standalone) {
      const health = v.health ?? 1;
      if (health > 0.6 || v.type !== VehicleType.Car || Math.abs(v.x - mapX) > 120 || Math.abs(v.y - mapY) > 120 || !Wrecks.smokes(v)) continue;
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), [, hl] = sizeOf(v);
      const d = v.driven;
      // First a wisp of steam, then grey smoke, then black, as the engine gets worse (ISSUES V21).
      exhaust.smoke(v.x + fx * hl * 0.7, v.y + fy * hl * 0.7, v.z + 1.0, d?.vx ?? 0, d?.vy ?? 0, 1 - THREE.MathUtils.smoothstep(health, 0.05, 0.6), dt);
    }
    for (let i = fountains.length - 1; i >= 0; i--) {
      const f = fountains[i];
      f.t -= dt;
      if (f.t <= 0) { fountains.splice(i, 1); continue; }
      if (Math.hypot(f.x - mapX, f.y - mapY) < 150) exhaust.water(f.x, f.y, f.z + 0.7, Math.min(1, f.t / 6), dt);
    }
    exhaust.update(dt, camera);
    flames.update(dt, camera);
    bits.update(dt);
    // The player's own headlamps on the road (traffic has put down everyone else's).
    if (driver?.vehicle.object && (driver.vehicle.lamps?.x ?? (HEADLAMPS.value > 0.3 ? 1 : 0)) >= 0.75 && driver.vehicle.type !== VehicleType.Bike) {
      const v = driver.vehicle, o = v.object!;
      o.updateMatrixWorld();
      const [hw, hl] = sizeOf(v);
      headlights.add(o.matrixWorld, hl, v.type === VehicleType.Ebike ? 0.45 : hw / 0.9, v.type === VehicleType.Ebike ? 0.55 : 1);
      if (v.type === VehicleType.Car) headlights.addTail(o.matrixWorld, hl, hw / 0.9, v.lamps?.y ?? 0);
    }
    headlights.end();
    fences.update(dt, mapX, mapY);
    prof?.lap('leaves, exhaust, fences');
    interiors.update(dt, camera, figures, timer.getElapsed(), { x: mapX, y: mapY });
    prof?.lap('interiors');
    // Someone being pulled out of their seat (ISSUES P29).
    drawBoarding();
    // The player is drawn with everyone else, wherever its transform is (on foot, or on a scooter).
    const footHeight=underground||driver||!player.object.visible?undefined:terrain.heightAt(player.position.x,-player.position.z,player.position.y);
    const railContact = railCrowd?.begin(p, footHeight, underground);
    if (!metro.service && player.object.visible && player.object.parent) {
      player.object.updateWorldMatrix(true, false);
      figures.add(player.object.matrixWorld, player.look, player.pose,footHeight,1,railContact);
    }
    railCrowd?.update(figures,p,dt,timer.getElapsed(),!metro.cityVisible,camera);
    figures.end();
    prof?.lap('figures');
    // Bowling people over jolts the view (it took their momentum: crowd.ts struck).
    if (knocked && driver) view.shake(Math.min(0.4, 0.02 * knocked));

    camera.updateMatrixWorld();
    cull.update(dt, camera);
    // The houses' details near the camera (ISSUES F17): the first frame all of them, then a few ms a frame.
    houseDetails.update(camera.position.x, -camera.position.z, houseDetails.count ? undefined : Infinity);
    prof?.lap('cull');
    props.updateFar(camera);
    // The town's wind (B273): its gusts on by this frame, round the camera.
    updateGusts(dt, camera.position, clock.stopped);
    steam.update(dt, camera, camera.position.x, -camera.position.z);
    leafFall.update(dt, camera.position.x, -camera.position.z);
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
    if (!underground) metro.streetView(renderer, camera, dt);
    // The metro draws its own figure batch and uploads its own skin rows.
    // Keep the street simulation running, but only submit its transforms
    // when there is a visible opening or an exit to prime.
    if (metro.needsStreet) {
      scene.updateMatrixWorld();
      uploadSkinRows(renderer);
    }
    prof?.gpuBegin();
    // The canals' mirror image every other frame on the middle tier (it keeps the last one; the ripples hide
    // a frame's lag): a whole second pass of the town, ISSUES F19.
    const streetReflections = !tweaks.noReflection && metro.streetReflections;
    // (And only while some of the water is on screen, as the graphics card last answered: ISSUES F26, ?nowatercull.
    // With water ahead and none of it on screen, still every thirtieth frame: the answer comes some four frames
    // late, and water coming round a corner then shows a mirror image half a second old at most, not one from the
    // last canal.)
    const waterSeen = !reflection || tweaks.noWaterCull || reflection.seen(renderer, camera);
    if (streetReflections) reflection?.render(renderer, scene, camera, waterInView && (waterSeen ? quality.settings.reflectEvery === 1 || (frameNo & 1) === 0 : frameNo % 30 === 0));
    // (A face every third frame: the whole street again every 18 frames, a third of a second; the traversal of a
    // face costs the main thread as much as a tenth of the main pass, ISSUES B102.)
    // (A face every sixth frame on the middle tier, the ordinary computer, every third on the high: the whole street
    // again within a second either way.)
    if (streetReflections && frameNo % (quality.tier === 'high' ? 3 : 6) === 0) streetCube?.step(renderer, scene, camera);
    if (metro.cityVisible) railReflection(renderer, scene, camera, station, tweaks.noReflection);
    frameNo++;
    prof?.lap('reflection');
    renderer.shadowMap.needsUpdate = true;
    if (REAL && grade) {
      // (?real=1: the air by weather and hour, the two cascades' soft edges, no sharpening or added contrast.)
      sun.shadow.radius = softRadius(sun); sunNear.shadow.radius = softRadius(sunNear);
      const night = NIGHT.value, cloud = CLOUD.value;
      realGlow.copy(sun.color).multiplyScalar((sun.intensity / 4.2) * 0.3 * (1 - cloud) * (1 - night));
      // (B274: thinner by default, from a photograph; the morning's damp air and the evening's smoke thicker, and rain far
      // thicker than before (1 + 1.3·rain gave rain a visibility of four clear days' worth; real rain is a kilometre or two).)
      // (B275: the morning's share rising from 04:30 and the evening's gone by midnight; as first written the morning's held
      // from 00:00, and the air jumped from ×1.3 to ×1.8 at midnight.)
      const sm = THREE.MathUtils.smoothstep, mins = clock.minutes;
      const hourAir = HAZE_NEW ? 1 + 0.8 * sm(mins, 4.5 * 60, 6 * 60) * (1 - sm(mins, 7.5 * 60, 10.5 * 60)) + 0.3 * sm(mins, 16 * 60, 19 * 60) * (1 - sm(mins, 22 * 60, 24 * 60)) : 1;
      const weatherAir = HAZE_NEW ? 1 + 1.0 * cloud + 3.5 * RAIN.value : 1 + 0.6 * cloud + 1.3 * RAIN.value;
      grade.setAir(REAL_KNOB.airK * weatherAir * hourAir * (1 - 0.6 * night) * (1 - FOG.value), REAL_KNOB.airH, REAL_KNOB.airMax, (scene.fog as THREE.Fog).color, realGlow, realSun, camera, REAL_KNOB.sat,
        // (Far out the air goes to the sky's colour by day only: at night, even at half, the far towers' bodies went the
        // sky's colour and left their windows hanging as ghosts; the dark land under the glowing sky is as at night;
        // grade.ts hazeAt, blind review 12-16.)
        1 - night);
      // (By day hardly any bloom: the pale sky is brighter than white and spilt a navy rim onto every dark edge against it, ISSUES B192.)
      grade.setPost({ ...quality.settings.post, clarity: 0, contrast: 1, vignette: 0.1, ao: REAL_KNOB.ao, aoRadius: REAL_KNOB.aoRadius, bloom: quality.settings.post.bloom * (0.08 + 0.92 * night) });
    }
    // (?rblur: the blur's own vehicle, which goes along with the camera, ColourGrade.setMotion.)
    grade?.setMotion(!!driver, driver?.vehicle.object ?? null);
    if (metro.visible) metro.render(renderer, camera, tweaks.noGrade ? null : grade);
    else {
      horizon.begin(camera, buildings.visible);
      if (grade && !tweaks.noGrade) grade.render(renderer, scene, camera);
      else renderer.render(scene, camera);
      horizon.end();
    }
    prof?.gpuEnd();
    prof?.lap('render');
    hud.tick(dt, `${renderer.info.render.calls} calls · ${Math.round(renderer.info.render.triangles / 1000)}k tris · ${quality.settings.label}${quality.saver ? ' 30fps' : ''} ${resolution.scale.toFixed(2)}x · (${mapX.toFixed(0)}, ${mapY.toFixed(0)})`);
    input.endFrame();
  });
}

main().catch((err: unknown) => {
  console.error(err);
  new Hud().fail(err instanceof Error ? err.message : String(err));
});
