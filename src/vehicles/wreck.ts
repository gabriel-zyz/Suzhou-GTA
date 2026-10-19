import * as THREE from 'three';
import { carGeometry, carLayout, carShape, handlingOf } from './cars';
import { MAX_DENTS, VehicleType, newWreckLook, vehicleGlassMaterial, vehicleMaterial, wheelSpots, type WreckLook } from './models';
import { BODY, CABIN, DARK, TRIM, box, merge } from './parts';
import { BUS, BUS_DOOR_PANES, BUS_PANES, BUS_WINDOWS, busDoorGeometry, busPaneAt } from './bus';
import { Tumble } from './tumble';
import type { Bits, Flames } from './fire';
import type { Vehicle } from './fleet';
import type { Terrain } from '../world/terrain';

// What a crash does to a car beyond its dents (ISSUES V16), as GTA has it: the windscreen cracks in
// a star and the side windows burst into crumbs; a door knocked hard comes loose and swings on its
// hinge (open as the car brakes or turns away from it, blown shut by the wind) until another knock
// or the air at speed tears it off, and it tumbles down the road; a loose bonnet rattles, and lifts
// at speed; a tyre hit hard bursts, and the car sits down on that rim and pulls to its side. A car
// knocked about until there's nothing left of it (or left lying on its roof) catches fire under its
// bonnet, burns for a few seconds and goes up: a ball of fire, the car thrown into the air, whatever
// is near it blown over (main.ts), and it burns out black.
//
// Kept small: a few numbers per car on its Vehicle, and only for the cars that have been taken out
// of their batches (fleet.ts take). The panels that come off are a pool of a dozen or so.

/** Its own random stream (the regression checks replay Math.random seeded). */
let seed = 0x6a09e6;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

/** The panels, as bits of WreckLook.look x: the bonnet, the left front and rear doors, the right front and rear. */
const BONNET = 1, LEFT_FRONT = 2, LEFT_REAR = 4, RIGHT_FRONT = 8, RIGHT_REAR = 16, BOOT = 32;
/**
 * Heat a car or bus soaks up from a fire beside it before it catches (ISSUES V36): a car burning
 * out flat against it sets it going in about 15 s, a smaller fire or a metre or two off takes
 * longer, further off never. A scooter's plastic and battery go sooner.
 */
const CATCH = 15;
const CATCH_EBIKE = 6;
/** How far a fire's heat reaches past the side of what's burning (m). */
const HEAT_REACH = 2.6;
/** An e-bike's battery (ISSUES V36): seconds it smokes before it goes into a jet of fire, and burns. */
const VENT = 2.5;
const EBIKE_BURN = 32;
/** At most this many panels lie about at once (the oldest goes first). */
const MAX_PIECES = 14;
/** Seconds a car burns before it goes up (and a few more by chance). */
const FUSE = 7;
/** Seconds lying on its side or roof before it catches fire. */
const OVER_FIRE = 4;
/** How far open a loose door hangs, and a loose bonnet sits up (rad). */
const DOOR_AJAR = 0.45;
const BONNET_AJAR = 0.12;
/** Seconds a burnt-out wreck burns on, and smoulders after that. */
const BURN_OUT = 30;
const SMOULDER = 80;
const GRAVITY = 9.81;
/** A bus's weight in cars' (fleet.ts MASS): a knock that moves it 1 m/s is a car's 6 m/s on its side. */
const BUS_MASS = 6;

/** A panel hanging loose on its hinge: which, how far open (rad) and how fast it's swinging. */
interface Hinge {
  bit: number;
  angle: number;
  rate: number;
  mesh: THREE.Mesh;
  /** Its own look (it can burn). */
  look: THREE.Vector4;
  /** Which side a door is on (+1 left, -1 right; 0 the bonnet), and its length (m). */
  side: number;
  len: number;
  /** Seconds since it came loose. */
  since: number;
  /**
   * Held by someone getting in or out (holdDoor, ISSUES P29) rather than hanging loose: it goes
   * where they swing it, and back into the body when shut; its window's state to put back then.
   */
  held?: { pane: number };
}

/** A car's damage besides its dents, its fire, and what the shaders read of it (WreckLook). */
export interface Wreck extends WreckLook {
  hinges: Hinge[];
  /** Burst tyres, a bit for each wheel (models.ts wheelSpots order). */
  tyres: number;
  /** Seconds since it caught fire (-1: not burning), seconds left before it goes up; gone up, and how long ago. */
  fire: number;
  fuse: number;
  blown: boolean;
  since: number;
  /** Seconds it has lain on its side or roof. */
  over: number;
  /** Where it was a frame ago (map), and how fast it was going then: what swings its loose panels. */
  lx: number;
  ly: number;
  lvx: number;
  lvy: number;
  /** The engine showing where the bonnet's gone. */
  engine: THREE.Mesh | null;
  /** Sparks owed from its rims. */
  sparks: number;
  /** The knocks of the last moment added up (m/s, fading over a sixth of a second): one crash is often a few. */
  jolt: number;
}

/** A car's wreck state, fresh: its panels' places from its model (cars.ts carShape). */
export function newWreck(v: { type: VehicleType; model: number }): Wreck {
  const w: Wreck = { ...newWreckLook(), hinges: [], tyres: 0, fire: -1, fuse: 0, blown: false, since: 0, over: 0, lx: NaN, ly: NaN, lvx: 0, lvy: 0, engine: null, sparks: 0, jolt: 0 };
  const s = v.type === VehicleType.Car ? carShape(v.model) : null;
  if (s) {
    w.shape.set(s.half, s.sill, s.belt, s.top);
    w.doors.set(s.doors?.[0] ?? 0, s.doors?.[1] ?? 0, s.doors?.[2] ?? 0, s.bonnet?.[0] ?? 100);
    w.boot.set(s.boot?.[0] ?? -100, 0, 0, 0);
  }
  return w;
}

let active: Wrecks | null = null;

let doorGlass: THREE.Material | null = null;

/**
 * Opens or shuts the front door on side `side` (+1 the left, the driver's) of a car by hand, to
 * `angle` rad (ISSUES P29): cut out of the body and hung on its hinge with its window in it, as a
 * door knocked loose is drawn (hang), but going only where it's swung; shut (angle 0) it goes back
 * into the body, its window as it was. A door knocked loose or off already is left to itself.
 */
export function holdDoor(v: Vehicle, side: number, angle: number): void {
  const w = v.wreck, s = carShape(v.model);
  if (!w || !s?.doors || !v.object || v.type !== VehicleType.Car) return;
  // Its window: the left front (panes.z) or the right front (panesB.x), as pane() numbers them.
  const bit = side > 0 ? LEFT_FRONT : RIGHT_FRONT, panes = side > 0 ? w.panes : w.panesB, pane = side > 0 ? 2 : 0;
  let h = w.hinges.find((o) => o.bit === bit);
  if (h && !h.held) return;
  if (!h && w.look.x & bit) return;
  if (angle <= 1e-3) {
    if (!h) return;
    // Shut: back into the body.
    w.hinges.splice(w.hinges.indexOf(h), 1);
    v.object.remove(h.mesh);
    (h.mesh.material as THREE.Material).dispose();
    w.look.x &= ~bit;
    panes.setComponent(pane, h.held!.pane);
    return;
  }
  if (!h) {
    const own = newWreckLook();
    const [, z1, z2] = s.doors, len = z2 - z1;
    const mesh = new THREE.Mesh(doorGeometry(v.model, side, true), vehicleMaterial(v.color, { wreck: own }));
    mesh.position.set(side * s.half, 0, z2);
    mesh.castShadow = true;
    // Its window goes with it, unless it's broken; the body's own pane hides meanwhile.
    const was = panes.getComponent(pane);
    if (was < 2) {
      const pane = new THREE.BoxGeometry(0.008, s.top - s.belt - 0.06, len - 0.1);
      // Lit as the body's own glass is, up its height (aHy).
      pane.setAttribute('aHy', new THREE.Float32BufferAttribute(new Float32Array(pane.getAttribute('position').count).fill(0.75), 1));
      const glass = new THREE.Mesh(pane, (doorGlass ??= vehicleGlassMaterial()));
      glass.position.set(-side * 0.022, (s.belt + s.top) / 2 - 0.01, -len / 2);
      glass.renderOrder = 1;
      mesh.add(glass);
    }
    panes.setComponent(pane, 2);
    v.object.add(mesh);
    w.look.x |= bit;
    h = { bit, angle, rate: 0, mesh, look: own.look, side, len, since: 0, held: { pane: was } };
    w.hinges.push(h);
  }
  h.angle = angle;
  h.mesh.rotation.y = -side * angle;
}

/** A knock on vehicle v (fleet.ts damage): at map point (px, py), `h` m up, changing its speed by dv m/s. */
export function harm(v: Vehicle, px: number, py: number, h: number, dv: number): void {
  active?.harm(v, px, py, h, dv);
}

/** Heat into vehicle v from outside (a blast's, ISSUES V36): with enough of it, it catches. */
export function heat(v: Vehicle, amount: number): void {
  active?.warm(v, amount);
}

/** Sets vehicle v alight, or does so by `chance` (a scooter's battery crushed in a crash, ISSUES V36). */
export function ignite(v: Vehicle, chance = 1): void {
  if (chance >= 1 || rnd() < chance) active?.ignite(v);
}

/** What a fire reaches round it (main.ts): what else can catch, and the people near it. */
export interface FireSurroundings {
  /** Parked or standalone vehicles near a map point. */
  near(x: number, y: number, r: number, fn: (v: Vehicle) => void): void;
  /** The gap from a map point to vehicle v's body (0 inside). */
  distance(v: Vehicle, x: number, y: number): number;
  /** Vehicle v's half width and half length (m). */
  size(v: Vehicle): [number, number];
  /** Takes a parked vehicle out of its batch, to burn on its own (fleet.ts take). */
  take(v: Vehicle): void;
  /** A fire at map point (x, y), height z, `power` 0..1, its flames `reach` m out from there, for dt s: the people near it (crowd.ts, the player). */
  people(x: number, y: number, z: number, power: number, reach: number, dt: number): void;
  /** Smoke rising at (x, y), height h: `level` 0 grey .. 1 black. */
  smoke(x: number, y: number, h: number, level: number, dt: number): void;
}

/** A fire this frame: where (map), how high, how fierce (0..1), how far out from the point the flames reach (m), and whose. */
interface Blaze { x: number; y: number; z: number; power: number; reach: number; v: Vehicle }

/** Bursts tyre i of vehicle v (a hard landing, a kerb). */
export function burst(v: Vehicle, i: number): void {
  active?.burst(v, i);
}

/** Breaks n of vehicle v's windows (rolling over). */
export function shatter(v: Vehicle, n: number): void {
  active?.shatter(v, n);
}

const geometries = new Map<string, THREE.BufferGeometry>();

/** Sets aHy as the car's own body has it (height up the body 0..1), so a panel off it is lit and dirtied the same. */
function bodyHeights(g: THREE.BufferGeometry, model: number, dy = 0): THREE.BufferGeometry {
  const box3 = carGeometry(model).body.boundingBox!, pos = g.getAttribute('position'), hy = g.getAttribute('aHy');
  for (let i = 0; i < pos.count; i++) hy.setX(i, (pos.getY(i) + dy - box3.min.y) / Math.max(0.01, box3.max.y - box3.min.y));
  return g;
}

/**
 * A door of `model` on side s (+1 left), the front or rear one, built about its hinge: x out from
 * the side, y up as on the car, z back from the hinge along the door. Its skin and window frame in
 * the paint, the handle, the trim inside, the mirror on a front door.
 */
function doorGeometry(model: number, s: number, front: boolean): THREE.BufferGeometry {
  const key = `door${model}|${s}|${front ? 1 : 0}`;
  let g = geometries.get(key);
  if (g) return g;
  const sh = carShape(model)!, [z0, z1, z2] = sh.doors!;
  const len = front ? z2 - z1 : z1 - z0, t = 0.045, sill = sh.sill, belt = sh.belt, top = sh.top;
  const parts = [
    box(t, belt - sill, len, BODY, -s * t / 2, (sill + belt) / 2, -len / 2),
    box(t * 0.8, 0.05, len, BODY, -s * t * 0.4, top - 0.025, -len / 2),
    box(t * 0.8, top - belt, 0.05, BODY, -s * t * 0.4, (belt + top) / 2, -0.025),
    box(t * 0.8, top - belt, 0.05, BODY, -s * t * 0.4, (belt + top) / 2, -len + 0.025),
    box(0.03, 0.035, 0.15, BODY, s * 0.012, belt - 0.1, -len + 0.17),
    box(0.012, Math.max(0.1, belt - sill - 0.12), Math.max(0.1, len - 0.12), CABIN, -s * (t + 0.006), (sill + belt) / 2, -len / 2),
  ];
  if (front) parts.push(box(0.17, 0.11, 0.08, BODY, s * 0.15, belt + 0.08, 0.06), box(0.08, 0.03, 0.05, DARK, s * 0.05, belt + 0.04, 0.06));
  g = bodyHeights(merge(parts), model);
  geometries.set(key, g);
  return g;
}

/** The bonnet of `model`, flat, built about its hinge at the foot of the windscreen: z forward along it, its top at y 0. */
function bonnetGeometry(model: number): THREE.BufferGeometry {
  const key = `bonnet${model}`;
  let g = geometries.get(key);
  if (g) return g;
  const sh = carShape(model)!, [z0, y0, z1, y1] = sh.bonnet!;
  const L = Math.hypot(z1 - z0, y0 - y1), W = 2 * (sh.half - 0.06);
  g = bodyHeights(merge([box(W, 0.04, L, BODY, 0, -0.02, L / 2), box(W * 0.9, 0.012, L * 0.9, TRIM, 0, -0.046, L / 2)]), model, y0);
  geometries.set(key, g);
  return g;
}

/** A saloon's boot lid, flat, built about its hinge at the foot of the rear window: back along -z, its top at y 0 (ISSUES V21). */
function bootGeometry(model: number): THREE.BufferGeometry {
  const key = `boot${model}`;
  let g = geometries.get(key);
  if (g) return g;
  const sh = carShape(model)!, [z0, y0, z1, y1] = sh.boot!;
  const L = Math.hypot(z1 - z0, y0 - y1), W = 2 * (sh.half - 0.06);
  g = bodyHeights(merge([box(W, 0.04, L, BODY, 0, -0.02, -L / 2), box(W * 0.9, 0.012, L * 0.9, TRIM, 0, -0.046, -L / 2)]), model, y0);
  geometries.set(key, g);
  return g;
}

/** The empty boot under the lid: its floor and the spare wheel's well, dark. */
function bootWellGeometry(model: number): THREE.BufferGeometry {
  const key = `well${model}`;
  let g = geometries.get(key);
  if (g) return g;
  const sh = carShape(model)!, [z0, , z1] = sh.boot!;
  g = merge([box(sh.half * 1.7, 0.03, z0 - z1 - 0.1, '#1a1a1c', 0, sh.belt - 0.42, (z0 + z1) / 2), box(sh.half * 1.7, 0.36, 0.03, '#1a1a1c', 0, sh.belt - 0.24, z0 - 0.04)]);
  geometries.set(key, g);
  return g;
}

/** What's under a bonnet, for when it's gone: the engine block, its cover, the battery; low enough to stay drawn. */
function engineGeometry(model: number): THREE.BufferGeometry {
  const key = `engine${model}`;
  let g = geometries.get(key);
  if (g) return g;
  const sh = carShape(model)!, [z0, , z1] = sh.bonnet!;
  const top = sh.belt - 0.34, mid = (z0 + z1) / 2, len = (z1 - z0) * 0.62;
  g = merge([
    box(sh.half * 1.15, 0.3, len, TRIM, 0, top - 0.17, mid),
    box(sh.half * 0.8, 0.04, len * 0.7, DARK, 0, top - 0.02, mid),
    box(0.22, 0.18, 0.16, DARK, sh.half * 0.62, top - 0.1, z0 + 0.18),
    box(sh.half * 1.7, 0.2, 0.12, DARK, 0, top - 0.12, z1 - 0.1),
  ]);
  geometries.set(key, g);
  return g;
}

/** A panel come off a car: its tumbling box, its piece of the car drawn on it, and how long it has lain. */
interface Piece {
  group: THREE.Group;
  mesh: THREE.Mesh;
  tumble: Tumble;
  resting: boolean;
  age: number;
  /** Its thin way, in its own frame (a door's across, a bonnet's up): what should end up upright. */
  thin: THREE.Vector3;
}

// Scratch: world() returns v3 (callers copy what they keep).
const v3 = new THREE.Vector3(), w3 = new THREE.Vector3(), q4 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), s3 = new THREE.Vector3();

/** Every car's damage, the panels lying about, and the fires (main.ts makes one). */
export class Wrecks {
  readonly group = new THREE.Group();
  private readonly pieces: Piece[] = [];
  /** Called as a car goes up (main.ts throws it into the air and blows over what's near it). */
  onExplode: ((v: Vehicle) => void) | null = null;
  /** What the fires reach (main.ts). */
  around: FireSurroundings | null = null;
  /** Heat soaked up by vehicles near a fire (ISSUES V36), parked ones included, until they catch. */
  private readonly warmth = new Map<Vehicle, number>();
  private readonly blazes: Blaze[] = [];

  constructor(
    private readonly standalone: () => readonly Vehicle[],
    private readonly terrain: Terrain,
    private readonly walls: { resolveCircle(pos: { x: number; y: number }, radius: number, y?: number, vehicle?: boolean): void },
    private readonly flames: Flames,
    private readonly bits: Bits,
  ) {
    this.group.name = 'wreck-pieces';
    active = this;
  }

  /** v's frame: x to its left, z forward (map vectors), for a map point. */
  private local(v: Vehicle, px: number, py: number): [number, number] {
    const dx = px - v.x, dy = py - v.y;
    return [dx * Math.cos(v.heading) + dy * Math.sin(v.heading), dx * Math.sin(v.heading) - dy * Math.cos(v.heading)];
  }

  /** A point on v (its own frame: x left, y up, z forward) as map x, y and height, into v3 (x, height, -y): scene. */
  private world(v: Vehicle, x: number, y: number, z: number): THREE.Vector3 {
    v3.set(x, y, z);
    if (v.object) return v.object.localToWorld(v3);
    // Scene: the nose along (sin h, 0, cos h), its left along (cos h, 0, -sin h).
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    return v3.set(v.x + x * c + z * s, v.z + y, -v.y - x * s + z * c);
  }

  harm(v: Vehicle, px: number, py: number, h: number, dv: number): void {
    const w = v.wreck;
    if (!w || w.blown) return;
    // Knocked about while burning, it goes up sooner.
    if (w.fire >= 0) w.fuse -= dv * 0.12;
    const bus = v.type === VehicleType.Bus;
    if (dv * (bus ? BUS_MASS : 1) < 2.5) return;
    // This knock and those just before it: how hard the crash is (a new crash: none just before).
    const knock = dv;
    w.jolt += dv;
    dv = w.jolt;
    const fresh = dv - knock < 1;
    if (bus) { this.harmBus(v, px, py, dv * BUS_MASS, fresh); return; }
    if (v.type !== VehicleType.Car || dv < 4.5) return;
    const s = carShape(v.model);
    if (!s) return;
    const [x, z] = this.local(v, px, py), hl = carLayout(v.model).hl;
    const side = Math.abs(x) > s.half * 0.55 ? Math.sign(x) : 0;
    const front = z > hl * 0.55, rear = z < -hl * 0.55, top = h > s.belt + 0.1;
    // How hard the side is pushed in: the knock times the car's weight (a saloon's: 1), the impulse on it. A heavier car
    // is moved less by the same crash, but its door takes as much (a 1.15 fastback hit at 13 m/s: dv 5.4 m/s; ISSUES V28).
    const push = dv * handlingOf(v.model).mass;
    // The windows: the windscreen cracks, then goes; the side windows burst (they're toughened).
    // (A cracked windscreen goes in a crash after the one that cracked it.)
    if (front || top) this.pane(v, 0, dv > 13 || (dv > 7 && fresh && w.panes.x > 0.5) ? 2 : 1);
    if (rear && s.back) this.pane(v, 1, dv > 11 || (dv > 7 && fresh && w.panes.y > 0.5) ? 2 : 1);
    if (side && s.doors && push > 6) {
      const pf = z > s.doors[1];
      this.pane(v, side > 0 ? (pf ? 2 : 3) : pf ? 4 : 5, 2);
    }
    // The doors: hit in the side, one comes loose (or off, hit harder, or loose already).
    if (side && s.doors && push > 5.5 && z > s.doors[0] - 0.3 && z < s.doors[2] + 0.3) {
      const pf = z > s.doors[1] || s.doors[0] === s.doors[1];
      this.loosen(v, side > 0 ? (pf ? LEFT_FRONT : LEFT_REAR) : pf ? RIGHT_FRONT : RIGHT_REAR, push, side);
    }
    // The bonnet: hit in the front; a saloon's boot lid: hit from behind, it pops open (V21).
    if (front && s.bonnet && dv > 6.5) this.loosen(v, BONNET, dv, 0);
    if (rear && s.boot && dv > 4.8) this.loosen(v, BOOT, dv, 0);
    // A tyre: a knock right at a wheel.
    if (dv > 7.5) {
      const spots = wheelSpots(v.type, v.model);
      for (let i = 0; i < spots.length && i < 4; i++) if (Math.hypot(spots[i].x - x, spots[i].z - z) < 0.75 && rnd() < 0.55) this.burst(v, i);
    }
  }

  /**
   * A knock on a bus (ISSUES V35), `push` the impulse on it per car's weight (m/s: a car's own dv
   * for the same blow). Its windows are each their own toughened pane, as on the real bus: the
   * one where it was hit bursts (and those either side on a harder knock), the windscreen cracks
   * and then goes; hit at a door, its glass goes and, hit hard, the door is torn off its runners.
   */
  private harmBus(v: Vehicle, px: number, py: number, push: number, fresh: boolean): void {
    const w = v.wreck!;
    const [x, z] = this.local(v, px, py);
    const side = Math.abs(x) > BUS.hw * 0.7 ? Math.sign(x) : 0;
    const front = z > BUS.hl - 0.7, rear = z < -BUS.hl + 0.7;
    if (front && push > 4.5) this.busScreen(v, 0, push > 13 || (push > 7 && fresh && w.panes.x > 0.5) ? 2 : 1);
    if (rear && push > 4.5) this.busScreen(v, 1, push > 11 || (push > 7 && fresh && w.panes.y > 0.5) ? 2 : 1);
    if (!side || push < 6) return;
    // The pane hit, and on a harder knock those within reach of the buckled side.
    const reach = push > 14 ? 2.6 : push > 10 ? 1.3 : 0;
    const hit = busPaneAt(side, z);
    BUS_PANES.forEach((p, i) => {
      if (p.side !== side) return;
      const d = Math.max(0, p.z0 - z, z - p.z1);
      if (i === hit || (reach && d < reach && rnd() < 0.8)) this.busPane(v, i);
    });
    // A door: its glass goes; hit hard, off it comes.
    BUS_DOOR_PANES.forEach((i, k) => {
      const p = BUS_PANES[i];
      if (side > 0 || z < p.z0 - 0.5 || z > p.z1 + 0.5) return;
      this.busPane(v, i);
      if (push > 9) this.busDoorOff(v, k, push);
    });
  }

  /** Bus pane i (BUS_PANES) bursts into crumbs. */
  private busPane(v: Vehicle, i: number): void {
    const w = v.wreck!, bit = 2 ** i;
    if (Math.floor(w.panes.z / bit) % 2) return;
    w.panes.z += bit;
    if (!v.object) return;
    const p = BUS_PANES[i], q = q4.setFromRotationMatrix(m4.extractRotation(v.object.matrixWorld));
    const at = this.world(v, p.side * BUS.hw, (BUS_WINDOWS.lo + BUS_WINDOWS.hi) / 2, (p.z0 + p.z1) / 2);
    w3.set(p.side, 0, 0).applyQuaternion(q);
    this.bits.throw(at.x, -at.z, at.y, w.lvx + w3.x * 1.5, w.lvy - w3.z * 1.5, 0.5, 45, 2.5, v.z, true, 0.022);
  }

  /** A bus's windscreen (0) or rear window (1) to `state` (1 cracked, 2 gone). */
  private busScreen(v: Vehicle, i: number, state: number): void {
    const w = v.wreck!;
    if (state <= w.panes.getComponent(i)) return;
    w.panes.setComponent(i, state);
    if (state < 2 || !v.object) return;
    const at = this.world(v, 0, 1.6, i === 0 ? BUS.hl : -BUS.hl), out = i === 0 ? 1 : -1;
    this.bits.throw(at.x, -at.z, at.y, w.lvx + Math.sin(v.heading) * out * 1.5, w.lvy - Math.cos(v.heading) * out * 1.5, 0.5, 90, 2.5, v.z, true, 0.035);
  }

  /** Door k of a bus (0 the front, 1 the middle) torn off its runners: it tumbles away from the side. */
  private busDoorOff(v: Vehicle, k: number, push: number): void {
    const w = v.wreck!, bit = k === 0 ? 1 : 2;
    if (w.look.x & bit || !v.object) return;
    w.look.x |= bit;
    const own = newWreckLook();
    own.look.y = w.look.y;
    const mesh = new THREE.Mesh(busDoorGeometry(k), vehicleMaterial(v.color, { wreck: own }));
    mesh.castShadow = true;
    v.object.add(mesh);
    const h: Hinge = { bit: 0, angle: 0, rate: 0, mesh, look: own.look, side: -1, len: 1.2, since: 0 };
    w.hinges.push(h);
    this.detach(v, h, 1 + push * 0.12, 0.5 + push * 0.05, w.look.y);
  }

  /** Breaks n of a bus's windows at random (rolling over on them). */
  private shatterBus(v: Vehicle, n: number): void {
    for (let k = 0; k < n; k++) {
      const i = Math.floor(rnd() * (BUS_PANES.length + 2));
      if (i < BUS_PANES.length) this.busPane(v, i);
      else this.busScreen(v, i - BUS_PANES.length, 2);
    }
  }

  /** Sets window i of v to `state` (1 cracked, 2 gone), showering crumbs where one goes. */
  private pane(v: Vehicle, i: number, state: number): void {
    const w = v.wreck!, vec = i < 4 ? w.panes : w.panesB, k = i < 4 ? i : i - 4;
    const was = vec.getComponent(k);
    if (state <= was) return;
    vec.setComponent(k, state);
    const s = carShape(v.model);
    if (!s || !v.object) return;
    // Where the window is, and out of it.
    let x = 0, y = s.belt + 0.2, z = 0, ox = 0, oz = 0;
    if (i === 0) { z = s.screen[0]; y = s.screen[1]; oz = 1; }
    else if (i === 1) { z = s.back?.[0] ?? -1; y = s.back?.[1] ?? y; oz = -1; }
    else {
      const left = i === 2 || i === 3, frontPane = i === 2 || i === 4, d = s.doors;
      x = (left ? 1 : -1) * s.half;
      ox = left ? 1 : -1;
      z = d ? (frontPane ? (d[1] + d[2]) / 2 : d[1] - 0.4) : 0;
      y = (s.belt + s.top) / 2;
    }
    const p = this.world(v, x, y, z), q = q4.setFromRotationMatrix(m4.extractRotation(v.object.matrixWorld));
    w3.set(ox, 0, oz).applyQuaternion(q);
    const n = state === 2 ? (i < 2 ? 70 : 40) : 10;
    this.bits.throw(p.x, -p.z, p.y, w.lvx + w3.x * 1.5, w.lvy - w3.z * 1.5, 0.5, n, 2.5, v.z, true, i < 2 ? 0.035 : 0.022);
  }

  /** Breaks n windows of v at random (rolling over on them). */
  shatter(v: Vehicle, n: number): void {
    if (v.wreck && v.type === VehicleType.Bus) { this.shatterBus(v, n); return; }
    if (!v.wreck || v.type !== VehicleType.Car) return;
    for (let k = 0; k < n; k++) this.pane(v, Math.floor(rnd() * 6), 2);
  }

  /** Bursts tyre i of v. */
  burst(v: Vehicle, i: number): void {
    const w = v.wreck;
    if (!w || (w.tyres & (1 << i))) return;
    w.tyres |= 1 << i;
    const spot = wheelSpots(v.type, v.model)[i];
    if (!spot || !v.object) return;
    const p = this.world(v, spot.x, spot.y, spot.z);
    // A bang and a puff of rubber: black bits.
    this.bits.throw(p.x, -p.z, p.y, w.lvx, w.lvy, 0.8, 8, 2, v.z, false, 0.04);
  }

  /** Panel `bit` of v knocked by dv: it comes loose and swings, or, loose already or knocked hard, comes off. */
  private loosen(v: Vehicle, bit: number, dv: number, side: number): void {
    const w = v.wreck!;
    if (w.look.x & bit && !w.hinges.some((h) => h.bit === bit)) return;
    let h: Hinge | null | undefined = w.hinges.find((o) => o.bit === bit);
    if (!h || h.since < 0.3) {
      // (Loose already from this same crash: it swings the harder.)
      h ??= this.hang(v, bit);
      if (!h) return;
      if (dv < 12) {
        // Out it swings.
        h.rate = Math.max(h.rate, side ? 1.5 + dv * 0.25 : 1 + dv * 0.15);
        return;
      }
    }
    // Off, the way it was knocked and out from the car.
    this.detach(v, h, side * 1.5, 1 + dv * 0.1);
  }

  /** Hangs panel `bit` of v loose on its hinge: cut out of the body, drawn on its own. */
  private hang(v: Vehicle, bit: number): Hinge | null {
    const w = v.wreck!, s = carShape(v.model);
    if (!s || !v.object) return null;
    const own = newWreckLook();
    const material = vehicleMaterial(v.color, { wreck: own });
    let mesh: THREE.Mesh, side = 0, len = 0;
    if (bit === BOOT) {
      if (!s.boot) return null;
      const [z0, y0, z1, y1] = s.boot;
      mesh = new THREE.Mesh(bootGeometry(v.model), material);
      mesh.position.set(0, y0, z0);
      len = Math.hypot(z1 - z0, y0 - y1);
      const well = new THREE.Mesh(bootWellGeometry(v.model), v.object.material as THREE.Material);
      well.name = 'boot-well';
      v.object.add(well);
    } else if (bit === BONNET) {
      if (!s.bonnet) return null;
      const [z0, y0, z1, y1] = s.bonnet;
      mesh = new THREE.Mesh(bonnetGeometry(v.model), material);
      mesh.position.set(0, y0, z0);
      len = Math.hypot(z1 - z0, y0 - y1);
      // What's underneath shows once it lifts.
      if (!w.engine) {
        w.engine = new THREE.Mesh(engineGeometry(v.model), v.object.material as THREE.Material);
        w.engine.castShadow = true;
        v.object.add(w.engine);
      }
    } else {
      if (!s.doors) return null;
      side = bit === LEFT_FRONT || bit === LEFT_REAR ? 1 : -1;
      const front = bit === LEFT_FRONT || bit === RIGHT_FRONT, [z0, z1, z2] = s.doors;
      mesh = new THREE.Mesh(doorGeometry(v.model, side, front), material);
      mesh.position.set(side * s.half, 0, front ? z2 : z1);
      len = front ? z2 - z1 : z1 - z0;
      // Its window goes with it.
      this.pane(v, side > 0 ? (front ? 2 : 3) : front ? 4 : 5, 2);
    }
    mesh.castShadow = true;
    v.object.add(mesh);
    w.look.x |= bit;
    const h: Hinge = { bit, angle: bit === BONNET ? 0.1 : 0.05, rate: 0, mesh, look: own.look, side, len, since: 0 };
    w.hinges.push(h);
    this.pose(h, s);
    return h;
  }

  /** Turns a hinged panel to its angle. */
  private pose(h: Hinge, s: { bonnet: [number, number, number, number] | null; boot: [number, number, number, number] | null } | null): void {
    if (h.bit === BONNET && s?.bonnet) {
      const [z0, y0, z1, y1] = s.bonnet;
      h.mesh.rotation.x = Math.atan2(y0 - y1, z1 - z0) - h.angle;
    } else if (h.bit === BOOT && s?.boot) {
      // Back from its hinge: lying on the deck's slope, up it swings about the hinge.
      const [z0, y0, z1, y1] = s.boot;
      h.mesh.rotation.x = Math.atan2(y1 - y0, z0 - z1) + h.angle;
    } else h.mesh.rotation.y = -h.side * h.angle;
  }

  /** Tears a hanging panel off v: it tumbles away going as the car was, plus (out, up) m/s out from the car and up. */
  private detach(v: Vehicle, h: Hinge, out: number, up: number, burnt = 0): void {
    const w = v.wreck!;
    w.hinges.splice(w.hinges.indexOf(h), 1);
    const geometry = h.mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bb = geometry.boundingBox!;
    v.object!.updateMatrixWorld(true);
    // Where it is now: its middle, and its turn.
    const centre = bb.getCenter(w3);
    const p = centre.clone().applyMatrix4(h.mesh.matrixWorld);
    h.mesh.matrixWorld.decompose(s3, q4, v3);
    const size = bb.getSize(v3);
    const mass = h.bit === BONNET || h.bit === BOOT ? 0.018 : 0.025;
    const t = new Tumble(Math.max(0.03, size.x / 2), Math.max(0.05, size.z / 2), Math.max(0.03, size.y), mass, { centre: Math.max(0.03, size.y) / 2, roof: [1, 1] });
    t.p.copy(p);
    t.q.copy(q4);
    // Out from the car: its side for a door, up for the bonnet.
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    const ox = h.side * c * out, oy = h.side * s * out;
    t.v.set(w.lvx + ox + (rnd() - 0.5), up + rnd(), -(w.lvy + oy) + (rnd() - 0.5));
    t.w.set((rnd() - 0.5) * 6, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6);
    h.mesh.parent?.remove(h.mesh);
    // A door held open has its window in it; off it comes, the glass goes.
    if (h.held) for (const c of [...h.mesh.children]) h.mesh.remove(c);
    const group = new THREE.Group();
    h.mesh.position.set(-centre.x, -bb.min.y, -centre.z);
    h.mesh.rotation.set(0, 0, 0);
    group.add(h.mesh);
    h.look.y = burnt;
    t.place(group);
    this.group.add(group);
    this.pieces.push({ group, mesh: h.mesh, tumble: t, resting: false, age: 0, thin: h.bit === BONNET || h.bit === BOOT ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0) });
    if (this.pieces.length > MAX_PIECES) this.drop(this.pieces[0]);
  }

  private drop(p: Piece): void {
    const i = this.pieces.indexOf(p);
    if (i >= 0) this.pieces.splice(i, 1);
    this.group.remove(p.group);
    (p.mesh.material as THREE.Material).dispose();
  }

  /** Clears the panels lying about (a teleport). */
  reset(): void {
    for (const p of [...this.pieces]) this.drop(p);
  }

  /** Sets v alight (a car goes up FUSE s or so later; a scooter's battery smokes, then burns). */
  ignite(v: Vehicle): void {
    const w = v.wreck;
    if (!w || w.fire >= 0 || w.blown) return;
    w.fire = 0;
    w.fuse = v.type === VehicleType.Ebike ? VENT + rnd() * 1.5 : FUSE + rnd() * 3;
  }

  /** Heat into v (ISSUES V36); a parked one is taken out of its batch when it catches. */
  warm(v: Vehicle, amount: number): void {
    if (v.type !== VehicleType.Car && v.type !== VehicleType.Bus && v.type !== VehicleType.Ebike) return;
    if (v.wreck && (v.wreck.fire >= 0 || v.wreck.blown)) return;
    const h = (this.warmth.get(v) ?? 0) + amount;
    this.warmth.set(v, h);
    if (h < (v.type === VehicleType.Ebike ? CATCH_EBIKE : CATCH)) return;
    this.warmth.delete(v);
    if (!v.wreck) this.around?.take(v);
    // Caught from outside: it starts as a small fire wherever the heat came from, under the bonnet as any other.
    this.ignite(v);
  }

  /**
   * The fires this frame spread their heat (ISSUES V36): into the vehicles beside them, the nearer
   * the faster (a car burning out against another sets it going), and onto the people near them.
   */
  private spread(dt: number): void {
    const around = this.around;
    if (!around) return;
    const heated = new Set<Vehicle>();
    for (const b of this.blazes) {
      around.near(b.x, b.y, HEAT_REACH + 6, (v) => {
        if (v === b.v || Math.abs(v.z - b.z) > 2.5 || v.knocked?.sunk) return;
        const g = Math.max(0, around.distance(v, b.x, b.y) - b.reach);
        // Hot as it is right against the flames, less a metre or two off, none past HEAT_REACH.
        const k = Math.max(0, 1 - Math.max(0, g - 0.3) / HEAT_REACH) ** 2;
        if (k <= 0) return;
        heated.add(v);
        this.warm(v, b.power * k * dt);
      });
      around.people(b.x, b.y, b.z, b.power, b.reach, dt);
    }
    // What's left alone cools again.
    for (const [v, h] of this.warmth) {
      if (heated.has(v)) continue;
      const left = h - dt * 0.6;
      if (left <= 0) this.warmth.delete(v);
      else this.warmth.set(v, left);
    }
  }

  /**
   * A scooter's battery on fire (ISSUES V36), as lithium ones go: a few seconds of grey smoke and
   * crackling, then it vents with a bang into jets of flame from under the footboard that burn the
   * scooter down to its frame, then it smoulders. It doesn't go up as a car does.
   */
  private ebikeFire(v: Vehicle, w: Wreck, near: boolean, dt: number): void {
    const at = (): THREE.Vector3 => this.world(v, 0, 0.32, -0.12);
    // Into the canal: the water puts it out (ISSUES P41).
    if (v.knocked?.wet && !w.blown) { w.blown = true; w.fire = -1; w.since = SMOULDER; return; }
    if (w.blown) {
      w.since += dt;
      if (near && v.object && w.since < SMOULDER) {
        const e = at();
        this.around?.smoke(e.x, -e.z, e.y + 0.3, 0.5, dt * Math.max(0, 1 - w.since / SMOULDER));
      }
      return;
    }
    // (Only heat or a crushed battery sets one going: knocked about, a scooter just gets scratched.)
    if (w.fire < 0) return;
    w.fire += dt;
    w.fuse -= dt;
    const e = near && v.object ? at() : null;
    if (w.fuse > 0) {
      // Smoking and crackling.
      if (e) {
        this.around?.smoke(e.x, -e.z, e.y + 0.2, 0.25, dt);
        if (rnd() < dt * 4) this.flames.sparks(e.x, -e.z, e.y, 0, 0, 0.5, 3, 1.5, v.z + 0.02);
      }
      return;
    }
    // Vented: a bang and a burst of flame the first moment, then jets that die down as it burns out.
    const burning = -w.fuse;
    if (burning - dt <= 0 && e) {
      this.flames.fireball(e.x, -e.z, e.y + 0.2, 0.3);
      this.bits.throw(e.x, -e.z, e.y, 0, 0, 2, 14, 4, v.z, false, 0.03);
    }
    const power = burning < 4 ? 0.9 : Math.max(0.15, 0.9 * (1 - (burning - 4) / (EBIKE_BURN - 4)));
    w.look.y = Math.min(1, burning / (EBIKE_BURN * 0.6));
    if (e) {
      this.flames.flame(e.x, -e.z, e.y, power * 0.75, dt);
      this.flames.glow(v.x, v.y, v.z, 2 + power * 2.5, 0.5 + power * 0.5);
      this.around?.smoke(e.x, -e.z, e.y + 0.8, 0.8, dt);
      // Cells going one after another: a crack and a spurt of sparks now and then.
      if (rnd() < dt * 0.8) this.flames.sparks(e.x, -e.z, e.y + 0.2, 0, 0, 1.5, 14, 5, v.z + 0.02);
    }
    this.blazes.push({ x: v.x, y: v.y, z: v.z, power: power * 0.7, reach: 0.3, v });
    if (burning > EBIKE_BURN) {
      w.blown = true;
      w.since = 0;
      w.fire = -1;
      w.look.y = 1;
      v.health = 0;
      v.lamps?.set(0, 0, 0, v.lamps.w);
    }
  }

  /** Where a car burns (under its bonnet; a bus at the back), in its own frame, into `out`. */
  private enginePoint(v: Vehicle, out: THREE.Vector3): THREE.Vector3 {
    const s = v.type === VehicleType.Car ? carShape(v.model) : null;
    if (s?.bonnet) return out.set(0, s.belt - 0.15, (s.bonnet[0] + s.bonnet[2]) / 2);
    if (v.type === VehicleType.Bus) return out.set(0, 0.9, -4.5);
    return out.set(0, (s?.belt ?? 0.8) - 0.1, carLayout(v.model).hl * 0.55);
  }

  /** Goes up: windows, tyres, panels, a ball of fire; main.ts throws it and blows over what's near. */
  explode(v: Vehicle): void {
    const w = v.wreck;
    if (!w || w.blown) return;
    w.blown = true;
    w.since = 0;
    w.fire = -1;
    v.health = 0;
    if (v.type === VehicleType.Bus) {
      this.shatterBus(v, 40);
      for (let k = 0; k < 2; k++) if (rnd() < 0.6) this.busDoorOff(v, k, 14);
    } else for (let i = 0; i < 6; i++) this.pane(v, i, 2);
    for (let i = 0; i < 4; i++) this.burst(v, i);
    v.lamps?.set(0, 0, 0, v.lamps.w);
    if (v.dents) {
      // Blown out of shape: in at the front, the sides and the roof.
      const s = carShape(v.model), hl = carLayout(v.model).hl;
      const d = v.dents, tall = s ? s.top : 1.2;
      for (let k = 0; k < MAX_DENTS; k++) d[k].set(k === 1 ? 0.7 : k === 2 ? -0.7 : 0, k === 3 ? tall : 0.8, k === 0 ? hl * 0.8 : k === 3 ? 0 : (rnd() - 0.5) * hl, 0.22 + rnd() * 0.06);
    }
    // The bonnet and a door or two blown off; what hangs on goes too.
    const s = v.type === VehicleType.Car ? carShape(v.model) : null;
    if (s) {
      const bits = [BONNET, LEFT_FRONT, LEFT_REAR, RIGHT_FRONT, RIGHT_REAR, ...(s.boot ? [BOOT] : [])];
      for (const bit of bits) {
        if ((w.look.x & bit) && !w.hinges.some((h) => h.bit === bit)) continue;
        if (bit !== BONNET && rnd() < 0.5 && !w.hinges.some((h) => h.bit === bit)) continue;
        const h = w.hinges.find((o) => o.bit === bit) ?? this.hang(v, bit);
        if (h) this.detach(v, h, h.side * (3 + rnd() * 3), bit === BONNET ? 7 + rnd() * 4 : 3 + rnd() * 3, 1);
      }
    }
    const p = this.world(v, 0, 0.7, 0);
    this.flames.fireball(p.x, -p.z, p.y, 1);
    this.bits.throw(p.x, -p.z, p.y, 0, 0, 3, 40, 9, v.z, false, 0.06);
    this.flames.scorch(v.x, v.y, v.z, 2.6, v.heading);
    this.onExplode?.(v);
  }

  /** Swings, burns and blows up; tumbles the panels lying about; near (px, py) draws the fire. */
  update(dt: number, px: number, py: number): void {
    if (dt <= 0) return;
    this.flames.begin();
    this.blazes.length = 0;
    for (const v of this.standalone()) {
      const w = v.wreck;
      if (!w) continue;
      // How fast it's going, from where it was (moved further than it could go: carried, a teleport).
      if (Number.isNaN(w.lx) || Math.abs(v.x - w.lx) + Math.abs(v.y - w.ly) > 60 * dt + 2) { w.lx = v.x; w.ly = v.y; w.lvx = w.lvy = 0; }
      const vx = (v.x - w.lx) / dt, vy = (v.y - w.ly) / dt;
      const ax = (vx - w.lvx) / dt, ay = (vy - w.lvy) / dt;
      w.lx = v.x; w.ly = v.y; w.lvx = vx; w.lvy = vy;
      w.jolt *= Math.exp(-dt * 6);
      if (w.hinges.length) this.swing(v, w, ax, ay, Math.hypot(vx, vy), dt);
      const near = Math.abs(v.x - px) < 160 && Math.abs(v.y - py) < 160;
      if (w.tyres && near && v.object) this.rims(v, w, Math.hypot(vx, vy), dt);
      // Cars and buses burn and go up; a scooter's battery burns (ISSUES V36); a bike just lies there.
      if (v.type === VehicleType.Ebike) { this.ebikeFire(v, w, near, dt); continue; }
      if (v.type !== VehicleType.Car && v.type !== VehicleType.Bus) continue;
      if (!w.blown) {
        if (w.fire < 0) {
          w.over = v.overturned ? w.over + dt : 0;
          if ((v.health ?? 1) <= 0 || w.over > OVER_FIRE) this.ignite(v);
          continue;
        }
        w.fire += dt;
        w.fuse -= dt;
        const size = Math.min(1, 0.25 + w.fire * 0.12);
        {
          // Under the bonnet first, catching more as it goes.
          const at = this.enginePoint(v, w3), e = this.world(v, at.x, at.y, at.z);
          if (near && v.object) {
            this.flames.flame(e.x, -e.z, e.y, size, dt);
            this.flames.glow(v.x, v.y, v.z, 3 + size * 3, 0.6 + size * 0.4);
          }
          this.blazes.push({ x: e.x, y: -e.z, z: v.z, power: size * 0.6, reach: 0.5, v });
        }
        if (w.fuse <= 0) this.explode(v);
        continue;
      }
      w.since += dt;
      // Burnt black over a second, then burning out.
      w.look.y = Math.min(1, w.since / 1.2);
      if (w.since < BURN_OUT) {
        const k = 1 - w.since / BURN_OUT;
        if (near && v.object) {
          const at = this.enginePoint(v, w3), e = this.world(v, at.x, at.y, at.z);
          this.flames.flame(e.x, -e.z, e.y, 0.5 + 0.5 * k, dt);
          const c = this.world(v, 0, (carShape(v.model)?.belt ?? 1) - 0.2, 0);
          this.flames.flame(c.x, -c.z, c.y, 0.8 * k, dt);
          this.flames.glow(v.x, v.y, v.z, 4 + 3 * k, 0.5 + 0.5 * k);
        }
        // Burning from end to end: its heat comes off the whole of it, a share from each stretch along it
        // (what stands beside it takes it all; what's parked nose to tail, only the end's).
        const [hw, hl] = this.around?.size(v) ?? [0.9, 2.3], n = hl > 3 ? 5 : 3;
        for (let j = 0; j < n; j++) {
          const along = (j / (n - 1) - 0.5) * 2 * (hl - hw);
          this.blazes.push({ x: v.x + Math.sin(v.heading) * along, y: v.y - Math.cos(v.heading) * along, z: v.z, power: (0.4 + 0.6 * k) * 3 / n, reach: hw, v });
        }
      }
    }
    this.spread(dt);
    // The panels lying about: tumbling down, then lying a while.
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.age += dt;
      if (p.age > 120 || Math.abs(p.tumble.x - px) > 260 || Math.abs(p.tumble.y - py) > 260) { this.drop(p); continue; }
      if (p.resting) continue;
      p.resting = p.tumble.step(dt, (x, y, ref) => this.terrain.heightAt(x, y, ref), (q, r, z) => this.walls.resolveCircle(q, r, z, true), 0.3);
      if (p.resting && Math.abs(v3.copy(p.thin).applyQuaternion(p.tumble.q).y) < 0.8) {
        // Balanced on its edge: a thin panel doesn't stay so; over it goes, about its length.
        p.tumble.w.copy(w3.set(0, 0, 1).applyQuaternion(p.tumble.q)).multiplyScalar(v3.y >= 0 ? 1.6 : -1.6);
        p.tumble.still = 0;
        p.resting = false;
      }
      p.tumble.place(p.group);
    }
  }

  /** Whether a car still smokes (main.ts): not once a wreck has smouldered out. */
  static smokes(v: Vehicle): boolean {
    const w = v.wreck;
    return !w || !w.blown || w.since < SMOULDER;
  }

  /** The loose panels of v swing as it speeds up, slows and turns (and the wind takes them at speed); they come off. */
  private swing(v: Vehicle, w: Wreck, ax: number, ay: number, speed: number, dt: number): void {
    const s = carShape(v.model);
    // Its acceleration in its own frame: forward and to its left (the panels feel the opposite).
    const fx = Math.sin(v.heading), fy = -Math.cos(v.heading), lx = Math.cos(v.heading), ly = Math.sin(v.heading);
    // (A knock is a jolt that comes once; what swings them is the steady pull.)
    const af = THREE.MathUtils.clamp(ax * fx + ay * fy, -25, 25), al = THREE.MathUtils.clamp(ax * lx + ay * ly, -25, 25);
    for (let k = w.hinges.length - 1; k >= 0; k--) {
      const h = w.hinges[k];
      h.since += dt;
      if (h.held) continue;
      let alpha: number, most: number;
      if (h.bit === BOOT) {
        // Its latch gone, the gas struts push it up; it bounces on them as the car brakes and pulls away,
        // and the wind at speed pushes it back down.
        alpha = 16 * (1.0 - h.angle) + 0.9 * af - 0.025 * speed * speed * Math.sin(h.angle);
        most = 1.3;
      } else if (h.bit === BONNET) {
        // Gravity holds it down; the air rushing under its edge lifts it at speed.
        alpha = (3 / (2 * h.len)) * (-GRAVITY * Math.cos(h.angle) - af * Math.sin(h.angle)) + 0.09 * speed * speed * (0.5 + Math.sin(h.angle)) * Math.cos(h.angle);
        most = 1.05;
      } else {
        // Out from the side as the car turns away from it or brakes; the wind blows it shut.
        const out = -h.side * al, fwd = -af;
        alpha = (3 / (2 * h.len)) * (out * Math.cos(h.angle) + fwd * Math.sin(h.angle)) - 0.02 * speed * speed * Math.sin(h.angle);
        // Its hinges bent and its latch gone, it hangs ajar.
        alpha += 2 * (DOOR_AJAR - h.angle);
        most = 1.15;
      }
      h.rate = (h.rate + alpha * dt) * Math.exp(-dt * 1.2);
      h.angle += h.rate * dt;
      // Shut as far as it goes: a door all the way; a bonnet onto its bent catch, which holds it up off its seat.
      const least = h.bit === BONNET ? BONNET_AJAR : h.bit === BOOT ? 0.2 : 0;
      if (h.angle < least) { h.angle = least; h.rate = h.rate < 0 ? -h.rate * 0.25 : h.rate; }
      if (h.angle > most) {
        // Against its stop: it bangs, and may come away.
        if (h.rate > 6 && rnd() < 0.3) { this.detach(v, h, h.side * 1.5, 1); continue; }
        h.angle = most;
        h.rate = -h.rate * 0.3;
      }
      // At speed the wind tears off what flaps open.
      if (speed > (h.bit === BONNET ? 22 : 13) && h.angle > (h.bit === BONNET ? 0.8 : 0.45) && rnd() < dt * 0.6) { this.detach(v, h, h.side * 2, 2); continue; }
      this.pose(h, s);
    }
  }

  /** Sparks off the rims of burst tyres, rolling fast. */
  private rims(v: Vehicle, w: Wreck, speed: number, dt: number): void {
    if (speed < 7) return;
    w.sparks += dt * (speed - 5) * 5;
    if (w.sparks < 1) return;
    const n = Math.floor(w.sparks);
    w.sparks -= n;
    const spots = wheelSpots(v.type, v.model);
    for (let i = 0; i < spots.length && i < 4; i++) {
      if (!(w.tyres & (1 << i))) continue;
      const p = this.world(v, spots[i].x, 0.04, spots[i].z);
      this.flames.sparks(p.x, -p.z, p.y, -w.lvx * 0.3, -w.lvy * 0.3, 0.6, n, 3, v.z + 0.02);
    }
  }
}

