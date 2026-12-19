import * as THREE from 'three';
import { RoadClass, RoadStandard } from '../world/types';
import type { WallCollider } from '../world/collision';
import type { Terrain } from '../world/terrain';
import { Path, type GraphEdge, type Leg, type RoadGraph } from '../world/roadGraph';
import { DRIVING, DRIVING_CAB, FOOT_LEAN, FigureBatch, HERO_LOOK, RIDING, STANDING, newFooting, pedalPose, randomLook, ridePose, standPose, type Look, type Pose } from '../people/figures';
import { CYCLES, cycleGeometry, cycleKind, cycleWheel, type CycleKind } from './cycles';
import { BODY } from '../people/body';
import { HEADLAMPS, NIGHT } from '../world/night';
import { RAIN } from '../world/weather';
import { TIERS, quality } from '../quality';
import { hourShare } from '../world/clock';
import { CARS, CAR_SCALE, PEDICAB_SHIFT, TOP_SAMPLES, carGeometry, carLayout, carTops, carTraits, handlingOf, isGreen, rimOf, springsOf, trafficModel } from './cars';
import type { Rim } from './shell';
import type { Exhaust } from './exhaust';
import type { Headlights } from './headlights';
import { BIKE, BODY_COLORS, LIE_LIFT, LIE_ROLL, VEHICLE_TIME, VEHICLE_TYPES, VehicleType, WHEELS, bikeCranksGeometry, isCycle, riddenBikeGeometry, rimGeometry, shareGeometry, vehicleGeometry, vehicleGlassMaterial, vehicleMaterial, wheelGeometry, wheelSpots, type WheelSpot } from './models';
import { bodyMatrix, newSway, swayStep, wheelMatrix, type Sway } from './suspension';
import { boxMatrix, feel, newRattle, rattleMatrix, rattleStep, type Rattle } from './rattle';
import { LOAD_FEEL, Load, loadGeometry, pickLoad } from './loads';
import { CHARACTERS } from '../people/characters';
import { LEVEL_GAP, MASS, addDent, wear, massOf, addKick, clearKick, contact, groundPose, impulse, inertiaOf, newKick, sizeOf, spinFrom, type Fleet, type Kick, type Mover, type Vehicle } from './fleet';
import { Light, type Signals } from './signals';
import { seatedRest, tooHurt, type Ragdoll, type Ragdolls } from '../people/ragdoll';
import { harm } from './wreck';
import type { Undershadows } from './undershadow';
import { VFINE } from './parts';
import { FINE_TIER, FineCar, FineCycle, fineCycleKind, fineTier, warmFine } from './fineTier';
import { BUS, BUS_ADS, BUS_DRIVER, BUS_SEATS, BUS_STANDS, busGeometry, setBusRoutes } from './bus';
import { busProps, packTraits, withDoor } from './traits';
import { Move, carLanes, type Route, type TurnLanes } from '../world/turnLanes';

// AI traffic: cars, e-bikes (电动车) and buses driving on the right around the
// player. Buses keep to the main roads, pull in at the bus stops on their
// way and wait there a few seconds; the player can ride one. Each vehicle follows a path grown from lane offsets on the road
// graph, joined by curves through intersections, and brakes for whatever its
// path runs into: other traffic, the player, pedestrians, parked cars. At
// signalled crossroads it stops for red (right turns may go), and a queue
// held by a red light doesn't count as stuck.

/** How far a rider in the traffic leans into a bend at most (rad): as the player's bike (drive.ts MAX_LEAN, ISSUES V40). */
/** The sightseeing cart's benches behind the driver that tourists sit on (shell.ts draws them down its length, V40). */
const TOUR_BENCHES = 4;
/** A fire's heat reaches this far past its flames (m, wreck.ts HEAT_REACH), and this much of it takes a vehicle in the traffic out of it (V40). */
const FIRE_REACH = 2.6, HEAT_OUT = 4;
const RIDER_LEAN = 0.7;
const TARGET: Record<VehicleType, number> = { [VehicleType.Car]: 50, [VehicleType.Ebike]: 42, [VehicleType.Bus]: 5, [VehicleType.Bike]: 14 };
/**
 * In the rain (ISSUES B82): of each kind, the share off the street at full rain (the cyclists and e-bike riders
 * stay home; the cars and buses run on), and how much slower everyone goes.
 */
const RAIN_AWAY: Record<VehicleType, number> = { [VehicleType.Car]: 0.1, [VehicleType.Ebike]: 0.5, [VehicleType.Bus]: 0, [VehicleType.Bike]: 0.75 };
const RAIN_SLOWER = 0.15;
/**
 * Of each kind, the share of TARGET out at each whole hour 0–23 (ISSUES P67, user 11-30「车流也跟着变」): rush hours
 * 7–9 and 17–19 full, the small hours near empty (a few cars and delivery e-bikes), the buses off from midnight
 * till their first run at half past five, a few on the late routes either side.
 */
const BY_HOUR: Record<VehicleType, readonly number[]> = {
  [VehicleType.Car]: [0.3, 0.18, 0.12, 0.1, 0.1, 0.18, 0.45, 0.85, 1, 0.9, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.9, 1, 1, 0.9, 0.8, 0.65, 0.5, 0.4],
  [VehicleType.Ebike]: [0.2, 0.12, 0.08, 0.06, 0.06, 0.12, 0.4, 0.9, 1, 0.85, 0.8, 0.85, 0.9, 0.8, 0.75, 0.75, 0.85, 1, 1, 0.85, 0.7, 0.55, 0.4, 0.3],
  [VehicleType.Bus]: [0.2, 0, 0, 0, 0, 0.3, 0.9, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.9, 0.8, 0.6, 0.35],
  [VehicleType.Bike]: [0.1, 0.05, 0.03, 0.02, 0.02, 0.08, 0.3, 0.7, 0.9, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.85, 1, 0.95, 0.8, 0.6, 0.4, 0.25, 0.15],
};
/** The game's clock (minutes past midnight), for how many are out (main.ts sets it each frame). */
export const TRAFFIC_CLOCK = { minutes: 12 * 60 };
/** How many of each kind about: fewer in the rain and at night, and as the picture tier has it (quality.ts). */
const wanted = (type: VehicleType) => Math.round(TARGET[type] * quality.settings.traffic * (1 - RAIN_AWAY[type] * RAIN.value) * hourShare(BY_HOUR[type], TRAFFIC_CLOCK.minutes));
/** Room for the most any tier wants. */
const ROOM = Math.max(...Object.values(TIERS).map((t) => t.traffic));
/** Real Suzhou route numbers shown on the buses (they wander rather than follow them). */
const ROUTES = ['1', '2', '5', '9', '55', '60', '112', '202', '900', '游1', '游2', '游5'];
setBusRoutes(ROUTES);
/** Seconds a bus waits at a stop, at least, and how much longer it may. */
const DWELL = [6, 5];
/** The bus's centre stops this far short of the shelter's middle, so its front door is level with the shelter. */
const DOOR_AHEAD = 2.7;
const SPAWN_RADIUS = 260;
/** Further than this from the player (m), a vehicle's height is asked again only every half metre (ISSUES F16). */
const FAR_GROUND = 60;
/** Beyond this (m) and out of view, a vehicle is driven every other frame (ISSUES F19). */
const FAR_STEP = 110;
/** On the low tier everything beyond this (m, |dx|+|dy|) is stepped every other frame, in view or not (ISSUES F21): what could meet the player this frame is not. */
const NEAR_STEP = 30;
const DESPAWN_RADIUS = 310;
/** Vehicles may appear in view only beyond this distance. */
const VISIBLE_SPAWN = 150;
const MIN_SPAWN = 35;
/** How far ahead (m) routes are planned. */
const HORIZON = 70;
/** Seconds stuck before a vehicle out of sight gives up and despawns. */
const GIVE_UP = 20;
/** A node this near the street network's outer edge is a way out of town (m, Traffic.exitNode). */
const EXIT_EDGE = 30;
/** Off a way out of town the path runs on straight this far (m), a point every OUT_STEP. */
const OUT_RUN = 160, OUT_STEP = 8;
/** A bike's or e-bike's speed turning round at a dead end (m/s). */
const BACK_SPEED = 1.5;
/** A cross street shorter than this (m) between two turns the same way is turning back (Traffic.backWay). */
const BACK_CROSS = 30;
/** Nor gone, out there, within this of the player (m). */
const OUT_NEAR = 60;
/** Over to the kerb over the last this many metres before a dead end. */
const DEAD_PULL = 22;
/** Closing speed (m/s) above which the player's car knocks an e-bike over instead of stopping against it. */
const KNOCK_SPEED = 3;
const MAX_WRECKS = 8;
const GRAVITY = 13;
/** Drawn within this of the camera whatever the view (m), and out to this beyond its edges (m, for their shadows). */
const SEEN_NEAR = 15;
const SEEN_MARGIN = 4;
/** Nearer the player than this (m), a bike or scooter shakes over the stones and its box rocks (ISSUES V41); further off it couldn't be seen to. */
const RATTLE_NEAR = 50;
/** How quickly a vehicle's sideways speed can change, steering across a lane (m/s²). */
const SIDLE = 3;
/** A hard stop's deceleration at most, as a share of the vehicle's brakes (spec.brake): about 1 g for a car. */
const EMERGENCY = 1.35;
/** Deceleration (m/s²) of a vehicle shoved by a crash, scrubbing along on its tyres. */
const SCRUB = 6;
/** Furthest a shove carries a vehicle sideways off its lane (m); further, it leaves traffic (leave). */
const MAX_SHOVE = 3.5;
/**
 * A knock that changes a car's or bus's speed by more than this (m/s) puts it out of traffic: it
 * slides on as a vehicle on its own, and its driver gets out once it stops (ISSUES V13).
 */
const LEAVE_KNOCK = 4.5;
/**
 * A bus is six cars' weight: a knock that moves it 1.1 m/s is a car's 6.6 m/s against its side, enough
 * to burst a window (wreck.ts harmBus, ISSUES V35), so it stops there and comes out of traffic.
 */
const leaveKnock = (a: { type: VehicleType }): number => (a.type === VehicleType.Bus ? 1.1 : LEAVE_KNOCK);

interface Spec {
  hw: number;
  hl: number;
  /** Collision circles along the body (offsets from the centre) and their radius. */
  circles: number[];
  radius: number;
  accel: number;
  brake: number;
  /** Bumper-to-bumper distance kept when stopped. */
  gap: number;
}

const SPEC: Record<VehicleType, Spec> = {
  [VehicleType.Car]: { hw: 0.92, hl: 2.25, circles: [-1.45, 0, 1.45], radius: 0.95, accel: 2.6, brake: 7, gap: 2.2 },
  [VehicleType.Ebike]: { hw: 0.25, hl: 0.85, circles: [-0.45, 0.45], radius: 0.38, accel: 2.2, brake: 6, gap: 1.3 },
  [VehicleType.Bus]: { hw: BUS.hw, hl: BUS.hl, circles: [-4.2, -2.1, 0, 2.1, 4.2], radius: 1.17, accel: 1.3, brake: 5, gap: 2.6 },
  // Pedalled: gentle to get going, and brakes that only rub the rims.
  [VehicleType.Bike]: { hw: 0.3, hl: 0.9, circles: [-0.45, 0.45], radius: 0.34, accel: 1.1, brake: 4, gap: 1.2 },
};

const carSpecs: Spec[] = [];

/** A car's spec by its model: its footprint, and a delivery truck slower to get going and to stop. */
function carSpec(model: number): Spec {
  return (carSpecs[model] ??= (() => {
    const l = carLayout(model), base = SPEC[VehicleType.Car];
    const off = l.hl - l.hw, n = Math.max(3, Math.ceil((2 * off) / 1.5) + 1);
    const circles = Array.from({ length: n }, (_, i) => -off + (2 * off * i) / (n - 1));
    const truck = CARS[model]?.extra === 'truck', H = handlingOf(model);
    // Pulling away and braking as its kind does: an electric car or a sports car off the line quicker, a fire engine slower (V21).
    const k = THREE.MathUtils.clamp(H.accel / 7, 0.55, 1.3);
    return { ...base, hw: l.hw, hl: l.hl, circles, radius: l.hw + 0.03, accel: truck ? 1.8 : base.accel * k, brake: truck ? 5.5 : base.brake * THREE.MathUtils.clamp(H.brake / 14, 0.6, 1.1), gap: truck ? 2.6 : base.gap };
  })());
}

/** Cars this close to the camera (m) are drawn in full, glass, cabin and spoked wheels; further off plain. Buses this close. */
const CAR_NEAR = 50;
const BUS_NEAR = 90;
/** Drivers can be seen in the cars this close to the camera (m). */
const DRIVER_DISTANCE = 45;
/** Exhaust is drawn from the cars this close (m). */
const EXHAUST_DISTANCE = 70;

/**
 * Which lanes a vehicle keeps to and how fast it goes there: its type's, except the slow cars
 * (cars.ts CarDef lane): the three-wheelers and the old folks' runabouts (SLOW) at an e-bike's pace
 * in the kerb-side lane where cars go and down the lanes too narrow for them, but not on the
 * pedestrian and stone-paved streets; the sightseeing carts (WALK) down the pedestrian streets and
 * nowhere else.
 */
const WALK = 4;
const SLOW = 5;
const widthBucket = (hw: number): number => hw < 0.4 ? 0 : hw < 0.8 ? 1 : hw < 1.1 ? 2 : 3;
const laneClass = (type: VehicleType, model: number): number => {
  if (type !== VehicleType.Car) return type;
  const lane = CARS[model]?.lane;
  return lane === 'cycle' ? SLOW : lane === 'walk' ? WALK : type;
};
/** Paved for people on foot: no motor traffic but the sightseeing carts (as checks.ts counts it). */
const walkOnly = (e: GraphEdge) => (e.s === RoadStandard.Pedestrian || e.s === RoadStandard.Stone) && e.k > RoadClass.Minor;

/** Speed limits (m/s) by road class. */
const LIMIT: Record<number, number[]> = {
  // The sightseeing carts: about 10 km/h among the crowds.
  [WALK]: [2.8],
  // Three-wheelers and runabouts: an e-bike's pace.
  [SLOW]: [7, 6.5, 6, 4.5],
  [VehicleType.Car]: [13, 11, 7.5],
  [VehicleType.Ebike]: [7, 6.5, 6, 3.2],
  [VehicleType.Bus]: [11, 9.5],
  // About 15 km/h on the main roads, a walking-and-a-half pace on the pedestrian streets.
  [VehicleType.Bike]: [4.6, 4.4, 4.2, 2.6],
};

/** One leg of a planned route and where it lies along the agent's path. */
interface Planned {
  leg: Leg;
  /** Lane offset coming in, and going out (m, right of travel); it moves over between leg distances c0 and c1. */
  offset: number;
  exit: number;
  c0: number;
  c1: number;
  /** Leg distance where its lane starts on the path (the curve in ends there). */
  from: number;
  /** The rest of the way through the junction at its end, chosen as the leg was laid (turnLanes routes). */
  ahead?: { legs: Leg[]; move: number };
  limit: number;
  /** Path distances: lane start, lane end (the curve through the next node starts), curve end. */
  d0: number;
  d1: number;
  d2: number;
  /** Node at the end, if it's an intersection that must be reserved. */
  junction: number;
  /** Sampled curve through that node, for conflict tests. */
  curve: number[];
  curveSpeed: number;
  /** How far before the lane's end (the node's cut) the turn's arc begins (turnShape): d1 is there, the stop line still at the cut. */
  back?: number;
  /** The nodes past `junction` its turn crosses as one (acrossShape, 丙5 ISSUES R92): held with it. */
  through?: number[];
}

/** A model's meshes in traffic: its body, its glass, the lamps, dents and traits per instance; the plain one for afar. */
interface ModelSet { body: THREE.InstancedMesh; glass: THREE.InstancedMesh; lamps: THREE.InstancedBufferAttribute; dents: THREE.InstancedBufferAttribute; glassDents: THREE.InstancedBufferAttribute; traits: THREE.InstancedBufferAttribute; glassTraits: THREE.InstancedBufferAttribute; count: number; far: THREE.InstancedMesh; farLamps: THREE.InstancedBufferAttribute; farDents: THREE.InstancedBufferAttribute; farTraits: THREE.InstancedBufferAttribute; farCount: number; dented: number; wasDented: number }

/** Lane offset at leg distance s: moving over smoothly between c0 and c1. */
function offsetAt(p: Planned, s: number): number {
  if (p.c1 <= p.c0 || s <= p.c0) return s >= p.c1 && p.c1 > p.c0 ? p.exit : p.offset;
  if (s >= p.c1) return p.exit;
  const t = (s - p.c0) / (p.c1 - p.c0);
  return p.offset + (p.exit - p.offset) * t * t * (3 - 2 * t);
}

/** A turn's curve: where it may lengthen its far straight to (m past the node's cut), the sideways pull a car turns
 * with at most (m/s², its speed round a curve of radius R no more than √(TURN_ACCEL·R)) and never slower than this (第 3 步甲批). */
const ROOMY_MAX = 10, TURN_ACCEL = 2.5, TURN_SLOWEST = 2;
/**
 * turnShape (丙2, ISSUES R89): the radius a car's and a bus's turn is wanted round (m, its middle's path; GB 1589: a 12 m
 * bus turns within a 24 m circle, our streets are narrower), the least it tries where the old arc runs over a kerb, how far before the
 * stop line its arc may begin (m), and how far its body keeps off a kerb, an opposing half and a wall (m).
 */
const TURN_WANT: Record<number, number> = { [VehicleType.Car]: 6, [VehicleType.Bus]: 9 };
const TURN_BACK = 6, TURN_CLEAR = 0.1, TURN_LEAST = 1.5;
/** acrossShape's body check, every this many m along the turn (丙5, R92: a graze between turnShape's 0.3 m steps showed). */
const ACROSS_STEP = 0.1;
/** medianLink: a dual carriageway's middle gap is no longer than this (m; crowd.ts JUNCTION_LINK). */
const MEDIAN_LINK = 25;
const U_LEAST: Record<number, number> = { [VehicleType.Car]: 5, [VehicleType.Bus]: 9 };
/** A bike's or e-bike's bends (V45 转弯续项): across no more than this (m/s², set below 3 because the body cuts a polyline corner tighter than the 2 m estimate), slowing for one no harder than BEND_SLOW, never below BEND_FLOOR. */
const BEND_PULL: Record<number, number> = { [VehicleType.Ebike]: 2.2, [VehicleType.Bike]: 2 };
const BEND_SLOW = 2.5, BEND_FLOOR = 1.2;

/**
 * Where the lines out of p0 (forward) and back from p2 meet: [x, y, distance from p0, distance to p2, angle turned],
 * or null if they don't meet ahead (near parallel, or behind either end).
 */
function tangentsMeet(p0: number[], p2: number[]): [number, number, number, number, number] | null {
  const den = p0[2] * p2[3] - p0[3] * p2[2];
  const th = Math.abs(Math.atan2(den, p0[2] * p2[2] + p0[3] * p2[3]));
  if (th < 0.15 || th > 2.6) return null;
  const dx = p2[0] - p0[0], dy = p2[1] - p0[1];
  const a = (dx * p2[3] - dy * p2[2]) / den, b = (dy * p0[2] - dx * p0[3]) / den;
  if (a < 0.3 || b < 0.3) return null;
  return [p0[0] + p0[2] * a, p0[1] + p0[3] * a, a, b, th];
}

/**
 * A turn from p0 to p2 (points with their headings) as straight on, a circular arc as round as fits, straight on
 * (第 3 步甲批): the arc's ends as far from where the two lines meet as the shorter straight, its radius that over
 * tan(half the turn). Null where the lines don't meet ahead (the old cubic then).
 */
function fillet(p0: number[], p2: number[]): number[] | null {
  const m = tangentsMeet(p0, p2);
  if (!m) return null;
  const [ix, iy, a, b, th] = m, T = Math.min(a, b), R = T / Math.tan(th / 2), k = (4 / 3) * Math.tan(th / 4) * R;
  const q0x = ix - p0[2] * T, q0y = iy - p0[3] * T, q2x = ix + p2[2] * T, q2y = iy + p2[3] * T;
  const out: number[] = [p0[0], p0[1]];
  for (let s = 1.5; s < a - T - 0.3; s += 1.5) out.push(p0[0] + p0[2] * s, p0[1] + p0[3] * s);
  const c1x = q0x + p0[2] * k, c1y = q0y + p0[3] * k, c2x = q2x - p2[2] * k, c2y = q2y - p2[3] * k;
  const n = Math.max(3, Math.min(12, Math.ceil((R * th) / 1.2)));
  for (let i = a - T > 0.3 ? 0 : 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push(u * u * u * q0x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * q2x, u * u * u * q0y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * q2y);
  }
  for (let s = 1.5; s < b - T - 0.3; s += 1.5) out.push(q2x + p2[2] * s, q2y + p2[3] * s);
  if (b - T > 0.3) out.push(p2[0], p2[1]);
  return out;
}

/** The tightest radius along a curve's points (three at a time through a circle), Infinity if straight. */
function radiusOf(pts: number[]): number {
  let r = Infinity;
  for (let i = 2; i + 3 < pts.length; i += 2) {
    const ax = pts[i - 2], ay = pts[i - 1], bx = pts[i], by = pts[i + 1], cx = pts[i + 2], cy = pts[i + 3];
    const cr = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (cr < 1e-6) continue;
    r = Math.min(r, (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(cx - ax, cy - ay)) / (2 * cr));
  }
  return r;
}

/** Index of the lane nearest an offset. */
function nearest(lanes: number[], offset: number): number {
  let best = 0;
  for (let i = 1; i < lanes.length; i++) if (Math.abs(lanes[i] - offset) < Math.abs(lanes[best] - offset)) best = i;
  return best;
}

/** Least distance to move over one lane (m): a turn needing more lanes crossed than its leg has room for is avoided. */
const LANE_CHANGE = 12;

interface Agent {
  id: number;
  type: VehicleType;
  /** A car's model (cars.ts), green plates (no exhaust), and who is driving it. */
  model: number;
  green: boolean;
  /** Its plate number (plates.ts), and the lanes it keeps to (laneClass). */
  plate: number;
  /** How it differs from others of its kind (traits.ts): wear, window film, what it carries. */
  traits: number;
  /** Which kind of e-bike or bike (cycles.ts; 0 for the rest). */
  variant: number;
  /** Who else is in it: beside the driver (seat 0) or behind them on the right (1, a taxi's fare); on a bus, the player among them (ISSUES P49). */
  passengers: { look: Look; seat: number; player?: boolean }[];
  /** A duty vehicle's beacons going (and its sirens). */
  sirens: boolean;
  cls: number;
  driver: Look | null;
  spec: Spec;
  color: THREE.Color;
  rider: Look | null;
  /** The lamps (vehicleMaterial's Lamps) and what they go by: last speed, seconds to the next look ahead for a turn. */
  lamps: THREE.Vector4;
  lastSpeed: number;
  signal: number;
  path: Path;
  legs: Planned[];
  d: number;
  speed: number;
  /** Personal speed factor. */
  pace: number;
  x: number;
  y: number;
  /** Height of the road under it: street, bridge or viaduct. */
  z: number;
  /** Scene heading (see Vehicle). */
  heading: number;
  lean: number;
  /** Sideways dodge around a stopped obstacle (m, + = right), and how fast it is moving across (m/s). */
  bias: number;
  targetBias: number;
  biasV: number;
  /** Speeding up or slowing down (m/s²): the pedals are pressed and let off over a moment, not at once. */
  acc: number;
  /** Seconds spent (nearly) stopped, not counting waits at a red light. */
  wait: number;
  /** Stopped (or queued behind someone stopped) at a red light. */
  red: boolean;
  /** What it's waiting behind: a vehicle's id, or as in Hit (-1 the player, -2 a pedestrian, -3 a parked vehicle, -4 a fixed obstacle); 0 = nothing. */
  blocker: number;
  /**
   * Ran off the end of the network: at a dead end it stops at the kerb there, gone once the player isn't looking; at
   * a way out of town (a moat bridge's end, the map's edge) it drives on out (`outFrom`: the path's length where the
   * streets ended) and is gone once past it and out of sight (ISSUES V45).
   */
  ending: boolean;
  outFrom: number;
  /** Times a bike or e-bike has turned round at a dead end this ride (planNext): once at most. */
  backs: number;
  held: { node: number; release: number }[];
  /**
   * Shoved in a crash: offset from its place on the path (map m) and the speed it is sliding at,
   * a turn away from the path's heading and how fast that is changing, and a pause before driving on.
   */
  kx: number;
  ky: number;
  kvx: number;
  kvy: number;
  yaw: number;
  spin: number;
  stunned: number;
  /** Seconds left squeezing past other traffic to break a gridlock. */
  ghost: number;
  /** Seconds until it next looks for a way round what's in front. */
  steer: number;
  /** Buses: route number, stops ahead on the path (path distance of each shelter's middle), seconds left at a stop. */
  route: string;
  /** A bus held where it stands with its front door open while the player gets on or off (s left, ISSUES P49). */
  letIn: number;
  stops: { d: number; stop: number; pull: number }[];
  dwell: number;
  /** Bus pulling in to (or waiting at) a stop, how far open its doors are (0..1), and how long they've been wide open (s). */
  pulling: boolean;
  doors: number;
  doorsOpen: number;
  /** The body on its springs and the wheels turning (suspension.ts). */
  sway: Sway;
  /** A bike or scooter near the player: shaken by the road and its box rocking (rattle.ts, ISSUES V41). */
  rattle?: Rattle;
  /** What is on an e-bike's rack and its colour (loads.ts, ISSUES V42): a delivery rider's box, a top case, a carton; or nothing. */
  load: Load;
  loadColor: THREE.Color | null;
  /** Its one dent (models.ts dentOf: x, height, z, depth) and how worn it is (1 new). */
  dent: THREE.Vector4;
  health: number;
  /** Knocked too hard to drive on: taken out of traffic at the end of the frame (leave). */
  out: boolean;
  /**
   * This knock and those just before it (m/s, dying away in a sixth of a second, as wreck.ts's
   * `jolt`): a crash often comes as a few knocks, a scrape as many; and where the last one was.
   * Enough of it together puts a car out of traffic, breaking what it breaks (ISSUES V33).
   */
  jolt: number;
  hitX: number;
  hitY: number;
  /** Time not yet driven: far off and out of view, a vehicle is driven every other frame, for twice the step (ISSUES F19). */
  owed: number;
}

/** An e-bike the player's car knocked over: the scooter slides and topples, the rider is thrown, then gets up. */
interface Wreck {
  type: VehicleType;
  variant: number;
  color: THREE.Color;
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vy: number;
  spin: number;
  /** Side it falls to (+1 / -1) and how far over it is (0..1). */
  side: number;
  tip: number;
  rider: Look | null;
  /** What was on its rack (it stays strapped on). */
  load: Load;
  loadColor: THREE.Color | null;
  rx: number;
  ry: number;
  rz: number;
  rvx: number;
  rvy: number;
  rHeading: number;
  /** Seconds since the crash, and when the rider is back on their feet. */
  age: number;
  up: number;
  /** Airborne after a hard hit: height above the ground, climb rate, and the somersault (angle, rate). */
  air: number;
  vz: number;
  flip: number;
  flipRate: number;
  /** The rider's own flight. */
  rAir: number;
  rvz: number;
}

/** The first obstacle on a vehicle's path: how far past its nose, what it is, and how far to the side. */
interface Hit {
  dist: number;
  /** Agent id; -1 the player, -2 a pedestrian, -3 a parked vehicle. */
  id: number;
  speed: number;
  still: boolean;
  lat: number;
  r: number;
}

/**
 * Someone from the street on a shared bike: tall enough for the saddle as it is set (BIKE), so
 * their feet reach the pedals.
 */
function cyclist(): Look {
  let look = randomLook(Math.random, 'walk');
  for (let i = 0; i < 8 && look.scale * (CHARACTERS[look.type]?.scale ?? 1) < 0.93; i++) look = randomLook(Math.random, 'walk');
  return look;
}

/**
 * Random draws for how the cars look (model, plates, driver, paint): a stream of their own, so
 * choosing them doesn't shift Math.random, which the regression checks replay seeded.
 */
let looksSeed = 0x2f6b9a1;
/** Starts the looks' stream over (the regression checks, so a check draws the same cars run alone or after others: ISSUES B118). */
export function reseedLooks(seed = 0x2f6b9a1): void {
  looksSeed = seed;
}
const looks = (): number => {
  looksSeed = (looksSeed + 0x6d2b79f5) | 0;
  let t = Math.imul(looksSeed ^ (looksSeed >>> 15), 1 | looksSeed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Hats that keep their own height (the rest would come through a car's roof). */
const DRIVER_HATS = new Set([undefined, 'cap', 'flatcap', 'visor', 'headband']);

/**
 * Someone from the street to drive a car: bareheaded or in a cap, and not so tall their head is in
 * the roof. By the car: an old one in a runabout, a courier on a parcel three-wheeler, a working
 * man on a goods one (open to the sky, any hat will do).
 */
function driverLook(model = 0): Look {
  const id = CARS[model]?.id;
  // The ones on duty by their work: a courier, a cleaner, the police in uniform, a doctor in the ambulance, a worker on the fire engine.
  const by: Record<string, string> = { express: 'courier', cleaner: 'sweeper', sweeper: 'sweeper', police: 'police', ambulance: 'doctor', fire: 'worker' };
  if (id && by[id]) return { type: Math.max(0, CHARACTERS.findIndex((c) => c.id === by[id])), scale: 0.97 + looks() * 0.05 };
  const fits = (ch: (typeof CHARACTERS)[number] | undefined, scale: number) => {
    if (!ch) return false;
    if (id === 'cargo' || id === 'pedicab') return ch.sex === 'm' && (ch.age === 'adult' || ch.age === 'old') && !ch.hold;
    if (!(DRIVER_HATS.has(ch.hat) && ch.hair !== 'bun' && scale * (ch.scale ?? 1) <= 1.02)) return false;
    return id !== 'mobility' || ch.age === 'old';
  };
  let look = randomLook(looks, 'walk');
  for (let i = 0; i < (id === 'mobility' || id === 'cargo' || id === 'pedicab' ? 40 : 12) && !fits(CHARACTERS[look.type], look.scale); i++) look = randomLook(looks, 'walk');
  return look;
}

/**
 * A bus's own looks (ISSUES V27), from its id so the other traffic's draws stay as they were: the
 * plain livery or one of the adverts, its route on the LEDs, light film on its windows; a driver
 * (an adult, bareheaded or in a cap), and the passengers in its seats and standing in the aisle.
 */
function dressBus(a: Agent, route: number): void {
  let seed = (a.id * 2654435761) >>> 0;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ad = rng() < 0.45 ? 0 : 1 + Math.floor(rng() * BUS_ADS);
  a.traits = packTraits({ age: a.traits & 7, green: false, tint: 1, props: busProps(ad, Math.max(0, route)) });
  let driver = randomLook(rng, 'walk');
  for (let i = 0; i < 30; i++) {
    const ch = CHARACTERS[driver.type];
    if (ch && ch.age === 'adult' && DRIVER_HATS.has(ch.hat) && ch.hair !== 'bun' && !ch.hold && driver.scale * (ch.scale ?? 1) <= 1.02) break;
    driver = randomLook(rng, 'walk');
  }
  a.driver = driver;
  // Sat: a few to most of the seats; standing in the aisle now and then.
  const seats = BUS_SEATS.map((_, i) => i);
  const sat = Math.floor(rng() * 11);
  for (let k = 0; k < sat && seats.length; k++) a.passengers.push({ look: randomLook(rng, 'walk'), seat: seats.splice(Math.floor(rng() * seats.length), 1)[0] });
  if (rng() < 0.35) {
    const stands = BUS_STANDS.map((_, i) => i);
    for (let k = 1 + Math.floor(rng() * 2); k > 0 && stands.length; k--) a.passengers.push({ look: randomLook(rng, 'walk'), seat: 100 + stands.splice(Math.floor(rng() * stands.length), 1)[0] });
  }
}

/** How near the sights (m) the town bicycles go about. */
const SIGHT_RADIUS = 280;

/** Who rides a kick scooter or a balance scooter: young people in the evening (docs/art-style.html B27), never a child. */
/** Stood on (a kick or balance scooter): ridden by the young (SCOOTER_RIDERS). */
const stood = (type: VehicleType, variant: number) => { const r = cycleKind(type, variant).ride; return r === 'kick' || r === 'board'; };
const SCOOTER_RIDERS = ['youngMan', 'collegeBoy', 'collegeGirl', 'influencer', 'coder', 'gymGuy', 'baller', 'singer', 'artStudent', 'runner'];
function scooterRider(): Look {
  const id = SCOOTER_RIDERS[Math.floor(looks() * SCOOTER_RIDERS.length)];
  return { type: Math.max(0, CHARACTERS.findIndex((c) => c.id === id)), scale: 0.97 + looks() * 0.06 };
}

/** Sat in a parked car, waiting: back in the seat, the hands up in front of the chest over a phone, looking down at it a little. */
export const WAITING: Pose = { ...DRIVING, armL: -0.5, armR: -0.5, elbowL: -1.65, elbowR: -1.65, head: 0.35 };
/** A passenger: back in the seat, hands in the lap, looking ahead. */
export const PASSENGER: Pose = { ...DRIVING, armL: -0.3, armR: -0.3, elbowL: -1.15, elbowR: -1.15, head: 0.05 };
/** On a bus: sat upright, the feet on the floor, hands in the lap; or standing, a hand up on the rail. */
export const BUS_SEATED: Pose = { ...DRIVING_CAB, armL: -0.35, armR: -0.35, elbowL: -1.2, elbowR: -1.2, head: 0.12 };
const HOLDING: Pose = { ...STANDING, armR: -2.75, elbowR: -0.25, hold: false };

/**
 * Who rides with a car's driver (ISSUES V21): a taxi often has a fare in the back (and its roof sign
 * shows an advert, not 空车: the traits' `hired`), a police car often two officers, a few cars someone
 * beside the driver; the little ones and the working ones nobody.
 */
function passengersOf(model: number): { look: Look; seat: number }[] {
  const S = CARS[model];
  // A pedicab often has a tourist or two on its bench.
  if (S?.trike === 'pedicab') {
    const r = looks(), tourist = () => ({ type: Math.max(0, CHARACTERS.findIndex((c) => c.id === (looks() < 0.5 ? 'touristMan' : 'touristWoman'))), scale: 0.96 + looks() * 0.06 });
    return r < 0.35 ? [{ look: tourist(), seat: 0 }, { look: tourist(), seat: 1 }] : r < 0.7 ? [{ look: tourist(), seat: 0 }] : [];
  }
  // A sightseeing cart (观光电瓶车, 观前街、太监弄) mostly carries a load of tourists on its benches, two to a bench
  // (seats 2 on: bench (seat - 2) / 2, the right or left; ISSUES V40).
  if (S?.lane === 'walk') {
    const out: { look: Look; seat: number }[] = [];
    const n = looks() < 0.15 ? 0 : 2 + Math.floor(looks() * 9);
    const seats = Array.from({ length: TOUR_BENCHES * 2 }, (_, k) => k + 2);
    for (let k = 0; k < n && seats.length; k++) {
      const type = Math.max(0, CHARACTERS.findIndex((c) => c.id === (looks() < 0.5 ? 'touristMan' : 'touristWoman')));
      out.push({ look: looks() < 0.6 ? { type, scale: 0.96 + looks() * 0.06 } : randomLook(looks, 'walk'), seat: seats.splice(Math.floor(looks() * seats.length), 1)[0] });
    }
    return out;
  }
  if (!S || S.trike || S.lane || S.extra === 'truck' || S.id === 'ambulance' || S.len < 3.5) return [];
  const taxi = S.extra === 'taxi';
  const r = looks();
  if (taxi) return r < 0.55 ? [{ look: driverLook(), seat: 1 }] : [];
  if (S.id === 'police') return r < 0.6 ? [{ look: { type: Math.max(0, CHARACTERS.findIndex((c) => c.id === 'police')), scale: 0.98 + looks() * 0.04 }, seat: 0 }] : [];
  const out: { look: Look; seat: number }[] = [];
  if (r < 0.28) out.push({ look: driverLook(), seat: 0 });
  if (looks() < 0.08) out.push({ look: driverLook(), seat: 1 });
  return out;
}

/** Grid cell (STATIC_CELL m square) of the fixed obstacles' index. */
const STATIC_CELL = 8;
const staticCell = (x: number, y: number) => (Math.floor(x / STATIC_CELL) + 4096) * 8192 + Math.floor(y / STATIC_CELL) + 4096;

const noHit = (): Hit => ({ dist: Infinity, id: 0, speed: 0, still: false, lat: 0, r: 0 });

interface Hold {
  agent: Agent;
  curve: number[];
  from: number;
  to: number;
}

/** A pedestrian or anything else traffic must yield to. */
export interface Walker {
  x: number;
  y: number;
  z: number;
  speed: number;
}

/** The player as traffic sees them: on foot or at the wheel of `vehicle`. */
export interface PlayerState {
  x: number;
  y: number;
  z: number;
  speed: number;
  vehicle: Vehicle | null;
  /** Id of the bus the player is riding in as a passenger (0 or absent: not riding). */
  riding?: number;
}

/**
 * A bus waiting at a stop with its doors open, for the people getting on and off (crowd.ts, ISSUES V32):
 * where it stands, which stop, who is aboard (taken off and added to), and a way to keep it there.
 */
export interface ServingBus {
  id: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  stop: number;
  /** Seconds it has stood there with its doors open. */
  open: number;
  passengers: { look: Look; seat: number; player?: boolean }[];
  /** A free seat, or a place to stand holding the rail (100 + n), or null when it's full. */
  place(): number | null;
  /** Keeps its doors open at least this much longer (s). */
  hold(seconds: number): void;
}

/** A bus as the player sees it: for getting on, riding along and the HUD. */
export interface BusInfo {
  id: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  route: string;
  /** Waiting at a stop with its doors open, and that stop's name. */
  atStop: string | null;
  /** The next stop ahead, if it is planned yet. */
  nextStop: string | null;
  /** Distance from the asking point to the body. */
  distance: number;
}

/** What a hijacked vehicle was, so it can carry on as a player vehicle. */
export interface Hijacked {
  type: VehicleType;
  variant: number;
  model: number;
  green: boolean;
  plate: number;
  traits: number;
  color: THREE.Color;
  x: number;
  y: number;
  z: number;
  heading: number;
  rider: Look | null;
  /** Its passengers (they get out and run). */
  passengers: Look[];
  /** How it was going (map m/s), and its dent and wear (it keeps them). */
  vx: number;
  vy: number;
  dent: THREE.Vector4;
  health: number;
  /** What was on its rack, and its colour (loads.ts). */
  load: Load;
  loadColor: THREE.Color | null;
}

const tmp = [0, 0, 0, 0];
const tmp2 = [0, 0, 0, 0];
/** Delivery box colour of each kind of rider (CHARACTERS index), or null: delivery riders carry one on the rack. */
const BOX_COLORS = CHARACTERS.map((ch) => (ch.box ? new THREE.Color(ch.box) : null));

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1) : 0;
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/** Smallest distance between two sampled polylines (flat x, y lists). */
function curveDistance(a: number[], b: number[]): number {
  let best = Infinity;
  for (let i = 0; i < a.length; i += 2) {
    for (let j = 0; j + 3 < b.length; j += 2) best = Math.min(best, segDist(a[i], a[i + 1], b[j], b[j + 1], b[j + 2], b[j + 3]));
  }
  return best;
}

export class Traffic {
  readonly group = new THREE.Group();
  /** Pedestrians traffic yields to; set by the crowd. */
  walkers: Walker[] = [];
  readonly agents: Agent[] = [];
  private readonly meshes: Record<VehicleType, THREE.InstancedMesh>;
  /** What is on the e-bikes' racks (loads.ts): the delivery riders' boxes, top cases, cartons; a mesh for each. */
  private readonly loads = new Map<Load, THREE.InstancedMesh>();
  /** The shared bikes' cranks, turning with the riders' feet (the bikes are drawn without them). */
  private readonly cranks: THREE.InstancedMesh;
  /** Each kind's wheels, turning and steering apart from the body. */
  private readonly wheels: Record<VehicleType, THREE.InstancedMesh>;
  /** The e-bikes and bikes by kind (cycles.ts): bodies and wheels, and how many of each this frame. */
  private readonly cycleMeshes: THREE.InstancedMesh[][] = [];
  private readonly cycleWheels: THREE.InstancedMesh[][] = [];
  private readonly cycleCounts: number[][] = [];
  private readonly cycleWheelCounts: number[][] = [];
  /** Where the sights are (main.ts): the town bicycles keep to round them. */
  sights: { x: number; y: number }[] = [];
  private readonly stand: Pose = { ...STANDING };
  private readonly pedicabBase = new THREE.Matrix4();
  private readonly shift = new THREE.Matrix4().makeTranslation(0, 0, PEDICAB_SHIFT);
  /** Each car model's bodies, glass and lamps. */
  private readonly cars: ModelSet[] = [];
  /** The buses' (bus.ts), drawn as a car model's are. */
  private readonly buses: ModelSet;
  /** The cars' wheels, a mesh for each style of rim. */
  private readonly carWheels = new Map<Rim, THREE.InstancedMesh>();
  private readonly carWheelCounts = new Map<Rim, number>();
  /** Puffs of exhaust from the cars that burn petrol (main.ts sets it). */
  exhaust: Exhaust | null = null;
  /** The pools of light the headlamps throw on the road after dark (main.ts sets it, and ends each frame's). */
  headlights: Headlights | null = null;
  /** The dark under each vehicle near the camera (main.ts sets it): traffic's, the parked ones' drawn in full, the loose ones'. */
  undershadows: Undershadows | null = null;
  /** The e-bikes', buses' and bikes' material: their lamps on after dark. */
  private readonly sharedLamps: THREE.Vector4;
  private readonly eye = new THREE.Vector3();
  private readonly carBody = new THREE.Matrix4();
  /** The cars in traffic drawn fine (fineTier.ts, ISSUES V49): a stand-in each, made when first wanted; which are in use this frame. */
  private readonly fineCars: FineCar[] = [];
  private readonly fineUsed = new Set<FineCar | FineCycle>();
  private readonly fineCycles: FineCycle[] = [];
  private readonly fineWheels = Array.from({ length: 4 }, () => new THREE.Matrix4());
  private readonly seat = new THREE.Matrix4();
  private readonly body = new THREE.Matrix4();
  private readonly wheel = new THREE.Matrix4();
  /** A box rocked on its rack (ISSUES V41). */
  private readonly rocked = new THREE.Matrix4();
  private readonly holds = new Map<number, Hold[]>();
  private readonly drivable = new Map<number, boolean>();
  /** deadLeg's answers, per lane class and width bucket: 1 for each dead leg (edge id * 2 + 1 for a→b, + 0 for b→a). */
  private readonly dead = new Map<number, Uint8Array>();
  /** The street network's bounds (min x, min y, max x, max y), for exitNode. */
  private netBox: number[] | null = null;
  /** Who sits in each parked car with someone in it (Fleet occupied), chosen when first seen. */
  private readonly occupants = new WeakMap<Vehicle, Look>();
  private readonly curveOk = new Map<string, boolean>();
  /** Per vehicle type, streets around the player: the stretch [from, to] of each inside the spawn radius. */
  private candidates: { edge: GraphEdge; from: number; to: number; weight: number }[][] = [[], [], [], [], [], []];
  private candidateTimer = 0;
  private nextId = 1;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly riderOffset = new THREE.Matrix4().makeTranslation(0, -0.08, -0.32);
  /** On a shared bike: feet origin under the saddle (see pedalPose). */
  private readonly bikeOffset = new THREE.Matrix4().makeTranslation(0, 0, BIKE.saddle[1]);
  private readonly pedal: Pose = { ...RIDING };
  private readonly ride: Pose = { ...RIDING };
  /** A rider's footing at a stop (the left foot down, the bike leant onto it; ISSUES P30), set for each as drawn. */
  private readonly footing = newFooting();
  private readonly crankFrame = new THREE.Matrix4();
  private readonly crank = new THREE.Matrix4();
  private readonly rider = new THREE.Matrix4();
  private readonly obs: number[] = [];
  /** Fixed obstacles in the streets (stone balls, archway posts, what stands outside the shops), as circles by grid cell. */
  private readonly statics = new Map<number, number[]>();
  private readonly wrecks: Wreck[] = [];
  private readonly kick = newKick();
  private readonly at = new THREE.Vector3();
  /** Riders knocked off go limp here (main.ts sets it), and are handed to the crowd once up again (onRiderUp). */
  ragdolls: Ragdolls | null = null;
  onRiderUp: ((look: Look, x: number, y: number, heading: number, byPlayer: boolean) => void) | null = null;
  /** A rider just knocked off, lying limp (main.ts sets it: people about come over to look, ISSUES P40). */
  onRiderDown: ((rag: Ragdoll) => void) | null = null;
  /** The player as at the last update: who struck what (a rider knocked off by the player argues with them, ISSUES P39). */
  private who: PlayerState | null = null;
  /** The trunks and posts along the streets (world/posts.ts): what a car shoved off its lane runs into. main.ts sets it. */
  posts: {
    resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
    strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType, mass: number, kick: Kick): void;
  } | null = null;
  private readonly wreckPose: Pose = { ...STANDING };
  private player: PlayerState = { x: 0, y: 0, z: 0, speed: 0, vehicle: null };
  /** Bus stops by the leg they stand beside (edge id * 2 + 1 for a→b, + 0 for b→a): distance along the leg. */
  private readonly stopsOn = new Map<number, { t: number; stop: number }[]>();
  private readonly stopNames: string[] = [];
  /** The stops (WorldData.busStops order) some bus pulls in at: people wait only at these (ISSUES V32). */
  readonly servedStops = new Set<number>();

  /** `busStops`: WorldData.busStops (6 numbers each), `names`: WorldData.names. */
  constructor(
    private readonly graph: RoadGraph,
    private readonly walls: WallCollider,
    private readonly terrain: Terrain,
    private readonly fleet: Fleet,
    private readonly figures: FigureBatch,
    private readonly signals: Signals | null = null,
    private readonly turns: TurnLanes | null = null,
    busStops: number[] = [],
    names: string[] = [],
  ) {
    this.group.name = 'traffic';
    const material = vehicleMaterial();
    this.sharedLamps = material.userData.lamps.value;
    const mesh = (type: VehicleType, wheels = false) => {
      const geometry = wheels ? wheelGeometry(type) : type === VehicleType.Bike ? riddenBikeGeometry(false) : vehicleGeometry(type, false);
      const m = new THREE.InstancedMesh(geometry, material, (Math.ceil(TARGET[type] * ROOM) + 12) * (wheels ? WHEELS[type].length : 1));
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    // The cars, a set of meshes for each model: the body (its cabin inside), its windows to see the
    // driver through, and the lamps lit per car.
    const carMaterial = vehicleMaterial(undefined, { instanced: true }), glassMaterial = vehicleGlassMaterial({ instanced: true });
    const perModel = Math.ceil(TARGET[VehicleType.Car] * ROOM) + 12;
    /** Each car's dent (models.ts dentOf), per instance. */
    const dentsOf = (g: THREE.BufferGeometry, n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aDent', a);
      return a;
    };
    /** Each car's traits (traits.ts), per instance. */
    const traitsOf = (g: THREE.BufferGeometry, n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aTrait', a);
      return a;
    };
    const modelSet = (g: { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; far: THREE.BufferGeometry }, n: number): ModelSet => {
      // Over the model's own attributes (no copy): its per-instance ones on top.
      const body = shareGeometry(g.body);
      const lamps = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      lamps.setUsage(THREE.DynamicDrawUsage);
      body.setAttribute('aLamp', lamps);
      const dents = dentsOf(body, n), traits = traitsOf(body, n);
      const m = new THREE.InstancedMesh(body, carMaterial, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      const glassGeometry = shareGeometry(g.glass);
      const glassDents = dentsOf(glassGeometry, n), glassTraits = traitsOf(glassGeometry, n);
      const glass = new THREE.InstancedMesh(glassGeometry, glassMaterial, n);
      glass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      glass.count = 0;
      glass.frustumCulled = false;
      glass.renderOrder = 1;
      // Further off, the plain version with its wheels on.
      const farGeometry = shareGeometry(g.far);
      const farLamps = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      farLamps.setUsage(THREE.DynamicDrawUsage);
      farGeometry.setAttribute('aLamp', farLamps);
      const farDents = dentsOf(farGeometry, n), farTraits = traitsOf(farGeometry, n);
      const far = new THREE.InstancedMesh(farGeometry, carMaterial, n);
      far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      far.setColorAt(0, new THREE.Color());
      far.count = 0;
      far.castShadow = true;
      far.frustumCulled = false;
      this.group.add(m, glass, far);
      return { body: m, glass, lamps, dents, glassDents, traits, glassTraits, count: 0, far, farLamps, farDents, farTraits, farCount: 0, dented: 0, wasDented: 0 };
    };
    this.buses = modelSet(busGeometry(), Math.ceil(TARGET[VehicleType.Bus] * ROOM) + 4);
    // (The commonest cars' fine bodies made now, while the game loads: fineTier.ts.)
    warmFine();
    CARS.forEach((_, model) => {
      this.cars.push(modelSet(carGeometry(model), perModel));
      // Its rims' mesh, if no other model has made it.
      const rim = rimOf(model);
      if (!this.carWheels.has(rim)) {
        const w = new THREE.InstancedMesh(rimGeometry(rim), material, (Math.ceil(TARGET[VehicleType.Car] * ROOM) + 12) * 4);
        w.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        w.setColorAt(0, new THREE.Color());
        w.count = 0;
        w.castShadow = true;
        w.frustumCulled = false;
        this.group.add(w);
        this.carWheels.set(rim, w);
      }
    });
    this.meshes = { [VehicleType.Car]: mesh(VehicleType.Car), [VehicleType.Ebike]: mesh(VehicleType.Ebike), [VehicleType.Bus]: mesh(VehicleType.Bus), [VehicleType.Bike]: mesh(VehicleType.Bike) };
    // The cars and buses are drawn by model (above); only their wheels from here.
    this.meshes[VehicleType.Car].visible = this.meshes[VehicleType.Bus].visible = false;
    this.wheels = { [VehicleType.Car]: mesh(VehicleType.Car, true), [VehicleType.Ebike]: mesh(VehicleType.Ebike, true), [VehicleType.Bus]: mesh(VehicleType.Bus, true), [VehicleType.Bike]: mesh(VehicleType.Bike, true) };
    // The e-bikes and bikes, a mesh for each kind (the type's own above stay empty).
    for (const type of [VehicleType.Ebike, VehicleType.Bike]) {
      const many = (geometry: THREE.BufferGeometry, n: number) => {
        const m = new THREE.InstancedMesh(geometry, material, n);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.setColorAt(0, new THREE.Color());
        m.count = 0;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        this.group.add(m);
        return m;
      };
      this.cycleMeshes[type] = CYCLES[type].map((_, variant) => many(cycleGeometry(type, variant, false), Math.ceil(TARGET[type] * ROOM) + 12));
      this.cycleWheels[type] = CYCLES[type].map((k, variant) => many(cycleWheel(type, variant), (Math.ceil(TARGET[type] * ROOM) + 12) * k.wheels.length));
      this.cycleCounts[type] = CYCLES[type].map(() => 0);
      this.cycleWheelCounts[type] = CYCLES[type].map(() => 0);
      this.meshes[type].visible = this.wheels[type].visible = false;
    }
    for (const load of [Load.Delivery, Load.Case, Load.Carton]) {
      const mesh = new THREE.InstancedMesh(loadGeometry(load), material, Math.ceil(TARGET[VehicleType.Ebike] * ROOM) + 12);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.loads.set(load, mesh);
      this.group.add(mesh);
    }
    this.cranks = new THREE.InstancedMesh(bikeCranksGeometry(), material, Math.ceil(TARGET[VehicleType.Bike] * ROOM) + 12);
    this.cranks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cranks.setColorAt(0, new THREE.Color());
    this.cranks.count = 0;
    this.cranks.castShadow = true;
    this.cranks.frustumCulled = false;
    this.group.add(this.cranks);
    // Each stop belongs to the carriageway beside it, in the direction whose kerb it stands on.
    for (let i = 0; i + 5 < busStops.length; i += 6) {
      const x = busStops[i], y = busStops[i + 1], face = busStops[i + 2];
      const tx = Math.sin(face), ty = -Math.cos(face);
      let best: { edge: GraphEdge; dir: 1 | -1; t: number; d: number } | null = null;
      graph.forEachNear(x, y, 14, (edge, sAlong, d) => {
        if (!this.allows(VehicleType.Bus, edge) || d > edge.w / 2 + 4) return;
        graph.point({ edge, dir: 1 }, sAlong, 0, tmp);
        const dot = tmp[2] * tx + tmp[3] * ty;
        const dir = dot > 0.7 ? 1 : dot < -0.7 ? -1 : 0;
        if (!dir || (edge.oneway && edge.oneway !== dir)) return;
        if (!best || d < best.d) best = { edge, dir, t: dir > 0 ? sAlong : edge.line.length - sAlong, d };
      });
      const stop = this.stopNames.length;
      this.stopNames.push(names[busStops[i + 3]] ?? '');
      if (!best) continue;
      const { edge, dir, t } = best as { edge: GraphEdge; dir: 1 | -1; t: number };
      const key = edge.id * 2 + (dir > 0 ? 1 : 0);
      if (!this.stopsOn.has(key)) this.stopsOn.set(key, []);
      this.stopsOn.get(key)!.push({ t, stop });
      this.servedStops.add(stop);
    }
  }

  get count(): number {
    return this.agents.length;
  }

  /**
   * Fixed obstacles traffic must steer round (they are walls to the player, but AI vehicles don't
   * collide with walls): circles as [x, y, radius] each.
   */
  setObstacles(circles: number[]): void {
    this.statics.clear();
    this.addObstacles(circles);
  }

  /** More fixed obstacles (a lamp post knocked down across the road), as setObstacles. */
  addObstacles(circles: number[]): void {
    for (let i = 0; i + 2 < circles.length; i += 3) {
      const key = staticCell(circles[i], circles[i + 1]);
      let list = this.statics.get(key);
      if (!list) this.statics.set(key, (list = []));
      list.push(circles[i], circles[i + 1], circles[i + 2]);
    }
  }

  /** Takes away obstacles added by addObstacles (the same numbers). */
  removeObstacles(circles: number[]): void {
    for (let i = 0; i + 2 < circles.length; i += 3) {
      const list = this.statics.get(staticCell(circles[i], circles[i + 1]));
      if (!list) continue;
      for (let k = 0; k + 2 < list.length; k += 3) {
        if (list[k] === circles[i] && list[k + 1] === circles[i + 1] && list[k + 2] === circles[i + 2]) {
          list.splice(k, 3);
          break;
        }
      }
    }
  }

  countOf(type: VehicleType): number {
    let n = 0;
    for (const a of this.agents) if (a.type === type) n++;
    return n;
  }

  // ---------- network ----------

  private slowEdge(e: GraphEdge): boolean {
    return !e.gated && !e.elevated && e.k <= RoadClass.Pedestrian && !walkOnly(e) && e.w >= 2.6;
  }

  private slowIslandIds: Set<number> | null = null;
  /**
   * The edges of the slow ones' network cut off from every road a car can take (no edge of k ≤ Minor among those joined
   * to them): a runabout spawned there went round its 22 m and stood, 中张家巷 #3048 (B156 r8). None spawn or route there.
   */
  private slowIslands(): Set<number> {
    if (this.slowIslandIds) return this.slowIslandIds;
    const parent = new Map<number, number>();
    const find = (n: number): number => { let r = n; while (parent.get(r) !== r) r = parent.get(r)!; let c = n; while (c !== r) { const nx = parent.get(c)!; parent.set(c, r); c = nx; } return r; };
    const slow = this.graph.edges.filter((e) => this.slowEdge(e));
    for (const e of slow) { if (!parent.has(e.a)) parent.set(e.a, e.a); if (!parent.has(e.b)) parent.set(e.b, e.b); parent.set(find(e.a), find(e.b)); }
    const reaches = new Set<number>();
    for (const e of slow) if (e.k <= RoadClass.Minor) reaches.add(find(e.a));
    this.slowIslandIds = new Set(slow.filter((e) => !reaches.has(find(e.a))).map((e) => e.id));
    return this.slowIslandIds;
  }

  private allows(type: number, e: GraphEdge): boolean {
    // The sightseeing carts: the pedestrian streets only.
    // (Not the stone streets: no cart on 平江路, B129, the user 11-06.)
    if (type === WALK) return (e.s === RoadStandard.Pedestrian || (e.k === RoadClass.Pedestrian && e.s !== RoadStandard.Stone)) && !e.elevated && e.w >= 4;
    if (type === SLOW) return this.slowEdge(e) && !this.slowIslands().has(e.id);
    // No e-bikes on the expressways; buses keep to the main roads; no town traffic behind a barrier gate.
    if (e.gated && !isCycle(type as VehicleType)) return false;
    // (Nor the lanes and the paved streets, whatever their width or class in the data: a 55 down 桃花坞大街's 6.5 m
    // paved lane, B127. Every stop is on a 大马路 or 小马路.)
    if (type === VehicleType.Bus) return e.k <= RoadClass.Medium && e.w >= 6 && !e.elevated && (e.s === null || e.s <= RoadStandard.Street);
    return type === VehicleType.Car ? e.k <= RoadClass.Minor && e.w >= 4.5 : e.k <= RoadClass.Pedestrian && !e.elevated;
  }

  /**
   * Lane centre offsets (m, right of travel) on an edge. Behind a lane fence
   * motor traffic keeps to its side of the railing and e-bikes to theirs.
   */
  private lanes(type: number, e: GraphEdge): number[] {
    if (type === WALK) return [e.oneway ? 0 : e.w / 4];
    // The slow ones: the kerb-side motor lane where cars go, the middle of a lane too narrow for cars.
    if (type === SLOW) return this.allows(VehicleType.Car, e) ? this.lanes(VehicleType.Car, e).slice(-1) : [e.oneway || e.w < 5 ? 0 : e.w / 4];
    if (isCycle(type as VehicleType)) {
      // E-bikes (and bicycles) keep to the kerb; on pedestrian streets they weave down the right half.
      if (e.k === RoadClass.Pedestrian || e.s === RoadStandard.Pedestrian) return [e.oneway ? 0 : e.w / 4];
      if (e.fence) return [e.w / 2 - e.fence / 2];
      // (A belt right at the kerb, no non-motor lane outside it: 齐门路's east side, ISSUES R42.)
      return [e.w / 2 - e.belt - 0.7];
    }
    // A paved street that takes cars (宫巷: ISSUES R24) has one lane down the middle; scooters and
    // the odd parked car stand along the shopfronts either side.
    if (e.s === RoadStandard.Pedestrian && e.oneway) return [0];
    // The motor lanes as painted (turnLanes.ts): left of the non-motor lane and the belt (or railing) beside it.
    const out = carLanes(e);
    // Buses keep to the kerb-side lane, for the stops.
    return type === VehicleType.Bus ? [out[out.length - 1]] : out;
  }

  /** How far right of its lane a bus moves to pull in at the kerb. */
  private pullIn(e: GraphEdge, offset: number): number {
    // To the kerb, or on a three-panel road to the belt, where the stop is an island.
    const kerb = e.belt ? e.w / 2 - e.fence - e.belt : e.w / 2;
    return Math.max(0, kerb - SPEC[VehicleType.Bus].hw - 0.35 - offset);
  }

  /**
   * True if a sampled line (flat x, y) passes through a building wall (or a
   * garden gate) at height h: 2 m on the street (buildings are taller, canal
   * banks and parapets aren't), well above the rooftops on a viaduct.
   */
  private blocked(pts: number[], h = 2): boolean {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      if (this.walls.raycast(pts[i], pts[i + 1], h, pts[i + 2], pts[i + 3], h, true) < 1) return true;
    }
    return false;
  }

  /** Whether vehicles of this type can use an edge without clipping buildings (cached). */
  canDrive(type: number, e: GraphEdge, hw = SPEC[type as VehicleType]?.hw ?? 0.95): boolean {
    if (!this.allows(type, e)) return false;
    // By lane class and how wide (an e-bike and a three-wheeler share lanes, not clearances).
    const key = (e.id * 8 + type) * 4 + widthBucket(hw);
    let ok = this.drivable.get(key);
    if (ok !== undefined) return ok;
    ok = true;
    hw -= 0.15;
    const dirs: (1 | -1)[] = e.oneway ? [e.oneway] : [1, -1];
    for (const dir of dirs) {
      for (const lane of this.lanes(type, e)) {
        for (const off of [lane - hw, lane, lane + hw]) {
          const pts: number[] = [];
          const steps = Math.max(1, Math.ceil(e.line.length / 3));
          for (let i = 0; i <= steps; i++) {
            this.graph.point({ edge: e, dir }, (e.line.length * i) / steps, off, tmp);
            pts.push(tmp[0], tmp[1]);
          }
          if (this.blocked(pts, e.elevated ? 30 : 2)) ok = false;
        }
      }
    }
    this.drivable.set(key, ok);
    return ok;
  }

  private isJunction(node: number): boolean {
    return this.graph.isJunction(node);
  }

  /** How far before a node (or after it) the lane gives way to the curve through it. */
  private cut(node: number, length: number): number {
    return this.graph.cut(node, length);
  }

  private startNode(leg: Leg): number {
    return leg.dir > 0 ? leg.edge.a : leg.edge.b;
  }

  private limitOf(type: number, e: GraphEdge): number {
    return LIMIT[type][Math.min(e.k, LIMIT[type].length - 1)];
  }

  /** Appends a leg's lane from distance `from` to its curve start. */
  private appendLane(a: Agent, plan: Planned, from: number): void {
    const e = plan.leg.edge;
    const L = e.line.length;
    const to = L - this.cut(this.graph.endNode(plan.leg), L);
    plan.d0 = a.path.length;
    plan.from = from;
    // The polyline's vertices in travel order, and every 2 m while moving over a lane.
    const at: number[] = [from];
    const cum = e.line.cum;
    const n = cum.length;
    for (let k = 1; k < n - 1; k++) at.push(plan.leg.dir > 0 ? cum[k] : L - cum[n - 1 - k]);
    if (plan.c1 > plan.c0) for (let s = plan.c0; s <= plan.c1; s += 2) at.push(s);
    at.push(plan.c1);
    at.sort((p, q) => p - q);
    let last = -Infinity;
    const pts: number[] = [];
    for (const s of at) {
      if (s < from || s > to - 0.05 || s - last < 0.3) continue;
      this.graph.point(plan.leg, s, offsetAt(plan, s), tmp);
      pts.push(tmp[0], tmp[1]);
      last = s;
    }
    this.graph.point(plan.leg, Math.max(to, from), plan.exit, tmp);
    pts.push(tmp[0], tmp[1]);
    // Not back along a street's line where it doubles back on itself for a metre or two (a vertex out of order in the
    // map data, 2164 at -55.7,131.2): the car or bike swung round on the spot there and back (ISSUES V45).
    for (let i = 2; i + 3 < pts.length; ) {
      const ax = pts[i] - pts[i - 2], ay = pts[i + 1] - pts[i - 1], bx = pts[i + 2] - pts[i], by = pts[i + 3] - pts[i + 1];
      if (ax * bx + ay * by < -0.5 * Math.hypot(ax, ay) * Math.hypot(bx, by)) { pts.splice(i, 2); i = Math.max(2, i - 2); } else i += 2;
    }
    for (let i = 0; i < pts.length; i += 2) a.path.push(pts[i], pts[i + 1]);
    plan.d1 = plan.d2 = a.path.length;
    if (a.type === VehicleType.Bus) {
      for (const st of this.stopsOn.get(e.id * 2 + (plan.leg.dir > 0 ? 1 : 0)) ?? []) {
        if (st.t > from + 4 && st.t < to) a.stops.push({ d: plan.d0 + (st.t - from), stop: st.stop, pull: this.pullIn(e, offsetAt(plan, st.t)) });
      }
    }
  }

  /** Cubic curve from the end of one lane to the start of the next, as flat points (both ends included). */
  private curve(from: Planned, to: Planned, uTurn: boolean, round = false): number[] {
    const eA = from.leg.edge, eB = to.leg.edge;
    const LA = eA.line.length, LB = eB.line.length;
    const node = this.graph.endNode(from.leg);
    const p0 = this.graph.point(from.leg, LA - this.cut(node, LA), from.exit, [0, 0, 0, 0]);
    const p2 = this.graph.point(to.leg, to.from > 0 ? to.from : this.cut(node, LB), to.offset, [0, 0, 0, 0]);
    const span = Math.hypot(p2[0] - p0[0], p2[1] - p0[1]);
    // A car's or bus's turn as round as fits (第 3 步甲批); a two-wheeler's as before.
    if (round && !uTurn) {
      const arc = fillet(p0, p2);
      if (arc) return arc;
    }
    const h = uTurn ? Math.max(span * 0.8, 2.5) : span * 0.4;
    const c1x = p0[0] + p0[2] * h, c1y = p0[1] + p0[3] * h;
    const c2x = p2[0] - p2[2] * h, c2y = p2[1] - p2[3] * h;
    const out: number[] = [];
    const n = Math.max(3, Math.min(10, Math.ceil(span / 1.5)));
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push(
        u * u * u * p0[0] + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * p2[0],
        u * u * u * p0[1] + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * p2[1],
      );
    }
    return out;
  }

  private readonly shapes = new Map<string, { pts: number[]; back: number; from: number } | null>();
  private readonly busClear = new Map<string, boolean>();

  /**
   * A car's or bus's turn from the end of `from`'s lane into `to`'s (丙2, ISSUES R89): straight, a circular arc, straight,
   * as round as its body clears: from TURN_WANT down by a quarter metre, the arc's start up to TURN_BACK m before the stop
   * line (`back`) and its end up to ROOMY_MAX m on into the next leg; the body as pose() sets it (its middle on the path,
   * its nose along the chord ±0.6 hl) off the raised pavements and kerbs, out of the walls, and on a two-way street right
   * of the middle line before the stop line and after the next lane starts. Never tighter than the old arc (curve(), the
   * arc from the stop line) unless that one's body runs over a kerb. Null where none clears, or the lines don't meet
   * ahead; the caller keeps the old arc then.
   */
  private turnShape(spec: { hw: number; hl: number }, cls: number, from: Planned, to: Planned, entry: number, room: number): { pts: number[]; back: number; from: number } | null {
    const key = `${from.leg.edge.id * from.leg.dir}|${to.leg.edge.id * to.leg.dir}|${cls}|${from.exit.toFixed(2)}|${to.offset.toFixed(2)}|${to.from.toFixed(2)}|${entry.toFixed(2)}|${room.toFixed(1)}`;
    if (this.shapes.has(key)) return this.shapes.get(key)!;
    const out = this.shapeOf(spec, cls, from, to, entry, room);
    this.shapes.set(key, out);
    return out;
  }

  private shapeOf(spec: { hw: number; hl: number }, cls: number, from: Planned, to: Planned, entry: number, room: number): { pts: number[]; back: number; from: number } | null {
    const eA = from.leg.edge, eB = to.leg.edge, LA = eA.line.length, LB = eB.line.length, node = this.graph.endNode(from.leg);
    const stop = LA - this.cut(node, LA), base = entry > 0 ? entry : this.cut(node, LB), roomy = to.from > 0 ? to.from : base;
    const p0 = this.graph.point(from.leg, stop, from.exit, [0, 0, 0, 0]), p2 = this.graph.point(to.leg, base, to.offset, [0, 0, 0, 0]);
    const den = p0[2] * p2[3] - p0[3] * p2[2], th = Math.abs(Math.atan2(den, p0[2] * p2[2] + p0[3] * p2[3]));
    if (th < 0.3 || th > 2.6) return null;
    const dx = p2[0] - p0[0], dy = p2[1] - p0[1];
    // Signed: from p0 on to where the lines meet, and from there on to p2.
    const a = (dx * p2[3] - dy * p2[2]) / den, b = (dy * p0[2] - dx * p0[3]) / den;
    const ix = p0[0] + p0[2] * a, iy = p0[1] + p0[3] * a;
    // How far back its way runs straight in its lane (room, backRoom: over a bend-free node before too), short of a
    // bus's stops; and how far on the next leg it may end.
    let backMost = room;
    if (cls === VehicleType.Bus) for (const st of this.stopsOn.get(eA.id * 2 + (from.leg.dir > 0 ? 1 : 0)) ?? []) if (st.t > stop - backMost - spec.hl - 3) backMost = Math.min(backMost, Math.max(0, stop - st.t - spec.hl - 3));
    const fwdMost = Math.min(ROOMY_MAX, LB - this.cut(this.graph.endNode(to.leg), LB) - 2 - base);
    // The two streets' middle lines where each is two-way, to keep right of.
    const mid = (leg: Leg, s: number) => (leg.edge.oneway ? null : this.graph.point(leg, s, 0, [0, 0, 0, 0]));
    const midA = mid(from.leg, stop), midB = mid(to.leg, base);
    // The old arc (curve(): from the stop line, roomyEntry) and its tightest radius (three points at a time): tried first
    // where rounder than TURN_WANT, so a turn already round stays so; never tighter than it unless the old arc's own body
    // runs over a kerb (then the roundest that clears); never under TURN_LEAST.
    const P: number[] = [], body = spec.hw + TURN_CLEAR, wb = spec.hl * 0.6;
    const oc = this.curve(from, to, false, true);
    let old = 50;
    for (let i = 2; i + 3 < oc.length; i += 2) {
      const ax = oc[i - 2], ay = oc[i - 1], bx = oc[i], by = oc[i + 1], cx = oc[i + 2], cy = oc[i + 3];
      const cr = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      if (cr > 1e-6) old = Math.min(old, (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(cx - ax, cy - ay)) / (2 * cr));
    }
    // (Before and after it the lanes as they run: a bend before the stop line is the lane's, not the turn's.)
    for (let s = spec.hl + 2; s > 0.01; s -= 0.5) { this.graph.point(from.leg, stop - s, from.exit, tmp); P.push(tmp[0], tmp[1]); }
    for (let i = 0; i < oc.length; i++) P.push(oc[i]);
    for (let s = 0.5; s <= spec.hl + 2; s += 0.5) { this.graph.point(to.leg, roomy + s, to.offset, tmp); P.push(tmp[0], tmp[1]); }
    const least = Math.max(TURN_LEAST, this.bodyClear(P, spec, spec.hw, wb, p0, p2, null, null) ? old : 0);
    for (let R = Math.max(TURN_WANT[cls] ?? 6, Math.floor(old * 4) / 4); R >= least - 1e-6; R -= 0.25) {
      const T = R * Math.tan(th / 2), back = Math.max(0, T - a), on = T - b;
      if (back > Math.max(0, backMost) + 1e-6 || on > Math.max(0, fwdMost) + 1e-6 || a - T > LA) continue;
      // The path: hl + 2 m of lane before the arc, the arc (a cubic close to a circle), on along the next lane.
      const k = (4 / 3) * Math.tan(th / 4) * R;
      const q0x = ix - p0[2] * T, q0y = iy - p0[3] * T, q2x = ix + p2[2] * T, q2y = iy + p2[3] * T;
      P.length = 0;
      for (let s = spec.hl + 2; s > 0.01; s -= 0.5) {
        const at = stop + a - T - s;
        if (at >= stop) P.push(q0x - p0[2] * s, q0y - p0[3] * s);
        else { this.graph.point(from.leg, at, from.exit, tmp); P.push(tmp[0], tmp[1]); }
      }
      const n = Math.max(4, Math.min(16, Math.ceil((R * th) / 0.8)));
      const c1x = q0x + p0[2] * k, c1y = q0y + p0[3] * k, c2x = q2x - p2[2] * k, c2y = q2y - p2[3] * k;
      const arcFrom = P.length;
      for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t;
        P.push(u * u * u * q0x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * q2x, u * u * u * q0y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * q2y);
      }
      const arcTo = P.length;
      const endOn = Math.max(0, -on);
      for (let s = 0.5; s <= endOn + spec.hl + 2; s += 0.5) {
        const at = base + on + s;
        if (at <= base) P.push(q2x + p2[2] * s, q2y + p2[3] * s);
        else { this.graph.point(to.leg, at, to.offset, tmp); P.push(tmp[0], tmp[1]); }
      }
      if (!this.bodyClear(P, spec, body, wb, p0, p2, midA, midB)) continue;
      // The arc and the straight after it to the next lane (as curve() gives: both ends included).
      const pts = P.slice(arcFrom, arcTo);
      for (let s = 0.5; s < endOn - 0.2; s += 0.5) pts.push(q2x + p2[2] * s, q2y + p2[3] * s);
      if (endOn > 0.2) pts.push(p2[0], p2[1]);
      if (this.blocked(pts, 2)) continue;
      // (Where on the next leg it ends: its lane goes on from there.)
      return { pts, back, from: base + Math.max(0, on) };
    }
    return null;
  }

  /**
   * A way across a signalled crossroads of several nodes (turnLanes routes: on over the short edges inside it, Planned.ahead)
   * as one turn, from the stop line of the leg coming in to the leg going out (丙5, ISSUES R92): turnShape between those two
   * lanes, the edges inside skipped. Only where every edge inside is too short to stop a vehicle in (the room request()
   * holds the crossings after it for too); null where not, or no round shape clears (the old turn at each node then).
   * `through`: the nodes past the first that the turn crosses, held with it.
   */
  acrossShape(spec: { hw: number; hl: number; gap: number }, cls: number, from: Planned, way: { legs: Leg[] }, offset: number, room: number): { plan: Planned; pts: number[]; back: number; through: number[] } | null {
    const k = way.legs.length - 1;
    if (k < 1) return null;
    const through: number[] = [];
    let at = this.graph.endNode(from.leg);
    for (let i = 0; i < k; i++) {
      const X = way.legs[i], L = X.edge.line.length, far = this.graph.endNode(X), ix = this.signals?.intersectionAt(at) ?? -1;
      if (!((ix >= 0 && this.signals!.intersectionAt(far) === ix) || this.medianLink(X.edge)) || L - this.cut(at, L) - this.cut(far, L) >= spec.hl * 2 + spec.gap + 2) return null;
      through.push(far);
      at = far;
    }
    const C = way.legs[k], base = this.cut(at, C.edge.line.length);
    const plan: Planned = { leg: C, offset, exit: offset, c0: 0, c1: 0, from: base, limit: this.limitOf(cls, C.edge), d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
    const key = `${from.leg.edge.id * from.leg.dir}|${way.legs.map((l) => l.edge.id * l.dir).join(',')}|${cls}|${from.exit.toFixed(2)}|${offset.toFixed(2)}|${room.toFixed(1)}`;
    let got = this.acrossShapes.get(key);
    if (got === undefined) {
      got = null;
      const shape = this.turnShape(spec, cls, from, plan, base, room);
      const u = !shape && this.uTurnAcross(spec, cls, from, plan, base);
      // (The arc's body checked again every ACROSS_STEP m: it stands in for turns the old way checked at every node.)
      if (shape && this.fineClear(spec, from, C, plan.offset, shape.pts, shape.back, shape.from)) got = shape;
      else if (u) got = { pts: u.pts, back: 0, from: u.from };
      else if (!shape) {
        const pts = this.acrossStraight(spec, cls, from, plan, base);
        if (pts) got = { pts, back: 0, from: plan.from };
        else {
          // No arc of turnShape's (none it may try is as round as the old one): the old arc (curve(), from the stop
          // line, roomyEntry), as the turn at a node keeps then, where it clears.
          // (Not a U-turn: that only as uTurnAcross gives it.)
          plan.from = this.roomyEntry(from, plan);
          const old = this.curve(from, plan, false, true);
          const qa = this.graph.point(from.leg, from.leg.edge.line.length, 0, [0, 0, 0, 0]), qb = this.graph.point(C, plan.from, 0, [0, 0, 0, 0]);
          if (qa[2] * qb[2] + qa[3] * qb[3] > Math.cos(2.6) && radiusOf(old) >= TURN_LEAST && !this.blocked(old, 2) && this.fineClear(spec, from, C, plan.offset, old, 0, plan.from)) got = { pts: old, back: 0, from: plan.from };
        }
      }
      this.acrossShapes.set(key, got);
    }
    if (!got) return null;
    plan.from = got.from;
    return { plan, pts: got.pts, back: got.back, through };
  }

  private readonly medianLinks = new Map<number, boolean>();

  /**
   * A dual carriageway's gap in its middle (丙5 第二刀, R92): a short two-way edge for cars between two junction nodes
   * not of one signal group, which the streets crossing at its two ends cover (their carriageways run on across it,
   * RoadGraph.clearance, as crowd.ts junctionLink), and those streets share a name: the two halves of one street. A
   * way across it is one turn (acrossShape), a U-turn through it only where its body fits (uTurnAcross).
   */
  medianLink(e: GraphEdge): boolean {
    let ok = this.medianLinks.get(e.id);
    if (ok !== undefined) return ok;
    ok = false;
    const g = this.graph, sig = (n: number) => this.signals?.intersectionAt(n) ?? -1;
    if (e.k <= RoadClass.Minor && !e.oneway && e.a !== e.b && e.line.length <= MEDIAN_LINK && g.isJunction(e.a) && g.isJunction(e.b) && !(sig(e.a) >= 0 && sig(e.a) === sig(e.b)) && !g.bridgeEnds.has(e.a) && !g.bridgeEnds.has(e.b)) {
      const clear = (n: number) => g.clearance(n, e, e.w / 2 + 1.1);
      const names = (n: number) => new Set(g.nodes[n].edges.map((id) => g.edges[id]).filter((o) => o !== e && o.k <= RoadClass.Minor && o.name >= 0 && o.name !== e.name).map((o) => o.name));
      if (clear(e.a) + clear(e.b) > e.line.length) {
        const A = names(e.a), B = names(e.b);
        ok = [...A].some((x) => B.has(x));
      }
    }
    this.medianLinks.set(e.id, ok);
    return ok;
  }

  /**
   * A U-turn through a dual carriageway's middle gap (medianLink) as one turn: from `from`'s stop line, straight on,
   * an arc round, straight on into `to`'s lane (as far on as ROOMY_MAX), the arc as round as fits; only where the
   * two lanes are one-way (no middle line crossed), the arc no tighter than TURN_LEAST, its body off the kerbs (every
   * ACROSS_STEP m) and out of the walls. Null otherwise: the turn is then made node by node, as before.
   */
  private uTurnAcross(spec: { hw: number; hl: number }, cls: number, from: Planned, to: Planned, base: number): { pts: number[]; from: number } | null {
    if (!from.leg.edge.oneway || !to.leg.edge.oneway) return null;
    const LA = from.leg.edge.line.length, LB = to.leg.edge.line.length, stop = LA - this.cut(this.graph.endNode(from.leg), LA);
    const p0 = this.graph.point(from.leg, stop, from.exit, [0, 0, 0, 0]);
    const fwdMost = Math.min(ROOMY_MAX, LB - this.cut(this.graph.endNode(to.leg), LB) - 2 - base);
    let best: { pts: number[]; from: number; R: number } | null = null;
    for (let on = 0; on <= Math.max(0, fwdMost) + 1e-6; on += 1) {
      const p2 = this.graph.point(to.leg, base + on, to.offset, [0, 0, 0, 0]);
      const cos = p0[2] * p2[2] + p0[3] * p2[3], cross = p0[2] * p2[3] - p0[3] * p2[2];
      const th = Math.atan2(cross, cos), turn = Math.abs(th), side = Math.sign(th) || 1;
      if (turn < 2.6) continue;
      // Across and along p0's heading: n its side (the way round), w where an arc of radius 1 ends.
      const nx = -p0[3] * side, ny = p0[2] * side;
      const wx = Math.sin(turn) * p0[2] + (1 - Math.cos(turn)) * nx, wy = Math.sin(turn) * p0[3] + (1 - Math.cos(turn)) * ny;
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1];
      // v = s1 d0 + R w + s2 d2, one of s1, s2 nought.
      const solve = (ax: number, ay: number, bx: number, by: number) => { const d = ax * by - ay * bx; return Math.abs(d) < 1e-6 ? null : [(vx * by - vy * bx) / d, (ax * vy - ay * vx) / d]; };
      let s1 = 0, R = 0, s2 = 0;
      const t = solve(wx, wy, p2[2], p2[3]);
      if (t && t[0] > 0 && t[1] >= 0) { R = t[0]; s2 = t[1]; }
      else { const u = solve(p0[2], p0[3], wx, wy); if (!u || u[0] < 0 || u[1] <= 0) continue; s1 = u[0]; R = u[1]; }
      if (R < (U_LEAST[cls] ?? U_LEAST[VehicleType.Car]) || (best && R <= best.R)) continue;
      const pts: number[] = [];
      for (let s = 0; s < s1 - 0.2; s += 0.5) pts.push(p0[0] + p0[2] * s, p0[1] + p0[3] * s);
      const qx = p0[0] + p0[2] * s1, qy = p0[1] + p0[3] * s1, n = Math.max(6, Math.ceil((R * turn) / 0.5));
      for (let i = 0; i <= n; i++) {
        const a = (turn * i) / n;
        pts.push(qx + Math.sin(a) * R * p0[2] + (1 - Math.cos(a)) * R * nx, qy + Math.sin(a) * R * p0[3] + (1 - Math.cos(a)) * R * ny);
      }
      const ex = pts[pts.length - 2], ey = pts[pts.length - 1];
      for (let s = 0.5; s < s2 - 0.2; s += 0.5) pts.push(ex + p2[2] * s, ey + p2[3] * s);
      if (s2 > 0.2) pts.push(p2[0], p2[1]);
      if (this.blocked(pts, 2) || !this.fineClear(spec, from, to.leg, to.offset, pts, 0, base + on)) continue;
      best = { pts, from: base + on, R };
    }
    return best && { pts: best.pts, from: best.from };
  }

  private readonly acrossShapes = new Map<string, { pts: number[]; back: number; from: number } | null>();

  /** acrossShape's turn `pts` (from `back` m before `from`'s stop line, into `to` at `on`): its body off the kerbs, looked at every ACROSS_STEP m. */
  private fineClear(spec: { hw: number; hl: number }, from: Planned, to: Leg, offset: number, pts: number[], back: number, on: number): boolean {
    const LA = from.leg.edge.line.length, stop = LA - this.cut(this.graph.endNode(from.leg), LA), P: number[] = [];
    for (let s = spec.hl + 2; s > 0.01; s -= 0.5) { this.graph.point(from.leg, stop - back - s, from.exit, tmp); P.push(tmp[0], tmp[1]); }
    for (let i = 0; i < pts.length; i++) P.push(pts[i]);
    for (let s = 0.5; s <= spec.hl + 2; s += 0.5) { this.graph.point(to, on + s, offset, tmp); P.push(tmp[0], tmp[1]); }
    return this.bodyClear(P, spec, spec.hw + TURN_CLEAR, spec.hl * 0.6, [0, 0, 1, 0], [0, 0, 1, 0], null, null, ACROSS_STEP);
  }

  /**
   * Straight on across a crossroads whose lanes in and out don't line up (acrossShape): an S from the stop line over to
   * the lane out, ending as far on into it (up to ROOMY_MAX) as makes it roundest, at least TURN_LEAST and body clear
   * of kerbs, the middle lines and walls; null where the lanes cross at an angle or none clears. Sets `to.from`.
   */
  private acrossStraight(spec: { hw: number; hl: number }, cls: number, from: Planned, to: Planned, base: number): number[] | null {
    const LA = from.leg.edge.line.length, LB = to.leg.edge.line.length, node = this.graph.endNode(from.leg);
    const stop = LA - this.cut(node, LA);
    const p0 = this.graph.point(from.leg, stop, from.exit, [0, 0, 0, 0]);
    let best: number[] | null = null, bestR = TURN_LEAST - 1e-6, bestFrom = base;
    const fwdMost = Math.min(ROOMY_MAX, LB - this.cut(this.graph.endNode(to.leg), LB) - 2 - base);
    const mid = (leg: Leg, s: number) => (leg.edge.oneway ? null : this.graph.point(leg, s, 0, [0, 0, 0, 0]));
    for (let on = 0; on <= Math.max(0, fwdMost) + 1e-6; on += 1) {
      to.from = base + on;
      const p2 = this.graph.point(to.leg, to.from, to.offset, [0, 0, 0, 0]);
      const den = p0[2] * p2[3] - p0[3] * p2[2], th = Math.abs(Math.atan2(den, p0[2] * p2[2] + p0[3] * p2[3]));
      if (th >= 0.3 || (p2[0] - p0[0]) * p0[2] + (p2[1] - p0[1]) * p0[3] < 1) continue;
      const pts = this.curve(from, to, false);
      const R = radiusOf(pts);
      if (R <= bestR) continue;
      const P: number[] = [];
      for (let s = spec.hl + 2; s > 0.01; s -= 0.5) { this.graph.point(from.leg, stop - s, from.exit, tmp); P.push(tmp[0], tmp[1]); }
      for (let i = 0; i < pts.length; i++) P.push(pts[i]);
      for (let s = 0.5; s <= spec.hl + 2; s += 0.5) { this.graph.point(to.leg, to.from + s, to.offset, tmp); P.push(tmp[0], tmp[1]); }
      if (!this.bodyClear(P, spec, spec.hw + TURN_CLEAR, spec.hl * 0.6, p0, p2, mid(from.leg, stop), mid(to.leg, to.from), ACROSS_STEP) || this.blocked(pts, 2)) continue;
      best = pts; bestR = R; bestFrom = to.from;
      if (R >= (TURN_WANT[cls] ?? 6)) break;
    }
    to.from = bestFrom;
    return best;
  }

  /**
   * Whether a bus's old arc (curve(), no turnShape) from `from`'s stop line into `to` keeps its body off the pavements:
   * bodyClear with its own half width, the lanes before and after as they run (R90). Remembered per turn.
   */
  busArcClear(spec: { hw: number; hl: number }, from: Planned, to: Planned, curve: number[]): boolean {
    const key = `${from.leg.edge.id * from.leg.dir}|${to.leg.edge.id * to.leg.dir}|${from.exit.toFixed(2)}|${to.offset.toFixed(2)}|${to.from.toFixed(2)}`;
    const got = this.busClear.get(key);
    if (got !== undefined) return got;
    const LA = from.leg.edge.line.length, stop = LA - this.cut(this.graph.endNode(from.leg), LA), P: number[] = [];
    for (let s = spec.hl + 2; s > 0.01; s -= 0.5) { this.graph.point(from.leg, stop - s, from.exit, tmp); P.push(tmp[0], tmp[1]); }
    for (let i = 0; i < curve.length; i++) P.push(curve[i]);
    for (let s = 0.5; s <= spec.hl + 2; s += 0.5) { this.graph.point(to.leg, to.from + s, to.offset, tmp); P.push(tmp[0], tmp[1]); }
    const ok = this.bodyClear(P, spec, spec.hw, spec.hl * 0.6, [0, 0, 1, 0], [0, 0, 1, 0], null, null);
    this.busClear.set(key, ok);
    return ok;
  }

  /**
   * How far back from its lane's end (d1, the stop line) a path runs straight in the lane, up to TURN_BACK m and short
   * of `nose` (where the vehicle's front is now, and a metre): where a turn's arc may begin (turnShape).
   */
  backRoom(path: Path, d1: number, nose: number): number {
    const p0 = path.sample(d1, [0, 0, 0, 0]), q = [0, 0, 0, 0];
    let s = 0.5;
    for (; s <= TURN_BACK + 1e-6; s += 0.5) {
      if (d1 - s < Math.max(path.start, nose)) break;
      path.sample(d1 - s, q);
      if (q[2] * p0[2] + q[3] * p0[3] < 0.997 || Math.abs((q[0] - p0[0]) * p0[3] - (q[1] - p0[1]) * p0[2]) > 0.15) break;
    }
    return s - 0.5;
  }

  /**
   * turnShape's body along a path P (flat points): its middle on it and nose along the chord ±wb as pose() puts it, its
   * corners, side middles and quarters `half` m out: none on a raised pavement, nor (two-way streets: midA, midB the
   * middle line's point at the stop line and at the next lane's start) left of the middle line before p0 or past p2.
   */
  private bodyClear(P: number[], spec: { hl: number }, half: number, wb: number, p0: number[], p2: number[], midA: number[] | null, midB: number[] | null, step = 0.3): boolean {
    const cum = [0];
    for (let i = 2; i < P.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]));
    const L = cum[cum.length - 1];
    let j = 0;
    const at = (d: number, o: number[]) => {
      d = Math.max(0, Math.min(L, d));
      while (j > 0 && cum[j] > d) j--;
      while (j < cum.length - 2 && cum[j + 1] < d) j++;
      const f = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
      o[0] = P[j * 2] + (P[j * 2 + 2] - P[j * 2]) * f;
      o[1] = P[j * 2 + 1] + (P[j * 2 + 3] - P[j * 2 + 1]) * f;
    };
    const c = [0, 0], r = [0, 0], f = [0, 0];
    for (let d = spec.hl; d <= L - spec.hl; d += step) {
      at(d - wb, r); at(d + wb, f); at(d, c);
      let fx = f[0] - r[0], fy = f[1] - r[1];
      const l = Math.hypot(fx, fy) || 1;
      fx /= l; fy /= l;
      for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 1]) {
        const x = c[0] + fx * u * spec.hl + fy * v * half, y = c[1] + fy * u * spec.hl - fx * v * half;
        if (this.terrain.onPavement(x, y)) return false;
        // Right of each two-way street's middle line: before the stop line, after the next lane's start.
        if (midA && (x - p0[0]) * p0[2] + (y - p0[1]) * p0[3] < 0 && (x - midA[0]) * p0[3] - (y - midA[1]) * p0[2] < 0) return false;
        if (midB && (x - p2[0]) * p2[2] + (y - p2[1]) * p2[3] > 0 && (x - midB[0]) * p2[3] - (y - midB[1]) * p2[2] < 0) return false;
      }
    }
    return true;
  }

  /**
   * Where along the next leg a car's or bus's curve into it ends for the roundest turn (第 3 步甲批): the turn is an arc
   * between the two lanes' lines, as round as the shorter of the two straights to where they meet allows, so the far
   * one is made as long as the near one (the curve's start stays at the stop line), within ROOMY_MAX m past where it
   * ended and 2 m short of where the leg's own curve out begins.
   */
  private roomyEntry(from: Planned, to: Planned): number {
    const LA = from.leg.edge.line.length, LB = to.leg.edge.line.length, node = this.graph.endNode(from.leg);
    const p0 = this.graph.point(from.leg, LA - this.cut(node, LA), from.exit, [0, 0, 0, 0]);
    const p2 = this.graph.point(to.leg, to.from > 0 ? to.from : this.cut(node, LB), to.offset, [0, 0, 0, 0]);
    const meet = tangentsMeet(p0, p2);
    if (!meet || meet[2] <= meet[3]) return to.from;
    // (Short of where the curve out of the leg's far end begins: past it the car would go back to start that, V45.)
    const base = to.from > 0 ? to.from : this.cut(node, LB), end = LB - this.cut(this.graph.endNode(to.leg), LB) - 2;
    return Math.max(base, Math.min(base + meet[2] - meet[3], base + ROOMY_MAX, end));
  }

  /**
   * Where along the next leg the curve into it ends: past the node's cut, or further on where that point would be
   * behind the one the curve starts from (a sharp turn with lanes well out to the side, as a bike's from 4692 into 148
   * at 356,-103: the curve looped round on the spot, ISSUES V45).
   */
  private entryAt(from: Planned, to: Planned): number {
    const LA = from.leg.edge.line.length, LB = to.leg.edge.line.length, node = this.graph.endNode(from.leg), s0 = this.cut(node, LB);
    this.graph.point(from.leg, LA - this.cut(node, LA), from.exit, tmp);
    const x0 = tmp[0], y0 = tmp[1];
    for (let s = s0; s < Math.min(LB - 1, s0 + 10); s += 0.5) {
      this.graph.point(to.leg, s, to.offset, tmp2);
      if ((tmp2[0] - x0) * tmp2[2] + (tmp2[1] - y0) * tmp2[3] > 0.5) return s;
    }
    return s0;
  }

  private curveClear(a: Agent, from: Planned, to: Planned, pts: number[]): boolean {
    const key = `${from.leg.edge.id * from.leg.dir}|${to.leg.edge.id * to.leg.dir}|${a.type}|${from.exit.toFixed(1)}|${to.offset.toFixed(1)}`;
    let ok = this.curveOk.get(key);
    if (ok === undefined) {
      const h = from.leg.edge.elevated || to.leg.edge.elevated ? 30 : 2;
      ok = !this.blocked(pts, h);
      if (ok && !isCycle(a.type)) {
        // Check the body's sides too, offset from the curve.
        for (const side of [-1, 1]) {
          const off: number[] = [];
          for (let i = 0; i < pts.length; i += 2) {
            const j = Math.min(i + 2, pts.length - 2), k = Math.max(i - 2, 0);
            const dx = pts[j] - pts[k], dy = pts[j + 1] - pts[k + 1];
            const l = Math.hypot(dx, dy) || 1;
            off.push(pts[i] + (dy / l) * side * (a.spec.hw - 0.15), pts[i + 1] - (dx / l) * side * (a.spec.hw - 0.15));
          }
          if (this.blocked(off, h)) ok = false;
        }
      }
      this.curveOk.set(key, ok);
    }
    return ok;
  }

  /** Whether a vehicle keeps to the lanes for its turns (turnLanes.ts): the cars and buses. */
  private keepsLanes(a: Agent): boolean {
    return !!this.turns && (a.cls === VehicleType.Car || a.cls === VehicleType.Bus);
  }

  /** The lanes it may be in on an edge: a bus moves out of the kerb lane to turn left. */
  private laneSet(a: Agent, e: GraphEdge): number[] {
    return a.cls === VehicleType.Bus && this.keepsLanes(a) ? this.lanes(VehicleType.Car, e) : this.lanes(a.cls, e);
  }

  /**
   * Chooses the way on at the end of `plan`'s leg and the lane to be in for it (plan.ahead, plan.exit), and
   * where along the leg to move over to that lane: before the solid lines at a signal, after the curve in.
   * A turn that needs more lanes crossed than there is room for is taken only when nothing else is open.
   */
  private layLeg(a: Agent, plan: Planned, from: number): void {
    const e = plan.leg.edge, L = e.line.length;
    plan.exit = plan.offset;
    plan.c0 = plan.c1 = 0;
    const routes = this.routesFor(a, plan.leg);
    if (!routes.length) {
      // A dead end ahead (no way on, no way out of town): over to the kerb in the last DEAD_PULL m, to stop there.
      if (!isCycle(a.type) && !this.exitNode(this.graph.endNode(plan.leg))) {
        const to = L - this.cut(this.graph.endNode(plan.leg), L);
        const kerb = (e.belt ? e.w / 2 - e.fence - e.belt : e.w / 2) - a.spec.hw - 0.3;
        if (kerb > plan.offset + 0.2 && to - from > 8) {
          plan.exit = kerb;
          // Cars already parked at that kerb in the last DEAD_PULL + 8 m: it pulls in behind the first of them, and
          // stops there at the kerb, not in its lane behind it (东一路 #2238's end, (236,-1209), ISSUES V46). Looked up
          // once, here; no room for that before them (8 m) and it pulls in as before, at the end.
          const parked = (s: number): boolean => {
            let hit = false;
            for (const off of [plan.offset, kerb]) {
              this.graph.point(plan.leg, s, off, tmp);
              this.fleet.near(tmp[0], tmp[1], 4, (v) => {
                if (Math.abs(v.z - a.z) < LEVEL_GAP && this.fleet.distanceToBody(v, tmp[0], tmp[1]) < a.spec.hw + 0.3) hit = true;
              });
            }
            return hit;
          };
          let stop = to - 2;
          for (let s = Math.max(from + 2, to - DEAD_PULL - 8); s < to; s += 1.5) {
            if (!parked(s)) continue;
            // The look-up can start inside a parked car (#2238's first sample was on one's nose): back along it to its
            // tail, so it stops behind the car rather than in it; and on past any other parked car closer behind it than
            // the pull-in takes (#2673, 13 m apart), so it pulls in behind the last of them, not past one into the gap.
            let r = s;
            for (let more = true; more; ) {
              while (r - 0.25 > from + 2 && parked(r - 0.25)) r -= 0.25;
              more = false;
              for (let q = r - 0.5; q > Math.max(from + 2, r - DEAD_PULL - 2 * a.spec.hl - 2.5); q -= 0.5) {
                if (parked(q)) { r = q; more = true; break; }
              }
            }
            stop = r - a.spec.hl - 2.5;
            break;
          }
          if (stop - from <= 8) stop = to - 2;
          plan.c1 = stop;
          plan.c0 = Math.max(from + 2, stop - DEAD_PULL + 2);
        }
      }
      return;
    }
    const keep = this.keepsLanes(a);
    const lanes = this.laneSet(a, e);
    const ap = keep ? this.turns!.approach(plan.leg) : null;
    const masks = ap && ap.offsets.length === lanes.length ? ap.masks : null;
    const now = nearest(lanes, plan.offset);
    const to = L - this.cut(this.graph.endNode(plan.leg), L);
    const end = ap?.painted ? Math.min(to, L - ap.stop - ap.guide) : to - 2;
    const room = end - from - 3;
    const options = routes.map((r) => {
      let ok: number[] = [];
      if (masks) masks.forEach((m, i) => m & r.move && ok.push(i));
      if (!ok.length) ok = lanes.map((_, i) => i);
      const need = Math.min(...ok.map((i) => Math.abs(i - now)));
      // A random turn at every intersection, with a mild preference for going straight on; buses like streets with stops on them.
      const last = r.legs[r.legs.length - 1];
      const stops = a.type === VehicleType.Bus && this.stopsOn.has(last.edge.id * 2 + (last.dir > 0 ? 1 : 0)) ? 3 : 1;
      let weight = (r.cos > 0.85 ? 2.5 : r.cos > -0.2 ? 1.2 : 0.3) * stops;
      if (need * LANE_CHANGE > room) weight *= 0.001;
      return { r, ok, weight, worse: this.backWay(a, a.legs.map((l) => l.leg), plan.leg, r) ? 2 : this.deadFor(a, r.legs[r.legs.length - 1]) || this.outFor(a, r.legs[r.legs.length - 1]) ? 1 : 0 };
    });
    // Not back the way it came, nor into a dead end, while there is another way (ISSUES V45).
    const best = Math.min(...options.map((o) => o.worse));
    for (const o of options) if (o.worse > best) o.weight = 0;
    let total = 0;
    for (const o of options) total += o.weight;
    let x = Math.random() * total;
    let pick = options[0];
    for (const o of options) {
      x -= o.weight;
      if (x <= 0) { pick = o; break; }
    }
    plan.ahead = { legs: pick.r.legs, move: pick.r.move };
    if (!keep) return;
    // The lane for it: stay if it will do (a bus keeps to the kerb but to turn left), else the nearest that does.
    let lane = pick.ok.includes(now) ? now : pick.ok.reduce((b, i) => (Math.abs(i - now) < Math.abs(b - now) ? i : b), pick.ok[0]);
    if (a.type === VehicleType.Bus) lane = pick.r.move & (Move.Left | Move.U) ? pick.ok[0] : pick.ok[pick.ok.length - 1];
    else if (lane === now && pick.ok.length > 1 && Math.random() < 0.15) {
      // Now and then over to another lane that goes the same way.
      const other = pick.ok[Math.floor(Math.random() * pick.ok.length)];
      if (Math.abs(other - now) * LANE_CHANGE <= room) lane = other;
    }
    plan.exit = lanes[lane];
    const steps = Math.abs(lane - now);
    if (!steps) return;
    // Over a lane in about 25 m, sooner if there isn't room; somewhere in the first half of what room there is.
    const len = Math.max(6, Math.min(steps * 25, room));
    plan.c0 = from + 3 + Math.random() * Math.max(0, room - len) * 0.5;
    plan.c1 = plan.c0 + len;
  }

  /** The ways on at the end of a leg that this vehicle can drive (through a junction's inner edges too). */
  private routesFor(a: Agent, leg: Leg): Route[] {
    return this.routesOf(a.cls, a.spec.hw, leg, true);
  }

  /**
   * routesFor by lane class and half width. `noU`: without the U-turns; traffic doesn't turn back where the lanes
   * would let it: a car stopped 12 s at 娄门 (莫邪路 831.6,968.7) for a gap, then swung round back the way it came, and
   * again a minute later; e-bikes swung round in a metre or two (ISSUES V45). Where a U-turn is the only way on, the
   * street is a dead end.
   */
  private routesOf(cls: number, hw: number, leg: Leg, noU = false): Route[] {
    if (noU) return this.routesOf(cls, hw, leg).filter((r) => !(r.move & Move.U));
    if (!this.turns) {
      // (No lane table: the edges at the node.)
      const node = this.graph.endNode(leg), out: Route[] = [];
      this.graph.point(leg, leg.edge.line.length, 0, tmp);
      const ex = tmp[2], ey = tmp[3];
      for (const id of this.graph.nodes[node].edges) {
        const e = this.graph.edges[id];
        if (e === leg.edge) continue;
        const dir: 1 | -1 = e.a === node ? 1 : -1;
        if (e.a === e.b || (e.oneway && e.oneway !== dir)) continue;
        const next: Leg = { edge: e, dir };
        this.graph.point(next, 0, 0, tmp2);
        const cos = ex * tmp2[2] + ey * tmp2[3];
        out.push({ legs: [next], move: cos > 0.7 ? Move.Straight : ex * tmp2[3] - ey * tmp2[2] > 0 ? Move.Left : Move.Right, cos });
      }
      return out.filter((r) => this.canDrive(cls, r.legs[0].edge, hw));
    }
    return this.turns.routes(leg).filter((r) => r.legs.every((l) => this.canDrive(cls, l.edge, hw)));
  }

  /**
   * Whether a node is a way out of town: a moat bridge's end (the bridge isn't an edge, RoadGraph.bridgeEnds), or
   * within EXIT_EDGE of the street network's outer edge (the streets cut off where the map ends).
   */
  private exitNode(node: number): boolean {
    if (this.graph.bridgeEnds.has(node) || this.crossEnd(node)) return true;
    if (!this.netBox) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const n of this.graph.nodes) { b[0] = Math.min(b[0], n.x); b[1] = Math.min(b[1], n.y); b[2] = Math.max(b[2], n.x); b[3] = Math.max(b[3], n.y); }
      this.netBox = b;
    }
    const n = this.graph.nodes[node], b = this.netBox;
    return Math.min(n.x - b[0], b[2] - n.x, n.y - b[1], b[3] - n.y) < EXIT_EDGE;
  }

  /**
   * One-off road searches for rare cars could stall a walk underground
   * half a minute after the game started. Prime only buckets with a single
   * width. For shared ones keep the first actual vehicle's clearance,
   * without drawing any random numbers or adding cars (ISSUES B252).
   */
  prepareRoutes(): void {
    const groups = new Map<number, { cls: number; hw: number; shared: boolean }>();
    CARS.forEach((car, model) => {
      if (!car.traffic) return;
      const cls = laneClass(VehicleType.Car, model), hw = carSpec(model).hw;
      const key = cls * 4 + widthBucket(hw), group = groups.get(key);
      if (!group) groups.set(key, { cls, hw, shared: false });
      else if (hw !== group.hw) group.shared = true;
    });
    for (const { cls, hw, shared } of groups.values()) if (!shared) this.deadTable(cls, hw, false);
  }

  /**
   * Whether every way on from a leg ends in a dead end for this vehicle: a street end that is no way out of town and
   * meets no other street it may drive (a pedestrian street, paving or a lane too narrow), or legs leading only to such.
   * Motor traffic doesn't turn into them (no turning round on the spot at the end, ISSUES V45). Worked out once per lane
   * class and width for the whole network, by peeling: the legs with no way on and no way out are dead, then every leg
   * all of whose ways on are dead, until none is left to add.
   */
  private deadLeg(cls: number, hw: number, leg: Leg, out = false): boolean {
    return this.deadTable(cls, hw, out)[leg.edge.id * 2 + (leg.dir > 0 ? 1 : 0)] === 1;
  }

  private deadTable(cls: number, hw: number, out: boolean): Uint8Array {
    const key = (cls * 4 + widthBucket(hw)) * 2 + (out ? 1 : 0);
    let dead = this.dead.get(key);
    if (!dead) {
      const E = this.graph.edges, n = E.length * 2;
      dead = new Uint8Array(n);
      const live = new Int32Array(n), preds: number[][] = [], queue: number[] = [];
      const legKey = (l: Leg) => l.edge.id * 2 + (l.dir > 0 ? 1 : 0);
      for (const e of E) {
        if (e.a === e.b || !this.canDrive(cls, e, hw)) continue;
        for (const dir of [1, -1] as const) {
          if (e.oneway && e.oneway !== dir) continue;
          const l: Leg = { edge: e, dir }, k = legKey(l);
          // (`out`: a way out of town counts as an end too, outFor.)
          if (!out && this.exitNode(this.graph.endNode(l))) continue;
          const outs = new Set(this.routesOf(cls, hw, l, true).map((r) => legKey(r.legs[r.legs.length - 1])));
          live[k] = outs.size;
          for (const o of outs) (preds[o] ??= []).push(k);
          if (!outs.size) { dead[k] = 1; queue.push(k); }
        }
      }
      while (queue.length) {
        const k = queue.pop()!;
        for (const p of preds[k] ?? []) if (!dead[p] && --live[p] === 0) { dead[p] = 1; queue.push(p); }
      }
      this.dead.set(key, dead);
    }
    return dead;
  }

  /**
   * Whether a way on from `leg` turns back the way it came: round on itself through a junction (cos < -0.7 from the
   * leg's end to the way's last leg), or two turns the same way over a short cross street (the legs back from `leg`,
   * `before` the latest last, till BACK_CROSS m), as from one carriageway of 人民路 over 乔司空巷 (-189,203) or 嘉馀坊
   * (-137,-63), or of 景德路 over 王天井巷 (-363,50), into the other; also into such a short cross street when every
   * way on from it turns back or ends (ISSUES V45).
   */
  private backWay(a: Agent, before: Leg[], leg: Leg, w: { legs: Leg[]; move: number }, left = BACK_CROSS): boolean {
    const end = w.legs[w.legs.length - 1];
    // Each leg it came along over the last BACK_CROSS m, against each leg of the way (through a junction's inner
    // edges it can go round and back out to the side, 临顿路 over 谢衙前 into 狮林寺巷 at 166.7,618.2).
    const came = [leg];
    for (let i = before.length - 1, run = leg.edge.line.length; i >= 0 && run < BACK_CROSS; i--) { came.push(before[i]); run += before[i].edge.line.length; }
    for (const c of came) {
      this.graph.point(c, c.edge.line.length, 0, tmp);
      for (const l of w.legs) {
        this.graph.point(l, 0, 0, tmp2);
        if (tmp[2] * tmp2[2] + tmp[3] * tmp2[3] < -0.7) return true;
      }
    }
    if (end.edge.line.length >= left) return false;
    const on = this.routesFor(a, end);
    return on.length > 0 && on.every((o) => this.deadFor(a, o.legs[o.legs.length - 1]) || this.backWay(a, [...before, leg, ...w.legs.slice(0, -1)], end, o, left - end.edge.line.length));
  }

  /** deadLeg for this vehicle (a bike or an e-bike too: shuttling up and down a dead-end lane, ISSUES V45). */
  private deadFor(a: { type: VehicleType; cls: number; spec: Spec }, leg: Leg): boolean {
    return this.deadLeg(a.cls, a.spec.hw, leg);
  }

  /**
   * For a bus with the player aboard, a leg every way on from which leads out of town (over a moat bridge, off the
   * map's edge), or now and then to a dead end on the way: the player can't be taken out of town (the town's edge,
   * main.ts), so that bus keeps off them while it has another way, choosing at the junction before rather than
   * stopping in the road at the bridge (ISSUES V45 甲批收尾). Other traffic goes on over the bridges.
   * Not a leg every way on from which only dead-ends inside the town (deadLeg without the ways out: 乐桥 on 干将路
   * at the 下穿 the buses keep out of): that is no way out of town, and deadFor already puts it last (甲批收尾二).
   */
  private outFor(a: Agent, leg: Leg): boolean {
    return a.type === VehicleType.Bus && a.passengers.some((p) => p.player) && this.deadLeg(a.cls, a.spec.hw, leg, true) && !this.deadLeg(a.cls, a.spec.hw, leg);
  }

  /** The lane on the next leg as the curve leaves it: the left one after a left turn, the kerb one after a right, the same one on. */
  private entryLane(a: Agent, last: Planned, leg: Leg, move: number): number {
    const lanes = this.laneSet(a, leg.edge);
    if (!this.keepsLanes(a)) {
      const own = this.lanes(a.cls, leg.edge);
      return own[Math.floor(Math.random() * own.length)];
    }
    const before = this.laneSet(a, last.leg.edge), i = nearest(before, last.exit);
    // Counted from the left, or for a bus from the kerb.
    const k = move & (Move.Left | Move.U) ? 0 : move & Move.Right ? lanes.length - 1 : a.type === VehicleType.Bus ? lanes.length - 1 - Math.min(lanes.length - 1, before.length - 1 - i) : Math.min(i, lanes.length - 1);
    return lanes[k];
  }

  /**
   * The ways on across a dual carriageway's middle gap `link` (medianLink) from `inn`: on from its far end, at random,
   * those not into a dead end first; a U-turn back along the other half too (uTurnAcross gives it its arc or none).
   */
  private acrossMedian(a: Agent, inn: Leg, link: Leg): { legs: Leg[]; move: number }[] {
    const on = this.routesFor(a, link).filter((r) => r.legs.every((l) => !this.medianLink(l.edge)));
    for (let i = on.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [on[i], on[j]] = [on[j], on[i]]; }
    const dead = (r: Route) => (this.deadFor(a, r.legs[r.legs.length - 1]) || this.outFor(a, r.legs[r.legs.length - 1]) ? 1 : 0);
    on.sort((p, q) => dead(p) - dead(q));
    return on.map((r) => {
      const out = r.legs[r.legs.length - 1];
      return { legs: [link, ...r.legs], move: this.turns ? this.turns.moveOf(inn, out).move : r.move };
    });
  }

  /** Picks where to go at the end of the last planned leg, and extends the path through it. */
  private planNext(a: Agent): boolean {
    const last = a.legs[a.legs.length - 1];
    const node = this.graph.endNode(last.leg);
    this.graph.point(last.leg, last.leg.edge.line.length, 0, tmp);
    const endX = tmp[2], endY = tmp[3];
    // The way chosen when the leg was laid, else any other open one (the curve into it can be blocked).
    const ways: { legs: Leg[]; move: number }[] = [];
    /** How much worse a way is (into a dead end, back the way it came), as ordered below. */
    const rank = new Map<{ legs: Leg[]; move: number }, number>();
    if (last.ahead) ways.push(last.ahead);
    for (const r of this.routesFor(a, last.leg)) if (!ways.some((w) => w.legs[0].edge === r.legs[0].edge && w.legs[0].dir === r.legs[0].dir)) ways.push(r);
    if (ways.length > 1) {
      // (The rest in random order, those its lane's arrows allow first.)
      for (let i = ways.length - 1; i > 1; i--) {
        const j = 1 + Math.floor(Math.random() * i);
        [ways[i], ways[j]] = [ways[j], ways[i]];
      }
      const ap = this.keepsLanes(a) ? this.turns!.approach(last.leg) : null, lanes = this.laneSet(a, last.leg.edge);
      if (ap && ap.offsets.length === lanes.length) {
        const mask = ap.masks[nearest(lanes, last.exit)];
        const rest = ways.slice(1);
        ways.splice(1, rest.length, ...rest.filter((w) => w.move & mask), ...rest.filter((w) => !(w.move & mask)));
      }
      // The ways into a dead end, then those back the way it came, last (ISSUES V45).
      const before = a.legs.slice(0, -1).map((l) => l.leg);
      const worse = ways.map((w) => (this.backWay(a, before, last.leg, w) ? 2 : this.deadFor(a, w.legs[w.legs.length - 1]) || this.outFor(a, w.legs[w.legs.length - 1]) ? 1 : 0));
      ways.forEach((w, i) => rank.set(w, worse[i]));
      const order = ways.map((w, i) => ({ w, k: worse[i] * ways.length + i })).sort((p, q) => p.k - q.k).map((o) => o.w);
      ways.splice(0, ways.length, ...order);
    }
    type Pick = { plan: Planned; curve: number[]; back?: number; through?: number[] };
    let pick: Pick | null = null, fallback: Pick | null = null, fallbackRank = 0;
    let room: number | undefined;
    for (const w of ways) {
      // (No worse a way than the bus's sweeping one: that one, then.)
      if (fallback && (rank.get(w) ?? 0) > fallbackRank) break;
      const leg = w.legs[0];
      // Across a signalled crossroads' short inner edges, or a dual carriageway's middle gap and on from its far end
      // (medianLink, a way on from there at random): one turn into the leg out of it, where one clears (R92).
      if (!isCycle(a.type)) {
        const across = w.legs.length > 1 ? [w] : this.medianLink(leg.edge) && this.graph.isJunction(this.graph.endNode(leg)) ? this.acrossMedian(a, last.leg, leg) : [];
        for (const v of across) {
          room ??= this.backRoom(a.path, last.d1, a.d + a.spec.hl + 1);
          const out = v.legs[v.legs.length - 1];
          const got = this.acrossShape(a.spec, a.cls, last, v, this.entryLane(a, last, out, v.move), room);
          if (got && !a.stops.some((st) => st.d > last.d1 - got.back - a.spec.hl - 3) && this.curveClear(a, last, got.plan, got.pts)) {
            pick = { plan: got.plan, curve: got.pts, back: got.back, through: got.through };
            break;
          }
        }
        if (pick) break;
      }
      const lanes = this.laneSet(a, leg.edge);
      const first = this.entryLane(a, last, leg, w.move);
      // The lane it comes out in first, then the others.
      for (const offset of [first, ...lanes.filter((o) => o !== first)]) {
        const plan: Planned = { leg, offset, exit: offset, c0: 0, c1: 0, from: 0, limit: this.limitOf(a.cls, leg.edge), d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
        if (w.legs.length > 1) plan.ahead = { legs: w.legs.slice(1), move: w.move };
        plan.from = this.entryAt(last, plan);
        const entry = plan.from;
        if (!isCycle(a.type)) plan.from = this.roomyEntry(last, plan);
        // A car's or bus's turn as round as its body clears (turnShape), where its arc can still begin that far back.
        room ??= this.backRoom(a.path, last.d1, a.d + a.spec.hl + 1);
        const shape = isCycle(a.type) ? null : this.turnShape(a.spec, a.cls, last, plan, entry, room);
        const back = shape && !a.stops.some((st) => st.d > last.d1 - shape.back - a.spec.hl - 3) ? shape.back : -1;
        if (back >= 0) plan.from = shape!.from;
        const curve = back >= 0 ? shape!.pts : this.curve(last, plan, false, !isCycle(a.type));
        if (!this.curveClear(a, last, plan, curve)) continue;
        // A bus whose turn has no round shape and whose old arc runs its body over a pavement takes another way if
        // there is one (R90: 108 bus turns swept a kerb); this one only if none.
        if (a.cls === VehicleType.Bus && back < 0 && !this.busArcClear(a.spec, last, plan, curve)) {
          if (!fallback) { fallback = { plan, curve, back: 0 }; fallbackRank = rank.get(w) ?? 0; }
          continue;
        }
        pick = { plan, curve, back: Math.max(0, back) };
        break;
      }
      if (pick) break;
    }
    pick ??= fallback;
    // At a moat bridge's end: over the bridge, on along the streets past it (ISSUES V45).
    if (!pick && (this.graph.bridgeEnds.has(node) || this.crossEnd(node)) && this.overBridge(a, last, node)) return true;
    if (!pick && this.exitNode(node)) {
      // A way out of town: on out of it (over the bridge, if any, then straight on), gone once past the end and
      // out of sight (ISSUES V45).
      this.graph.point(last.leg, last.leg.edge.line.length - this.cut(node, last.leg.edge.line.length), last.exit, tmp);
      let x = tmp[0], y = tmp[1], dx = endX, dy = endY;
      const way = this.bridgeFrom(node);
      if (way) {
        const side = this.rightOf(last.leg), p = way.pts;
        for (let i = 2; i < p.length; i += 2) {
          const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) || 1;
          dx = (p[i] - p[i - 2]) / l; dy = (p[i + 1] - p[i - 1]) / l;
          x = p[i] + side * dy * last.exit; y = p[i + 1] - side * dx * last.exit;
          a.path.push(x, y);
        }
      }
      a.outFrom = a.path.length;
      for (let s = OUT_STEP; s <= OUT_RUN; s += OUT_STEP) a.path.push(x + dx * s, y + dy * s);
      return false;
    }
    // A motor vehicle at a dead end stops there, at the kerb (layLeg): no turning round on the spot (ISSUES V45).
    if (!pick && !isCycle(a.type)) return false;
    if (!pick) {
      // A bike or e-bike at a dead end: turns round where the player might see, once a ride (not up and down a lane
      // end to end: ISSUES V45), at a walking pace; stops at the end otherwise, gone once out of sight.
      const e = last.leg.edge;
      const back: Leg = { edge: e, dir: (-last.leg.dir) as 1 | -1 };
      const near = Math.hypot(a.x - this.player.x, a.y - this.player.y) < 120;
      if (!near || a.backs > 0 || (e.oneway && e.oneway !== back.dir)) return false;
      a.backs++;
      const lanes = this.laneSet(a, e);
      const plan: Planned = { leg: back, offset: lanes[0], exit: lanes[0], c0: 0, c1: 0, from: 0, limit: this.limitOf(a.cls, e), d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
      const curve = this.curve(last, plan, true);
      if (!this.curveClear(a, last, plan, curve)) return false;
      pick = { plan, curve };
    }
    // The curve through the node (its arc begun `back` m before the lane's end: the lane cut there).
    if (pick.back) {
      a.path.cut(last.d1 - pick.back);
      a.path.push(pick.curve[0], pick.curve[1]);
      last.d1 = a.path.length;
      last.back = pick.back;
    }
    for (let i = 2; i < pick.curve.length; i += 2) a.path.push(pick.curve[i], pick.curve[i + 1]);
    last.d2 = a.path.length;
    last.curve = pick.curve;
    if (this.isJunction(node)) last.junction = node;
    if (pick.through) last.through = pick.through;
    // Slow for the turn: sharper turns, lower speed, and no faster than its radius allows (TURN_ACCEL across).
    this.graph.point(pick.plan.leg, 0, 0, tmp2);
    const cos = endX * tmp2[2] + endY * tmp2[3], round = radiusOf(pick.curve);
    last.curveSpeed = Math.min(last.limit, pick.plan.limit, cos < -0.7 ? BACK_SPEED : 3 + 9 * Math.max(0, cos) ** 2, Math.max(TURN_SLOWEST, Math.sqrt(TURN_ACCEL * round)));
    const L = pick.plan.leg.edge.line.length, from = pick.plan.from > 0 ? pick.plan.from : this.cut(node, L);
    // Inside a junction the lane is kept for the way already chosen; past it, the next way is chosen now.
    if (!pick.plan.ahead) this.layLeg(a, pick.plan, from);
    this.appendLane(a, pick.plan, from);
    a.legs.push(pick.plan);
    return true;
  }

  /** Whether a street left out for crossing the town's edge goes on from a node (RoadGraph.crossWays: 人民桥). */
  private crossEnd(node: number): boolean {
    return this.graph.crossWays.some((c) => c.a === node || c.b === node);
  }

  /** A moat bridge's way, or a street's over the town's edge, going off from a node (RoadGraph.bridgeWays, crossWays), its points in the way traffic goes, and the node at its far end (-1: none). */
  private bridgeFrom(node: number): { pts: number[]; far: number } | null {
    for (const b of [...this.graph.bridgeWays, ...this.graph.crossWays]) {
      if (b.a === node && b.oneway !== -1) return { pts: b.pts, far: b.b };
      if (b.b === node && b.oneway !== 1) {
        const pts: number[] = [];
        for (let i = b.pts.length - 2; i >= 0; i -= 2) pts.push(b.pts[i], b.pts[i + 1]);
        return { pts, far: b.a };
      }
    }
    return null;
  }

  /** Which way of a leg's (dx, dy) its offsets go: the right of travel is side * (dy, -dx). */
  private rightOf(leg: Leg): 1 | -1 {
    this.graph.point(leg, 0, 0, tmp2);
    const x0 = tmp2[0], y0 = tmp2[1], tx = tmp2[2], ty = tmp2[3];
    this.graph.point(leg, 0, 1, tmp2);
    return (tmp2[0] - x0) * ty - (tmp2[1] - y0) * tx >= 0 ? 1 : -1;
  }

  /**
   * A car (or anything else) at the end of a street that a moat bridge goes on from, the bridge not being an edge:
   * over it in its lane and on along the street most nearly straight ahead at the far end, as at any other node,
   * rather than driving on out over it to nowhere: such a run from the far bank came into town and stopped in the
   * lane at its end, in view (干将东路 848.9,4.8), or vanished halfway down the street (干将西路; ISSUES V45).
   */
  private overBridge(a: Agent, last: Planned, node: number): boolean {
    const way = this.bridgeFrom(node);
    if (!way || way.far < 0) return false;
    const p = way.pts, n = p.length / 2;
    const l = Math.hypot(p[2 * n - 2] - p[2 * n - 4], p[2 * n - 1] - p[2 * n - 3]) || 1;
    const fx = (p[2 * n - 2] - p[2 * n - 4]) / l, fy = (p[2 * n - 1] - p[2 * n - 3]) / l;
    let on: Leg | null = null, best = 0.3;
    for (const id of this.graph.nodes[way.far].edges) {
      const e = this.graph.edges[id];
      if (e.a === e.b || !this.canDrive(a.cls, e, a.spec.hw)) continue;
      const dir: 1 | -1 = e.a === way.far ? 1 : -1;
      if (e.oneway && e.oneway !== dir) continue;
      const leg: Leg = { edge: e, dir };
      if (this.deadFor(a, leg)) continue;
      this.graph.point(leg, 0, 0, tmp2);
      const cos = fx * tmp2[2] + fy * tmp2[3];
      if (cos > best) { best = cos; on = leg; }
    }
    if (!on) return false;
    const lanes = this.laneSet(a, on.edge), offset = lanes[nearest(lanes, last.exit)];
    const plan: Planned = { leg: on, offset, exit: offset, c0: 0, c1: 0, from: 0, limit: this.limitOf(a.cls, on.edge), d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
    // Along the bridge in its lane, moving over to the one it goes on in.
    const side = this.rightOf(last.leg), curve: number[] = [];
    let total = 0;
    for (let i = 2; i < p.length; i += 2) total += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    let at = 0;
    for (let i = 2; i < p.length; i += 2) {
      const s = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) || 1;
      at += s;
      const dx = (p[i] - p[i - 2]) / s, dy = (p[i + 1] - p[i - 1]) / s, o = last.exit + (offset - last.exit) * (at / (total || 1));
      curve.push(p[i] + side * dy * o, p[i + 1] - side * dx * o);
    }
    for (let i = 0; i < curve.length; i += 2) a.path.push(curve[i], curve[i + 1]);
    last.d2 = a.path.length;
    last.curve = curve;
    last.curveSpeed = Math.min(last.limit, plan.limit);
    const from = this.cut(way.far, on.edge.line.length);
    this.layLeg(a, plan, from);
    this.appendLane(a, plan, from);
    a.legs.push(plan);
    return true;
  }

  private plan(a: Agent): void {
    while (!a.ending && a.path.length < a.d + HORIZON) {
      if (!this.planNext(a)) a.ending = true;
    }
    // Forget legs well behind.
    while (a.legs.length > 1 && a.legs[0].d2 < a.d - 30) a.legs.shift();
    a.path.trim(a.d - a.spec.hl, 12);
  }

  // ---------- spawning ----------

  private refreshCandidates(): void {
    const lists: { edge: GraphEdge; from: number; to: number; weight: number }[][] = [[], [], [], [], [], []];
    this.graph.forEachNear(this.player.x, this.player.y, SPAWN_RADIUS, (edge, s, d) => {
      if (edge.line.length < 6) return;
      const half = Math.sqrt(Math.max(0, SPAWN_RADIUS * SPAWN_RADIUS - d * d));
      const from = Math.max(0, s - half), to = Math.min(edge.line.length, s + half);
      // Main roads carry most of the cars, the wide ones the most, and the stretches near the player most of all (the
      // same number of cars, put where the camera is: ISSUES B97; before, 38 cars spread evenly over the 260 m circle
      // left 干将东路 empty for 100 m ahead); e-bikes favour the smaller streets.
      const near = d < 120 ? 2.5 : d < 200 ? 1 : 0.4;
      // (In 平江路's quarter only now and then: B129, the user, 11-06.)
      if (edge.k <= RoadClass.Minor && edge.w >= 4.5 && !edge.gated) lists[VehicleType.Car].push({ edge, from, to, weight: (to - from) * [3, 2, 1][edge.k] * (edge.k === RoadClass.Major ? Math.max(1, edge.w / 7) : 1) * near * (edge.fewCars ? 0.15 : 1) });
      if (edge.k <= RoadClass.Pedestrian && !edge.elevated) {
        lists[VehicleType.Ebike].push({ edge, from, to, weight: (to - from) * [1.2, 2, 1.5, 1.2][edge.k] });
        lists[VehicleType.Bike].push({ edge, from, to, weight: (to - from) * [1, 1.5, 1.5, 1.5][edge.k] });
      }
      if (this.allows(VehicleType.Bus, edge)) lists[VehicleType.Bus].push({ edge, from, to, weight: to - from });
      if (this.allows(WALK, edge)) lists[WALK].push({ edge, from, to, weight: to - from });
      if (this.allows(SLOW, edge)) lists[SLOW].push({ edge, from, to, weight: (to - from) * [1.2, 2, 2, 1.5][edge.k] });
    });
    this.candidates = lists;
  }

  private visible(x: number, y: number, z = 0): boolean {
    return this.frustum.containsPoint(this.p.set(x, z + 1, -y));
  }

  /** Tries once to add a vehicle of the given type somewhere on the streets around the player. */
  private trySpawn(type: VehicleType, anywhere: boolean): void {
    // A car's model first: the slow ones go where the e-bikes go, the sightseeing carts down the pedestrian streets.
    const model = type === VehicleType.Car ? trafficModel(looks()) : 0;
    const cls = laneClass(type, model);
    // An e-bike's kind (cycles.ts): mostly the seated ones; in the evening a few kick and balance scooters.
    let variant = 0;
    if (type === VehicleType.Ebike) {
      if (looks() < 0.035 + 0.08 * NIGHT.value) variant = looks() < 0.6 ? 3 : 4;
      else {
        const ks = CYCLES[VehicleType.Ebike];
        let r = looks() * ks.reduce((t, k) => t + k.weight, 0);
        variant = ks.findIndex((k) => (r -= k.weight) < 0);
        if (variant < 0) variant = 0;
      }
    }
    const kind = isCycle(type) ? cycleKind(type, variant) : null;
    const spec = type === VehicleType.Car ? carSpec(model) : variant ? { ...SPEC[type], hw: kind!.hw, hl: kind!.hl, circles: [-kind!.hl * 0.5, kind!.hl * 0.5], radius: Math.max(0.22, kind!.hw) } : SPEC[type];
    const list = this.candidates[cls];
    if (!list.length) return;
    let total = 0;
    for (const c of list) total += c.weight;
    let r = Math.random() * total;
    let pick = list[0];
    for (const c of list) {
      r -= c.weight;
      if (r <= 0) { pick = c; break; }
    }
    const edge = pick.edge;
    if (!this.canDrive(cls, edge, spec.hw)) return;
    let dir: 1 | -1 = edge.oneway ? edge.oneway : Math.random() < 0.5 ? 1 : -1;
    // Not set going into a dead end (ISSUES V45): the other way along, or (a cul-de-sac's own legs) not here at all.
    const who = { type, cls, spec };
    if (this.deadFor(who, { edge, dir })) {
      if (edge.oneway || this.deadFor(who, { edge, dir: (-dir) as 1 | -1 })) return;
      dir = (-dir) as 1 | -1;
    }
    const leg: Leg = { edge, dir };
    const L = edge.line.length;
    const t0 = this.cut(this.startNode(leg), L), t1 = L - this.cut(this.graph.endNode(leg), L);
    if (t1 - t0 < 3) return;
    const s = pick.from + Math.random() * (pick.to - pick.from);
    const t = Math.min(Math.max(dir > 0 ? s : L - s, t0 + 1), t1 - 1);
    const lanes = this.lanes(cls, edge);
    const offset = lanes[Math.floor(Math.random() * lanes.length)];
    this.graph.point(leg, t, offset, tmp);
    const x = tmp[0], y = tmp[1];
    const z = this.terrain.heightAt(x, y, edge.elevated ? this.terrain.offStreetRef(x, y) : 0);
    const dist = Math.hypot(x - this.player.x, y - this.player.y);
    if (dist > SPAWN_RADIUS || dist < (anywhere ? 25 : MIN_SPAWN)) return;
    if (!anywhere && dist < VISIBLE_SPAWN && this.visible(x, y, z)) return;
    const spacing = type === VehicleType.Bus ? 22 : type === VehicleType.Car ? 12 : 6;
    for (const o of this.agents) if (Math.hypot(o.x - x, o.y - y) < spacing && Math.abs(o.z - z) < LEVEL_GAP) return;
    let parked = false;
    this.fleet.near(x, y, 4, (v) => {
      if (Math.hypot(v.x - x, v.y - y) < 3.5 && Math.abs(v.z - z) < LEVEL_GAP) parked = true;
    });
    if (parked) return;
    // Not on top of a stone ball or a post.
    const near = this.statics.get(staticCell(x, y));
    for (let i = 0; near && i < near.length; i += 3) if (Math.hypot(near[i] - x, near[i + 1] - y) < spec.hl + near[i + 2] + 0.5) return;
    // A pedicab only about the sights.
    if (type === VehicleType.Car && CARS[model].scenic && !this.sights.some((p) => Math.hypot(p.x - x, p.y - y) < SIGHT_RADIUS)) return;
    // A town bicycle about the sights, now and then, in place of a shared one.
    if (type === VehicleType.Bike && looks() < 0.5 && this.sights.some((p) => Math.hypot(p.x - x, p.y - y) < SIGHT_RADIUS)) variant = 1;
    this.enlist(type, model, variant, kind, cls, spec, leg, t, offset, x, y, z);
  }

  /**
   * For the checks (checks.ts car-turns): a plain car put on `leg` at t along it, in the lane nearest the kerb, under
   * way, its route on chosen as any car's is. Its id, or null if no car may drive there.
   */
  placeCar(leg: Leg, t: number): number | null {
    const model = CARS.findIndex((c) => !c.lane && !c.scenic && !c.beacons && !c.extra);
    const cls = laneClass(VehicleType.Car, model), spec = carSpec(model);
    if (!this.canDrive(cls, leg.edge, spec.hw)) return null;
    const offset = Math.max(...this.lanes(cls, leg.edge));
    this.graph.point(leg, t, offset, tmp);
    const z = this.terrain.heightAt(tmp[0], tmp[1]);
    this.enlist(VehicleType.Car, model, 0, null, cls, spec, leg, t, offset, tmp[0], tmp[1], z);
    return this.agents[this.agents.length - 1].id;
  }

  /**
   * For the checks: the legs a car (or a bus) can drive that end in a dead end, no way on and no way out of town
   * (deadLeg's own seeds), as [edge id, dir] pairs.
   */
  deadEnds(type: VehicleType = VehicleType.Car): [number, 1 | -1][] {
    const cls = type, hw = type === VehicleType.Bus ? SPEC[VehicleType.Bus].hw : carSpec(CARS.findIndex((c) => !c.lane)).hw;
    const out: [number, 1 | -1][] = [];
    for (const e of this.graph.edges) {
      if (e.a === e.b || e.elevated || !this.canDrive(cls, e, hw)) continue;
      for (const dir of [1, -1] as const) {
        if (e.oneway && e.oneway !== dir) continue;
        const leg: Leg = { edge: e, dir };
        if (!this.exitNode(this.graph.endNode(leg)) && !this.routesOf(cls, hw, leg, true).length) out.push([e.id, dir]);
      }
    }
    return out;
  }

  /**
   * Someone setting off on a bike from (x, y) off the street (a public bike taken from its dock by someone in the
   * crowd, ISSUES V39): onto the kerb lane of the nearest street it may use, going the way (dx, dy) (or the one
   * way), out from where they are to the lane a few metres on. False if there's no street to hand or no room.
   */
  launch(type: VehicleType, x: number, y: number, z: number, dx: number, dy: number, color: THREE.Color, rider: Look): boolean {
    const cls = laneClass(type, 0), spec = SPEC[type];
    let best: { e: GraphEdge; s: number; d: number } | null = null;
    this.graph.forEachNear(x, y, 15, (e: GraphEdge, s: number, d: number) => {
      if (!e.elevated && this.canDrive(cls, e, spec.hw) && (!best || d < best.d)) best = { e, s, d };
    });
    if (!best) return false;
    const { e, s } = best as { e: GraphEdge; s: number };
    this.graph.point({ edge: e, dir: 1 }, s, 0, tmp);
    const dir: 1 | -1 = e.oneway ? e.oneway : tmp[2] * dx + tmp[3] * dy >= 0 ? 1 : -1;
    const leg: Leg = { edge: e, dir }, L = e.line.length;
    const t0 = this.cut(this.startNode(leg), L), t1 = L - this.cut(this.graph.endNode(leg), L);
    const t = (dir > 0 ? s : L - s) + 5;
    if (t < t0 + 1 || t > t1 - 1) return false;
    // The lane nearest the kerb (offsets are to the right of travel).
    const offset = Math.max(...this.lanes(cls, e));
    for (const o of this.agents) if (Math.hypot(o.x - x, o.y - y) < 4 && Math.abs(o.z - z) < LEVEL_GAP) return false;
    this.enlist(type, 0, 0, isCycle(type) ? cycleKind(type, 0) : null, cls, spec, leg, t, offset, x, y, z, color, { ...rider, coat: true }, true);
    return true;
  }

  /**
   * A new vehicle in traffic on `leg` at t, `offset` across: its looks, who rides it, its route on (`kind`: the cycle
   * kind its pace goes by). `from`: it starts at (x, y) off the lane and sets off from a standstill (launch); otherwise
   * it is on the lane, under way.
   */
  private enlist(type: VehicleType, model: number, variant: number, kind: CycleKind | null, cls: number, spec: Spec, leg: Leg, t: number, offset: number, x: number, y: number, z: number, color?: THREE.Color, rider?: Look, from = false): void {
    const edge = leg.edge;
    const colors = type === VehicleType.Car ? CARS[model].colors.map((c) => new THREE.Color(c)) : variant ? cycleKind(type, variant).colors.map((c) => new THREE.Color(c)) : BODY_COLORS[type];
    const green = type === VehicleType.Car && isGreen(model, looks());
    const plate = Math.floor(looks() * 251);
    const passengers = type === VehicleType.Car ? passengersOf(model) : [];
    // A taxi with a fare: hired (its roof sign shows an advert).
    const traits = type === VehicleType.Car ? carTraits(model, looks, green) | (passengers.some((p) => p.seat === 1) && (CARS[model].extra === 'taxi') ? 1 << 14 : 0) : Math.floor(looks() * 8);
    const sirens = type === VehicleType.Car && !!CARS[model].beacons && looks() < 0.4;
    const a: Agent = {
      id: this.nextId++, type, model, variant, green, plate, traits, passengers, sirens, cls, spec, color: color ?? colors[Math.floor(Math.random() * colors.length)],
      driver: type === VehicleType.Car ? driverLook(model) : null,
      lamps: new THREE.Vector4(0.5, 0, 0, plate * 4 + (green ? 1 : 0)), lastSpeed: 0, signal: looks() * 0.3,
      // Delivery riders and the rest on e-bikes; anyone off the street on a shared bike.
      // (In the rain they ride in raincoats, ISSUES B81.)
      rider: rider ?? (type === VehicleType.Ebike ? { ...(stood(type, variant) ? scooterRider() : { ...randomLook(Math.random, 'rider'), helmet: Math.random() < 0.85 }), coat: true } : type === VehicleType.Bike ? { ...cyclist(), coat: true } : null),
      path: new Path(), legs: [], d: 0, speed: 0, pace: 0.85 + Math.random() * 0.25,
      x, y, z, heading: 0, lean: 0, bias: 0, targetBias: 0, biasV: 0, acc: 0, wait: 0, red: false, blocker: 0, ending: false, outFrom: Infinity, backs: 0, held: [],
      kx: 0, ky: 0, kvx: 0, kvy: 0, yaw: 0, spin: 0, stunned: 0, ghost: 0, steer: 0,
      route: ROUTES[Math.floor(Math.random() * ROUTES.length)], letIn: 0, stops: [], dwell: 0, pulling: false, doors: 0, doorsOpen: 0, sway: newSway(type === VehicleType.Car ? wheelSpots(type, model) : variant ? cycleKind(type, variant).wheels : undefined, type === VehicleType.Car ? springsOf(model) : undefined),
      dent: new THREE.Vector4(0, 0, 0, 0), health: 1, out: false, jolt: 0, hitX: 0, hitY: 0, owed: 0, load: Load.None, loadColor: null,
    };
    // On the rack (ISSUES V42): a delivery rider's box; on the others a top case now and then, or a carton.
    if (isCycle(type) && a.rider) {
      const k = cycleKind(type, variant), boxed = BOX_COLORS[a.rider.type];
      if (k.rack && boxed) { a.load = Load.Delivery; a.loadColor = boxed; }
      else {
        const [load, c] = pickLoad(k, looks, true);
        if (load) { a.load = load; a.loadColor = new THREE.Color(c!); }
      }
    }
    if (type === VehicleType.Bus) dressBus(a, ROUTES.indexOf(a.route));
    const plan: Planned = { leg, offset, exit: offset, c0: 0, c1: 0, from: t, limit: this.limitOf(cls, edge), d0: 0, d1: 0, d2: 0, junction: -1, curve: [], curveSpeed: 0 };
    a.path.clear(0);
    // (Setting off from the pavement: out to the lane first.)
    if (from) a.path.push(x, y);
    this.layLeg(a, plan, t);
    this.appendLane(a, plan, t);
    a.legs.push(plan);
    this.plan(a);
    if (kind) a.pace *= kind.pace;
    a.speed = from ? 0 : plan.limit * a.pace * 0.6;
    this.pose(a, 0);
    this.agents.push(a);
  }

  /** Clears all traffic (after a teleport) so it refills around the new spot. */
  reset(): void {
    for (const a of this.agents) this.releaseAll(a);
    this.agents.length = 0;
    this.wrecks.length = 0;
    this.candidateTimer = 0;
  }

  // ---------- intersections ----------

  private releaseAll(a: Agent): void {
    for (const h of a.held) {
      const list = this.holds.get(h.node);
      if (!list) continue;
      const i = list.findIndex((x) => x.agent === a);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) this.holds.delete(h.node);
    }
    a.held.length = 0;
  }

  /**
   * Asks to enter the intersection at the end of `p`, together with any
   * intersection right after it with no room to stop in between (the halves
   * of a dual carriageway crossing). Refused while a crossing movement holds
   * one of them, or while the way out is backed up, so queues never block
   * the box. `force` breaks a long wait.
   */
  private request(a: Agent, p: Planned, force: boolean): boolean {
    const chain = [p];
    for (let i = a.legs.indexOf(p) + 1; i < a.legs.length; i++) {
      const n = a.legs[i];
      if (n.junction < 0 || n.d1 - n.d0 > a.spec.hl * 2 + a.spec.gap + 2) break;
      chain.push(n);
    }
    const mine = (c: Planned) => a.held.some((h) => h.node === c.junction);
    if (!force) for (const c of chain) if (!mine(c) && this.conflicts(a, c)) return false;
    if (a.wait < 12 && !this.exitClear(a, chain[chain.length - 1])) return false;
    for (const c of chain) {
      if (mine(c)) continue;
      const next = a.legs[a.legs.indexOf(c) + 1];
      // (A turn across several nodes as one, acrossShape: held at each of them, R92.)
      for (const node of [c.junction, ...(c.through ?? [])]) {
        const list = this.holds.get(node) ?? [];
        list.push({ agent: a, curve: c.curve, from: c.leg.edge.id * c.leg.dir, to: next ? next.leg.edge.id * next.leg.dir : 0 });
        this.holds.set(node, list);
        a.held.push({ node, release: c.d2 + a.spec.hl + 1 });
      }
    }
    return true;
  }

  /** Whether the light at the end of `p`, if any, says stop at the line. */
  private mustStop(a: Agent, p: Planned, gap: number): boolean {
    const light = this.signals?.lightFor(p.leg) ?? Light.None;
    if (light === Light.None || light === Light.Green) return false;
    // Too close to stop in time (on yellow comfortably, on red at all): carry on through.
    if (a.speed > 1 && gap < (a.speed * a.speed) / (2 * (light === Light.Yellow ? 3.5 : 6))) return false;
    // Right turns may go on red, yielding through the usual reservation.
    return !(light === Light.Red && this.turnsRight(a, p));
  }

  /** True if the route turns right at the end of `p`. */
  private turnsRight(a: Agent, p: Planned): boolean {
    const next = a.legs[a.legs.indexOf(p) + 1];
    if (!next) return false;
    this.graph.point(p.leg, p.leg.edge.line.length, 0, tmp);
    const ex = tmp[2], ey = tmp[3];
    this.graph.point(next.leg, 0, 0, tmp);
    return ex * tmp[3] - ey * tmp[2] < -0.5;
  }

  /** Whether another holder's movement through this intersection crosses ours. */
  private conflicts(a: Agent, p: Planned): boolean {
    const next = a.legs[a.legs.indexOf(p) + 1];
    const from = p.leg.edge.id * p.leg.dir, to = next ? next.leg.edge.id * next.leg.dir : 0;
    for (const node of [p.junction, ...(p.through ?? [])]) for (const h of this.holds.get(node) ?? []) {
      if (h.agent === a || (h.from === from && h.to === to)) continue; // same movement: just follow
      if (curveDistance(p.curve, h.curve) < a.spec.hw + h.agent.spec.hw + 0.6) return true;
    }
    return false;
  }

  /** True if there's room to get through the curve at the end of `p` and clear it without stopping. */
  private exitClear(a: Agent, p: Planned): boolean {
    const end = Math.min(a.path.length, p.d2 + a.spec.hl * 2 + a.spec.gap + 1);
    for (let d = p.d1; d <= end; d += 1.5) {
      a.path.sample(d, tmp);
      for (const o of this.agents) {
        if (o === a || o.speed > 2 || Math.abs(o.x - tmp[0]) > 4 || Math.abs(o.y - tmp[1]) > 4 || Math.abs(o.z - a.z) > LEVEL_GAP) continue;
        const ox = Math.sin(o.heading), oy = -Math.cos(o.heading);
        for (const c of o.spec.circles) {
          if (Math.hypot(o.x + ox * c - tmp[0], o.y + oy * c - tmp[1]) < a.spec.hw + o.spec.radius + 0.1) return false;
        }
      }
    }
    return true;
  }

  /** Follows who-waits-for-whom from `a`; true if it loops back and `a` has the lowest id in the loop. */
  private inGridlock(a: Agent, byId: Map<number, Agent>): boolean {
    let cur = a;
    for (let i = 0; i < 12; i++) {
      const b = byId.get(cur.blocker);
      if (!b || b.wait < 2) return false;
      if (b === a) return true;
      if (b.id < a.id) return false;
      cur = b;
    }
    return false;
  }

  // ---------- driving ----------

  /** Collects obstacle circles near an agent into this.obs: [x, y, r, speed, id, static] per obstacle. */
  private gather(a: Agent, reach: number): void {
    const obs = this.obs;
    obs.length = 0;
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
    const cx = a.x + fx * reach * 0.5, cy = a.y + fy * reach * 0.5, r = reach * 0.5 + 6;
    for (const o of this.agents) {
      if (o === a || Math.abs(o.x - cx) > r || Math.abs(o.y - cy) > r || Math.abs(o.z - a.z) > LEVEL_GAP) continue;
      const ox = Math.sin(o.heading), oy = -Math.cos(o.heading);
      if (a.ghost > 0 || (o.blocker === a.id && a.id < o.id)) continue;
      // Oncoming traffic only matters when it's squarely in our lane: it passes close by on
      // narrow streets and closely drawn dual carriageways.
      const or = ox * fx + oy * fy < -0.5 ? o.spec.radius - 0.6 : o.spec.radius;
      // Stopped for good (shoved in a crash, or a bus at its stop) rather than queueing: worth going round.
      const still = o.stunned > 0 || o.dwell > 0 || o.kvx !== 0 || o.kvy !== 0 ? 1 : 0;
      for (const c of o.spec.circles) obs.push(o.x + ox * c, o.y + oy * c, or, o.speed, o.id, still);
    }
    for (const w of this.walkers) {
      if (Math.abs(w.x - cx) > r || Math.abs(w.y - cy) > r || Math.abs(w.z - a.z) > LEVEL_GAP) continue;
      obs.push(w.x, w.y, 0.35, w.speed, -2, w.speed < 0.6 ? 1 : 0);
    }
    // Knocked-over scooters and their riders are in the way until they're gone.
    for (const w of this.wrecks) {
      if (Math.abs(w.z - a.z) > LEVEL_GAP) continue;
      if (Math.abs(w.x - cx) < r && Math.abs(w.y - cy) < r) obs.push(w.x, w.y, 0.8, 0, -3, 1);
      if (w.rider && Math.abs(w.rx - cx) < r && Math.abs(w.ry - cy) < r) obs.push(w.rx, w.ry, 0.4, 0, -2, 1);
    }
    if (this.statics.size && a.z < LEVEL_GAP) {
      for (let gx = Math.floor((cx - r) / STATIC_CELL); gx <= Math.floor((cx + r) / STATIC_CELL); gx++) {
        for (let gy = Math.floor((cy - r) / STATIC_CELL); gy <= Math.floor((cy + r) / STATIC_CELL); gy++) {
          const list = this.statics.get((gx + 4096) * 8192 + gy + 4096);
          if (!list) continue;
          for (let i = 0; i < list.length; i += 3) {
            if (Math.abs(list[i] - cx) < r && Math.abs(list[i + 1] - cy) < r) obs.push(list[i], list[i + 1], list[i + 2], 0, -4, 1);
          }
        }
      }
    }
    const p = this.player;
    if (!p.vehicle && !p.riding && Math.abs(p.x - cx) < r && Math.abs(p.y - cy) < r && Math.abs(p.z - a.z) < LEVEL_GAP) obs.push(p.x, p.y, 0.4, p.speed, -1, p.speed < 0.3 ? 1 : 0);
    this.fleet.near(cx, cy, r, (v) => {
      if (Math.abs(v.z - a.z) > LEVEL_GAP || (a.ghost > 0 && v !== p.vehicle)) return;
      const [hw, hl] = sizeOf(v);
      const vx = Math.sin(v.heading), vy = -Math.cos(v.heading);
      const moving = v === p.vehicle && Math.abs(p.speed) > 0.3;
      // Discs along its length out to its ends: a car's three; anything else as many as its length takes (a parked bike's
      // two at ±0.18 m left its ends, 0.45 m each, unseen, and a car came by through one at 7 m/s, (598.6,-338.7), R89).
      if (v.type === VehicleType.Car) for (const c of [-1.45, 0, 1.45]) obs.push(v.x + vx * c * (hl / 2.25), v.y + vy * c * (hl / 2.25), hw + 0.03, moving ? Math.abs(p.speed) : 0, v === p.vehicle ? -1 : -3, moving ? 0 : 1);
      else {
        const n = Math.max(2, Math.ceil(hl / hw)), reach = Math.max(0, hl - hw);
        for (let i = 0; i < n; i++) {
          const c = -reach + (2 * reach * i) / (n - 1);
          obs.push(v.x + vx * c, v.y + vy * c, hw + 0.03, moving ? Math.abs(p.speed) : 0, v === p.vehicle ? -1 : -3, moving ? 0 : 1);
        }
      }
    });
  }

  /**
   * First obstacle along the agent's path (offset sideways by `bias`), as
   * distance from its nose; also reports what it hit and how far to the side.
   * `from` < 0 starts the search that far back from the nose, alongside the body.
   */
  private probe(a: Agent, bias: number, reach: number, hit: Hit, walkers = true, from = 0): void {
    const obs = this.obs;
    hit.dist = Infinity;
    if (!obs.length) return;
    const step = a.type === VehicleType.Car ? 1.2 : 0.8;
    const lim = a.spec.hw + 0.15;
    // The points along the path first, then only the obstacles near enough to any of them, by squared
    // distances: the same answer as trying every obstacle at every point, in a fraction of the time (ISSUES F16).
    const pts = this.probePts;
    let n = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let s = from; s <= reach && n < pts.length; s += step) {
      a.path.sample(a.d + a.spec.hl + s, tmp);
      const rx = tmp[3], ry = -tmp[2];
      const px = tmp[0] + rx * bias, py = tmp[1] + ry * bias;
      pts[n] = s; pts[n + 1] = px; pts[n + 2] = py; pts[n + 3] = tmp[2]; pts[n + 4] = tmp[3];
      n += 5;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const near = this.probeNear;
    near.length = 0;
    for (let i = 0; i < obs.length; i += 6) {
      if (!walkers && obs[i + 4] === -2) continue;
      const m = lim + obs[i + 2];
      if (obs[i] < minX - m || obs[i] > maxX + m || obs[i + 1] < minY - m || obs[i + 1] > maxY + m) continue;
      near.push(i);
    }
    if (!near.length) return;
    for (let j = 0; j < n; j += 5) {
      const s = pts[j], px = pts[j + 1], py = pts[j + 2], tx = pts[j + 3], ty = pts[j + 4];
      for (let k = 0; k < near.length; k++) {
        const i = near[k];
        const dx = obs[i] - px, dy = obs[i + 1] - py, m = lim + obs[i + 2];
        if (dx * dx + dy * dy < m * m) {
          // At the nose, only what's in front counts; things alongside get brushed past.
          if (s === from && from === 0 && dx * tx + dy * ty < -0.2) continue;
          hit.dist = s;
          hit.id = obs[i + 4];
          hit.speed = obs[i + 3];
          hit.still = obs[i + 5] === 1;
          hit.lat = dx * ty - dy * tx;
          hit.r = obs[i + 2];
          return;
        }
      }
    }
  }

  /** probe's points along the path (s, x, y, tangent) and the obstacles near them. */
  private readonly probePts = new Float64Array(5 * 200);
  private readonly probeNear: number[] = [];

  private readonly hit = noHit();

  /**
   * The fastest a bike or e-bike may go now for the bends in its path ahead (V45 转弯续项: an e-bike went round a right
   * angle in a second at 5.5 m/s, -697,-375): each bend's radius from how far the path turns over 2 m, no faster round it
   * than √(BEND_PULL·r) (never below BEND_FLOOR), slowing to that by BEND_SLOW m/s² at most. Its way is unchanged.
   */
  private bendSpeed(a: Agent): number {
    const pull = BEND_PULL[a.type] ?? 3, reach = Math.min(30, (a.speed * a.speed) / (2 * BEND_SLOW) + 4);
    let v = Infinity;
    for (let s = 0; s <= reach; s += 1) {
      a.path.sample(a.d + s - 1, tmp);
      const tx = tmp[2], ty = tmp[3];
      a.path.sample(a.d + s + 1, tmp);
      const turn = Math.abs(Math.atan2(tx * tmp[3] - ty * tmp[2], tx * tmp[2] + ty * tmp[3]));
      if (turn < 0.05) continue;
      const ok = Math.max(BEND_FLOOR, Math.sqrt((pull * 2) / turn));
      v = Math.min(v, Math.sqrt(ok * ok + 2 * BEND_SLOW * Math.max(0, s - 1)));
    }
    return v;
  }

  private drive(a: Agent, dt: number, byId: Map<number, Agent>): void {
    const spec = a.spec;
    // A loop of vehicles each waiting for the next: the lowest id squeezes through. So does one
    // long stuck behind a parked vehicle it has found no way round.
    if (a.ghost > 0) a.ghost -= dt;
    else if (a.wait > 6 && this.inGridlock(a, byId)) a.ghost = 3;
    // Not one going to park at a dead end (V45): behind a car parked at the kerb there it stays, as if parked too, till
    // it is out of sight (GIVE_UP), never through it (604:1 1391,287).
    else if (a.wait > 10 && a.blocker === -3 && !(a.ending && a.outFrom === Infinity)) a.ghost = 2.5;
    const brakeDist = (a.speed * a.speed) / (2 * 3.5);
    const reach = Math.min(45, 6 + brakeDist + a.speed * 1.2);
    // Speed limit of the current leg, and slowing for curves ahead.
    let target = Infinity;
    let red = false;
    for (const p of a.legs) {
      if (p.d2 < a.d) continue;
      if (p.d0 <= a.d + spec.hl) target = Math.min(target, p.limit * a.pace * (1 - RAIN_SLOWER * RAIN.value));
      if (p.d1 > a.d + reach + 40) break;
      if (p.curveSpeed > 0) {
        const gap = Math.max(0, p.d1 - a.d - spec.hl);
        target = Math.min(target, Math.sqrt(p.curveSpeed * p.curveSpeed + 2 * 3 * gap));
      }
      // Intersections: stop at the line for a red light, or unless the way through is ours.
      if (p.junction >= 0 && !a.held.some((h) => h.node === p.junction)) {
        // At a signalled crossroads the stop line is behind the zebra crossing.
        const line = this.signals && this.signals.lightFor(p.leg) !== Light.None ? this.signals.stopBack(p.leg) : 0.5;
        // (Where its arc begins before the cut, turnShape: the line there still, or short of the arc.)
        const back = p.back ?? 0;
        const gap = p.d1 + back - Math.max(line, back + 0.3) - (a.d + spec.hl);
        const stop = gap < 0.3 ? 0 : Math.sqrt(2 * 3.5 * Math.max(0, gap - 0.3));
        if (this.mustStop(a, p, gap)) {
          target = Math.min(target, stop);
          if (gap < 20) red = true;
        } else if (gap < Math.max(8, brakeDist + 3)) {
          if (!this.request(a, p, a.wait > 6)) target = Math.min(target, stop);
        }
      }
    }
    // A bike or e-bike round the bends ahead no faster than its tyres hold (BEND_PULL), slowing for them (V45 转弯续项).
    if (isCycle(a.type)) target = Math.min(target, this.bendSpeed(a));
    // Whatever the path runs into.
    this.gather(a, reach + 4);
    const hit = this.hit;
    this.probe(a, a.bias, reach, hit);
    a.blocker = 0;
    if (hit.dist < Infinity) {
      const room = hit.dist - spec.gap;
      let v = room <= 0 ? 0 : Math.sqrt(2 * 4 * room);
      // Follow a moving vehicle ahead at its pace.
      if (room > 0 && hit.speed > 0.5) v = Math.max(v, Math.min(hit.speed, room * 1.5));
      // Pedestrians milling in front: after a moment, nudge through at walking pace, as drivers
      // here do, provided no vehicle is right there too.
      if (hit.id === -2 && a.wait > 2.5) {
        const other = noHit();
        this.probe(a, a.bias, spec.gap + 2, other, false);
        if (other.dist > spec.gap + 0.5) v = Math.max(v, 1.2);
      }
      target = Math.min(target, v);
      a.blocker = hit.id;
    }
    if (a.stunned > 0) {
      a.stunned -= dt;
      target = 0;
    }
    if (a.type === VehicleType.Bus) target = Math.min(target, this.serveStops(a, dt));
    // Waiting for the player to get on or off (ISSUES P49): stopped there, its doors open.
    if (a.letIn > 0) {
      a.letIn -= dt;
      target = 0;
    }
    if (a.ending) target = Math.min(target, Math.sqrt(2 * 3 * Math.max(0, a.path.length - a.d - 0.5)));
    if (!Number.isFinite(target)) target = 5;

    // Onto the pedals and off them over a moment (a hard stop at once), so the speed and the body's
    // nod on its springs change smoothly; at a standstill it stays put.
    const want = THREE.MathUtils.clamp((target - a.speed) / 0.5, -spec.brake, spec.accel);
    a.acc += (want - a.acc) * Math.min(1, dt * (want < -spec.brake * 0.6 ? 14 : 5));
    a.speed = Math.max(0, a.speed + a.acc * dt);
    if (target <= 0.05 && a.speed < 0.15) a.speed = a.acc = 0;
    // Right up against something: down to half its speed as hard as the tyres hold (EMERGENCY × its brakes), never at
    // once: a car came on a parked one alongside its path round a bend at 10 m/s and stood in one step (601,-340), then
    // swung round where it stood (ISSUES R89).
    // And closing on it faster than its brakes stop it short of that, down to its speed the same way, a little sooner.
    if (hit.id !== -2) {
      const closing = Math.max(0, a.speed - hit.speed), hard = a.speed - spec.brake * EMERGENCY * dt;
      if (hit.dist < spec.gap * 0.5) a.speed = Math.max(Math.min(a.speed, hit.speed * 0.5), hard);
      else if (hit.dist < spec.gap * 0.5 + (closing * closing) / (2 * spec.brake)) a.speed = Math.max(Math.min(a.speed, hit.speed), hard);
    }
    // In the queue at a red light: waiting, but not stuck.
    a.red = red || (hit.id > 0 && hit.dist < 12 && byId.get(hit.id)?.red === true);
    // Creeping through a crowd still counts as waiting, so the creep continues.
    a.wait = a.red ? 0 : a.speed < 0.3 || (hit.id === -2 && a.speed < 1.5) ? a.wait + dt : 0;

    if (a.pulling) this.sidle(a, 1.2, dt);
    else this.dodge(a, hit, dt);
    a.d = Math.min(a.d + a.speed * dt, a.path.length);
    for (let i = a.held.length - 1; i >= 0; i--) {
      if (a.d > a.held[i].release) {
        const h = a.held[i];
        const list = this.holds.get(h.node);
        if (list) {
          const k = list.findIndex((x) => x.agent === a);
          if (k >= 0) list.splice(k, 1);
          if (!list.length) this.holds.delete(h.node);
        }
        a.held.splice(i, 1);
      }
    }
  }

  /**
   * A bus's speed limit from the stops ahead: it pulls in to the kerb on the
   * approach, stops with its front door at the shelter, waits, then pulls out.
   */
  private serveStops(a: Agent, dt: number): number {
    // Stops already behind are forgotten.
    while (a.stops.length && a.dwell <= 0 && a.stops[0].d - DOOR_AHEAD < a.d - 1.5) a.stops.shift();
    const next = a.stops[0];
    if (!next) {
      a.pulling = false;
      a.targetBias = 0;
      return Infinity;
    }
    if (a.dwell > 0) {
      a.dwell -= dt;
      if (a.dwell <= 0) {
        a.stops.shift();
        a.pulling = false;
        a.targetBias = 0;
      }
      return 0;
    }
    const gap = next.d - DOOR_AHEAD - a.d;
    if (gap < 40) {
      a.pulling = true;
      a.targetBias = next.pull;
    }
    if (gap < 0.8 && a.speed < 0.5) a.dwell = DWELL[0] + Math.random() * DWELL[1];
    return Math.sqrt(2 * 1.5 * Math.max(0, gap - 0.3));
  }

  /**
   * Steers round what's in the way before reaching it, as drivers and riders do, rather than
   * stopping behind it: anything standing in the road (a parked car, a knocked-over scooter, a
   * stone ball, someone standing still, a car stopped after a crash), and on a bike or e-bike also
   * anyone or anything going much slower (people walking down a pedestrian street, a slow rider).
   * It moves over to the nearest line that is clear past the obstacle and stays on the road (cars
   * on their side of a lane fence), waiting for oncoming traffic first; once past, it eases back
   * into its lane when the lane is clear alongside and ahead. Traffic queueing ahead isn't passed.
   */
  private dodge(a: Agent, hit: Hit, dt: number): void {
    const spec = a.spec;
    const cycle = isCycle(a.type);
    a.steer -= dt;
    const current = a.legs.find((p) => p.d0 <= a.d + spec.hl && p.d2 >= a.d) ?? a.legs[0];
    const cruise = current.limit * a.pace;
    // Down a dead end (no way out of town at its end) a car or bus goes round nothing that stands still: it pulls
    // in behind the cars parked at the kerb there, or the bollards across the mouth, and stops, rather than
    // swerving out round them at a crawl, the nose turning on the spot (ISSUES V45).
    const pastEnd = !cycle && a.ending && a.outFrom === Infinity;
    const round = !pastEnd && hit.dist < Math.max(6, 3 + a.speed * 2.2) && (hit.still || (cycle && hit.speed < cruise * 0.6 && hit.id !== -1));
    if (round) {
      if (a.steer <= 0) {
        a.steer = 0.3;
        const need = this.wayRound(a, current, hit);
        if (need !== null) a.targetBias = need;
      }
    } else if (a.targetBias !== 0 && a.steer <= 0) {
      // Back into lane once it's clear from alongside to a little way ahead.
      a.steer = 0.3;
      const check = noHit();
      this.probe(a, 0, 6 + spec.hl, check, true, -2 * spec.hl);
      if (check.dist === Infinity) a.targetBias = 0;
    }
    // Sideways at up to a quarter of the speed (a firm swerve at speed, a gentle one slowly).
    this.sidle(a, THREE.MathUtils.clamp(a.speed * 0.3, 1.2, 2.5), dt);
  }

  /**
   * Moves across towards targetBias as a car steering over does: easing into the swerve and out of
   * it again, no quicker across than `most` (m/s). pose() turns the nose the way it is going.
   */
  private sidle(a: Agent, most: number, dt: number): void {
    const gap = a.targetBias - a.bias;
    const want = THREE.MathUtils.clamp(gap * 1.8, -most, most);
    a.biasV += THREE.MathUtils.clamp(want - a.biasV, -SIDLE * dt, SIDLE * dt);
    a.bias += a.biasV * dt;
    // Got there (or just past): straight again.
    if ((a.targetBias - a.bias) * gap <= 0 && Math.abs(a.biasV) < 0.6) {
      a.bias = a.targetBias;
      a.biasV = 0;
    }
  }

  /** The nearest sideways offset (bias) at which the path is clear well past `hit`, or null. */
  private wayRound(a: Agent, current: Planned, hit: Hit): number | null {
    const spec = a.spec;
    const cycle = isCycle(a.type);
    const e = current.leg.edge;
    const room = e.w / 2 - spec.hw - 0.2 + (e.oneway ? 0 : 0.2);
    // Motor traffic stays on its side of a lane fence or belt, e-bikes on theirs (a painted line they
    // may cross; ISSUES B58).
    const right = cycle ? room : room - e.fence - e.belt;
    const left = cycle && e.fence && !e.painted ? -(e.w / 2 - e.fence + spec.hw + 0.2) : room;
    const past = hit.dist + 2 * hit.r + 2 * spec.hl + 3;
    const step = cycle ? 0.2 : 0.35;
    const options: number[] = [];
    const offset = offsetAt(current, current.from + (a.d - current.d0));
    for (let n = -left - offset; n <= right - offset; n += step) {
      if (Math.abs(n) <= 3.5 && Math.abs(n - a.bias) > step * 0.5) options.push(n);
    }
    // Smallest swerve first; cars pass on the left (the overtaking side) when it's the same either way.
    options.sort((u, v) => Math.abs(u - a.bias) - Math.abs(v - a.bias) + (cycle ? 0 : (u - v) * 0.05));
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
    const check = noHit();
    for (const n of options) {
      this.probe(a, n, past, check);
      if (check.dist < past) continue;
      // Wait for oncoming traffic to pass first.
      let clear = true;
      for (const o of this.agents) {
        if (o === a || Math.sin(o.heading) * fx - Math.cos(o.heading) * fy > 0 || Math.abs(o.z - a.z) > LEVEL_GAP) continue;
        const dx = o.x - a.x, dy = o.y - a.y;
        const ahead = dx * fx + dy * fy;
        // Oncoming traffic standing still (queued at a light) only matters if it's alongside the obstacle.
        if (ahead < -5 || ahead > (o.speed < 0.5 ? hit.dist + 8 : 35)) continue;
        // Right of travel is (fy, -fx) on the map.
        const lat = dx * fy - dy * fx;
        if (Math.abs(lat - (n - a.bias)) < spec.hw + o.spec.hw + 0.8) clear = false;
      }
      return clear ? n : null;
    }
    return null;
  }

  /**
   * A shove from a crash: the vehicle slides on, scrubbing speed. The part
   * along its road carries it forward (or back) along its path; the rest
   * pushes it sideways, from where it eases back into lane once at rest.
   */
  private slide(a: Agent, dt: number): void {
    const sp = Math.hypot(a.kvx, a.kvy);
    if (sp > 0) {
      const k = Math.max(0, sp - SCRUB * dt) / sp;
      a.kvx *= k;
      a.kvy *= k;
      if (sp * k < 0.05) a.kvx = a.kvy = 0;
      // Walls stop it; trunks and posts stop it or snap.
      const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
      const c = { x: 0, y: 0 };
      const m = massOf(a);
      for (const off of a.spec.circles) {
        c.x = a.x + fx * off + a.kvx * dt;
        c.y = a.y + fy * off + a.kvy * dt;
        const x0 = c.x, y0 = c.y;
        if (this.posts && sp > 0.5) {
          const kick = clearKick(this.kick, a.x, a.y);
          this.posts.strike(c, a.spec.radius, a.z, a.kvx, a.kvy, a.type, m, kick);
          a.kvx += kick.jx / m;
          a.kvy += kick.jy / m;
          if (kick.w > 0) addDent(a.dent, a, kick.px / kick.w, kick.py / kick.w, 0.55, Math.hypot(kick.jx, kick.jy) / m);
          this.posts.resolveCircle(c, a.spec.radius, a.z);
        }
        this.walls.resolveCircle(c, a.spec.radius, a.z, true);
        const px = c.x - x0, py = c.y - y0, push = Math.hypot(px, py);
        if (push < 1e-3) continue;
        a.kx += px;
        a.ky += py;
        const into = -(a.kvx * px + a.kvy * py) / push;
        if (into > 0) { a.kvx += (px / push) * into; a.kvy += (py / push) * into; }
      }
    }
    a.kx += a.kvx * dt;
    a.ky += a.kvy * dt;
    const h = a.heading - a.yaw;
    const fx = Math.sin(h), fy = -Math.cos(h);
    const d = THREE.MathUtils.clamp(a.d + a.kx * fx + a.ky * fy, a.path.start, a.path.length);
    const moved = d - a.d;
    a.d = d;
    a.kx -= fx * moved;
    a.ky -= fy * moved;
    // Right of travel is (fy, -fx) on the map.
    const lat = a.kx * fy - a.ky * fx;
    if (Math.abs(lat) > MAX_SHOVE) {
      // Pushed right off its lane: a car or bus slides on out of traffic (leave); a rider stops there.
      if (!isCycle(a.type) && (a.kvx || a.kvy)) a.out = true;
      else {
        const over = lat - Math.sign(lat) * MAX_SHOVE;
        a.kx -= fy * over;
        a.ky += fx * over;
        a.kvx = a.kvy = 0;
      }
    }
    if (!a.kvx && !a.kvy && a.stunned <= 0) {
      const decay = Math.exp(-dt * 0.8);
      a.kx *= decay;
      a.ky *= decay;
      if (Math.abs(a.kx) + Math.abs(a.ky) < 0.01) a.kx = a.ky = 0;
    }
  }

  /** Places an agent on its path: position, heading, lean, knock-back. */
  private pose(a: Agent, dt: number): void {
    if (dt > 0 && (a.kvx || a.kvy || a.kx || a.ky)) this.slide(a, dt);
    const wb = a.spec.hl * 0.6;
    a.path.sample(a.d - wb, tmp);
    const bx = tmp[0], by = tmp[1];
    a.path.sample(a.d + wb, tmp2);
    let fx = tmp2[0] - bx, fy = tmp2[1] - by;
    const fl = Math.hypot(fx, fy);
    if (fl > 1e-3) { fx /= fl; fy /= fl; } else { fx = tmp2[2]; fy = tmp2[3]; }
    a.path.sample(a.d, tmp);
    // Moving across the lane, the nose points the way it is going (right of travel turns it right).
    const heading = Math.atan2(fx, -fy) - Math.atan2(a.biasV, Math.max(a.speed, 1.5));
    if (dt > 0 && isCycle(a.type)) {
      // A rider leans into the turn as far as balance needs (tan lean = v ω / g), as far as the player's bike does
      // (drive.ts MAX_LEAN, LEAN_RATE: V37; was nine tenths of it and no more than 0.45, ISSUES V40).
      let dh = heading - (a.heading - a.yaw);
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const target = THREE.MathUtils.clamp(-Math.atan(((dh / dt) * a.speed) / 9.81), -RIDER_LEAN, RIDER_LEAN);
      a.lean += (target - a.lean) * Math.min(1, dt * 6);
    }
    // Spun round by a crash, then steered straight again.
    if (a.spin || a.yaw) {
      a.yaw += a.spin * dt;
      a.spin *= Math.exp(-dt * 3);
      if (Math.abs(a.spin) < 0.15) {
        a.spin = 0;
        a.yaw *= Math.exp(-dt * 1.2);
        if (Math.abs(a.yaw) < 0.002) a.yaw = 0;
      }
    }
    a.heading = heading + a.yaw;
    // Right of travel is (fy, -fx) on the map.
    a.x = tmp[0] + fy * a.bias + a.kx;
    a.y = tmp[1] - fx * a.bias + a.ky;
  }

  // ---------- per frame ----------

  private tick = 0;

  /**
   * A fire's heat on the traffic beside it (ISSUES V40; wreck.ts spread): a car or bus held up against the
   * flames (in a queue, at the lights) gets hot, and past HEAT_OUT the driver gives up on it: out of the traffic as a
   * vehicle on its own (`leave`), where the fire goes on warming it as any parked one (and they get out and run).
   * One going by gets a moment's heat, cooling again.
   */
  heat(x: number, y: number, z: number, power: number, reach: number, dt: number): void {
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if ((a.type !== VehicleType.Car && a.type !== VehicleType.Bus) || Math.abs(a.z - z) > 2.5 || Math.abs(a.x - x) > reach + 12 || Math.abs(a.y - y) > reach + 12) continue;
      const gap = Math.max(0, Math.hypot(a.x - x, a.y - y) - Math.max(a.spec.hw, a.spec.hl * 0.6) - reach);
      const k = Math.max(0, 1 - Math.max(0, gap - 0.3) / FIRE_REACH) ** 2;
      if (k <= 0) continue;
      const h = (this.heated.get(a.id) ?? 0) + power * k * dt;
      this.heated.set(a.id, h);
      if (h > HEAT_OUT) {
        this.heated.delete(a.id);
        this.leave(i);
      }
    }
  }
  /** How hot each agent near a fire has got (id → heat, as wreck.ts warmth). */
  private readonly heated = new Map<number, number>();

  update(dt: number, camera: THREE.Camera, player: PlayerState): void {
    // (Away from the flames they cool again.)
    for (const [id, h] of this.heated) { if (h - dt * 0.6 <= 0) this.heated.delete(id); else this.heated.set(id, h - dt * 0.6); }
    this.who = player;
    this.player = player;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    VEHICLE_TIME.value += dt;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);

    this.candidateTimer -= dt;
    const empty = this.agents.length === 0;
    if (this.candidateTimer <= 0) {
      this.candidateTimer = 1;
      this.refreshCandidates();
    }
    // Top up: fill the whole area at once after a reset, then a few per frame.
    for (const type of VEHICLE_TYPES) {
      const want = wanted(type);
      const missing = want - this.countOf(type);
      const tries = empty ? missing * 6 : Math.min(missing, 2) * 3;
      for (let i = 0; i < tries && this.countOf(type) < want; i++) this.trySpawn(type, empty);
    }

    const byId = new Map<number, Agent>();
    for (const a of this.agents) byId.set(a.id, a);
    // How many of each kind over what the rain and the hour allow (P67): those out of sight and 80 m off go.
    const over = new Map<VehicleType, number>(VEHICLE_TYPES.map((t) => [t, this.countOf(t) - wanted(t) - 2]));
    this.tick++;
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      // Far off and out of view, driven every other frame for twice the step (half the work for most of them, ISSUES F19).
      const away = Math.abs(a.x - player.x) + Math.abs(a.y - player.y);
      const lazy = quality.settings.halfRate ? away > NEAR_STEP : away > FAR_STEP && !this.visible(a.x, a.y, a.z);
      if (lazy && ((this.tick + a.id) & 1)) a.owed += dt;
      else {
        const step = dt + a.owed;
        a.owed = 0;
        this.plan(a);
        this.drive(a, step, byId);
        this.pose(a, step);
      }
      if (a.out) {
        if (a.jolt > 0) this.leave(i, a.hitX, a.hitY, a.jolt);
        else this.leave(i);
        continue;
      }
      a.jolt *= Math.exp(-dt * 6);
      const dist = Math.hypot(a.x - player.x, a.y - player.y);
      // Far off, the ground asked again only every half metre (ISSUES F16).
      this.terrain.followGround(a, dist > FAR_GROUND ? 0.5 : 0);
      swayStep(a.sway, a.type, dt, a.speed, a.heading, a.z);
      if (isCycle(a.type) && a.rider && dist < RATTLE_NEAR) {
        const r = (a.rattle ??= newRattle(a.id)), k = cycleKind(a.type, a.variant);
        feel(r, a.x, a.y, (x, y) => this.terrain.pavingAt(x, y));
        rattleStep(r, dt, a.speed, a.acc, a.lean, k.ride, k.wheels, a.loadColor ? LOAD_FEEL[a.load] : null, k.rack?.[0]);
      } else a.rattle = undefined;
      if (a.type === VehicleType.Car || a.type === VehicleType.Bus) this.lampsOf(a, dt);
      // The bus the player rides in stays, unless it runs off the end of the network.
      const riding = a.id === player.riding;
      // Off the end of the streets (`ending`): gone at the end of its path, or out of town past `outFrom`, only once out of
      // the player's sight, never in front of them (ISSUES V45); the bus the player rides in, at the end.
      const atEnd = a.ending && a.d >= a.path.length - 0.6;
      // (Not within OUT_NEAR of the player either, whatever the camera shows: a car vanished from the street beside
      // them the moment it left the frame, 干将西路.)
      const ended = a.ending && (riding ? atEnd : (atEnd || a.d >= a.outFrom) && (dist > DESPAWN_RADIUS || (dist > OUT_NEAR && !this.visible(a.x, a.y, a.z))));
      const gone = this.vanishing.delete(a.id) || ended || (!riding && (dist > DESPAWN_RADIUS
        || (a.wait > GIVE_UP && (a.ending ? dist > OUT_NEAR && !this.visible(a.x, a.y, a.z) : dist > 60 || !this.visible(a.x, a.y, a.z))) || (a.wait > GIVE_UP * 2 && dist > 40 && !a.ending)
        || ((over.get(a.type) ?? 0) > 0 && dist > 80 && !this.visible(a.x, a.y, a.z))));
      if (gone) over.set(a.type, (over.get(a.type) ?? 0) - 1);
      if (gone) {
        this.releaseAll(a);
        this.agents.splice(i, 1);
      }
    }
    this.chainCrashes();
    this.updateWrecks(dt, player);
    this.render();
  }

  /**
   * A car's or bus's lamps: running lights by day and headlamps after dark; the brake lamps while
   * it slows and while it waits (foot on the brake); an indicator a little before a turn, hazards
   * when it has been hit; and a puff of exhaust, more pulling away. A bus signals right pulling in
   * to a stop and left pulling out, and opens its doors once it has stopped there, shutting them a
   * moment before it goes (ISSUES V27).
   */
  private lampsOf(a: Agent, dt: number): void {
    const l = a.lamps;
    const decel = dt > 0 ? (a.lastSpeed - a.speed) / dt : 0;
    l.x = HEADLAMPS.value > 0.3 ? 1 : 0.5;
    const braking = decel > 0.6 || (a.speed < 0.3 && (a.red || a.blocker !== 0 || a.wait > 0.3));
    l.y += ((braking ? 1 : 0) - l.y) * Math.min(1, dt * 12);
    a.signal -= dt;
    if (a.stunned > 0) l.z = 3;
    else if (a.signal <= 0) {
      a.signal = 0.3;
      // Where the road heads 30 m on, against now: a turn of more than about 35° gets an indicator.
      const at = a.path.sample(a.d, tmp);
      const t0x = at[2], t0y = at[3];
      const end = Math.min(a.d + 30, a.path.length);
      const ahead = a.path.sample(end, tmp2);
      const cross = t0x * ahead[3] - t0y * ahead[2], dot = t0x * ahead[2] + t0y * ahead[3];
      const turn = Math.atan2(cross, dot);
      l.z = Math.abs(turn) > 0.6 && end - a.d > 4 ? (turn > 0 ? 1 : 2) : 0;
    }
    // A duty vehicle out on a call: its beacons flashing.
    if (a.sirens && l.z < 8) l.z += 8;
    if (a.type === VehicleType.Bus) {
      if (a.stunned <= 0 && a.pulling) l.z = a.dwell > 0 && a.dwell < 1.6 ? 1 : a.dwell > 0 ? 0 : 2;
      const open = (a.dwell > 1.3 || a.letIn > 0) && Math.abs(a.speed) < 0.2;
      a.doors = THREE.MathUtils.clamp(a.doors + (open ? dt : -dt) / 1.1, 0, 1);
      a.doorsOpen = a.doors >= 0.9 ? a.doorsOpen + dt : 0;
    }
    if (this.exhaust && !a.green && a.type === VehicleType.Car) {
      const accel = dt > 0 ? (a.speed - a.lastSpeed) / dt : 0;
      const dx = a.x - this.eye.x, dy = a.y + this.eye.z;
      if (dx * dx + dy * dy < EXHAUST_DISTANCE * EXHAUST_DISTANCE) {
        const e = carLayout(a.model).exhaust;
        const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), lx = Math.cos(a.heading), ly = Math.sin(a.heading);
        this.exhaust.emit(a.x + lx * e.x + fx * e.z, a.y + ly * e.x + fy * e.z, a.z + e.y, fx * a.speed, fy * a.speed, -fx, -fy, Math.max(0, accel), dt);
      }
    }
    a.lastSpeed = a.speed;
  }

  /** Map velocity of an agent: driving along its path plus any shove; at map point (px, py) if given, with its spin. */
  private velocity(a: Agent, out: number[], px = a.x, py = a.y): number[] {
    const h = a.heading - a.yaw;
    out[0] = Math.sin(h) * a.speed + a.kvx - a.spin * (py - a.y);
    out[1] = -Math.cos(h) * a.speed + a.kvy + a.spin * (px - a.x);
    return out;
  }

  /**
   * Takes agent i out of traffic after a crash (ISSUES V13): a car or bus goes on sliding and
   * turning as a vehicle on its own (Fleet.push), dented as it was, its driver still in it until it
   * stops; then they get out (main.ts, fleet.evicted).
   */
  private leave(i: number, px?: number, py?: number, dv = 0): void {
    const a = this.agents[i];
    const u = this.velocity(a, [0, 0]);
    this.releaseAll(a);
    this.agents.splice(i, 1);
    const v = this.fleet.spawn(a.type, a.x, a.y, a.heading, a.color, a.z, undefined, a.model, a.green, a.plate, a.traits);
    v.transient = true;
    v.health = a.health;
    if (v.dents && a.dent.w > 0) v.dents[0].copy(a.dent);
    // The knock that put it out of traffic breaks what it breaks (ISSUES V16).
    if (dv > 0 && px !== undefined && py !== undefined) harm(v, px, py, 0.55, dv);
    if (a.driver) {
      v.occupant = a.driver;
      v.occupied = true;
      v.passengers = a.passengers.filter((p) => !p.player).map((p) => p.look);
    }
    this.fleet.push(v, u[0], u[1], a.spin);
  }

  /**
   * Traffic within r of (x, y) on the level of z, as bodies people can be hit by and thrown against
   * (crowd.ts, ragdoll.ts); `sliding`: only those knocked off their way (which don't brake for anyone);
   * `touching`: only those whose bodies reach within r of it.
   */
  /** Every car and bus in traffic, for the contact shadows under them (carShadow.ts, ISSUES B271). */
  bodies(fn: (x: number, y: number, z: number, heading: number, hw: number, hl: number) => void): void {
    for (const a of this.agents) if (a.type === VehicleType.Car || a.type === VehicleType.Bus) fn(a.x, a.y, a.z, a.heading, a.spec.hw, a.spec.hl);
  }

  movers(x: number, y: number, r: number, z: number, out: Mover[], sliding = false, touching = false): void {
    for (const a of this.agents) {
      // `touching`: only those whose bodies come within r of the point (the player on foot, every frame).
      if (touching ? this.bodyDistance(a, x, y) > r : Math.abs(a.x - x) > r || Math.abs(a.y - y) > r) continue;
      if (Math.abs(a.z - z) > LEVEL_GAP) continue;
      if (sliding && Math.hypot(a.kvx, a.kvy) < 1) continue;
      const u = this.velocity(a, [0, 0]);
      out.push({
        x: a.x, y: a.y, z: a.z, heading: a.heading, hw: a.spec.hw, hl: a.spec.hl, vx: u[0], vy: u[1], spin: a.spin, mass: massOf(a), type: a.type, model: a.model,
        kick: (jx, jy, px, py) => {
          const m = massOf(a);
          a.kvx += jx / m;
          a.kvy += jy / m;
          a.spin += spinFrom(px - a.x, py - a.y, jx, jy, m, a.spec.hw, a.spec.hl);
          if (Math.hypot(jx, jy) / m > 0.5) a.stunned = Math.max(a.stunned, 1.5);
        },
      });
    }
  }

  /** Vehicles shoved into others pass the knock on: the car ahead lurches forward in turn, e-bikes go over. */
  private chainCrashes(): void {
    const va = [0, 0], vb = [0, 0], c = [0, 0, 0, 0];
    for (const a of this.agents) {
      if (Math.abs(a.kvx) + Math.abs(a.kvy) < 0.6) continue;
      const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
      for (let i = this.agents.length - 1; i >= 0; i--) {
        const b = this.agents[i];
        if (b === a || Math.abs(b.z - a.z) > LEVEL_GAP) continue;
        const reach = a.spec.hl + b.spec.hl + 1;
        if (Math.abs(b.x - a.x) > reach || Math.abs(b.y - a.y) > reach) continue;
        for (const off of a.spec.circles) {
          if (!contact(a.x + fx * off, a.y + fy * off, a.spec.radius, b.x, b.y, b.heading, b.spec.hw, b.spec.hl, c)) continue;
          this.velocity(a, va);
          this.velocity(b, vb);
          const ma = massOf(a), mb = massOf(b);
          const j = impulse(va[0], va[1], vb[0], vb[1], c[2], c[3], ma, mb);
          if (j <= 0) break;
          a.kvx -= (c[2] * j) / ma;
          a.kvy -= (c[3] * j) / ma;
          if (isCycle(b.type) && j / mb > KNOCK_SPEED) {
            this.knockOver(i, va[0], va[1], a.x + fx * off, a.y + fy * off, false);
          } else {
            b.kvx += (c[2] * j) / mb;
            b.kvy += (c[3] * j) / mb;
            b.spin += spinFrom(c[0] - b.x, c[1] - b.y, c[2] * j, c[3] * j, mb, b.spec.hw, b.spec.hl);
            b.stunned = Math.max(b.stunned, 2);
            addDent(b.dent, b, c[0], c[1], 0.55, j / mb);
            // Knocked off its lane altogether: out of traffic at the end of the frame.
            b.jolt += j / mb;
            b.hitX = c[0];
            b.hitY = c[1];
            if (b.jolt > leaveKnock(b)) b.out = true;
          }
          break;
        }
      }
      // Into parked cars, and the player's own: they take the knock, and give it back.
      const m = massOf(a);
      const c2 = { x: 0, y: 0 };
      for (const off of a.spec.circles) {
        c2.x = a.x + fx * off;
        c2.y = a.y + fy * off;
        const kick = clearKick(this.kick, a.x, a.y);
        this.velocity(a, va, c2.x, c2.y);
        this.fleet.strike(c2, a.spec.radius, a.z, va[0], va[1], a.type, undefined, kick, m);
        if (kick.w <= 0) continue;
        a.kvx += kick.jx / m;
        a.kvy += kick.jy / m;
        a.spin += kick.tq / inertiaOf(m, a.spec.hw, a.spec.hl);
        addDent(a.dent, a, kick.px / kick.w, kick.py / kick.w, 0.55, Math.hypot(kick.jx, kick.jy) / m);
      }
    }
  }

  private updateWrecks(dt: number, player: PlayerState): void {
    const pos = { x: 0, y: 0 };
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.age += dt;
      w.tip = Math.min(1, w.tip + dt * 4);
      // The scooter scrapes along on its side; walls and kerbs stop it.
      const slide = (x: number, y: number, vx: number, vy: number, z: number, r: number, friction: number) => {
        const sp = Math.hypot(vx, vy);
        const k = sp > 0 ? Math.max(0, sp - friction * dt) / sp : 0;
        pos.x = x + vx * dt;
        pos.y = y + vy * dt;
        this.walls.resolveCircle(pos, r, z);
        if (this.terrain.isOpenWater(pos.x, pos.y, z)) { pos.x = x; pos.y = y; }
        return k;
      };
      // Little drag in the air; scraping along the ground stops it quickly.
      const kb = slide(w.x, w.y, w.vx, w.vy, w.z, 0.5, w.air > 0 ? 0.6 : 7);
      if (Math.hypot(pos.x - w.x - w.vx * dt, pos.y - w.y - w.vy * dt) > 1e-3) { w.vx *= 0.3; w.vy *= 0.3; }
      w.x = pos.x; w.y = pos.y; w.vx *= kb; w.vy *= kb;
      w.heading += w.spin * dt;
      w.spin *= Math.exp(-dt * (w.air > 0 ? 0.3 : 2.5));
      w.z = this.terrain.heightAt(w.x, w.y, w.z);
      // Thrown into the air by a hard hit: a somersault, then a bounce or two.
      if (w.air > 0 || w.vz > 0) {
        w.vz -= GRAVITY * dt;
        w.air += w.vz * dt;
        w.flip += w.flipRate * dt;
        if (w.air <= 0) {
          w.air = 0;
          w.vz = w.vz < -3 ? -w.vz * 0.3 : 0;
          w.flipRate *= 0.4;
          // Land the right way up or upside down, whichever is nearer.
          if (!w.vz) w.flip = Math.round(w.flip / Math.PI) * Math.PI;
        }
      }
      if (w.rAir > 0 || w.rvz > 0) {
        w.rvz -= GRAVITY * dt;
        w.rAir = Math.max(0, w.rAir + w.rvz * dt);
        if (!w.rAir) w.rvz = 0;
      }
      if (w.rider) {
        if (w.age < w.up) {
          const kr = slide(w.rx, w.ry, w.rvx, w.rvy, w.rz, 0.35, w.rAir > 0 ? 0.6 : 6);
          w.rx = pos.x; w.ry = pos.y; w.rvx *= kr; w.rvy *= kr;
        } else {
          // Back up, facing the scooter (or whoever did it).
          const tx = w.age < w.up + 6 ? player.x : w.x, ty = w.age < w.up + 6 ? player.y : w.y;
          w.rHeading = Math.atan2(tx - w.rx, -(ty - w.ry));
        }
        w.rz = this.terrain.heightAt(w.rx, w.ry, w.rz);
      }
      const dist = Math.hypot(w.x - player.x, w.y - player.y);
      if (dist > DESPAWN_RADIUS || (w.age > 25 && (dist > 60 || !this.visible(w.x, w.y, w.z)))) this.wrecks.splice(i, 1);
    }
  }

  /**
   * A vehicle of `type` and `mass` (one of its circles, at `pos`, moving at (vx, vy)) hitting
   * traffic (ISSUES V2 V13): cars and buses trade momentum along where they touch, and are shoved
   * on, turned if hit off-centre, dented; hit hard enough, out of traffic altogether (leave). Riders
   * it touches with enough closing speed are knocked off (the scooter slides and topples, the rider
   * is thrown) and take their share. The impulse back on the striker goes into `kick`.
   */
  strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType = VehicleType.Car, mass = MASS[type], kick: Kick = this.kick): void {
    const u = [0, 0], c = [0, 0, 0, 0];
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (isCycle(a.type) || Math.abs(a.z - z) > LEVEL_GAP) continue;
      if (Math.abs(a.x - pos.x) > a.spec.hl + radius || Math.abs(a.y - pos.y) > a.spec.hl + radius) continue;
      if (!contact(pos.x, pos.y, radius, a.x, a.y, a.heading, a.spec.hw, a.spec.hl, c)) continue;
      if (vx * vx + vy * vy < 0.01) break;
      this.velocity(a, u, c[0], c[1]);
      const m2 = massOf(a);
      const j = impulse(vx, vy, u[0], u[1], c[2], c[3], mass, m2);
      if (j <= 0) continue;
      a.kvx += (c[2] * j) / m2;
      a.kvy += (c[3] * j) / m2;
      a.spin += spinFrom(c[0] - a.x, c[1] - a.y, c[2] * j, c[3] * j, m2, a.spec.hw, a.spec.hl);
      a.stunned = Math.max(a.stunned, 2.5);
      addDent(a.dent, a, c[0], c[1], 0.55, j / m2);
      a.health = Math.max(0, a.health - wear(j / m2));
      addKick(kick, -c[2] * j, -c[3] * j, c[0], c[1]);
      vx -= (c[2] * j) / mass;
      vy -= (c[3] * j) / mass;
      // (A few knocks together count as one crash, as a car on its own takes them: wreck.ts harm.)
      a.jolt += j / m2;
      if (a.jolt > leaveKnock(a)) this.leave(i, c[0], c[1], a.jolt);
    }
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (!isCycle(a.type) || Math.abs(a.z - z) > LEVEL_GAP) continue;
      if (Math.abs(a.x - pos.x) > a.spec.hl + radius || Math.abs(a.y - pos.y) > a.spec.hl + radius) continue;
      if (this.bodyDistance(a, pos.x, pos.y) >= radius) continue;
      this.velocity(a, u);
      const rx = vx - u[0], ry = vy - u[1], closing = Math.hypot(rx, ry);
      if (closing < KNOCK_SPEED || (isCycle(type) && closing < KNOCK_SPEED + 1.5)) continue;
      // Along the way the striker comes at it, it and its rider take their share of the momentum.
      const nx = rx / closing, ny = ry / closing, m2 = massOf(a);
      const j = impulse(vx, vy, u[0], u[1], nx, ny, mass, m2);
      // (The player's own vehicle doing it, or something else loose.)
      const byPlayer = !!this.who?.vehicle && Math.hypot(pos.x - this.who.x, pos.y - this.who.y) < 6;
      this.knockOver(i, u[0] + (nx * j) / m2, u[1] + (ny * j) / m2, pos.x, pos.y, byPlayer);
      addKick(kick, -nx * j, -ny * j, pos.x, pos.y);
      vx -= (nx * j) / mass;
      vy -= (ny * j) / mass;
    }
  }

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): traffic within `radius` m is shoved
   * away, the nearer the harder (`power` 1: a car's blast), dented and worn; knocked hard, a car
   * slides out of traffic (leave); riders are thrown off.
   */
  blast(x: number, y: number, z: number, radius: number, power: number): void {
    const c = [0, 0, 0, 0];
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (Math.abs(a.z - z) > LEVEL_GAP) continue;
      const d = this.bodyDistance(a, x, y), f = 1 - d / radius;
      if (f <= 0) continue;
      const dx = a.x - x, dy = a.y - y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      if (isCycle(a.type)) {
        const go = Math.min(16, power * 14 * f);
        this.knockOver(i, ux * go, uy * go, x, y);
        continue;
      }
      const m = massOf(a), dv = (power * 10 * f) / Math.sqrt(m);
      contact(x, y, 0.01, a.x, a.y, a.heading, a.spec.hw, a.spec.hl, c);
      const px = c[0] || a.x, py = c[1] || a.y;
      a.kvx += ux * dv;
      a.kvy += uy * dv;
      a.spin += spinFrom(px - a.x, py - a.y, ux * dv * m, uy * dv * m, m, a.spec.hw, a.spec.hl);
      a.stunned = Math.max(a.stunned, 3);
      addDent(a.dent, a, px, py, 0.7, dv);
      a.health = Math.max(0, a.health - wear(dv) - (d < 4 ? 0.5 * (1 - d / 4) * power : 0));
      if (dv > leaveKnock(a) * 0.8) this.leave(i, px, py, dv);
    }
  }

  /**
   * The top of any traffic's body over map point (x, y) on the level of z (-Infinity: none), for
   * what falls on it (world/posts.ts); `crush` it there, coming down at dv m/s: dented, and it stops.
   */
  topAt(x: number, y: number, z: number): number {
    let top = -Infinity;
    for (const a of this.agents) {
      if (Math.abs(a.z - z) > LEVEL_GAP || Math.abs(a.x - x) > a.spec.hl + 1 || Math.abs(a.y - y) > a.spec.hl + 1) continue;
      const t = this.topOf(a, x, y);
      if (t > top) top = t;
    }
    return top;
  }

  private topOf(a: Agent, x: number, y: number): number {
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading), dx = x - a.x, dy = y - a.y;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    if (Math.abs(lf) > a.spec.hl || Math.abs(lr) > a.spec.hw) return -Infinity;
    if (a.type === VehicleType.Car) {
      const tops = carTops(a.model), k = Math.min(TOP_SAMPLES - 1, Math.max(0, Math.floor(((lf + a.spec.hl) / (2 * a.spec.hl)) * TOP_SAMPLES)));
      return a.z + tops[k];
    }
    return a.z + (a.type === VehicleType.Bus ? BUS.roof + 0.05 : 1.5);
  }

  crush(x: number, y: number, z: number, dv: number): boolean {
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (Math.abs(a.z - z) > LEVEL_GAP) continue;
      const top = this.topOf(a, x, y);
      if (top === -Infinity) continue;
      if (isCycle(a.type)) { this.knockOver(i, 0, 0, x, y); return true; }
      addDent(a.dent, a, x, y, top - a.z, dv);
      a.health = Math.max(0, a.health - wear(dv));
      a.stunned = Math.max(a.stunned, 5);
      return true;
    }
    return false;
  }

  /**
   * Turns e-bike agent i into a wreck, knocked from (fromX, fromY) so that it now goes at (vx, vy)
   * (map m/s, the scooter and its rider together).
   */
  private knockOver(i: number, vx: number, vy: number, fromX: number, fromY: number, byPlayer = false): void {
    const a = this.agents[i];
    const sp = Math.hypot(vx, vy) || 1;
    const ux = vx / sp, uy = vy / sp;
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
    this.releaseAll(a);
    this.agents.splice(i, 1);
    // On along the knock and off to the side it was struck on.
    const rx = uy, ry = -ux;
    const side = Math.sign((a.x - fromX) * rx + (a.y - fromY) * ry) || 1;
    const s = Math.min(sp, 20);
    const push = 1 + s * 0.1;
    // Hard hits throw the scooter into the air; it's far lighter than the car.
    const launch = s > 5 ? 1 + (s - 5) * 0.32 : 0;
    const bvx = ux * s * 0.85 + rx * side * push, bvy = uy * s * 0.85 + ry * side * push;
    this.wrecks.push({
      type: a.type, variant: a.variant, color: a.color, x: a.x, y: a.y, z: a.z, heading: a.heading,
      vx: bvx, vy: bvy, spin: (Math.random() - 0.5) * s * 0.35,
      side: Math.sign(bvx * fy - bvy * fx) || 1, tip: 0,
      rider: a.rider, load: a.load, loadColor: a.loadColor, rx: a.x, ry: a.y, rz: a.z,
      rvx: ux * s * 0.95 + rx * side * (push + 0.4), rvy: uy * s * 0.95 + ry * side * (push + 0.4),
      rHeading: a.heading + Math.PI, age: 0, up: 2.5 + Math.random() * 2,
      air: launch ? 0.01 : 0, vz: launch, flip: 0, flipRate: launch ? (Math.random() < 0.5 ? -1 : 1) * (3 + s * 0.5) : 0,
      rAir: launch ? 0.01 : 0, rvz: launch * 0.8,
    });
    // The rider goes limp off it (ragdoll.ts), and once up is someone in the street again.
    const w = this.wrecks[this.wrecks.length - 1];
    if (this.ragdolls && w.rider) {
      const rider = w.rider;
      const rag = this.ragdolls.spawn(rider, false, (r) => this.onRiderUp?.(rider, r.feet.x, -r.feet.z, r.heading, byPlayer));
      // Hit hard, they lie there (ISSUES P39).
      rag.out = tooHurt(Math.hypot(w.rvx - fx * a.speed, w.rvy - fy * a.speed));
      // Sat on it as they rode, going at its speed (ISSUES P38); the knock comes in through the
      // scooter and the legs: the hips and legs take all of it, the shoulders and head a third, so
      // the body turns over (towards what hit it, or over the bars), not up and off like a post.
      const back = 0.3;
      this.at.set(a.x - fx * back, a.z, -(a.y - fy * back));
      const go = a.speed;
      rag.start(this.at, a.heading, null, fx * go, 0, -fy * go, seatedRest(a.type === VehicleType.Bike ? 0.92 : 0.8));
      rag.hit(w.rvx - fx * go, 0, -(w.rvy - fy * go), 0.95, 1.6, 0.3);
      rag.hit(0, 0.8 + launch * 0.9, 0, 0.6, 1.4, 0.15);
      w.rider = null;
      this.onRiderDown?.(rag);
    }
    if (this.wrecks.length > MAX_WRECKS) this.wrecks.shift();
  }

  /**
   * Agent `a` (a car, its frame in this.m, its body's in this.carBody) drawn fine by a stand-in, if it is one of the
   * chosen (fineTier.ts, ISSUES V49). False: draw it as ever.
   */
  private fineCar(a: Agent, traits: number): boolean {
    if (!fineTier.has('car', a)) return false;
    let f = this.fineCars.find((o) => o.owner === a) ?? this.fineCars.find((o) => !o.owner || !this.fineUsed.has(o) && !fineTier.has('car', o.owner));
    if (!f && this.fineCars.length < FINE_TIER.cars) { f = new FineCar(); this.fineCars.push(f); this.group.add(f.group); }
    if (!f || !f.dress(a.model, a.color, traits)) return false;
    f.owner = a;
    this.fineUsed.add(f);
    f.lamps.copy(a.lamps);
    f.dents[0].copy(a.dent);
    const spots = a.sway.spots ?? WHEELS[a.type];
    spots.forEach((w, i) => { if (i < 4) this.fineWheels[i].multiplyMatrices(this.m, wheelMatrix(this.body, a.sway, w)); });
    f.place(this.carBody, this.fineWheels, a.sway.spin);
    return true;
  }

  /** Agent `a` (an e-bike, its frame in this.m) drawn fine by a stand-in, if it is one of the chosen; false: draw it as ever. */
  private fineCycle(a: Agent, d2: number): boolean {
    const delivery = !!a.loadColor && a.load === Load.Delivery, kind = fineCycleKind(a.type, a.variant, delivery);
    if (!kind) return false;
    if (d2 < FINE_TIER.leave * FINE_TIER.leave) fineTier.offer('cycle', a, Math.sqrt(d2));
    if (!fineTier.has('cycle', a)) return false;
    let f = this.fineCycles.find((o) => o.owner === a) ?? this.fineCycles.find((o) => !o.owner || !this.fineUsed.has(o) && !fineTier.has('cycle', o.owner));
    if (!f && this.fineCycles.length < FINE_TIER.cycles) { f = new FineCycle(); this.fineCycles.push(f); this.group.add(f.group); }
    if (!f || !f.dress(kind === 'full', a.variant, a.color, false, delivery ? a.loadColor : null)) return false;
    f.owner = a;
    this.fineUsed.add(f);
    f.lamps.copy(this.sharedLamps);
    const spots = cycleKind(a.type, a.variant).wheels, foot = cycleKind(a.type, a.variant).rack;
    spots.forEach((w, i) => { if (i < 2) this.fineWheels[i].multiplyMatrices(this.m, wheelMatrix(this.body, a.sway, w)); });
    if (delivery && foot) this.fineWheels[2].multiplyMatrices(this.m, boxMatrix(this.body, a.rattle, foot));
    f.place(this.fineWheels[3].multiplyMatrices(this.m, bodyMatrix(this.body, a.sway, a.type)), this.fineWheels, a.sway.spin, delivery && foot ? this.fineWheels[2] : null);
    return true;
  }

  private render(): void {
    const counts = [0, 0, 0, 0], wheelCounts = [0, 0, 0, 0];
    const pools = NIGHT.value > 0.05 ? this.headlights : null;
    this.headlights?.begin(this.eye);
    const under = this.undershadows;
    under?.begin();
    // Everything but the cars (which have their own) lit after dark, running lights by day.
    this.sharedLamps.x = HEADLAMPS.value > 0.3 ? 1 : 0.5;
    let cranks = 0;
    // A vehicle's wheels, under `m` (on the ground) as `sway` has them.
    for (const c of [...this.cars, this.buses]) {
      c.wasDented = c.dented;
      c.count = c.farCount = c.dented = 0;
    }
    for (const rim of this.carWheels.keys()) this.carWheelCounts.set(rim, 0);
    const wheelsAt = (type: VehicleType, m: THREE.Matrix4, sway: Sway | null, color: THREE.Color, spots: WheelSpot[] = WHEELS[type], model = 0) => {
      // A car's by its rims' style.
      const rim = type === VehicleType.Car ? rimOf(model) : null;
      const mesh = rim ? this.carWheels.get(rim)! : this.wheels[type];
      for (const w of spots) {
        const i = rim ? this.carWheelCounts.get(rim)! : wheelCounts[type];
        if (i >= mesh.instanceMatrix.count) return;
        mesh.setMatrixAt(i, this.wheel.multiplyMatrices(m, sway ? wheelMatrix(this.body, sway, w) : this.body.makeTranslation(w.x, w.y, w.z)));
        mesh.setColorAt(i, color);
        if (rim) this.carWheelCounts.set(rim, i + 1);
        else wheelCounts[type]++;
      }
    };
    /** An e-bike's or bike's wheels by its kind. */
    const cycleWheelsAt = (type: VehicleType, variant: number, m: THREE.Matrix4, sway: Sway | null, color: THREE.Color) => {
      const mesh = this.cycleWheels[type][variant], spots = cycleKind(type, variant).wheels;
      for (const w of spots) {
        const i = this.cycleWheelCounts[type][variant];
        if (i >= mesh.instanceMatrix.count) return;
        mesh.setMatrixAt(i, this.wheel.multiplyMatrices(m, sway ? wheelMatrix(this.body, sway, w) : this.body.makeTranslation(w.x, w.y, w.z)));
        mesh.setColorAt(i, color);
        this.cycleWheelCounts[type][variant]++;
      }
    };
    for (const type of [VehicleType.Ebike, VehicleType.Bike]) { this.cycleCounts[type].fill(0); this.cycleWheelCounts[type].fill(0); }
    const crankAt = (m: THREE.Matrix4, color: THREE.Color, angle: number) => {
      if (cranks >= this.cranks.instanceMatrix.count) return;
      this.crankFrame.makeRotationX(angle).setPosition(0, BIKE.bb[0], BIKE.bb[1]);
      this.cranks.setMatrixAt(cranks, this.crank.multiplyMatrices(m, this.crankFrame));
      this.cranks.setColorAt(cranks++, color);
    };
    for (const mesh of this.loads.values()) mesh.count = 0;
    /** What is on the rack of `v` (an agent or a wreck), under its frame `m`, on its foot there, rocking on its straps (ISSUES V41, V42). */
    const box = (v: { type: VehicleType; variant: number; load: Load; loadColor: THREE.Color | null }, m: THREE.Matrix4, rattle?: Rattle) => {
      const mesh = this.loads.get(v.load), foot = cycleKind(v.type, v.variant).rack;
      if (!mesh || !v.loadColor || !foot || mesh.count >= mesh.instanceMatrix.count) return;
      mesh.setMatrixAt(mesh.count, this.rocked.multiplyMatrices(m, boxMatrix(this.body, rattle, foot)));
      mesh.setColorAt(mesh.count++, v.loadColor);
    };
    this.fineUsed.clear();
    for (const a of this.agents) {
      const cyc = isCycle(a.type);
      const mesh = cyc ? this.cycleMeshes[a.type][a.variant] : this.meshes[a.type];
      // Out of view and not close by (nor lighting the road in view after dark): not drawn (ISSUES F9).
      // A margin round the view for the shadows they cast into it.
      const ex = a.x - this.eye.x, ey = a.z + 1 - this.eye.y, ez = -a.y - this.eye.z, d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > SEEN_NEAR * SEEN_NEAR && !(pools && d2 < 40 * 40) && !this.frustum.intersectsSphere(this.sphere.set(this.sphere.center.set(a.x, a.z + 1, -a.y), a.spec.hl + SEEN_MARGIN))) continue;
      const [y, pitch] = groundPose(this.terrain, a.x, a.y, a.heading, a.spec.hl * 0.6, a.z);
      if (under && d2 < 120 * 120) under.add(a.x, a.y, y, a.heading, a.spec.hw, a.spec.hl);
      // Stopped on a bike or scooter, the rider puts the left foot down and it leans onto it (ISSUES P30).
      const footDown = a.rider && isCycle(a.type) ? 1 - THREE.MathUtils.smoothstep(Math.abs(a.speed), 0.15, 0.9) : 0;
      this.e.set(-pitch, a.heading, a.lean + FOOT_LEAN * footDown);
      this.m.compose(this.p.set(a.x, y, -a.y), this.q.setFromEuler(this.e), this.one);
      // A bike or scooter shaken by the road, the rider and all with it (ISSUES V41).
      if (a.rattle) this.m.multiply(rattleMatrix(this.body, a.rattle, cycleKind(a.type, a.variant).wheels));
      if (pools && (a.type !== VehicleType.Car || a.lamps.x > 0.75) && a.type !== VehicleType.Bike) {
        pools.add(this.m, a.spec.hl, a.type === VehicleType.Ebike ? 0.45 : a.spec.hw / 0.9, a.type === VehicleType.Ebike ? 0.55 : a.type === VehicleType.Bus ? 1.15 : 1);
        // The tail lamps' red behind, brighter on the brakes (ISSUES B124).
        if (a.type === VehicleType.Car || a.type === VehicleType.Bus) pools.addTail(this.m, a.spec.hl, a.spec.hw / 0.9, a.lamps.y);
      }
      if (a.type === VehicleType.Car || a.type === VehicleType.Bus) {
        const bus = a.type === VehicleType.Bus, c = bus ? this.buses : this.cars[a.model], near = bus ? BUS_NEAR : CAR_NEAR;
        // A bus's doors, open as far as they are, go in with its traits.
        const traits = bus ? withDoor(a.traits, a.doors) : a.traits;
        this.carBody.multiplyMatrices(this.m, bodyMatrix(this.body, a.sway, a.type));
        if (this.eye.distanceToSquared(this.p) > near * near) {
          // Afar: the plain car, wheels and all.
          const j = c.farCount++;
          if (j >= c.far.instanceMatrix.count) continue;
          c.far.setMatrixAt(j, this.carBody);
          c.far.setColorAt(j, a.color);
          c.farLamps.setXYZW(j, a.lamps.x, a.lamps.y, a.lamps.z, a.lamps.w);
          c.farTraits.setX(j, traits);
          c.farDents.setXYZW(j, a.dent.x, a.dent.y, a.dent.z, a.dent.w);
          if (a.dent.w > 0) c.dented++;
          continue;
        }
        // One of the nearest: drawn fine, by a stand-in, and left out of its model's mesh (fineTier.ts).
        if (!bus && d2 < FINE_TIER.leave * FINE_TIER.leave) fineTier.offer('car', a, Math.sqrt(d2));
        if (bus || !this.fineCar(a, traits)) {
        const i = c.count++;
        if (i >= c.body.instanceMatrix.count) continue;
        c.body.setMatrixAt(i, this.carBody);
        c.body.setColorAt(i, a.color);
        c.glass.setMatrixAt(i, this.carBody);
        c.lamps.setXYZW(i, a.lamps.x, a.lamps.y, a.lamps.z, a.lamps.w);
        c.dents.setXYZW(i, a.dent.x, a.dent.y, a.dent.z, a.dent.w);
        c.glassDents.setXYZW(i, a.dent.x, a.dent.y, a.dent.z, a.dent.w);
        c.traits.setX(i, traits);
        c.glassTraits.setX(i, traits);
        if (a.dent.w > 0) c.dented++;
        wheelsAt(a.type, this.m, a.sway, a.color, a.sway.spots, a.model);
        }
        if (bus) {
          // The driver at the wheel, the passengers in their seats and standing in the aisle (ISSUES V27).
          if (this.eye.distanceToSquared(this.p) > DRIVER_DISTANCE * DRIVER_DISTANCE) continue;
          if (a.driver) {
            this.seat.makeTranslation(BUS_DRIVER.x, BUS_DRIVER.y - BODY.hipY, BUS_DRIVER.z);
            this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), a.driver, DRIVING_CAB);
          }
          for (const p of a.passengers) {
            if (p.seat < 100) {
              const h = BUS_SEATS[p.seat];
              this.seat.makeTranslation(h.x, h.y - BODY.hipY, h.z);
              this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), p.look, BUS_SEATED);
            } else {
              const st = BUS_STANDS[p.seat - 100];
              this.seat.makeRotationY(st.face).setPosition(st.at);
              this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), p.look, HOLDING);
            }
          }
          continue;
        }
        // The driver, sat behind the wheel, where they can be seen.
        if (CARS[a.model].trike === 'pedicab') {
          // A pedicab is pedalled: its cranks turn with the rider's feet as on a bike (its front on
          // BIKE's numbers, PEDICAB_SHIFT forward); tourists sit on the bench behind.
          const base = this.pedicabBase.multiplyMatrices(this.carBody, this.shift);
          const crank = (a.d / (2 * Math.PI * BIKE.wheel)) * BIKE.gear * Math.PI * 2;
          crankAt(base, a.color, crank);
          if (a.driver && this.eye.distanceToSquared(this.p) < DRIVER_DISTANCE * DRIVER_DISTANCE) {
            const sc = a.driver.scale * (CHARACTERS[a.driver.type]?.scale ?? 1);
            this.footing.down = 1 - THREE.MathUtils.smoothstep(Math.abs(a.speed), 0.15, 0.9);
            this.footing.roll = 0;
            this.figures.add(this.rider.multiplyMatrices(base, this.bikeOffset), a.driver, pedalPose(this.pedal, crank, sc, this.footing));
            for (const p of a.passengers) {
              this.seat.makeTranslation(p.seat ? -0.24 : 0.24, 0.86 - BODY.hipY, CARS[a.model].wheels[1] + 0.06);
              this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), p.look, PASSENGER);
            }
          }
          continue;
        }
        if (a.driver && this.eye.distanceToSquared(this.p) < DRIVER_DISTANCE * DRIVER_DISTANCE) {
          const l = carLayout(a.model), s = l.seat;
          // Astride a three-wheeler as on an e-bike; in a car's seat by the hip.
          this.seat.makeTranslation(s.x, s.y - (l.ride ? 0 : BODY.hipY), s.z);
          // (Astride a three-wheeler the hands round its grips and the feet on its footboard, as on an e-bike: ISSUES P29.)
          this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), a.driver, l.ride ? ridePose(this.ride, a.driver.scale * (CHARACTERS[a.driver.type]?.scale ?? 1)) : CARS[a.model].cab ? DRIVING_CAB : DRIVING);
          // Whoever rides with them: beside the driver, or behind on the right; on a sightseeing cart's benches
          // behind, two to a bench (shell.ts: a bench every 0.95 m back from the driver's seat, V40).
          for (const p of a.passengers) {
            if (p.seat >= 2) this.seat.makeTranslation((p.seat % 2 ? 1 : -1) * s.x * 0.85, s.y - BODY.hipY, s.z - 0.95 * (1 + Math.floor((p.seat - 2) / 2)) + 0.05);
            else this.seat.makeTranslation(-s.x, s.y - BODY.hipY + (p.seat ? 0.02 : 0), s.z - (p.seat ? 0.9 * CAR_SCALE : 0));
            this.figures.add(this.rider.multiplyMatrices(this.carBody, this.seat), p.look, PASSENGER);
          }
        }
        continue;
      }
      // One of the nearest e-bikes: drawn fine by a stand-in (fineTier.ts), and left out of its kind's meshes.
      const fine = cyc && this.fineCycle(a, d2);
      if (!fine) {
      const i = cyc ? this.cycleCounts[a.type][a.variant]++ : counts[a.type]++;
      if (i >= mesh.instanceMatrix.count) continue;
      // The body on its springs; the wheels, rider and box go with the vehicle on the ground.
      mesh.setMatrixAt(i, this.wheel.multiplyMatrices(this.m, bodyMatrix(this.body, a.sway, a.type)));
      mesh.setColorAt(i, a.color);
      if (cyc) cycleWheelsAt(a.type, a.variant, this.m, a.sway, a.color);
      else wheelsAt(a.type, this.m, a.sway, a.color);
      }
      const kind = cyc ? cycleKind(a.type, a.variant) : null;
      if (a.rider && kind && (kind.ride === 'kick' || kind.ride === 'board')) {
        // Stood on it, leaning into the pull.
        const s = a.rider.scale * (CHARACTERS[a.rider.type]?.scale ?? 1);
        this.seat.makeTranslation(0, kind.deck ?? 0.12, 0);
        this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), a.rider, standPose(this.stand, kind.feet!, kind.grips ? [kind.grips[0], kind.grips[1] - (kind.deck ?? 0), kind.grips[2]] : null, s, THREE.MathUtils.clamp(a.acc * 0.03, -0.1, 0.15)));
      } else if (a.rider) {
        if (!fine || a.load !== Load.Delivery) box(a, this.m, a.rattle);
        if (a.type === VehicleType.Bike) {
          // Pedalling: the cranks turn once for every two turns of the wheel (BIKE.gear), the feet with them.
          const crank = (a.d / (2 * Math.PI * BIKE.wheel)) * BIKE.gear * Math.PI * 2;
          const s = a.rider.scale * (CHARACTERS[a.rider.type]?.scale ?? 1);
          crankAt(this.m, a.color, crank);
          this.footing.down = footDown;
          this.footing.roll = a.lean + FOOT_LEAN * footDown;
          // Pulling away hard from a stop, up out of the saddle on the pedals till it's going (V37's standing up, V40).
          const rise = THREE.MathUtils.clamp((a.acc - 0.5) / 0.5, 0, 1) * (1 - THREE.MathUtils.smoothstep(Math.abs(a.speed), 2.5, 4.5)) * (1 - footDown);
          this.figures.add(this.rider.multiplyMatrices(this.m, this.bikeOffset), a.rider, pedalPose(this.pedal, crank, s, this.footing, rise));
        } else {
          const s = a.rider.scale * (CHARACTERS[a.rider.type]?.scale ?? 1);
          this.footing.down = footDown;
          this.footing.roll = a.lean + FOOT_LEAN * footDown;
          this.figures.add(this.rider.multiplyMatrices(this.m, this.riderOffset), a.rider, ridePose(this.ride, s, this.footing));
        }
      }
    }
    for (const f of [...this.fineCars, ...this.fineCycles]) if (!this.fineUsed.has(f)) f.hide();
    // The dark under the parked cars drawn in full, and under the ones loose in the street.
    if (under) {
      // (On the ground as it is there, and no lower than a square's paving is drawn, ISSUES V48: at v.z, 0 off a bridge,
      // the patch lay buried under whatever is drawn above the bare ground, a square's paving or a car park's asphalt
      // (3 to 5 cm up, where Terrain.heightAt still says 0), and no car parked there had one. On a road, as before.)
      const on = (v: Vehicle, hl: number) => (VFINE ? Math.max(groundPose(this.terrain, v.x, v.y, v.heading, hl * 0.6, v.z)[0], v.z + 0.05) : v.z);
      for (const v of this.fleet.nearParked) { const [hw, hl] = sizeOf(v); under.add(v.x, v.y, on(v, hl), v.heading, hw, hl); }
      for (const v of this.fleet.standalone) {
        if (v.overturned || v.knocked || !v.object) continue;
        const dx = v.x - this.eye.x, dy = v.y + this.eye.z;
        if (dx * dx + dy * dy > 70 * 70) continue;
        const [hw, hl] = sizeOf(v);
        under.add(v.x, v.y, on(v, hl), v.heading, hw, hl);
      }
      // The parked scooters and bikes close by too (ISSUES V48: the ridden ones had theirs, the rows at the kerb none).
      if (VFINE) {
        let n = 0;
        this.fleet.near(this.eye.x, -this.eye.z, 16, (v) => {
          if (!v.instance || !isCycle(v.type) || v.knocked || n++ >= 60) return;
          const [hw, hl] = sizeOf(v);
          under.add(v.x, v.y, on(v, hl), v.heading, hw, hl);
        });
      }
      under.end();
    }
    // Whoever sits waiting in a parked car near enough to be seen.
    for (const v of this.fleet.nearParked) {
      if (!v.occupied) continue;
      const dx = v.x - this.eye.x, dy = v.y + this.eye.z;
      if (dx * dx + dy * dy > DRIVER_DISTANCE * DRIVER_DISTANCE) continue;
      let look = this.occupants.get(v);
      if (!look) this.occupants.set(v, (look = driverLook(v.model)));
      const s = carLayout(v.model).seat;
      this.m.makeRotationY(v.heading).setPosition(v.x, v.z, -v.y);
      this.seat.makeTranslation(s.x, s.y - BODY.hipY, s.z);
      this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), look, CARS[v.model].cab ? DRIVING_CAB : WAITING);
    }
    // Drivers still sat in their cars after a crash knocked them out of traffic, until they get out.
    for (const v of this.fleet.standalone) {
      const o = v.object;
      if (!v.occupant || !o || v.driven || (v.type !== VehicleType.Car && v.type !== VehicleType.Bus)) continue;
      const dx = v.x - this.eye.x, dy = v.y + this.eye.z;
      if (dx * dx + dy * dy > DRIVER_DISTANCE * DRIVER_DISTANCE) continue;
      this.m.compose(o.position, o.quaternion, this.one);
      if (v.type === VehicleType.Bus) {
        // A bus's driver at the wheel and its passengers sat (in every other seat), until they get out.
        this.seat.makeTranslation(BUS_DRIVER.x, BUS_DRIVER.y - BODY.hipY, BUS_DRIVER.z);
        this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), v.occupant, DRIVING_CAB);
        (v.passengers ?? []).forEach((look, k) => {
          const h = BUS_SEATS[(k * 2) % BUS_SEATS.length];
          this.seat.makeTranslation(h.x, h.y - BODY.hipY, h.z);
          this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), look, BUS_SEATED);
        });
        continue;
      }
      const l = carLayout(v.model), s = l.seat;
      this.seat.makeTranslation(s.x, s.y - (l.ride ? 0 : BODY.hipY), s.z);
      this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), v.occupant, l.ride ? ridePose(this.ride, v.occupant.scale * (CHARACTERS[v.occupant.type]?.scale ?? 1)) : CARS[v.model].cab ? DRIVING_CAB : DRIVING);
      (v.passengers ?? []).forEach((look, k) => {
        this.seat.makeTranslation(-s.x, s.y - BODY.hipY + (k ? 0.02 : 0), s.z - (k ? 0.9 * CAR_SCALE : 0));
        this.figures.add(this.rider.multiplyMatrices(this.m, this.seat), look, PASSENGER);
      });
    }
    for (const w of this.wrecks) {
      const bikes = this.cycleMeshes[w.type]?.[w.variant] ?? this.meshes[w.type];
      const i = this.cycleCounts[w.type] ? this.cycleCounts[w.type][w.variant]++ : counts[w.type]++;
      if (i < bikes.instanceMatrix.count) {
        const airborne = w.air > 0 || w.vz > 0;
        this.e.set(w.flip, w.heading, airborne ? w.side * 0.6 * w.tip : w.side * LIE_ROLL * w.tip);
        // Around its middle while it flips; lying on its side once down.
        this.m.compose(this.p.set(w.x, w.z + w.air + (airborne ? 0.5 : LIE_LIFT * w.tip), -w.y), this.q.setFromEuler(this.e), this.one);
        bikes.setMatrixAt(i, this.m);
        bikes.setColorAt(i, w.color);
        if (this.cycleWheels[w.type]) cycleWheelsAt(w.type, w.variant, this.m, null, w.color);
        else wheelsAt(w.type, this.m, null, w.color);
        if (w.type === VehicleType.Bike) crankAt(this.m, w.color, 0);
        // The box stays strapped to the scooter.
        box(w, this.m);
      }
      if (!w.rider) continue;
      const pose = this.wreckPose;
      Object.assign(pose, STANDING);
      if (w.age < w.up + 0.5) {
        pose.down = w.age < w.up ? Math.min(1, w.age * 5) : 1 - (w.age - w.up) * 2;
        pose.armL = pose.armR = -2.2 * pose.down;
        pose.legL = 0.35 * pose.down;
      } else if (w.age < w.up + 6) {
        // Shaking a fist at the driver.
        pose.armR = -2.7 + Math.sin(w.age * 11) * 0.35;
        pose.armL = -0.3;
      }
      this.m.makeRotationY(w.rHeading).setPosition(w.rx, w.rz + w.rAir, -w.ry);
      this.figures.add(this.m, w.rider, pose);
    }
    for (const c of [...this.cars, this.buses]) {
      // The dents only go up while some car of the model has one (or just had).
      if (c.dented || c.wasDented) c.dents.needsUpdate = c.glassDents.needsUpdate = c.farDents.needsUpdate = true;
      const nf = Math.min(c.farCount, c.far.instanceMatrix.count);
      c.far.count = nf;
      c.far.visible = nf > 0;
      if (nf) {
        c.far.instanceMatrix.needsUpdate = c.farLamps.needsUpdate = c.farTraits.needsUpdate = true;
        if (c.far.instanceColor) c.far.instanceColor.needsUpdate = true;
      }
      const n = Math.min(c.count, c.body.instanceMatrix.count);
      c.body.count = c.glass.count = n;
      c.body.visible = c.glass.visible = n > 0;
      if (!n) continue;
      c.body.instanceMatrix.needsUpdate = c.glass.instanceMatrix.needsUpdate = c.lamps.needsUpdate = c.traits.needsUpdate = c.glassTraits.needsUpdate = true;
      if (c.body.instanceColor) c.body.instanceColor.needsUpdate = true;
    }
    for (const type of VEHICLE_TYPES) {
      const mesh = this.meshes[type];
      mesh.count = Math.min(counts[type], mesh.instanceMatrix.count);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const wheels = this.wheels[type];
      wheels.count = wheelCounts[type];
      wheels.instanceMatrix.needsUpdate = true;
      if (wheels.instanceColor) wheels.instanceColor.needsUpdate = true;
    }
    for (const type of [VehicleType.Ebike, VehicleType.Bike]) {
      this.cycleMeshes[type].forEach((m, k) => {
        m.count = Math.min(this.cycleCounts[type][k], m.instanceMatrix.count);
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
      this.cycleWheels[type].forEach((m, k) => {
        m.count = Math.min(this.cycleWheelCounts[type][k], m.instanceMatrix.count);
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
    }
    for (const [rim, w] of this.carWheels) {
      w.count = this.carWheelCounts.get(rim) ?? 0;
      w.visible = w.count > 0;
      w.instanceMatrix.needsUpdate = true;
      if (w.instanceColor) w.instanceColor.needsUpdate = true;
    }
    for (const mesh of this.loads.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.cranks.count = cranks;
    this.cranks.instanceMatrix.needsUpdate = true;
    if (this.cranks.instanceColor) this.cranks.instanceColor.needsUpdate = true;
  }

  // ---------- the player ----------

  private bodyDistance(a: Agent, x: number, y: number): number {
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
    const dx = x - a.x, dy = y - a.y;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    return Math.hypot(Math.max(Math.abs(lf) - a.spec.hl, 0), Math.max(Math.abs(lr) - a.spec.hw, 0));
  }

  /**
   * Pushes a circle (map space) at height z out of every AI vehicle on that
   * level. With `impact` (the player's car hitting it) the vehicle is shoved
   * a little and stops for a moment.
   */
  resolveCircle(pos: { x: number; y: number }, radius: number, impact = false, z = 0): void {
    for (const a of this.agents) {
      if (Math.abs(a.x - pos.x) > a.spec.hl + radius || Math.abs(a.y - pos.y) > a.spec.hl + radius || Math.abs(a.z - z) > LEVEL_GAP) continue;
      const hw = a.spec.hw, hl = a.spec.hl;
      const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
      const rx = -fy, ry = fx;
      const dx = pos.x - a.x, dy = pos.y - a.y;
      const lf = dx * fx + dy * fy, lr = dx * rx + dy * ry;
      const cf = Math.max(-hl, Math.min(hl, lf)), cr = Math.max(-hw, Math.min(hw, lr));
      const ox = lf - cf, or = lr - cr;
      const d = Math.hypot(ox, or);
      if (d >= radius) continue;
      let pf: number, pr: number;
      if (d > 1e-6) {
        pf = (ox / d) * (radius - d);
        pr = (or / d) * (radius - d);
      } else {
        const df = hl - Math.abs(lf), dr = hw - Math.abs(lr);
        if (df < dr) { pf = Math.sign(lf || 1) * (df + radius); pr = 0; }
        else { pr = Math.sign(lr || 1) * (dr + radius); pf = 0; }
      }
      const px = fx * pf + rx * pr, py = fy * pf + ry * pr;
      pos.x += px;
      pos.y += py;
      // The shove itself comes from strike(); here the driver just stops.
      if (impact) a.stunned = Math.max(a.stunned, 1.5);
    }
  }

  /** Closest AI vehicle on the level of height z whose body is within `reach` of the point. */
  nearest(x: number, y: number, reach: number, z = 0): { distance: number; type: VehicleType; speed: number } | null {
    const a = this.closest(x, y, reach, z);
    return a ? { distance: this.bodyDistance(a, x, y), type: a.type, speed: Math.hypot(...this.velocity(a, [0, 0])) } : null;
  }

  private closest(x: number, y: number, reach: number, z: number): Agent | null {
    let best: Agent | null = null, bestD = reach;
    for (const a of this.agents) {
      if (Math.abs(a.z - z) > LEVEL_GAP) continue;
      const d = this.bodyDistance(a, x, y);
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }

  /**
   * The nearest bike or scooter knocked over in traffic that lies still on its side, its rider gone
   * (for picking up, ISSUES P32): its index and how far its middle is; null if none within `reach`.
   */
  fallenNear(x: number, y: number, reach: number, z = 0): { index: number; distance: number } | null {
    let best: { index: number; distance: number } | null = null;
    this.wrecks.forEach((w, index) => {
      if (w.rider || w.air > 0 || w.vz > 0 || w.tip < 1 || Math.hypot(w.vx, w.vy) > 0.2 || Math.abs(w.z - z) > LEVEL_GAP) return;
      const distance = Math.hypot(w.x - x, w.y - y);
      if (distance < reach && (!best || distance < best.distance)) best = { index, distance };
    });
    return best;
  }

  /**
   * Takes a fallen bike or scooter (fallenNear) off the road for the player: where it lies, and
   * which way (its heading, and `side`: +1 lying over to its right). One landed upside down after a
   * somersault lies as one turned round, over to its other side.
   */
  takeFallen(index: number): { type: VehicleType; variant: number; color: THREE.Color; x: number; y: number; z: number; heading: number; side: number; load: Load; loadColor: THREE.Color | null } | null {
    const w = this.wrecks[index];
    if (!w) return null;
    this.wrecks.splice(index, 1);
    const over = Math.cos(w.flip) < 0;
    return { type: w.type, variant: w.variant, color: w.color, x: w.x, y: w.y, z: w.z, heading: over ? w.heading + Math.PI : w.heading, side: over ? -w.side : w.side, load: w.load, loadColor: w.loadColor };
  }

  /** Takes the closest AI vehicle (or the bus with id `only`) out of traffic for the player to drive (hijacking). */
  /** Who was sat in a parked car (to get out and run when it's taken), if anyone was drawn in it. */
  occupantOf(v: Vehicle): Look | undefined {
    return this.occupants.get(v);
  }

  hijack(x: number, y: number, reach: number, z = 0, only = 0): Hijacked | null {
    const a = only ? this.agents.find((o) => o.id === only) ?? null : this.closest(x, y, reach, z);
    if (!a) return null;
    this.releaseAll(a);
    this.agents.splice(this.agents.indexOf(a), 1);
    const [vx, vy] = this.velocity(a, [0, 0]);
    return { type: a.type, variant: a.variant, model: a.model, green: a.green, plate: a.plate, traits: a.traits, color: a.color, x: a.x, y: a.y, z: a.z, heading: a.heading, rider: a.rider ?? a.driver, passengers: a.passengers.filter((p) => !p.player).map((p) => p.look), vx, vy, dent: a.dent, health: a.health, load: a.load, loadColor: a.loadColor };
  }

  private busInfo(a: Agent, x: number, y: number): BusInfo {
    return {
      id: a.id, x: a.x, y: a.y, z: a.z, heading: a.heading, speed: a.speed, route: a.route,
      atStop: a.dwell > 0 && a.stops.length ? this.stopNames[a.stops[0].stop] : null,
      nextStop: a.stops.length ? this.stopNames[a.stops[0].stop] : null,
      distance: this.bodyDistance(a, x, y),
    };
  }

  /** The closest bus on the level of height z whose body is within `reach` of the point. */
  busNear(x: number, y: number, reach: number, z = 0): BusInfo | null {
    let best: Agent | null = null, bestD = reach;
    for (const a of this.agents) {
      if (a.type !== VehicleType.Bus || Math.abs(a.z - z) > LEVEL_GAP) continue;
      const d = this.bodyDistance(a, x, y);
      if (d < bestD) { bestD = d; best = a; }
    }
    return best ? this.busInfo(best, x, y) : null;
  }

  /** The bus with this id, or null once it has gone. */
  bus(id: number): BusInfo | null {
    const a = this.agents.find((o) => o.id === id && o.type === VehicleType.Bus);
    return a ? this.busInfo(a, a.x, a.y) : null;
  }

  /** Each bus in the traffic waiting at a stop with its doors open (ISSUES V32), nearest the camera first. */
  servingBuses(): ServingBus[] {
    const out: ServingBus[] = [];
    for (const a of this.agents) {
      if (a.type !== VehicleType.Bus || a.dwell <= 0 || !a.stops.length || a.doors < 0.9 || a.stunned > 0) continue;
      out.push({
        id: a.id, x: a.x, y: a.y, z: a.z, heading: a.heading, stop: a.stops[0].stop, open: a.doorsOpen, passengers: a.passengers,
        place: () => {
          const used = new Set(a.passengers.map((p) => p.seat));
          const seat = BUS_SEATS.findIndex((_, i) => !used.has(i));
          if (seat >= 0) return seat;
          const stand = BUS_STANDS.findIndex((_, i) => !used.has(100 + i));
          return stand >= 0 ? 100 + stand : null;
        },
        hold: (seconds) => { a.dwell = Math.max(a.dwell, 1.3 + seconds); },
      });
    }
    return out;
  }

  /** Where a passenger steps down: beside the front door, on the kerb side. */
  busDoor(id: number): { x: number; y: number; z: number } | null {
    const a = this.agents.find((o) => o.id === id);
    if (!a) return null;
    const fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
    // Right of travel is (fy, -fx) on the map.
    return { x: a.x + fx * BUS.frontDoor + fy * (a.spec.hw + 0.7), y: a.y + fy * BUS.frontDoor - fx * (a.spec.hw + 0.7), z: a.z };
  }

  // ---------- the player on a bus, and in a taxi (ISSUES P49) ----------

  /** Holds a bus where it stands, front door open, for `seconds` more (the player walking up to it, stepping on or off); false if it's gone. */
  holdBus(id: number, seconds: number): boolean {
    const a = this.agents.find((o) => o.id === id && o.type === VehicleType.Bus);
    if (!a) return false;
    a.letIn = Math.max(a.letIn, seconds);
    return true;
  }

  /** How far open a bus's doors are (0..1), or -1 if it's gone. */
  busDoors(id: number): number {
    return this.agents.find((o) => o.id === id && o.type === VehicleType.Bus)?.doors ?? -1;
  }

  /** Where the player would go on the bus: a free window seat on the low floor (near the door first), another seat, else a place to stand; null if it's full or gone. */
  placeFor(id: number): number | null {
    const a = this.agents.find((o) => o.id === id && o.type === VehicleType.Bus);
    if (!a) return null;
    const used = new Set(a.passengers.map((p) => p.seat));
    // On the low floor (not up over the front wheel, behind the panel between the windows there), by a window, nearest the door.
    const S = BUS_SEATS, order = S.map((_, i) => i).filter((i) => S[i].z > -1.9 && S[i].z < 2.9)
      .sort((i, j) => (Math.abs(S[j].x) > 0.6 ? 1 : 0) - (Math.abs(S[i].x) > 0.6 ? 1 : 0) || Math.abs(S[i].z - BUS.frontDoor) - Math.abs(S[j].z - BUS.frontDoor));
    const seat = order.find((i) => !used.has(i));
    if (seat !== undefined) return seat;
    const k = BUS_STANDS.findIndex((_, i) => !used.has(100 + i));
    return k >= 0 ? 100 + k : null;
  }

  /** The player sat (or stood) in that place on the bus, drawn there with the rest. */
  seatPlayer(id: number, seat: number): boolean {
    const a = this.agents.find((o) => o.id === id && o.type === VehicleType.Bus);
    if (!a) return false;
    a.passengers = a.passengers.filter((p) => !p.player && p.seat !== seat);
    a.passengers.push({ look: HERO_LOOK, seat, player: true });
    this.keepIn(a);
    return true;
  }

  /** Buses the player boarded already past the last turning before a way out of town (keepIn couldn't help): for the checks. */
  boundOut = 0;

  /**
   * The bus the player just boarded, its way already laid as far as HORIZON ahead: if that way goes out of town
   * (outFor), it is laid again from the last junction before it the bus can still choose at, short of where it has to
   * start braking, so it turns off there instead (ISSUES V45 甲批收尾). False if it is already past that junction (counted
   * in boundOut; the player is then put back at the town's edge as before, main.ts).
   */
  keepIn(a: Agent): boolean {
    const k = a.legs.findIndex((l, i) => i > 0 && this.outFor(a, l.leg) && !this.outFor(a, a.legs[i - 1].leg));
    if (k < 0) {
      if (!a.legs.length || !this.outFor(a, a.legs[0].leg)) return true;
      this.boundOut++;
      return false;
    }
    const j = k - 1, p = a.legs[j], stop = a.d + (a.speed * a.speed) / 6 + a.spec.hl + 3;
    let cut: number;
    if (j > 0 && p.d0 > stop) cut = p.d0;
    else if (p.d1 > stop) cut = p.d1;
    else { this.boundOut++; return false; }
    // Let go of the junctions on the way given up, and the stops along it.
    const dropped = new Set(a.legs.slice(j).flatMap((l) => [l.junction, ...(l.through ?? [])]).filter((n) => n >= 0));
    for (const h of a.held) if (dropped.has(h.node)) {
      const list = this.holds.get(h.node);
      if (list) this.holds.set(h.node, list.filter((o) => o.agent !== a));
    }
    a.held = a.held.filter((h) => !dropped.has(h.node));
    a.stops = a.stops.filter((st) => st.d < cut);
    a.path.cut(cut);
    a.legs.length = j + 1;
    p.ahead = undefined;
    p.junction = -1;
    p.through = undefined;
    p.curve = [];
    if (cut === p.d0) {
      this.layLeg(a, p, p.from);
      this.appendLane(a, p, p.from);
    } else if (p.back) {
      // (Its lane cut short for a turn's arc, turnShape: on to the lane's end again.)
      const L = p.leg.edge.line.length;
      this.graph.point(p.leg, L - this.cut(this.graph.endNode(p.leg), L), p.exit, tmp);
      a.path.push(tmp[0], tmp[1]);
      p.d1 = p.d2 = a.path.length;
      p.back = 0;
    } else p.d2 = p.d1;
    a.ending = false;
    this.plan(a);
    return true;
  }

  /** The bus's driver, taken out of the seat (pulled out by the player): who they were. */
  dropDriver(id: number): Look | null {
    const a = this.agents.find((o) => o.id === id);
    if (!a) return null;
    const look = a.driver;
    a.driver = null;
    return look;
  }

  /** The player gets up out of their seat on the bus. */
  unseatPlayer(id: number): void {
    const a = this.agents.find((o) => o.id === id);
    if (a) a.passengers = a.passengers.filter((p) => !p.player);
  }

  /**
   * Straight on to the next stop (skipping the ride, ISSUES P49): the bus is put where it stops there,
   * pulled in with its doors about to open. Plans its way on as far as `reach` m to find one. Returns the
   * stop's name and how far the bus went (m), or null if there's no stop within reach.
   */
  skipToStop(id: number, reach = 2500): { stop: string; distance: number } | null {
    const a = this.agents.find((o) => o.id === id && o.type === VehicleType.Bus);
    if (!a || a.stunned > 0 || Math.hypot(a.kvx, a.kvy) > 0.2) return null;
    // (One it is stopped at now doesn't count: the one after.)
    if (a.dwell > 0) {
      a.dwell = 0;
      a.stops.shift();
    }
    while (!a.stops.length || a.stops[0].d - DOOR_AHEAD < a.d + 5) {
      if (a.stops.length) { a.stops.shift(); continue; }
      // (Not on over a moat bridge with the player aboard: the next stop would be out of town, keepIn.)
      if (a.ending || a.path.length > a.d + reach || this.outFor(a, a.legs[a.legs.length - 1].leg) || !this.planNext(a)) return null;
    }
    const next = a.stops[0];
    // (Nor on to a stop beyond a leg out of town with the player aboard: that would put them over the bridge, keepIn.)
    if (a.legs.some((l) => l.d1 > a.d && l.d0 < next.d && this.outFor(a, l.leg))) return null;
    const from = a.d;
    // Let go of any junction it was holding.
    this.releaseAll(a);
    a.d = next.d - DOOR_AHEAD;
    a.speed = a.acc = 0;
    a.kx = a.ky = a.yaw = 0;
    a.pulling = true;
    a.bias = a.targetBias = next.pull;
    a.dwell = DWELL[0] + Math.random() * DWELL[1];
    // Whatever was in the way there drives on out of it.
    const at = a.path.sample(a.d, tmp);
    a.x = at[0];
    a.y = at[1];
    for (const o of this.agents) if (o !== a && Math.hypot(o.x - a.x, o.y - a.y) < a.spec.hl + o.spec.hl + 1) this.vanishing.add(o.id);
    while (a.legs.length > 1 && a.legs[0].d2 < a.d - 30) a.legs.shift();
    return { stop: this.stopNames[next.stop], distance: a.d - from };
  }

  /** A taxi on the road near a point with no fare in it, to hail (its id), or 0. */
  taxiNear(x: number, y: number, reach: number, z = 0): number {
    let best = 0, bestD = reach;
    for (const a of this.agents) {
      if (a.type !== VehicleType.Car || CARS[a.model]?.extra !== 'taxi' || !a.driver || a.passengers.some((p) => p.seat === 1) || Math.abs(a.z - z) > LEVEL_GAP) continue;
      const d = this.bodyDistance(a, x, y);
      if (d < bestD) { bestD = d; best = a.id; }
    }
    return best;
  }

  /** A vehicle taken out of traffic (a taxi gone off with the player in it). */
  remove(id: number): void {
    this.vanishing.add(id);
  }

  /** Vehicles to take out of traffic quietly at the next update (ids). */
  private readonly vanishing = new Set<number>();

  /** Calls fn for each AI vehicle on the level of height z near a point, with its footprint as a centre, heading and half extents. */
  /**
   * A car on the move on a 大马路 or 小马路 within `r` of (x, y), the nearest, for the title's camera to
   * follow (ISSUES P50; a lane's too narrow to follow down): its id, or 0.
   */
  carToFollow(x: number, y: number, r: number): number {
    let best = 0, bestD = r;
    for (const a of this.agents) {
      if (a.type !== VehicleType.Car || Math.abs(a.speed) < 4 || (a.legs[0]?.leg.edge.k ?? RoadClass.Minor) > RoadClass.Medium) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestD) { bestD = d; best = a.id; }
    }
    return best;
  }

  /** Where one of the traffic is, or null once it has gone. */
  whereIs(id: number): { x: number; y: number; z: number; heading: number } | null {
    const a = this.agents.find((o) => o.id === id);
    return a ? { x: a.x, y: a.y, z: a.z, heading: a.heading } : null;
  }

  forEachNear(x: number, y: number, r: number, fn: (x: number, y: number, heading: number, hw: number, hl: number, speed: number) => void, z = 0): void {
    for (const a of this.agents) {
      if (Math.abs(a.x - x) > r || Math.abs(a.y - y) > r || Math.abs(a.z - z) > LEVEL_GAP) continue;
      fn(a.x, a.y, a.heading, a.spec.hw, a.spec.hl, a.speed);
    }
  }
}
