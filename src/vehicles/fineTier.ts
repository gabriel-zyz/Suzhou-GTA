import * as THREE from 'three';
import { quality } from '../quality';
import { CARS, adoptFine, carGeometry, carLayout, fineReady, hasFine, rimOf } from './cars';
import type { FineAnswer, PackedGeometry } from './fineWorker';
import { CENTRE_TOP, MAX_DENTS, VehicleType, brakeGeometry, centreStandPart, rimGeometryFine, vehicleGlassMaterial, vehicleMaterial } from './models';
import { VNEAR, merge } from './parts';
import { cycleGeometry, cycleWheel } from './cycles';
import { ebikeModel } from './ebikeModel';

// The fine tier (ISSUES V49, the user 11-27: "载具做到像参考视频里那样精细"). The one or two cars and the one or two
// two-wheelers nearest the camera are drawn from a much finer body (cars.ts CarGeometry.fine: some 20 000 triangles
// where the ordinary one has 4 500; wheels of 4 000; the scooter from public/models/ebike.glb), everything else as it
// was. A vehicle is offered each frame by whoever draws it (traffic.ts its agents, fleet.ts the parked ones and the ones
// standing loose), the nearest few are chosen here, and next frame their owners draw them fine: a loose vehicle by
// changing its meshes' geometry, one in an instanced or batched mesh by leaving it out and drawing a FineCar in its
// place. Both bodies come out of one generator on the same outline, so the change is no jump.
//
// Only on the high tier, and not with ?vnear=0.

/** In at `enter` m from the camera, out again at `leave`; so many at a time. */
export const FINE_TIER = { enter: 13, leave: 16, cars: 2, cycles: 2 };

export type FineKind = 'car' | 'cycle';

class Picker {
  private offers: Record<FineKind, { key: object; d: number }[]> = { car: [], cycle: [] };
  private chosen: Record<FineKind, Set<object>> = { car: new Set(), cycle: new Set() };

  /** Whether anything is drawn fine at all. */
  get on(): boolean {
    return VNEAR && quality.tier === 'high';
  }

  /** Offers `key` (a vehicle `d` m from the camera) for this frame's choice; `first`: the player's own, before any other. */
  offer(kind: FineKind, key: object, d: number, first = false): void {
    if (!this.on) return;
    if (first) d = -1;
    else if (d > (this.chosen[kind].has(key) ? FINE_TIER.leave : FINE_TIER.enter)) return;
    this.offers[kind].push({ key, d });
  }

  /** Chooses among what was offered since the last time (once a frame). */
  settle(): void {
    for (const kind of ['car', 'cycle'] as const) {
      const list = this.offers[kind].sort((a, b) => a.d - b.d);
      const next = new Set<object>();
      for (const o of list) { if (next.size >= (kind === 'car' ? FINE_TIER.cars : FINE_TIER.cycles)) break; next.add(o.key); }
      this.chosen[kind] = next;
      this.offers[kind] = [];
    }
  }

  /** Chosen last time round: draw it fine. */
  has(kind: FineKind, key: object): boolean {
    return this.chosen[kind].has(key);
  }

  /** How many are drawn fine now (the checks). */
  count(kind: FineKind): number {
    return this.chosen[kind].size;
  }
}

/** The one choice of which vehicles are drawn fine. */
export const fineTier = new Picker();

/** The fine body and glass of a car of `model`, or null: this kind has none (a three-wheeler). */
export function fineCar(model: number): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } | null {
  return hasFine(model) ? carGeometry(model).fine : null;
}

const spinBack = new THREE.Matrix4();

/** A fine wheel's brake under wheel matrix `wheel` (suspension.ts wheelMatrix: turned by `spin`): the same, not turned. */
export function brakeMatrix(out: THREE.Matrix4, wheel: THREE.Matrix4, spin: number): THREE.Matrix4 {
  return out.multiplyMatrices(wheel, spinBack.makeRotationX(-spin));
}

/**
 * A car drawn fine in place of one in an instanced or batched mesh (traffic's, the parked ones): its body, glass,
 * four wheels and their brakes as meshes of their own, with the material a loose car has (the same shader: paint,
 * wear, plates, lamps, dents by the same numbers).
 */
export class FineCar {
  readonly group = new THREE.Group();
  readonly lamps = new THREE.Vector4(0, 0, 0, -1);
  readonly dents = Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0));
  private readonly traits = { value: 0 };
  private readonly material = vehicleMaterial(new THREE.Color(1, 1, 1), { lamps: this.lamps, dents: this.dents, traits: this.traits });
  private readonly glassMaterial = vehicleGlassMaterial({ dents: this.dents, traits: this.traits });
  private readonly body = new THREE.Mesh(undefined, this.material);
  private readonly glass = new THREE.Mesh(undefined, this.glassMaterial);
  private readonly wheels: THREE.Mesh[] = [];
  private readonly brakes: THREE.Mesh[] = [];
  private model = -1;
  /** What it stands in for this frame (null: nothing, hidden). */
  owner: object | null = null;

  constructor() {
    this.group.name = 'fine-car';
    this.body.castShadow = this.body.receiveShadow = true;
    this.glass.renderOrder = 1;
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(undefined, this.material), b = new THREE.Mesh(undefined, this.material);
      w.castShadow = true;
      this.wheels.push(w);
      this.brakes.push(b);
    }
    for (const m of [this.body, this.glass, ...this.wheels, ...this.brakes]) { m.matrixAutoUpdate = false; this.group.add(m); }
    this.group.visible = false;
  }

  /** Dressed as a car of `model` in `color` with its `traits`; false: this kind has no fine body. */
  dress(model: number, color: THREE.Color, traits: number): boolean {
    if (model !== this.model) {
      const g = fineCar(model);
      if (!g) return false;
      this.model = model;
      this.body.geometry = g.body;
      this.glass.geometry = g.glass;
      this.glass.visible = g.glass.getAttribute('position').count > 0;
      const rim = rimOf(model), wheel = rimGeometryFine(rim), brake = brakeGeometry(rim), n = carLayout(model).spots.length;
      this.wheels.forEach((w, i) => { w.geometry = wheel; w.visible = i < n; });
      this.brakes.forEach((b, i) => { if (brake) b.geometry = brake; b.visible = !!brake && i < n; });
    }
    (this.material.userData.paint as { value: THREE.Color }).value.copy(color);
    this.traits.value = traits;
    return true;
  }

  /** Where its body is and each wheel (world matrices; the wheels turned by `spin`), and shown. */
  place(body: THREE.Matrix4, wheels: THREE.Matrix4[], spin: number): void {
    this.body.matrix.copy(body);
    this.glass.matrix.copy(body);
    for (let i = 0; i < this.wheels.length && i < wheels.length; i++) {
      this.wheels[i].matrix.copy(wheels[i]);
      brakeMatrix(this.brakes[i].matrix, wheels[i], spin);
    }
    for (const m of this.group.children) m.matrixWorldNeedsUpdate = true;
    this.group.visible = true;
  }

  hide(): void {
    this.owner = null;
    this.group.visible = false;
  }
}

// ---------- the two-wheelers ----------

/** A scooter's fine geometries: the body with its centre stand up (ridden) or down (parked) or without (a loose one's stand is a part of its own). */
interface FineScooter { bare: THREE.BufferGeometry; ridden: THREE.BufferGeometry; parked: THREE.BufferGeometry; steer: THREE.BufferGeometry; wheelF: THREE.BufferGeometry; wheelR: THREE.BufferGeometry; box: THREE.BufferGeometry }
let scooter: FineScooter | null = null;

/** The fine scooter and delivery box, once ebike.glb is read (null till then, or without it). */
export function fineScooter(): FineScooter | null {
  const m = ebikeModel();
  if (!m) return null;
  return (scooter ??= {
    bare: m.body, steer: m.steer, wheelF: m.wheelF, wheelR: m.wheelR, box: m.box,
    ridden: merge([m.body, centreStandPart(CENTRE_TOP.low, 'up')]),
    parked: merge([m.body, centreStandPart(CENTRE_TOP.low, 'down')]),
  });
}

/**
 * What of a two-wheeler can be drawn fine: `full` the step-through scooter (the first kind of e-bike: the model is
 * built on its numbers), body, wheels and box; `box` any other e-bike carrying a delivery box, its box alone; null
 * nothing (the bicycles, a scooter of another kind with no box).
 */
export function fineCycleKind(type: VehicleType, variant: number, delivery: boolean): 'full' | 'box' | null {
  if (type !== VehicleType.Ebike || !fineScooter()) return null;
  return !variant ? 'full' : delivery ? 'box' : null;
}

/** A two-wheeler drawn fine in place of one in an instanced or batched mesh (traffic's riders, the parked ones), as FineCar is for a car. */
export class FineCycle {
  readonly group = new THREE.Group();
  readonly lamps = new THREE.Vector4(0, 0, 0, -1);
  private readonly material = vehicleMaterial(new THREE.Color(1, 1, 1), { lamps: this.lamps });
  private readonly boxMaterial = vehicleMaterial(new THREE.Color(1, 1, 1));
  private readonly body = new THREE.Mesh(undefined, this.material);
  private readonly steer = new THREE.Mesh(undefined, this.material);
  private readonly wheels = [new THREE.Mesh(undefined, this.material), new THREE.Mesh(undefined, this.material)];
  private readonly box = new THREE.Mesh(undefined, this.boxMaterial);
  private key = '';
  owner: object | null = null;

  constructor() {
    this.group.name = 'fine-cycle';
    for (const m of [this.body, this.steer, ...this.wheels, this.box]) { m.matrixAutoUpdate = false; m.castShadow = true; this.group.add(m); }
    this.body.receiveShadow = true;
    this.group.visible = false;
  }

  /**
   * Dressed as an e-bike of `variant` in `color`: `full` the fine scooter (ridden: its stand up; parked: down), else
   * its ordinary body with (parked) or without its wheels; a delivery box in `boxColor` on it, or none.
   */
  dress(full: boolean, variant: number, color: THREE.Color, parked: boolean, boxColor: THREE.Color | null): boolean {
    const s = fineScooter();
    if (!s) return false;
    const key = `${full}|${variant}|${parked}`;
    if (key !== this.key) {
      this.key = key;
      this.body.geometry = full ? (parked ? s.parked : s.ridden) : cycleGeometry(VehicleType.Ebike, variant, parked);
      this.steer.geometry = s.steer;
      this.steer.visible = full;
      this.wheels[0].geometry = full ? s.wheelF : cycleWheel(VehicleType.Ebike, variant);
      this.wheels[1].geometry = full ? s.wheelR : cycleWheel(VehicleType.Ebike, variant);
      for (const w of this.wheels) w.visible = full || !parked;
      this.box.geometry = s.box;
    }
    (this.material.userData.paint as { value: THREE.Color }).value.copy(color);
    this.box.visible = !!boxColor;
    if (boxColor) (this.boxMaterial.userData.paint as { value: THREE.Color }).value.copy(boxColor);
    return true;
  }

  /** Where its body is, its two wheels (front first, turned by `spin`) and its box (world matrices), and shown. */
  place(body: THREE.Matrix4, wheels: THREE.Matrix4[], spin: number, box: THREE.Matrix4 | null): void {
    this.body.matrix.copy(body);
    for (let i = 0; i < 2; i++) this.wheels[i].matrix.copy(wheels[i]);
    brakeMatrix(this.steer.matrix, wheels[0], spin);
    if (box) this.box.matrix.copy(box);
    for (const m of this.group.children) m.matrixWorldNeedsUpdate = true;
    this.group.visible = true;
  }

  hide(): void {
    this.owner = null;
    this.group.visible = false;
  }
}

// (For the checks and the shot scripts: which are drawn fine now.)
if (import.meta.env.DEV) (globalThis as { __fine?: unknown }).__fine = fineTier;

/** The kinds of car that have a fine body, the commonest first. */
const byCommonness = (): number[] => CARS.map((c, model) => ({ model, weight: c.traffic + c.parked })).filter((c) => hasFine(c.model)).sort((a, b) => b.weight - a.weight).map((c) => c.model);

/** How many kinds are built while the game loads (warmFine); the rest after (warmStep). */
const WARM_FIRST = 6;

/**
 * Builds the fine bodies of the commonest kinds of car ahead of time (some 80 ms each; traffic.ts, while the game
 * loads), so the first cars the player walks up to change without a hitch; the rest are built off the main thread once
 * the game runs (warmStep), and any still missing when first wanted.
 */
export function warmFine(n = WARM_FIRST): void {
  if (!fineTier.on) return;
  for (const model of byCommonness().slice(0, n)) { fineCar(model); rimGeometryFine(rimOf(model)); }
}

/** After the game starts, so long before the rest are begun; then one kind of wheel every so long (s). */
const WARM = { after: 4, every: 0.75 };
let warmWork: (() => void)[] | null = null;
let warmClock = -WARM.after;
/** For measuring (window.__fineWarm in a dev build): what each kind of wheel took here (ms), how many bodies the worker has sent, how many it still owes. */
const warmTook: number[] = [];
let warmGot = 0, warmOwed = 0;

const unpack = (p: PackedGeometry): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  for (const a of p.attributes) g.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
  if (p.index) g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
};

/**
 * The fine bodies not built while loading (22 of the 28 kinds), built now the game runs (fleet.ts, every frame with
 * its `dt`), so that none is left to be built in the frame the player walks up to one: that frame took 100–500 ms.
 * The bodies are built in a worker (fineWorker.ts), the commonest first, and taken as their kinds' own as they come
 * back (cars.ts adoptFine: making geometries of the arrays is under a millisecond); a kind wanted before its body
 * is back is built here as before, and the worker's thrown away. The wheels (models.ts, which needs the page) are
 * built here, one kind every WARM.every seconds. Nothing is added to the loading. Only where anything is drawn fine;
 * without workers, or if the worker fails, the bodies are built when first wanted, as they were.
 */
export function warmStep(dt: number): void {
  if (!fineTier.on || (warmWork && !warmWork.length)) return;
  warmClock += Math.min(dt, 0.1);
  if (warmClock < 0) return;
  if (!warmWork) {
    const rest = byCommonness().slice(WARM_FIRST).filter((model) => !fineReady(model));
    warmWork = [...new Set(byCommonness().map(rimOf))].map((rim) => () => { rimGeometryFine(rim); brakeGeometry(rim); });
    try {
      const worker = new Worker(new URL('./fineWorker.ts', import.meta.url), { type: 'module' });
      warmOwed = rest.length;
      worker.onmessage = (e: MessageEvent<FineAnswer>) => {
        const { model, body, glass } = e.data;
        if (body && glass) adoptFine(model, { body: unpack(body), glass: unpack(glass) });
        warmGot++;
        if (--warmOwed <= 0) worker.terminate();
      };
      worker.onerror = (e) => { console.warn('fine bodies are not built ahead (the worker failed); each is built when first wanted', e.message); warmOwed = 0; worker.terminate(); };
      for (const model of rest) worker.postMessage(model);
    } catch (e) {
      console.warn('fine bodies are not built ahead (no worker); each is built when first wanted', e);
    }
  }
  if (warmClock < WARM.every) return;
  warmClock = 0;
  const t0 = performance.now();
  warmWork.shift()!();
  warmTook.push(Math.round(performance.now() - t0));
}
if (import.meta.env.DEV) (globalThis as { __fineWarm?: unknown }).__fineWarm = { took: warmTook, left: () => warmWork?.length ?? -1, got: () => warmGot, owed: () => warmOwed };
