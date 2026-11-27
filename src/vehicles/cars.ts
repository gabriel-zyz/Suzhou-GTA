import * as THREE from 'three';
import {
  AMBER, BODY, DARK, DRL, GLASS, KIND, LIGHT, PLATE_EDGE, RUBBER, TAIL, TRIM,
  BIKE as BIKE_NUMBERS, beam, box, indexed, merge, part, plateFace,
} from './parts';
import { PLATE_STYLE, plateCode, signCode, type Sign } from './plates';
import { carShell, lidLines, sideSign, type Rim } from './shell';
import { carveLids } from './panels';
import { PROP, packTraits } from './traits';

// The cars (ISSUES V10): saloons, hatchbacks, SUVs, MPVs, the round little two-door electric cars,
// taxis, vans and the small city delivery trucks, after the models in docs/art-style.html (B23,
// B24), all at 95% of their real size (the old town's streets are narrow).
//
// Every body comes out of one generator (shell.ts), the way taipei-rush.app builds its cars: a side
// profile with the wheel arches cut out of it, made solid across the width by a rule that rounds it
// off: the glasshouse leans in, the ends close in and their corners round off in plan, the roof and
// bonnet crown, the edges roll over. The windows are real openings with glass in them, and the cabin
// behind them has seats, a dashboard and a steering wheel, so the driver can be seen through the
// windscreen and the side windows. V21 adds the newer kinds, the grand cars and the duty vehicles,
// and the details each wears (CarDef's look: light bars, closed noses, flush handles, glass roofs,
// rims), and how each one drives (`drive`).

/** Every car is this much of its real size. */
export const CAR_SCALE = 0.95;

/** A point of a profile: z, y, and (optionally) the most its corner is rounded by (m; 0 sharp). */
type P = [z: number, y: number] | [z: number, y: number, r: number];
type P2 = [z: number, y: number];

/** A kind of car, in metres at its real size, the nose along +z. */
export interface CarDef {
  id: string;
  name: string;
  len: number;
  wid: number;
  h: number;
  /** Wheel radius, and the axles' z (front first). */
  wr: number;
  wheels: number[];
  /** Height of the window line. */
  belt: number;
  /** The side silhouette, from the bottom of the tail up and over to the bottom of the nose. */
  profile: P[];
  /** The glasshouse: tail at the belt, top of the rear window, top of the windscreen, nose at the belt. */
  glass: [P2, P2, P2, P2];
  /** B (and C) pillars between the side windows. */
  pillars: number[];
  /** Door shut lines down the sides. */
  doors: number[];
  tumble: number;
  taper: number;
  crown?: number;
  corner?: number;
  /** Headlamps: a modern slit, round, square, the old plain rectangles, slim ones up top with the lamps down in the bumper (`split`), or a grand car's (`lux`). */
  lamps?: 'slit' | 'round' | 'square' | 'old' | 'split' | 'lux';
  lampY?: number;
  tailY?: number;
  plateY?: number;
  rearPlateY?: number;
  bumperY?: number;
  grille?: boolean;
  /** A rear window (a truck's cab has none). */
  rearGlass?: boolean;
  /** Below this height the body is `lower` rather than the paint (a taxi's silver skirt). */
  lower?: string;
  lowerY?: number;
  mirrorZ?: number;
  /** Paint colours this kind comes in, and the share of new-energy cars (green plates, no exhaust). */
  colors: string[];
  green: number;
  /** Sat up in a cab (figures.ts DRIVING_CAB) rather than down in a car. */
  cab?: boolean;
  /** How often it turns up in traffic and parked at the kerb (relative). */
  traffic: number;
  parked: number;
  extra?: 'taxi' | 'rails' | 'truck' | 'robo';
  /**
   * Where it goes in traffic: with the cars (the default), in the non-motor lane with the e-bikes
   * (`cycle`: the three-wheelers, the old folks' runabouts), or only down the pedestrian streets
   * (`walk`: the sightseeing carts).
   */
  lane?: 'cycle' | 'walk';
  /** Flat out (m/s) when the player drives it, and how hard it pulls away (m/s²). */
  top?: number;
  accel?: number;
  /** No number plate (the old folks' runabouts have none). */
  plate?: false;
  /** The driver's hip this high (m), where the profile would put it wrong (the sightseeing cart's low seat in a tall body). */
  hipY?: number;
  /** A band of colour down each side, from the tail (its top and bottom) to the nose; or several. */
  stripe?: Stripe;
  stripes?: Stripe[];
  /** Words painted on each side (plates.ts SIGNS): centred at (z, y), w × h. */
  signs?: { sign: Sign; z: number; y: number; w: number; h: number }[];
  /** A word on the bonnet, read from in front (a police car's POLICE, an ambulance's AMBULANCE). */
  bonnetSign?: Sign;
  /** A word over the windscreen, on the face of the roof's front (centred at z, y; the face leaning back `tilt` rad): an ambulance's 江苏 120急救. */
  capSign?: { sign: Sign; z: number; y: number; w: number; h: number; tilt: number };
  /** The light bar's colour at its left end (the right end is blue): red, or blue on an ambulance. */
  beaconLeft?: string;
  /** Side windows only over these stretches (z from, to; an ambulance's), and none higher than winTop. */
  windows?: [number, number][];
  winTop?: number;
  /** The grille right up the nose (the grand MPVs). */
  bigGrille?: boolean;
  /** Its window film always this (traits.ts), not drawn. */
  tint?: number;
  /** A cab-over (extra 'truck'): where its cab sits (z), the rear axle, its half length and width, how tall it is behind the cab, and what's behind it. */
  truck?: TruckSpec;
  /**
   * Built by hand rather than by the generator: the three-wheelers, ridden astride (figures.ts
   * RIDING) with a single wheel in front: `express` a closed box behind, `cargo` an open bed.
   */
  trike?: 'express' | 'cargo' | 'clean' | 'pedicab';
  /** Only about the sights (a tourist pedicab). */
  scenic?: boolean;

  // ---------- the look (ISSUES V21) ----------
  /** How much a corner of the profile is rounded unless it says (m). */
  round?: number;
  /** The fillet where the sides roll over into the top (m), the wings' flare over the wheels (m), the shoulder crease this far under the belt (m; 0 none). */
  fillet?: number;
  flare?: number;
  crease?: number;
  /** The nose: a grille, closed (the electric cars), a grand chrome one, the old plain one, or nothing (the little round ones). */
  front?: 'grille' | 'closed' | 'chrome' | 'old' | 'none';
  /** Light bars right across the nose, the tail or both (a part any car can wear, old ones too). */
  bar?: 'front' | 'rear' | 'both';
  /** Tail lamps: blocks, slim ones (with a rear bar), or the old striped squares. */
  tails?: 'block' | 'slim' | 'old';
  /** Door handles: proud grips (the default), flush with the doors, or chrome. */
  handles?: 'plain' | 'flush' | 'chrome';
  /** The roof: painted, a panoramic glass roof, or gloss black. */
  roof?: 'paint' | 'pano' | 'black';
  /** The window surround (black, or chrome on the grand cars); the pillars in the paint rather than black. */
  trim?: 'black' | 'chrome';
  pillarsPaint?: boolean;
  /** Black plastic round the arches and along the sills (the SUVs), black mirrors. */
  cladding?: boolean;
  mirrors?: 'black';
  /** A shark's fin aerial (the default), a whip (the old ones), or none. */
  aerial?: 'fin' | 'whip' | 'none';
  /** Exhaust tips (the petrol cars): one plain pipe (default), two, or four chrome ones. */
  exhaust?: 'dual' | 'quad';
  /** A lidar hump over the windscreen. */
  lidar?: boolean;
  /** A light bar on the roof (at z, this wide): red and blue, flashing while the sirens are on. */
  beacons?: [number, number];
  /** Its plates' kind, if not blue or green by the draw (plates.ts PLATE_STYLE: police, emergency). */
  plateStyle?: number;
  /** Its wheels: the rim, and how much of the wheel's radius is rim (the rest tyre). */
  rim?: Rim;
  /** How worn the cars of this kind are (0 new .. 1 old and tired), lowest and highest. */
  age?: [number, number];
  /** How it drives (drive.ts), where not the plain car's. */
  drive?: Partial<CarHandling>;
}

/** A band of colour down a side: straight from the tail (its top and bottom) to the nose, or along a path of (z, top, bottom). */
export interface Stripe { color: string; tail?: [number, number]; nose?: [number, number]; z?: [number, number]; path?: [number, number, number][] }

/** A cab-over truck's layout (CarDef.truck). */
export interface TruckSpec { cabZ: number; rearAxle: number; hl: number; hw: number; top: number; body: 'box' | 'fire' | 'sweeper' | 'container' | 'lorry' | 'crane' }

/** The delivery truck's. */
const DELIVERY_TRUCK: TruckSpec = { cabZ: 2.1, rearAxle: -1.7, hl: 3.15, hw: 1.06, top: 3.05, body: 'box' };

/** A cab-over's layout, or null for the rest. */
export const truckOf = (S: CarDef): TruckSpec | null => (S.extra === 'truck' ? S.truck ?? DELIVERY_TRUCK : null);

/**
 * How a kind of car drives (ISSUES V21, drive.ts): its mass (a saloon 1), how hard it pulls away
 * (m/s²) and how fast it goes (m/s), how hard it brakes, its grip round a bend (m/s²), how far the
 * body rolls and pitches on its springs (per m/s²) and how soft they are (Hz), how high its weight
 * sits (m, for tipping over), how readily the back steps out (0 planted .. 1 a drifter), how fast it
 * reverses.
 */
export interface CarHandling {
  mass: number;
  accel: number;
  top: number;
  brake: number;
  corner: number;
  roll: number;
  pitch: number;
  hz: number;
  com: number;
  drift: number;
  reverse: number;
}

/** The plain saloon's handling: the rest are told against it. */
export const BASE_HANDLING: CarHandling = { mass: 1, accel: 7, top: 24, brake: 14, corner: 15, roll: 0.011, pitch: 0.007, hz: 1.5, com: 0.5, drift: 0.3, reverse: 7 };

/** A car of `model`'s handling. */
export const handlingOf = (model: number): CarHandling => ({ ...BASE_HANDLING, ...(CARS[model]?.drive ?? {}) });

/** A car of `model`'s springs (suspension.ts): its roll and pitch for each m/s², how soft (Hz), how quickly they settle. */
export const springsOf = (model: number) => {
  const H = handlingOf(model);
  return { pitch: H.pitch, roll: H.roll, hz: H.hz, damping: 0.45 };
};

/** Electric (most of its kind on green plates): all its pull from a standstill, none of a petrol engine's build-up. */
export const isElectric = (model: number): boolean => (CARS[model]?.green ?? 0) >= 0.85;

const SUV_PROFILE: P[] = [[-2.27, 0.42], [-2.31, 0.62, 0.06], [-2.31, 0.9, 0.08], [-2.27, 1.12, 0.06], [-2.18, 1.5, 0.12], [-1.98, 1.68, 0.12], [-1.2, 1.7, 0.3], [0.5, 1.69, 0.3], [1.22, 1.17, 0.06], [2.0, 1.04, 0.25], [2.27, 0.86, 0.14], [2.31, 0.58, 0.08], [2.22, 0.42]];
const SUV_GLASS: [P2, P2, P2, P2] = [[-2.22, 1.12], [-2.02, 1.6], [0.52, 1.62], [1.18, 1.16]];
/** A three-wheeler's numbers (it is built by trikeParts, not from a profile). */
const TRIKE = { len: 3.0, wid: 1.2, h: 1.65, wr: 0.27, wheels: [1.2, -0.85], belt: 1.0, profile: [] as P[], glass: [[0, 0], [0, 0], [0, 0], [0, 0]] as [P2, P2, P2, P2], pillars: [], doors: [], tumble: 0, taper: 0 };
const SEDAN_PROFILE: P[] = [[-2.3, 0.3], [-2.34, 0.45, 0.06], [-2.35, 0.66, 0.1], [-2.3, 0.86, 0.08], [-2.12, 0.955, 0.08], [-1.62, 0.985, 0.04], [-0.95, 1.38, 0.3], [0.38, 1.41, 0.26], [1.15, 1.0, 0.06], [1.95, 0.9, 0.22], [2.27, 0.77, 0.12], [2.34, 0.52, 0.1], [2.27, 0.3]];
const SEDAN_GLASS: [P2, P2, P2, P2] = [[-1.62, 0.985], [-0.95, 1.37], [0.36, 1.39], [1.12, 1.0]];
/** Popular paints of the last few years, for the newer cars: pearl white, obsidian black, nardo grey, deep space grey, deep sea blue, sage green, champagne, ruby red, haze blue, glacier silver. */
const NEW_PAINT = { pearl: '#ecebe7', obsidian: '#1c1e21', nardo: '#9aa1a6', space: '#565e66', deepBlue: '#1f3550', sage: '#7d9286', champagne: '#c8bba3', ruby: '#8e2830', haze: '#6f86a3', glacier: '#b9c1c8' };
const N = NEW_PAINT;

/** The kinds of car, in the order of their index (Vehicle.model). */
export const CARS: CarDef[] = [
  {
    id: 'sedan', name: '轿车', len: 4.64, wid: 1.78, h: 1.45, wr: 0.33, wheels: [1.35, -1.35], belt: 0.98,
    profile: SEDAN_PROFILE, glass: SEDAN_GLASS, pillars: [-0.26], doors: [-1.2, -0.26, 0.95], tumble: 0.09, taper: 0.07,
    colors: ['#f2f2f0', '#f2f2f0', '#d6d8db', '#1d1f22', '#8d9196', '#a11f24', '#2c4f8f', '#f4f3ef', N.space, N.haze], green: 0.3, traffic: 24, parked: 28,
    rim: 'five', age: [0.15, 0.8],
  },
  {
    id: 'hatch', name: '两厢车', len: 4.05, wid: 1.74, h: 1.48, wr: 0.31, wheels: [1.26, -1.3], belt: 0.98,
    profile: [[-2.0, 0.3], [-2.04, 0.5, 0.06], [-2.03, 0.8, 0.08], [-1.98, 1.0, 0.08], [-1.86, 1.2, 0.1], [-1.72, 1.42, 0.1], [-1.48, 1.48, 0.1], [0.22, 1.47, 0.26], [0.95, 1.04, 0.06], [1.7, 0.9, 0.22], [1.98, 0.72, 0.12], [2.03, 0.48, 0.08], [1.97, 0.3]],
    glass: [[-1.95, 0.98], [-1.68, 1.4], [0.2, 1.42], [0.86, 1.05]], pillars: [-0.42], doors: [-1.0, -0.42, 0.82], tumble: 0.1, taper: 0.1,
    colors: ['#b8322c', '#f2f2f0', '#2c4f8f', '#d6d8db', '#1d1f22', '#e8e2d0', N.sage], green: 0.25, traffic: 10, parked: 12,
    rim: 'twin', age: [0.2, 0.85],
  },
  {
    id: 'suv', name: 'SUV', len: 4.6, wid: 1.86, h: 1.7, wr: 0.37, wheels: [1.36, -1.4], belt: 1.12,
    profile: SUV_PROFILE,
    glass: SUV_GLASS, pillars: [-1.0, -0.12], doors: [-1.05, -0.12, 1.02], tumble: 0.1, taper: 0.07,
    lampY: 0.88, tailY: 1.1, rearPlateY: 0.78, plateY: 0.56, bumperY: 0.4,
    colors: ['#2c2f33', '#f2f2f0', '#8d9196', '#d6d8db', '#3b4a3c', '#7a1f24', N.space], green: 0.3, traffic: 18, parked: 20, extra: 'rails',
    cladding: true, rim: 'multi', flare: 0.02, age: [0.1, 0.75],
    drive: { mass: 1.3, accel: 6.5, top: 25, corner: 13, roll: 0.016, pitch: 0.009, hz: 1.35, com: 0.62, drift: 0.2 },
  },
  {
    id: 'mpv', name: 'MPV', len: 5.1, wid: 1.88, h: 1.8, wr: 0.35, wheels: [1.56, -1.6], belt: 1.13,
    profile: [[-2.52, 0.36], [-2.56, 0.6, 0.06], [-2.56, 1.0, 0.06], [-2.53, 1.3, 0.08], [-2.46, 1.68, 0.1], [-2.26, 1.8, 0.1], [0.88, 1.8, 0.3], [1.55, 1.2, 0.06], [2.3, 1.0, 0.25], [2.54, 0.8, 0.12], [2.56, 0.52, 0.08], [2.48, 0.36]],
    glass: [[-2.5, 1.13], [-2.36, 1.68], [0.84, 1.7], [1.5, 1.17]], pillars: [-1.45, -0.25, 0.55], doors: [-0.95, 0.55, 1.42], tumble: 0.09, taper: 0.07,
    lampY: 0.84, tailY: 1.18, rearPlateY: 0.72,
    colors: ['#1d1f23', '#f2f2f0', '#8d9196', '#2a3a55'], green: 0.15, traffic: 6, parked: 6, rim: 'five', age: [0.15, 0.8], bar: 'rear',
    drive: { mass: 1.4, accel: 5.5, top: 24, corner: 11.5, roll: 0.017, pitch: 0.011, hz: 1.2, com: 0.66, drift: 0.12, brake: 12 },
  },
  {
    id: 'micro', name: '小电动车', len: 2.95, wid: 1.5, h: 1.62, wr: 0.27, wheels: [0.98, -0.98], belt: 1.0,
    profile: [[-1.44, 0.28], [-1.47, 0.6, 0.06], [-1.46, 1.24, 0.1], [-1.38, 1.55, 0.12], [-1.2, 1.62, 0.12], [0.42, 1.62, 0.25], [0.86, 1.36, 0.15], [1.12, 1.04, 0.1], [1.32, 0.95, 0.15], [1.44, 0.82, 0.12], [1.48, 0.6, 0.08], [1.42, 0.28]],
    glass: [[-1.3, 1.04], [-1.25, 1.5], [0.4, 1.52], [0.82, 1.06]], pillars: [], doors: [-0.12, 0.92], tumble: 0.13, taper: 0.22,
    lamps: 'round', lampY: 0.84, tailY: 1.0, rearPlateY: 0.7, grille: false, front: 'none', lower: '#f4f2ec', lowerY: 0.42,
    colors: ['#a8d5c2', '#f3c7cf', '#f5e3a1', '#bcd4ee', '#f4f2ec'], green: 1, traffic: 8, parked: 11,
    rim: 'aero', crease: 0, age: [0.1, 0.7],
    drive: { mass: 0.7, accel: 4.5, top: 17, corner: 11, roll: 0.018, pitch: 0.01, hz: 1.6, com: 0.55, drift: 0.15, brake: 11 },
  },
  {
    // Suzhou's taxis (the user's photo; Commons, 苏州强生 2025): white over silver, split below the
    // door handles, TAXI and the company on the front doors; a roof sign across the car, its LED half
    // lit green 空车 (an advert while hired) and a blue 出租 half; blue plates on the older petrol ones.
    id: 'taxi', name: '出租车', len: 4.64, wid: 1.78, h: 1.45, wr: 0.33, wheels: [1.35, -1.35], belt: 0.98,
    profile: SEDAN_PROFILE, glass: SEDAN_GLASS, pillars: [-0.26], doors: [-1.2, -0.26, 0.95], tumble: 0.09, taper: 0.07,
    lower: '#a9adb0', lowerY: 0.7,
    signs: [{ sign: 'taxiDoor', z: 0.45, y: 0.82, w: 0.62, h: 0.11 }],
    colors: ['#f2f2ef'], green: 0.3, traffic: 7, parked: 1.5, extra: 'taxi', rim: 'steel', age: [0.35, 0.9],
  },
  {
    // A van (五菱、金杯): a short nose, a tall box, sliding doors.
    id: 'van', name: '面包车', len: 4.0, wid: 1.62, h: 1.9, wr: 0.3, wheels: [1.22, -1.25], belt: 1.12,
    profile: [[-1.98, 0.32], [-2.0, 1.72, 0.06], [-1.92, 1.9, 0.08], [1.5, 1.9, 0.12], [1.78, 1.28, 0.1], [1.96, 1.04, 0.1], [2.0, 0.55, 0.06], [1.95, 0.32]],
    glass: [[-1.98, 1.16], [-1.95, 1.8], [1.48, 1.82], [1.7, 1.2]], pillars: [-0.95, 0.15, 0.9], doors: [0.15, 0.9, 1.68], tumble: 0.04, taper: 0.05,
    lamps: 'square', lampY: 0.88, tailY: 1.05, rearPlateY: 0.62, mirrorZ: 1.45, corner: 0.06, crown: 0.02,
    colors: ['#d5d7d8', '#f2f2f0', '#8d9196'], green: 0, traffic: 5, parked: 6,
    rim: 'steel', pillarsPaint: true, crease: 0, fillet: 0.05, round: 0.06, aerial: 'none', age: [0.45, 1],
    drive: { mass: 1.1, accel: 4.5, top: 21, corner: 10.5, roll: 0.02, pitch: 0.014, hz: 1.3, com: 0.7, drift: 0.15, brake: 10 },
  },
  {
    // A city delivery truck: a flat-fronted cab and a 4.2 m box (人民路察院场, 2021). Only these small
    // ones in the old town; no big lorries.
    id: 'truck', name: '城市配送小货车', len: 1.75, wid: 1.96, h: 2.42, wr: 0.38, wheels: [0.35], belt: 1.5,
    profile: [[-0.87, 0.62], [-0.87, 2.36, 0.04], [-0.78, 2.42, 0.06], [0.68, 2.42, 0.08], [0.8, 2.2, 0.08], [0.86, 1.52, 0.06], [0.88, 0.92, 0.06], [0.85, 0.5]],
    glass: [[-0.35, 1.54], [-0.35, 2.2], [0.62, 2.24], [0.78, 1.54]], pillars: [], doors: [-0.42, 0.8], tumble: 0.03, taper: 0.04,
    lamps: 'square', lampY: 0.95, plateY: 0.62, mirrorZ: 0.75, corner: 0.05, crown: 0.015, rearGlass: false, bumperY: 0.45,
    colors: ['#f2f2ef'], green: 1, traffic: 4, parked: 0, extra: 'truck', cab: true, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', age: [0.3, 0.9],
    drive: { mass: 2.4, accel: 3.2, top: 19, corner: 8, roll: 0.022, pitch: 0.014, hz: 1.1, com: 1.0, drift: 0.05, brake: 8 },
  },
  {
    // A self-driving test car: a white SUV, a blue slash down each side, a lidar and cameras on a
    // frame on the roof; 自动驾驶测试 on the doors and no maker's name.
    id: 'robo', name: '无人驾驶测试车', len: 4.6, wid: 1.86, h: 1.7, wr: 0.37, wheels: [1.36, -1.4], belt: 1.12,
    profile: SUV_PROFILE, glass: SUV_GLASS, pillars: [-1.0, -0.12], doors: [-1.05, -0.12, 1.02], tumble: 0.1, taper: 0.07,
    lampY: 0.88, tailY: 1.1, rearPlateY: 0.78, plateY: 0.56, bumperY: 0.4,
    stripe: { color: '#4a8fd6', tail: [0.76, 0.6], nose: [0.5, 0.42], z: [-2.05, 1.85] },
    signs: [{ sign: 'robo', z: 0.42, y: 0.9, w: 0.95, h: 0.15 }],
    colors: ['#f4f4f2'], green: 1, traffic: 2, parked: 0, extra: 'robo', front: 'closed', bar: 'both', handles: 'flush', rim: 'aero', age: [0, 0.3],
  },
  {
    // The sightseeing carts down 观前街 (2016): minibus-sized, windows all round, wrapped in purple
    // and yellow; at a walk, only on the pedestrian streets.
    id: 'tour', name: '观光电瓶车', len: 5.4, wid: 1.9, h: 2.45, wr: 0.3, wheels: [1.85, -1.85], belt: 1.1,
    profile: [[-2.68, 0.32], [-2.7, 2.2, 0.06], [-2.6, 2.42, 0.1], [2.5, 2.42, 0.1], [2.66, 2.2, 0.08], [2.7, 1.1, 0.06], [2.7, 0.32]],
    glass: [[-2.5, 1.18], [-2.5, 2.05], [2.45, 2.05], [2.6, 1.18]], pillars: [-1.7, -0.85, 0, 0.85, 1.7], doors: [], tumble: 0.05, taper: 0.06,
    lamps: 'round', lampY: 0.8, tailY: 1.0, rearPlateY: 0.62, mirrorZ: 2.5, grille: false, front: 'none', corner: 0.08, crown: 0.02,
    lower: '#f2c230', lowerY: 1.04, hipY: 0.95, cab: true, pillarsPaint: true, crease: 0, aerial: 'none', rim: 'steel',
    stripe: { color: '#d64a7a', tail: [0.86, 0.56], nose: [0.66, 0.4], z: [-2.62, 2.62] },
    signs: [{ sign: 'tour', z: -0.35, y: 0.86, w: 1.1, h: 0.34 }],
    colors: ['#6a3c8c'], green: 1, traffic: 2, parked: 0, lane: 'walk', top: 6, accel: 1.6,
  },
  {
    // The old folks' runabout (老年代步车, 临顿路 2019): 2.4 m, four little wheels, two seats, round
    // at both ends, white, no plate. In the non-motor lane.
    id: 'mobility', name: '老年代步车', len: 2.4, wid: 1.22, h: 1.56, wr: 0.22, wheels: [0.8, -0.78], belt: 0.92,
    profile: [[-1.16, 0.24], [-1.2, 0.55, 0.08], [-1.18, 1.2, 0.1], [-1.08, 1.5, 0.12], [-0.9, 1.56, 0.12], [0.25, 1.56, 0.2], [0.72, 1.2, 0.12], [1.05, 0.92, 0.12], [1.18, 0.75, 0.1], [1.2, 0.5, 0.08], [1.14, 0.24]],
    glass: [[-1.05, 0.96], [-1.0, 1.44], [0.22, 1.47], [0.66, 0.98]], pillars: [], doors: [-0.35, 0.68], tumble: 0.12, taper: 0.25,
    lamps: 'round', lampY: 0.78, tailY: 0.95, rearPlateY: 0.62, grille: false, front: 'none', plate: false, corner: 0.1,
    colors: ['#ecebe6', '#ecebe6', '#e1e4e8', '#d9cfc0'], green: 1, traffic: 3, parked: 4, lane: 'cycle', top: 10, accel: 3,
    rim: 'steel', crease: 0, aerial: 'none', age: [0.3, 0.9],
  },
  {
    // The parcel three-wheelers (东北街, 临顿路): an e-bike's front half, a closed box behind with
    // 快递 on it and no company's name.
    id: 'express', name: '快递三轮', ...TRIKE, colors: ['#e9e9e6', '#dfe2e4'], green: 1, traffic: 4, parked: 3, lane: 'cycle', top: 9, accel: 3, trike: 'express', plate: false, rim: 'steel',
  },
  {
    // A goods three-wheeler (东北街 2019): an open red bed with low sides, a few cartons in it.
    id: 'cargo', name: '拉货三轮', ...TRIKE, colors: ['#b8322c', '#b8322c', '#2d5aa0'], green: 1, traffic: 3, parked: 3, lane: 'cycle', top: 9, accel: 3, trike: 'cargo', plate: false, rim: 'steel',
  },

  // ---------- V21: the newer cars ----------
  {
    // A fastback electric saloon (the Model 3 / Seal / SU7 sort): low, the roof running down in one
    // line to a short tail with a lip, a closed nose, a light bar across the tail, flush handles, a
    // glass roof, aero wheels. Mostly green plates.
    id: 'fastback', name: '溜背轿车', len: 4.75, wid: 1.88, h: 1.44, wr: 0.35, wheels: [1.45, -1.43], belt: 0.97,
    profile: [[-2.32, 0.32], [-2.37, 0.5, 0.06], [-2.38, 0.72, 0.08], [-2.33, 0.9, 0.05], [-2.18, 0.955, 0.03], [-1.92, 0.97, 0.03], [-0.7, 1.41, 0.45], [0.2, 1.44, 0.4], [1.05, 1.0, 0.05], [1.9, 0.86, 0.25], [2.3, 0.7, 0.15], [2.37, 0.48, 0.08], [2.3, 0.32]],
    glass: [[-1.92, 0.97], [-0.75, 1.4], [0.3, 1.42], [1.02, 1.0]], pillars: [-0.36], doors: [-1.15, -0.36, 0.92], tumble: 0.12, taper: 0.08, crown: 0.04,
    lampY: 0.72, tailY: 0.92, rearPlateY: 0.62, plateY: 0.46, bumperY: 0.36,
    front: 'closed', bar: 'rear', tails: 'slim', handles: 'flush', roof: 'pano', rim: 'aero', aerial: 'none', flare: 0.018,
    colors: [N.pearl, N.pearl, N.obsidian, N.nardo, N.deepBlue, N.sage, N.ruby, N.glacier], green: 0.85, traffic: 9, parked: 9, age: [0, 0.35],
    drive: { mass: 1.15, accel: 9, top: 30, corner: 16, roll: 0.009, pitch: 0.006, hz: 1.7, com: 0.45, drift: 0.35 },
  },
  {
    // A compact electric SUV (元 PLUS, Model Y, 埃安 Y): round and high, a closed nose with a light bar
    // right across it and the tail, flush handles, black cladding, a glass roof.
    id: 'evsuv', name: '紧凑纯电SUV', len: 4.45, wid: 1.88, h: 1.62, wr: 0.36, wheels: [1.36, -1.36], belt: 1.08,
    profile: [[-2.18, 0.38], [-2.23, 0.6, 0.06], [-2.24, 0.85, 0.08], [-2.2, 1.08, 0.06], [-2.12, 1.36, 0.12], [-1.95, 1.56, 0.14], [-1.2, 1.62, 0.3], [0.35, 1.61, 0.3], [1.1, 1.12, 0.06], [1.85, 0.98, 0.25], [2.17, 0.82, 0.15], [2.23, 0.55, 0.08], [2.16, 0.38]],
    glass: [[-2.2, 1.08], [-1.98, 1.52], [0.4, 1.55], [1.06, 1.1]], pillars: [-1.05, -0.2], doors: [-1.1, -0.2, 0.98], tumble: 0.11, taper: 0.08,
    lampY: 0.84, tailY: 1.08, rearPlateY: 0.7, plateY: 0.52, bumperY: 0.4,
    front: 'closed', bar: 'both', tails: 'slim', handles: 'flush', roof: 'pano', cladding: true, rim: 'aero', aerial: 'fin', flare: 0.02,
    colors: [N.pearl, N.pearl, N.nardo, N.haze, N.sage, N.obsidian, N.champagne, '#e9e4d8'], green: 0.9, traffic: 10, parked: 10, age: [0, 0.35],
    drive: { mass: 1.25, accel: 7.5, top: 26, corner: 13.5, roll: 0.014, pitch: 0.008, hz: 1.4, com: 0.6, drift: 0.22 },
  },
  {
    // A big electric (or range-extended) SUV (理想 L9, 问界 M9, 蔚来 ES8): 5.2 m and square-shouldered,
    // light bars right across both ends, slim lamps up top and the lamps proper down in the bumper,
    // a lidar over the windscreen, flush handles, a glass roof, big multi-spoke wheels.
    id: 'bigsuv', name: '大尺寸纯电SUV', len: 5.2, wid: 2.0, h: 1.8, wr: 0.39, wheels: [1.55, -1.55], belt: 1.17,
    profile: [[-2.52, 0.42], [-2.58, 0.68, 0.06], [-2.6, 1.0, 0.06], [-2.57, 1.3, 0.06], [-2.48, 1.66, 0.12], [-2.3, 1.79, 0.12], [0.6, 1.8, 0.3], [1.3, 1.24, 0.06], [2.05, 1.1, 0.25], [2.5, 0.95, 0.12], [2.6, 0.6, 0.08], [2.52, 0.42]],
    glass: [[-2.56, 1.17], [-2.4, 1.72], [0.65, 1.74], [1.27, 1.19]], pillars: [-1.45, -0.25], doors: [-1.3, -0.25, 1.15], tumble: 0.08, taper: 0.06, corner: 0.1, crown: 0.03,
    lampY: 0.92, tailY: 1.22, rearPlateY: 0.78, plateY: 0.56, bumperY: 0.44,
    front: 'closed', bar: 'both', lamps: 'split', tails: 'slim', handles: 'flush', roof: 'pano', lidar: true, rim: 'multi', aerial: 'fin', flare: 0.015,
    colors: [N.obsidian, N.obsidian, N.space, N.pearl, N.glacier, N.sage, N.deepBlue], green: 0.95, traffic: 5, parked: 5, age: [0, 0.25],
    drive: { mass: 1.55, accel: 7, top: 28, corner: 12, roll: 0.016, pitch: 0.009, hz: 1.25, com: 0.68, drift: 0.15, brake: 12 },
  },
  {
    // A business MPV (别克 GL8): long and tall, a big chrome grille, chrome round the windows and on
    // the handles, sliding doors, black or white with a few grey and champagne.
    id: 'gl8', name: '商务MPV', len: 5.24, wid: 1.88, h: 1.83, wr: 0.36, wheels: [1.6, -1.6], belt: 1.12,
    profile: [[-2.56, 0.38], [-2.6, 0.62, 0.06], [-2.6, 1.15, 0.06], [-2.53, 1.68, 0.1], [-2.35, 1.82, 0.1], [0.75, 1.83, 0.35], [1.6, 1.2, 0.06], [2.3, 1.02, 0.25], [2.58, 0.86, 0.1], [2.62, 0.58, 0.08], [2.55, 0.38]],
    glass: [[-2.6, 1.12], [-2.45, 1.72], [0.8, 1.76], [1.55, 1.15]], pillars: [-1.5, -0.3, 0.55], doors: [-0.95, 0.55, 1.4], tumble: 0.09, taper: 0.06,
    lampY: 0.9, tailY: 1.2, rearPlateY: 0.74, plateY: 0.52, bumperY: 0.42,
    front: 'chrome', lamps: 'lux', trim: 'chrome', handles: 'chrome', rim: 'multi', aerial: 'fin',
    colors: [N.obsidian, N.obsidian, N.pearl, N.space, N.champagne], green: 0.7, traffic: 5, parked: 4, age: [0.05, 0.6],
    drive: { mass: 1.5, accel: 5.5, top: 25, corner: 11.5, roll: 0.017, pitch: 0.011, hz: 1.2, com: 0.65, drift: 0.1, brake: 12 },
  },
  {
    // An old saloon (桑塔纳、捷达 of the 2000s), still about: square, narrow, small wheels under silver
    // caps, plain rectangular lamps in chrome rims, striped tail lamps, a whip aerial, the paint gone
    // chalky; no new-energy plates.
    id: 'oldsedan', name: '老款三厢车', len: 4.55, wid: 1.7, h: 1.42, wr: 0.3, wheels: [1.3, -1.3], belt: 0.95,
    profile: [[-2.25, 0.3], [-2.28, 0.5, 0.03], [-2.29, 0.84, 0.03], [-2.22, 0.92, 0.03], [-1.68, 0.935, 0.02], [-1.55, 0.955, 0.02], [-0.98, 1.39, 0.08], [0.3, 1.42, 0.08], [1.08, 0.98, 0.03], [2.12, 0.86, 0.03], [2.27, 0.78, 0.03], [2.3, 0.5, 0.03], [2.24, 0.3]],
    glass: [[-1.55, 0.955], [-0.98, 1.38], [0.3, 1.41], [1.06, 0.98]], pillars: [-0.3], doors: [-1.2, -0.3, 0.95], tumble: 0.07, taper: 0.04, crown: 0.02, corner: 0.06,
    lampY: 0.68, tailY: 0.82, rearPlateY: 0.58, plateY: 0.46, bumperY: 0.36,
    front: 'old', lamps: 'old', tails: 'old', pillarsPaint: true, aerial: 'whip', rim: 'steel', round: 0.04, fillet: 0.04, crease: 0, flare: 0.003,
    colors: ['#ebe8de', '#a9adb1', '#8a2a24', '#2f4a3c', '#232427', '#2b4060', '#b7a98a'], green: 0, traffic: 6, parked: 9, age: [0.55, 1],
    drive: { mass: 0.95, accel: 5, top: 21, corner: 13, roll: 0.014, pitch: 0.009, hz: 1.3, com: 0.5, drift: 0.35, brake: 11 },
  },
  {
    // A grand saloon (the long-wheelbase S, A8L, 7 and 红旗 sort): long bonnet, long wheelbase, a
    // little window behind the rear door, chrome round the windows and on the handles, a tall chrome
    // grille, slim lamps, a light bar across the tail, two chrome tailpipes, many-spoked wheels. Black
    // most of all, dark grey, white, deep blue. No badges: told by its lines and its chrome.
    id: 'luxsedan', name: '豪华轿车', len: 5.26, wid: 1.92, h: 1.5, wr: 0.36, wheels: [1.62, -1.6], belt: 1.02,
    profile: [[-2.58, 0.32], [-2.62, 0.5, 0.06], [-2.63, 0.72, 0.1], [-2.57, 0.92, 0.08], [-2.35, 0.995, 0.08], [-1.82, 1.02, 0.04], [-1.05, 1.45, 0.35], [0.3, 1.49, 0.3], [1.15, 1.04, 0.06], [2.15, 0.94, 0.2], [2.55, 0.85, 0.12], [2.63, 0.58, 0.1], [2.57, 0.32]],
    glass: [[-1.82, 1.02], [-1.05, 1.44], [0.32, 1.47], [1.12, 1.04]], pillars: [-1.25, -0.4], doors: [-1.3, -0.4, 1.0], tumble: 0.1, taper: 0.06, crown: 0.04,
    lampY: 0.76, tailY: 0.95, rearPlateY: 0.62, plateY: 0.48, bumperY: 0.36,
    front: 'chrome', lamps: 'lux', tails: 'slim', bar: 'rear', trim: 'chrome', handles: 'chrome', rim: 'lux', exhaust: 'dual', aerial: 'fin', flare: 0.012,
    colors: [N.obsidian, N.obsidian, N.obsidian, '#2a2d31', N.space, N.pearl, N.deepBlue], green: 0.2, traffic: 3, parked: 3, age: [0, 0.3],
    drive: { mass: 1.35, accel: 7, top: 30, corner: 14, roll: 0.009, pitch: 0.006, hz: 1.3, com: 0.5, drift: 0.2, brake: 14 },
  },
  {
    // A grand SUV (X7, GLS, Range Rover): big, upright and square, a tall chrome grille, chrome round
    // the windows, roof rails, four tailpipes, the biggest wheels in town.
    id: 'luxsuv', name: '豪华SUV', len: 5.15, wid: 2.0, h: 1.82, wr: 0.4, wheels: [1.55, -1.55], belt: 1.18,
    profile: [[-2.5, 0.44], [-2.56, 0.7, 0.06], [-2.58, 1.05, 0.08], [-2.52, 1.4, 0.08], [-2.4, 1.72, 0.12], [-2.15, 1.81, 0.1], [0.55, 1.82, 0.3], [1.25, 1.27, 0.06], [2.05, 1.12, 0.25], [2.5, 0.98, 0.12], [2.58, 0.62, 0.08], [2.5, 0.44]],
    glass: [[-2.48, 1.18], [-2.25, 1.74], [0.6, 1.76], [1.22, 1.2]], pillars: [-1.45, -0.25], doors: [-1.3, -0.25, 1.12], tumble: 0.08, taper: 0.05, corner: 0.1, crown: 0.03,
    lampY: 0.95, tailY: 1.2, rearPlateY: 0.8, plateY: 0.58, bumperY: 0.46,
    front: 'chrome', lamps: 'lux', tails: 'slim', trim: 'chrome', handles: 'chrome', rim: 'lux', exhaust: 'quad', extra: 'rails', aerial: 'fin', flare: 0.015,
    colors: [N.obsidian, N.obsidian, N.pearl, '#2a2d31', N.deepBlue, N.space], green: 0.15, traffic: 2.5, parked: 2.5, age: [0, 0.3],
    drive: { mass: 1.6, accel: 7.5, top: 30, corner: 12.5, roll: 0.013, pitch: 0.008, hz: 1.3, com: 0.68, drift: 0.15, brake: 13 },
  },
  {
    // A grand business MPV (埃尔法, 腾势 D9): a tall box with a grille right up its nose in chrome,
    // chrome everywhere, sliding doors, black or white.
    id: 'luxmpv', name: '高端商务MPV', len: 5.0, wid: 1.85, h: 1.95, wr: 0.36, wheels: [1.5, -1.5], belt: 1.15,
    profile: [[-2.45, 0.38], [-2.5, 0.7, 0.05], [-2.5, 1.2, 0.05], [-2.45, 1.85, 0.08], [-2.3, 1.95, 0.08], [0.95, 1.95, 0.3], [1.65, 1.3, 0.06], [2.25, 1.12, 0.12], [2.5, 0.95, 0.06], [2.52, 0.55, 0.05], [2.45, 0.38]],
    glass: [[-2.5, 1.15], [-2.4, 1.85], [1.0, 1.88], [1.6, 1.2]], pillars: [-1.45, -0.35, 0.6], doors: [-1.0, 0.6, 1.5], tumble: 0.06, taper: 0.04, corner: 0.08, crown: 0.02,
    lampY: 0.98, tailY: 1.25, rearPlateY: 0.78, plateY: 0.5, bumperY: 0.42,
    front: 'chrome', bigGrille: true, lamps: 'lux', tails: 'slim', trim: 'chrome', handles: 'chrome', rim: 'lux', aerial: 'fin',
    colors: [N.obsidian, N.obsidian, N.obsidian, N.pearl, N.pearl, '#2a2d31'], green: 0.3, traffic: 2, parked: 2, age: [0, 0.3],
    drive: { mass: 1.55, accel: 5.5, top: 25, corner: 11, roll: 0.018, pitch: 0.011, hz: 1.15, com: 0.72, drift: 0.1, brake: 12 },
  },
  {
    // A sports car, very seldom seen: low and wide, a long nose, two doors, the cabin set back, a light
    // bar across the tail, big intakes, dark split-spoke wheels, four tailpipes.
    id: 'sports', name: '跑车', len: 4.5, wid: 1.94, h: 1.25, wr: 0.35, wheels: [1.32, -1.25], belt: 0.9,
    profile: [[-2.22, 0.3], [-2.26, 0.48, 0.06], [-2.26, 0.7, 0.08], [-2.15, 0.87, 0.05], [-1.85, 0.895, 0.04], [-1.7, 0.92, 0.05], [-0.5, 1.23, 0.35], [0.05, 1.25, 0.3], [0.85, 0.94, 0.06], [1.75, 0.76, 0.3], [2.18, 0.58, 0.12], [2.25, 0.42, 0.06], [2.18, 0.3]],
    glass: [[-1.7, 0.92], [-0.55, 1.22], [0.08, 1.24], [0.83, 0.94]], pillars: [], doors: [-0.35, 1.0], tumble: 0.18, taper: 0.1, crown: 0.05, corner: 0.16, hipY: 0.28,
    lampY: 0.62, tailY: 0.82, rearPlateY: 0.55, plateY: 0.4, bumperY: 0.32,
    front: 'closed', bar: 'rear', tails: 'slim', handles: 'flush', roof: 'black', rim: 'sport', exhaust: 'quad', flare: 0.04, fillet: 0.1, aerial: 'none',
    colors: ['#b8121b', '#b8121b', N.pearl, N.nardo, '#151618', '#e3b51c'], green: 0, traffic: 0.4, parked: 0.3, age: [0, 0.2],
    drive: { mass: 1.05, accel: 11, top: 38, corner: 19, roll: 0.006, pitch: 0.004, hz: 2.0, com: 0.4, drift: 0.6, brake: 16 },
  },
  {
    // The newer electric taxis (Commons, 苏州 2024–25: 秦 PLUS EV, 微蓝 6): all white, green plates,
    // 苏州出租车 on the front doors, the same roof sign; a closed nose.
    id: 'taxiev', name: '新能源出租车', len: 4.76, wid: 1.84, h: 1.5, wr: 0.33, wheels: [1.4, -1.38], belt: 1.0,
    profile: [[-2.33, 0.3], [-2.37, 0.46, 0.06], [-2.38, 0.68, 0.1], [-2.33, 0.88, 0.08], [-2.15, 0.975, 0.06], [-1.68, 1.0, 0.04], [-0.95, 1.42, 0.32], [0.35, 1.46, 0.28], [1.15, 1.02, 0.06], [1.95, 0.9, 0.22], [2.3, 0.76, 0.12], [2.37, 0.5, 0.1], [2.3, 0.3]],
    glass: [[-1.68, 1.0], [-0.95, 1.41], [0.36, 1.44], [1.12, 1.02]], pillars: [-0.28], doors: [-1.22, -0.28, 0.97], tumble: 0.1, taper: 0.07,
    lampY: 0.76, tailY: 0.95, rearPlateY: 0.62, plateY: 0.48,
    front: 'closed', bar: 'rear', tails: 'slim', rim: 'aero', extra: 'taxi', aerial: 'fin',
    signs: [{ sign: 'taxiEvDoor', z: 0.45, y: 0.84, w: 0.5, h: 0.1 }],
    colors: ['#f2f2ef'], green: 1, traffic: 7, parked: 1, age: [0.1, 0.6],
  },

  // ---------- V21: on duty ----------
  {
    // A police car (Commons: 苏州 2023, a white 别克 微蓝 6): white, a navy swoosh rising from under
    // the front lamp across the front door and running back under the windows, a thin light-blue
    // line on it; the shield on the front door, 公安 on the rear one, POLICE on the bonnet; a light bar
    // and a camera on the roof; white plates with a red 警.
    id: 'police', name: '警车', len: 4.66, wid: 1.82, h: 1.5, wr: 0.34, wheels: [1.38, -1.36], belt: 1.0,
    profile: [[-2.28, 0.32], [-2.33, 0.52, 0.06], [-2.33, 0.8, 0.08], [-2.25, 1.0, 0.08], [-2.05, 1.3, 0.15], [-1.75, 1.46, 0.15], [0.35, 1.5, 0.3], [1.1, 1.03, 0.06], [1.9, 0.9, 0.25], [2.27, 0.74, 0.12], [2.33, 0.5, 0.08], [2.27, 0.32]],
    glass: [[-2.24, 1.0], [-1.8, 1.42], [0.4, 1.45], [1.07, 1.02]], pillars: [-1.25, -0.3], doors: [-1.15, -0.3, 0.98], tumble: 0.1, taper: 0.08,
    lampY: 0.76, tailY: 1.0, rearPlateY: 0.66, plateY: 0.48,
    front: 'closed', bar: 'rear', tails: 'slim', rim: 'five', beacons: [-0.25, 1.1], plateStyle: 4, tint: 0, aerial: 'fin',
    stripes: [
      { color: '#1c2f6e', path: [[-2.25, 0.86, 0.66], [-1.2, 0.9, 0.6], [0.2, 0.95, 0.52], [0.7, 0.92, 0.46], [1.3, 0.72, 0.42], [2.2, 0.62, 0.42]] },
      { color: '#3fa0e6', path: [[-2.25, 0.885, 0.86], [-1.2, 0.925, 0.9], [0.2, 0.975, 0.95], [0.7, 0.945, 0.92], [1.3, 0.745, 0.72], [2.2, 0.645, 0.62]] },
    ],
    signs: [{ sign: 'police', z: -0.75, y: 0.75, w: 0.46, h: 0.23 }, { sign: 'badge', z: 0.35, y: 0.74, w: 0.17, h: 0.21 }, { sign: 'policeNo', z: -1.95, y: 0.95, w: 0.18, h: 0.08 }],
    bonnetSign: 'policeEn',
    colors: ['#f6f7f5'], green: 0.5, traffic: 0.6, parked: 0.5, age: [0.05, 0.4],
    drive: { mass: 1.2, accel: 8.5, top: 32, corner: 15, roll: 0.01, pitch: 0.007, hz: 1.6, com: 0.5, drift: 0.3 },
  },
  {
    // An ambulance as 苏州市急救中心's high-roof vans (Baidu images: 「苏州市急救中心海狮驶离医院」, 「苏州
    // 市急救中心001号车驶离奥体中心」, V23): white, a red band low along the sides and one under the
    // roof, 苏州市急救中心 in blue on the side, 江苏 120急救 in red over the windscreen, AMBULANCE and
    // the blue star of life on the bonnet and doors, dark windows behind, a blue light bar on the
    // roof. Ordinary blue plates.
    id: 'ambulance', name: '救护车', len: 5.6, wid: 2.0, h: 2.52, wr: 0.36, wheels: [1.75, -1.8], belt: 1.2,
    profile: [[-2.75, 0.45], [-2.8, 0.7, 0.04], [-2.8, 2.35, 0.06], [-2.7, 2.5, 0.08], [1.1, 2.52, 0.15], [1.45, 2.25, 0.18], [1.62, 1.95, 0.1], [2.05, 1.28, 0.06], [2.6, 1.12, 0.2], [2.8, 0.85, 0.1], [2.82, 0.5, 0.06], [2.72, 0.45]],
    glass: [[-2.8, 1.2], [-2.8, 2.0], [1.62, 1.95], [2.04, 1.3]], pillars: [], windows: [[-1.6, -0.6], [0.05, 1.2], [1.42, 2.0]], winTop: 1.95, doors: [-0.05, 1.3, 2.05], tumble: 0.04, taper: 0.04, corner: 0.08, crown: 0.02,
    lamps: 'slit', lampY: 1.0, tailY: 1.45, rearPlateY: 0.62, plateY: 0.55, bumperY: 0.5, mirrorZ: 1.75, pillarsPaint: true,
    beacons: [1.15, 1.3], beaconLeft: '#1f4fd0', tint: 2, rim: 'steel', crease: 0, aerial: 'none',
    stripes: [
      { color: '#c8161d', path: [[-2.78, 0.9, 0.8], [2.6, 0.9, 0.8]] },
      { color: '#c8161d', path: [[-2.7, 2.24, 2.17], [1.2, 2.24, 2.17]] },
    ],
    signs: [{ sign: 'ambulance', z: -1.15, y: 1.065, w: 1.5, h: 0.23 }, { sign: 'star', z: 0.6, y: 1.55, w: 0.3, h: 0.3 }],
    bonnetSign: 'ambulanceEn', capSign: { sign: 'ambulance120', z: 1.535, y: 2.1, w: 0.95, h: 0.18, tilt: 0.52 },
    colors: ['#f6f6f4'], green: 0, traffic: 0.4, parked: 0, age: [0.05, 0.5],
    drive: { mass: 2.2, accel: 4.5, top: 25, corner: 9, roll: 0.02, pitch: 0.013, hz: 1.1, com: 0.9, drift: 0.05, brake: 10 },
  },
  {
    // A fire engine (Commons: 苏州相城 蠡口 2022, 苏X…应急): red, a double cab, the crew's equipment
    // lockers behind it under silver roller doors, a white band with 消防救援 119, a ladder on the
    // roof, beacons; white plates with a red 应急. The one big vehicle in the old town (docs/art-style).
    id: 'fire', name: '消防车', len: 2.6, wid: 2.4, h: 2.72, wr: 0.48, wheels: [0.55], belt: 1.75,
    profile: [[-1.3, 0.75], [-1.3, 2.6, 0.05], [-1.2, 2.72, 0.08], [0.95, 2.72, 0.1], [1.12, 2.45, 0.1], [1.22, 1.78, 0.08], [1.26, 1.05, 0.06], [1.24, 0.62]],
    glass: [[-1.25, 1.75], [-1.25, 2.5], [1.05, 2.52], [1.2, 1.78]], pillars: [-0.05], doors: [-1.25, -0.05, 1.12], tumble: 0.03, taper: 0.03, corner: 0.06, crown: 0.015,
    lamps: 'square', lampY: 1.05, plateY: 0.72, mirrorZ: 1.0, rearGlass: false, bumperY: 0.55, cab: true,
    extra: 'truck', truck: { cabZ: 2.0, rearAxle: -1.7, hl: 3.3, hw: 1.22, top: 2.95, body: 'fire' },
    beacons: [-0.2, 1.6], plateStyle: 5, tint: 0, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', pillarsPaint: true,
    signs: [{ sign: 'fireDoor', z: 0.55, y: 1.3, w: 0.62, h: 0.18 }],
    colors: ['#c3141b'], green: 0, traffic: 0.15, parked: 0, age: [0.05, 0.4],
    drive: { mass: 5, accel: 2.6, top: 20, corner: 6.5, roll: 0.02, pitch: 0.012, hz: 0.95, com: 1.2, drift: 0.02, brake: 7 },
  },
  {
    // A small street sweeper (docs/art-style.html; no photo of a small one in Suzhou found, the
    // livery after 姑苏环卫's trucks, V23): a white cab-over, a white body behind with a lime green
    // and a blue band slanting across it and 环卫, two orange brooms turning in front of the front
    // wheels; electric, green plates. At a crawl along the kerb, early in the day most.
    id: 'sweeper', name: '小型扫路车', len: 1.4, wid: 1.75, h: 2.18, wr: 0.32, wheels: [0.15], belt: 1.28,
    profile: [[-0.68, 0.55], [-0.68, 2.05, 0.04], [-0.6, 2.18, 0.06], [0.5, 2.18, 0.08], [0.62, 1.95, 0.08], [0.68, 1.3, 0.06], [0.7, 0.85, 0.05], [0.66, 0.5]],
    glass: [[-0.2, 1.3], [-0.2, 1.95], [0.48, 2.0], [0.62, 1.3]], pillars: [], doors: [-0.45, 0.6], tumble: 0.03, taper: 0.03, corner: 0.05, crown: 0.015,
    lamps: 'square', lampY: 0.95, plateY: 0.6, mirrorZ: 0.5, rearGlass: false, bumperY: 0.45, cab: true,
    extra: 'truck', truck: { cabZ: 1.65, rearAxle: -1.05, hl: 2.4, hw: 0.92, top: 2.2, body: 'sweeper' },
    tint: 0, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', pillarsPaint: true,
    colors: ['#f2f2ef'], green: 1, traffic: 0.4, parked: 0, lane: 'cycle', top: 7, accel: 1.5, age: [0.2, 0.7],
    drive: { mass: 1.8, accel: 1.5, top: 7, corner: 6, roll: 0.02, pitch: 0.014, hz: 1.1, com: 0.9, drift: 0.02, brake: 6 },
  },
  {
    // The big lorries parked along 环体路 by the stadium (全景 2019-04; the grid sweep, ISSUES B115; the user, 11-04: build
    // them): a red cab-over carrying a red 20-foot container, ribbed, its doors and locking bars at the back; yellow
    // plates. Parked only (dutyCars), never in the traffic.
    id: 'container', name: '集装箱货车', len: 2.3, wid: 2.45, h: 2.95, wr: 0.5, wheels: [0.45], belt: 1.9,
    profile: [[-1.15, 0.85], [-1.15, 2.85, 0.05], [-1.05, 2.95, 0.08], [0.85, 2.95, 0.1], [1.02, 2.7, 0.1], [1.1, 1.95, 0.08], [1.14, 1.15, 0.06], [1.12, 0.7]],
    glass: [[-0.3, 1.95], [-0.3, 2.72], [0.95, 2.74], [1.08, 1.95]], pillars: [], doors: [-0.35, 1.05], tumble: 0.03, taper: 0.03, corner: 0.07, crown: 0.015,
    lamps: 'square', lampY: 1.1, plateY: 0.75, mirrorZ: 0.9, rearGlass: false, bumperY: 0.6, cab: true, plateStyle: 2,
    tint: 0, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', pillarsPaint: true, green: 0, traffic: 0, parked: 0, age: [0.4, 1],
    extra: 'truck', truck: { cabZ: 3.65, rearAxle: -2.9, hl: 4.8, hw: 1.25, top: 3.9, body: 'container' },
    colors: ['#c22a22'],
    drive: { mass: 8, accel: 1.6, top: 18, corner: 5, roll: 0.025, pitch: 0.012, hz: 0.9, com: 1.4, drift: 0.02, brake: 6 },
  },
  {
    // A blue lorry with a tall blue box (环体路 2019-04): the same cab, the box ribbed, its doors at the back.
    id: 'lorry', name: '厢式大货车', len: 2.3, wid: 2.45, h: 2.95, wr: 0.5, wheels: [0.45], belt: 1.9,
    profile: [[-1.15, 0.85], [-1.15, 2.85, 0.05], [-1.05, 2.95, 0.08], [0.85, 2.95, 0.1], [1.02, 2.7, 0.1], [1.1, 1.95, 0.08], [1.14, 1.15, 0.06], [1.12, 0.7]],
    glass: [[-0.3, 1.95], [-0.3, 2.72], [0.95, 2.74], [1.08, 1.95]], pillars: [], doors: [-0.35, 1.05], tumble: 0.03, taper: 0.03, corner: 0.07, crown: 0.015,
    lamps: 'square', lampY: 1.1, plateY: 0.75, mirrorZ: 0.9, rearGlass: false, bumperY: 0.6, cab: true, plateStyle: 2,
    tint: 0, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', pillarsPaint: true, green: 0, traffic: 0, parked: 0, age: [0.4, 1],
    extra: 'truck', truck: { cabZ: 3.2, rearAxle: -2.4, hl: 4.35, hw: 1.25, top: 3.7, body: 'lorry' },
    colors: ['#2a62b8'],
    drive: { mass: 7, accel: 1.8, top: 19, corner: 5.5, roll: 0.025, pitch: 0.012, hz: 0.9, com: 1.35, drift: 0.02, brake: 6 },
  },
  {
    // A truck crane (环体路 2019-04): a red cab-over, the yellow slewing deck and operator's cab at the back, the yellow
    // telescopic boom laid forward over the cab on its rest, the hook hung at its tip; outriggers folded at the axles.
    id: 'crane', name: '汽车吊', len: 2.3, wid: 2.5, h: 2.95, wr: 0.52, wheels: [0.45], belt: 1.9,
    profile: [[-1.15, 0.85], [-1.15, 2.85, 0.05], [-1.05, 2.95, 0.08], [0.85, 2.95, 0.1], [1.02, 2.7, 0.1], [1.1, 1.95, 0.08], [1.14, 1.15, 0.06], [1.12, 0.7]],
    glass: [[-0.3, 1.95], [-0.3, 2.72], [0.95, 2.74], [1.08, 1.95]], pillars: [], doors: [-0.35, 1.05], tumble: 0.03, taper: 0.03, corner: 0.07, crown: 0.015,
    lamps: 'square', lampY: 1.1, plateY: 0.75, mirrorZ: 0.9, rearGlass: false, bumperY: 0.6, cab: true, plateStyle: 2,
    tint: 0, rim: 'steel', crease: 0, fillet: 0.05, aerial: 'none', pillarsPaint: true, green: 0, traffic: 0, parked: 0, age: [0.4, 1],
    extra: 'truck', truck: { cabZ: 4.0, rearAxle: -3.2, hl: 5.15, hw: 1.27, top: 3.6, body: 'crane' },
    colors: ['#c8312a'],
    drive: { mass: 10, accel: 1.4, top: 16, corner: 4.5, roll: 0.025, pitch: 0.012, hz: 0.85, com: 1.6, drift: 0.02, brake: 5.5 },
  },
  {
    // A tourist pedicab (人力三轮, 平江路、山塘街、观前街 about): pedalled like a bicycle, a red bench for
    // two under a folding hood behind the rider; only about the sights, at a walk.
    id: 'pedicab', name: '人力三轮', ...TRIKE, len: 2.6, wid: 1.15, h: 1.9, wr: 0.3, wheels: [1.0, -0.75],
    colors: ['#2b2d31', '#6b1f24', '#2f4a3c'], green: 1, traffic: 1.5, parked: 0, lane: 'cycle', top: 4.5, accel: 1.4, trike: 'pedicab', plate: false, scenic: true, rim: 'spoke',
    drive: { mass: 0.35, corner: 6 },
  },
  {
    // A cleaner's three-wheeler (十全街 2022): a white electric three-wheeler with a white canopy and
    // windscreen over the rider, a white toolbox (道路保洁) at the front of its bed and two blue bins
    // behind, a bamboo broom and long tongs stuck in. The cleaner rides it along the kerb.
    id: 'cleaner', name: '保洁三轮', ...TRIKE, colors: ['#f1f1ee'], green: 1, traffic: 1, parked: 0.8, lane: 'cycle', top: 6, accel: 2.5, trike: 'clean', plate: false, rim: 'steel',
  },
];


// (ISSUES V49: the bodies sat as high as their axles, a hand's breadth too high: "底盘显高". The sills and the bumpers'
// undersides come down to some 19 cm off the road on a saloon, at most 12 cm lower than they were; every level of
// detail is built from these numbers, so a car's bodies near and far agree. Not the cab-overs, nor the three-wheelers.)
for (const c of CARS) {
  if (c.trike || c.extra === 'truck' || c.profile.length < 3) continue;
  const low = c.profile[0][1], to = Math.max(c.wr - 0.13, low - 0.12);
  if (to > low - 0.02) continue;
  const n = c.profile.length;
  c.profile = c.profile.map((p, i) => ((i === 0 || i === n - 1) && p[1] <= low + 0.03 ? ([p[0], p[1] - (low - to)] as P) : p));
}

// ---------- building one body ----------

/** The three ways a car comes: parked (glass you can't see through), driven (glass apart, a cabin inside), and far off. */
export interface CarGeometry {
  solid: THREE.BufferGeometry;
  solidGreen: THREE.BufferGeometry;
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  /** A box or two, for a long way off. */
  distant: THREE.BufferGeometry;
  /**
   * The fine tier's body and glass (ISSUES V49: the one or two cars nearest the player), as `body` and `glass` are but
   * cut much finer; built when first asked for (some 40 000 triangles). Null: this kind has none (the three-wheelers).
   */
  readonly fine: { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } | null;
}

/** Where things are on a car (scaled): the driver's hip point, the exhaust, the wheels. */
export interface CarLayout {
  /** The driver's hip point; on a three-wheeler (`ride`) where the rider's feet origin goes, as on an e-bike. */
  seat: THREE.Vector3;
  ride: boolean;
  /** Every wheel's x and z, front first. */
  spots: [number, number][];
  exhaust: THREE.Vector3;
  /** Half width and half length of its footprint. */
  hw: number;
  hl: number;
  /** Wheels: x either side, radius, and axle z, front first. */
  track: number;
  wr: number;
  axles: number[];
}

/** Fine bodies built off the main thread (fineWorker.ts), waiting to be taken as their kind's own; the kinds that have theirs. */
const adopted = new Map<CarDef, { body: THREE.BufferGeometry; glass: THREE.BufferGeometry }>();
const fineBuilt = new Set<CarDef>();

/** Whether cars of `model` have their fine body built already (or one waiting). */
export const fineReady = (model: number): boolean => !!CARS[model] && (fineBuilt.has(CARS[model]) || adopted.has(CARS[model]));

/** A fine body for cars of `model` built elsewhere (fineWorker.ts): theirs from now on, unless they have built their own meanwhile. */
export function adoptFine(model: number, fine: { body: THREE.BufferGeometry; glass: THREE.BufferGeometry }): void {
  const S = CARS[model];
  if (S && !fineBuilt.has(S) && !adopted.has(S)) adopted.set(S, fine);
}

/** What every model of car is made of, built once. */
const built: CarGeometry[] = [];

export function carGeometry(model: number): CarGeometry {
  return (built[model] ??= buildCar(CARS[model] ?? CARS[0]));
}

const layouts: CarLayout[] = [];

/** Where things are on a car of `model` (worked out from its numbers; nothing is built). */
/** Whether cars of `model` have a fine body (CarGeometry.fine; asking this builds nothing): all but the three-wheelers. */
export const hasFine = (model: number): boolean => !!CARS[model] && !CARS[model].trike;

export function carLayout(model: number): CarLayout {
  return (layouts[model] ??= layoutOf(CARS[model] ?? CARS[0]));
}

const tops: Float32Array[] = [];
/** Samples along a car in carTops. */
export const TOP_SAMPLES = 12;

/**
 * The top of a car's body along its length, for what lands on it (people/ragdoll.ts): TOP_SAMPLES
 * heights (m, as built) from the tail to the nose: the boot, the roof, the bonnet. A truck's box
 * stands as tall as it is behind the cab.
 */
export function carTops(model: number): Float32Array {
  return (tops[model] ??= (() => {
    const S = CARS[model] ?? CARS[0], k = scaleOf(S), out = new Float32Array(TOP_SAMPLES);
    for (let i = 0; i < TOP_SAMPLES; i++) {
      const z = -S.len / 2 + (S.len * (i + 0.5)) / TOP_SAMPLES;
      const T = truckOf(S);
      out[i] = (T && i < TOP_SAMPLES * 0.7 ? T.top : roofAt(S, z)) * k;
    }
    return out;
  })());
}

/**
 * Where a car's panels are, for crash damage (ISSUES V16), scaled as built (x across, y up, z
 * forward): its half width, the sill and window line, the top of the side windows; the doors' shut
 * lines from the back of the rear door to the front of the front one (one door a side: the first
 * two the same); the bonnet from the foot of the windscreen (z, y) to the nose (z, y). No doors or
 * bonnet: null (a three-wheeler, the sightseeing cart's open sides, a cab-over's flat front).
 */
export interface CarShape {
  half: number;
  sill: number;
  belt: number;
  top: number;
  doors: [number, number, number] | null;
  bonnet: [number, number, number, number] | null;
  /** The middle of the windscreen and of the rear window (z, y; none: null). */
  screen: [number, number];
  back: [number, number] | null;
  /** A saloon's boot lid, from its hinge at the foot of the rear window (z, y) back to the tail (z, y) (ISSUES V21); none on a hatch, an SUV, a van. */
  boot: [number, number, number, number] | null;
  /** How the glasshouse leans in: by this share of the half width at the profile's top (`[share, that top, the roof's crown]`). */
  lean: [number, number, number];
  /** Where the lids are cut out of the body (shell.ts lidLines; scaled): the bonnet's z at the cowl and across the nose and its half width; the boot lid's z across the deck and the tail and its half width. */
  lids: { bonnet: [number, number, number] | null; boot: [number, number, number] | null };
  /** The glasshouse's outline from the side, three lines (the rear screen's, the roof's, the windscreen's; scaled): each `[n.z, n.y, c]`, a point (z, y) being n.z * z + n.y * y - c inside it (panels.ts: a door's window frame keeps inside these). */
  frame: [number, number, number][];
  /** How far back a rear door's window frame reaches (z): its lower shut line (where its window's divider stands), or the pillar just behind it; -100: no rear door. */
  rearFrame: number;
}

const shapes: (CarShape | null)[] = [];

export function carShape(model: number): CarShape | null {
  if (shapes[model] !== undefined) return shapes[model];
  const S = CARS[model] ?? CARS[0];
  if (S.trike) return (shapes[model] = null);
  const k = scaleOf(S), dz = truckOf(S)?.cabZ ?? 0;
  const d = S.doors;
  const doors: [number, number, number] | null = d.length >= 3 ? [d[d.length - 3], d[d.length - 2], d[d.length - 1]] : d.length === 2 ? [d[0], d[0], d[1]] : null;
  const z0 = S.glass[3][0], z1 = S.len / 2 - 0.12;
  const bonnet: [number, number, number, number] | null = z1 - z0 > 0.5 && S.extra !== 'truck' ? [(z0 + dz) * k, S.glass[3][1] * k, (z1 + dz) * k, roofAt(S, z1) * k] : null;
  const boot = ((): [number, number, number, number] | null => {
    const zh = S.glass[0][0] - 0.03, zt = -S.len / 2 + 0.08;
    if (S.rearGlass === false || S.extra === 'truck' || zh - zt < 0.4 || S.glass[0][1] > S.belt + 0.06) return null;
    return [(zh + dz) * k, roofAt(S, zh) * k, (zt + dz) * k, roofAt(S, zt) * k];
  })();
  // (Where the shut lines are drawn; a car with a lid but no lines drawn for it is cut as it was before there were any.)
  const lines = lidLines(S);
  return (shapes[model] = {
    lean: [S.tumble, lines.top * k, lines.crown * k],
    // A rear door's window frame ends with its own pane: at its lower shut line, where a window that runs on has its
    // upright divider (shell.ts rearDivider: the front half of the bar goes with the door, the quarter light behind
    // stays on the body), or at the pillar that stands within 20 cm behind the shut line (the SUVs). No rear door: -100.
    rearFrame: (() => {
      if (!doors || d.length < 3) return -100;
      const z0 = d[d.length - 3], behind = S.pillars.filter((q) => z0 - q > -0.1 && z0 - q < 0.2);
      return ((behind.length ? Math.max(...behind) : z0) + dz) * k;
    })(),
    frame: [0, 1, 2].map((i): [number, number, number] => {
      const a = S.glass[i], b = S.glass[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // (Round the top from the tail forward: inside is on the right of each edge.)
      const nz = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
      return [nz, ny, (nz * (a[0] + dz) + ny * a[1]) * k];
    }),
    lids: {
      bonnet: bonnet ? (lines.bonnet ? [(lines.bonnet.cowl + dz) * k, (lines.bonnet.nose + dz) * k, lines.bonnet.x * k] : [bonnet[0] + 0.02, 100, (S.wid / 2) * k - 0.06]) : null,
      boot: boot ? (lines.boot ? [(lines.boot.deck + dz) * k, (lines.boot.tail + dz) * k, lines.boot.x * k] : [boot[0] - 0.02, -100, (S.wid / 2) * k - 0.06]) : null,
    },
    half: (S.wid / 2) * k,
    sill: Math.max(S.wr + 0.05, S.profile[0][1] + 0.08) * k,
    belt: S.belt * k,
    top: (Math.min(S.glass[1][1], S.glass[2][1]) - 0.02) * k,
    doors: doors ? (doors.map((z) => (z + dz) * k) as [number, number, number]) : null,
    bonnet,
    screen: [((S.glass[2][0] + S.glass[3][0]) / 2 + dz) * k, ((S.glass[2][1] + S.glass[3][1]) / 2) * k],
    back: S.rearGlass === false ? null : [((S.glass[0][0] + S.glass[1][0]) / 2 + dz) * k, ((S.glass[0][1] + S.glass[1][1]) / 2) * k],
    boot,
  });
}

/**
 * The creases folded into a car's bonnet on its fine body (ISSUES V49: the bodies read as blown up, with no hard
 * lines), as shares of the bonnet's half width: a grand car's one spine down the middle, a sports car's pair far out
 * over the wings, the ordinary ones' pair either side of the middle; the smooth-nosed electric cars, the little
 * round ones and the vans none.
 */
function bonnetCreases(S: CarDef): number[] {
  if (S.front === 'closed' || S.front === 'none' || S.extra === 'truck' || S.wid < 1.6) return [];
  if (S.trim === 'chrome') return [0];
  return S.h < 1.3 ? [-0.62, 0.62] : [-0.44, 0.44];
}

/** The roof's height over z (the profile's top there). */
function roofAt(S: CarDef, z: number): number {
  let y = S.belt;
  for (let i = 0; i + 1 < S.profile.length; i++) {
    const [z1, y1] = S.profile[i], [z2, y2] = S.profile[i + 1];
    if ((z - z1) * (z - z2) <= 0 && z1 !== z2) y = Math.max(y, y1 + ((y2 - y1) * (z - z1)) / (z2 - z1));
  }
  return y;
}

/** The driver's hip point, unscaled (on the left: China drives on the right). */
function seatOf(S: CarDef): THREE.Vector3 {
  // Astride a three-wheeler: the rider placed as on an e-bike (traffic's riderOffset), the saddle
  // and the bars set to match.
  if (S.trike) return new THREE.Vector3(0, -0.08, TRIKE_SADDLE + 0.1);
  const T = truckOf(S);
  const top = S.profile.reduce((b, p) => (Math.hypot(p[0] - S.glass[2][0], p[1] - S.glass[2][1]) < Math.hypot(b[0] - S.glass[2][0], b[1] - S.glass[2][1]) ? p : b));
  const hipZ = top[0] - (S.cab ? 0.66 : 0.6);
  const hipY = S.hipY ?? Math.max(S.wr + 0.13, roofAt(S, hipZ) - 1.03);
  return new THREE.Vector3(0.37 * (S.wid / 1.78), hipY, hipZ + (T?.cabZ ?? 0));
}

/** The three-wheelers' saddle (its middle, z) and the scale they're built at (their real size). */
const TRIKE_SADDLE = 0.13;
const scaleOf = (S: CarDef) => (S.trike ? 1 : CAR_SCALE);

/** Every wheel's x and z (unscaled), front first. */
function wheelsOf(S: CarDef): [number, number][] {
  const track = S.wid / 2 - 0.12;
  if (S.trike) return [[0, S.wheels[0]], [0.55, S.wheels[1]], [-0.55, S.wheels[1]]];
  const T = truckOf(S);
  const axles = T ? [S.wheels[0] + T.cabZ, T.rearAxle] : S.wheels;
  return axles.flatMap((z) => [[track, z], [-track, z]] as [number, number][]);
}

function layoutOf(S: CarDef): CarLayout {
  const half = S.wid / 2, L = S.len / 2, T = truckOf(S), truck = !!T, k = scaleOf(S);
  const spots = wheelsOf(S);
  return {
    seat: seatOf(S).multiplyScalar(k),
    ride: !!S.trike,
    spots: spots.map(([x, z]) => [x * k, z * k]),
    exhaust: new THREE.Vector3(-half * 0.55, truck ? 0.5 : (S.profile[0]?.[1] ?? 0.3) - 0.03, truck ? -1.2 : -L + 0.04).multiplyScalar(k),
    hw: (T ? T.hw : half + 0.03) * k,
    hl: (T ? T.hl : L + 0.03) * k,
    track: Math.abs(spots[spots.length - 1][0]) * k,
    wr: S.wr * k,
    axles: [...new Set(spots.map((p) => p[1]))].map((z) => z * k),
  };
}

/** A geometry with nothing in it (a three-wheeler's glass). */
function empty(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aPaint', 1], ['aKind', 1], ['aHy', 1]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(0), size));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.01);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
  return g;
}

function buildCar(S: CarDef): CarGeometry {
  if (S.trike) {
    const body = merge(trikeParts(S, false));
    const far = merge([...trikeParts(S, true), ...wheelsOf(S).map(([x, z]) => part(new THREE.CylinderGeometry(S.wr, S.wr, 0.14, 8, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z))]);
    const distant = merge(trikeParts(S, true, true));
    for (const g of [body, far, distant]) { g.computeBoundingBox(); g.computeBoundingSphere(); }
    const b = indexed(body);
    return { solid: b, solidGreen: b, body: b, glass: indexed(empty()), far: indexed(far), distant: indexed(distant), fine: null };
  }
  const T = truckOf(S), dz = T?.cabZ ?? 0;
  const shell = carShell(S, dz, false, seatOf(S));
  const parts = shell.parts;
  if (T) parts.push(...truckBody(S, T, false));
  const scale = (g: THREE.BufferGeometry) => { g.scale(CAR_SCALE, CAR_SCALE, CAR_SCALE); g.computeBoundingBox(); g.computeBoundingSphere(); return g; };
  const plates = (green: boolean) => shell.plates.map((p) => recolor(p.clone(), green));
  const greenDefault = S.green >= 0.5;
  const body = scale(merge([...parts, ...shell.cabin, ...plates(greenDefault)]));
  if (greenDefault) dropPipe(body);
  const glass = scale(merge(shell.glass));
  // Afar: the simple shell, plain wheels.
  const thin = carShell(S, dz, true, seatOf(S));
  const farParts = [...thin.parts, ...thin.glassSolid, ...thin.plates.map((p) => recolor(p.clone(), greenDefault))];
  if (T) farParts.push(...truckBody(S, T, true));
  for (const [x, z] of wheelsOf(S)) {
    farParts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.22, 10, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z));
    // The tyre's wall and the rim's face on the outside: a lighter ring, dark between the spokes inside it, the hub
    // (one pale disc from the tyre's edge in read as a white plate on the cars in the background, ISSUES V49).
    const sx = Math.sign(x), face = (g: THREE.BufferGeometry, color: string, out: number, kind?: number) => part(g.rotateY(sx * Math.PI / 2), color, x + sx * out, S.wr, z, kind);
    farParts.push(face(new THREE.RingGeometry(S.wr * 0.64, S.wr * 0.985, 10, 1), RUBBER, 0.108));
    farParts.push(face(new THREE.CircleGeometry(S.wr * 0.66, 8), '#8f949a', 0.11, KIND.rim));
    farParts.push(face(new THREE.CircleGeometry(S.wr * 0.52, 8), '#232528', 0.112, KIND.trim));
    farParts.push(face(new THREE.CircleGeometry(S.wr * 0.17, 6), '#8f949a', 0.114, KIND.rim));
  }
  const far = scale(merge(farParts));
  // The parked cars' look with solid glass is only for the dev pages: built when asked for.
  let solid: THREE.BufferGeometry | null = null, solidGreen: THREE.BufferGeometry | null = null;
  const solidOf = (green: boolean) => {
    const g = scale(merge([...parts.map((p) => p.clone()), ...shell.glassSolid.map((p) => p.clone()), ...plates(green)]));
    return green ? dropPipe(g) : g;
  };
  // The fine tier's (ISSUES V49): the same shell cut finer, lit and dirtied by the same heights up the body.
  let fineOnes: { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } | null = null;
  const heightsOf = (g: THREE.BufferGeometry, like: THREE.BufferGeometry) => {
    const box3 = like.boundingBox!, pos = g.getAttribute('position'), hy = g.getAttribute('aHy');
    for (let i = 0; i < pos.count; i++) hy.setX(i, THREE.MathUtils.clamp((pos.getY(i) - box3.min.y) / Math.max(0.01, box3.max.y - box3.min.y), 0, 1));
    return g;
  };
  const fineOf = () => {
    const sh = carShell(S, dz, false, seatOf(S), true);
    const all = [...sh.parts, ...(T ? truckBody(S, T, false) : []), ...sh.cabin, ...sh.plates.map((p) => recolor(p.clone(), greenDefault))];
    let b = heightsOf(scale(merge(all)), body);
    if (greenDefault) dropPipe(b);
    // (The bonnet's and the boot lid's shut lines: grooves along where the lids are cut out of the body.)
    const shape = carShape(CARS.indexOf(S));
    if (shape) b = carveLids(b, shape, bonnetCreases(S));
    return { body: indexed(b), glass: indexed(heightsOf(scale(merge(sh.glass)), glass)) };
  };
  return {
    get solid() { return (solid ??= solidOf(false)); },
    get solidGreen() { return (solidGreen ??= solidOf(true)); },
    body: indexed(body), glass: indexed(glass), far: indexed(far), distant: indexed(coarse(S)),
    get fine() { if (!fineOnes) { fineOnes = adopted.get(S) ?? fineOf(); adopted.delete(S); fineBuilt.add(S); } return fineOnes; },
  };
}

/**
 * What a cab-over carries behind its cab: the delivery truck's yellow box (城市配送), the fire
 * engine's lockers under silver roller doors with a white band (消防救援 119) and a ladder on the
 * roof, the sweeper's white body with 姑苏环卫's green and blue bands (环卫) and two brooms in front
 * of its front wheels. `simple` (afar): the big shapes; `distant`: the body alone.
 */
function truckBody(S: CarDef, T: TruckSpec, simple: boolean, distant = false): THREE.BufferGeometry[] {
  const front = T.cabZ - S.len / 2 - 0.05, end = -T.hl + 0.03, len = front - end, mid = (front + end) / 2;
  const parts: THREE.BufferGeometry[] = [];
  const rearLamps = (y: number, x: number) => {
    parts.push(...[-1, 1].map((s) => box(0.25, 0.12, 0.05, TAIL, s * x, y, end - 0.02, KIND.tail)));
    parts.push(...[-1, 1].map((s) => box(0.1, 0.1, 0.05, AMBER, s * (x + 0.17), y, end - 0.02, KIND.indicator)));
  };
  const rearPlate = (style: number, y: number) => {
    parts.push(box(0.46, 0.15, 0.02, PLATE_EDGE, 0, y, end - 0.015));
    parts.push(plateFace(0.42, 0.12, 0.02, plateCode(style)).rotateY(Math.PI).translate(0, y, end - 0.02));
  };
  switch (T.body) {
    case 'box': {
      parts.push(box(1.2, 0.3, 5.2, DARK, 0, 0.72, -0.3), box(2.1, 2.15, 4.2, '#f6c62e', 0, 1.95, -1.0, KIND.trim));
      if (simple) break;
      parts.push(box(2.12, 0.08, 4.22, '#d9a51c', 0, 0.92, -1.0, KIND.trim));
      parts.push(box(0.04, 2.0, 0.02, '#9a9ea3', 0, 1.95, -3.11));
      rearLamps(1.0, 0.8);
      rearPlate(PLATE_STYLE.green, 0.75);
      // 城市配送 down each side of the box, and 新能源 · 古城通行 under it; mud flaps behind the wheels.
      for (const s of [-1, 1]) parts.push(sideSign('delivery', s, 1.05, 2.2, -1.0, 2.6, 0.72), sideSign('green', s, 1.05, 1.5, -1.0, 2.4, 0.28));
      for (const s of [-1, 1]) parts.push(box(0.3, 0.32, 0.015, '#151515', s * 0.85, 0.36, T.rearAxle - 0.55));
      break;
    }
    case 'fire': {
      const W = 2.36, y0 = 0.78, y1 = 2.72;
      parts.push(box(1.1, 0.3, T.hl * 2 - 0.4, DARK, 0, 0.7, (T.cabZ + S.len / 2 - T.hl) / 2));
      parts.push(box(W, y1 - y0, len, BODY, 0, (y0 + y1) / 2, mid));
      if (distant) break;
      // The white band along the top with the words, a black step along the bottom.
      parts.push(box(W + 0.012, 0.2, len - 0.04, '#f4f4f2', 0, y1 - 0.2, mid, KIND.trim));
      parts.push(box(W + 0.03, 0.12, len, '#232427', 0, y0 + 0.06, mid));
      // The ladder on the roof, over the cab.
      const lz0 = end + 0.3, lz1 = T.cabZ + 0.5, ly = Math.max(y1, S.h) + 0.14;
      for (const x of [-0.36, 0.36]) parts.push(box(0.06, 0.08, lz1 - lz0, '#c9cdd1', x, ly, (lz0 + lz1) / 2, KIND.chrome));
      if (simple) break;
      for (let z = lz0 + 0.15; z < lz1; z += 0.32) parts.push(box(0.7, 0.03, 0.03, '#c9cdd1', 0, ly, z, KIND.chrome));
      for (const z of [lz0 + 0.2, (lz0 + lz1) / 2, lz1 - 0.3]) for (const x of [-0.36, 0.36]) parts.push(box(0.05, ly - y1, 0.05, '#2a2b2e', x, (ly + y1) / 2, z));
      for (const s of [-1, 1]) {
        // Three lockers a side under silver roller doors, ribbed.
        for (let k = 0; k < 3; k++) {
          const dzk = len / 3, zc = front - dzk * (k + 0.5);
          parts.push(box(0.02, 1.36, dzk - 0.14, '#b9bec4', s * (W / 2 + 0.008), 1.6, zc, KIND.chrome));
          for (let r = 0; r < 9; r++) parts.push(box(0.024, 0.01, dzk - 0.16, '#80868d', s * (W / 2 + 0.01), 0.98 + r * 0.15, zc));
          parts.push(box(0.03, 0.04, 0.25, '#2a2b2e', s * (W / 2 + 0.02), 0.95, zc));
        }
        parts.push(sideSign('fire', s, W / 2 + 0.006, y1 - 0.2, mid, 2.7, 0.18));
      }
      // The back: red and white chevrons low down, lamps, the white 应急 plate.
      for (let k = 0; k < 8; k++) parts.push(box(0.28, 0.16, 0.02, k % 2 ? '#f4f4f2' : '#c3141b', -W / 2 + 0.15 + k * 0.296, 0.98, end - 0.015, KIND.trim));
      rearLamps(1.25, 0.85);
      rearPlate(PLATE_STYLE.emergency, 0.7);
      parts.push(box(0.5, 1.4, 0.03, '#b9bec4', 0, 1.85, end - 0.015, KIND.chrome));
      break;
    }
    case 'sweeper': {
      const W = 1.7, y0 = 0.55, y1 = 1.95;
      parts.push(box(0.9, 0.25, T.hl * 2 - 0.4, DARK, 0, 0.5, (T.cabZ + S.len / 2 - T.hl) / 2));
      parts.push(box(W, y1 - y0, len, BODY, 0, (y0 + y1) / 2, mid));
      if (distant) break;
      // 姑苏环卫's livery (Baidu image 「姑苏环卫增加雾炮车作业频次」, V23): white, with a lime green and a
      // blue band slanting up and back across each side.
      for (const sx of [-1, 1]) {
        for (const [color, a, b] of [['#86c341', 0.05, 0.42], ['#2a5fae', 0.42, 0.7]] as const) {
          const za = front - len * a, zb = front - len * b, lean = len * 0.28;
          const band = new THREE.Shape([new THREE.Vector2(za, y0 + 0.02), new THREE.Vector2(zb, y0 + 0.02), new THREE.Vector2(zb - lean, y1 - 0.02), new THREE.Vector2(za - lean, y1 - 0.02)].map((v) => new THREE.Vector2(sx > 0 ? -v.x : v.x, v.y)));
          parts.push(part(new THREE.ShapeGeometry(band).rotateY((sx * Math.PI) / 2), color, sx * (W / 2 + 0.006), 0, 0, KIND.trim));
        }
      }
      // Two brooms turning in front of the front wheels.
      const bz = S.wheels[0] + T.cabZ + 0.48;
      for (const s of [-1, 1]) {
        parts.push(part(new THREE.CylinderGeometry(0.3, 0.32, 0.07, simple ? 8 : 16), '#c2482a', s * (W / 2 - 0.12), 0.06, bz));
        if (!simple) parts.push(beam([s * (W / 2 - 0.12), 0.1, bz], [s * 0.4, 0.45, bz - 0.25], 0.05, 0.05, '#3a3c40'));
      }
      if (simple) break;
      for (const s of [-1, 1]) parts.push(sideSign('sanitation', s, W / 2 + 0.01, 1.62, front - len * 0.16, 0.5, 0.25));
      // The hopper's door at the back, a water tank's filler, lamps, the green plate.
      parts.push(box(W - 0.2, 1.1, 0.02, '#d9dad6', 0, 1.25, end - 0.012));
      parts.push(box(0.012, 1.1, 0.025, '#7d838a', 0, 1.25, end - 0.02));
      rearLamps(0.85, 0.6);
      rearPlate(PLATE_STYLE.green, 0.65);
      break;
    }
    case 'container':
    case 'lorry': {
      // The chassis rails, a third axle's wheels (static) ahead of the driven one, the box: a container on the bed
      // (ribbed sides, doors and locking bars at the back) or the lorry's own ribbed box.
      const W = 2.44, y0 = T.body === 'container' ? 1.32 : 1.2, y1 = T.top;
      parts.push(box(1.0, 0.32, T.hl * 2 - 0.5, DARK, 0, 0.82, (T.cabZ + S.len / 2 - T.hl) / 2));
      if (T.body === 'container') parts.push(box(2.3, 0.14, len, '#2a2b2e', 0, y0 - 0.08, mid));
      parts.push(box(W, y1 - y0, len - 0.1, BODY, 0, (y0 + y1) / 2, mid - 0.05));
      const z3 = T.rearAxle + 1.3;
      for (const sx of [-1, 1]) parts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.32, simple ? 8 : 14).rotateZ(Math.PI / 2), RUBBER, sx * (S.wid / 2 - 0.14), S.wr, z3));
      if (distant) break;
      // Mudguards over the rear wheels, side guard rails between the axles.
      for (const sx of [-1, 1]) for (const z of [T.rearAxle, z3]) parts.push(box(0.36, 0.05, 1.1, '#202124', sx * (S.wid / 2 - 0.14), S.wr * 2 + 0.08, z));
      for (const sx of [-1, 1]) parts.push(box(0.04, 0.08, (T.cabZ - S.len / 2) - (z3 + 0.6), '#9a9ea3', sx * (S.wid / 2 - 0.02), 0.75, ((T.cabZ - S.len / 2) + z3 + 0.6) / 2));
      if (simple) break;
      // The ribs down each side and across the roof edge; the back's doors.
      const rib = T.body === 'container' ? 0.28 : 0.6;
      for (let z = end + 0.15; z < front - 0.1; z += rib) for (const sx of [-1, 1]) parts.push(box(0.03, y1 - y0 - 0.1, 0.06, BODY, sx * (W / 2 + 0.012), (y0 + y1) / 2, z, KIND.trim));
      for (const sx of [-1, 1]) parts.push(box(0.05, 0.1, len - 0.1, '#e9e9e6', sx * (W / 2 + 0.02), y1 - 0.06, mid - 0.05, KIND.trim));
      parts.push(box(0.02, y1 - y0 - 0.2, 0.02, '#2a2b2e', 0, (y0 + y1) / 2, end - 0.06));
      for (const x of [-0.75, -0.35, 0.35, 0.75]) parts.push(box(0.04, y1 - y0 - 0.15, 0.04, '#a9adb1', x, (y0 + y1) / 2, end - 0.07, KIND.chrome));
      rearLamps(0.95, 0.95);
      rearPlate(PLATE_STYLE.big, 0.8);
      break;
    }
    case 'crane': {
      // Chassis, the slewing deck at the back with its counterweight and the operator's little cab, the boom laid
      // forward over the driver's cab on a rest, the hook block at its tip; folded outriggers by the axles.
      const Y = '#f0b51c';
      parts.push(box(1.0, 0.36, T.hl * 2 - 0.4, DARK, 0, 0.85, (T.cabZ + S.len / 2 - T.hl) / 2));
      parts.push(box(2.4, 0.5, len - 0.2, Y, 0, 1.3, mid - 0.1));
      const dz = end + 2.0;
      parts.push(box(2.2, 1.1, 2.6, Y, 0, 2.05, dz));
      parts.push(box(2.3, 0.9, 0.7, '#3a3c40', 0, 1.9, end + 0.4));
      parts.push(box(0.9, 1.3, 1.2, Y, 0.75, 2.6, dz + 0.6));
      // The boom: from the deck forward and a little down to its rest just behind the driver's cab.
      const tip = T.cabZ + S.len / 2 + 0.4, by0 = 2.9, by1 = 3.25;
      parts.push(beam([-0.25, by0, dz], [-0.25, by1, tip], 0.62, 0.7, Y));
      for (const sx of [-1, 1]) parts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.34, simple ? 8 : 14).rotateZ(Math.PI / 2), RUBBER, sx * (S.wid / 2 - 0.14), S.wr, T.rearAxle + 1.35));
      if (distant) break;
      parts.push(box(0.1, 1.5, 0.1, '#2a2b2e', -0.25, 2.25, T.cabZ - S.len / 2 - 0.2));
      for (const sx of [-1, 1]) for (const z of [T.rearAxle - 0.9, T.cabZ - S.len / 2 - 0.4]) parts.push(box(0.5, 0.3, 0.35, '#2a2b2e', sx * 1.25, 0.95, z));
      if (simple) break;
      parts.push(box(0.3, 0.5, 0.25, '#2a2b2e', -0.25, by1 - 0.6, tip + 0.05));
      parts.push(box(0.02, 0.5, 0.02, '#1a1a1a', -0.25, by1 - 0.2, tip + 0.05));
      parts.push(box(0.92, 0.75, 0.05, '#4a5560', 0.75, 2.75, dz + 1.22));
      for (let k = 0; k < 8; k++) parts.push(box(0.26, 0.14, 0.02, k % 2 ? '#1a1a1a' : Y, -1.05 + k * 0.3, 1.0, end - 0.015, KIND.trim));
      rearLamps(1.25, 0.95);
      rearPlate(PLATE_STYLE.big, 0.8);
      break;
    }
  }
  return parts;
}

/** A copy of a car's geometry with its plates blue or green (for the parked cars, all in one batch); green, no tailpipe. */
export const withPlates = (g: THREE.BufferGeometry, green: boolean): THREE.BufferGeometry => {
  const out = recolor(g.clone(), green);
  return green ? dropPipe(out) : out;
};

/** A car's tailpipe taken off (a new-energy car: green plates): its triangles shrunk to nothing, in place. */
function dropPipe(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position'), kind = g.getAttribute('aKind');
  for (let i = 0; i < pos.count; i++) if (kind.getX(i) === KIND.pipe) pos.setXYZ(i, 0, 0, 0);
  pos.needsUpdate = true;
  return g;
}

/** Plates (KIND.plate): blue or green as built; the shader can switch them per car (vehicleMaterial). */
function recolor(g: THREE.BufferGeometry, green: boolean): THREE.BufferGeometry {
  const col = g.getAttribute('color'), kind = g.getAttribute('aKind');
  for (let i = 0; i < col.count; i++) if (kind.getX(i) === KIND.plate && col.getZ(i) < plateCode(PLATE_STYLE.big) - 1e-4) col.setZ(i, plateCode(green ? PLATE_STYLE.green : PLATE_STYLE.blue));
  return g;
}

/**
 * A three-wheeler (docs/art-style.html 三轮车), nose along +z, its wheels apart (wheelsOf): the front
 * half an e-bike's (a leg shield and fairing in the paint, the headlamp, bars, a footboard, the
 * saddle), a frame back to the rear axle, and behind the rider a closed parcel box (`express`) or an
 * open bed with cartons in it (`cargo`). The saddle and bars stand to the rider as on an e-bike, so
 * the rider sits it in the same pose. `simple`: the big shapes only, for afar; `distant` fewer still.
 */
function trikeParts(S: CarDef, simple: boolean, distant = false): THREE.BufferGeometry[] {
  if (S.trike === 'pedicab') return pedicabParts(S, simple, distant);
  const zs = TRIKE_SADDLE, fz = S.wheels[0], rz = S.wheels[1], wr = S.wr;
  const parts: THREE.BufferGeometry[] = [];
  const prof = (pts: P[], w: number, color: string) => {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 2 }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0);
    return part(g, color);
  };
  // Leg shield up from the footboard to the fairing round the head of the bars.
  parts.push(prof([[zs + 0.48, 0.3], [zs + 0.66, 0.32], [zs + 0.82, 0.62], [zs + 0.88, 0.98], [zs + 0.78, 1.03], [zs + 0.68, 0.8], [zs + 0.52, 0.42]], 0.46, BODY));
  // The saddle on the body under it; the footboard between.
  parts.push(prof([[zs + 0.3, 0.3], [zs + 0.32, 0.42], [zs + 0.26, 0.8], [zs - 0.26, 0.81], [zs - 0.3, 0.6], [zs - 0.26, 0.3]], 0.42, BODY));
  parts.push(prof([[zs + 0.28, 0.8], [zs - 0.26, 0.8], [zs - 0.28, 0.84], [zs - 0.22, 0.88], [zs + 0.22, 0.88], [zs + 0.3, 0.84]], 0.34, DARK));
  if (!distant) parts.push(box(0.44, 0.08, 0.5, BODY, 0, 0.29, zs + 0.42));
  // The frame back to the rear axle, the axle.
  parts.push(box(0.16, 0.08, zs - rz + 0.5, DARK, 0, 0.3, (zs + rz - 0.5) / 2));
  if (!distant) parts.push(box(1.1, 0.07, 0.07, DARK, 0, wr, rz));
  const lamp = box(0.2, 0.08, 0.03, LIGHT, 0, 1.06, zs + 0.92, KIND.lamp);
  if (!simple) {
    // Fairing over the bars, its lamp, running light and indicators.
    parts.push(prof([[zs + 0.66, 0.98], [zs + 0.88, 1.0], [zs + 0.9, 1.1], [zs + 0.8, 1.16], [zs + 0.64, 1.14]], 0.42, BODY));
    parts.push(lamp, box(0.14, 0.02, 0.02, DRL, 0, 1.115, zs + 0.9, KIND.drl));
    for (const s of [-1, 1]) parts.push(box(0.05, 0.035, 0.035, AMBER, s * 0.18, 1.06, zs + 0.9, KIND.indicator));
    // Fork, front mudguard, bars with grips and mirrors, the rubber mat.
    for (const s of [-1, 1]) parts.push(beam([s * 0.07, wr, fz], [s * 0.05, 0.84, fz - 0.16], 0.035, 0.035, TRIM));
    parts.push(beam([0, 0.84, fz - 0.16], [0, 1.15, zs + 0.8], 0.04, 0.04, TRIM));
    parts.push(prof([[fz - 0.24, 0.46], [fz, 0.56], [fz + 0.22, 0.5], [fz + 0.24, 0.45], [fz, 0.51], [fz - 0.22, 0.43]], 0.15, BODY));
    parts.push(beam([-0.32, 1.17, zs + 0.8], [0.32, 1.17, zs + 0.8], 0.03, 0.03, TRIM));
    for (const s of [-1, 1]) {
      parts.push(box(0.1, 0.04, 0.04, RUBBER, s * 0.31, 1.17, zs + 0.8));
      parts.push(beam([s * 0.24, 1.18, zs + 0.8], [s * 0.3, 1.42, zs + 0.77], 0.015, 0.015, TRIM));
      parts.push(box(0.11, 0.08, 0.02, DARK, s * 0.31, 1.45, zs + 0.77));
    }
    parts.push(box(0.36, 0.02, 0.44, RUBBER, 0, 0.34, zs + 0.42));
  } else if (!distant) parts.push(lamp);
  const back = S.trike === 'express' ? -1.5 : -1.53;
  const tail = (y: number) => {
    if (simple) return;
    for (const s of [-1, 1]) {
      parts.push(box(0.12, 0.08, 0.02, TAIL, s * 0.45, y, back - 0.01, KIND.tail));
      parts.push(box(0.07, 0.06, 0.02, AMBER, s * 0.32, y, back - 0.01, KIND.indicator));
    }
  };
  if (S.trike === 'express') {
    // The parcel box, a green band round it, 快递 on the sides and the back, the doors' seam.
    const bz = (zs - 0.28 + back) / 2, bd = zs - 0.28 - back;
    parts.push(box(1.12, 1.05, bd, BODY, 0, 1.125, bz));
    if (distant) return parts;
    parts.push(box(1.16, 0.06, bd + 0.04, DARK, 0, 0.58, bz));
    parts.push(box(1.124, 0.12, bd + 0.004, '#2f6d4f', 0, 0.86, bz, KIND.trim));
    if (!simple) {
      for (const s of [-1, 1]) parts.push(sideSign('express', s, 0.56, 1.28, bz, 0.62, 0.31));
      parts.push(plateFace(0.5, 0.25, 0.004, signCode('express')).rotateY(Math.PI).translate(0, 1.3, back - 0.003));
      parts.push(box(0.012, 0.9, 0.01, '#5a5c60', 0, 1.13, back - 0.004));
    }
    tail(0.72);
  } else if (S.trike === 'clean') {
    // A cleaner's: a low open bed, a white toolbox (道路保洁) at its front, two blue bins behind with
    // a bamboo broom and long tongs stuck in; a white canopy on posts over the rider and a windscreen.
    const bz = (zs - 0.26 + back) / 2, bd = zs - 0.26 - back;
    parts.push(box(1.15, 0.05, bd, BODY, 0, 0.6, bz));
    for (const [w, d, x, z] of [[1.15, 0.04, 0, back + 0.02], [0.04, bd, 0.56, bz], [0.04, bd, -0.56, bz]]) parts.push(box(w, 0.18, d, BODY, x, 0.71, z));
    parts.push(box(1.0, 0.42, 0.4, '#f4f4f1', 0, 0.84, zs - 0.5));
    if (!distant) for (const x of [-0.27, 0.27]) parts.push(part(new THREE.CylinderGeometry(0.23, 0.2, 0.7, simple ? 8 : 14), '#2c63b6', x, 0.98, back + 0.32, KIND.trim));
    // The canopy and its posts, the windscreen in front of the bars.
    parts.push(box(0.98, 0.04, 1.25, '#f1f1ee', 0, 1.98, zs + 0.15));
    for (const [x, z] of [[-0.45, zs - 0.42], [0.45, zs - 0.42]]) parts.push(beam([x, 0.62, z], [x, 1.97, z + 0.05], 0.035, 0.035, '#c9ccd0'));
    if (!distant) parts.push(box(0.7, 0.62, 0.02, GLASS, 0, 1.52, zs + 0.84, KIND.glass), box(0.74, 0.04, 0.04, '#c9ccd0', 0, 1.84, zs + 0.84));
    if (!simple) {
      parts.push(plateFace(0.56, 0.12, 0.004, signCode('sweep')).rotateY(Math.PI / 2).translate(0.502, 0.86, zs - 0.5));
      parts.push(plateFace(0.56, 0.12, 0.004, signCode('sweep')).rotateY(-Math.PI / 2).translate(-0.502, 0.86, zs - 0.5));
      // The broom (a bamboo handle, a fan of twigs) and the tongs, stuck up out of the bins.
      parts.push(beam([0.27, 0.9, back + 0.32], [0.33, 2.0, back + 0.1], 0.03, 0.03, '#c9a76a'));
      parts.push(part(new THREE.ConeGeometry(0.16, 0.45, 6).rotateX(Math.PI), '#a7884e', 0.35, 2.15, back + 0.05));
      parts.push(beam([-0.27, 0.9, back + 0.32], [-0.3, 1.75, back + 0.2], 0.018, 0.018, '#9aa0a6'));
    }
    tail(0.66);
  } else {
    // The open bed: a floor and four low sides in the paint, the cartons in it.
    const bz = (zs - 0.26 + back) / 2, bd = zs - 0.26 - back;
    parts.push(box(1.2, 0.05, bd, BODY, 0, 0.62, bz));
    if (!distant) parts.push(box(1.0, 0.08, bd - 0.05, DARK, 0, 0.56, bz));
    for (const [w, d, x, z] of [[1.2, 0.04, 0, back + 0.02], [1.2, 0.04, 0, zs - 0.28], [0.04, bd, 0.58, bz], [0.04, bd, -0.58, bz]]) parts.push(box(w, 0.3, d, BODY, x, 0.79, z));
    if (!distant) {
      for (const [x, z, c, r] of [[-0.25, -0.3, 0.42, 0.3], [0.22, -0.25, 0.4, -0.2], [0, 0.25, 0.38, 0.1], [-0.05, -0.27, 0.36, 0.5]] as const) {
        const y = 0.645 + (x === -0.05 ? 0.42 : 0) + c / 2;
        parts.push(part(new THREE.BoxGeometry(c, c, c * 1.2).rotateY(r), '#b48a5a', x, y, bz + z, KIND.trim));
        if (!simple) parts.push(part(new THREE.BoxGeometry(c + 0.004, 0.05, c * 1.2 + 0.004).rotateY(r), '#c9a06c', x, y + c / 2 - 0.02, bz + z, KIND.trim));
      }
    }
    tail(0.78);
  }
  return parts;
}

/** A pedicab's bicycle front sits this far forward of a shared bike's (its frame on BIKE's numbers: pedalPose fits it). */
export const PEDICAB_SHIFT = 0.45;

/**
 * A tourist pedicab (人力三轮, about 平江路, 山塘街, 观前街): a bicycle's front half (on BIKE's numbers,
 * PEDICAB_SHIFT forward) pedalled by its rider, behind them a two-seat bench in red with a folding
 * hood over it and a footrest, on two wheels. `simple`: the big shapes; `distant` fewer still.
 */
function pedicabParts(S: CarDef, simple: boolean, distant: boolean): THREE.BufferGeometry[] {
  const dz = PEDICAB_SHIFT, [by, bz] = BIKE_NUMBERS.bb, [sy, sz] = BIKE_NUMBERS.saddle, rz = S.wheels[1];
  const parts: THREE.BufferGeometry[] = [];
  const red = '#a3242a', hood = '#b52a2c';
  // The bench and its back, the hood over it on its hoops, the footrest in front of it.
  parts.push(box(1.0, 0.12, 0.5, red, 0, 0.72, rz + 0.02, KIND.trim), box(1.02, 0.42, 0.08, red, 0, 0.98, rz - 0.24, KIND.trim));
  parts.push(box(1.06, 0.3, 0.62, BODY, 0, 0.5, rz + 0.02));
  if (distant) return parts;
  const hoop = (z: number, h: number) => { for (const x of [-0.52, 0.52]) parts.push(beam([x, 0.78, z], [x, h, z - 0.05], 0.025, 0.025, DARK)); parts.push(beam([-0.52, h, z - 0.05], [0.52, h, z - 0.05], 0.025, 0.025, DARK)); };
  hoop(rz - 0.1, 1.79);
  // The hood: a half-round across the bench from over its front edge round to straight down behind (its axis across the pedicab).
  const hoodG = new THREE.CylinderGeometry(0.55, 0.55, 1.08, simple ? 5 : 10, 1, true, Math.PI * 0.32, Math.PI * 0.68).rotateZ(Math.PI / 2);
  parts.push(part(hoodG, hood, 0, 1.25, rz - 0.06, KIND.trim));
  // Its lining, the same turned inside out (mirrored across: its faces then face in).
  if (!simple) parts.push(part(hoodG.clone().scale(-1, 0.985, 0.985), '#7a1c1e', 0, 1.25, rz - 0.06, KIND.trim));
  parts.push(box(0.9, 0.04, 0.32, '#2a2b2e', 0, 0.42, rz + 0.48));
  // The frame from the rear axle forward to the bicycle's.
  parts.push(beam([0, 0.42, rz + 0.3], [0, by, bz + dz], 0.06, 0.06, BODY), box(1.12, 0.06, 0.06, DARK, 0, S.wr, rz));
  // The bicycle's front half: head tube, fork, bars, saddle, the chain case on the right.
  parts.push(beam([0, 0.86, 0.4 + dz], [0, by, bz + dz], 0.045, 0.045, BODY), beam([0, by, bz + dz], [0, sy - 0.05, sz + dz + 0.02], 0.04, 0.04, BODY));
  for (const x of [-0.035, 0.035]) parts.push(beam([x, 0.86, 0.42 + dz], [x * 1.3, S.wr, BIKE_NUMBERS.front + dz], 0.025, 0.025, '#9b9ea2'));
  parts.push(beam([-BIKE_NUMBERS.gripX - 0.03, BIKE_NUMBERS.grip[0], BIKE_NUMBERS.grip[1] + dz], [BIKE_NUMBERS.gripX + 0.03, BIKE_NUMBERS.grip[0], BIKE_NUMBERS.grip[1] + dz], 0.024, 0.024, DARK));
  parts.push(beam([0, 0.86, 0.4 + dz], [0, BIKE_NUMBERS.grip[0], BIKE_NUMBERS.grip[1] + dz + 0.04], 0.03, 0.03, DARK));
  parts.push(box(0.16, 0.06, 0.28, DARK, 0, sy, sz + dz));
  if (!simple) {
    parts.push(box(0.025, 0.1, 0.46, BODY, -0.075, 0.285, bz + dz - 0.24));
    parts.push(box(0.08, 0.06, 0.04, LIGHT, 0, 0.9, 0.46 + dz, KIND.lamp));
    for (const s of [-1, 1]) parts.push(box(0.1, 0.05, 0.02, TAIL, s * 0.45, 0.45, rz - 0.3, KIND.tail));
  }
  return parts;
}

/** A car a long way off (beyond the parked cars' detail distance): a box for the body, one for the glasshouse, lamps, wheels. */
function coarse(S: CarDef): THREE.BufferGeometry {
  const T = truckOf(S);
  const L = S.len, W = S.wid, top = Math.max(...S.profile.map((p) => p[1]));
  const parts: THREE.BufferGeometry[] = [];
  const dz = T?.cabZ ?? 0;
  const gz0 = Math.min(S.glass[0][0], S.glass[1][0]), gz1 = Math.max(S.glass[2][0], S.glass[3][0]);
  const low = S.profile[0][1];
  parts.push(box(W * 0.98, S.belt - low, L * 0.96, BODY, 0, (S.belt + low) / 2, dz));
  parts.push(box(W * 0.88, top - S.belt, gz1 - gz0, GLASS, 0, (top + S.belt) / 2, (gz0 + gz1) / 2 + dz));
  for (const s of [-1, 1]) parts.push(box(0.36, 0.12, 0.05, LIGHT, s * W * 0.33, S.lampY ?? 0.73, L / 2 + dz, KIND.lamp));
  if (T) parts.push(...truckBody(S, T, true, true));
  const axles = T ? [S.wheels[0] + T.cabZ, T.rearAxle] : S.wheels;
  for (const x of [W / 2 - 0.12, -(W / 2 - 0.12)]) for (const z of axles) parts.push(part(new THREE.CylinderGeometry(S.wr, S.wr, 0.22, 6, 1, true).rotateZ(Math.PI / 2), RUBBER, x, S.wr, z));
  const g = merge(parts);
  g.scale(CAR_SCALE, CAR_SCALE, CAR_SCALE);
  return g;
}

/** Which model a parked car at a map point is (the same every time the town is built). */
export function parkedModel(x: number, y: number): number {
  let h = Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(y * 10) | 0, 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const r = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return pick(r, (c) => c.parked);
}

/** A model for a car joining the traffic. */
export function trafficModel(r = Math.random()): number {
  return pick(r, (c) => c.traffic);
}

function pick(r: number, weight: (c: CarDef) => number): number {
  const total = CARS.reduce((s, c) => s + weight(c), 0);
  let t = r * total;
  for (let i = 0; i < CARS.length; i++) {
    t -= weight(CARS[i]);
    if (t < 0) return i;
  }
  return 0;
}

/** A car of `model`'s rim style. */
export const rimOf = (model: number): Rim => (CARS[model] ?? CARS[0]).rim ?? 'five';

/** A car on duty (police, ambulance, fire, sanitation): plain inside, clean glass. */
export const onDuty = (S: CarDef): boolean => !!S.beacons || S.plateStyle !== undefined || S.id === 'sweeper';

/**
 * A car's traits (traits.ts) drawn with `rnd`: its age within its kind's, its window film (the
 * SUVs, MPVs and grand cars mostly with dark glass behind, a taxi's light at most, a duty vehicle's
 * clear), and what it carries: the stickers in the windscreen (most), a learner's sign (a few new
 * drivers), a charm on the mirror, bags on the back seat, tissues on the shelf, a phone on the dash.
 */
export function carTraits(model: number, rnd: () => number, green: boolean): number {
  const S = CARS[model] ?? CARS[0];
  const [a0, a1] = S.age ?? [0.1, 0.75];
  const age = Math.round((a0 + (a1 - a0) * rnd() ** 1.3) * 7);
  const duty = onDuty(S), big = S.h > 1.6 || S.trim === 'chrome', taxi = S.extra === 'taxi';
  const r = rnd();
  const tint = duty ? 0 : taxi ? (r < 0.5 ? 1 : 0) : big ? (r < 0.5 ? 2 : r < 0.72 ? 3 : r < 0.88 ? 1 : 0) : r < 0.22 ? 2 : r < 0.35 ? 3 : r < 0.65 ? 1 : 0;
  let props = 0;
  const p = (slot: number, chance: number) => { if (rnd() < chance) props |= 1 << slot; };
  if (!S.trike && !duty && S.lane !== 'walk') {
    p(PROP.stickers, taxi ? 1 : 0.55 + 0.4 * (age / 7));
    p(PROP.learner, taxi ? 0 : age < 2 ? 0.1 : 0.02);
    p(PROP.charm, taxi ? 0.6 : 0.35);
    p(PROP.handbag, taxi ? 0 : 0.12);
    p(PROP.shopping, taxi ? 0 : 0.1);
    p(PROP.shelf, 0.3);
    p(PROP.backpack, taxi ? 0 : 0.08);
    p(PROP.phone, taxi ? 0.9 : 0.3);
  }
  return packTraits({ age, green, tint, props });
}

/** A little random stream from a map point, the same every time (a parked car's looks). */
export function placeRandom(x: number, y: number, salt = 0): () => number {
  let h = (Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(y * 10) | 0, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether a car of `model` with this random draw has green plates (and so no exhaust). */
export const isGreen = (model: number, r: number): boolean => r < (CARS[model] ?? CARS[0]).green;
