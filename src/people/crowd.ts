import * as THREE from 'three';
import { RoadClass, RoadStandard } from '../world/types';
import type { WallCollider } from '../world/collision';
import { walkWidth } from '../world/pavements';
import { KERB_HEDGE } from '../world/greenBelts';
import type { Deck, Terrain } from '../world/terrain';
import type { GraphEdge, Leg, RoadGraph } from '../world/roadGraph';
import type { Fleet, Mover, Vehicle } from '../vehicles/fleet';
import { LEVEL_GAP, UNDOCK_BACK, UNDOCK_TIME, contact, sizeOf } from '../vehicles/fleet';
import { VehicleType, isCycle } from '../vehicles/models';
import type { PlayerState, ServingBus, Traffic } from '../vehicles/traffic';
import { BUS } from '../vehicles/bus';
import type { Crosswalk, Signals } from '../vehicles/signals';
import { CHARACTERS } from './characters';
import { carLayout } from '../vehicles/cars';
import { FigureBatch, LONERS, STANDING, companionLook, randomLook, walkPose, type Look, type Pose } from './figures';
import { BODY } from './body';
import { ARMS_FOLDED, CARRYING, ON_PHONE, WALKING, gaitPose, mocapClip, newMocapPose, ownStyle, stepPhase, type Gait, type MocapPose } from './mocap';
import { CALM, Carriage } from './motion';
import { tooHurt, type Ragdoll, type Ragdolls } from './ragdoll';
import type { Flames } from '../vehicles/fire';
import { Swimmer, type WaterExits } from './swim';
import { RAIN } from '../world/weather';
import { quality } from '../quality';
import { hourShare } from '../world/clock';
import { STRIKE_LANDS, newHandAims, staggerArms, strikePose, type Strike } from './moves';
import type { HallWay } from '../world/danceHall';
import { queueWanted, type QueueLine } from '../world/scenicGates';

// Pedestrians on the sidewalks, pedestrian streets (观前街, 平江路) and
// footways near the player. Each walks after a point that moves along its
// street, looks a couple of metres ahead and bears off round whatever stands
// in the way (stone balls, parked bikes and cars, what stands outside the
// shops, hedges), slides along walls, steps around the player and other
// people, and gets bowled over (then runs off) when the player drives into them.
// People keep off the carriageways: each street is walked only up to where
// the cross streets' carriageways begin, roads are crossed at the corners
// (waiting for the lights at signalled crossroads), never down the median of
// a dual carriageway, and turning back means turning round on the same side.

const TARGET = 90;
/** Fewer people out in the rain (ISSUES B82): at full rain, this share of them stays in. */
const RAIN_AWAY = 0.55;
/**
 * How many are out by the hour (ISSUES P66, user 11-30「越晚路人越少，一直到第二天早上才慢慢变多」): the share of
 * TARGET at each whole hour 0–23, straight between. Late evening thins out, the small hours are near empty, the
 * old folk out for their morning walk from five, the streets full again by eight.
 */
const BY_HOUR = [0.16, 0.08, 0.04, 0.03, 0.03, 0.07, 0.25, 0.55, 0.85, 0.9, 0.9, 0.95, 1, 0.95, 0.9, 0.9, 0.95, 1, 1, 1, 0.9, 0.7, 0.45, 0.28];
/** The share of TARGET out at `minutes` past midnight. */
export function outByHour(minutes: number): number {
  return hourShare(BY_HOUR, minutes);
}
// (100 / 130 till 11-02, B93: the same ninety people over a smaller round make the street in view as full as 台北狂飆's.)
const SPAWN_RADIUS = 80;
const DESPAWN_RADIUS = 110;
/** People may appear in view only beyond this distance. */
const VISIBLE_SPAWN = 55;
/** A moat bridge's stub to the street it meets is shorter than this (m): its pavement leads only to the deck (canWalk). */
const BRIDGE_STUB = 25;
/** A street shorter than this (m) left with no walkable street at either end next to a bridge stub is not walked (canWalk). */
const STRANDED = 30;
const RADIUS = 0.3;
const RUN_SPEED = 4.2;
/** Quick steps out of a vehicle's way. */
const DODGE_SPEED = 3.4;
/** The quickest a shove sends someone off (m/s, ISSUES P24). */
const SHOVED = 3;
/** A person's mass, a car's being 1 (about 70 kg). */
export const PERSON_MASS = 0.055;
/**
 * Hit by something closing at more than this (m/s), someone is knocked off their feet (ISSUES P25);
 * slower, they're pushed and stagger.
 */
const KNOCK_DOWN = 2.2;
/**
 * How quickly people change pace (m/s²) and the way they're going (rad/s): walking they ease into
 * their pace and slow to a stop rather than at once, and turn a corner in a step or two; jumping
 * out of the way or running off, quicker.
 */
const WALK_ACCEL = 2.5;
const RUN_ACCEL = 8;
const WALK_TURN = 8;
const RUN_TURN = 12;
/** Posed and drawn within this of the camera whatever the view (m), and out to this beyond its edges (m, for their shadows). */
const SEEN_NEAR = 12;
/** Beyond this (m, as |dx| + |dy|) and out of view, a walker is stepped every other frame (ISSUES F19). */
const LAZY_FROM = 45;
/** On the low tier, walkers beyond this (m, |dx|+|dy|) are stepped every other frame whether seen or not (ISSUES F21); those near the player keep every frame. */
const LAZY_NEAR = 25;
/** Whether people walk in company (ISSUES B100); off to measure the checks without them. */
const PARTIES = true;
/** Within this (m) a walker glances at the player going by (ISSUES P55). */
const GLANCE_FROM = 7;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const SEEN_MARGIN = 3.5;
/** Turning to face the way they go, at most (rad/s). */
const TURN = 6;
/** How far ahead (m) people look for something in their way, and how often (s). */
const LOOK_AHEAD = 2.6;
/** How far ahead (m) a walker sees someone coming the other way on their line and bears off (ISSUES P57). */
const ONCOMING = 3.5;
const LOOK_EVERY = 0.25;
/** Turns (rad) tried, either way, to get round something in the way. */
const VEERS = [0.35, 0.7, 1.05, 1.4, 1.75];
/**
 * Getting somewhere means getting this much (m) closer to where they're going than they have yet
 * been, or, walking, this far (m) from where they were: jostled in a crowd, the gap shrinks a hair
 * now and then without them getting anywhere, and they stood there turning about for good (ISSUES P54).
 */
const HEADWAY = 0.3;
const STRAY = 1.5;
/**
 * The point walked toward along a street is kept at least LEAD_MIN (m) ahead of a walker along it, put LEAD (m) ahead
 * when it falls short: left behind them (a new street's start at a corner they'd come past, a point that moved on
 * while they were held up), they turned back for it and walked a little loop round it (ISSUES P62).
 */
const LEAD_MIN = 0.6, LEAD = 1.2;
/** The longest link inside a junction walked on past to the streets at its far end (m, ISSUES P62). */
const JUNCTION_LINK = 25;
/** The least pavement (m) a street needs between the carriageways at its ends to be walked along (ISSUES P62). */
const SHORT_SPAN = 2;
/**
 * How far (m, to a person's middle) parked two-wheelers keep someone squeezing out between them, and
 * for how long (s): the footprints of a row parked close fill the gaps a person edges through sideways.
 */
const SQUEEZE = 0;
const SQUEEZE_TIME = 3;
/** Held up this long (s) by a parked two-wheeler just ahead, they edge through first, before turning back (ISSUES P62). */
const EDGE_AFTER = 0.8;

/** How far clear (m, to a person's middle) of what stands outside a shop people pass when bearing off round it. */
const PROP_BERTH = 0.55;
/** Nobody's middle comes nearer than this to what stands at a shop's door (m): their body against it (ISSUES P62). */
const PROP_CLEAR = 0.52;
const cellKey = (i: number, j: number) => i * 100003 + j;

const State = { Walk: 0, Down: 1, Flee: 2, Dodge: 3 } as const;
type State = (typeof State)[keyof typeof State];

interface Ped {
  x: number;
  y: number;
  /** Height of the ground under them (a bridge's hump). */
  z: number;
  /** Current speed (m/s); traffic reads it to tell standing from walking. */
  speed: number;
  look: Look;
  leg: Leg;
  /** Distance of the walked-toward point along the leg, and its sideways offset (right of travel). */
  t: number;
  offset: number;
  pace: number;
  heading: number;
  phase: number;
  state: State;
  timer: number;
  /** Slide velocity while knocked down, or run direction while fleeing or dodging. */
  vx: number;
  vy: number;
  down: number;
  /**
   * Seconds without getting anywhere: walking, without getting STRAY from where they last were (`fromX`,
   * `fromY`); otherwise without getting closer to where they're going (by HEADWAY) than `lastGap`.
   * Times given up walking since (ISSUES P54).
   */
  stuck: number;
  lastGap: number;
  fromX: number;
  fromY: number;
  giveUps: number;
  /** Edged through between parked two-wheelers in their way since they last got anywhere (ISSUES P62). */
  edged: boolean;
  /** Nowhere to walk from where they are (between a moat bridge's lanes): taken away like anyone out of range (P62). */
  lost?: boolean;
  /** Seconds left squeezing out between parked e-bikes and bikes, having got hemmed in by them (ISSUES P54). */
  squeeze: number;
  /** Walking with someone (ISSUES B100): who leads, and where this one keeps, right of them (m; 0: a step behind). */
  party: Ped | null;
  partyOff: number;
  pose: Pose;
  /** How they get about by the motion-captured clips (mocap.ts), and their pose from them. */
  gait: Gait;
  mocap: MocapPose;
  /** Speed eased for the steps (m/s), and seconds into their standing clip. */
  gaitSpeed: number;
  idle: number;
  /** Seconds into getting up off the ground by the clip (-1: not lying there by it). */
  rise: number;
  /**
   * Points to walk to before carrying on along the leg: round a street
   * corner, or to the end of a zebra crossing, waiting there for the lights.
   */
  route: Waypoint[];
  /** Seconds waited at the kerb for the lights. */
  waited: number;
  /** The route goes over a street's carriageway (at a corner, or a zebra crossing): off the kerb is allowed until it's walked (ISSUES P36). */
  crossing: boolean;
  /**
   * That crossing is over a side street at a corner, not on a zebra: a 大马路's kerb still holds them (stepping aside for a
   * car turning into 吴直殿巷, one crossing its mouth was out on 养育巷's carriageway (-391,-153), ISSUES P62).
   */
  sideCross: boolean;
  /** Turn (rad, + = left) off the way to the walked-toward point, round something in the way; seconds until it's looked at again. */
  veer: number;
  veerTimer: number;
  /** Their velocity on their feet (m/s, map x and y), which changes no quicker than a body can. */
  mvx: number;
  mvy: number;
  /** Leaning into turns, forward and back as they speed up and slow down. */
  carriage: Carriage;
  /** In view (or near the camera) this frame: only then are they posed and drawn (ISSUES F9). */
  seen: boolean;
  /** Out of view and well off: stepped every other frame (which, by `lazyPhase`), the time owed carried over (ISSUES F19). */
  owed: number;
  lazyPhase: number;
  /** A glance at the player passing (ISSUES P55): how long they have been looking (> 0), or have to look away for (< 0); how much they care to (0.4–1). */
  glance: number;
  curious: number;
  /** Knocked down: limp (ragdoll.ts) until back on their feet. */
  rag: Ragdoll | null;
  /** Waiting at a bus stop (ISSUES V32): where they stand and face, and the bus they're getting on (its id, 0 none). */
  bus: { stop: number; x: number; y: number; face: number; boarding: number } | null;
  /** Taking a public bike out of its dock to ride off on it (ISSUES V39). */
  dock: DockRide | null;
  /** Going to a dance hall or coming out of it (ISSUES B121). */
  hall: HallTrip | null;
  /**
   * In a visitor queue: which line, their place in it (0 the front), and `leg` -1 queuing, then
   * the waypoint they are walking toward, -2 gone into the museum.
   */
  queue: { line: number; slot: number; leg: number; give: number; tour?: number; stopFor?: number } | null;
  /** Knocked down or shoved by the player (ISSUES P39): once up again they go and have it out with them. */
  wronged: boolean;
  /**
   * Having it out with the player: walking up to them (to the driver's door), standing there arguing,
   * or shouting after them as they drive off; seconds left at it and at arguing, and their own way of
   * getting about to go back to.
   */
  argue: { mode: 'go' | 'talk' | 'shout'; timer: number; talk: number; shout: number; gait: Gait } | null;
  /** Stood round someone knocked down, watching (ISSUES P40). */
  watch: Watch | null;
  /**
   * Too near a fire (ISSUES V36): the heat soaked up (catching at 1), and seconds left with their
   * clothes alight; where the fire they run from is.
   */
  scorch: number;
  burn: number;
  fleeFrom: { x: number; y: number } | null;
  /** In the water (ISSUES P41): swimming for the way out, and climbing out of it. */
  swim: Swimmer | null;
  /** Hit or shoved by the player (ISSUES P44): what they'll do once steady again; seconds left reeling from it. */
  grudge: 'fight' | 'flee' | 'argue' | null;
  reel: number;
  /**
   * Squaring up to the player (ISSUES P44): seconds left at it, till the next swing, how far through
   * the swing being thrown (-1 none) and which, whether it has landed, swings thrown; their own way
   * of getting about to go back to.
   */
  fight: { timer: number; wait: number; swing: number; kind: Strike; landed: boolean; swings: number; gait: Gait; palms: ReturnType<typeof newHandAims> } | null;
  /** Times they've been floored in a fight with the player: once is mostly enough. */
  floored: number;
}
/** Seconds someone's clothes burn: running for the first few, then down and rolling it out. */
const BURN = 5.5;
const BURN_RUN = 2.2;
/** Walking within this of a fire's flames (m), they keep away; within the near reach, it catches them. */
const FIRE_KEEP = 5;

/**
 * Watching someone knocked down (ISSUES P40): where they are (null: gone), and whether they're up
 * again; how far off this one stands and a little round from straight towards them; seconds left at
 * it in all and once they're up; the spot stood at (picked again every so often as the body slides
 * or they get up and go); and their own way of getting about to go back to.
 */
interface Watch {
  at: () => { x: number; y: number; up: boolean } | null;
  ring: number;
  round: number;
  timer: number;
  after: number;
  sx: number;
  sy: number;
  every: number;
  gait: Gait;
}
/** Who comes to watch: within this of the one knocked down (m; knocked off a bike or scooter, less), and how many of them. */
const WATCH_FROM = 16;
const WATCH_FROM_CYCLE = 9;
const WATCH_SHARE = 0.7;

/** Arguing (ISSUES P39): their own walk, stood talking with their hands, the gestures made bigger. */
function arguing(g: Gait): Gait {
  return { ...g, kind: undefined, idle: 'Idle_Talking_Loop', calm: 0, calmArms: true, armR: undefined, idleScale: 1.45 };
}
/** How near (m) the one they're arguing with they stop, on foot; and how far off they give up on them. */
const ARGUE_NEAR = 1.3;
const ARGUE_FAR = 30;
/**
 * Fighting back (ISSUES P44): who squares up when hit or shoved by the player (men short of old age
 * more often than anyone; a share of each), how near they stand to swing (m), how long a swing takes
 * (s) and what it puts into the player (m/s), and how long they keep at it, how many swings at most,
 * how far off they let the player go.
 */
const FIGHT_SHARE = { punch: { man: 0.45, other: 0.08 }, shove: { man: 0.3, other: 0.04 } };
const FIGHT_NEAR = 0.95, SWING_T = 0.5, SWING_DV = { jab: 1.4, hook: 1.8 }, FIGHT_TIME = 14, FIGHT_SWINGS = 6, FIGHT_FAR = 14;
/** Seeing a blow land within this (m), those walking by may run off (this share). */
const SCARE_FROM = 10, SCARE_SHARE = 0.35;
/** Reeling back from a blow (m/s), for a quarter of a second plus 0.08 s for each m/s of it. */
const REEL_SPEED = 1.2;
const FISTS: [number, number] = [1, 1];

/** A bus stop as people wait at it: the front of its shelter, along the kerb (ux, uy) and toward the road (nx, ny). */
interface Shelter {
  x: number;
  y: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  /** On a planted island between the bus lane and the cycle lane (岛式车站), not the pavement. */
  island: boolean;
}

/**
 * The public bike docks (ISSUES V39): how near the player (m) people come by to ride a bike off, how likely each bike
 * is to be taken at a look (every STOP_EVERY s: a dock of eight loses one about every 30 s), and how far from the
 * player and out of sight an empty lock gets a bike brought back.
 */
const DOCK_RADIUS = 70;
const DOCK_TAKE = 0.006;
const DOCK_REFILL = 40;
/** How long (s) someone stands at the lock touching their card, and the longest they try to get to the bike or set off. */
const UNLOCK_TIME = 1.6;
const DOCK_GIVE_UP = 20;

/** Taking a public bike from its dock (ISSUES V39): which, where to stand to unlock it, the way they'll ride off, and how far on. */
interface DockRide {
  bike: Vehicle;
  /** Where they stand by its back wheel to unlock it. */
  sx: number;
  sy: number;
  /** The way they ride off along the street, and where the bike is swung round to (scene heading h1). */
  dx: number;
  dy: number;
  x1: number;
  y1: number;
  h1: number;
  stage: 'go' | 'unlock' | 'pull' | 'off' | 'gone';
  timer: number;
}

/** How many wait at a stop (at most), how near the player (m) stops get people waiting, and how often they're topped up (s). */
const STOP_CROWD = 5;
/** Half a bus shelter's length (busStops.ts L). */
const SHELTER_HALF = 3.6;
const STOP_RADIUS = 85;
const STOP_EVERY = 1.5;
/** Out from the bus's side (m) where people get on and off, and how close (m) to the door they step up. */
const DOOR_OUT = BUS.hw + 0.55;
const STEP_UP = 0.5;
/** Seconds between people getting off by the middle door. */
const ALIGHT_EVERY = 0.9;
/** Seconds after the doors open that those waiting set off for them, and the longest a bus waits for people getting on and off. */
const BOARD_WITHIN = 8;
const MAX_HOLD = 25;

/**
 * Going to the dance hall, or coming out (ISSUES B121): `up` going in. `leg`: -1 walking over to its door; then the
 * point of the way in (or out) being walked to, through the door and up (or down) the stairs, by script, no walls in
 * the way; -2 gone in up the stairs. `give`: seconds left getting to the door before giving up.
 */
interface HallTrip {
  way: HallWay;
  up: boolean;
  leg: number;
  give: number;
}
/** How near the player (m) the dance hall has people coming and going; how far along the pavement newcomers appear from. */
const HALL_RADIUS = 110;
const HALL_FROM = [16, 40];
/** Of those coming or going, the share in pairs. */
const HALL_PAIRS = 0.35;
/** How near the player (m) the museum has its queue; how far behind its tail newcomers come from. */
const QUEUE_RADIUS = 130;
const QUEUE_FROM = [12, 35];
/** Seconds someone keeps trying to get to their place in the queue (held up behind something) before giving it up. */
const QUEUE_GIVE_UP = 60;

/** A point on the way; `cross`: wait here until people may set off over this crossing. */
interface Waypoint {
  x: number;
  y: number;
  cross?: Crosswalk;
  /** Reached within this (m; 1.2 if not set): close round something in the way. */
  near?: number;
}

const tmp = [0, 0, 0, 0];

/** Getting up off the ground (UAL2), lying on the back to start with. */
const GET_UP = 'LayToIdle';
/** Walking turns into running about here (m/s; mocap.ts): someone carrying something lets go with one arm. */
const CARRY_RUN = 2;

/**
 * How someone gets about by the clips, from the kind of person and a number 0..1: carrying a box or
 * a melon, some phone holders talking on it rather than reading it, some standing with their arms
 * folded (more of the old).
 */
function gaitFor(look: Look, u: number): Gait {
  const ch = CHARACTERS[look.type];
  let g = WALKING;
  if (ch?.hold === 'parcel' || ch?.hold === 'melon') g = CARRYING;
  else if (ch?.hold === 'phone') g = u < 0.4 ? ON_PHONE : WALKING;
  else if (!ch?.hold && u < (ch?.age === 'old' ? 0.45 : 0.2)) g = ARMS_FOLDED;
  // Each walks and stands in their own way: the CMU database's different people (bake-cmu.mjs).
  const who = STYLES[ch?.age === 'old' ? (ch.sex === 'f' ? 'oldF' : 'oldM') : ch?.sex === 'f' ? 'f' : 'm'];
  const v = (u * 7.31) % 1;
  return ownStyle(g, who.walk[Math.floor(v * who.walk.length)], who.idle[Math.floor(((u * 3.17) % 1) * who.idle.length)]);
}

/** Walks and ways of standing about, by who someone is (clip names in mocap-cmu.bin): the old walk steadily, no quicker. */
const STYLES = {
  m: { walk: ['cmu_walk', 'cmu_walk_b', 'cmu_walk_d', 'cmu_walk_e', 'cmu_walk_f', 'cmu_walk_g', 'cmu_walk_quick'], idle: ['cmu_wait', 'cmu_wait_bus'] },
  f: { walk: ['cmu_walk_woman', 'cmu_walk_woman_b', 'cmu_walk_c'], idle: ['cmu_stand_woman', 'cmu_stand_woman_b'] },
  oldM: { walk: ['cmu_walk_e', 'cmu_walk_c'], idle: ['cmu_wait'] },
  oldF: { walk: ['cmu_walk_woman_b'], idle: ['cmu_stand_woman_b'] },
};

export class Crowd {
  readonly peds: Ped[] = [];
  private readonly sidewalks = new Map<number, number>();
  /** Each edge's walked stretch from its a end (span), worked out once. */
  private readonly spans = new Map<number, [number, number]>();
  private readonly walkable = new Map<number, boolean>();
  private readonly stranded = new Map<number, boolean>();
  /** Streets around the player: the stretch [from, to] of each inside the spawn radius, and how busy it should be. */
  private candidates: { edge: GraphEdge; from: number; to: number; weight: number }[] = [];
  private candidateTimer = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly pos = { x: 0, y: 0 };
  private readonly c4 = [0, 0, 0, 0];
  /** Bodies go limp here when knocked down (main.ts sets it); without, they slide over as before. */
  ragdolls: Ragdolls | null = null;
  /** Where a burning person's flames are drawn (main.ts sets it, ISSUES V36). */
  flames: Flames | null = null;
  /** The ways out of the water, for anyone who ends up in it (main.ts sets it, ISSUES P41). */
  exits: WaterExits | null = null;
  /**
   * What stands outside the shops (ShopFronts.colliders: x1, y1, x2, y2, height per wall), in 4 m
   * cells: people bearing off round something keep PROP_BERTH clear of it, not just out of it (ISSUES P36).
   */
  private readonly propCells = new Map<number, number[]>();
  private props: number[] = [];
  /** Bus stops (WorldData.busStops order) and the state of each bus being got on and off (by its id). */
  private shelters: (Shelter | null)[] = [];
  private stopTimer = 0;
  private readonly serving = new Map<number, { off: number; next: number; seen: number }>();
  private islandAt: (x: number, y: number) => boolean = () => false;
  /** The game's clock (minutes), for the dance hall's hours (main.ts sets it each frame). */
  minutes = 12 * 60;
  /** Places shut at a time of day (the gardens after closing, scenicGates.ts gardensShut; ISSUES B220): no one is set walking there. */
  shut: ((x: number, y: number, minutes: number) => boolean) | null = null;
  private isShut(e: GraphEdge): boolean {
    const p = e.line.pts, m = (p.length >> 2) << 1;
    return !!this.shut && this.shut(p[m], p[m + 1], this.minutes);
  }
  private halls: { way: HallWay; come: number; go: number; pair: Look | null }[] = [];
  private queues: { line: QueueLine; admit: number; join: number; nextTour: number }[] = [];
  /** The day of the week (0 Sunday), for the museum's Mondays (main.ts sets it with the clock). */
  weekday = 3;

  /** Visitor queues at the museum and garden. */
  setQueues(lines: QueueLine[]): void {
    this.queues = lines.map((line) => ({ line, admit: 3, join: 1, nextTour: 0 }));
  }

  /** The dance hall's ways in and out (world/danceHall.ts, ISSUES B121). */
  setHalls(ways: HallWay[]): void {
    this.halls = ways.map((way) => ({ way, come: 1, go: 3, pair: null }));
  }

  setBusStops(data: number[], stride: number, islandAt: (x: number, y: number) => boolean): void {
    this.shelters = [];
    this.islandAt = islandAt;
    const P = [0, 0, 0, 0];
    for (let i = 0; i + stride - 1 < data.length; i += stride) {
      const x = data[i], y = data[i + 1], face = data[i + 2];
      if (!this.traffic.servedStops.has(this.shelters.length)) { this.shelters.push(null); continue; }
      // Along the kerb as traffic reads it; toward the road is toward the street it stands beside.
      const ux = Math.sin(face), uy = -Math.cos(face);
      let nx = uy, ny = -ux, best = Infinity;
      this.graph.forEachNear(x, y, 14, (e, along, d) => {
        if (e.k > RoadClass.Minor || e.elevated || d >= best) return;
        best = d;
        this.graph.point({ edge: e, dir: 1 }, along, 0, P);
        if ((P[0] - x) * nx + (P[1] - y) * ny < 0) { nx = -nx; ny = -ny; }
      });
      this.shelters.push({ x, y, ux, uy, nx, ny, island: islandAt(x, y) });
    }
  }
  setProps(colliders: number[]): void {
    this.props = colliders;
    this.propCells.clear();
    for (let i = 0; i + 4 < colliders.length; i += 5) {
      const k = cellKey(Math.floor((colliders[i] + colliders[i + 2]) / 8), Math.floor((colliders[i + 1] + colliders[i + 3]) / 8));
      let list = this.propCells.get(k);
      if (!list) this.propCells.set(k, (list = []));
      list.push(i);
    }
  }
  /**
   * Out of PROP_CLEAR of what stands at the shop doors (pots, boards, stalls), as round a post: bearing off round one they
   * swung back toward their way as soon as it was beside them, and brushed it (乐桥 (-75,-194), ped-at-props, ISSUES P62).
   */
  private offProps(pos: { x: number; y: number }): void {
    const props = this.props, cx = Math.floor(pos.x / 4), cy = Math.floor(pos.y / 4);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const n of this.propCells.get(cellKey(cx + i, cy + j)) ?? []) {
        const ax = props[n], ay = props[n + 1], dx = props[n + 2] - ax, dy = props[n + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.min(Math.max(((pos.x - ax) * dx + (pos.y - ay) * dy) / l2, 0), 1);
        const ox = pos.x - ax - dx * t, oy = pos.y - ay - dy * t, d = Math.hypot(ox, oy);
        if (d < PROP_CLEAR && d > 1e-3) {
          pos.x += (ox / d) * (PROP_CLEAR - d);
          pos.y += (oy / d) * (PROP_CLEAR - d);
        }
      }
    }
  }

  private nearProp(x: number, y: number, berth = PROP_BERTH): boolean {
    const props = this.props, cx = Math.floor(x / 4), cy = Math.floor(y / 4);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const n of this.propCells.get(cellKey(cx + i, cy + j)) ?? []) {
        const ax = props[n], ay = props[n + 1], dx = props[n + 2] - ax, dy = props[n + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
        if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < berth) return true;
      }
    }
    return false;
  }
  /** The trunks, lamp posts and street furniture (world/posts.ts): walked round (main.ts sets it). */
  posts: { resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void } | null = null;
  /** Metro entrance mouths and their flights, with room to spare (B258): never stood or walked in, and steered round early, before their rim pushes. */
  pits: ((x: number, y: number) => boolean) | null = null;
  /** Pushes a point out of any entrance mouth onto its rim (B258). */
  rims: ((p: { x: number; y: number }) => void) | null = null;

  constructor(
    private readonly graph: RoadGraph,
    private readonly walls: WallCollider,
    private readonly terrain: Terrain,
    private readonly fleet: Fleet,
    private readonly traffic: Traffic,
    private readonly figures: FigureBatch,
    private readonly signals: Signals | null = null,
    /** Inside a shop's room (Shops.roomAt): no footing for walkers in the street, who would be shut in. */
    private readonly indoors: (x: number, y: number) => boolean = () => false,
  ) {
    traffic.walkers = this.peds;
  }

  // ---------- where people walk ----------

  /** A point where someone can stand: not in a wall or a canal, nor on a carriageway other than `own`'s. */
  /** A parked car or two-wheeler where someone would stand (not to be put down there: hemmed in among them, ISSUES P54). */
  private parkedAt(x: number, y: number): boolean {
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.fleet.resolveCircle(p, 0.35, undefined, this.terrain.heightAt(x, y));
    return Math.hypot(p.x - x, p.y - y) > 0.05;
  }

  private free(x: number, y: number, own?: GraphEdge): boolean {
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, 0.35);
    this.posts?.resolveCircle(p, 0.35, this.terrain.heightAt(x, y));
    if (Math.hypot(p.x - x, p.y - y) > 0.05 || this.terrain.isOpenWater(x, y) || this.indoors(x, y) || this.pits?.(x, y)) return false;
    let road = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (e !== own && e.k <= RoadClass.Minor && d < e.w / 2 + 0.2) road = true;
    });
    return !road;
  }

  /** Against a wall, or inside a shop. */
  private housed(x: number, y: number): boolean {
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, 0.35);
    return Math.hypot(p.x - x, p.y - y) > 0.05 || this.indoors(x, y) || !!this.pits?.(x, y);
  }

  /**
   * Something solid (a wall, a hedge, a stone ball, what stands outside a shop, a parked vehicle)
   * or water where someone would stand at (x, y). Tested a little narrower than a person, so the
   * wall they walk beside doesn't count.
   */
  private blockedAt(x: number, y: number, z: number, player: PlayerState, squeeze = false): boolean {
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, RADIUS - 0.03, z);
    this.posts?.resolveCircle(p, RADIUS - 0.03, z);
    this.fleet.resolveCircle(p, RADIUS - 0.03, player.vehicle ?? undefined, z, squeeze ? SQUEEZE : RADIUS - 0.03);
    return Math.hypot(p.x - x, p.y - y) > 0.02 || this.terrain.isOpenWater(x, y) || !!this.pits?.(x, y);
  }

  /** In a lane motor traffic uses: not a cycle lane, not a planted island (as the bus-riders check has it). */
  private inMotorLane(x: number, y: number): boolean {
    let hit = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (!hit && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2 - e.fence - e.belt) hit = true;
    });
    return hit;
  }

  /** On the carriageway (non-motor lane included) of a street with pavements: a 大马路 or 小马路. */
  private offKerb(x: number, y: number, max: RoadStandard = RoadStandard.Street): boolean {
    let hit = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (!hit && e.k <= RoadClass.Minor && !e.elevated && e.s !== null && e.s <= max && d < e.w / 2 - 0.1) hit = true;
    });
    return hit;
  }

  /** Up to which kind of street a walker keeps to the kerb of (P36): all with one, only 大马路 crossing a side street, none crossing on a zebra. */
  private kerbFor(p: Ped): RoadStandard | null {
    if (p.state !== State.Walk) return null;
    return !p.crossing ? RoadStandard.Street : p.sideCross ? RoadStandard.Main : null;
  }

  /** The way out of the carriageway (x, y) is in, as offKerb has it, to just past its kerb: [ux, uy, distance], or null. */
  private kerbOut(x: number, y: number): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    this.graph.forEachNear(x, y, 12, (e, s, d) => {
      if (e.k > RoadClass.Minor || e.elevated || e.s === null || e.s > RoadStandard.Street || d >= e.w / 2 - 0.1) return;
      this.graph.point({ edge: e, dir: 1 }, s, 0, tmp);
      const ox = x - tmp[0], oy = y - tmp[1], od = Math.hypot(ox, oy);
      if (od < 0.5) return;
      const left = e.w / 2 + 0.05 - d;
      if (!best || left > best[2]) best = [ox / od, oy / od, left];
    });
    return best;
  }

  /**
   * How far (up to `reach`) someone can walk from where they are, turned `angle` (rad, + = left) from (ux, uy).
   * `kerb`: the kerb of a street's carriageway stops them too (walking along a pavement, ISSUES P36).
   */
  private clearAhead(ped: Ped, ux: number, uy: number, angle: number, reach: number, player: PlayerState, kerb = false): number {
    const c = Math.cos(angle), s = Math.sin(angle);
    const dx = ux * c - uy * s, dy = ux * s + uy * c;
    for (let d = 0.5; d <= reach; d += 0.5) {
      const x = ped.x + dx * d, y = ped.y + dy * d;
      if (this.blockedAt(x, y, ped.z, player, ped.squeeze > 0) || (kerb && this.offKerb(x, y)) || this.nearProp(x, y)) return d - 0.5;
    }
    return reach;
  }

  /**
   * The turn off the way ahead (ux, uy) that gets round whatever is in it: none if the way is
   * clear as far as the walked-toward point (`gap` away) or LOOK_AHEAD; otherwise the smallest
   * turn that is clear, keeping to the side already chosen, or else to the roomier side.
   */
  private veerAround(ped: Ped, ux: number, uy: number, gap: number, player: PlayerState): number {
    const reach = Math.min(LOOK_AHEAD, Math.max(1, gap));
    if (this.clearAhead(ped, ux, uy, 0, reach, player) >= reach) return 0;
    // Round something on the pavement, not out into the road: crossing at a corner (a route) or
    // already on the carriageway, the kerb doesn't count.
    const kerb = !ped.route.length && !this.offKerb(ped.x, ped.y);
    let side = Math.sign(ped.veer);
    if (!side) side = this.clearAhead(ped, ux, uy, VEERS[1], reach, player, kerb) >= this.clearAhead(ped, ux, uy, -VEERS[1], reach, player, kerb) ? 1 : -1;
    for (const a of VEERS) {
      for (const s of [side, -side]) if (this.clearAhead(ped, ux, uy, s * a, reach, player, kerb) >= reach) return s * a;
    }
    // Hemmed in: keep on (sliding along the walls) and turn back if it gets nowhere.
    return 0;
  }

  private canWalk(e: GraphEdge): boolean {
    let ok = this.stranded.get(e.id);
    if (ok === undefined) {
      // Nor a street left with no walkable street at either end once the bridge stubs and the links inside junctions
      // are out: 莫邪路's 17 m from 娄门桥's head on to the moat, walked to and fro (丙1, ISSUES R88).
      ok = this.walksAlone(e);
      if (ok && e.line.length < STRANDED) {
        let lost = false, on = false;
        for (const node of [e.a, e.b]) {
          for (const id of this.graph.nodes[node].edges) {
            const o = this.graph.edges[id];
            if (o === e) continue;
            if (this.walksAlone(o)) on = true;
            else if (o.k <= RoadClass.Minor && (this.graph.insideJunction(o) || (o.line.length < BRIDGE_STUB && (this.graph.bridgeEnds.has(o.a) || this.graph.bridgeEnds.has(o.b))))) lost = true;
          }
        }
        if (lost && !on) ok = false;
      }
      this.stranded.set(e.id, ok);
    }
    return ok;
  }

  private walksAlone(e: GraphEdge): boolean {
    let ok = this.walkable.get(e.id);
    if (ok === undefined) {
      const n = Math.max(2, Math.ceil(e.line.length / 6));
      ok = this.open(e);
      // Roads need a sidewalk on at least one side, and some length of it outside the junctions:
      // the short links inside a big crossroads are all carriageway.
      if (ok && e.k <= RoadClass.Minor && this.sidewalk(e, 1) < 0 && this.sidewalk(e, -1) < 0) ok = false;
      if (ok && e.k <= RoadClass.Minor && this.clear(e.a, e) + this.clear(e.b, e) > e.line.length) ok = false;
      // Nor one with hardly any pavement left between the carriageways at its ends (钮家巷's 10.7 m at 志恒里 (480,80),
      // 1.1 m of it: turned round at one end, at the other end at once, round and round, ISSUES P62).
      if (ok && e.k <= RoadClass.Minor && this.walkLength(e) < SHORT_SPAN) ok = false;
      // Nor the stub between a moat bridge's deck end and the street it meets (丙1, ISSUES R88): walkers don't go over
      // the moat bridges, so its pavement only leads to the deck and back, and they paced it to and fro (娄门桥东头).
      if (ok && e.k <= RoadClass.Minor && e.line.length < BRIDGE_STUB && (this.graph.bridgeEnds.has(e.a) || this.graph.bridgeEnds.has(e.b))) ok = false;
      // Nor a link inside one junction, between a divided cross street's carriageways: no pavement is drawn on it
      // (RoadGraph.insideJunction, pavements.ts).
      if (ok && this.graph.insideJunction(e)) ok = false;
      // Footpaths mapped down the middle of a carriageway (other than short crossings) are out.
      if (ok && e.k >= RoadClass.Pedestrian && e.line.length > 25) {
        let wet = 0;
        for (let i = 0; i <= n; i++) {
          this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / n, 0, tmp);
          if (this.onCarriageway(tmp[0], tmp[1], e)) wet++;
        }
        if (wet > n * 0.3) ok = false;
      }
      this.walkable.set(e.id, ok);
    }
    return ok;
  }

  /** Whether a walk along a path (flat points) runs off the kerb onto a street's carriageway for more than a metre. */
  private kerbed(path: number[]): boolean {
    let off = 0;
    for (let i = 0; i + 3 < path.length; i += 2) {
      const L = Math.hypot(path[i + 2] - path[i], path[i + 3] - path[i + 1]);
      for (let d = 0; d < L; d += 0.5) {
        if (this.offKerb(path[i] + ((path[i + 2] - path[i]) * d) / L, path[i + 1] + ((path[i + 3] - path[i + 1]) * d) / L) && ++off > 2) return true;
      }
    }
    return false;
  }

  /**
   * Whether a walk along a path (flat points) runs into a wall: one across the way, not a building's corner it grazes
   * (that they edge round: one side or the other of the line clear, 0.6 m off it; 人民路 at 察院场 (-172,53)).
   */
  private walled(path: number[]): boolean {
    for (let i = 0; i + 3 < path.length; i += 2) {
      const ax = path[i], ay = path[i + 1], bx = path[i + 2], by = path[i + 3], L = Math.hypot(bx - ax, by - ay) || 1;
      const nx = ((ay - by) / L) * 0.6, ny = ((bx - ax) / L) * 0.6;
      if (this.walls.raycast(ax, ay, 1, bx, by, 1) < 1 && this.walls.raycast(ax + nx, ay + ny, 1, bx + nx, by + ny, 1) < 1
        && this.walls.raycast(ax - nx, ay - ny, 1, bx - nx, by - ny, 1) < 1) return true;
    }
    return false;
  }

  /** Not a footpath through buildings (indoor corridors, gateways) or mapped in water, nor up on a bridge or flyover. */
  private open(e: GraphEdge): boolean {
    let bad = 0;
    const n = Math.max(2, Math.ceil(e.line.length / 6));
    for (let i = 0; i <= n; i++) {
      this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / n, 0, tmp);
      if (this.terrain.isOpenWater(tmp[0], tmp[1])) bad++;
    }
    if (bad > n * 0.2 || e.elevated) return false;
    for (let i = 0; i + 3 < e.line.pts.length; i += 2) {
      if (this.walls.raycast(e.line.pts[i], e.line.pts[i + 1], 2, e.line.pts[i + 2], e.line.pts[i + 3], 2) < 1) return false;
    }
    return true;
  }

  /** True inside the carriageway of a road (other than `own`) that cars drive on, a moat bridge's too. */
  private onCarriageway(x: number, y: number, own?: GraphEdge): boolean {
    let road = false;
    this.graph.forEachNear(x, y, 12, (e, _s, d) => {
      if (e !== own && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2) road = true;
    });
    return road || this.onBridgeLanes(x, y);
  }

  /**
   * A footpath walked on to a moat bridge's carriageway just ahead: the moat banks' paths run straight over the
   * bridges' ends (13 of them, 娄门桥 2348 at 793,925), where there is no crossing; back the way they came instead
   * (ISSUES V45 甲批).
   */
  private bridgeAhead(p: Ped): boolean {
    if (!this.nearLanes(p.leg.edge)) return false;
    this.graph.point(p.leg, Math.min(p.t + 1.5, p.leg.edge.line.length), p.offset, tmp);
    return this.onBridgeLanes(tmp[0], tmp[1]);
  }

  /**
   * The moat bridges' decks with lanes, each with its box (x0, y0, x1, y1) widened by its half width: onBridgeLanes and
   * bridgeAhead are asked every step for everyone walking, and all but a few dozen streets are nowhere near one
   * (ISSUES V45 甲批收尾).
   */
  private laneDecks: { d: Deck; box: number[] }[] | null = null;
  private readonly lanesNear = new Map<number, boolean>();

  private decksWithLanes(): { d: Deck; box: number[] }[] {
    if (!this.laneDecks) {
      this.laneDecks = [];
      for (const d of this.terrain.decks) {
        if (!d.lanes?.length) continue;
        const p = d.line.pts, box = [Infinity, Infinity, -Infinity, -Infinity], r = d.hw + 1;
        for (let i = 0; i + 1 < p.length; i += 2) { box[0] = Math.min(box[0], p[i] - r); box[1] = Math.min(box[1], p[i + 1] - r); box[2] = Math.max(box[2], p[i] + r); box[3] = Math.max(box[3], p[i + 1] + r); }
        this.laneDecks.push({ d, box });
      }
    }
    return this.laneDecks;
  }

  /** Whether a street comes within reach of a moat bridge's lanes at all (its pavements' width and the 1.5 m looked ahead). */
  private nearLanes(e: GraphEdge): boolean {
    let near = this.lanesNear.get(e.id);
    if (near === undefined) {
      const p = e.line.pts, r = e.w / 2 + 6;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]); }
      near = this.decksWithLanes().some(({ box }) => x0 - r < box[2] && x1 + r > box[0] && y0 - r < box[3] && y1 + r > box[1]);
      this.lanesNear.set(e.id, near);
    }
    return near;
  }

  /**
   * On a moat bridge's carriageway (its deck's lanes, MoatBridgeData cw: offset right of its line, width, ...). Those
   * bridges are no street in the graph, so the moat bank's footpath across 娄门桥's west end (2348, 797,911–789,954)
   * went down the deck's lanes unnoticed (ISSUES V45 甲批).
   */
  private onBridgeLanes(x: number, y: number): boolean {
    for (const { d, box } of this.decksWithLanes()) {
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      const cw = d.lanes!, p = d.line.pts;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) || 1, tx = (p[i + 2] - p[i]) / l, ty = (p[i + 3] - p[i + 1]) / l;
        const u = (x - p[i]) * tx + (y - p[i + 1]) * ty;
        if (u < 0 || u > l) continue;
        const off = (x - p[i]) * ty - (y - p[i + 1]) * tx;
        if (Math.abs(off) > d.hw + 1) continue;
        for (let k = 0; k + 4 < cw.length; k += 5) if (Math.abs(off - cw[k]) < cw[k + 1] / 2) return true;
      }
    }
    return false;
  }

  /** How far from a node along edge `e` the other streets' carriageways reach its widest pavement. */
  private clear(node: number, e: GraphEdge): number {
    return this.graph.clearance(node, e, e.k <= RoadClass.Minor ? e.w / 2 + 1.1 : e.w / 2);
  }

  /**
   * The stretch [from, to] of a leg people walk along: short of the carriageways at either end, and
   * short of any other carriageway the pavement line runs into there though it meets at another node
   * (a dual carriageway's far half: 干将路 into 人民路 at 乐桥, ISSUES P34).
   */
  private span(leg: Leg): [number, number] {
    const e = leg.edge, L = e.line.length;
    let ends = this.spans.get(e.id);
    if (!ends) {
      let a = Math.min(this.clear(e.a, e), L * 0.45), b = Math.max(L - this.clear(e.b, e), L * 0.55);
      if (e.k <= RoadClass.Minor) {
        // The pavement lines there are (a dual carriageway's median side has none).
        const offs = ([1, -1] as const).filter((sd) => !this.median(e, sd)).map((sd) => sd * Math.max(0, this.sidewalk(e, sd))).filter((o) => o !== 0);
        // (A moat bridge's lanes too: 537's pavement runs on into 娄门桥's at its east end, ISSUES V45 甲批收尾.)
        const lanes = this.nearLanes(e);
        const wet = (t: number) => offs.some((o) => { this.graph.point({ edge: e, dir: 1 }, t, o, tmp); return this.nearCarriageway(tmp[0], tmp[1], e, 0.5) || (lanes && this.onBridgeLanes(tmp[0], tmp[1])); });
        while (a < L * 0.45 && wet(a)) a += 0.5;
        while (b > L * 0.55 && wet(b)) b -= 0.5;
      }
      this.spans.set(e.id, (ends = [a, b]));
    }
    return leg.dir > 0 ? [ends[0], ends[1]] : [L - ends[1], L - ends[0]];
  }

  /** True within `margin` of the carriageway of a road other than `own` that cars drive on. */
  private nearCarriageway(x: number, y: number, own: GraphEdge, margin: number): boolean {
    let road = false;
    this.graph.forEachNear(x, y, 14, (e, _s, d) => {
      if (e !== own && e.k <= RoadClass.Minor && !e.elevated && d < e.w / 2 + margin) road = true;
    });
    return road;
  }

  /**
   * Whether one side of a road is the median of a dual carriageway: another
   * carriageway runs alongside, close by, with no wall in between.
   */
  private median(e: GraphEdge, side: 1 | -1): boolean {
    const half = e.w / 2;
    let hits = 0;
    const q = [0, 0, 0, 0];
    for (let i = 1; i <= 3; i++) {
      this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / 4, 0, q);
      const tx = q[2], ty = q[3];
      // Right of a→b is (ty, -tx).
      const nx = ty * side, ny = -tx * side;
      let found = false;
      for (let d = half + 1.5; d <= half + 14 && !found; d += 1) {
        const x = q[0] + nx * d, y = q[1] + ny * d;
        this.graph.forEachNear(x, y, 12, (o, s, dist) => {
          if (found || o === e || o.k > RoadClass.Minor || o.elevated || dist >= o.w / 2) return;
          this.graph.point({ edge: o, dir: 1 }, s, 0, tmp);
          if (Math.abs(tmp[2] * tx + tmp[3] * ty) > 0.9) found = true;
        });
        if (found && this.walls.raycast(q[0] + nx * half, q[1] + ny * half, 1, x, y, 1) < 1) found = false;
      }
      if (found) hits++;
    }
    return hits >= 2;
  }

  /**
   * How far from the centreline people walk on one side of an edge (side 1 =
   * right of a→b): the sidewalk beyond the kerb where there's room, else the
   * kerb itself. Pedestrian streets and footways are walked down the middle.
   * -1 when that side has no footing at all (the median of a dual carriageway).
   */
  private sidewalk(e: GraphEdge, side: 1 | -1): number {
    const key = e.id * 2 + (side > 0 ? 1 : 0);
    let off = this.sidewalks.get(key);
    if (off !== undefined) return off;
    // No footing on a green verge (干将路's river side): it is lawn down to the water.
    if (e.verge && side === -e.oneway) {
      this.sidewalks.set(key, -1);
      return -1;
    }
    const half = e.w / 2, walk = walkWidth(e);
    // On the pavement where there is one; along a lane paved to the walls, at its edge by the house
    // fronts (they stand right there, docs/road-standard.md); never far into a carriageway.
    // Behind a kerb hedge (新市路: ISSUES B58), in the middle of what's left.
    const hedged = e.kerbHedge !== 0 && side === e.oneway && walk > KERB_HEDGE.outer + 1;
    // A pavement of 2.5 m or more: out of the kerb strip the street trees, lamps, bins and hydrants stand in (a tree
    // pit's centre 0.7 m in, its trunk and a person's half width), and clear of what stands at the shop doors (pots up to
    // 0.6 m off the wall, a person's 0.5 m past them: no further out than walk − 1.15). Never back to the kerb: a line
    // nearer than 1.1 m went through the bins at 0.75 m and into the road, 人民路 (-80,-304), R77. On a 大马路's 3.4 m
    // 1.5 m first, room for one walking abreast on the shop side; on a 小马路's 2.6 m 1.45 (a trunk 0.7–0.8 m out and a
    // body clear of it), and where the shops' pots stand within 0.9 m of that (十全街 (731,-608), R77) nearer in.
    const wide = !hedged && e.k <= RoadClass.Minor && walk >= 2.5;
    const far = walk - 1.15;
    const wideTries = walk >= 3 ? [1.5, 1.75, 1.25, 2.0, 1.1] : [1.45, 1.25, 1.1];
    const tries = hedged ? [half + (KERB_HEDGE.outer + walk) / 2, half + KERB_HEDGE.outer + 0.45]
      : wide ? wideTries.map((o) => Math.min(o, far)).filter((o, i, a) => a.indexOf(o) === i).map((o) => half + o)
      : e.k <= RoadClass.Minor
      ? walk ? [half + Math.min(1.1, walk * 0.6), half + Math.min(0.6, walk * 0.4), half + 0.25] : [half + 0.1, half - 0.3, half - 0.6]
      : e.k === RoadClass.Pedestrian ? [half - 0.9, half * 0.5, 0.3] : [Math.min(0.5, half - 0.3), 0];
    off = e.k <= RoadClass.Minor ? -1 : tries[tries.length - 1];
    // Close to the house fronts (a lane paved to the walls, or with only a narrow pavement) a line
    // must be clear its whole length, every 2 m: one house standing a little forward (at a bend, or
    // one of the old houses standing out into the lane) would take walkers into its shop. A side
    // with no clear line isn't walked.
    const strict = e.k <= RoadClass.Minor && walk < 2;
    let bestBad = 6, bestO = -1;
    for (const o of tries) {
      let bad = 0, wet = 0;
      for (let i = 1; i <= 5; i++) {
        this.graph.point({ edge: e, dir: 1 }, (e.line.length * i) / 6, o * side, tmp);
        if (!this.free(tmp[0], tmp[1], e)) bad++;
        if (wide && this.terrain.isOpenWater(tmp[0], tmp[1])) wet++;
      }
      // (On a wide pavement what stands out at the shop doors counts too, looked for every metre and 0.9 m clear: a
      // line 1.5 m out went by the stalls and pots the old 1.1 m one passed well inside, and those swaying or bearing
      // off touched them, ped-at-props (172,657) (731,-608), R77.)
      if (wide) {
        for (let s = 0.5; s < e.line.length; s += 1) {
          this.graph.point({ edge: e, dir: 1 }, s, o * side, tmp);
          if (this.nearProp(tmp[0], tmp[1], 0.9)) { bad += 2; break; }
        }
      }
      // (Only houses count here: the cross streets at the ends are walked over.)
      if (strict && bad <= 1) {
        for (let s = 1; s < e.line.length - 1 && bad <= 1; s += 2) {
          this.graph.point({ edge: e, dir: 1 }, s, o * side, tmp);
          if (this.housed(tmp[0], tmp[1])) bad = 2;
        }
      }
      // (On a wide pavement none of the line over water: one by a canal narrower than drawn keeps nearer the kerb.)
      if (bad <= 1 && !wet) { off = o; break; }
      if (!wet && bad < bestBad) { bestBad = bad; bestO = o; }
    }
    // (On a wide pavement with no line clear: the least blocked of them, at least 1.1 m out, where most of it is
    // clear and none of it over water; a side blocked all along (a wall over it) isn't walked.)
    if (wide && off < 0 && bestBad <= 3) off = bestO;
    if (off > 0 && e.k <= RoadClass.Minor && this.median(e, side)) off = -1;
    this.sidewalks.set(key, off);
    return off;
  }

  /** Offset (right of travel) for walking a leg on the given side of the street, or the other side if that one has no footing. */
  private offsetFor(leg: Leg, side: 1 | -1): number {
    let off = this.sidewalk(leg.edge, (side * leg.dir) as 1 | -1);
    if (off < 0) {
      side = -side as 1 | -1;
      off = this.sidewalk(leg.edge, (side * leg.dir) as 1 | -1);
    }
    // No sidewalk either side (shouldn't be walked; canWalk rules it out): keep to the kerb.
    if (off < 0) off = leg.edge.w / 2 + 0.25;
    // Spread out across pedestrian streets and open squares.
    if (leg.edge.k === RoadClass.Pedestrian) off *= 0.35 + Math.random() * 0.65;
    else if (leg.edge.plaza) off = (leg.edge.w / 2) * (Math.random() * 0.9);
    return off * side;
  }

  private chooseNext(p: Ped): void {
    const node = this.graph.endNode(p.leg);
    const options: Leg[] = [];
    for (const id of this.graph.nodes[node].edges) {
      const e = this.graph.edges[id];
      if (e === p.leg.edge || e.a === e.b) continue;
      if (this.canWalk(e) && !this.isShut(e)) options.push({ edge: e, dir: e.a === node ? 1 : -1 });
      else if (this.junctionLink(e)) {
        // On past a link inside the junction (a short stretch of road all carriageway between two close nodes, no
        // pavement of its own): to the streets at its far end, as anyone walks on round a corner. Without it the
        // pavements of 人民路 and the like broke into stretches of a few metres walked to and fro (ISSUES P62).
        const far = e.a === node ? e.b : e.a;
        for (const fid of this.graph.nodes[far].edges) {
          const f = this.graph.edges[fid];
          if (f === p.leg.edge || f === e || f.a === f.b || !this.canWalk(f)) continue;
          options.push({ edge: f, dir: f.a === far ? 1 : -1 });
        }
      }
    }
    if (!options.length) {
      // Dead end: turn round on the same pavement (now on the other side of travel).
      this.turnRound(p);
      return;
    }
    // Where this pavement meets the next street's, to walk round the corner rather than cut across.
    this.graph.point(p.leg, this.span(p.leg)[1], p.offset, tmp);
    const ax = tmp[0], ay = tmp[1], adx = tmp[2], ady = tmp[3];
    const ix = this.signals ? this.signals.intersectionAt(node) : -1;
    // Each way on: a street, and a pavement of it. Mostly the nearer pavement (the one this corner
    // is on); now and then the far one, which means crossing over.
    const choices: { leg: Leg; off: number; weight: number }[] = [];
    for (const leg of options) {
      const [t0] = this.span(leg);
      const sides = ([1, -1] as const).map((sd) => {
        const off = this.offsetFor(leg, sd);
        this.graph.point(leg, t0, off, tmp);
        return { off, d: Math.hypot(tmp[0] - p.x, tmp[1] - p.y) };
      }).sort((a, b) => a.d - b.d);
      choices.push({ leg, off: sides[0].off, weight: Math.random() }, { leg, off: sides[1].off, weight: Math.random() * 0.3 });
    }
    choices.sort((a, b) => b.weight - a.weight);
    for (const c of choices) {
      const [t0] = this.span(c.leg);
      this.graph.point(c.leg, t0, c.off, tmp);
      const bx = tmp[0], by = tmp[1], bdx = tmp[2], bdy = tmp[3];
      // (Not a way that runs straight into a moat bridge's lanes, to be turned back at once: pacing to and fro at
      // 娄门桥's east end, ISSUES V45 甲批收尾.)
      if (this.nearLanes(c.leg.edge)) {
        this.graph.point(c.leg, Math.min(t0 + 1.5, c.leg.edge.line.length), c.off, tmp);
        if (this.onBridgeLanes(tmp[0], tmp[1])) continue;
      }
      const via = this.corner(ax, ay, adx, ady, bx, by, bdx, bdy);
      const path = via ? [ax, ay, via.x, via.y, bx, by] : [ax, ay, bx, by];
      // (Not round a corner that runs into a wall: a building out to the kerb where the cross street's pavement starts.
      // They walked into it and stood there, at 金门 ISSUES P62.)
      if (this.walled(path)) continue;
      let route: Waypoint[] | null = via ? [via] : [], zebra = false;
      // Main roads are crossed only on the zebra crossings at the lights, and only on green;
      // side streets anywhere at the corner.
      if (this.crossesRoad(path, RoadClass.Minor)) {
        const over = ix >= 0 ? this.crosswalkRoute(ix, ax, ay, bx, by) : null;
        if (over) { route = over; zebra = true; }
        // (A street's kind goes by its standard, not its class: lanes and paved streets mapped as class Medium, 仓街,
        // 专诸巷, have no zebras even at the lights, road-standard.md 巷口, so are crossed at the corner as any lane;
        // held to them, people turned back at 407 corners about the town, ISSUES P62.)
        else if (this.crossesRoad(path, RoadClass.Medium, RoadStandard.Street)) route = null;
      }
      if (!route) continue;
      // Over a side street at the corner: as a crossing all the way to the far pavement, so the kerb doesn't stop them
      // (with the corner's point the end of it, they were back to keeping to the kerb short of the far pavement and stood
      // there: round 金门's gateway (-964,49), ISSUES P62).
      const across = this.crossesRoad(path, RoadClass.Minor);
      // (Not where that last stretch cuts over a 大马路's carriageway, round the mouth of a lane into one: there they keep
      // to the kerb round the corner as before, or they were out on 养育巷 at 吴直殿巷 (-390,-156), ped-crossings.)
      if (across && !zebra && !this.crossesRoad(via ? [via.x, via.y, bx, by] : path, RoadClass.Minor, RoadStandard.Main)) route = [...route, { x: bx, y: by }];
      // Otherwise only on the pavement, not out along a street's carriageway: whoever walks a pavement keeps off it, and
      // stood at its kerb (round 金门's gateway (-961,59), past a junction's link, ISSUES P62).
      if (!zebra && !across && this.kerbed(path)) continue;
      p.leg = c.leg;
      p.offset = c.off;
      p.t = t0;
      p.route = route;
      p.waited = 0;
      p.crossing = route.length > 0 && across;
      p.sideCross = p.crossing && !zebra;
      return;
    }
    // Every way on means crossing a main road away from the lights: go back instead.
    this.turnRound(p);
  }

  /**
   * A link inside a junction people walk on past (chooseNext, ISSUES P62): a short road all carriageway between two close
   * nodes (its pavement cleared by the cross streets at both ends, or inside the junction), not a moat bridge's stub.
   */
  private junctionLink(e: GraphEdge): boolean {
    let ok = this.links.get(e.id);
    if (ok === undefined) {
      ok = e.k <= RoadClass.Minor && e.line.length <= JUNCTION_LINK && this.open(e)
        && (this.graph.insideJunction(e) || this.clear(e.a, e) + this.clear(e.b, e) > e.line.length || this.walkLength(e) < SHORT_SPAN)
        && !this.graph.bridgeEnds.has(e.a) && !this.graph.bridgeEnds.has(e.b);
      this.links.set(e.id, ok);
    }
    return ok;
  }
  private readonly links = new Map<number, boolean>();

  /** The length of a street's pavement people walk along, between the carriageways at its ends (span). */
  private walkLength(e: GraphEdge): number {
    const [t0, t1] = this.span({ edge: e, dir: 1 });
    return t1 - t0;
  }

  /** Whether a path (flat points) runs across the carriageway of a road of class `maxClass` or bigger (and of standard `maxStandard` or bigger). */
  private crossesRoad(path: number[], maxClass: RoadClass, maxStandard?: RoadStandard): boolean {
    let hit = false;
    for (let i = 0; i + 3 < path.length && !hit; i += 2) {
      const ax = path[i], ay = path[i + 1], bx = path[i + 2], by = path[i + 3];
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 0; d <= len && !hit; d += 0.7) {
        const x = ax + ((bx - ax) * d) / (len || 1), y = ay + ((by - ay) * d) / (len || 1);
        this.graph.forEachNear(x, y, 12, (e, _s, dist) => {
          if (!hit && e.k <= maxClass && !e.elevated && dist < e.w / 2 - 0.3 && (maxStandard === undefined || e.s === null || e.s <= maxStandard)) hit = true;
        });
      }
    }
    return hit;
  }

  /**
   * The way from (ax, ay) to (bx, by), on different corners of signalled
   * crossroads `ix`, over its zebra crossings: round the junction the shorter
   * way, waiting at the kerb before each crossing. Null if both are on the same corner.
   */
  private crosswalkRoute(ix: number, ax: number, ay: number, bx: number, by: number): Waypoint[] | null {
    const cws = this.signals!.crosswalksAt(ix);
    const n = cws.length;
    if (n < 2) return null;
    const { ox, oy } = cws[0];
    // Corner i lies between arm i - 1 and arm i (arms sorted by angle).
    const cornerOf = (x: number, y: number) => {
      const a = Math.atan2(y - oy, x - ox);
      let i = 0;
      while (i < n && cws[i].angle < a) i++;
      return i % n;
    };
    const from = cornerOf(ax, ay), to = cornerOf(bx, by);
    if (from === to) return null;
    const ccw = (to - from + n) % n;
    const turn = ccw < n - ccw || (ccw === n - ccw && Math.random() < 0.5) ? 1 : -1;
    const steps = turn > 0 ? ccw : n - ccw;
    const route: Waypoint[] = [];
    let corner = from;
    for (let k = 0; k < steps; k++) {
      // Going anticlockwise, cross the arm ahead from its clockwise (lo) side to its far (hi) side.
      const cw = turn > 0 ? cws[corner] : cws[(corner - 1 + n) % n];
      const mid = (cw.near + cw.far) / 2;
      const at = (l: number): Waypoint => ({ x: ox + cw.ux * mid - cw.uy * l, y: oy + cw.uy * mid + cw.ux * l });
      const [start, end] = turn > 0 ? [at(cw.lo - 1.3), at(cw.hi + 1.3)] : [at(cw.hi + 1.3), at(cw.lo - 1.3)];
      route.push({ ...start, cross: cw }, end);
      corner = (corner + turn + n) % n;
    }
    return route;
  }

  /**
   * The corner where a pavement leaving (ax, ay) along (adx, ady) meets one
   * arriving at (bx, by) along (bdx, bdy), if it's somewhere to stand.
   */
  private corner(ax: number, ay: number, adx: number, ady: number, bx: number, by: number, bdx: number, bdy: number): { x: number; y: number } | null {
    const den = adx * bdy - ady * bdx;
    if (Math.abs(den) > 0.25) {
      // a + s·ad = b − u·bd
      const s = ((bx - ax) * bdy - (by - ay) * bdx) / den;
      const u = ((bx - ax) * ady - (by - ay) * adx) / den;
      if (s > 0.5 && u > 0.5 && s < 30 && u < 30) {
        const x = ax + adx * s, y = ay + ady * s;
        if (this.free(x, y)) return { x, y };
      }
    }
    // Otherwise cross straight over to the next pavement, then walk along it.
    const u = (bx - ax) * bdx + (by - ay) * bdy;
    if (u < 2 || u > 30) return null;
    const x = bx - bdx * u, y = by - bdy * u;
    return this.free(x, y) ? { x, y } : null;
  }

  /** Seconds without getting HEADWAY nearer than ever to where they're going (`gap` away). */
  private headway(p: Ped, gap: number, dt: number): void {
    if (gap < p.lastGap - HEADWAY) {
      p.lastGap = gap;
      p.stuck = 0;
    } else p.stuck += dt;
  }

  /**
   * On along the nearest pavement they can walk straight to from where they stand: not over a
   * carriageway nor through a wall or water (ISSUES P54). False if there's none within 30 m.
   */
  private rehome(p: Ped): boolean {
    const P = [0, 0, 0, 0];
    let best: { leg: Leg; t: number; offset: number } | null = null, bestD = Infinity;
    this.graph.forEachNear(p.x, p.y, 30, (edge, s) => {
      if (!this.canWalk(edge)) return;
      for (const dir of [1, -1] as const) {
        const leg = { edge, dir }, [t0, t1] = this.span(leg);
        const t = Math.min(Math.max(dir > 0 ? s : edge.line.length - s, t0), t1);
        for (const side of [1, -1] as const) {
          const offset = this.offsetFor(leg, side);
          this.graph.point(leg, t, offset, P);
          const d = Math.hypot(P[0] - p.x, P[1] - p.y);
          if (d < bestD && this.reachable(p.x, p.y, P[0], P[1], p.z)) {
            bestD = d;
            best = { leg, t, offset };
          }
        }
      }
    });
    if (!best) return false;
    Object.assign(p, best);
    p.route = [];
    p.crossing = false;
    return true;
  }

  /** A parked two-wheeler in someone's way within a stride or two toward (gx, gy) (ISSUES P62). */
  private cycleAhead(p: Ped, gx: number, gy: number): boolean {
    const l = Math.hypot(gx - p.x, gy - p.y) || 1, ux = (gx - p.x) / l, uy = (gy - p.y) / l;
    let hit = false;
    this.fleet.near(p.x + ux * 0.8, p.y + uy * 0.8, 3, (v) => {
      if (hit || !isCycle(v.type) || v.knocked || Math.abs(v.z - p.z) > LEVEL_GAP) return;
      for (let d = 0.3; d <= 1.3 && !hit; d += 0.25) if (this.fleet.distanceToBody(v, p.x + ux * d, p.y + uy * d) < RADIUS) hit = true;
    });
    return hit;
  }

  /** Whether someone at (x0, y0) can walk straight to (x1, y1): no carriageway, wall, parked vehicle or water between (`wallsOnly`: no wall or water). */
  private reachable(x0: number, y0: number, x1: number, y1: number, z: number, wallsOnly = false): boolean {
    if (!wallsOnly && this.crossesRoad([x0, y0, x1, y1], RoadClass.Minor)) return false;
    const pos = this.pos, len = Math.hypot(x1 - x0, y1 - y0);
    for (let d = 0.5; d < len + 0.5; d += 0.5) {
      const k = Math.min(1, d / (len || 1)), x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k;
      pos.x = x;
      pos.y = y;
      this.walls.resolveCircle(pos, RADIUS - 0.03, z);
      if (!wallsOnly) this.fleet.resolveCircle(pos, RADIUS - 0.03, undefined, z);
      if (Math.hypot(pos.x - x, pos.y - y) > 0.02 || this.terrain.isOpenWater(x, y)) return false;
    }
    return true;
  }

  /** Turns round to walk back the way they came, on the same pavement. */
  private turnRound(p: Ped): void {
    const side = (Math.sign(p.offset) || 1) as 1 | -1;
    const edge = p.leg.edge, L = edge.line.length;
    // Back from where they've got to, not from the point they were making for: that may lie past what
    // stopped them (a wall across the way), and they'd turn round only to make for it again (ISSUES P54).
    let along = p.leg.dir === 1 ? p.t : L - p.t, near = Infinity;
    this.graph.forEachNear(p.x, p.y, edge.w / 2 + 4, (e, s, d) => {
      if (e === edge && d < near) { near = d; along = s; }
    });
    p.leg = { edge, dir: (-p.leg.dir) as 1 | -1 };
    const [t0, t1] = this.span(p.leg);
    p.t = Math.min(Math.max((p.leg.dir === 1 ? along : L - along) + 1, t0), t1);
    p.offset = this.offsetFor(p.leg, -side as 1 | -1);
    p.route = [];
    p.crossing = false;
    // (Getting nowhere counted afresh: turning round takes them a while on the spot, slowing and swinging over to the
    // other pavement, and counted on from before it they gave up on the way back at once and turned round again, to
    // and fro at the end of 平江路 (528,83), ISSUES P62.)
    p.fromX = p.x;
    p.fromY = p.y;
    p.stuck = 0;
  }

  // ---------- spawning ----------

  private refreshCandidates(px: number, py: number): void {
    const list: { edge: GraphEdge; from: number; to: number; weight: number }[] = [];
    this.graph.forEachNear(px, py, SPAWN_RADIUS, (edge, s, d) => {
      if (edge.line.length < 4 || this.isShut(edge)) return;
      // The chord of the street inside the radius, around its closest point.
      const half = Math.sqrt(Math.max(0, SPAWN_RADIUS * SPAWN_RADIUS - d * d));
      const from = Math.max(0, s - half), to = Math.min(edge.line.length, s + half);
      // Pedestrian streets are where the crowds are, and the station's square (ISSUES B74); a garden's narrow
      // paths (under 2 m, among the rockery) take few, or they jam there (P55, the crowd drawn in closer).
      list.push({ edge, from, to, weight: (to - from) * this.busy.street(edge.name) * (this.busy.road?.(edge.road) ?? 1) * (edge.plaza ? 6 : edge.k === 4 && edge.w < 2 ? 0.25 : [1, 1.2, 1, 7, 0.8][edge.k]) });
    });
    this.candidates = list;
  }

  private visible(x: number, y: number): boolean {
    return this.frustum.containsPoint(this.v.set(x, 1, -y));
  }

  private trySpawn(px: number, py: number, anywhere: boolean): void {
    const list = this.candidates;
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
    if (!this.canWalk(edge)) return;
    const leg: Leg = { edge, dir: Math.random() < 0.5 ? 1 : -1 };
    const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const offset = this.offsetFor(leg, side);
    const s = pick.from + Math.random() * (pick.to - pick.from);
    const [t0, t1] = this.span(leg);
    const t = Math.min(Math.max(leg.dir > 0 ? s : edge.line.length - s, t0), t1);
    this.graph.point(leg, t, offset, tmp);
    const x = tmp[0], y = tmp[1];
    const dist = Math.hypot(x - px, y - py);
    if (dist > SPAWN_RADIUS || dist < (anywhere ? 12 : 20)) return;
    if (!anywhere && dist < VISIBLE_SPAWN && this.visible(x, y)) return;
    if (!this.free(x, y, edge) || this.parkedAt(x, y)) return;
    // (Not on a moat bridge's lanes: 537's pavement at 娄门桥's east end lies in them, ISSUES V45 甲批收尾.)
    if (this.nearLanes(edge) && this.onBridgeLanes(x, y)) return;
    // (Nor where the way on runs into them both ways: put down between 娄门桥's lanes at (793,931), they turned round every
    // step, ISSUES P62.)
    if (this.nearLanes(edge)) {
      const ahead = (l: Leg, tt: number) => { this.graph.point(l, Math.min(tt + 1.5, edge.line.length), offset, tmp); return this.onBridgeLanes(tmp[0], tmp[1]); };
      const back: Leg = { edge, dir: (-leg.dir) as 1 | -1 };
      if (ahead(leg, t) && ahead(back, edge.line.length - t)) return;
    }
    for (const o of this.peds) if (Math.abs(o.x - x) < 1.2 && Math.abs(o.y - y) < 1.2) return;
    const lead = this.add(x, y, leg, t, offset, randomLook());
    // Company (ISSUES B100; art-style「路人」B25: 情侣、阿姨团、旅游团): about a third walk with someone, abreast
    // where the pavement is wide enough, else a step behind; on the pedestrian streets and squares now and
    // then a party of three. Drawn from the phase, so the town's other random draws stay as they were.
    const h = (lead.phase * 7.91) % 1;
    const wide = edge.k === RoadClass.Pedestrian || edge.plaza;
    // On the pedestrian streets and squares, and the main roads' 3.4 m pavements (B101; the narrower pavements leave
    // a single file, B100); a party of three on the pedestrian streets only.
    const roomy = wide || walkWidth(edge) >= 3.4;
    const n = !PARTIES || !roomy || RAIN.value > 0.05 ? 0 : h < 0.45 ? 1 : h < 0.52 ? (wide ? 2 : 1) : 0;
    for (let k = 0; k < n; k++) {
      // The first abreast on the kerb side of the leader (the shop side has the pots and the boards out; the pavement's
      // middle is the leader's line), where the pavement is wide enough; the next a step behind.
      // (Only the main roads' 3.4 m pavements and the pedestrian streets have the room: on the narrower ones the
      // parked e-bikes at the kerb and the shops' pots leave a single file, and a companion beside got stuck, B100.)
      const abreast = k === 0 && (wide || walkWidth(edge) >= 3.4);
      const off = abreast ? 0.6 : 0;
      // (Within the leg's walkable span: a step back from its start was out in the junction, on the road.)
      const [s0, s1] = this.span(leg);
      this.graph.point(leg, Math.min(Math.max(t - (abreast ? 0 : 0.9 * (k + 1)), s0), s1), offset - Math.sign(offset || 1) * off, tmp);
      const cx = tmp[0], cy = tmp[1];
      if (!this.free(cx, cy, edge) || this.parkedAt(cx, cy)) continue;
      // (Who: the pair table, figures.ts companionLook, B101.)
      const c = this.add(cx, cy, leg, t, offset + off, companionLook(lead.look));
      c.party = lead;
      c.partyOff = off;
      c.pace = lead.pace;
    }
  }

  /** Keeps a companion on their leader's leg, beside or behind them (ISSUES B100); false once the party is over. */
  private follow(p: Ped): boolean {
    const L = p.party;
    if (!L) return false;
    // (Over once the leader is taken up with something else: a bus, a fight, a crowd, running off; or lost, the
    // leader having been put back on another pavement when stuck, P54, which this one mustn't cross a road to follow.)
    if (L.state !== State.Walk || L.rag || L.bus || L.swim || L.watch || L.argue || L.fight || L.fleeFrom || this.peds.indexOf(L) < 0
      || Math.hypot(L.x - p.x, L.y - p.y) > 4) {
      p.party = null;
      return false;
    }
    // A main road ahead: the party crosses by the lights each on their own (the leader's zebra waypoints copied once;
    // following a leader over, a step behind and to one side, had people off the zebra: the crossings check).
    // (Without the leader's waypoints: two making for the same kerb point were pushed apart, one into the road. This
    // one walks on to the end of the leg and picks its own way, the lights included.)
    // (And off the roomy pavements, B101: a narrow one leaves a single file at the kerb's e-bikes and the shops' pots.
    // On a street with traffic the party breaks up a dozen metres before the leg's end too, so each picks their own
    // way over the junction from their own spot: following to the end had the companion taking the leader's corner
    // and crossing points from a step aside, off the zebra, the crossings check said.)
    const onStreet = !(L.leg.edge.k === RoadClass.Pedestrian || L.leg.edge.plaza);
    if (L.route.some((w) => w.cross) || (onStreet && (walkWidth(L.leg.edge) < 3.4 || L.t > this.span(L.leg)[1] - 12))) {
      p.party = null;
      return false;
    }
    p.leg = L.leg;
    p.t = L.t;
    // (A copy: the waypoints this one reaches are shifted off its own list, not the leader's.)
    p.route = L.route.slice();
    p.crossing = L.crossing;
    p.sideCross = L.sideCross;
    // Abreast on the kerb side, whichever pavement the leader is on now (never off it into the road); over a
    // crossing (or at a corner) they fall in behind, on the zebra, abreast again on the far pavement.
    const e = L.leg.edge, toKerb = -Math.sign(L.offset || 1) * p.partyOff;
    const inner = e.k === RoadClass.Pedestrian || e.plaza ? 0 : Math.abs(L.offset) - walkWidth(e) * 0.5 + 0.3;
    const narrow = !(e.k === RoadClass.Pedestrian || e.plaza) && walkWidth(e) < 3.4;
    p.offset = L.offset + (L.route.length || narrow || Math.abs(L.offset + toKerb) < inner ? 0 : toKerb);
    p.pace = L.pace;
    return true;
  }

  /**
   * A free spot on a pavement or pedestrian street between minDist and maxDist
   * from (px, py), for animals (cats keep to the building side, pigeons to
   * pedestrian streets); null if this try found none.
   */
  groundSpot(px: number, py: number, minDist: number, maxDist: number, pedestrian = false): { x: number; y: number; heading: number } | null {
    const list = pedestrian ? this.candidates.filter((c) => c.edge.k >= RoadClass.Pedestrian) : this.candidates;
    if (!list.length) return null;
    const pick = list[Math.floor(Math.random() * list.length)];
    const edge = pick.edge;
    if (!this.canWalk(edge)) return null;
    const leg: Leg = { edge, dir: 1 };
    const side: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const offset = edge.k >= RoadClass.Pedestrian ? (Math.random() - 0.5) * Math.max(0, edge.w - 1.5) : this.offsetFor(leg, side) + Math.sign(this.offsetFor(leg, side)) * 0.6;
    const [t0, t1] = this.span(leg);
    const t = Math.min(Math.max(pick.from + Math.random() * (pick.to - pick.from), t0), t1);
    this.graph.point(leg, t, offset, tmp);
    const x = tmp[0], y = tmp[1], dist = Math.hypot(x - px, y - py);
    if (dist < minDist || dist > maxDist || !this.free(x, y, edge)) return null;
    return { x, y, heading: Math.atan2(tmp[2], -tmp[3]) };
  }

  private add(x: number, y: number, leg: Leg, t: number, offset: number, look: Look): Ped {
    const p: Ped = {
      x, y, z: this.terrain.heightAt(x, y), speed: 0, look, leg, t: Math.min(t + 1.5, this.span(leg)[1]), offset,
      // Delivery riders on foot run with the order.
      pace: CHARACTERS[look.type]?.gait === 'run' ? 3.3 + Math.random() * 0.6 : (CHARACTERS[look.type]?.age === 'old' ? 0.75 : 1.1) + Math.random() * 0.5,
      heading: 0, phase: Math.random() * 6, state: State.Walk, timer: 0, vx: 0, vy: 0, down: 0, stuck: 0, lastGap: Infinity, fromX: x, fromY: y, giveUps: 0, edged: false, squeeze: 0, party: null, partyOff: 0,
      pose: { ...STANDING }, route: [], waited: 0, crossing: false, sideCross: false, bus: null, dock: null, hall: null, queue: null, wronged: false, argue: null, watch: null, grudge: null, reel: 0, fight: null, floored: 0, veer: 0, veerTimer: Math.random() * LOOK_EVERY,
      gait: WALKING, mocap: newMocapPose(), gaitSpeed: 0, idle: 0, rise: -1, mvx: 0, mvy: 0, carriage: new Carriage(CALM), seen: true, owed: 0, lazyPhase: this.peds.length & 1, glance: 0, curious: 0.4 + 0.6 * ((Math.abs(Math.sin(x * 12.9898 + y * 78.233)) * 43758.5453) % 1), rag: null,
      scorch: 0, burn: 0, fleeFrom: null, swim: null,
    };
    // From the phase already drawn at random, so the town's other random draws stay as they were.
    p.gait = gaitFor(look, (p.phase * 7.13) % 1);
    p.idle = p.phase * 3;
    this.graph.point(leg, p.t, offset, tmp);
    p.heading = Math.atan2(tmp[0] - x, -(tmp[1] - y));
    // Already on their way at their pace.
    p.mvx = Math.sin(p.heading) * p.pace;
    p.mvy = -Math.cos(p.heading) * p.pace;
    p.gaitSpeed = p.pace;
    this.peds.push(p);
    return p;
  }

  /** Where people step up to a bus's door from the kerb (`middle`: the one they get off by), or null once it has gone. */
  private doorOf(id: number, middle = false): { x: number; y: number } | null {
    const b = this.buses.find((o) => o.id === id);
    if (!b) return null;
    const fx = Math.sin(b.heading), fy = -Math.cos(b.heading), along = middle ? BUS.middleDoor : BUS.frontDoor;
    // Right of travel is (fy, -fx) on the map.
    return { x: b.x + fx * along + fy * DOOR_OUT, y: b.y + fy * along - fx * DOOR_OUT };
  }
  private buses: ServingBus[] = [];

  /**
   * The public bike docks near the player (ISSUES V39): now and then someone walking by goes over, unlocks a bike,
   * pulls it out and rides off on it (into traffic); an empty lock gets a bike back where nobody sees.
   */
  private takeBikes(px: number, py: number): void {
    const slots = this.fleet.dockSlots;
    if (!slots.length) return;
    const taken = new Set(this.peds.map((p) => p.dock?.bike));
    for (const bike of this.fleet.docked()) {
      if (taken.has(bike) || Math.hypot(bike.x - px, bike.y - py) > DOCK_RADIUS || Math.random() > DOCK_TAKE) continue;
      // Its nose in the lock; the street it stands off, and the way along it they'll ride (on the side of the street the
      // dock is on, keeping to the right).
      const nx = Math.sin(bike.heading), ny = -Math.cos(bike.heading);
      let street: { e: GraphEdge; s: number; d: number } | null = null;
      this.graph.forEachNear(bike.x, bike.y, 15, (e, s, d) => { if (!e.elevated && e.k <= RoadClass.Minor && (!street || d < street.d)) street = { e, s, d }; });
      if (!street) continue;
      const st = street as { e: GraphEdge; s: number };
      const c = this.graph.point({ edge: st.e, dir: 1 }, st.s, 0, [0, 0, 0, 0]);
      let dx = c[2], dy = c[3];
      if (st.e.oneway ? st.e.oneway < 0 : (bike.x - c[0]) * dy - (bike.y - c[1]) * dx < 0) { dx = -dx; dy = -dy; }
      // Pulled straight back clear of the bikes either side, swung round to face along the street (its back swinging
      // the other way), turned a little out toward it. They stand behind the next bikes along that way, clear of their
      // back wheels and of where its own back wheel ends up.
      const x1 = bike.x - nx * UNDOCK_BACK - dx * 0.3, y1 = bike.y - ny * UNDOCK_BACK - dy * 0.3;
      const ax = dx * 5 - nx * 1.5, ay = dy * 5 - ny * 1.5;
      const sx = bike.x - nx * 1.6 - dx * 1.6, sy = bike.y - ny * 1.6 - dy * 1.6;
      if (this.offKerb(x1, y1) || this.housed(x1, y1) || this.offKerb(sx, sy) || this.housed(sx, sy)) continue;
      const leaders = new Set(this.peds.map((o) => o.party));
      const p = this.peds.find((o) => o.state === State.Walk && !o.rag && !o.bus && !o.dock && !o.hall && !o.queue && !o.argue && !o.watch && !o.fight && !o.swim && !o.party && !leaders.has(o)
        && !o.route.length && !o.crossing && Math.hypot(o.x - sx, o.y - sy) < 18 && !this.crossesRoad([o.x, o.y, sx, sy], RoadClass.Minor));
      if (!p) continue;
      p.dock = { bike, sx, sy, dx, dy, x1, y1, h1: Math.PI / 2 + Math.atan2(ay, ax), stage: 'go', timer: 0 };
      p.lastGap = Infinity;
      p.stuck = 0;
      taken.add(bike);
    }
    // Bikes brought back to the empty locks, out of the player's sight. (Dice thrown only near the player, so the
    // crowd and traffic elsewhere go as they did: the checks' seeds, T20.)
    for (const slot of slots) {
      const d = Math.hypot(slot.x - px, slot.y - py);
      if (slot.bike || d < DOCK_REFILL || d > DOCK_RADIUS + 30 || this.visible(slot.x, slot.y) || Math.random() > 0.05) continue;
      let clear = true;
      this.fleet.near(slot.x, slot.y, 1.5, (v) => { if (Math.hypot(v.x - slot.x, v.y - slot.y) < 0.6) clear = false; });
      if (clear) this.fleet.restock(slot);
    }
  }

  /**
   * Taking a public bike (ISSUES V39): over to the back of it, a moment at the lock touching their card, walking it
   * back out of the dock and round, then on it and off into traffic. Null once there's nothing more to it (given up).
   */
  private dockRide(p: Ped, dt: number): { dx: number; dy: number; speed: number } | null {
    const r = p.dock!, bike = r.bike;
    r.timer += dt;
    if (r.stage === 'go' || r.stage === 'unlock') {
      // Someone else had it, or it was knocked over: on their way.
      if (!bike.dock || bike.driven || bike.knocked || r.timer > DOCK_GIVE_UP) { p.dock = null; return null; }
      const gx = r.sx - p.x, gy = r.sy - p.y, gap = Math.hypot(gx, gy);
      if (r.stage === 'go') {
        if (gap > 0.35) {
          this.headway(p, gap, dt);
          if (p.stuck > 4) { p.dock = null; p.stuck = 0; return null; }
          return { dx: gx, dy: gy, speed: Math.min(p.pace, gap * 1.5 + 0.3) };
        }
        r.stage = 'unlock';
        r.timer = 0;
      }
      // At the lock: stood facing it, the card held to the reader.
      if (r.timer >= UNLOCK_TIME) {
        this.fleet.undock(bike, r.x1, r.y1, r.h1);
        r.stage = 'pull';
        r.timer = 0;
      }
      return { dx: bike.x - p.x, dy: bike.y - p.y, speed: 0 };
    }
    if (r.stage === 'pull') {
      // Stood clear while it comes out and swings round, then a step up behind its saddle to get on (a narrow
      // pavement leaves no room beside it between it and the docked bikes' back wheels).
      if (bike.driven || bike.knocked) { p.dock = null; return null; }
      if (this.fleet.undockingNow(bike)) return { dx: bike.x - p.x, dy: bike.y - p.y, speed: 0 };
      const nx = Math.sin(bike.heading), ny = -Math.cos(bike.heading);
      const gx = bike.x - nx * 1.2 - p.x, gy = bike.y - ny * 1.2 - p.y, gap = Math.hypot(gx, gy);
      if (gap < 0.35 || r.timer > UNDOCK_TIME + 4) { r.stage = 'off'; r.timer = 0; }
      return gap > 0.05 ? { dx: gx, dy: gy, speed: Math.min(1.2, gap * 2.5) } : { dx: nx, dy: ny, speed: 0 };
    }
    if (r.stage === 'off') {
      // On and away, once there's a gap in the traffic; at last they give up and leave it standing there.
      if (bike.driven || bike.knocked) { p.dock = null; return null; }
      if (this.traffic.launch(VehicleType.Bike, bike.x, bike.y, bike.z, r.dx, r.dy, bike.color, p.look)) {
        this.fleet.remove(bike);
        r.stage = 'gone';
      } else if (r.timer > 8) {
        bike.stand = 0;
        p.dock = null;
        return null;
      }
      return { dx: Math.sin(bike.heading), dy: -Math.cos(bike.heading), speed: 0 };
    }
    return { dx: 0, dy: 0, speed: 0 };
  }

  /**
   * People waiting at the stops near the player (ISSUES V32): a few at each, more at some (the same
   * stops each time), topped up where nobody sees them turn up; stood along the front of the shelter.
   */
  private fillStops(px: number, py: number, anywhere: boolean): void {
    const waiting = new Map<number, number>();
    for (const p of this.peds) if (p.bus) waiting.set(p.bus.stop, (waiting.get(p.bus.stop) ?? 0) + 1);
    for (let i = 0; i < this.shelters.length; i++) {
      const sh = this.shelters[i];
      if (!sh) continue;
      const dist = Math.hypot(sh.x - px, sh.y - py);
      if (dist > STOP_RADIUS || this.peds.length >= this.wanted() + 12) continue;
      const busy = ((Math.imul(i + 1, 2654435761) >>> 0) % 1000) / 1000;
      // Fewer waiting late at night, none in the small hours (P66).
      const want = Math.round((1 + busy * (STOP_CROWD - 1)) * outByHour(this.minutes));
      if (want <= 0) continue;
      if ((waiting.get(i) ?? 0) >= want || this.buses.some((b) => b.stop === i)) continue;
      // In view: someone walking by goes over to wait instead, now and then, if it's on their side of the street.
      const seen = !anywhere && dist < VISIBLE_SPAWN && this.visible(sh.x, sh.y);
      for (let tries = 0; tries < 8; tries++) {
        // Under the shelter's roof or along the kerb either side of it, kept back from the road.
        const u = (Math.random() - 0.5) * 9, out = -0.3 + Math.random() * 1;
        const x = sh.x + sh.ux * u + sh.nx * out, y = sh.y + sh.uy * u + sh.ny * out;
        if (!this.standable(sh, x, y) || !this.standable(sh, x + sh.nx * 0.35, y + sh.ny * 0.35)) continue;
        if (this.housed(x, y) || this.peds.some((o) => Math.abs(o.x - x) < 0.8 && Math.abs(o.y - y) < 0.8)) continue;
        let p: Ped | undefined;
        if (seen) {
          if (Math.random() > 0.35) break;
          p = this.peds.find((o) => !o.bus && !o.hall && !o.queue && o.state === State.Walk && !o.route.length && !o.crossing && Math.hypot(o.x - x, o.y - y) < 16 && !this.crossesRoad([o.x, o.y, x, y], RoadClass.Minor));
          if (!p) break;
        } else {
          const near = this.nearestLeg(x, y);
          if (!near) break;
          p = this.add(x, y, near.leg, near.t, near.offset, randomLook());
          p.mvx = p.mvy = 0;
          p.gaitSpeed = 0;
        }
        // Facing the road, turned a little up it to where the bus comes from (it runs along +u).
        const turn = 0.35 + Math.random() * 0.6;
        const fx = sh.nx * Math.cos(turn) - sh.ux * Math.sin(turn), fy = sh.ny * Math.cos(turn) - sh.uy * Math.sin(turn);
        p.bus = { stop: i, x, y, face: Math.atan2(fx, -fy), boarding: 0 };
        if (!seen) p.heading = p.bus.face;
        break;
      }
    }
  }

  /**
   * The way off a bus stop's island (岛式车站): along it to the end ahead, where the cycle lane is
   * crossed, then straight over to the pavement. Empty if there's no way found.
   */
  private offIsland(sh: Shelter): Waypoint[] {
    // The island's end ahead of the shelter, then halfway between the shelter's end and it (the
    // shelter's back panel shuts the way over the cycle lane beside it, the next bed's hedge the end).
    let k = 0;
    while (k < 30 && this.islandAt(sh.x + sh.ux * (k + 0.25), sh.y + sh.uy * (k + 0.25))) k += 0.25;
    const u = (SHELTER_HALF + k) / 2;
    if (k - SHELTER_HALF < 0.7) return [];
    const ex = sh.x + sh.ux * u + sh.nx * 0.2, ey = sh.y + sh.uy * u + sh.ny * 0.2;
    // The pavement is on the far side from the road.
    for (let d = 1; d <= 9; d += 0.5) {
      const ax = ex - sh.nx * d, ay = ey - sh.ny * d;
      if (!this.islandAt(ax, ay) && !this.offKerb(ax, ay) && this.free(ax, ay)) return [{ x: ex, y: ey, near: 0.4 }, { x: ex - sh.nx * 1.2, y: ey - sh.ny * 1.2, near: 0.5 }, { x: ax - sh.nx * 0.6, y: ay - sh.ny * 0.6 }];
    }
    return [];
  }

  /** Somewhere to stand at a stop: on its island, or on the pavement (not the road), clear of the shelter's posts and bench. */
  private standable(sh: Shelter, x: number, y: number): boolean {
    if (sh.island ? !this.islandAt(x, y) : this.offKerb(x, y)) return false;
    const p = this.pos;
    p.x = x;
    p.y = y;
    this.walls.resolveCircle(p, 0.33);
    this.posts?.resolveCircle(p, 0.33, this.terrain.heightAt(x, y));
    return Math.hypot(p.x - x, p.y - y) < 0.05;
  }

  /**
   * A bus at a stop with its doors open: a few get off by the middle door, one after another, and walk
   * off; those waiting there walk to the front door and get on (standing when the seats are taken).
   * It stays until they're off and on.
   */
  private serveBuses(dt: number): void {
    this.buses = this.traffic.servingBuses();
    for (const id of this.serving.keys()) if (!this.buses.some((b) => b.id === id)) this.serving.delete(id);
    for (const b of this.buses) {
      const sh = this.shelters[b.stop];
      if (!sh || Math.hypot(sh.x - b.x, sh.y - b.y) > 20) continue;
      let st = this.serving.get(b.id);
      if (!st) {
        // Some of those aboard get off here: none to a few.
        const n = b.passengers.filter((p) => !p.player).length;
        st = { off: Math.min(n, Math.floor(Math.random() * Math.min(4, 1 + n * 0.4))), next: 0.3, seen: 0 };
        this.serving.set(b.id, st);
      }
      st.seen += dt;
      st.next -= dt;
      const front0 = this.doorOf(b.id)!;
      // (Never the player, sat among them: they get off when they choose, ISSUES P49.)
      const others = b.passengers.filter((p) => !p.player);
      if (st.off > 0 && st.next <= 0 && others.length) {
        st.next = ALIGHT_EVERY * (0.8 + Math.random() * 0.5);
        st.off--;
        // By the middle door, or the front one where the middle one opens over the road (a short island).
        const door = [this.doorOf(b.id, true)!, front0].find((d) => this.standable(sh, d.x, d.y));
        const near = door && this.nearestLeg(door.x, door.y);
        if (door && near) {
          const rider = others[Math.floor(Math.random() * others.length)];
          b.passengers.splice(b.passengers.indexOf(rider), 1);
          const p = this.add(door.x, door.y, near.leg, near.t, near.offset, rider.look);
          // Stepping down from the door, away from the bus.
          const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
          p.heading = Math.atan2(fy, fx);
          p.mvx = fy * 0.6;
          p.mvy = -fx * 0.6;
          p.crossing = true;
          p.sideCross = false;
          // Off an island: along it to its end, then straight over the cycle lane to the pavement.
          if (sh.island) p.route = this.offIsland(sh);
        } else st.off = 0;
      }
      let boarding = false;
      const front = this.doorOf(b.id)!;
      for (let i = this.peds.length - 1; i >= 0; i--) {
        const p = this.peds[i];
        if (!p.bus || p.bus.stop !== b.stop || p.state !== State.Walk) continue;
        // Off to the door once the doors are open, those nearer first.
        if (!p.bus.boarding && st.seen < BOARD_WITHIN && st.seen > 0.4 + Math.hypot(p.x - front.x, p.y - front.y) * 0.25) {
          p.bus.boarding = b.id;
          p.crossing = true;
          p.sideCross = false;
        }
        if (p.bus.boarding !== b.id) continue;
        boarding = true;
        if (Math.hypot(p.x - front.x, p.y - front.y) > STEP_UP) continue;
        const seat = b.place();
        if (seat === null) {
          // Full: back to wait for the next one.
          p.bus.boarding = 0;
          continue;
        }
        b.passengers.push({ look: p.look, seat });
        this.peds.splice(i, 1);
      }
      if ((boarding || st.off > 0) && st.seen < MAX_HOLD) b.hold(1.2);
    }
  }

  /**
   * The dance hall in its hours (ISSUES B121): now and then someone walking by on its side goes over and in, or someone
   * new comes along the pavement from out of sight to it; others come down the stairs and out, and walk off. Some in pairs.
   */
  private serveHalls(dt: number, player: PlayerState): void {
    for (const h of this.halls) {
      const w = h.way, { come, go } = w.rates(this.minutes);
      if (Math.hypot(w.x - player.x, w.y - player.y) > HALL_RADIUS || this.peds.length >= this.wanted() + 12) continue;
      h.come -= dt;
      h.go -= dt;
      if (come > 0 && h.come <= 0) {
        const p = this.toHall(w, player);
        h.come = p ? (60 / come) * (0.5 + Math.random()) : 1;
        // A partner along a step behind.
        if (p && Math.random() < HALL_PAIRS) {
          const back = Math.sign((p.x - w.x) * w.ux + (p.y - w.y) * w.uy) || 1, x = p.x + w.ux * back * 1.1, y = p.y + w.uy * back * 1.1;
          const near = this.free(x, y) && !this.offKerb(x, y) && !this.housed(x, y) ? this.nearestLeg(x, y) : null;
          if (near) this.add(x, y, near.leg, near.t, near.offset, companionLook(p.look)).hall = { way: w, up: true, leg: -1, give: 45 };
        }
      }
      if (go > 0 && h.go <= 0) {
        const p = this.fromHall(w, h.pair);
        if (!p) h.go = 0.8;
        else if (!h.pair && Math.random() < HALL_PAIRS) {
          // Their partner a step behind them down the stairs.
          h.pair = companionLook(p.look);
          h.go = 1.3;
        } else {
          h.pair = null;
          h.go = (60 / go) * (0.5 + Math.random());
        }
      }
    }
  }

  /**
   * The museum's queue by the clock (ISSUES B126): from half past eight people come along the street and join the
   * back of it; from nine the front is let in through the gate every few seconds and the rest shuffle up; from four no
   * one more joins; at five those still in it go, and after dark there's no one. Filled at once where the street is
   * filled afresh (a teleport), else a newcomer at a time from out of sight behind the tail, or someone walking by.
   */
  private serveQueues(dt: number, player: PlayerState, anywhere: boolean): void {
    this.queues.forEach((q, qi) => {
      const L = q.line;
      if (Math.hypot(L.x - player.x, L.y - player.y) > (L.visit?.radius ?? QUEUE_RADIUS)) return;
      const { want, moving } = (L.schedule ?? queueWanted)(this.minutes, this.weekday);
      if (anywhere && moving && L.visit) this.seedVisitors(qi, player);
      const line = this.peds.filter((o) => o.queue && o.queue.line === qi && o.queue.leg === -1).sort((a, b) => a.queue!.slot - b.queue!.slot);
      line.forEach((o, i) => { o.queue!.slot = i; });
      if (!moving && want === 0) {
        for (const o of line) this.leaveQueue(o);
        return;
      }
      q.admit -= dt;
      const room = !L.visit || this.peds.filter((o) => o.queue?.line === qi && o.queue.leg >= 0).length < L.visit.limit;
      if (moving && room && line.length && q.admit <= 0) {
        const front = line[0], [sx, sy] = L.spots[0];
        if (Math.hypot(front.x - sx, front.y - sy) < 0.6) {
          front.queue!.leg = 0;
          if (L.visit) front.queue!.tour = q.nextTour++ % L.visit.itineraries.length;
          q.admit = (L.visit ? 9 : 2.5) + Math.random() * 4;
        } else q.admit = 0.5;
      }
      q.join -= dt;
      const full = Math.min(want, L.spots.length);
      if (line.length < full && (anywhere || q.join <= 0) && this.peds.length < this.wanted() + 30) {
        const count = anywhere ? full - line.length : 1;
        for (let k = 0; k < count; k++) this.joinQueue(qi, line.length + k, anywhere, player);
        q.join = 2.5 + Math.random() * 4;
      }
    });
  }

  /** On arrival by teleport, some visitors are already out on their tour. New ones still come through the gate. */
  private seedVisitors(qi: number, player: PlayerState): void {
    const visit = this.queues[qi].line.visit!;
    visit.itineraries.forEach(({ path }, tour) => {
      for (const portion of [0.29, 0.57, 0.78]) {
        const i = Math.floor(path.length * portion), [x, y] = path[i];
        const dist = Math.hypot(x - player.x, y - player.y);
        if (dist > 100 || !this.free(x, y) || this.peds.some((p) => Math.hypot(p.x - x, p.y - y) < 0.7)) continue;
        const near = this.nearestLeg(x, y);
        if (!near) continue;
        const p = this.add(x, y, near.leg, near.t, near.offset, this.hallLook());
        p.queue = { line: qi, slot: -1, leg: i + 1, tour, give: QUEUE_GIVE_UP };
      }
    });
  }

  /** Someone to the back of the queue: stood in their place already, someone walking by, or someone new out of sight. */
  private joinQueue(qi: number, slot: number, there: boolean, player: PlayerState): void {
    const L = this.queues[qi].line, [sx, sy] = L.spots[Math.min(slot, L.spots.length - 1)];
    let p: Ped | null = null;
    if (there) {
      const near = this.nearestLeg(sx, sy);
      if (!near) return;
      p = this.add(sx, sy, near.leg, near.t, near.offset, this.hallLook());
      p.heading = L.face;
      p.mvx = p.mvy = 0;
      p.gaitSpeed = 0;
    } else {
      const leaders = new Set(this.peds.map((o) => o.party));
      const by = this.peds.filter((o) => o.state === State.Walk && !o.rag && !o.bus && !o.dock && !o.hall && !o.queue && !o.argue && !o.watch && !o.fight && !o.swim && !o.party && !leaders.has(o)
        && !o.route.length && !o.crossing && Math.hypot(o.x - sx, o.y - sy) < 18 && CHARACTERS[o.look.type]?.age !== 'young' && !this.crossesRoad([o.x, o.y, sx, sy], RoadClass.Minor));
      if (by.length && Math.random() < 0.3) p = by[Math.floor(Math.random() * by.length)];
      const [tx, ty] = L.spots[L.spots.length - 1];
      for (let tries = 0; !p && tries < 8; tries++) {
        const d = QUEUE_FROM[0] + Math.random() * (QUEUE_FROM[1] - QUEUE_FROM[0]);
        const x = tx + L.ux * d, y = ty + L.uy * d;
        if (this.offKerb(x, y) || !this.free(x, y) || this.housed(x, y)) continue;
        if (this.visible(x, y) && Math.hypot(x - player.x, y - player.y) < VISIBLE_SPAWN) continue;
        const near = this.nearestLeg(x, y);
        if (near) p = this.add(x, y, near.leg, near.t, near.offset, this.hallLook());
      }
    }
    if (!p) return;
    p.queue = { line: qi, slot, leg: -1, give: QUEUE_GIVE_UP };
    p.stuck = 0;
    p.lastGap = Infinity;
  }

  /** Out of the queue (the museum shut): on along the street as anyone. */
  private leaveQueue(p: Ped): void {
    p.queue = null;
    p.stuck = 0;
    p.lastGap = Infinity;
    p.fromX = p.x;
    p.fromY = p.y;
  }

  /** Through the gate. Outdoor visitors stay visible, stop at the viewpoint, and rejoin street traffic on foot. */
  private walkIn(p: Ped, dt: number, player: PlayerState): void {
    const q = p.queue!, line = this.queues[q.line]?.line;
    const itinerary = line?.visit?.itineraries[q.tour ?? 0], path = itinerary?.path ?? line?.inside;
    if (!path || q.leg >= path.length) { q.leg = -2; return; }
    if (itinerary && (q.stopFor ?? 0) > 0) {
      q.stopFor = (q.stopFor ?? 0) - dt;
      const [x, y] = itinerary.pauses.find((pause) => pause.leg === q.leg - 1)!.lookAt;
      const dh = wrapAngle(Math.atan2(x - p.x, p.y - y) - p.heading);
      p.heading += THREE.MathUtils.clamp(dh, -TURN * dt, TURN * dt);
      p.mvx = p.mvy = p.speed = 0;
      return;
    }
    const [tx, ty] = path[q.leg], dx = tx - p.x, dy = ty - p.y, gap = Math.hypot(dx, dy);
    const want = Math.min(p.pace, 1.15), cur = Math.hypot(p.mvx, p.mvy), pace = cur + THREE.MathUtils.clamp(want - cur, -WALK_ACCEL * dt, WALK_ACCEL * dt);
    const step = Math.min(gap, pace * dt);
    if (gap > 1e-3) {
      const x = p.x + (dx / gap) * step, y = p.y + (dy / gap) * step;
      if (itinerary && this.blockedAt(x, y, p.z, player)) {
        p.mvx = p.mvy = p.speed = 0;
        return;
      }
      p.x = x;
      p.y = y;
      p.mvx = (dx / gap) * pace;
      p.mvy = (dy / gap) * pace;
      const dh = wrapAngle(Math.atan2(dx, -dy) - p.heading);
      p.heading += THREE.MathUtils.clamp(dh * Math.min(1, dt * 8), -TURN * dt, TURN * dt);
    }
    p.speed = dt > 0 ? step / dt : 0;
    if (gap - step > 0.1) return;
    if (itinerary?.pauses.some((pause) => pause.leg === q.leg)) q.stopFor = 4 + Math.random() * 4;
    if (++q.leg < path.length) return;
    if (!itinerary) { q.leg = -2; return; }
    const near = this.nearestLeg(p.x, p.y);
    if (near) {
      p.leg = near.leg;
      p.t = near.t;
      p.offset = near.offset;
    }
    this.leaveQueue(p);
  }

  /** Who goes dancing: grown-ups and the old, none on duty. */
  private hallLook(): Look {
    let look = randomLook();
    for (let i = 0; i < 12; i++) {
      const ch = CHARACTERS[look.type];
      if (ch && (ch.age === 'adult' || ch.age === 'old') && !ch.gait && !ch.dog && !LONERS.has(ch.id)) break;
      look = randomLook();
    }
    return look;
  }

  /** Someone off to the hall: one walking by on its side, or one new along the pavement out of sight. */
  private toHall(w: HallWay, player: PlayerState): Ped | null {
    const leaders = new Set(this.peds.map((o) => o.party));
    const by = this.peds.filter((o) => o.state === State.Walk && !o.rag && !o.bus && !o.dock && !o.hall && !o.queue && !o.argue && !o.watch && !o.fight && !o.swim && !o.party && !leaders.has(o)
      && !o.route.length && !o.crossing && Math.hypot(o.x - w.x, o.y - w.y) < 20 && CHARACTERS[o.look.type]?.age !== 'young' && !this.crossesRoad([o.x, o.y, w.x, w.y], RoadClass.Minor));
    let p: Ped | null = by.length && Math.random() < 0.4 ? by[Math.floor(Math.random() * by.length)] : null;
    for (let tries = 0; !p && tries < 6; tries++) {
      const d = (HALL_FROM[0] + Math.random() * (HALL_FROM[1] - HALL_FROM[0])) * (Math.random() < 0.5 ? 1 : -1);
      const x = w.x + w.ux * d, y = w.y + w.uy * d;
      if (this.offKerb(x, y) || !this.free(x, y) || this.housed(x, y)) continue;
      if (this.visible(x, y) && Math.hypot(x - player.x, y - player.y) < VISIBLE_SPAWN) continue;
      const near = this.nearestLeg(x, y);
      if (near) p = this.add(x, y, near.leg, near.t, near.offset, this.hallLook());
    }
    if (p) {
      p.hall = { way: w, up: true, leg: -1, give: 45 };
      p.stuck = 0;
      p.lastGap = Infinity;
    }
    return p;
  }

  /** Someone come down the stairs from the hall (at their top, out of sight from the street), once the way is clear. */
  private fromHall(w: HallWay, look: Look | null): Ped | null {
    const [x, y, z] = w.down[0], [nx, ny] = w.down[1];
    if (this.peds.some((o) => o.hall && o.hall.leg >= 0 && Math.hypot(o.x - x, o.y - y) < 0.9)) return null;
    const near = this.nearestLeg(w.x, w.y);
    if (!near) return null;
    const p = this.add(x, y, near.leg, near.t, near.offset, look ?? this.hallLook());
    p.z = z;
    p.hall = { way: w, up: false, leg: 1, give: 0 };
    p.heading = Math.atan2(nx - x, -(ny - y));
    p.mvx = p.mvy = 0;
    p.gaitSpeed = 0;
    return p;
  }

  /**
   * Along the way through the hall's door and up or down its stairs (ISSUES B121): easing into a walk, slower on the
   * stairs, turned the way they go, their height that of the stairs under them. Up at the top they've gone in; down at
   * the bottom, out on the pavement, they walk on as anyone.
   */
  private climb(p: Ped, dt: number): void {
    const h = p.hall!, path = h.up ? h.way.up : h.way.down;
    const [tx, ty, tz] = path[h.leg], [fx, fy, fz] = path[h.leg - 1];
    const dx = tx - p.x, dy = ty - p.y, gap = Math.hypot(dx, dy);
    const want = Math.abs(tz - fz) > 0.3 ? Math.min(p.pace, 0.7) : Math.min(p.pace, 1.15);
    const cur = Math.hypot(p.mvx, p.mvy), pace = cur + THREE.MathUtils.clamp(want - cur, -WALK_ACCEL * dt, WALK_ACCEL * dt);
    const step = Math.min(gap, pace * dt);
    if (gap > 1e-3) {
      p.x += (dx / gap) * step;
      p.y += (dy / gap) * step;
      p.mvx = (dx / gap) * pace;
      p.mvy = (dy / gap) * pace;
      const dh = wrapAngle(Math.atan2(dx, -dy) - p.heading);
      p.heading += THREE.MathUtils.clamp(dh * Math.min(1, dt * 8), -TURN * dt, TURN * dt);
    }
    const seg = Math.hypot(tx - fx, ty - fy) || 1;
    p.z = fz + (tz - fz) * THREE.MathUtils.clamp(1 - Math.hypot(tx - p.x, ty - p.y) / seg, 0, 1);
    p.speed = dt > 0 ? step / dt : 0;
    if (gap - step > 0.05) return;
    if (++h.leg < path.length) return;
    if (h.up) h.leg = -2;
    else {
      // Out: on along the street.
      p.hall = null;
      p.stuck = 0;
      p.lastGap = Infinity;
      p.fromX = p.x;
      p.fromY = p.y;
    }
  }

  /**
   * Back on their feet after a knock or a shove (ISSUES P39): if the player did it and is still about,
   * they go and have it out with them; otherwise they carry on, back to the pavement.
   */
  private afterKnock(p: Ped, player: PlayerState): void {
    const wronged = p.wronged, grudge = p.grudge;
    p.wronged = false;
    p.grudge = null;
    // Hit by the player on foot (ISSUES P44): they square up to them, or run.
    if (grudge === 'flee' && Math.hypot(player.x - p.x, player.y - p.y) < ARGUE_FAR) {
      this.flee(p, player.x, player.y, 6);
      return;
    }
    if (grudge === 'fight' && !player.vehicle && Math.hypot(player.x - p.x, player.y - p.y) < FIGHT_FAR) {
      p.fight = { timer: FIGHT_TIME, wait: 0.3 + Math.random() * 0.4, swing: -1, kind: 'jab', landed: false, swings: 0, gait: p.gait, palms: newHandAims() };
      p.gait = { ...arguing(p.gait), idle: p.gait.idle, idleScale: undefined };
      p.stuck = 0;
      p.lastGap = Infinity;
      p.route = [];
      p.bus = null;
      p.crossing = true;
      p.sideCross = false;
      return;
    }
    if (wronged && Math.hypot(player.x - p.x, player.y - p.y) < ARGUE_FAR) {
      p.argue = { mode: 'go', timer: 30, talk: 6 + Math.random() * 6, shout: 2 + Math.random() * 1.5, gait: p.gait };
      p.gait = arguing(p.gait);
      p.stuck = 0;
      p.lastGap = Infinity;
      p.route = [];
      p.bus = null;
      // Out into the road to the car if need be.
      p.crossing = true;
      p.sideCross = false;
      return;
    }
    this.backToPavement(p);
  }

  private stopFighting(p: Ped): void {
    if (!p.fight) return;
    p.gait = p.fight.gait;
    p.fight = null;
    p.pose.hold = true;
    this.backToPavement(p);
  }

  private stopArguing(p: Ped): void {
    if (!p.argue) return;
    p.gait = p.argue.gait;
    p.argue = null;
    this.backToPavement(p);
  }

  /** Walking on from where they are, by the nearest street (off the road first if they're on it). */
  private backToPavement(p: Ped): void {
    const near = this.nearestLeg(p.x, p.y);
    if (near) Object.assign(p, near);
    p.route = [];
    p.crossing = this.offKerb(p.x, p.y);
    p.sideCross = false;
    p.stuck = 0;
    p.lastGap = Infinity;
  }

  /** A rider back on their feet after being knocked off (traffic.ts): has it out with the player if they did it. */
  spawnRider(x: number, y: number, look: Look, heading: number, byPlayer: boolean): void {
    const player = this.lastPlayer;
    const near = this.nearestLeg(x, y);
    if (!near) return;
    const p = this.add(x, y, near.leg, near.t, near.offset, look);
    p.heading = heading;
    p.mvx = p.mvy = 0;
    p.gaitSpeed = 0;
    p.wronged = byPlayer;
    if (player) this.afterKnock(p, player);
  }
  /** The player as at the last update (riders handed over between updates go by it). */
  private lastPlayer: PlayerState | null = null;

  /** Someone thrown out of a hijacked vehicle, running away from (fromX, fromY). */
  spawnFleeing(x: number, y: number, look: Look, fromX: number, fromY: number): void {
    const near = this.nearestLeg(x, y);
    if (!near) return;
    const p = this.add(x, y, near.leg, near.t, near.offset, look);
    this.flee(p, fromX, fromY, 7);
  }

  /** Someone afloat at map (x, y) who wasn't one of the crowd (a rider thrown off a bridge, ISSUES P41): they swim out and walk on. */
  addSwimmer(x: number, y: number, heading: number, look: Look): void {
    const near = this.nearestLeg(x, y) ?? this.nearestLeg(x, y, 90);
    if (!near || !this.exits) return;
    this.startSwim(this.add(x, y, near.leg, near.t, near.offset, look), x, y, heading);
  }

  /** From afloat at map (x, y): swimming for the way out (swim.ts). */
  private startSwim(p: Ped, x: number, y: number, heading: number): void {
    if (!this.exits) return;
    p.swim = new Swimmer(x, y, heading, this.exits);
    p.x = x;
    p.y = y;
    p.state = State.Down;
    p.route = [];
    p.crossing = false;
    p.bus = null;
    p.mvx = p.mvy = 0;
    p.speed = 0;
    p.down = 0;
    p.rise = -1;
  }

  /** In the water: swimming, then up the steps or the bank; on land again, back to their way. */
  private swimming(p: Ped, dt: number, player: PlayerState): void {
    const w = p.swim!;
    // (The water puts out burning clothes.)
    p.burn = 0;
    w.step(dt);
    p.x = w.x;
    p.y = w.y;
    p.z = w.z;
    p.heading = w.heading;
    p.speed = 0;
    if (!w.done) return;
    p.swim = null;
    p.z = this.terrain.heightAt(p.x, p.y, w.z);
    const near = this.nearestLeg(p.x, p.y) ?? this.nearestLeg(p.x, p.y, 90);
    if (near) Object.assign(p, near);
    p.state = State.Walk;
    p.gaitSpeed = 0;
    p.idle = 0;
    this.afterKnock(p, player);
  }

  private nearestLeg(x: number, y: number, within = 30): { leg: Leg; t: number; offset: number } | null {
    let best: { leg: Leg; t: number; offset: number } | null = null, bestD = Infinity;
    this.graph.forEachNear(x, y, within, (edge, s, d) => {
      if (d >= bestD || !this.canWalk(edge)) return;
      bestD = d;
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const leg = { edge, dir };
      const [t0, t1] = this.span(leg);
      best = { leg, t: Math.min(Math.max(dir > 0 ? s : edge.line.length - s, t0), t1), offset: 0 };
    });
    if (best) {
      // The pavement on their side of the street, not the far one across the road.
      const b = best as { leg: Leg; t: number; offset: number };
      const P = [0, 0, 0, 0];
      let near = Infinity;
      for (const side of [1, -1] as const) {
        const off = this.offsetFor(b.leg, side);
        this.graph.point(b.leg, b.t, off, P);
        const d = Math.hypot(P[0] - x, P[1] - y);
        if (d < near) { near = d; b.offset = off; }
      }
    }
    return best;
  }

  private flee(p: Ped, fromX: number, fromY: number, seconds: number, from: { x: number; y: number } | null = null): void {
    p.bus = null;
    p.hall = null;
    p.queue = null;
    p.fleeFrom = from;
    if (p.state === State.Down) return;
    if (p.watch) this.stopWatching(p, false);
    p.state = State.Flee;
    p.timer = seconds * (0.8 + Math.random() * 0.4);
    const dx = p.x - fromX, dy = p.y - fromY;
    const d = Math.hypot(dx, dy) || 1;
    p.vx = dx / d;
    p.vy = dy / d;
  }

  /**
   * Someone knocked down (ISSUES P40): most of those about within `from` m come over and stand
   * round them on the pavement, watching, until a while after they're up again. Those already
   * running from something (a car going up) keep running.
   */
  private gather(down: Ped, from: number): void {
    this.gatherAt(down.x, down.y, from, () => !this.peds.includes(down) ? null : down.rag ? { x: down.rag.x, y: down.rag.y, up: false } : { x: down.x, y: down.y, up: down.state !== State.Down }, down);
  }

  /** The same round a rider knocked off in the traffic (traffic.ts), lying limp till they're handed over as one of us. */
  gatherRound(rag: Ragdoll, from = WATCH_FROM): void {
    let gone = false;
    this.gatherAt(rag.x, rag.y, from, () => {
      gone ||= rag.phase === 'done';
      return gone ? { x: rag.feet.x, y: -rag.feet.z, up: true } : { x: rag.x, y: rag.y, up: false };
    });
  }

  private gatherAt(x: number, y: number, from: number, at: Watch['at'], down?: Ped): void {
    for (const o of this.peds) {
      if (o === down || o.rag || o.state !== State.Walk || o.argue || o.watch || (o.hall && o.hall.leg >= 0) || (o.queue && o.queue.leg >= 0) || Math.hypot(o.x - x, o.y - y) > from) continue;
      // (Someone in the queue keeps their place, ISSUES B126.)
      if (o.queue) continue;
      // Not everyone: some only look round and walk on.
      if (Math.random() > WATCH_SHARE) continue;
      o.bus = null;
      o.watch = {
        at, ring: 2.4 + Math.random() * 2.2, round: (Math.random() - 0.5) * 1.2,
        timer: 40 + Math.random() * 20, after: 4 + Math.random() * 8, sx: o.x, sy: o.y, every: Math.random() * 0.3, gait: o.gait,
      };
      // A few get their phone out (calling for help), the rest stand as they stand.
      if (o.gait.kind !== 'carry' && o.gait.kind !== 'phone' && Math.random() < 0.25) o.gait = ownStyle(ON_PHONE, o.gait.walk);
      o.route = [];
      o.stuck = 0;
      o.lastGap = Infinity;
    }
  }

  private stopWatching(p: Ped, walkOn = true): void {
    if (!p.watch) return;
    p.gait = p.watch.gait;
    p.watch = null;
    if (walkOn) this.backToPavement(p);
  }

  /**
   * Where a watcher stands: `ring` m out from the one down, towards the watcher and a little round,
   * on the pavement; where that's the road, as near it as the pavement goes.
   */
  private watchSpot(p: Ped, w: Watch, cx: number, cy: number): void {
    const a0 = Math.atan2(p.y - cy, p.x - cx) + w.round * 0.15;
    const kerb = !this.offKerb(p.x, p.y);
    // Out to `ring` and on as far as needed for the pavement; failing that, a little further round.
    for (const da of [0, 0.5, -0.5, 1, -1]) {
      const ux = Math.cos(a0 + da), uy = Math.sin(a0 + da);
      for (let r = w.ring; r < w.ring + 4; r += 0.4) {
        const x = cx + ux * r, y = cy + uy * r;
        if (kerb && this.offKerb(x, y) || !this.free(x, y)) continue;
        w.sx = x;
        w.sy = y;
        return;
      }
    }
    w.sx = p.x;
    w.sy = p.y;
  }

  reset(): void {
    for (const p of this.peds) if (p.rag) this.ragdolls?.remove(p.rag);
    this.peds.length = 0;
    this.candidateTimer = 0;
    this.stopTimer = 0;
    this.serving.clear();
  }

  // ---------- per frame ----------

  /**
   * `player` is the player on foot or at the wheel (`vehicle` set, with its speed); `movers` every
   * vehicle on the move that can run someone down (the player's, one rolling on without them,
   * cars sliding after a crash). Returns how hard the player's vehicle hit people (the speed they
   * were sent off at, summed).
   */
  /**
   * A street's own crowd (a landmark's: 观前街, guanqianSitters.ts): how many more people about with the player at (x, y),
   * and how much more of a spawn's share a street (by name) takes. Both 1 everywhere else. `road`: a share by the map's
   * road (piece), 1 where not given (网师园's quiet walk west of its tablet wall, wangshiWalkRoads; B250).
   */
  busy: { near: (x: number, y: number) => number; street: (name: number) => number; road?: (road: number) => number } = { near: () => 1, street: () => 1 };

  /** How many people about: fewer in the rain, and as the picture tier has it (quality.ts); more on a busy street. */
  private wanted(): number {
    const at = this.lastPlayer ? this.busy.near(this.lastPlayer.x, this.lastPlayer.y) : 1;
    return Math.round(TARGET * at * quality.settings.people * (1 - RAIN_AWAY * RAIN.value) * outByHour(this.minutes));
  }

  private tick = 0;

  update(dt: number, camera: THREE.Camera, player: PlayerState, movers: Mover[] = []): number {
    this.tick++;
    this.lastPlayer = player;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    this.candidateTimer -= dt;
    const empty = this.peds.length === 0;
    if (this.candidateTimer <= 0) {
      this.candidateTimer = 1;
      this.refreshCandidates(player.x, player.y);
    }
    const target = this.wanted();
    const tries = empty ? target * 8 : Math.min(target - this.peds.length, 3) * 3;
    for (let i = 0; i < tries && this.peds.length < target; i++) this.trySpawn(player.x, player.y, empty);
    this.stopTimer -= dt;
    if (this.stopTimer <= 0) {
      this.stopTimer = STOP_EVERY;
      this.fillStops(player.x, player.y, empty);
      this.takeBikes(player.x, player.y);
    }
    this.serveBuses(dt);
    this.serveHalls(dt, player);
    this.serveQueues(dt, player, empty);

    let hits = 0;
    const v = player.vehicle;
    const eye = this.v.setFromMatrixPosition(camera.matrixWorld), ex = eye.x, ey = eye.y, ez = eye.z;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      // Out of view and not close by: they walk on, but aren't posed or drawn. A margin round the
      // view for the shadows they cast into it.
      const dx = p.x - ex, dy = p.z + 0.9 - ey, dz = -p.y - ez;
      p.seen = dx * dx + dy * dy + dz * dz < SEEN_NEAR * SEEN_NEAR || this.frustum.intersectsSphere(this.sphere.set(this.sphere.center.set(p.x, p.z + 0.9, -p.y), SEEN_MARGIN));
      if (this.ragdolls) {
        for (const m of movers) {
          if (p.state === State.Down || Math.abs(m.z - p.z) > LEVEL_GAP || Math.hypot(m.vx, m.vy) < 1 && Math.abs(m.spin) < 0.3) continue;
          const sent = this.struck(p, m);
          if (sent <= 0) continue;
          if (m.player) hits += sent;
          // Bystanders come to see (ISSUES P40).
          if (p.rag) this.gather(p, isCycle(m.type) ? WATCH_FROM_CYCLE : WATCH_FROM);
        }
      } else if (v && Math.abs(player.speed) > 1.5 && p.state !== State.Down && Math.abs(v.z - p.z) < LEVEL_GAP && this.hitBy(p, v, player.speed)) {
        hits += Math.abs(player.speed);
        // Bystanders come to see (ISSUES P40).
        this.gather(p, isCycle(v.type) ? WATCH_FROM_CYCLE : WATCH_FROM);
      }
      if (v && p.state === State.Walk && Math.abs(v.z - p.z) < LEVEL_GAP) this.dodge(p, v, player.speed);
      // Out of view and well off, stepped every other frame for twice the step (ISSUES F19); on their feet only
      // (someone knocked down, or burning, keeps every frame).
      const away = Math.abs(p.x - player.x) + Math.abs(p.y - player.y);
      const lazy = p.state === State.Walk && !p.rag && p.burn <= 0 && (quality.settings.halfRate ? away > LAZY_NEAR : !p.seen && away > LAZY_FROM);
      if (lazy && ((this.tick + p.lazyPhase) & 1)) p.owed += dt;
      else {
        this.step(p, dt + p.owed, player);
        p.owed = 0;
      }
      if (p.burn > 0) this.burning(p, dt);
      else if (p.scorch > 0) p.scorch = Math.max(0, p.scorch - dt * 0.5);
      const far = Math.hypot(p.x - player.x, p.y - player.y);
      // Going indoors as the rain sets in or the night draws on (P66): those out of sight, walking, while there are
      // more about than the rain and the hour allow.
      const rainedOff = (RAIN.value > 0.05 || outByHour(this.minutes) < 0.999) && far > 45 && this.peds.length > target + 4 && p.state === State.Walk && !p.rag && !p.bus && !p.hall && !p.queue && !this.visible(p.x, p.y);
      const line = p.queue && this.queues[p.queue.line]?.line;
      const visiting = line?.visit && Math.hypot(line.x - player.x, line.y - player.y) <= line.visit.radius;
      if ((far > DESPAWN_RADIUS && !visiting) || rainedOff || p.lost || p.dock?.stage === 'gone' || p.hall?.leg === -2 || p.queue?.leg === -2) {
        if (p.rag) this.ragdolls?.remove(p.rag);
        this.peds.splice(i, 1);
      }
    }
    this.separate();
    for (const p of this.peds) {
      if (p.rag) {
        // Limp: drawn as the body lies (ragdoll.ts).
        if (p.seen) this.figures.add(p.rag.matrix(this.m), p.look, p.rag.pose, p.rag.floor);
        continue;
      }
      if (p.swim) {
        // In the water: by the swimmer's pose, the feet well under the surface.
        if (!p.seen) continue;
        p.swim.pose(p.mocap, dt);
        Object.assign(p.pose, STANDING);
        p.pose.mocap = p.mocap;
        p.pose.hold = false;
        this.m.makeRotationY(p.heading).setPosition(p.x, p.z, -p.y);
        this.figures.add(this.m, p.look, p.pose);
        continue;
      }
      // Out of view, the ground asked again only every half metre (ISSUES F16). (On the dance hall's stairs, their height is the stairs', ISSUES B121.)
      if (!(p.hall && p.hall.leg >= 0)) this.terrain.followGround(p, p.seen ? 0 : 0.5);
      if (!p.seen) continue;
      this.m.makeRotationY(p.heading).setPosition(p.x, p.z, -p.y);
      this.figures.add(this.m, p.look, p.pose);
    }
    return hits;
  }

  /**
   * Someone touching a moving vehicle `m` (ISSUES P25): they trade momentum along where they touch,
   * a person weighing a twentieth of a car: the car hardly slows, they're sent off nearly at its
   * speed. Slowly, that's a shove; faster, they go limp, the legs taken by the bumper, the body
   * folding over the bonnet. Returns the speed they were sent off at (0: not touched).
   */
  private struck(p: Ped, m: Mover): number {
    const c = this.c4;
    if (Math.abs(p.x - m.x) > m.hl + 1 || Math.abs(p.y - m.y) > m.hl + 1) return 0;
    if (!contact(p.x, p.y, RADIUS, m.x, m.y, m.heading, m.hw, m.hl, c)) return 0;
    // The vehicle's velocity where it touches, against theirs; along the normal out of it, towards them.
    const nx = -c[2], ny = -c[3];
    const wx = m.vx - m.spin * (c[1] - m.y), wy = m.vy + m.spin * (c[0] - m.x);
    const closing = (wx - p.mvx) * nx + (wy - p.mvy) * ny;
    if (closing <= 0.3) return 0;
    const j = (1.1 * closing) / (1 / m.mass + 1 / PERSON_MASS);
    m.kick(-nx * j, -ny * j, c[0], c[1]);
    const dv = j / PERSON_MASS;
    if (dv < KNOCK_DOWN || !this.ragdolls) {
      // A nudge: they stagger off with it (and give the player a piece of their mind after).
      p.mvx += nx * dv;
      p.mvy += ny * dv;
      if (m.player && dv > 0.8) p.wronged = true;
      if (p.state === State.Walk) {
        p.state = State.Dodge;
        p.timer = 0.4;
        p.vx = nx;
        p.vy = ny;
      }
      return dv;
    }
    this.knockDown(p, nx * dv + p.mvx, ny * dv + p.mvy, isCycle(m.type) ? 0.35 : m.type === 2 ? 1.6 : 0.55, isCycle(m.type) ? 1.0 : 1.5, dv, !!m.player);
    return dv;
  }

  /**
   * Knocks someone off their feet, going limp: sent off at (vx, vy) map m/s, all of it to their
   * legs up to `low` m and less above, to `high` (ragdoll.ts hit).
   */
  knockDown(p: Ped, vx: number, vy: number, low: number, high: number, dv = Math.hypot(vx, vy), byPlayer = false): void {
    if (!this.ragdolls) return;
    p.wronged ||= byPlayer;
    p.hall = null;
    p.queue = null;
    if (p.rag) {
      p.rag.hit(vx, Math.min(3, dv * 0.12), -vy, low, high, 0.45);
      p.rag.out ||= tooHurt(dv);
      return;
    }
    const rag = this.ragdolls.spawn(p.look, true);
    this.v.set(p.x, p.z, -p.y);
    rag.start(this.v, p.heading, p.pose.mocap ?? null, p.mvx, 0, -p.mvy);
    // A little up with it, harder the harder the knock: over the bonnet.
    rag.hit(vx - p.mvx, Math.min(3, dv * 0.12), -(vy - p.mvy), low, high, 0.4);
    p.rag = rag;
    // Hit hard, they lie there (ISSUES P39).
    rag.out = tooHurt(dv);
    if (p.argue) this.stopArguing(p);
    if (p.fight) {
      this.stopFighting(p);
      p.floored++;
    }
    if (p.watch) this.stopWatching(p, false);
    p.bus = null;
    p.state = State.Down;
    p.route = [];
    p.crossing = false;
    p.mvx = p.mvy = 0;
    p.speed = 0;
  }

  /**
   * A body flying limp at (vx, vy) map m/s, its hips at (x, y) and height z, into people standing
   * (ISSUES P27): someone it touches takes a share of its momentum (much of a weight: about half
   * the closing speed) and goes over if that's enough, or staggers. Returns the share of its speed
   * the body lost to them.
   */
  bowl(_rag: Ragdoll, x: number, y: number, z: number, vx: number, vy: number): number {
    const sp = Math.hypot(vx, vy);
    let lost = 0;
    for (const p of this.peds) {
      if (p.rag || p.state === State.Down || z < p.z - 0.2 || z > p.z + 1.9) continue;
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d > RADIUS + 0.3) continue;
      const nx = d > 1e-3 ? dx / d : vx / (sp || 1), ny = d > 1e-3 ? dy / d : vy / (sp || 1);
      const closing = (vx - p.mvx) * nx + (vy - p.mvy) * ny;
      if (closing < 1.5) continue;
      const dv = closing * 0.55;
      if (dv > KNOCK_DOWN) this.knockDown(p, p.mvx + nx * dv, p.mvy + ny * dv, 1.2, 1.8, dv);
      else {
        p.mvx += nx * dv;
        p.mvy += ny * dv;
      }
      if (p.rag) this.gather(p, WATCH_FROM);
      lost += dv / (sp || 1);
    }
    return Math.min(0.8, lost);
  }

  /**
   * A fire at map point (x, y), height z, `power` 0..1, its flames `reach` m out from there, for dt s
   * (ISSUES V36): those walking near it keep away from it (they run off and come back to their way
   * after); anyone right against it soaks up its heat, and their clothes catch.
   */
  fire(x: number, y: number, z: number, power: number, reach: number, dt: number): void {
    for (const p of this.peds) {
      const px = p.rag ? p.rag.x : p.x, py = p.rag ? p.rag.y : p.y;
      if (Math.abs(p.z - z) > 2.5 || Math.abs(px - x) > FIRE_KEEP + reach || Math.abs(py - y) > FIRE_KEEP + reach) continue;
      const d = Math.max(0, Math.hypot(px - x, py - y) - reach);
      if (d < 0.35 + power * 0.5) {
        p.scorch += dt * power * 2.5;
        if (p.scorch > 1 && p.burn <= 0) {
          p.burn = BURN * (0.8 + Math.random() * 0.4);
          if (!p.rag) this.flee(p, x, y, 6, { x, y });
        }
      } else if (d < FIRE_KEEP && !p.rag && p.state !== State.Flee && p.state !== State.Down && p.burn <= 0) this.flee(p, x, y, 3 + Math.random() * 2, { x, y });
    }
  }

  /**
   * Someone's clothes alight (ISSUES V36): they run a few steps, then drop and roll (knocked down
   * gently, the ragdoll does the rest) and it goes out; drawn as flames over them all the while.
   */
  private burning(p: Ped, dt: number): void {
    p.burn -= dt * (p.rag ? 1.6 : 1);
    if (!p.rag && p.burn < BURN - BURN_RUN && p.state !== State.Down) {
      // Down, and rolling: over onto the ground, sideways.
      const side = Math.random() < 0.5 ? 1 : -1;
      this.knockDown(p, p.mvx * 0.4 + Math.cos(p.heading) * side * 1.2, p.mvy * 0.4 + Math.sin(p.heading) * side * 1.2, 0.3, 1.2, 2);
    }
    if (p.burn <= 0) { p.burn = 0; p.scorch = 0; return; }
    if (!this.flames || !p.seen) return;
    const k = Math.min(1, p.burn / 2);
    if (p.rag) this.flames.flame(p.rag.x, p.rag.y, p.rag.floor + 0.05, 0.25 * k, dt);
    else this.flames.flame(p.x, p.y, p.z + 0.55, 0.3 * k, dt);
  }

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): everyone standing within `radius` m
   * is thrown off their feet, away from it and up, the nearer the harder (`power` 1: a car's blast);
   * those further off run.
   */
  blast(x: number, y: number, z: number, radius: number, power: number): void {
    for (const p of this.peds) {
      if (p.rag || Math.abs(p.z - z) > 3) continue;
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy), f = 1 - d / radius;
      if (f <= 0) {
        if (d < radius * 3) this.flee(p, x, y, 8);
        continue;
      }
      const go = power * 12 * f, ux = dx / (d || 1), uy = dy / (d || 1);
      this.knockDown(p, p.mvx + ux * go, p.mvy + uy * go, 1.2, 1.8, go);
      (p.rag as Ragdoll | null)?.hit(0, 2 + power * 4 * f, 0, 5, 6, 1);
    }
  }

  /**
   * Something coming down through map point (x, y) at height z (a post going over, ISSUES V17 P27):
   * anyone standing within r there whose body reaches that high is knocked over, going at
   * (vx, vy, vz) map m/s. Whether anyone was.
   */
  crushed(x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number): boolean {
    let any = false;
    for (const p of this.peds) {
      if (p.rag || p.state === State.Down || z < p.z || z > p.z + 1.8 || Math.hypot(p.x - x, p.y - y) > r + RADIUS) continue;
      this.knockDown(p, p.mvx + vx, p.mvy + vy, 1.8, 2, Math.hypot(vx, vy, vz));
      (p.rag as Ragdoll | null)?.hit(0, vz, 0, 5, 6, 1);
      this.gather(p, WATCH_FROM);
      any = true;
    }
    return any;
  }

  /** Hit by someone fighting back (ISSUES P44): sent (vx, vy) map m/s (main.ts gives it to the player). */
  onPlayerHit: ((vx: number, vy: number) => void) | null = null;

  /**
   * The way (a heading, as the player's: forward along map (sin, -cos)) to the nearest person
   * standing within `within` m of map (x, y) and not much off `heading`, and how far: who a punch is aimed at.
   */
  target(x: number, y: number, z: number, heading: number, within: number): { heading: number; gap: number } | null {
    let best: Ped | null = null, bd = within;
    const fx = Math.sin(heading), fy = -Math.cos(heading);
    for (const p of this.peds) {
      if (p.state === State.Down || p.rag || p.swim || Math.abs(p.z - z) > LEVEL_GAP) continue;
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d >= bd || d < 1e-3 || (dx * fx + dy * fy) / d < 0.35) continue;
      best = p;
      bd = d;
    }
    return best ? { heading: Math.atan2(best.x - x, -(best.y - y)), gap: bd } : null;
  }

  /**
   * A blow from the player (ISSUES P44) thrown from map (x, y) at height z along (fx, fy), landing on
   * the nearest person standing within `reach` m in front: sent off at dv m/s, staggering, or knocked
   * down over KNOCK_DOWN. After, by who they are, they square up to the player, run, or have words.
   * Those about may run. Returns whether it landed.
   */
  hitFrom(kind: Strike, x: number, y: number, z: number, fx: number, fy: number, reach: number, dv: number): boolean {
    let p: Ped | null = null, bd = reach + RADIUS;
    for (const o of this.peds) {
      if (o.state === State.Down || o.rag || o.swim || Math.abs(o.z - z) > LEVEL_GAP) continue;
      const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy);
      if (d >= bd || d < 1e-3 || (dx * fx + dy * fy) / d < 0.55) continue;
      p = o;
      bd = d;
    }
    if (!p) return false;
    // Square to them along the line between, the way the blow went.
    const d = Math.hypot(p.x - x, p.y - y), nx = (p.x - x) / d, ny = (p.y - y) / d;
    const ch = CHARACTERS[p.look.type], man = ch?.sex === 'm' && ch.age !== 'old';
    const share = FIGHT_SHARE[kind === 'shove' ? 'shove' : 'punch'][man ? 'man' : 'other'];
    // Floored once already in this, most have had enough.
    const fights = Math.random() < share * (p.floored ? 0.3 : 1) && !p.fight;
    if (!p.fight) p.grudge = fights ? 'fight' : kind === 'shove' ? 'argue' : 'flee';
    p.wronged = true;
    if (dv >= KNOCK_DOWN && this.ragdolls) {
      // Over they go: a punch takes them high (back over), a shove at the chest.
      this.knockDown(p, nx * dv + p.mvx, ny * dv + p.mvy, kind === 'shove' ? 0.8 : 1.15, kind === 'shove' ? 1.5 : 1.8, dv, true);
      this.gather(p, WATCH_FROM_CYCLE);
    } else {
      // Reeling back a step or two with it, the arms out.
      p.mvx += nx * dv;
      p.mvy += ny * dv;
      p.reel = 0.25 + dv * 0.08;
      if (p.fight) {
        // In the fight already: the swing they were throwing is lost.
        p.fight.swing = -1;
        p.fight.wait = Math.max(p.fight.wait, 0.4);
      } else {
        if (p.argue) this.stopArguing(p);
        if (p.watch) this.stopWatching(p, false);
        p.bus = null;
        p.state = State.Dodge;
        p.timer = p.reel;
        p.vx = nx;
        p.vy = ny;
      }
    }
    // Those about who see it: some run.
    for (const o of this.peds) {
      if (o === p || o.state !== State.Walk || o.fight || o.argue || Math.hypot(o.x - p.x, o.y - p.y) > SCARE_FROM || Math.random() > SCARE_SHARE) continue;
      this.flee(o, x, y, 4 + Math.random() * 3);
    }
    return true;
  }

  /** Someone at (x, y) shouldered by the player sprinting at (vx, vy): knocked over if hard enough. */
  shoulder(x: number, y: number, vx: number, vy: number, z: number): number {
    let hit = 0;
    for (const p of this.peds) {
      if (p.state === State.Down || Math.abs(p.z - z) > LEVEL_GAP || Math.hypot(p.x - x, p.y - y) > RADIUS + 0.4) continue;
      const d = Math.hypot(p.x - x, p.y - y) || 1, nx = (p.x - x) / d, ny = (p.y - y) / d;
      const closing = (vx - p.mvx) * nx + (vy - p.mvy) * ny;
      if (closing < 4.5) continue;
      // Two people much of a weight: they take about half of it.
      this.knockDown(p, nx * closing * 0.6 + p.mvx * 0.4, ny * closing * 0.6 + p.mvy * 0.4, 1.4, 1.6);
      this.gather(p, WATCH_FROM_CYCLE);
      hit += closing;
    }
    return hit;
  }

  /**
   * Gets out of the way of the player's vehicle if it is about to run into
   * them: a quick sidestep off its path, or, from a car or bus coming fast,
   * running off (sideways first). Riding past close by, behind them or
   * slowly doesn't count, and nor does anything coming up from behind their
   * back: they never see it coming.
   */
  private dodge(p: Ped, v: Vehicle, speed: number): void {
    const sp = Math.abs(speed);
    const bike = isCycle(v.type);
    if (sp < (bike ? 4 : 3)) return;
    const [hw, hl] = sizeOf(v);
    // Forward is the way it's moving (backwards when reversing).
    const s = Math.sign(speed);
    const fx = Math.sin(v.heading) * s, fy = -Math.cos(v.heading) * s;
    const dx = p.x - v.x, dy = p.y - v.y;
    // Which way they face (someone walking backwards faces back along their way).
    const face = p.heading + (CHARACTERS[p.look.type]?.gait === 'backward' ? Math.PI : 0);
    const dl = Math.hypot(dx, dy) || 1;
    if ((-dx * Math.sin(face) + dy * Math.cos(face)) / dl < -0.25) return;
    const ahead = dx * fx + dy * fy - hl;
    if (ahead < -0.2 || ahead > sp * (bike ? 0.8 : 1.3)) return;
    const across = dx * -fy + dy * fx;
    if (Math.abs(across) > hw + RADIUS + (bike ? 0.2 : 0.7)) return;
    // Off the side of its path they're already on.
    const side = Math.abs(across) > 0.15 ? Math.sign(across) : Math.random() < 0.5 ? -1 : 1;
    if (!bike && sp > 10) {
      this.flee(p, v.x, v.y, 3);
    } else {
      p.state = State.Dodge;
      p.timer = (hw + RADIUS + 0.5 - Math.abs(across)) / DODGE_SPEED + 0.2;
    }
    p.vx = -fy * side;
    p.vy = fx * side;
  }

  /** Knocks a pedestrian over if the player's vehicle is touching them. */
  private hitBy(p: Ped, v: Vehicle, speed: number): boolean {
    const [hw, hl] = sizeOf(v);
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    const dx = p.x - v.x, dy = p.y - v.y;
    if (Math.abs(dx) > hl + 1 || Math.abs(dy) > hl + 1) return false;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    if (Math.abs(lf) > hl + RADIUS || Math.abs(lr) > hw + RADIUS) return false;
    // Thrown along the car's motion and off to the side it was hit on.
    const side = Math.sign(lr) || 1;
    const sp = Math.min(Math.abs(speed), 14);
    p.state = State.Down;
    p.timer = 1.6 + Math.random() * 0.8;
    p.vx = fx * Math.sign(speed) * sp * 0.6 + -fy * side * (2 + sp * 0.25);
    p.vy = fy * Math.sign(speed) * sp * 0.6 + fx * side * (2 + sp * 0.25);
    return true;
  }

  private step(p: Ped, dt: number, player: PlayerState): void {
    let mx = 0, my = 0, speed = 0;
    p.reel = Math.max(0, p.reel - dt);
    if (p.swim) { this.swimming(p, dt, player); return; }
    if (p.rag) {
      // Limp, then getting up (ragdoll.ts): where the body is is where they are.
      const r = p.rag;
      p.x = r.feet.x;
      p.y = -r.feet.z;
      p.z = r.floor;
      p.speed = 0;
      if (r.phase === 'swim' && this.exits) {
        // Afloat: they swim for it (ISSUES P41).
        this.ragdolls?.remove(r);
        p.rag = null;
        this.startSwim(p, r.x, r.y, Math.random() * Math.PI * 2);
        return;
      }
      if (r.phase !== 'done') return;
      this.ragdolls?.remove(r);
      p.rag = null;
      p.heading = r.heading;
      p.z = this.terrain.heightAt(p.x, p.y, r.feet.y);
      p.state = State.Walk;
      p.down = 0;
      p.rise = -1;
      p.gaitSpeed = 0;
      p.idle = 0;
      // Back up: at whoever did it, if it was the player and they're still about (ISSUES P39).
      this.afterKnock(p, player);
      return;
    }
    if (p.hall && p.hall.leg >= 0 && p.state === State.Walk) {
      // Through the dance hall's door and up or down its stairs (ISSUES B121).
      this.climb(p, dt);
      this.animate(p, dt, player);
      return;
    }
    if (p.queue && p.queue.leg >= 0 && p.state === State.Walk) {
      // Let in at the front of the museum's queue: through the gate and in (ISSUES B126).
      this.walkIn(p, dt, player);
      this.animate(p, dt, player);
      return;
    }
    if (p.state === State.Down) {
      p.mvx = p.mvy = 0;
      // Slide to a stop, lie there a moment, get up and run.
      mx = p.vx * dt;
      my = p.vy * dt;
      const sp = Math.hypot(p.vx, p.vy);
      const slow = Math.max(0, sp - 7 * dt) / (sp || 1);
      p.vx *= slow;
      p.vy *= slow;
      p.timer -= dt;
      p.down = Math.min(1, p.down + dt * 5);
      const getUp = mocapClip(GET_UP);
      if (getUp && p.down >= 1 && p.rise < 0) {
        // Flat on the ground: from here they lie, and get up, by the clip. It lies with the hips
        // nearer the feet than the tipped-over figure does, so the feet move back to leave the body
        // where it fell.
        p.rise = 0;
        const s = p.look.scale * (CHARACTERS[p.look.type]?.scale ?? 1);
        const back = s * (0.1 + BODY.hipY + getUp.sample(0, p.mocap).hip.z);
        mx -= Math.sin(p.heading) * back;
        my += Math.cos(p.heading) * back;
      }
      if (p.timer <= 0 && getUp && p.rise >= 0 && p.rise < getUp.duration) {
        p.rise += dt;
      } else if (p.timer <= 0) {
        p.state = State.Walk;
        if (p.rise >= 0) {
          // Already up.
          p.rise = -1;
          p.down = 0;
        }
        this.afterKnock(p, player);
      }
      speed = 0;
    } else {
      p.down = Math.max(0, p.down - dt * 2.5);
      let dx: number, dy: number;
      // Taking a public bike from its dock (ISSUES V39): where to, while at it.
      const docking = p.dock && p.state === State.Walk && !p.argue && !p.watch && !p.fight ? this.dockRide(p, dt) : null;
      if (p.state === State.Dodge) {
        dx = p.vx;
        dy = p.vy;
        // Reeling from a blow (ISSUES P44) is a stumbling step or two back, not a jump out of the way.
        speed = p.reel > 0 ? REEL_SPEED : DODGE_SPEED;
        p.timer -= dt;
        if (p.timer <= 0) {
          p.state = State.Walk;
          p.stuck = 0;
          p.lastGap = Infinity;
          if (p.wronged) this.afterKnock(p, player);
        }
      } else if (p.state === State.Flee) {
        // Keep running away from the player (or a fire, ISSUES V36).
        const from = p.fleeFrom ?? player;
        const ax = p.x - from.x, ay = p.y - from.y, ad = Math.hypot(ax, ay) || 1;
        p.vx += ((ax / ad) - p.vx) * Math.min(1, dt * 2);
        p.vy += ((ay / ad) - p.vy) * Math.min(1, dt * 2);
        dx = p.vx;
        dy = p.vy;
        speed = p.down > 0.3 ? 0 : RUN_SPEED;
        p.timer -= dt;
        if (p.timer <= 0) {
          const near = this.nearestLeg(p.x, p.y);
          if (near) Object.assign(p, near);
          p.fleeFrom = null;
          p.state = State.Walk;
          p.route = [];
          p.crossing = false;
        }
      } else if (p.fight) {
        // Squared up to the player (ISSUES P44): in to arm's length, and swinging.
        const f = p.fight;
        f.timer -= dt;
        dx = player.x - p.x;
        dy = player.y - p.y;
        const gap = Math.hypot(dx, dy);
        speed = 0;
        if (player.vehicle || player.riding) {
          // Off in a vehicle: words will have to do.
          this.stopFighting(p);
          p.wronged = true;
          this.afterKnock(p, player);
        } else if (gap > FIGHT_FAR || f.timer <= 0 || (f.swings >= FIGHT_SWINGS && f.swing < 0)) this.stopFighting(p);
        else if (f.swing >= 0) {
          f.swing += dt;
          const u = f.swing / SWING_T;
          if (!f.landed && u >= STRIKE_LANDS) {
            f.landed = true;
            // Lands if the player is still there in front of them.
            const fx = Math.sin(p.heading), fy = -Math.cos(p.heading);
            if (gap < FIGHT_NEAR + 0.35 && (dx * fx + dy * fy) / (gap || 1) > 0.55 && Math.abs(player.z - p.z) < LEVEL_GAP) {
              const dv = SWING_DV[f.kind === 'hook' ? 'hook' : 'jab'];
              this.onPlayerHit?.((dx / (gap || 1)) * dv, (dy / (gap || 1)) * dv);
            }
          }
          if (u >= 1) {
            f.swing = -1;
            f.wait = 0.5 + Math.random() * 0.8;
          }
        } else if (gap > FIGHT_NEAR + 0.2) {
          // In at them, round what's in the way; getting nowhere, they give up.
          speed = Math.min(2.6, Math.max(p.pace * 1.4, (gap - FIGHT_NEAR) * 2));
          p.veerTimer -= dt;
          if (p.veerTimer <= 0) {
            p.veerTimer = LOOK_EVERY;
            p.veer = this.veerAround(p, dx / gap, dy / gap, gap, player);
          }
          if (p.veer) {
            const c = Math.cos(p.veer), sn = Math.sin(p.veer);
            [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
          }
          p.stuck = gap > p.lastGap - 0.05 * dt ? p.stuck + dt : 0;
          p.lastGap = gap;
          if (p.stuck > 4) this.stopFighting(p);
        } else {
          f.wait -= dt;
          if (f.wait <= 0) {
            f.swing = 0;
            f.landed = false;
            f.swings++;
            f.kind = Math.random() < 0.6 ? 'jab' : 'hook';
          }
        }
      } else if (p.argue) {
        // Having it out with the player (ISSUES P39).
        const a = p.argue, v = player.vehicle;
        a.timer -= dt;
        let gx = player.x, gy = player.y, near = ARGUE_NEAR;
        if (v) {
          // At the driver's door (the left in a car; beside a bike or scooter's rider).
          const [hw] = sizeOf(v), lx = Math.cos(v.heading), ly = Math.sin(v.heading);
          const side = v.type === 0 && carLayout(v.model).seat.x < 0 ? -1 : 1;
          gx = v.x + lx * side * (hw + 0.75);
          gy = v.y + ly * side * (hw + 0.75);
          near = 0.6;
        }
        dx = gx - p.x;
        dy = gy - p.y;
        const gap = Math.hypot(dx, dy);
        speed = 0;
        if (gap > ARGUE_FAR || a.timer <= 0) this.stopArguing(p);
        else if (v && Math.abs(player.speed) > 3) {
          // Off they drive: stood shouting after them, then that's that.
          a.mode = 'shout';
          a.shout -= dt;
          if (a.shout <= 0) this.stopArguing(p);
        } else if (a.mode === 'talk' && gap < near + 2.5) {
          // Stood there giving them a piece of their mind, facing them.
          a.talk -= dt;
          dx = player.x - p.x;
          dy = player.y - p.y;
          if (a.talk <= 0) this.stopArguing(p);
        } else if (gap > near + 0.6) {
          // (Slowing to a stop takes most of a stride: they start to stop that much short.)
          a.mode = 'go';
          speed = Math.min(p.pace * 1.3, 1.9);
          // Round what's in the way, as anyone walking; getting nowhere (the river between), they give up.
          p.veerTimer -= dt;
          if (p.veerTimer <= 0) {
            p.veerTimer = LOOK_EVERY;
            p.veer = this.veerAround(p, dx / gap, dy / gap, gap, player);
          }
          if (p.veer) {
            const c = Math.cos(p.veer), sn = Math.sin(p.veer);
            [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
          }
          p.stuck = gap > p.lastGap - 0.05 * dt ? p.stuck + dt : 0;
          p.lastGap = gap;
          if (p.stuck > 5) this.stopArguing(p);
        } else a.mode = 'talk';
      } else if (p.watch) {
        // Stood round someone knocked down, watching (ISSUES P40).
        const w = p.watch, c = w.at();
        w.timer -= dt;
        if (c?.up) w.after -= dt;
        dx = 0;
        dy = 0;
        speed = 0;
        if (!c || w.timer <= 0 || w.after <= 0 || Math.hypot(c.x - p.x, c.y - p.y) > WATCH_FROM + 10) this.stopWatching(p);
        else {
          // (Once they're up, the watchers stay put, turning to see them go.)
          w.every -= dt;
          if (w.every <= 0 && !c.up) {
            w.every = 1;
            this.watchSpot(p, w, c.x, c.y);
            p.lastGap = Infinity;
          }
          dx = w.sx - p.x;
          dy = w.sy - p.y;
          const gap = Math.hypot(dx, dy);
          // A brisk few steps over; there, turned to look.
          speed = gap > 0.4 ? Math.min(p.pace * 1.25, 1.8, gap * 1.5) : 0;
          if (gap <= 0.4) {
            dx = c.x - p.x;
            dy = c.y - p.y;
          }
          // Held up on the way (a wall, the crowd): they watch from where they've got to.
          if (gap > 0.4) this.headway(p, gap, dt);
          else p.stuck = 0;
          if (p.stuck > 2) { w.sx = p.x; w.sy = p.y; p.stuck = 0; }
        }
      } else if (docking) {
        dx = docking.dx;
        dy = docking.dy;
        speed = docking.speed;
      } else if (p.queue) {
        // In the museum's queue (ISSUES B126): along to their place in it round what's in the way, then stood facing
        // the gate; shuffling up a place as the front goes in.
        const L = this.queues[p.queue.line]?.line;
        if (!L) {
          p.queue = null;
          dx = dy = speed = 0;
        } else {
          const [gx, gy] = L.spots[Math.min(p.queue.slot, L.spots.length - 1)];
          dx = gx - p.x;
          dy = gy - p.y;
          const gap = Math.hypot(dx, dy);
          speed = gap > 0.25 ? Math.min(p.pace, 0.35 + gap) : 0;
          if (gap > 3) {
            p.veerTimer -= dt;
            if (p.veerTimer <= 0) {
              p.veerTimer = LOOK_EVERY;
              p.veer = this.veerAround(p, dx / gap, dy / gap, gap, player);
            }
            if (p.veer) {
              const c = Math.cos(p.veer), sn = Math.sin(p.veer);
              [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
            }
          } else p.veer = 0;
          if (gap <= 0.25) {
            dx = Math.sin(L.face);
            dy = -Math.cos(L.face);
          }
          // Held up on the way (a wall, a car across the pavement): in time they give it up and walk on.
          if (gap > 1) p.queue.give -= dt;
          else p.queue.give = QUEUE_GIVE_UP;
          if (p.queue.give <= 0) this.leaveQueue(p);
        }
      } else if (p.hall) {
        // Off to the dance hall (ISSUES B121): over to its door round what's in the way, then in (climb); held up too long, they give it up.
        const h = p.hall, [gx, gy] = h.way.up[0];
        dx = gx - p.x;
        dy = gy - p.y;
        const gap = Math.hypot(dx, dy);
        speed = Math.min(p.pace, 0.5 + gap);
        p.veerTimer -= dt;
        if (p.veerTimer <= 0) {
          p.veerTimer = LOOK_EVERY;
          p.veer = this.veerAround(p, dx / (gap || 1), dy / (gap || 1), gap, player);
        }
        if (p.veer) {
          const c = Math.cos(p.veer), sn = Math.sin(p.veer);
          [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
        }
        h.give -= dt;
        this.headway(p, gap, dt);
        if (gap < 0.45) h.leg = 1;
        else if (h.give <= 0 || p.stuck > 6) {
          p.hall = null;
          p.stuck = 0;
        }
      } else if (p.bus) {
        // At a bus stop: stood in front of the shelter facing the road, or off to the front door of the bus that's come.
        const b = p.bus, door = b.boarding ? this.doorOf(b.boarding) : null;
        if (b.boarding && !door) b.boarding = 0;
        const gx = door?.x ?? b.x, gy = door?.y ?? b.y;
        dx = gx - p.x;
        dy = gy - p.y;
        const gap = Math.hypot(dx, dy);
        speed = door ? Math.min(p.pace * 1.15, 1.6) : gap > 0.35 ? Math.min(p.pace, gap * 1.5) : 0;
        if (!door && gap <= 0.35) {
          dx = Math.sin(b.face);
          dy = -Math.cos(b.face);
        }
      } else {
        // Walk toward a point moving along the street (round the corner first, if turning). (A companion walks
        // by their leader's leg and route, ISSUES B100.)
        const inParty = this.follow(p);
        let waiting = false;
        const w = p.route[0];
        // (A corner inside something, parked e-bikes standing on it: got to once beside it, ISSUES P54.)
        const wGap = w ? Math.hypot(w.x - p.x, w.y - p.y) : 0;
        if (w && (wGap < (w.near ?? 1.2) || (!w.cross && wGap < 3.5 && this.blockedAt(w.x, w.y, p.z, player)))) {
          // At the kerb by a zebra crossing: wait for the green man.
          if (w.cross && p.waited < 70 && !this.signals!.walkAcross(w.cross)) {
            waiting = true;
            p.waited += dt;
          } else {
            p.route.shift();
            if (!p.route.length) p.crossing = false;
            p.waited = 0;
          }
        }
        this.graph.point(p.leg, p.t, p.offset, tmp);
        // (Never behind them along the street: P62. A companion's is their leader's.)
        if (!inParty && !p.route.length) {
          const ahead = (tmp[0] - p.x) * tmp[2] + (tmp[1] - p.y) * tmp[3];
          if (ahead < LEAD_MIN) {
            p.t = Math.min(p.t + LEAD - ahead, this.span(p.leg)[1]);
            this.graph.point(p.leg, p.t, p.offset, tmp);
          }
        }
        const next = p.route[0];
        const gx = next?.x ?? tmp[0], gy = next?.y ?? tmp[1];
        dx = gx - p.x;
        dy = gy - p.y;
        const gap = Math.hypot(dx, dy);
        // The point walked toward moves on when they're close, or when it lies inside something
        // (a parked bike, a stone ball), so they head on past it. (A companion's moves with their leader's.)
        if (!inParty && !p.route.length && (gap < 1.5 || (gap < 3.5 && this.blockedAt(gx, gy, p.z, player)))) {
          p.t += p.pace * dt * 1.3;
          if (p.t >= this.span(p.leg)[1]) this.chooseNext(p);
          // (Any street's: a road's pavement can run on into them too, 537 at 娄门桥's east end, ISSUES V45 甲批收尾.)
          else if (this.bridgeAhead(p)) {
            this.turnRound(p);
            // (The lanes both ways, standing at their edge: turned round there every step, 833 times in 28 s at 娄门桥's
            // west end (793,931); on along the nearest pavement instead, or, none that leads off them, gone, ISSUES P62.)
            if (this.bridgeAhead(p) && (!this.rehome(p) || this.bridgeAhead(p))) p.lost = true;
          }
        } else if (p.stuck > 1 && !p.route.length && gap < 3.5 && this.span(p.leg)[1] - p.t < 3 && !this.reachable(p.x, p.y, gx, gy, p.z, true)) {
          // A wall across the way where it ends (a path mapped on through a gateway that isn't there):
          // back from it, not pressing at it (ISSUES P54). (Held up a moment first: a row of bollards is got through.)
          this.turnRound(p);
        }
        // Getting nowhere (a wall, parked e-bikes, a crowd jostling them about on the spot): turn back.
        if (waiting || Math.hypot(p.x - p.fromX, p.y - p.fromY) > STRAY) {
          p.fromX = p.x;
          p.fromY = p.y;
          p.stuck = 0;
          p.giveUps = 0;
          p.edged = false;
        } else p.stuck += dt;
        // A parked scooter or bike across the way (a narrow pavement, a car at its kerb beside it: 吉庆街 (-548,-725), where
        // everyone coming pressed at it 3 s and turned back at the same spot): edged through between them first (P62).
        if (p.stuck > EDGE_AFTER && !waiting && !p.edged && p.squeeze <= 0 && this.cycleAhead(p, gx, gy)) {
          p.edged = true;
          p.squeeze = SQUEEZE_TIME;
        }
        if (p.stuck > 3) {
          // Turned back once and no better: what they make for can't be got to from here (across a
          // road, past a wall), so on by a pavement they can walk to; then turning back again, and so on (ISSUES P54).
          if (++p.giveUps % 2 || !this.rehome(p)) this.turnRound(p);
          // Hemmed in by parked e-bikes (against a wall, or between rows of them): edged out between them.
          p.squeeze = SQUEEZE_TIME;
          p.stuck = 0;
          p.lastGap = Infinity;
        }
        // (Standing with a leader who waits at the kerb for the green man: waiting too, not stuck.)
        if (inParty && p.party && p.party.speed < 0.05 && Math.hypot(p.party.x - p.x, p.party.y - p.y) < 2.5) {
          waiting = true;
          p.stuck = 0;
        }
        // A little quicker in the rain (art-style「下雨」: 走快).
        speed = waiting ? 0 : p.pace * (1 + 0.2 * RAIN.value);
        // Keeping level with the leader (abreast) or a step behind: a little faster when dropped back, slower when ahead.
        if (inParty && p.party) {
          const L = p.party, hx = Math.sin(L.heading), hy = -Math.cos(L.heading);
          const along = (p.x - L.x) * hx + (p.y - L.y) * hy - (p.partyOff && !L.route.length ? 0 : -0.9);
          speed *= THREE.MathUtils.clamp(1 - along * 0.6, 0.55, 1.35);
        }
        // Bear off round anything standing in the way.
        const dl = Math.hypot(dx, dy) || 1;
        let ux = dx / dl, uy = dy / dl;
        p.veerTimer -= dt;
        if (p.veerTimer <= 0 && !waiting) {
          p.veerTimer = LOOK_EVERY;
          p.veer = this.veerAround(p, ux, uy, gap, player);
        }
        if (p.veer) {
          const c = Math.cos(p.veer), s = Math.sin(p.veer);
          [ux, uy] = [ux * c - uy * s, ux * s + uy * c];
        }
        // Step around the player on foot, and around vehicles in the way.
        let sx = 0, sy = 0;
        const avoid = (ox: number, oy: number, range: number) => {
          const rx = ox - p.x, ry = oy - p.y, d = Math.hypot(rx, ry);
          if (d > range || d < 1e-3 || (rx * ux + ry * uy) / d < -0.2) return;
          // Sidestep perpendicular to the way they're going, away from the obstacle
          // ((uy, -ux) is to their right; an obstacle on the right sends them left).
          const side = rx * uy - ry * ux > 0 ? -1 : 1;
          const push = 2 * (1 - d / range);
          sx += uy * side * push;
          sy += -ux * side * push;
        };
        if (!player.vehicle && !player.riding && Math.abs(player.z - p.z) < LEVEL_GAP) avoid(player.x, player.y, 2.8);
        this.traffic.forEachNear(p.x, p.y, 7, (vx, vy, heading, hw, hl, vs) => {
          // Nearest point of the vehicle's footprint.
          const fx = Math.sin(heading), fy = -Math.cos(heading);
          const lx = p.x - vx, ly = p.y - vy;
          const along = lx * fx + ly * fy, across = lx * fy - ly * fx;
          const lf = Math.max(-hl, Math.min(hl, along)), lr = Math.max(-hw, Math.min(hw, lx * -fy + ly * fx));
          avoid(vx + fx * lf - fy * lr, vy + fy * lf + fx * lr, 1.6);
          // In front of a moving vehicle: step further aside, whichever way they're walking.
          if (vs > 0.5 && along > hl && along < hl + 5 && Math.abs(across) < hw + 0.9) {
            const side = across >= 0 ? 1 : -1;
            sx += fy * side * 1.4;
            sy += -fx * side * 1.4;
          }
        }, p.z);
        // Someone coming the other way on their line (two parties meeting head-on down 平江路 jammed five people
        // in a knot, ISSUES P57): each bears off to the side away from the other, to their right when square on,
        // so the two pass. (Not their own company, nor anyone going their way.)
        if (!waiting) {
          for (const o of this.peds) {
            if (o === p || o.state !== State.Walk || o.party === p || p.party === o || (p.party && o.party === p.party)) continue;
            const rx = o.x - p.x, ry = o.y - p.y;
            if (Math.abs(rx) > ONCOMING || Math.abs(ry) > ONCOMING || Math.abs(o.z - p.z) > LEVEL_GAP) continue;
            const ahead = rx * ux + ry * uy, across = rx * uy - ry * ux;
            if (ahead < 0.2 || ahead > ONCOMING || Math.abs(across) > 1.1 || o.mvx * ux + o.mvy * uy > -0.2) continue;
            const side = across > 0.15 ? -1 : 1, push = 1.1 * (1 - ahead / ONCOMING);
            // (Only where that side is clear, at the slant they'd step off at and right beside them: not into the shops'
            // pots and boards, a wall, nor off the kerb into the road, which the crossings check caught at 察院场.)
            const kerb = !p.route.length && !this.offKerb(p.x, p.y);
            if (this.clearAhead(p, ux, uy, -side * Math.max(0.5, Math.atan(push)), 1.5, player, kerb) < 1.5) continue;
            if (kerb && this.offKerb(p.x + uy * side * 0.8, p.y - ux * side * 0.8)) continue;
            sx += uy * side * push;
            sy += -ux * side * push;
          }
        }
        dx = ux + sx;
        dy = uy + sy;
      }
      // Their pace goes towards the one wanted no quicker than a body can change it, easing into it
      // and slowing to a stop; the way they go swings round to the way wanted at a walker's turn rate.
      const dl = Math.hypot(dx, dy), walk = p.state === State.Walk;
      const cur = Math.hypot(p.mvx, p.mvy);
      const pace = cur + THREE.MathUtils.clamp(speed - cur, -(walk ? WALK_ACCEL : RUN_ACCEL) * dt, (walk ? WALK_ACCEL : RUN_ACCEL) * dt);
      if (dl > 1e-3) {
        const want = Math.atan2(dx, dy);
        let way = cur > 0.05 ? Math.atan2(p.mvx, p.mvy) : want;
        const turn = (walk ? WALK_TURN : RUN_TURN) * dt;
        way += THREE.MathUtils.clamp(Math.atan2(Math.sin(want - way), Math.cos(want - way)), -turn, turn);
        p.mvx = Math.sin(way) * pace;
        p.mvy = Math.cos(way) * pace;
      } else if (cur > 1e-3) {
        p.mvx *= pace / cur;
        p.mvy *= pace / cur;
      }
      mx = p.mvx * dt;
      my = p.mvy * dt;
      // Facing the way they go (nearly still, the way they mean to), turned at a person's pace.
      const going = Math.hypot(p.mvx, p.mvy) > 0.25;
      const fx = going ? p.mvx : dx, fy = going ? p.mvy : dy;
      if (Math.hypot(fx, fy) > 1e-3) {
        const dh = Math.atan2(Math.sin(Math.atan2(fx, -fy) - p.heading), Math.cos(Math.atan2(fx, -fy) - p.heading));
        p.heading += THREE.MathUtils.clamp(dh * Math.min(1, dt * 8), -TURN * dt, TURN * dt);
      }
    }
    const pos = this.pos;
    pos.x = p.x + mx;
    pos.y = p.y + my;
    // Round the trunks and posts first: the walls (and what stands outside the shops) have the last word.
    this.posts?.resolveCircle(pos, RADIUS, p.z);
    this.offProps(pos);
    this.walls.resolveCircle(pos, RADIUS, p.z);
    p.squeeze = Math.max(0, p.squeeze - dt);
    this.fleet.resolveCircle(pos, RADIUS, player.vehicle ?? undefined, p.z, p.squeeze > 0 ? SQUEEZE : RADIUS);
    this.traffic.resolveCircle(pos, RADIUS, false, p.z);
    if (!player.vehicle && !player.riding && Math.abs(player.z - p.z) < LEVEL_GAP) {
      // The player shoulders people aside.
      const ox = pos.x - player.x, oy = pos.y - player.y, od = Math.hypot(ox, oy);
      if (od < RADIUS + 0.35 && od > 1e-4) {
        pos.x += (ox / od) * (RADIUS + 0.35 - od);
        pos.y += (oy / od) * (RADIUS + 0.35 - od);
      }
    }
    // Round the player's car or scooter, not through it (traffic and parked ones are walls already; the
    // player's own is left out of those, its knocks are struck(); stood still it's in the way like any).
    const own = player.vehicle;
    if (own) {
      const [hw, hl] = sizeOf(own), depth = contact(pos.x, pos.y, RADIUS, own.x, own.y, own.heading, hw, hl, this.c4);
      if (depth > 0) {
        pos.x -= this.c4[2] * depth;
        pos.y -= this.c4[3] * depth;
      }
    }
    // Off a bus at an island stop, over the cycle lane: back to keeping to the kerb once on the pavement.
    if (p.crossing && !p.route.length && !p.bus && !this.offKerb(p.x, p.y)) p.crossing = false;
    // Walking along a pavement, nobody steps off the kerb onto a carriageway (ISSUES P36): the step
    // goes along the kerb instead, or not at all. Crossing over, or pushed out there already, they may.
    const kerb = this.kerbFor(p);
    if (kerb !== null && this.offKerb(pos.x, pos.y, kerb) && !this.offKerb(p.x, p.y, kerb)) {
      const nx = pos.x, ny = pos.y;
      if (!this.offKerb(nx, p.y, kerb)) pos.y = p.y;
      else if (!this.offKerb(p.x, ny, kerb)) pos.x = p.x;
      else { pos.x = p.x; pos.y = p.y; }
    }
    // Off a bus on a stop's island (岛式车站), on the way to its end: nobody steps off its road side into the bus lane.
    // (Stepping aside for a bike coming down the cycle lane on its other side took one into it: bus-riders (-69,-453).)
    if (p.state === State.Walk && p.crossing && p.route.length && !p.route.some((w) => w.cross) && this.islandAt(p.x, p.y)
      && !this.islandAt(pos.x, pos.y) && this.inMotorLane(pos.x, pos.y)) {
      const nx = pos.x, ny = pos.y;
      if (this.islandAt(nx, p.y) || !this.inMotorLane(nx, p.y)) pos.y = p.y;
      else if (this.islandAt(p.x, ny) || !this.inMotorLane(p.x, ny)) pos.x = p.x;
      else { pos.x = p.x; pos.y = p.y; }
    }
    // Found out in a carriageway while just walking (not crossing, no way over planned): back up onto the kerb at a
    // walker's pace. (At a lane's mouth onto a dual carriageway people stood still 0.4 m out in the road, waiting
    // their turn round the corner: 西麒麟巷 at 养育巷, 九胜巷 at 人民路, the crossings check from B113 to B123; T28.)
    // (Not someone coming to watch, arguing or squared up: they go where it happened, T28.)
    if (p.state === State.Walk && !p.crossing && !p.route.length && !p.bus && !p.watch && !p.argue && !p.fight && !p.grudge && !p.fleeFrom) {
      const out = this.kerbOut(pos.x, pos.y);
      if (out) {
        const step = Math.min(out[2], 1.2 * dt);
        pos.x += out[0] * step;
        pos.y += out[1] * step;
      }
    }
    // Nor shoved through a shop's door from the street (round a tree by its door, ISSUES P5): they stay outside.
    if (this.indoors(pos.x, pos.y) && !this.indoors(p.x, p.y)) {
      pos.x = p.x;
      pos.y = p.y;
    }
    // Nor into a metro entrance's mouth, over its stairs and escalators at street level (B258):
    // pushed back onto its rim like a wall, they slide along it and round.
    this.rims?.(pos);
    if (!this.terrain.isOpenWater(pos.x, pos.y)) {
      // (No faster than anyone runs: a push aside over a very short frame would read as a sprint.)
      p.speed = dt > 0 ? Math.min(Math.hypot(pos.x - p.x, pos.y - p.y) / dt, RUN_SPEED * 1.5) : 0;
      // Held up by a wall or a parked bike: only what they covered carries on; shoved aside by a
      // car or the player, they stagger off with it, but no quicker than SHOVED: a push over a frame
      // of a fraction of a millisecond made a speed of hundreds of m/s that flung them off further
      // each frame, until the town froze (ISSUES P24).
      if (dt > 0 && p.state !== State.Down && Math.hypot(pos.x - p.x - mx, pos.y - p.y - my) > 0.3 * dt) {
        const gx = (pos.x - p.x) / dt, gy = (pos.y - p.y) / dt;
        const k = Math.min(1, Math.max(Math.hypot(p.mvx, p.mvy), SHOVED) / (Math.hypot(gx, gy) || 1));
        p.mvx = gx * k;
        p.mvy = gy * k;
      }
      p.x = pos.x;
      p.y = pos.y;
    } else {
      p.speed = 0;
      p.mvx = p.mvy = 0;
    }
    this.animate(p, dt, player);
  }

  /** Their steps, their glance at the player, their pose for the frame. */
  private animate(p: Ped, dt: number, player: PlayerState): void {
    // Walk cycle, or tumbling over. By the clips the steps keep pace with the ground covered.
    p.gaitSpeed += (p.speed - p.gaitSpeed) * Math.min(1, dt * 6);
    p.idle += dt;
    // A glance at the player (or their vehicle) passing within a few metres, ahead or to the side: the head turns
    // to them for a couple of seconds, then away for a few, not to stare (ISSUES P55).
    let look = 0;
    if (p.down === 0 && p.seen) {
      const gx = player.x - p.x, gy = player.y - p.y, d2 = gx * gx + gy * gy;
      if (d2 < GLANCE_FROM * GLANCE_FROM && Math.abs(player.z - p.z) < LEVEL_GAP) {
        const rel = wrapAngle(Math.atan2(gx, -gy) - p.heading);
        if (Math.abs(rel) < 1.9) {
          if (p.glance >= 0) {
            p.glance += dt;
            look = THREE.MathUtils.clamp(rel, -1, 1) * p.curious;
            if (p.glance > 1.5 + 2 * p.curious) p.glance = -(2.5 + 3 * (1 - p.curious));
          } else p.glance = Math.min(0, p.glance + dt);
        }
      } else p.glance = 0;
    }
    p.carriage.setLook(look);
    p.carriage.update(dt, p.heading, p.gaitSpeed, p.down === 0);
    // Turning on the spot, the feet shuffle round.
    const steps = p.down === 0 ? p.carriage.shuffle(p.gaitSpeed) : p.gaitSpeed;
    p.phase = mocapClip(p.gait.walk) ? stepPhase(p.phase, steps, dt, p.gait) : p.phase + dt * (3 + p.speed * 2.2);
    if (!p.seen) return;
    walkPose(p.pose, p.phase, Math.min(1, p.speed / 1.2), Math.min(1, Math.max(0, (p.speed - 1.8) / 2)));
    p.pose.down = p.down;
    if (p.down > 0) {
      p.pose.armL = p.pose.armR = -2.4 * p.down;
      p.pose.legL = 0.3 * p.down;
      p.pose.legR = -0.2 * p.down;
    }
    const rise = p.rise >= 0 ? mocapClip(GET_UP) : undefined;
    let clip = false;
    if (rise) {
      // Lying there, then getting up, by the clip; what was in their hands is dropped meanwhile.
      rise.sample(p.rise, p.mocap);
      p.pose.down = 0;
      p.pose.hold = false;
      clip = true;
    } else if (p.down === 0) {
      // Walking backwards for exercise (the figure is turned round): the steps run backwards.
      const backwards = CHARACTERS[p.look.type]?.gait === 'backward';
      clip = gaitPose(p.mocap, steps, backwards ? -p.phase : p.phase, p.idle, p.gait);
    }
    p.pose.bend = clip && !rise ? p.carriage.apply(p.mocap) : undefined;
    p.pose.mocap = clip ? p.mocap : undefined;
    p.pose.arms = p.gait.kind === 'phone' || (p.gait.kind === 'carry' && p.gaitSpeed < CARRY_RUN) ? 'clip' : undefined;
    // Hit (ISSUES P44): reeling with the arms out; squared up, the fists up and swinging.
    if (clip && !rise && p.reel > 0) {
      const k = Math.min(1, p.reel * 3);
      staggerArms(p.mocap, k, true, p.reel);
      p.pose.bend = (p.pose.bend ?? 0) - 0.3 * k;
      p.pose.arms = 'clip';
    } else if (clip && !rise && p.fight) {
      const f = p.fight;
      strikePose(p.mocap, 1, f.swing >= 0 ? f.kind : null, f.swing >= 0 ? f.swing / SWING_T : 0, f.palms);
      p.pose.bend = (p.pose.bend ?? 0) + 0.03;
      p.pose.arms = 'clip';
      // Whatever they carry is out of their hands while they fight (stopFighting gives it back); the fists made.
      p.pose.hold = false;
    }
    p.pose.fist = clip && !rise && p.fight ? FISTS : undefined;
    p.pose.palms = clip && !rise && p.fight ? p.fight.palms : undefined;
    p.pose.phoneAtEar = p.gait.kind === 'phone' && !rise;
  }

  /**
   * Whether someone may be moved to (x, y): not into a canal, nor from the street into a shop, nor, just walking, jostled
   * off the kerb onto a carriageway (P36's rule for a step; a knot of people at 前庙巷's mouth, a car and an e-bike turning
   * in through them, shoved the one at the kerb out into 临顿路: the crossings check's (128,730), ISSUES P61).
   */
  private mayStep(p: Ped, x: number, y: number): boolean {
    const kerb = this.kerbFor(p);
    if (kerb !== null && this.offKerb(x, y, kerb) && !this.offKerb(p.x, p.y, kerb)) return false;
    // (Nor up against what stands at a shop door: kept clear of it walking, then shoved onto it, 十全街 (731,-608), P62.)
    if (this.nearProp(x, y, PROP_CLEAR - 0.02) && !this.nearProp(p.x, p.y, PROP_CLEAR - 0.02)) return false;
    return !this.terrain.isOpenWater(x, y) && (!this.indoors(x, y) || this.indoors(p.x, p.y));
  }

  /** Keeps people from walking through each other. */
  private separate(): void {
    const peds = this.peds;
    for (let i = 0; i < peds.length; i++) {
      const a = peds[i];
      for (let j = i + 1; j < peds.length; j++) {
        const b = peds[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > 0.7 || Math.abs(dy) > 0.7) continue;
        // (Through the dance hall's door and on its stairs, each keeps to their own side, ISSUES B121.)
        if ((a.hall && a.hall.leg >= 0) || (b.hall && b.hall.leg >= 0)) continue;
        const d = Math.hypot(dx, dy);
        if (d >= 0.65 || d < 1e-4) continue;
        // (Company walks shoulder to shoulder: not pushed apart unless they'd overlap, ISSUES B100.)
        if ((a.party === b || b.party === a) && d >= 0.4) continue;
        const push = (0.65 - d) / 2 / d;
        // Not into a canal, nor jostled from the street through a shop's door.
        if (!a.rag && this.mayStep(a, a.x - dx * push, a.y - dy * push)) {
          a.x -= dx * push;
          a.y -= dy * push;
        }
        if (!b.rag && this.mayStep(b, b.x + dx * push, b.y + dy * push)) {
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
  }
}
