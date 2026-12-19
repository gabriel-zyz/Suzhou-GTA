import * as THREE from 'three';
import { AMENITY_STRIDE, DUTY_CAR_MODELS, type WorldData } from '../world/types';
import { DOCK_KIND } from '../world/dockPads';
import type { Look } from '../people/figures';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { BODY_COLORS, MAX_DENTS, STAND_LEAN, VehicleType, bikeCranksGeometry, centreStandGeometry, placeCentreStand, isCycle, parkedCarGeometry, bikeStandGeometry, placeStand, releaseParkedGeometry, rimGeometry, shareGeometry, vehicleGeometry, vehicleGeometryFar, vehicleGlassMaterial, vehicleMaterial, wheelGeometry, wheelSpots, BIKE, LIE_LIFT, LIE_ROLL, lieLift } from './models';
import { CARS, PEDICAB_SHIFT, TOP_SAMPLES, carGeometry, carLayout, carTops, carTraits, handlingOf, isGreen, parkedModel, placeRandom, rimOf, springsOf } from './cars';
import { packTraits } from './traits';
import { BUS, busGeometry } from './bus';
import { CYCLES, centreTopOf, cycleFar, cycleGeometry, cycleKind, cycleWheel } from './cycles';
import { batchPlate } from './plates';
import { bodyMatrix, newSway, wheelMatrix, type Sway } from './suspension';
import { boxMatrix, rattleMatrix, type Rattle } from './rattle';
import { LOAD_FEEL, Load, loadGeometry, pickLoad } from './loads';
import { rehang, harm, heat, ignite, newWreck, type Wreck } from './wreck';
import { FINE_TIER, FineCar, FineCycle, brakeMatrix, fineCycleKind, fineScooter, fineTier, warmStep } from './fineTier';
import { hasFine } from './cars';
import { brakeGeometry, rimGeometryFine } from './models';

const CHUNK_SIZE = 200;
const GRID = 20;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Footprint half extents (m): [halfWidth, halfLength]. */
export const VEHICLE_SIZE: Record<VehicleType, [number, number]> = {
  [VehicleType.Car]: [0.92, 2.25],
  [VehicleType.Ebike]: [0.22, 0.85],
  [VehicleType.Bus]: [BUS.hw, BUS.hl],
  [VehicleType.Bike]: [0.3, 0.9],
};

/** A vehicle's footprint half extents: a car's by its model. */
export function sizeOf(v: { type: VehicleType; model?: number; variant?: number }): [number, number] {
  if (v.variant && isCycle(v.type)) { const k = cycleKind(v.type, v.variant); return [k.hw, k.hl]; }
  if (v.type !== VehicleType.Car) return VEHICLE_SIZE[v.type];
  const l = carLayout(v.model ?? 0);
  return [l.hw, l.hl];
}

/** A vehicle's Lamps w: its plate number and colour (models.ts Lamps). */
export const plateLamp = (v: { plate?: number; green: boolean }): number => (v.plate ?? 0) * 4 + (v.green ? 1 : 0);

/** Two things this far apart in height are on different levels (a viaduct and the street under it). */
export const LEVEL_GAP = 2.5;

/** Rough masses (a car = 1), for what happens when vehicles collide. */
export const MASS: Record<VehicleType, number> = {
  [VehicleType.Car]: 1,
  [VehicleType.Ebike]: 0.15,
  [VehicleType.Bus]: 6,
  // A 20 kg bike and its rider.
  [VehicleType.Bike]: 0.1,
};

/**
 * A vehicle's own mass (ISSUES V21): a car's by its kind (an SUV heavier, a fire engine five times a
 * saloon: cars.ts handlingOf), a scooter's by its kind, the rest by their type.
 */
export const massOf = (v: { type: VehicleType; model?: number; variant?: number }): number =>
  v.type === VehicleType.Car ? handlingOf(v.model ?? 0).mass : v.variant && isCycle(v.type) ? cycleKind(v.type, v.variant).mass : MASS[v.type];

/** A vehicle's wheels: its model's (a car), its kind's (a scooter), its type's. */
export const spotsOf = (v: { type: VehicleType; model?: number; variant?: number }) => (v.variant && isCycle(v.type) ? cycleKind(v.type, v.variant).wheels : wheelSpots(v.type, v.model ?? 0));

/** How much of the closing speed bounces back in a crash (0: they stick together). */
const RESTITUTION = 0.25;

/**
 * A parked e-bike or bike on its own, without a rider (the e-bike about 90 kg, the bike 20 kg):
 * what a car hitting one gives it.
 */
const PARKED_MASS: Record<VehicleType, number> = { [VehicleType.Car]: 1, [VehicleType.Ebike]: 0.07, [VehicleType.Bus]: 6, [VehicleType.Bike]: 0.016 };

/**
 * What a moving body's collisions did to it (ISSUES V13): the impulse on it (mass × m/s, map x and
 * y; a car's mass is 1) and its turning moment about (ox, oy), counter-clockwise on the map. Whoever
 * moves the body sets the origin, passes it to what it hits, and applies the sums.
 */
export interface Kick {
  jx: number;
  jy: number;
  tq: number;
  ox: number;
  oy: number;
  /** Where it was hit: the contact points summed, weighted by the size of each impulse (w). */
  px: number;
  py: number;
  w: number;
}

export const newKick = (): Kick => ({ jx: 0, jy: 0, tq: 0, ox: 0, oy: 0, px: 0, py: 0, w: 0 });

/** Empties a kick, for a body centred at (ox, oy). */
export function clearKick(k: Kick, ox: number, oy: number): Kick {
  k.jx = k.jy = k.tq = k.px = k.py = k.w = 0;
  k.ox = ox;
  k.oy = oy;
  return k;
}

/** Adds an impulse (jx, jy) on the body, at map point (px, py). */
export function addKick(k: Kick, jx: number, jy: number, px: number, py: number): void {
  k.jx += jx;
  k.jy += jy;
  k.tq += (px - k.ox) * jy - (py - k.oy) * jx;
  const w = Math.hypot(jx, jy);
  k.px += px * w;
  k.py += py * w;
  k.w += w;
}

/** Turning inertia of a body of mass m and half extents hw, hl (a uniform box). */
export const inertiaOf = (m: number, hw: number, hl: number) => (m * (4 * hl * hl + 4 * hw * hw)) / 12;

/**
 * Damage from a knock that changed a vehicle's speed by `dv` (m/s), at map point (px, py), `h` m off
 * the ground: its health goes down (ISSUES V13), and a car's panels there are pushed in (models.ts
 * dentOf), deeper on a harder knock, deepening a dent already there.
 */
/**
 * How much of a vehicle's health a knock that changed its speed by `dv` (m/s) takes (ISSUES V13, V30): nothing
 * under 3 m/s, then growing as dv^1.5, so it takes several hard crashes to smoke and burn: 36 km/h into a wall
 * about 0.06, 60 km/h 0.15, 100 km/h 0.37. (It was (dv - 2)² × 0.004: 60 km/h took 0.86, a car burnt after one.)
 */
export const wear = (dv: number): number => 0.003 * Math.max(0, dv - 3) ** 1.5;

export function damage(v: Vehicle, px: number, py: number, h: number, dv: number): void {
  // (A bus is six cars' weight: a knock that moves it 1 m/s breaks its glass all the same, ISSUES V35.)
  if (dv < 1.5) { if (v.type === VehicleType.Bus) harm(v, px, py, h, dv); return; }
  v.health = Math.max(0, (v.health ?? 1) - wear(dv));
  if (v.dents) addDent(v.dents, v, px, py, h, dv);
  // Windows, panels, tyres, fire (ISSUES V16).
  harm(v, px, py, h, dv);
}

/** Pushes in a dent (as damage) into `list` (or the one dent kept), for a body at (v.x, v.y) facing v.heading. */
export function addDent(dents: THREE.Vector4[] | THREE.Vector4, v: { x: number; y: number; heading: number }, px: number, py: number, h: number, dv: number): void {
  if (dv < 1.5) return;
  const list = Array.isArray(dents) ? dents : [dents];
  const dx = px - v.x, dy = py - v.y;
  // The vehicle's frame: x to its left ((cos h, sin h) on the map), z forward ((sin h, -cos h)).
  const x = dx * Math.cos(v.heading) + dy * Math.sin(v.heading), z = dx * Math.sin(v.heading) - dy * Math.cos(v.heading);
  const depth = Math.min(0.24, 0.0035 * dv * dv);
  let shallow = list[0];
  for (const k of list) {
    if (k.w > 0 && Math.hypot(k.x - x, k.z - z) < 0.6) {
      k.w = Math.min(0.3, k.w + depth * 0.6);
      return;
    }
    if (k.w < shallow.w) shallow = k;
  }
  if (depth > shallow.w) shallow.set(x, h, z, depth);
}

/**
 * Where a circle (centre (x, y), `radius`) touches a vehicle footprint (centre (cx, cy), scene
 * `heading`, half extents hw, hl): `out` gets the touching point on the body and the unit normal
 * from the circle into the body. Returns how deep the circle is in, or 0 if it doesn't touch.
 */
export function contact(x: number, y: number, radius: number, cx: number, cy: number, heading: number, hw: number, hl: number, out: number[]): number {
  const fx = Math.sin(heading), fy = -Math.cos(heading);
  const rx = -fy, ry = fx;
  const dx = x - cx, dy = y - cy;
  const lf = dx * fx + dy * fy, lr = dx * rx + dy * ry;
  const cf = Math.max(-hl, Math.min(hl, lf)), cr = Math.max(-hw, Math.min(hw, lr));
  const of = lf - cf, or = lr - cr;
  const d = Math.hypot(of, or);
  if (d >= radius) return 0;
  let nf: number, nr: number, depth: number;
  if (d > 1e-6) {
    nf = -of / d;
    nr = -or / d;
    depth = radius - d;
  } else {
    // Centre inside the footprint: out through the nearest side.
    const df = hl - Math.abs(lf), dr = hw - Math.abs(lr);
    if (df < dr) { nf = -Math.sign(lf || 1); nr = 0; depth = df + radius; }
    else { nr = -Math.sign(lr || 1); nf = 0; depth = dr + radius; }
  }
  out[0] = cx + fx * cf + rx * cr;
  out[1] = cy + fy * cf + ry * cr;
  out[2] = fx * nf + rx * nr;
  out[3] = fy * nf + ry * nr;
  return depth;
}

/**
 * The impulse (mass x speed) a body moving at (vx, vy) with mass m1 gives one moving at (ux, uy)
 * with mass m2 when it runs into it along the normal (nx, ny); 0 if they are already parting.
 */
export function impulse(vx: number, vy: number, ux: number, uy: number, nx: number, ny: number, m1: number, m2: number): number {
  const closing = (vx - ux) * nx + (vy - uy) * ny;
  return closing > 0 ? ((1 + RESTITUTION) * closing) / (1 / m1 + 1 / m2) : 0;
}

/** Spin (rad/s) an impulse (jx, jy) at a point (px, py) off a body's centre gives it, toned down: tyres grip. */
export function spinFrom(px: number, py: number, jx: number, jy: number, m: number, hw: number, hl: number): number {
  const inertia = (m * (4 * hl * hl + 4 * hw * hw)) / 12;
  return Math.max(-2.5, Math.min(2.5, (0.45 * (px * jy - py * jx)) / inertia));
}

/**
 * Height and nose-up pitch for a vehicle at a map point, from the ground under
 * its front and rear axles (`half` apart from the centre). Points over open
 * water fall back to the centre height, so a wheel off a bank edge can't tip it.
 * `ref` is the vehicle's height a moment ago (see Terrain.heightAt).
 */
export function groundPose(terrain: Terrain, x: number, y: number, heading: number, half: number, ref = 0): [number, number] {
  const fx = Math.sin(heading) * half, fy = -Math.cos(heading) * half;
  const hc = terrain.heightAt(x, y, ref);
  let hf = terrain.heightAt(x + fx, y + fy, hc), hb = terrain.heightAt(x - fx, y - fy, hc);
  if (hf < hc - 0.8) hf = hc;
  if (hb < hc - 0.8) hb = hc;
  return [Math.max(hc, (hf + hb) / 2), Math.atan2(hf - hb, 2 * half)];
}

/**
 * A vehicle in map space (x = east, y = north). `heading` uses the scene
 * convention shared with the player: the nose points along (sin h, cos h)
 * in scene x/z, i.e. (sin h, -cos h) on the map.
 */
export interface Vehicle {
  type: VehicleType;
  /** Which kind of car (cars.ts CARS); 0 for the rest. */
  model: number;
  /** Green plates: a new-energy car, no exhaust. */
  green: boolean;
  /** Its plate number (plates.ts: which lettering in the atlas). */
  plate?: number;
  /** A parked car with someone sat in it, waiting (they get out and run when it's taken or shoved). */
  occupied?: boolean;
  /** How it differs from others of its kind: wear, window film, what it carries (traits.ts). */
  traits?: number;
  /** Which kind of e-bike or bike it is (cycles.ts; 0 or none: the first). */
  variant?: number;
  color: THREE.Color;
  x: number;
  y: number;
  /** Height of the surface it stands on (0 on the street, more on a bridge or viaduct). */
  z: number;
  heading: number;
  /**
   * Set while parked as part of an instanced or batched batch. A parked car is drawn up close in
   * full (`near`), further off plainer (`far`), a long way off as boxes (`distant`): the batch's
   * geometry ids; `lod` which it is now (3: too far to draw).
   */
  instance?: { meshes: (THREE.InstancedMesh | THREE.BatchedMesh)[]; index: number; near?: number; far?: number; distant?: number; lod?: number };
  /** A standalone car's lamps (vehicleMaterial's Lamps), set by whoever drives it. */
  lamps?: THREE.Vector4;
  /** Set once the player has taken the vehicle; it stays a standalone object afterwards. */
  object?: THREE.Mesh;
  /** Knocked over by a car: flying or tumbling (`moving`), or lying on its side, where it can be driven over. */
  knocked?: Knock;
  /** A shared bike's kickstand: 0 down (parked) .. 1 swung up (ridden; ISSUES V20). */
  stand?: number;
  /** The lean a standalone bike stands at, left alone (rad, as sync's `lean`): over onto its kickstand (STAND_LEAN, ISSUES V33). */
  roll?: number;
  /**
   * What is on the rack (loads.ts, ISSUES V42), and its colour: a delivery box (a scooter taken from a delivery rider;
   * the default with a colour), a top case, a carton.
   */
  box?: THREE.Color;
  load?: Load;
  /** Ridden by the player, a bike or scooter shaken by the road and its box rocking on the rack (rattle.ts, ISSUES V41). */
  rattle?: Rattle;
  /** A standalone vehicle's body on its springs, its wheels turning (suspension.ts), and the wheels. */
  sway?: Sway;
  wheels?: THREE.Object3D[];
  /** 1 new .. 0 wrecked, and a car's dents (models.ts MAX_DENTS), once it has been knocked about (ISSUES V13). */
  health?: number;
  dents?: THREE.Vector4[];
  /** Being driven (by the player, or rolling on driverless after they got out): drive.ts Driver. */
  driven?: Driven;
  /** Rolled over onto its side or roof (drive.ts, tumble.ts): it lies as it is and can't be driven. */
  overturned?: boolean;
  /** Who sits in it (a driver from traffic whose car was knocked out of it): they get out once it stops; and who rode with them. */
  occupant?: Look;
  passengers?: Look[];
  /** Broken windows, panels loose or gone, burst tyres, fire (wreck.ts, ISSUES V16): a standalone vehicle's. */
  wreck?: Wreck;
  /** Out of traffic or taken from it: done with, it goes once far enough away (Fleet.prune). */
  transient?: boolean;
  /** A public bike's lock in its dock (ISSUES V39), while it stands there. */
  dock?: DockSlot;
  /** Drawn fine now (fineTier.ts, ISSUES V49): a standalone one's meshes changed to the fine ones (`brakes`: its wheels' brakes); a parked one out of its batch, a FineCar in its place (`lent`). */
  fine?: boolean;
  brakes?: THREE.Mesh[];
  lent?: boolean;
}

/** A lock in a public bike dock (苏州公共自行车, amenities.ts Dock, ISSUES V39): where a bike stands in it, front wheel in. */
export interface DockSlot {
  x: number;
  y: number;
  z: number;
  /** Scene heading of a bike in it (its nose into the lock). */
  heading: number;
  /** The bike standing in it, or null. */
  bike: Vehicle | null;
}

/** The public bikes' green (苏州公共自行车, 因果巷 全景 2019: lime green frames). */
const PUBLIC_BIKE = new THREE.Color('#6fae3c');
/** A docked bike's middle, out from the dock's rail (amenities.ts Dock: the locks at -0.5, the bike 1.8 m long). */
const DOCK_OUT = 0.45;
/** Seconds to pull a bike back out of its lock and swing it round to ride off, and how far straight back it comes first (m). */
export const UNDOCK_TIME = 1.8;
export const UNDOCK_BACK = 1.9;

/** A bike being pulled out of its dock (ISSUES V39): from its lock back out over a curve, turned round to `h1`. */
interface Undock {
  x0: number; y0: number; h0: number;
  cx: number; cy: number;
  x1: number; y1: number; h1: number;
  s: number;
}

/** A shared bike with its kickstand down (V20): it leans over onto it (STAND_LEAN, ISSUES V33). The other bicycles stand on a centre stand. */
/** Nearer than this (m), the loads on the parked e-bikes are drawn (ISSUES V42). */
const LOAD_NEAR = 120;

/** Where a load stands on a two-wheeler's rack ([y, z], CycleKind.rack): the step-through's for one without its own. */
export const rackOf = (v: { type: VehicleType; variant?: number }): readonly [number, number] => cycleKind(v.type, v.variant ?? 0).rack ?? [0.92, -0.8];

/** How a load on a vehicle's rack rocks (rattle.ts), or null: nothing there. */
export const loadFeelOf = (v: { box?: THREE.Color; load?: Load }) => (v.box ? LOAD_FEEL[v.load ?? Load.Delivery] : null);

/** A parked e-bike's kind by `r` (0..1): the seated kinds in the shares they have in traffic (cycles.ts weight). */
function parkedVariant(r: number): number {
  const ks = CYCLES[VehicleType.Ebike];
  let x = r * ks.reduce((t, k) => t + k.weight, 0);
  const i = ks.findIndex((k) => (x -= k.weight) < 0);
  return i < 0 ? 0 : i;
}

const onStand = (v: Vehicle) => v.type === VehicleType.Bike && !v.variant && (v.stand ?? 0) < 0.5 && !v.driven;

/** Someone at the wheel of a standalone vehicle (drive.ts Driver): how it moves, and taking a knock as it drives. */
export interface Driven {
  vx: number;
  vy: number;
  spin: number;
  /** An impulse (map, a car's mass 1) on it at map point (px, py), `h` m off the ground. */
  kick(jx: number, jy: number, px: number, py: number, h: number): void;
}

/** A moving vehicle as a body that can hit people and what they're thrown against (crowd.ts, ragdoll.ts). */
export interface Mover {
  x: number;
  y: number;
  z: number;
  heading: number;
  hw: number;
  hl: number;
  vx: number;
  vy: number;
  spin: number;
  mass: number;
  type: VehicleType;
  model: number;
  /** Takes the knock back from what it hit: an impulse (jx, jy) at (px, py). */
  kick(jx: number, jy: number, px: number, py: number): void;
  /** The player's own vehicle. */
  player?: boolean;
}

/** An e-bike sent flying: velocity, spin, and how it ends up lying. */
interface Knock {
  vx: number;
  vy: number;
  vz: number;
  /** Height above the ground. */
  air: number;
  spin: THREE.Vector3;
  quat: THREE.Quaternion;
  moving: boolean;
  /** Which side it ends up lying on. */
  side: number;
  /** Seconds since it came to rest (settling onto its side). */
  rest: number;
  sunk: boolean;
  /** Gone into the water (it has splashed), sinking (ISSUES P41). */
  wet?: boolean;
}

/** A parked car shoved by the player's: sliding on locked wheels, turning a little. */
interface Shove {
  vx: number;
  vy: number;
  spin: number;
}

/** Closing speed (m/s) above which a car knocks a parked e-bike over rather than being stopped by it. */
const KNOCK_SPEED = 0.8;
const GRAVITY = 13;
const BIKE_RADIUS = 0.45;
/** Deceleration (m/s²) of a shoved car scrubbing along on its tyres. */
const SCRUB = 6.5;
const tmp = [0, 0, 0, 0];

/** All vehicles in the world: parked batches plus the few the player has moved. */
export class Fleet {
  /** Something going into a canal at map (x, y) at `speed` m/s (main.ts: a splash, ISSUES P41). */
  onSplash: ((x: number, y: number, speed: number) => void) | null = null;
  readonly group = new THREE.Group();
  /** Parked batches in full detail, drawn nearby, and their plain stand-ins for afar. */
  readonly detailed = new THREE.Group();
  readonly plain = new THREE.Group();
  private readonly vehicles: Vehicle[] = [];
  private readonly cells = new Map<string, Vehicle[]>();
  private readonly free: Vehicle[] = [];
  private readonly flying: Vehicle[] = [];
  /** The locks of the public bike docks (ISSUES V39), and the bikes being pulled out of them. */
  readonly dockSlots: DockSlot[] = [];
  private readonly undocking = new Map<Vehicle, Undock>();
  private readonly shoved = new Map<Vehicle, Shove>();
  /** Shoved with someone in it: they get out when it stops. */
  private readonly waiting = new Set<Vehicle>();
  private readonly kick = newKick();
  private readonly disposed = new Set<THREE.Material>();
  /** The trunks and posts along the streets (world/posts.ts), which stop what slides into them; main.ts sets it. */
  posts: {
    resolveCircle(pos: { x: number; y: number }, radius: number, z: number): void;
    strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType, mass: number, kick: Kick): void;
  } | null = null;
  private readonly body = new THREE.Matrix4();
  private readonly unbody = new THREE.Matrix4();
  /** A ridden bike or scooter shaken by the road (ISSUES V41). */
  private readonly shaken = new THREE.Matrix4();
  private readonly wheel = new THREE.Matrix4();
  /** The parked cars, for switching them between full and plain by distance (lodUpdate). */
  private readonly parkedCars: Vehicle[] = [];
  /** The parked e-bikes and bikes, likewise. */
  private readonly parkedCycles: Vehicle[] = [];
  private lodTimer = 0;
  private readonly lodMatrix = new THREE.Matrix4();
  /** The parked cars drawn fine (fineTier.ts): one stand-in each, made when first wanted. */
  private readonly fineParked: FineCar[] = [];
  private readonly fineStood: FineCycle[] = [];
  /** Whether any standalone vehicle is drawn fine now (so they are put back when the tier is switched off). */
  private fineLoose = false;
  private readonly fineWheels = Array.from({ length: 4 }, () => new THREE.Matrix4());

  /** The loads on the parked e-bikes near enough to be seen (ISSUES V42), a mesh for each kind of load, filled by lodUpdate. */
  private readonly parkedLoads = new Map<Load, THREE.InstancedMesh>();
  private readonly loadMatrix = new THREE.Matrix4();
  /** The parked cars drawn in full now (within the first LOD), and their windows, a mesh per model. */
  readonly nearParked: Vehicle[] = [];
  private readonly parkedGlass: (THREE.InstancedMesh | null)[] = [];
  /** Parked cars just taken or shoved with someone in them: main.ts has them get out and run. */
  readonly evicted: Vehicle[] = [];

  /** `keep` can turn away parked vehicles (those in the way of traffic at a junction); `angle` is the map angle of the nose. */
  constructor(world: WorldData, private readonly terrain: Terrain, keep: (x: number, y: number, type: VehicleType, angle: number) => boolean = () => true) {
    this.group.name = 'vehicles';
    this.group.add(this.detailed, this.plain);
    const v = world.vehicles ?? [];
    for (let i = 0; i + 4 < v.length; i += 5) {
      const type = v[i + 3] as VehicleType;
      if (terrain.inWater(v[i], v[i + 1]) || !keep(v[i], v[i + 1], type, v[i + 2])) continue;
      // A car's model and plates by where it is, the same each time; its paint from the model's own.
      const model = type === VehicleType.Car ? parkedModel(v[i], v[i + 1]) : 0;
      const colors = type === VehicleType.Car ? CARS[model].colors : null;
      const vehicle: Vehicle = {
        type,
        model,
        green: type === VehicleType.Car && isGreen(model, ((v[i + 4] * 7919) % 100) / 100),
        color: colors ? new THREE.Color(colors[v[i + 4] % colors.length]) : BODY_COLORS[type][v[i + 4] % BODY_COLORS[type].length],
        x: v[i],
        y: v[i + 1],
        // On the street, or a kerb up on the pavement.
        z: terrain.heightAt(v[i], v[i + 1]),
        // Map angle of the nose -> scene heading.
        heading: Math.PI / 2 + v[i + 2],
        // One parked car in fourteen or so has someone sat in it (the same ones every time).
        occupied: type === VehicleType.Car && !CARS[model].trike && ((Math.imul(Math.round(v[i] * 7) | 0, 2654435761) ^ Math.imul(Math.round(v[i + 1] * 7) | 0, 40503)) >>> 0) % 1000 < 70,
      };
      // Its looks, the same every time (ISSUES V21): a car's wear, glass and what's in it; a bike's or e-bike's wear.
      const rnd = placeRandom(v[i], v[i + 1], 3);
      vehicle.traits = type === VehicleType.Car ? carTraits(model, rnd, vehicle.green) : packTraits({ age: Math.floor(rnd() * 8), green: false, tint: 0, props: 0 });
      // The parked e-bikes of every seated kind in the shares traffic has them (ISSUES V42), their paint of that kind's.
      if (type === VehicleType.Ebike) {
        vehicle.variant = parkedVariant(rnd());
        if (vehicle.variant) { const cs = cycleKind(type, vehicle.variant).colors; vehicle.color = new THREE.Color(cs[v[i + 4] % cs.length]); }
        // A top case on some, left on when parked (ISSUES V42).
        const [load, color] = pickLoad(cycleKind(type, vehicle.variant), rnd, false);
        if (load) { vehicle.load = load; vehicle.box = new THREE.Color(color!); }
      }
      this.vehicles.push(vehicle);
      this.index(vehicle);
    }
    // The duty vehicles parked before the hospitals, police and fire stations (ISSUES B76): that model, its own paint.
    const d = world.dutyCars ?? [];
    for (let i = 0; i + 3 < d.length; i += 4) {
      const model = CARS.findIndex((c) => c.id === DUTY_CAR_MODELS[d[i + 3]]);
      if (model < 0) continue;
      const rnd = placeRandom(d[i], d[i + 1], 3);
      const vehicle: Vehicle = {
        type: VehicleType.Car, model, green: false, color: new THREE.Color(CARS[model].colors[0]),
        x: d[i], y: d[i + 1], z: terrain.heightAt(d[i], d[i + 1]), heading: Math.PI / 2 + d[i + 2], occupied: false,
      };
      vehicle.traits = carTraits(model, rnd, false);
      this.vehicles.push(vehicle);
      this.index(vehicle);
    }
    // The public bikes (苏州公共自行车) in their docks (ISSUES V39): one in every lock but the odd one, front wheel in,
    // its back to the street; ridden off by the player, or by someone in the crowd (crowd.ts), and the docks topped up
    // again where nobody sees (restock).
    const a = world.amenities ?? [];
    for (let i = 0; i + AMENITY_STRIDE - 1 < a.length; i += AMENITY_STRIDE) {
      if (a[i + 3] !== DOCK_KIND) continue;
      const [x, y, face, , n] = a.slice(i, i + AMENITY_STRIDE), fx = Math.cos(face), fy = Math.sin(face), rnd = placeRandom(x, y, 11);
      for (let k = 0; k < n; k++) {
        // The dock's frame (amenities.ts): +z along it, +x out toward the street.
        const lz = -n * 0.4 + 0.4 + k * 0.8, sx = x - fy * DOCK_OUT + fx * lz, sy = y + fx * DOCK_OUT + fy * lz;
        const slot: DockSlot = { x: sx, y: sy, z: terrain.heightAt(sx, sy), heading: Math.PI / 2 + Math.atan2(-fx, fy), bike: null };
        this.dockSlots.push(slot);
        if (rnd() < 0.2) continue;
        const bike: Vehicle = { type: VehicleType.Bike, model: 0, green: false, color: PUBLIC_BIKE, x: sx, y: sy, z: slot.z, heading: slot.heading, stand: 1, dock: slot };
        bike.traits = packTraits({ age: Math.floor(rnd() * 8), green: false, tint: 0, props: 0 });
        slot.bike = bike;
        this.vehicles.push(bike);
        this.index(bike);
      }
    }
    this.buildBatches();
  }

  /** The docked bikes free to be taken: in their locks, standing (ISSUES V39). */
  docked(): Vehicle[] {
    const out: Vehicle[] = [];
    for (const slot of this.dockSlots) {
      const v = slot.bike;
      if (!v) continue;
      // Moved off its lock (ridden away, knocked over): the lock is empty.
      if (v.driven || v.knocked || v.overturned || Math.hypot(v.x - slot.x, v.y - slot.y) > 0.3 || !this.vehicles.includes(v)) { v.dock = undefined; slot.bike = null; continue; }
      if (!this.undocking.has(v)) out.push(v);
    }
    return out;
  }

  /**
   * Pulls a docked bike back out of its lock over UNDOCK_TIME (someone in the crowd taking it, ISSUES V39): back
   * toward the street and swung round, ending at (x1, y1) facing scene heading h1.
   */
  undock(v: Vehicle, x1: number, y1: number, h1: number): void {
    this.take(v);
    v.roll = 0;
    if (v.dock) { v.dock.bike = null; v.dock = undefined; }
    // Straight back first, clear of the bikes either side (0.8 m apart), then swung round: a quadratic curve through
    // the point a bike's length and a wheel behind the lock.
    const bx = -Math.sin(v.heading), by = Math.cos(v.heading);
    this.undocking.set(v, { x0: v.x, y0: v.y, h0: v.heading, cx: v.x + bx * UNDOCK_BACK, cy: v.y + by * UNDOCK_BACK, x1, y1, h1, s: 0 });
  }

  /** Whether a bike is still being pulled out of its dock. */
  undockingNow(v: Vehicle): boolean {
    return this.undocking.has(v);
  }

  /** Takes a vehicle out of the world altogether (a public bike ridden off into traffic, which has it now: ISSUES V39). */
  remove(v: Vehicle): void {
    this.take(v);
    this.undocking.delete(v);
    if (v.dock) { v.dock.bike = null; v.dock = undefined; }
    v.transient = true;
    const i = this.free.indexOf(v);
    if (i >= 0) this.forget(i);
  }

  /** Stands a bike in an empty lock again (one brought back, where nobody saw): ISSUES V39. */
  restock(slot: DockSlot): void {
    if (slot.bike) return;
    const v = this.spawn(VehicleType.Bike, slot.x, slot.y, slot.heading, PUBLIC_BIKE, slot.z, undefined, 0, false, undefined, packTraits({ age: Math.floor(Math.random() * 8), green: false, tint: 0, props: 0 }));
    v.stand = 1;
    v.roll = 0;
    v.dock = slot;
    slot.bike = v;
    this.sync(v);
  }

  private key(x: number, y: number): string {
    return `${Math.floor(x / GRID)},${Math.floor(y / GRID)}`;
  }

  private index(v: Vehicle): void {
    const k = this.key(v.x, v.y);
    let cell = this.cells.get(k);
    if (!cell) this.cells.set(k, (cell = []));
    cell.push(v);
  }

  private buildBatches(): void {
    const material = vehicleMaterial();
    const batches = new Map<string, Vehicle[]>();
    for (const v of this.vehicles) {
      const k = `${v.type}|${Math.floor(v.x / CHUNK_SIZE)},${Math.floor(v.y / CHUNK_SIZE)}`;
      if (!batches.has(k)) batches.set(k, []);
      batches.get(k)!.push(v);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    // (A shared bike stands leant over onto its kickstand, ISSUES V33.)
    const lean = new THREE.Euler(0, 0, 0, 'YXZ');
    const place = (v: Vehicle) => m.compose(p.set(v.x, v.z, -v.y), onStand(v) ? q.setFromEuler(lean.set(0, v.heading, STAND_LEAN)) : q.setFromAxisAngle(up, v.heading), one);
    this.buildCars(material, place);
    this.buildCycles(material, place);
    // The top cases on the parked e-bikes (ISSUES V42): each kind of load one mesh, its colour each one's.
    for (const load of new Set(this.parkedCycles.map((v) => v.load ?? Load.None))) {
      if (!load) continue;
      const n = this.parkedCycles.filter((v) => v.load === load).length;
      const mesh = new THREE.InstancedMesh(loadGeometry(load), material, n);
      mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = 'parked-loads';
      this.parkedLoads.set(load, mesh);
      this.group.add(mesh);
    }
    for (const list of batches.values()) {
      if (list[0].type === VehicleType.Car || isCycle(list[0].type)) continue;
      // A detailed batch for up close and a plain one for afar (see DistanceCull).
      const meshes = [vehicleGeometry(list[0].type), vehicleGeometryFar(list[0].type)].map((geometry, lod) => {
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((v, i) => {
          mesh.setMatrixAt(i, place(v));
          mesh.setColorAt(i, v.color);
        });
        mesh.castShadow = lod === 0;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        (lod === 0 ? this.detailed : this.plain).add(mesh);
        return mesh;
      });
      list.forEach((v, i) => { v.instance = { meshes, index: i }; });
    }
  }

  /**
   * All the parked cars in one batch: each model's geometries once, every car drawn in full up
   * close, plainer further off, as a box or two a long way off, and not at all beyond that
   * (lodUpdate), each culled to the view on its own.
   */
  private buildCars(material: THREE.Material, place: (v: Vehicle) => THREE.Matrix4): void {
    const list = this.vehicles.filter((v) => v.type === VehicleType.Car);
    if (!list.length) return;
    // One near geometry a model: blue plates or green (and the tailpipe or none) by each car's traits, in the shader.
    const shapes = (v: Vehicle) => [parkedCarGeometry(v.model, false), carGeometry(v.model).far, carGeometry(v.model).distant];
    const geometries = [...new Set(list.flatMap(shapes))];
    const verts = geometries.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const indices = geometries.reduce((n, g) => n + (g.index?.count ?? 0), 0);
    const mesh = new THREE.BatchedMesh(list.length, verts, indices, material);
    const ids = new Map(geometries.map((g) => [g, mesh.addGeometry(g)]));
    const col = new THREE.Vector4();
    for (const v of list) {
      const [near, far, distant] = shapes(v).map((g) => ids.get(g)!);
      const index = mesh.addInstance(far);
      mesh.setMatrixAt(index, place(v));
      // The paint, and the car's traits in the alpha (models.ts vehicleMaterial).
      mesh.setColorAt(index, col.set(v.color.r, v.color.g, v.color.b, v.traits ?? 0) as unknown as THREE.Color);
      v.instance = { meshes: [mesh], index, near, far, distant, lod: 1 };
      // The number the shader gives it from its place in the batch, kept if it's taken.
      v.plate = batchPlate(index);
      this.parkedCars.push(v);
    }
    // The batch has its own copy now.
    releaseParkedGeometry();
    // The windows of the cars drawn in full, to see in through: a mesh for each model, filled with
    // the near ones (lodUpdate), each with its car's traits (its film).
    const glassMaterial = vehicleGlassMaterial({ instanced: true });
    CARS.forEach((_, model) => {
      const n = list.filter((v) => v.model === model).length, g = carGeometry(model).glass;
      if (!n || !g.getAttribute('position').count) { this.parkedGlass.push(null); return; }
      const geometry = shareGeometry(g);
      geometry.setAttribute('aTrait', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
      geometry.setAttribute('aDent', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
      const glass = new THREE.InstancedMesh(geometry, glassMaterial, n);
      glass.count = 0;
      glass.frustumCulled = false;
      glass.renderOrder = 1;
      glass.name = 'parked-glass';
      this.parkedGlass.push(glass);
      this.group.add(glass);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.perObjectFrustumCulled = true;
    mesh.sortObjects = false;
    mesh.name = 'parked-cars';
    this.group.add(mesh);
  }

  /**
   * All the parked e-bikes and bikes in one batch, as the cars: in full up close, plain further off
   * (lodUpdate), each culled to the view on its own. Thousands stand along the pavements, and a
   * full one is some 1,800 triangles: only those within a few dozen metres are drawn so.
   */
  private buildCycles(material: THREE.Material, place: (v: Vehicle) => THREE.Matrix4): void {
    const list = this.vehicles.filter((v) => isCycle(v.type));
    if (!list.length) return;
    const kinds = [...new Set(list.map((v) => `${v.type}:${v.variant ?? 0}`))];
    // One way of storing for all of them: the batch takes indexed or unindexed, not both.
    const shapes = new Map(kinds.map((key) => {
      const [t, k] = key.split(':').map(Number) as [VehicleType, number];
      return [key, [cycleGeometry(t, k, true), cycleFar(t, k)].map((g) => (g.index ? g.toNonIndexed() : g))];
    }));
    const geometries = [...shapes.values()].flat();
    const verts = geometries.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const mesh = new THREE.BatchedMesh(list.length, verts, 0, material);
    const ids = new Map(geometries.map((g) => [g, mesh.addGeometry(g)]));
    for (const v of list) {
      const [near, far] = shapes.get(`${v.type}:${v.variant ?? 0}`)!.map((g) => ids.get(g)!);
      const index = mesh.addInstance(far);
      mesh.setMatrixAt(index, place(v));
      mesh.setColorAt(index, new THREE.Vector4(v.color.r, v.color.g, v.color.b, v.traits ?? 0) as unknown as THREE.Color);
      v.instance = { meshes: [mesh], index, near, far, distant: far, lod: 1 };
      this.parkedCycles.push(v);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.perObjectFrustumCulled = true;
    mesh.sortObjects = false;
    mesh.name = 'parked-cycles';
    this.group.add(mesh);
  }

  get count(): number {
    return this.vehicles.length;
  }

  /** The vehicles taken out of their batches: the player's, the ones knocked about, the ones out of traffic. */
  get standalone(): readonly Vehicle[] {
    return this.free;
  }

  /** Parked cars within these distances (m) of the camera are drawn in full, plain, as boxes; beyond the last not at all. */
  static readonly LODS = [50, 240, 900];
  /** Parked e-bikes and bikes: in full, plain; beyond the last not at all. */
  static readonly CYCLE_LODS = [40, 900, 900];

  /** Switches each parked car, e-bike and bike to the version for its distance from the camera at `eye`, a few times a second. */
  lodUpdate(dt: number, eye: THREE.Vector3): void {
    this.fineStep(eye);
    warmStep(dt);
    this.lodTimer -= dt;
    if (this.lodTimer > 0) return;
    this.lodTimer = 0.25;
    this.nearParked.length = 0;
    for (const g of this.parkedGlass) if (g) g.count = 0;
    this.switchLods(this.parkedCars, Fleet.LODS, eye, true);
    this.switchLods(this.parkedCycles, Fleet.CYCLE_LODS, eye, false);
    this.placeLoads(eye);
    for (const g of this.parkedGlass) {
      if (!g) continue;
      g.visible = g.count > 0;
      g.instanceMatrix.needsUpdate = true;
      g.geometry.getAttribute('aTrait').needsUpdate = true;
    }
  }

  /**
   * The fine tier (fineTier.ts, ISSUES V49), every frame: offers the standalone and the parked cars near the camera at
   * `eye`, has the choice made (traffic has offered its own by now), and draws the chosen ones of its own fine: a
   * standalone car by its meshes' geometry, a parked one by a stand-in while its place in the batch is hidden.
   */
  private fineStep(eye: THREE.Vector3): void {
    if (!fineTier.on && !this.fineLoose && !this.fineParked.some((f) => f.owner) && !this.fineStood.some((f) => f.owner)) return;
    this.fineLoose = false;
    const delivery = (v: Vehicle) => !!v.box && (v.load ?? Load.Delivery) === Load.Delivery;
    const kindOf = (v: Vehicle) => (v.type === VehicleType.Car ? (hasFine(v.model) ? 'car' as const : null) : fineCycleKind(v.type, v.variant ?? 0, delivery(v)) ? 'cycle' as const : null);
    const far2 = FINE_TIER.leave * FINE_TIER.leave;
    for (const v of this.free) {
      const kind = kindOf(v);
      if (!kind || !v.object || !v.object.visible) continue;
      const d2 = v.object.position.distanceToSquared(eye);
      // (The one the player is in or on goes first: the player's figure is a child of its object, player.ts mount.)
      const mine = v.object.children.some((c) => c.userData.player);
      if (mine || d2 < far2) fineTier.offer(kind, v, Math.sqrt(d2), mine);
    }
    this.forEachNear(eye.x, -eye.z, FINE_TIER.leave, (v) => {
      const kind = kindOf(v);
      if (!kind || !v.instance || v.instance.near === undefined) return;
      const dx = v.x - eye.x, dy = v.y + eye.z, dz = v.z + 0.7 - eye.y;
      fineTier.offer(kind, v, Math.hypot(dx, dy, dz));
    });
    fineTier.settle();
    for (const v of this.free) {
      const kind = kindOf(v);
      if (!kind || !v.object) continue;
      if (kind === 'car') this.setFine(v, fineTier.has(kind, v));
      else this.setFineCycle(v, fineTier.has(kind, v));
      if (v.fine) this.fineLoose = true;
      if (v.fine && v.brakes && v.wheels && v.sway) v.brakes.forEach((b, i) => { if (v.wheels![i]) brakeMatrix(b.matrix, v.wheels![i].matrix, v.sway!.spin); });
    }
    // The parked scooters, as the parked cars below.
    for (const f of this.fineStood) {
      const v = f.owner as Vehicle | null;
      if (v && fineTier.has('cycle', v) && v.instance) continue;
      if (v) { v.lent = undefined; this.lodTimer = 0; }
      f.hide();
    }
    this.forEachNear(eye.x, -eye.z, FINE_TIER.leave, (v) => {
      if (v.lent || !v.instance || v.instance.near === undefined || !isCycle(v.type) || !fineTier.has('cycle', v)) return;
      const kind = fineCycleKind(v.type, v.variant ?? 0, delivery(v));
      let f = this.fineStood.find((o) => !o.owner);
      if (!f && this.fineStood.length < FINE_TIER.cycles) { f = new FineCycle(); this.fineStood.push(f); this.group.add(f.group); }
      if (!kind || !f || !f.dress(kind === 'full', v.variant ?? 0, v.color, true, delivery(v) ? v.box! : null)) return;
      f.owner = v;
      v.lent = true;
      this.lodTimer = 0;
      const m = this.lodMatrix;
      (v.instance.meshes[0] as THREE.BatchedMesh).getMatrixAt(v.instance.index, m);
      spotsOf(v).forEach((w, i) => { if (i < 2) this.fineWheels[i].copy(m).multiply(this.loadMatrix.makeTranslation(w.x, w.y, w.z)); });
      f.place(m, this.fineWheels, 0, this.fineWheels[2].copy(m).multiply(boxMatrix(this.loadMatrix, null, rackOf(v))));
    });
    // The parked ones: a stand-in while chosen, back into the batch after.
    for (const f of this.fineParked) {
      const v = f.owner as Vehicle | null;
      if (v && fineTier.has('car', v) && v.instance) continue;
      if (v) { v.lent = undefined; this.lodTimer = 0; }
      f.hide();
    }
    this.forEachNear(eye.x, -eye.z, FINE_TIER.leave, (v) => {
      if (v.lent || !v.instance || v.instance.near === undefined || v.type !== VehicleType.Car || !fineTier.has('car', v)) return;
      let f = this.fineParked.find((o) => !o.owner);
      if (!f && this.fineParked.length < FINE_TIER.cars) { f = new FineCar(); this.fineParked.push(f); this.group.add(f.group); }
      if (!f || !f.dress(v.model, v.color, v.traits ?? 0)) return;
      f.owner = v;
      v.lent = true;
      this.lodTimer = 0;
      f.lamps.set(0, 0, 0, plateLamp(v));
      for (const d of f.dents) d.set(0, 0, 0, 0);
      const m = this.lodMatrix;
      (v.instance.meshes[0] as THREE.BatchedMesh).getMatrixAt(v.instance.index, m);
      const spots = wheelSpots(VehicleType.Car, v.model);
      spots.forEach((w, i) => { if (i < 4) this.fineWheels[i].copy(m).multiply(this.loadMatrix.makeScale(w.k ?? 1, w.k ?? 1, w.k ?? 1).setPosition(w.x, w.y, w.z)); });
      f.place(m, this.fineWheels, 0);
    });
  }

  /**
   * A standalone e-bike's meshes changed to the fine ones, or back: the fine scooter's body and wheels on the
   * step-through (its lower fork and front mudguard a part of their own that steers with the front wheel, kept in
   * `brakes`), and the fine delivery box on any that carries one.
   */
  private setFineCycle(v: Vehicle, on: boolean): void {
    if (!!v.fine === on || !v.object) return;
    const s = fineScooter(), variant = v.variant ?? 0;
    if (on && !s) return;
    v.fine = on || undefined;
    const box = v.object.getObjectByName('box') as THREE.Mesh | undefined;
    if (box && (v.load ?? Load.Delivery) === Load.Delivery) box.geometry = on ? s!.box : loadGeometry(Load.Delivery);
    if (variant) return;
    v.object.geometry = on ? s!.bare : cycleGeometry(v.type, variant, false, true);
    (v.wheels ?? []).forEach((w, i) => { (w as THREE.Mesh).geometry = on ? (i ? s!.wheelR : s!.wheelF) : cycleWheel(v.type, variant); });
    for (const b of v.brakes ?? []) v.object.remove(b);
    v.brakes = undefined;
    if (on && v.wheels?.length) {
      const fork = new THREE.Mesh(s!.steer, v.object.material);
      fork.name = 'fork';
      fork.matrixAutoUpdate = false;
      fork.castShadow = true;
      if (v.sway) brakeMatrix(fork.matrix, v.wheels[0].matrix, v.sway.spin);
      v.object.add(fork);
      v.brakes = [fork];
    }
  }

  /** A standalone car's meshes changed to the fine ones (and its wheels' brakes put in), or back. */
  private setFine(v: Vehicle, on: boolean): void {
    if (!!v.fine === on || !v.object) return;
    const g = carGeometry(v.model), fine = on ? g.fine : null;
    if (on && !fine) return;
    v.fine = on || undefined;
    v.object.geometry = fine ? fine.body : g.body;
    const glass = v.object.getObjectByName('glass') as THREE.Mesh | undefined;
    if (glass) glass.geometry = fine ? fine.glass : g.glass;
    // (The panels hanging on it are pieces of the body it was drawn with: cut again from this one.)
    rehang(v);
    const rim = rimOf(v.model);
    for (const w of v.wheels ?? []) (w as THREE.Mesh).geometry = on ? rimGeometryFine(rim) : rimGeometry(rim);
    for (const b of v.brakes ?? []) v.object.remove(b);
    v.brakes = undefined;
    const brake = on ? brakeGeometry(rim) : null;
    if (brake && v.wheels) {
      v.brakes = v.wheels.map((w) => {
        const b = new THREE.Mesh(brake, v.object!.material);
        b.name = 'brake';
        b.matrixAutoUpdate = false;
        if (v.sway) brakeMatrix(b.matrix, w.matrix, v.sway.spin);
        v.object!.add(b);
        return b;
      });
    }
  }

  /** The loads on the parked e-bikes within LOAD_NEAR of the camera at `eye`, on their racks (ISSUES V42). */
  private placeLoads(eye: THREE.Vector3): void {
    if (!this.parkedLoads.size) return;
    for (const mesh of this.parkedLoads.values()) mesh.count = 0;
    const m = this.lodMatrix, foot = this.loadMatrix;
    for (const v of this.parkedCycles) {
      const inst = v.instance, mesh = v.load ? this.parkedLoads.get(v.load) : undefined;
      if (!inst || !mesh || !v.box || (v.lent && v.load === Load.Delivery)) continue;
      const dx = v.x - eye.x, dy = v.y + eye.z;
      if (dx * dx + dy * dy > LOAD_NEAR * LOAD_NEAR) continue;
      (inst.meshes[0] as THREE.BatchedMesh).getMatrixAt(inst.index, m);
      mesh.setMatrixAt(mesh.count, m.multiply(boxMatrix(foot, null, rackOf(v))));
      mesh.setColorAt(mesh.count++, v.box);
    }
    for (const mesh of this.parkedLoads.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Each of `list` drawn as the version for its distance (`lods`, m); the cars in full get their windows. */
  private switchLods(list: Vehicle[], lods: number[], eye: THREE.Vector3, cars: boolean): void {
    const [n, f, d] = lods.map((r) => r * r);
    const m = this.lodMatrix;
    for (const v of list) {
      const inst = v.instance;
      if (!inst || inst.near === undefined) continue;
      const dx = v.x - eye.x, dy = v.y + eye.z, r2 = dx * dx + dy * dy;
      // (One lent to the fine tier is hidden in the batch, its windows too: its stand-in has its own.)
      const real = r2 < n ? 0 : r2 < f ? 1 : r2 < d ? 2 : 3, lod = v.lent ? 3 : real;
      if (real === 0 && cars) {
        this.nearParked.push(v);
        const glass = this.parkedGlass[v.model];
        if (glass && !v.lent) {
          (inst.meshes[0] as THREE.BatchedMesh).getMatrixAt(inst.index, m);
          (glass.geometry.getAttribute('aTrait') as THREE.InstancedBufferAttribute).setX(glass.count, v.traits ?? 0);
          glass.setMatrixAt(glass.count++, m);
        }
      }
      if (lod === inst.lod) continue;
      const mesh = inst.meshes[0] as THREE.BatchedMesh;
      if (lod === 3) mesh.setVisibleAt(inst.index, false);
      else {
        if (inst.lod === 3) mesh.setVisibleAt(inst.index, true);
        mesh.setGeometryIdAt(inst.index, [inst.near, inst.far!, inst.distant!][lod]);
      }
      inst.lod = lod;
    }
  }

  private forEachNear(x: number, y: number, r: number, fn: (v: Vehicle) => void): void {
    for (let cx = Math.floor((x - r) / GRID); cx <= Math.floor((x + r) / GRID); cx++) {
      for (let cy = Math.floor((y - r) / GRID); cy <= Math.floor((y + r) / GRID); cy++) {
        for (const v of this.cells.get(`${cx},${cy}`) ?? []) if (!v.object) fn(v);
      }
    }
    for (const v of this.free) fn(v);
  }

  /** Closest vehicle on the level of height z whose body is within `reach` of the point. */
  nearest(x: number, y: number, reach: number, z = 0): Vehicle | null {
    let best: Vehicle | null = null, bestD = reach;
    this.forEachNear(x, y, reach + 3, (v) => {
      if (Math.abs(v.z - z) > LEVEL_GAP || v.knocked?.moving || v.knocked?.sunk) return;
      const d = this.distanceToBody(v, x, y);
      if (d < bestD) { bestD = d; best = v; }
    });
    return best;
  }

  /** Turns a vehicle into a standalone object the player can move (anyone sat in it gets out: `evicted`). */
  take(v: Vehicle): THREE.Mesh {
    if (v.object) {
      // Picking a knocked-over scooter back up.
      if (v.knocked && !v.knocked.moving) { v.knocked = undefined; this.sync(v); }
      return v.object;
    }
    if (v.instance) {
      for (const mesh of v.instance.meshes) {
        if (mesh instanceof THREE.BatchedMesh) mesh.setVisibleAt(v.instance.index, false);
        else {
          mesh.setMatrixAt(v.instance.index, HIDDEN);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
      v.instance = undefined;
      const i = this.nearParked.indexOf(v);
      if (i >= 0) this.nearParked.splice(i, 1);
      // Its window glass goes with it next time round (lodUpdate); hide it now.
      this.hideParkedGlass(v);
    }
    if (v.occupied) {
      v.occupied = false;
      this.evicted.push(v);
    }
    // A shared bike left on its kickstand leans on it.
    if (onStand(v)) v.roll ??= STAND_LEAN;
    const car = v.type === VehicleType.Car, bus = v.type === VehicleType.Bus;
    v.lamps ??= new THREE.Vector4(0, 0, 0, plateLamp(v));
    if (car || bus) v.dents ??= Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0));
    v.wreck ??= newWreck(v);
    const traits = { value: v.traits ?? 0 };
    const material = vehicleMaterial(v.color, { lamps: v.lamps, dents: v.dents, wreck: v.wreck, traits, bus });
    const bike = v.type === VehicleType.Bike;
    // The body; the wheels turn and steer as parts of their own, set by sync. A car or a bus has its
    // cabin and glass to see it through.
    const centre = centreTopOf(v.type, v.variant ?? 0);
    const object = new THREE.Mesh(isCycle(v.type) ? cycleGeometry(v.type, v.variant ?? 0, false, bike || centre !== null) : car ? carGeometry(v.model).body : vehicleGeometry(v.type, false), material);
    const glassGeometry = car ? carGeometry(v.model).glass : bus ? busGeometry().glass : null;
    if (glassGeometry?.getAttribute('position').count) {
      const glass = new THREE.Mesh(glassGeometry, vehicleGlassMaterial({ dents: v.dents, wreck: v.wreck, traits, bus }));
      glass.renderOrder = 1;
      glass.name = 'glass';
      object.add(glass);
    }
    const spots = spotsOf(v);
    v.sway = newSway(spots, car ? springsOf(v.model) : undefined);
    v.wheels = spots.map(() => {
      const wheel = new THREE.Mesh(car ? rimGeometry(rimOf(v.model)) : isCycle(v.type) ? cycleWheel(v.type, v.variant ?? 0) : wheelGeometry(v.type), material);
      wheel.matrixAutoUpdate = false;
      wheel.castShadow = true;
      object.add(wheel);
      return wheel;
    });
    if (car && CARS[v.model]?.trike === 'pedicab') {
      // A pedicab's cranks turn as it's pedalled, on its bicycle front.
      const cranks = new THREE.Mesh(bikeCranksGeometry(), material);
      cranks.name = 'cranks';
      cranks.position.set(0, BIKE.bb[0], PEDICAB_SHIFT + BIKE.bb[1]);
      cranks.castShadow = true;
      object.add(cranks);
    }
    if (bike) {
      // The cranks turn as it's pedalled (Driver sets their angle).
      const cranks = new THREE.Mesh(bikeCranksGeometry(), material);
      cranks.name = 'cranks';
      cranks.position.set(0, BIKE.bb[0], BIKE.bb[1]);
      cranks.castShadow = true;
      object.add(cranks);
      // And the kickstand, down as it was parked, up as it's ridden (sync).
      const stand = new THREE.Mesh(bikeStandGeometry(), material);
      stand.name = 'stand';
      stand.castShadow = true;
      placeStand(stand, v.stand ?? 0);
      object.add(stand);
    }
    if (centre !== null) {
      // An e-bike's centre stand: down parked, up ridden (sync; ISSUES V33).
      const stand = new THREE.Mesh(centreStandGeometry(centre), material);
      stand.name = 'stand';
      stand.castShadow = true;
      placeCentreStand(stand, centre, v.stand ?? 0);
      object.add(stand);
    }
    object.castShadow = true;
    object.receiveShadow = true;
    object.rotation.order = 'YXZ';
    if (v.box) {
      // What is on the rack, on its foot there (rocked on its straps by sync: ISSUES V41, V42).
      const box = new THREE.Mesh(loadGeometry(v.load ?? Load.Delivery), vehicleMaterial(v.box));
      box.name = 'box';
      box.matrixAutoUpdate = false;
      boxMatrix(box.matrix, null, rackOf(v));
      box.castShadow = true;
      object.add(box);
    }
    v.object = object;
    this.free.push(v);
    this.group.add(object);
    this.sync(v);
    // (Taken while it was drawn fine as a parked car: fine from its first frame on its own.)
    v.lent = undefined;
    if (car && fineTier.has('car', v)) this.setFine(v, true);
    else if (isCycle(v.type) && fineTier.has('cycle', v)) this.setFineCycle(v, true);
    return object;
  }

  /** Rebuilds the parked windows without a car just taken. */
  private hideParkedGlass(v: Vehicle): void {
    const glass = this.parkedGlass[v.model];
    if (!glass || !glass.count) return;
    const m = new THREE.Matrix4();
    let k = 0;
    for (const o of this.nearParked) {
      if (o.model !== v.model || !o.instance) continue;
      (o.instance.meshes[0] as THREE.BatchedMesh).getMatrixAt(o.instance.index, m);
      (glass.geometry.getAttribute('aTrait') as THREE.InstancedBufferAttribute).setX(k, o.traits ?? 0);
      glass.setMatrixAt(k++, m);
    }
    glass.geometry.getAttribute('aTrait').needsUpdate = true;
    glass.count = k;
    glass.instanceMatrix.needsUpdate = true;
  }

  /** Adds a standalone vehicle (e.g. the one waiting at the spawn point, or one taken from traffic at height z, with its delivery `box` and `plate` number). */
  spawn(type: VehicleType, x: number, y: number, heading: number, color: number | THREE.Color = 0, z = 0, box?: string | THREE.Color, model = 0, green = false, plate?: number, traits?: number, variant = 0, load: Load = Load.Delivery): Vehicle {
    const c = typeof color === 'number' ? BODY_COLORS[type][color % BODY_COLORS[type].length] : color;
    const v: Vehicle = { type, model, green, plate, color: c, x, y, z, heading, box: box ? new THREE.Color(box) : undefined, load: box ? load : undefined, traits: traits ?? (type === VehicleType.Car ? carTraits(model, placeRandom(x, y, 7), green) : 0), variant };
    this.vehicles.push(v);
    this.take(v);
    return v;
  }

  /**
   * Copies a standalone vehicle's map position/heading onto its object, riding the ground's slope
   * (`bob` m above it), leant over by `lean` (left alone: as it stands, `roll`); or, off the ground
   * (`air`: its height and nose-up pitch), where it is.
   */
  sync(v: Vehicle, lean = v.roll ?? 0, bob = 0, air?: [number, number]): void {
    if (!v.object || v.knocked) return;
    this.placeStands(v);
    if (v.overturned) {
      // On its side or roof it keeps the turn it came to rest in; shoved, it slides along so.
      v.object.position.x = v.x;
      v.object.position.z = -v.y;
      return;
    }
    v.z = this.terrain.heightAt(v.x, v.y, air ? air[0] : v.z);
    const [y, pitch] = air ?? groundPose(this.terrain, v.x, v.y, v.heading, sizeOf(v)[1] * 0.6, v.z);
    v.object.position.set(v.x, y + bob, -v.y);
    v.object.rotation.y = v.heading;
    v.object.rotation.x = -pitch;
    v.object.rotation.z = lean;
    // Ridden over stone, a bike or scooter shaken by the road, wheels and all, its box rocking on the rack (ISSUES V41).
    const rattle = v.driven ? v.rattle : undefined;
    if (v.box) {
      const box = v.object.getObjectByName('box');
      if (box) boxMatrix(box.matrix, rattle, rackOf(v));
    }
    if (v.sway && v.wheels) {
      // The body on its springs; the wheels, children of the body, undo that to stay on the ground.
      const body = bodyMatrix(this.body, v.sway, v.type);
      const object = v.object;
      object.updateMatrix();
      if (rattle) object.matrix.multiply(rattleMatrix(this.shaken, rattle, spotsOf(v)));
      object.matrix.multiply(body);
      object.matrix.decompose(object.position, object.quaternion, object.scale);
      this.unbody.copy(body).invert();
      const spots = spotsOf(v);
      v.wheels.forEach((w, i) => w.matrix.multiplyMatrices(this.unbody, wheelMatrix(this.wheel, v.sway!, spots[i])));
      const flat = v.wreck?.tyres ?? 0;
      if (flat) this.flatten(v, flat, spots);
    }
  }

  /**
   * Burst tyres (ISSUES V16): each squashed down onto its rim, and the body sitting down on that
   * corner (to that side, nose or tail down) by what it lost.
   */
  private flatten(v: Vehicle, flat: number, spots: { x: number; y: number; z: number; r: number }[]): void {
    const object = v.object!, wheels = v.wheels!;
    let roll = 0, pitch = 0, drop = 0;
    for (let i = 0; i < wheels.length && i < 4; i++) {
      if (!(flat & (1 << i))) continue;
      const s = spots[i], m = wheels[i].matrix;
      // Squashed upright about where it meets the road: its top comes down a third.
      const cx = m.elements[12], cy = m.elements[13] - s.r, cz = m.elements[14];
      this.wheel.makeTranslation(cx, cy, cz).multiply(this.flatScale).multiply(this.body.makeTranslation(-cx, -cy, -cz));
      m.premultiply(this.wheel);
      roll += Math.sign(s.x) * s.r * 0.09;
      pitch += Math.sign(s.z) * s.r * 0.05;
      drop += s.r * 0.06;
    }
    object.rotateZ(-roll);
    object.rotateX(pitch);
    object.position.y -= drop;
  }
  private readonly flatScale = new THREE.Matrix4().makeScale(1, 0.68, 1);

  /** Calls fn for every parked or standalone vehicle near a map point. */
  near(x: number, y: number, r: number, fn: (v: Vehicle) => void): void {
    this.forEachNear(x, y, r, fn);
  }

  /** Distance from a point to the vehicle's footprint rectangle (0 inside). */
  distanceToBody(v: Vehicle, x: number, y: number): number {
    const [hw, hl] = sizeOf(v);
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
    const dx = x - v.x, dy = y - v.y;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    const ef = Math.max(Math.abs(lf) - hl, 0), er = Math.max(Math.abs(lr) - hw, 0);
    return Math.hypot(ef, er);
  }

  /**
   * Pushes a circle (map space) at height z out of every vehicle footprint on that level except `ignore`. Mutates pos.
   * `cycles`: a smaller radius against two-wheelers, for someone squeezing out between them (ISSUES P54).
   */
  resolveCircle(pos: { x: number; y: number }, radius: number, ignore?: Vehicle, z = 0, cycles = radius): void {
    this.forEachNear(pos.x, pos.y, radius + 3, (v) => {
      if (v === ignore || v.knocked || Math.abs(v.z - z) > LEVEL_GAP) return;
      const [hw, hl] = sizeOf(v);
      const r = isCycle(v.type) ? cycles : radius;
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      // Lateral axis on the map (the footprint is symmetric, so its sign doesn't matter).
      const rx = -fy, ry = fx;
      const dx = pos.x - v.x, dy = pos.y - v.y;
      const lf = dx * fx + dy * fy, lr = dx * rx + dy * ry;
      const cf = Math.max(-hl, Math.min(hl, lf)), cr = Math.max(-hw, Math.min(hw, lr));
      const ox = lf - cf, or = lr - cr;
      const d = Math.hypot(ox, or);
      if (d >= r) return;
      let pf: number, pr: number;
      if (d > 1e-6) {
        pf = (ox / d) * (r - d);
        pr = (or / d) * (r - d);
      } else {
        // Centre inside the footprint: leave along the shallowest axis.
        const df = hl - Math.abs(lf), dr = hw - Math.abs(lr);
        if (df < dr) { pf = Math.sign(lf || 1) * (df + r); pr = 0; }
        else { pr = Math.sign(lr || 1) * (dr + r); pf = 0; }
      }
      pos.x += fx * pf + rx * pr;
      pos.y += fy * pf + ry * pr;
    });
  }

  /** A vehicle's slide, starting one if it isn't sliding (taking it out of its batch). */
  private shoveOf(v: Vehicle): Shove {
    let s = this.shoved.get(v);
    if (!s) {
      // Anyone sat in it gets out once it has stopped (update), not while it slides.
      if (v.occupied) {
        v.occupied = false;
        this.waiting.add(v);
      }
      this.take(v);
      s = { vx: 0, vy: 0, spin: 0 };
      this.shoved.set(v, s);
    }
    return s;
  }

  /** Sets a vehicle sliding at (vx, vy) map m/s, turning at `spin` rad/s (a car knocked out of traffic). */
  push(v: Vehicle, vx: number, vy: number, spin: number): void {
    const s = this.shoveOf(v);
    s.vx = vx;
    s.vy = vy;
    s.spin = spin;
  }

  /**
   * A body of `type` and `mass` (one of its circles, `radius` at `pos`, moving at (vx, vy)) hitting
   * what stands there (ISSUES V1 V2 V13): cars and buses take a share of the momentum along where
   * they touch and slide off turning, dented (one someone is driving takes it as they drive);
   * e-bikes and bikes, a fraction of a car's weight, are sent flying, or at a crawl pushed over.
   * The impulse back on the striker goes into `kick`.
   */
  strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType, self: Vehicle | undefined, kick: Kick, mass = MASS[type]): void {
    this.forEachNear(pos.x, pos.y, radius + 7, (v) => {
      if (v === self || isCycle(v.type) || v.knocked || Math.abs(v.z - z) > LEVEL_GAP || vx * vx + vy * vy < 0.01) return;
      const [hw, hl] = sizeOf(v);
      if (!contact(pos.x, pos.y, radius, v.x, v.y, v.heading, hw, hl, tmp)) return;
      const cx = tmp[0], cy = tmp[1], nx = tmp[2], ny = tmp[3], m = massOf(v);
      // Its own velocity where they touch: driven, sliding and turning, or standing.
      const d = v.driven, own = d ?? this.shoved.get(v);
      const w = own?.spin ?? 0;
      const j = impulse(vx, vy, (own?.vx ?? 0) - w * (cy - v.y), (own?.vy ?? 0) + w * (cx - v.x), nx, ny, mass, m);
      if (j <= 0) return;
      if (d) d.kick(nx * j, ny * j, cx, cy, 0.55);
      else {
        const s = this.shoveOf(v);
        s.vx += (nx * j) / m;
        s.vy += (ny * j) / m;
        s.spin += spinFrom(cx - v.x, cy - v.y, nx * j, ny * j, m, hw, hl);
        damage(v, cx, cy, 0.55, j / m);
      }
      addKick(kick, -nx * j, -ny * j, cx, cy);
      vx -= (nx * j) / mass;
      vy -= (ny * j) / mass;
    });
    const sp = Math.hypot(vx, vy);
    if (sp < KNOCK_SPEED || (isCycle(type) && sp < 3)) return;
    this.forEachNear(pos.x, pos.y, radius + 2, (v) => {
      if (v === self || !isCycle(v.type) || v.knocked || v.driven || Math.abs(v.z - z) > LEVEL_GAP) return;
      if (this.distanceToBody(v, pos.x, pos.y) >= radius) return;
      const s = Math.hypot(vx, vy);
      if (s < KNOCK_SPEED) return;
      // Along the striker's motion, faster than it (it bounces off), off to the side it was struck
      // on, and up in proportion to the speed.
      const ux = vx / s, uy = vy / s, m = PARKED_MASS[v.type];
      const j = (1.3 * s) / (1 / mass + 1 / m), go = j / m;
      const lx = -uy, ly = ux;
      const side = Math.sign((v.x - pos.x) * lx + (v.y - pos.y) * ly) || 1;
      const k = Math.min(s, 22), r = Math.random();
      this.fling(v, ux * go * (0.85 + r * 0.25) + lx * side * (1 + k * 0.12), uy * go * (0.85 + r * 0.25) + ly * side * (1 + k * 0.12), k > 3 ? 1.2 + k * 0.3 : 0.6, 2 + k * 0.6);
      addKick(kick, -ux * j, -uy * j, pos.x, pos.y);
      vx -= (ux * j) / mass;
      vy -= (uy * j) / mass;
    });
  }

  /**
   * Sends an e-bike or bike tumbling at (vx, vy, vz) m/s, spinning at about `spin` rad/s: it flies,
   * lands, scrapes along and ends on its side (or in a canal).
   */
  fling(v: Vehicle, vx: number, vy: number, vz: number, spin: number): void {
    const object = this.take(v);
    // Thrown hard, a scooter's battery may be crushed and catch (ISSUES V36): one in five over 11 m/s.
    if (v.type === VehicleType.Ebike && Math.hypot(vx, vy, vz) > 11) ignite(v, 0.2);
    v.knocked = {
      vx, vy, vz,
      air: 0.02,
      spin: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2).normalize().multiplyScalar(spin),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, v.heading, 0, 'YXZ')),
      moving: true,
      side: Math.random() < 0.5 ? 1 : -1,
      rest: 0,
      sunk: false,
    };
    object.rotation.order = 'YXZ';
    if (!this.flying.includes(v)) this.flying.push(v);
  }

  /** Lets go of a ridden e-bike or bike rolling at (vx, vy): it runs on a moment and topples over on its side. */
  topple(v: Vehicle, vx: number, vy: number): void {
    v.driven = undefined;
    const sp = Math.hypot(vx, vy);
    this.fling(v, vx * 0.9, vy * 0.9, sp > 6 ? 0.8 : 0.2, 0.6 + sp * 0.25);
  }

  /** How a bike or scooter lies on its side, knocked over and come to rest: its roll (rad, + over to its right), or 0 if it isn't lying there. */
  lying(v: Vehicle): number {
    const k = v.knocked;
    return k && !k.moving && !k.sunk ? k.side * LIE_ROLL : 0;
  }

  /** Lays a bike or scooter down on its `side` (+1 its right), at rest (one fallen in traffic, taken over: Traffic.takeFallen). */
  lay(v: Vehicle, side: number): void {
    const object = this.take(v);
    v.knocked = { vx: 0, vy: 0, vz: 0, air: 0, spin: new THREE.Vector3(), quat: new THREE.Quaternion(), moving: false, side, rest: 0, sunk: false };
    object.rotation.order = 'YXZ';
    v.knocked.quat.setFromEuler(new THREE.Euler(0, v.heading, side * LIE_ROLL, 'YXZ'));
    if (!this.flying.includes(v)) this.flying.push(v);
    v.knocked.rest = 1;
    object.quaternion.copy(v.knocked.quat);
    object.position.set(v.x, v.z + LIE_LIFT, -v.y);
    this.placeStands(v);
  }

  /** A shared bike's kickstand or an e-bike's centre stand where `stand` has it. */
  private placeStands(v: Vehicle): void {
    const stand = v.object?.getObjectByName('stand');
    if (!stand) return;
    const centre = centreTopOf(v.type, v.variant ?? 0);
    if (centre !== null) placeCentreStand(stand, centre, v.stand ?? 0);
    else placeStand(stand, v.stand ?? 0);
  }

  /** Someone takes hold of a fallen bike or scooter to lift it (ISSUES P32): no longer lying; it stands as they move it (sync). */
  raise(v: Vehicle): void {
    v.knocked = undefined;
    v.roll = 0;
    const i = this.flying.indexOf(v);
    if (i >= 0) this.flying.splice(i, 1);
    if (v.object) v.object.rotation.order = 'YXZ';
  }

  /** Let go of halfway up (ISSUES P32): it falls back onto the side it leans to. */
  drop(v: Vehicle, roll: number): void {
    if (!v.object) return;
    // (Settling from as high as it is held now: settle's height goes with rest.)
    const rest = lieLift(roll) / LIE_LIFT / 3;
    v.knocked = { vx: 0, vy: 0, vz: 0, air: 0, spin: new THREE.Vector3(), quat: v.object.quaternion.clone(), moving: false, side: roll < 0 ? -1 : 1, rest, sunk: false };
    if (!this.flying.includes(v)) this.flying.push(v);
  }

  /**
   * A shared bike just left standing with its kickstand down (ISSUES V33): from the lean it was let
   * go at, it falls over onto the stand under its own weight, a pendulum about where the tyres meet
   * the road, and comes to rest on it (Fleet.update). An e-bike: its centre stand goes down.
   */
  settle(v: Vehicle, from: number): void {
    v.roll = from;
    this.settling.set(v, from > STAND_LEAN * 0.2 ? -0.15 : 0);
  }
  private readonly settling = new Map<Vehicle, number>();

  /** Stops a vehicle sliding (something else moves it now: a Driver, blown into the air). */
  unshove(v: Vehicle): void {
    this.shoved.delete(v);
    if (this.waiting.delete(v)) this.evicted.push(v);
  }

  /**
   * A car going up at map point (x, y), height z (ISSUES V16): everything within `radius` m is
   * shoved away from it, the harder the nearer (`power` 1: a car's own blast); e-bikes and bikes
   * fly. Close by, the heat sets the worst knocked-about ones alight too. `except`: the one going up.
   */
  blast(x: number, y: number, z: number, radius: number, power: number, except?: Vehicle): void {
    this.forEachNear(x, y, radius + 3, (v) => {
      if (v === except || Math.abs(v.z - z) > LEVEL_GAP || v.knocked?.sunk) return;
      const d = this.distanceToBody(v, x, y), f = 1 - d / radius;
      if (f <= 0) return;
      const dx = v.x - x, dy = v.y - y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      if (isCycle(v.type)) {
        // The fireball's heat close by: a scooter's battery may catch (ISSUES V36).
        if (d < 4 && v.type === VehicleType.Ebike) heat(v, 8 * (1 - d / 4) * power);
        if (v.driven) return;
        const go = Math.min(16, power * 14 * f);
        this.fling(v, ux * go, uy * go, 2 + power * 6 * f, 4 + go * 0.6);
        return;
      }
      const m = massOf(v), dv = (power * 10 * f) / Math.sqrt(m);
      // Where it is struck: the side of its body nearest the blast.
      const [hw, hl] = sizeOf(v);
      contact(x, y, 0.01, v.x, v.y, v.heading, hw, hl, tmp);
      const px = tmp[0] || v.x, py = tmp[1] || v.y;
      if (v.driven) v.driven.kick(ux * dv * m, uy * dv * m, px, py, 0.7);
      else {
        const s = this.shoveOf(v);
        s.vx += ux * dv;
        s.vy += uy * dv;
        s.spin += spinFrom(px - v.x, py - v.y, ux * dv * m, uy * dv * m, m, hw, hl);
        damage(v, px, py, 0.7, dv);
      }
      // The heat close by.
      if (d < 4) v.health = Math.max(0, (v.health ?? 1) - 0.5 * (1 - d / 4) * power);
    });
  }

  /**
   * The top of a vehicle's body over map point (x, y) on the level of z (-Infinity: none), for what
   * falls on it (world/posts.ts): the bonnet, roof or boot of a car, as built; and `crush` it there,
   * coming down at dv m/s (dented, its windscreen cracked, ISSUES V17).
   */
  topAt(x: number, y: number, z: number): number {
    let top = -Infinity;
    this.forEachNear(x, y, 4, (v) => {
      if (Math.abs(v.z - z) > LEVEL_GAP || v.knocked?.sunk) return;
      const t = this.topOf(v, x, y);
      if (t > top) top = t;
    });
    return top;
  }

  private topOf(v: Vehicle, x: number, y: number): number {
    const [hw, hl] = sizeOf(v);
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), dx = x - v.x, dy = y - v.y;
    const lf = dx * fx + dy * fy, lr = dx * -fy + dy * fx;
    if (Math.abs(lf) > hl || Math.abs(lr) > hw) return -Infinity;
    if (v.knocked) return v.z + 0.5;
    if (v.overturned) return v.z + 1.1;
    if (v.type === VehicleType.Car) {
      const tops = carTops(v.model), k = Math.min(TOP_SAMPLES - 1, Math.max(0, Math.floor(((lf + hl) / (2 * hl)) * TOP_SAMPLES)));
      return v.z + tops[k];
    }
    return v.z + (v.type === VehicleType.Bus ? BUS.roof + 0.05 : 1.1);
  }

  crush(x: number, y: number, z: number, dv: number): boolean {
    let hit: Vehicle | null = null, top = -Infinity;
    this.forEachNear(x, y, 4, (v) => {
      if (Math.abs(v.z - z) > LEVEL_GAP || v.knocked?.sunk) return;
      const t = this.topOf(v, x, y);
      if (t > top) { top = t; hit = v; }
    });
    const v = hit as Vehicle | null;
    if (!v) return false;
    if (isCycle(v.type)) {
      if (!v.driven && !v.knocked) this.fling(v, 0, 0, 0.3, 2);
      return true;
    }
    // Out of its batch, to show the dent; down on its springs.
    this.take(v);
    damage(v, x, y, top - v.z, dv);
    if (v.sway) v.sway.liftV -= Math.min(dv, 8) * 0.12;
    return true;
  }

  /** Every vehicle sliding after a knock, as a body that can hit people (crowd.ts, ragdoll.ts). */
  /** The cars and buses standing on their wheels within r of (x, y), for the contact shadows under them (carShadow.ts, ISSUES B271). */
  bodies(x: number, y: number, r: number, fn: (x: number, y: number, z: number, heading: number, hw: number, hl: number) => void): void {
    this.forEachNear(x, y, r, (v) => {
      if (v.knocked || v.overturned || (v.type !== VehicleType.Car && v.type !== VehicleType.Bus)) return;
      const [hw, hl] = sizeOf(v);
      fn(v.x, v.y, v.z, v.heading, hw, hl);
    });
  }

  movers(out: Mover[]): void {
    for (const [v, s] of this.shoved) {
      if (Math.hypot(s.vx, s.vy) < 0.8) continue;
      const [hw, hl] = sizeOf(v);
      out.push({
        x: v.x, y: v.y, z: v.z, heading: v.heading, hw, hl, vx: s.vx, vy: s.vy, spin: s.spin, mass: massOf(v), type: v.type, model: v.model,
        kick: (jx, jy, px, py) => {
          s.vx += jx / massOf(v);
          s.vy += jy / massOf(v);
          s.spin += spinFrom(px - v.x, py - v.y, jx, jy, massOf(v), hw, hl);
        },
      });
    }
  }

  /**
   * Drops the vehicles out of traffic (or taken from it) that are done with: further than `r` from
   * (x, y), standing still, and not wanted (`keep`); a few dozen of them would slow every lookup.
   */
  prune(x: number, y: number, r: number, keep: (v: Vehicle) => boolean = () => false): void {
    for (let i = this.free.length - 1; i >= 0; i--) {
      const v = this.free[i];
      if (!v.transient || v.driven || this.shoved.has(v) || v.knocked?.moving || keep(v) || Math.hypot(v.x - x, v.y - y) < r) continue;
      this.forget(i);
    }
  }

  /** Drops the standalone vehicle free[i] from the world. */
  private forget(i: number): void {
    const v = this.free[i];
    this.free.splice(i, 1);
    const k = this.vehicles.indexOf(v);
    if (k >= 0) this.vehicles.splice(k, 1);
    this.waiting.delete(v);
    const fi = this.flying.indexOf(v);
    if (fi >= 0) this.flying.splice(fi, 1);
    if (v.object) {
      this.group.remove(v.object);
      // The geometries are shared; each vehicle has its own materials.
      v.object.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && !this.disposed.has(m)) { this.disposed.add(m); m.dispose(); }
      });
      this.disposed.clear();
      v.object = undefined;
    }
  }

  /** Moves the e-bikes that have been knocked flying and the cars shoved along. `walls` keeps them out of buildings. */
  update(dt: number, walls?: { resolveCircle(pos: { x: number; y: number }, radius: number, y?: number, vehicle?: boolean): void }): void {
    const pos = { x: 0, y: 0 }, kick = this.kick;
    // Bikes being pulled out of their docks: back along the curve at a walk, eased in and out, turning as they come.
    for (const [v, u] of this.undocking) {
      if (!v.object || v.driven || v.knocked) { this.undocking.delete(v); continue; }
      u.s = Math.min(1, u.s + dt / UNDOCK_TIME);
      const t = u.s * u.s * (3 - 2 * u.s), r = 1 - t;
      v.x = r * r * u.x0 + 2 * r * t * u.cx + t * t * u.x1;
      v.y = r * r * u.y0 + 2 * r * t * u.cy + t * t * u.y1;
      v.heading = u.h0 + Math.atan2(Math.sin(u.h1 - u.h0), Math.cos(u.h1 - u.h0)) * Math.min(1, Math.max(0, (t - 0.45) / 0.55));
      this.sync(v, 0);
      if (u.s >= 1) this.undocking.delete(v);
    }
    for (const [v, w] of this.settling) {
      if (!v.object || v.driven || v.knocked) { this.settling.delete(v); continue; }
      if (v.type === VehicleType.Ebike) {
        // Its centre stand trodden down and the scooter pulled back up onto it.
        v.stand = Math.max(0, (v.stand ?? 0) - dt * 3.5);
        if (v.stand <= 0) this.settling.delete(v);
        this.sync(v);
        continue;
      }
      if ((v.stand ?? 0) > 0.01) { this.settling.delete(v); continue; }
      // Its weight (the middle some 0.6 m up) pulling it on over the further it leans.
      const roll = (v.roll ?? 0) + w * dt, nw = w + (9.81 / 0.6) * Math.sin(roll) * dt;
      if (roll <= STAND_LEAN) {
        v.roll = STAND_LEAN;
        this.settling.delete(v);
      } else {
        v.roll = roll;
        this.settling.set(v, nw);
      }
      this.sync(v);
    }
    for (const [v, s] of this.shoved) {
      const sp = Math.hypot(s.vx, s.vy);
      const k = sp > 0 ? Math.max(0, sp - SCRUB * dt) / sp : 0;
      s.vx *= k;
      s.vy *= k;
      s.spin *= Math.exp(-dt * 3);
      v.x += s.vx * dt;
      v.y += s.vy * dt;
      v.heading += s.spin * dt;
      // Into other vehicles (passing the knock on), off walls and the trunks and posts along the
      // street, and into any e-bikes in the way.
      const [hw, hl] = sizeOf(v);
      const m = massOf(v), inertia = inertiaOf(m, hw, hl);
      const fx = Math.sin(v.heading), fy = -Math.cos(v.heading);
      for (const off of [-(hl - hw), 0, hl - hw]) {
        pos.x = v.x + fx * off;
        pos.y = v.y + fy * off;
        const x0 = pos.x, y0 = pos.y;
        if (sp > 0.3) {
          clearKick(kick, v.x, v.y);
          const cvx = s.vx - s.spin * (pos.y - v.y), cvy = s.vy + s.spin * (pos.x - v.x);
          this.strike(pos, hw + 0.05, v.z, cvx, cvy, v.type, v, kick);
          this.posts?.strike(pos, hw + 0.05, v.z, cvx, cvy, v.type, m, kick);
          s.vx += kick.jx / m;
          s.vy += kick.jy / m;
          s.spin += kick.tq / inertia;
          if (kick.w > 0) damage(v, kick.px / kick.w, kick.py / kick.w, 0.55, Math.hypot(kick.jx, kick.jy) / m);
        }
        walls?.resolveCircle(pos, hw + 0.05, v.z, true);
        this.posts?.resolveCircle(pos, hw + 0.05, v.z);
        this.resolveCircle(pos, hw + 0.05, v, v.z);
        const px = pos.x - x0, py = pos.y - y0, push = Math.hypot(px, py);
        if (push > 1e-3) {
          v.x += px;
          v.y += py;
          // Stop dead against what it hit.
          const into = -(s.vx * px + s.vy * py) / push;
          if (into > 0) { s.vx += (px / push) * into; s.vy += (py / push) * into; }
        }
      }
      this.sync(v);
      if (Math.hypot(s.vx, s.vy) < 0.05 && Math.abs(s.spin) < 0.05) {
        this.shoved.delete(v);
        // Come to rest with someone in it: they get out now.
        if (this.waiting.delete(v)) this.evicted.push(v);
      }
    }
    const q = new THREE.Quaternion(), axis = new THREE.Vector3(), rest = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const v = this.flying[i], k = v.knocked;
      if (!k || !v.object) { this.flying.splice(i, 1); continue; }
      if (k.moving) {
        pos.x = v.x + k.vx * dt;
        pos.y = v.y + k.vy * dt;
        const x0 = pos.x, y0 = pos.y;
        walls?.resolveCircle(pos, BIKE_RADIUS, v.z + k.air);
        if (k.air < 1) this.posts?.resolveCircle(pos, BIKE_RADIUS, v.z);
        if (Math.hypot(pos.x - x0, pos.y - y0) > 1e-3) {
          // Off a wall: lose most of the speed.
          k.vx *= -0.25;
          k.vy *= -0.25;
          k.spin.multiplyScalar(0.6);
        }
        v.x = pos.x;
        v.y = pos.y;
        const ground = this.terrain.heightAt(v.x, v.y, v.z + k.air);
        if (this.terrain.isOpenWater(v.x, v.y, v.z)) {
          // Over the canal (ISSUES P41): down to the water, in with a splash, and slowly under, the
          // water holding it back; out of sight, it's gone.
          let h = v.z + k.air;
          if (h > WATER_LEVEL) k.vz -= GRAVITY * dt;
          h += k.vz * dt;
          if (h <= WATER_LEVEL) {
            if (!k.wet) {
              k.wet = true;
              this.onSplash?.(v.x, v.y, Math.hypot(k.vx, k.vy, k.vz));
            }
            const f = Math.exp(-dt * 3);
            k.vx *= f;
            k.vy *= f;
            k.vz = k.vz * f + (-0.7 - k.vz) * (1 - f);
            k.spin.multiplyScalar(f);
          }
          v.z = h;
          k.air = 0;
          if (h < WATER_LEVEL - 1.2) {
            k.sunk = true;
            k.moving = false;
          }
        } else {
          const h = v.z + k.air;
          k.vz -= GRAVITY * dt;
          let nh = h + k.vz * dt;
          if (nh <= ground) {
            nh = ground;
            // Bounce, scrape and slow down.
            k.vz = k.vz < -2.5 ? -k.vz * 0.3 : 0;
            const f = Math.max(0, 1 - dt * 6);
            k.vx *= f;
            k.vy *= f;
            k.spin.multiplyScalar(Math.max(0, 1 - dt * 5));
          }
          v.z = ground;
          k.air = nh - ground;
          const sp = Math.hypot(k.vx, k.vy);
          if (sp < 0.3 && k.air < 0.01 && Math.abs(k.vz) < 0.01) {
            k.moving = false;
            euler.setFromQuaternion(k.quat);
            v.heading = euler.y;
          }
        }
        if (k.moving) {
          const w = k.spin.length();
          if (w > 1e-4) k.quat.premultiply(q.setFromAxisAngle(axis.copy(k.spin).divideScalar(w), w * dt));
        }
      } else if (!k.sunk) {
        // Settle onto its side.
        k.rest += dt;
        rest.setFromEuler(euler.set(0, v.heading, k.side * LIE_ROLL, 'YXZ'));
        k.quat.slerp(rest, Math.min(1, dt * 6));
        if (k.rest > 1.5) this.flying.splice(i, 1);
      } else {
        this.flying.splice(i, 1);
      }
      const settled = !k.moving && !k.sunk ? Math.min(1, k.rest * 3) : 0;
      v.object.position.set(v.x, v.z + k.air + (k.moving ? 0.45 : LIE_LIFT * settled), -v.y);
      v.object.quaternion.copy(k.quat);
    }
  }
}
