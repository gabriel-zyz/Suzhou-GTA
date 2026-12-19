import * as THREE from 'three';
import type { WorldData } from './types';
import type { Terrain } from './terrain';
import { Amenity } from './amenities';
import { RAIN } from './weather';
import { FX_ON } from './waterFx';
import { BODY } from '../people/body';
import { CHARACTERS, isMinor } from '../people/characters';
import { DRIVING_CAB, LONERS, randomLook, type FigureBatch, type Look, type Pose } from '../people/figures';

// 观前街's people on its benches (ISSUES B232; 一级清单 12「有人坐在长凳上」): the street's benches (amenities.ts
// Amenity.Bench) seat one or two shoppers by day, fewer early and late, almost none at night. Who sits where is rolled
// by bench and by forty-minute spell, and changes only while the bench is out of sight (no one pops on or off in view).

/** Seat top (amenities.ts: slats at 0.455, 0.035 thick) and where the hips sit back from the bench's middle (m). */
const SEAT = 0.4725, HIP_BACK = -0.05;
/** A bench is re-rolled only when the eye is this far off (m); its sitters drawn within this (m). */
const REROLL = 45, DRAW = 120;
/** A new spell every this many game minutes. */
const SPELL = 40;

/** Hands on the thighs: upper arms hanging, forearms down onto the lap (B233 blind look: not held out level). */
const HANDS: Pose = { ...DRIVING_CAB, armL: -0.15, armR: -0.15, elbowL: -0.8, elbowR: -0.8, head: 0.1 };
const LEANING: Pose = { ...DRIVING_CAB, legL: -1.35, legR: -1.6, kneeL: 1.0, kneeR: 1.4, armL: -0.15, armR: -0.2, elbowL: -0.5, elbowR: -0.6, head: -0.05, tilt: -0.2 };
/**
 * Most of them are on their phones (用户 12-08, B242): the phone in the right hand before the chest (figures.ts phone
 * prop, Look.phone), the forearm raised, head bowed over it, the left hand on the thigh, leaning in a little.
 */
const ON_PHONE: Pose = { ...HANDS, armR: -0.45, elbowR: -1.75, head: 0.5, tilt: 0.12 };
/** Of the sitters, the share on their phones; the rest sit with their hands on their thighs or leaning back. */
const PHONE_SHARE = 0.8;
const POSES = [HANDS, LEANING];
/**
 * Standing before an altar or a burner, palms together before the chest, bowing now and then (玄妙观, B243): legs
 * straight, the forearms raised and brought in, the head a little down. `tilt` is moved in frame() for the bows.
 */
const PRAYING: Pose = { ...DRIVING_CAB, legL: 0, legR: 0, kneeL: 0, kneeR: 0, armL: -0.5, armR: -0.5, elbowL: -1.95, elbowR: -1.95, head: 0.25, tilt: 0.05 };
/** A place where a few stand side by side, and who stands there this spell. */
interface Standers { x: number; y: number; z: number; face: number; n: number; spell: number; people: { look: Look; dx: number; sway: number }[] }

/** How likely a bench is taken at this hour of the day. */
function busy(minutes: number): number {
  const h = minutes / 60;
  if (h < 7 || h >= 22.5) return 0.04;
  if (h < 9) return 0.3;
  if (h < 21) return 0.75;
  return 0.4;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sitter { look: Look; pose: Pose; x: number; yaw: number; sway: number }
/** `face`: the way the sitters look (map radians); 平江路's sit with their backs to the river. */
interface Bench { x: number; y: number; z: number; face: number; spell: number; sitters: Sitter[]; len?: number; rain?: boolean }

export class GuanqianSitters {
  private readonly benches: Bench[] = [];
  private readonly standers: Standers[] = [];
  private readonly ahead = new THREE.Vector3();
  private readonly base = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly pose: Pose = { ...HANDS };

  constructor(world: WorldData, terrain: Terrain) {
    const gq = world.names.indexOf('观前街');
    const roads = world.roads.filter((r) => gq >= 0 && r.n === gq);
    const near = (x: number, y: number) => roads.some((r) => {
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
        if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < r.w / 2 + 1) return true;
      }
      return false;
    });
    const a = world.amenities ?? [];
    for (let i = 0; i + 4 < a.length; i += 5) {
      if (a[i + 3] !== Amenity.Bench || !near(a[i], a[i + 1])) continue;
      this.benches.push({ x: a[i], y: a[i + 1], z: terrain.heightAt(a[i], a[i + 1], 0), face: a[i + 2], spell: -1, sitters: [] });
    }
  }

  get count(): number {
    return this.benches.length;
  }

  /**
   * 平江路's stone benches along the water (一级清单第 16 项「有人坐在河边条石上」, B237): about two in five of them, by
   * place, seat people the same way, with their backs to the river and their feet on the street side (用户 12-08: facing
   * the water, legs over the drop, is dangerous; B242). `top` is the seat's map height; a spot's `face` is toward the water.
   */
  addPingjiang(spots: readonly { x: number; y: number; face: number; len: number }[], top: number): void {
    this.addSeats(spots.map((s) => ({ ...s, z: top })));
  }

  /** The same for seats each at its own height `z` (玄妙观's rings round its trees, B243); `face` is the way their backs turn. */
  addSeats(spots: readonly { x: number; y: number; face: number; len: number; z: number }[]): void {
    const kept: { x: number; y: number }[] = [];
    for (const s of spots) {
      const h = Math.sin(Math.round(s.x * 2) * 12.9898 + Math.round(s.y * 2) * 78.233) * 43758.5453;
      if (h - Math.floor(h) > 0.4) continue;
      // (Not on the bench end to end with one already sat on: a sitter at each touching end sat shoulder to shoulder and
      // one's hat brim went through the other's head, b237 pj-mid; ISSUES B238.)
      if (kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < s.len / 2 + 1.4)) continue;
      kept.push(s);
      this.benches.push({ x: s.x, y: s.y, z: s.z - SEAT, face: s.face + Math.PI, spell: -1, sitters: [], len: s.len });
    }
  }

  /** Places where up to `n` people stand side by side facing `face` (map radians), as busy as the benches. */
  addStanders(spots: readonly { x: number; y: number; z: number; face: number; n: number }[]): void {
    for (const s of spots) this.standers.push({ ...s, spell: -1, people: [] });
  }

  private rollStanders(s: Standers, spell: number, minutes: number): void {
    s.spell = spell;
    const rng = mulberry(Math.floor(s.x * 61.3) * 7919 + Math.floor(s.y * 29.1) * 131 + spell * 9973);
    s.people = [];
    if (rng() >= busy(minutes)) return;
    const n = 1 + Math.floor(rng() * s.n);
    for (let k = 0; k < n; k++) {
      let look = randomLook(rng);
      for (let j = 0; j < 6; j++) {
        const ch = CHARACTERS[look.type];
        if (ch && !LONERS.has(ch.id) && !isMinor(ch)) break;
        look = randomLook(rng);
      }
      s.people.push({ look, dx: (k - (n - 1) / 2) * 0.75 + (rng() - 0.5) * 0.12, sway: rng() * 6.28 });
    }
  }

  private roll(b: Bench, spell: number, minutes: number, rain: boolean): void {
    b.spell = spell;
    b.rain = rain;
    const rng = mulberry(Math.floor(b.x * 73.1) * 9973 + Math.floor(b.y * 37.7) * 131 + spell * 7919);
    b.sitters = [];
    // (B271 ⑪: no one sits on an open bench in the rain; all these are out in the open, 平江路's stones by the water,
    // 观前街's benches, 玄妙观's tree rings. Who was sitting when it began gets up while the bench is out of sight.)
    if (rain) return;
    if (rng() >= busy(minutes)) return;
    const two = rng() < 0.4 && (b.len === undefined || b.len >= 2);
    // (Clear of the arm rests at ±0.8 m: a body is some 0.3 m to its elbow, B233 blind look. On 平江路's longer stone
    // benches two sit further apart, a wide hat's brim clear of the other's head: B238.)
    const gap = b.len !== undefined ? Math.min(0.62, b.len / 2 - 0.35) : 0.42;
    const spots = two ? [-gap + (rng() - 0.5) * 0.06, gap + (rng() - 0.5) * 0.06] : [(rng() - 0.5) * Math.min(0.5, (b.len ?? 1.5) - 0.9)];
    for (const x of spots) {
      let look = randomLook(rng);
      for (let k = 0; k < 6; k++) {
        const ch = CHARACTERS[look.type];
        if (ch && !LONERS.has(ch.id) && !isMinor(ch)) break;
        look = randomLook(rng);
      }
      const phone = rng() < PHONE_SHARE;
      b.sitters.push({ look: { ...look, phone }, pose: phone ? ON_PHONE : POSES[Math.floor(rng() * POSES.length)], x, yaw: (rng() - 0.5) * 0.4, sway: rng() * 6.28 });
    }
  }

  /**
   * `view` (B271 ⑪): with it a bench behind the camera counts as out of sight too, not only one REROLL off, so the
   * benches round the player empty soon after the rain begins once they look away.
   */
  frame(eye: THREE.Vector3, minutes: number, t: number, figures: FigureBatch, view?: THREE.Camera): void {
    const spell = Math.floor(minutes / SPELL);
    const rain = FX_ON.rainSit && RAIN.value > 0.05;
    if (view) view.getWorldDirection(this.ahead);
    for (const b of this.benches) {
      const d = Math.hypot(b.x - eye.x, -b.y - eye.z);
      const behind = !!view && d > 6 && (this.ahead.x * (b.x - eye.x) + this.ahead.z * (-b.y - eye.z)) < 0;
      // (Behind the camera counts only when the rain has come or gone; the spells change as they always did.)
      const turned = (b.rain ?? false) !== rain;
      if (b.spell < 0 || (b.spell !== spell && d > REROLL) || (turned && (d > REROLL || behind))) this.roll(b, spell, minutes, rain);
      if (d > DRAW || !b.sitters.length) continue;
      this.base.makeRotationY(Math.PI / 2 + b.face).setPosition(b.x, b.z, -b.y);
      for (const s of b.sitters) {
        Object.assign(this.pose, s.pose);
        this.pose.head = s.pose.head + Math.sin(t * 0.4 + s.sway) * 0.04;
        this.local.makeTranslation(s.x, SEAT - BODY.hipY + 0.02, HIP_BACK).multiply(this.turn.makeRotationY(s.yaw));
        figures.add(this.local.premultiply(this.base), s.look, this.pose);
      }
    }
    for (const s of this.standers) {
      const d = Math.hypot(s.x - eye.x, -s.y - eye.z);
      if (s.spell < 0 || (s.spell !== spell && d > REROLL)) this.rollStanders(s, spell, minutes);
      if (d > DRAW || !s.people.length) continue;
      this.base.makeRotationY(Math.PI / 2 + s.face).setPosition(s.x, s.z, -s.y);
      for (const p of s.people) {
        Object.assign(this.pose, PRAYING);
        // (A slow bow every so often: deep at the bottom, quick to come up.)
        const c = Math.max(0, Math.sin(t * 0.5 + p.sway));
        this.pose.tilt = PRAYING.tilt + c * c * c * 0.55;
        this.pose.head = PRAYING.head + c * 0.2;
        this.local.makeTranslation(p.dx, 0, 0);
        figures.add(this.local.premultiply(this.base), p.look, this.pose);
      }
    }
  }
}

// 观前街's crowd (ISSUES B233; 一级清单第 12 项「人流」, judges B232: the west and middle stretches thin, five to ten people
// in a hundred metres; the photos have it packed): with the player within 40 m of the street, more people about (fading out
// by 80 m), and the street itself takes more of where new walkers start. Elsewhere the crowd is as it was.

/** At most this many times the usual number about; the street's share of new walkers this many times its weight. */
const GQ_MORE = 1.7, GQ_SHARE = 2.2;

export function guanqianBusy(world: WorldData): { near: (x: number, y: number) => number; street: (name: number) => number } {
  const gq = world.names.indexOf('观前街');
  const roads = world.roads.filter((r) => gq >= 0 && r.n === gq);
  const dist = (x: number, y: number) => {
    let best = Infinity;
    for (const r of roads) for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
  };
  return {
    near: (x, y) => { const d = dist(x, y); return d <= 40 ? GQ_MORE : d >= 80 ? 1 : 1 + ((GQ_MORE - 1) * (80 - d)) / 40; },
    street: (name) => (name === gq && gq >= 0 ? GQ_SHARE : 1),
  };
}
