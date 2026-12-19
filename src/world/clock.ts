// The game's clock and the light it brings (art-style「昼夜、天气、季节」, ROADMAP phase 8): one real
// second is one game minute, a day in 24 minutes. The sun rises and sets as in Suzhou on the day's
// date, and the sun, the sky light, the sky, the fog and everything that lights up after dark follow it.
import * as THREE from 'three';

/** Game minutes per real second (art-style: 现实 1 秒 = 游戏 1 分钟). */
export const MINUTES_PER_SECOND = 1;
/** Suzhou's latitude (°). */
const LATITUDE = 31.3;
/** The evening's blue hour between the dusk and the night (LOOKS.twilight); `?rtwi=0` as before. */
const TWILIGHT = typeof location === 'undefined' || new URLSearchParams(location.search).get('rtwi') !== '0';
/** The night's sky darker, as photographed (ISSUES B274); `?rnight=0` as before (B125). */
const NIGHT_SKY_NEW = typeof location === 'undefined' || new URLSearchParams(location.search).get('rnight') !== '0';

/**
 * Sunrise and sunset in Suzhou (minutes after midnight, Beijing time) at the solstices and equinoxes,
 * from the design doc; days between are interpolated (art-style「日出日落照苏州」).
 */
const SUN_DAYS: [day: number, rise: number, set: number][] = [
  [79, 5 * 60 + 55, 18 * 60 + 5],
  [172, 4 * 60 + 50, 19 * 60 + 5],
  [266, 5 * 60 + 55, 18 * 60 + 5],
  [355, 6 * 60 + 50, 17 * 60 + 5],
];

/**
 * A share by the hour of day (ISSUES P66): `table` gives it at each whole hour 0–23, straight between; read at
 * `minutes` past midnight. For how many people and vehicles are out at each time of day.
 */
export function hourShare(table: readonly number[], minutes: number): number {
  const h = (((minutes / 60) % 24) + 24) % 24, i = Math.floor(h), t = h - i;
  return table[i] + (table[(i + 1) % 24] - table[i]) * t;
}

/** Day of the year (0 = 1 January) of a date. */
export function dayOfYear(date: Date): number {
  return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86400000);
}

/** Sunrise and sunset (minutes) on a day of the year. */
export function sunTimes(day: number): { rise: number; set: number } {
  const n = SUN_DAYS.length;
  for (let i = 0; i < n; i++) {
    const [d0, r0, s0] = SUN_DAYS[i];
    const [d1raw, r1, s1] = SUN_DAYS[(i + 1) % n];
    const d1 = d1raw <= d0 ? d1raw + 365 : d1raw;
    const d = day < d0 ? day + 365 : day;
    if (d >= d0 && d <= d1) {
      const t = (d - d0) / (d1 - d0);
      return { rise: r0 + (r1 - r0) * t, set: s0 + (s1 - s0) * t };
    }
  }
  return { rise: SUN_DAYS[0][1], set: SUN_DAYS[0][2] };
}

/**
 * Where the sun is at `minutes` on `day`: its elevation and its bearing (degrees, from north, clockwise).
 * The sun's path through the day is the real one for the latitude, stretched to meet the design doc's
 * sunrise and sunset.
 */
export function sunAt(day: number, minutes: number): { elevation: number; azimuth: number } {
  const { rise, set } = sunTimes(day);
  const rad = THREE.MathUtils.DEG2RAD;
  const decl = 23.44 * Math.sin((2 * Math.PI * (day - 80)) / 365) * rad, lat = LATITUDE * rad;
  // The hour angle at sunset, and the hour angle now on the same scale.
  const h0 = Math.acos(THREE.MathUtils.clamp(-Math.tan(lat) * Math.tan(decl), -1, 1));
  const noon = (rise + set) / 2;
  let dm = minutes - noon;
  if (dm > 720) dm -= 1440;
  if (dm < -720) dm += 1440;
  const h = (dm / ((set - rise) / 2)) * h0;
  const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(h);
  const el = Math.asin(THREE.MathUtils.clamp(sinEl, -1, 1));
  const cosAz = (Math.sin(decl) - Math.sin(el) * Math.sin(lat)) / Math.max(1e-6, Math.cos(el) * Math.cos(lat));
  let az = Math.acos(THREE.MathUtils.clamp(cosAz, -1, 1)) / rad;
  if (Math.sin(h) > 0) az = 360 - az;
  return { elevation: el / rad, azimuth: az };
}

/** The light of one time of day (art-style TIMES; the day's is the game's own daylight since phase 0). */
interface Look {
  sun: string; sunI: number;
  sky: string; ground: string; skyI: number;
  top: string; horizon: string; cloud: string; fog: string;
}
const LOOKS: Record<'day' | 'dawn' | 'dusk' | 'twilight' | 'night', Look> = {
  // Sky bluer overhead and at the frame's top, the haze the blue-grey the user chose in B85 (ISSUES B95; the old
  // top #6f9bc9 / horizon #b3c2ce / fog #a7b8c8 came out grey-white after the ACES grade).
  day: { sun: '#fff0d6', sunI: 4.2, sky: '#c9d6e2', ground: '#8a826f', skyI: 1.5, top: '#5a8fc8', horizon: '#9db4ca', cloud: '#ffffff', fog: '#8fa7c2' },
  // Low orange sun, long shadows; a pale pink-grey sky, the haze a little warm.
  dawn: { sun: '#ffcf9e', sunI: 2.4, sky: '#c9d0dc', ground: '#7a7060', skyI: 1.1, top: '#9eabc4', horizon: '#e4cdbc', cloud: '#f6dccb', fog: '#d9cfc6' },
  // The sun on the horizon, orange-red; an orange-pink sky, the haze warm.
  dusk: { sun: '#ff9a5a', sunI: 2.6, sky: '#d8b49a', ground: '#6a5a50', skyI: 1.0, top: '#7a84a6', horizon: '#e7a47e', cloud: '#f2b089', fog: '#c99a86' },
  // A little cold moonlight and a dark sky light; the haze deep blue (the old ?night=1, ISSUES B55). Raised
  // in B90 (the town's own glow off the clouds): walls and roads read as dark grey-blue, not black.
  // B125: a town's night sky is never black. The street lamps, shopfronts and windows light the haze and the
  // clouds from below (light pollution): a dark slate overhead, a warm grey-brown glow round the horizon, the
  // clouds paler than the sky, and that glow back down on the roads and walls.
  // The blue hour (ISSUES B270, 12-18): the sun about 6° under the horizon, a deep clear blue overhead and a pale blue-grey
  // haze, the warmth left only in a band over where the sun went down (main.ts createSky); the lamps' warm light starts to
  // tell against it. Between the dusk and the night: before, the sky went straight from the dusk's pink to the night's
  // brown-grey (photo pj_commons_11, 18:11: a deep blue-black sky, the warm colour only from the lamps).
  twilight: { sun: '#ff9a5a', sunI: 2.6, sky: '#7d8fb8', ground: '#4c4a52', skyI: 1.4, top: '#14244f', horizon: '#4c5d88', cloud: '#6c7290', fog: '#435072' },
  night: { sun: '#a8bce0', sunI: 0.5, sky: '#6a7898', ground: '#6a5a44', skyI: 1.9, top: '#11161f', horizon: '#3b3634', cloud: '#4c4642', fog: '#222329' },
};
// (B274, 12-19, the user: earlier rulings on the picture no longer bind. A town's night sky in a photograph (pano
// gq_commons_43, pj_commons_11) is near black overhead, (5,5,10), a dim warm grey at the horizon over the lit streets;
// B125's slate with pale clouds read as an overcast dusk. The clouds stay (main.ts, fainter).)
if (NIGHT_SKY_NEW) Object.assign(LOOKS.night, { top: '#0b0e16', horizon: '#2b2826', cloud: '#37322e', fog: '#18191d' });

/** Everything the time of day sets, worked out by `Daylight.at`. */
export interface Light {
  /** Towards the light that casts the shadows (sun by day, moon by night), unit, three.js axes. */
  direction: THREE.Vector3;
  sun: THREE.Color; sunI: number; shadow: number;
  sky: THREE.Color; ground: THREE.Color; skyI: number;
  top: THREE.Color; horizon: THREE.Color; cloud: THREE.Color; fog: THREE.Color;
  /** How dark it is, 0 by day to 1 at night (world/night.ts's NIGHT). */
  night: number;
  /** Street lamps on, 0-1. */
  lamps: number;
  /** Of the windows, the share lit; of the shops, the share still open. */
  windows: number; shops: number;
  /** Towards the sun, unclamped (it may be under the horizon), and towards the moon; unit, three.js axes. */
  sunDir: THREE.Vector3; moonDir: THREE.Vector3;
  /** The moon's elevation (°) and the share of its face lit (0 new, 1 full). */
  moonEl: number; moonLit: number;
}

const smooth = THREE.MathUtils.smoothstep;
/** The moon's cycle (days), and a new moon to count from: 6 January 2000, 18:14 UTC. */
const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

/** How far through its cycle the moon is (0 new, 0.5 full), at `minutes` (Beijing time) on `day` of `year`. */
export function moonPhase(year: number, day: number, minutes: number): number {
  const t = Date.UTC(year, 0, 1) + day * 86400000 + (minutes - 8 * 60) * 60000;
  const age = ((t - NEW_MOON) / 86400000) % SYNODIC;
  return (age < 0 ? age + SYNODIC : age) / SYNODIC;
}

/**
 * Where the moon is (elevation and bearing, as `sunAt`): `phase` of the way round the sky from the sun, so it
 * crosses the meridian `phase` of a day after the sun does and rides as high as the sun does `phase` of a year
 * on (a full moon at midnight, high in winter and low in summer). Its 5° tilt off the sun's path is left out.
 */
export function moonAt(day: number, minutes: number, phase: number): { elevation: number; azimuth: number } {
  let m = minutes - phase * 1440;
  if (m < 0) m += 1440;
  return sunAt(Math.floor(day + phase * 365.25) % 365, m);
}

/** A bearing and elevation (°) as a unit vector, three.js axes (east +x, north -z). */
function toward(out: THREE.Vector3, elevation: number, azimuth: number): THREE.Vector3 {
  const el = elevation * THREE.MathUtils.DEG2RAD, az = azimuth * THREE.MathUtils.DEG2RAD;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/** How much of something, by the hour (`points`: [hour, value], hours rising, wrapping round midnight). */
function byHour(points: [number, number][], hour: number): number {
  for (let i = 0; i < points.length; i++) {
    const [h0, v0] = points[i], [h1raw, v1] = points[(i + 1) % points.length];
    const h1 = h1raw <= h0 ? h1raw + 24 : h1raw;
    const h = hour < h0 ? hour + 24 : hour;
    if (h >= h0 && h <= h1) return v0 + (v1 - v0) * smooth(h, h0, h1);
  }
  return points[0][1];
}
/**
 * Windows lit (art-style「昼夜」): few at dawn, half at dusk, six in ten at night, going out after
 * eleven till a few are left in the small hours.
 */
const WINDOWS: [number, number][] = [[2, 0.12], [5, 0.12], [6.5, 0.25], [9, 0.25], [17, 0.35], [19.5, 0.6], [23, 0.6]];
/**
 * Shops open: the breakfast places and noodle shops from six, everything by eight, closing one by one
 * after ten at night, till the convenience stores and late eateries are left.
 */
const SHOPS: [number, number][] = [[5.5, 0.15], [6.5, 0.35], [8, 1], [22, 1], [23.5, 0.2], [1.5, 0.15]];

/** The light at a time of day on a day of the year. */
export class Daylight {
  readonly light: Light = {
    direction: new THREE.Vector3(), sun: new THREE.Color(), sunI: 0, shadow: 0,
    sky: new THREE.Color(), ground: new THREE.Color(), skyI: 0,
    top: new THREE.Color(), horizon: new THREE.Color(), cloud: new THREE.Color(), fog: new THREE.Color(),
    night: 0, lamps: 0, windows: 0, shops: 0,
    sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), moonEl: 0, moonLit: 0,
  };
  private readonly a = new THREE.Color();
  private readonly b = new THREE.Color();

  at(day: number, minutes: number, year = new Date().getFullYear()): Light {
    const L = this.light;
    const { elevation: e, azimuth } = sunAt(day, minutes);
    toward(L.sunDir, e, azimuth);
    const phase = moonPhase(year, day, minutes), moon = moonAt(day, minutes, phase);
    toward(L.moonDir, moon.elevation, moon.azimuth);
    L.moonEl = moon.elevation;
    L.moonLit = (1 - Math.cos(2 * Math.PI * phase)) / 2;
    const hour = minutes / 60;
    const golden = hour < 12 ? LOOKS.dawn : LOOKS.dusk;
    // Full daylight from about an hour after sunrise till an hour before sunset; the dawn's or the
    // dusk's light at the horizon; night from about an hour after sunset.
    // (Evening, ?rtwi=0 as it was: dusk → twilight from the sunset to 6° under, twilight → night by 11.5° under. Over
    // 5° the haze's red fell 0.031 a minute at the steepest, over check day-night's 0.03.)
    const twi = TWILIGHT && hour > 12;
    const [from, to, k] = e >= 0 ? [golden, LOOKS.day, smooth(e, 1, 14)]
      : !twi ? [golden, LOOKS.night, smooth(-e, 0, 10)]
      : -e < 6 ? [golden, LOOKS.twilight, smooth(-e, 0, 6)] : [LOOKS.twilight, LOOKS.night, smooth(-e, 6, 11.5)];
    const pick = (key: keyof Look, out: THREE.Color) => {
      this.a.set(from[key] as string);
      this.b.set(to[key] as string);
      out.copy(this.a).lerp(this.b, k);
    };
    pick('sun', L.sun); pick('sky', L.sky); pick('ground', L.ground);
    pick('top', L.top); pick('horizon', L.horizon); pick('cloud', L.cloud); pick('fog', L.fog);
    L.skyI = from.skyI + (to.skyI - from.skyI) * k;
    // The sun lights and casts shadows down to just under the horizon (held at 4° up, so the shadows
    // stay on the ground); then, after a moment of neither, the moon.
    if (e > -2.5) {
      toward(L.direction, Math.max(e, 4), azimuth);
      const w = smooth(e, -2.5, 6);
      L.sunI = (e >= 0 ? from.sunI + (to.sunI - from.sunI) * k : golden.sunI) * w;
      L.shadow = 0.9 * w;
    } else {
      // The moon where it really is that night (held at 10° up, so its shadows stay on the ground), as strong
      // as it is full, fading as it nears the horizon; none while it is down. The town's glow (the sky light)
      // does most of the night's lighting either way.
      toward(L.direction, Math.max(moon.elevation, 10), moon.azimuth);
      const w = smooth(-e, 3, 9) * smooth(moon.elevation, 0, 12) * (0.3 + 0.7 * L.moonLit);
      L.sun.set(LOOKS.night.sun);
      L.sunI = LOOKS.night.sunI * w;
      L.shadow = 0.5 * w;
    }
    L.night = 1 - smooth(e, -8, 6);
    L.lamps = 1 - smooth(e, -1.5, 3);
    L.windows = byHour(WINDOWS, hour);
    L.shops = byHour(SHOPS, hour);
    return L;
  }
}

/** Game time: minutes since midnight, and the day of the year, running at MINUTES_PER_SECOND. */
export class Clock {
  /** Minutes since midnight. */
  minutes: number;
  /** Day of the year (0 = 1 January). */
  day: number;
  /** The year (for the moon's phase). */
  year = new Date().getFullYear();
  /** Stopped (checks, ?time=… with ?timestop). */
  stopped = false;

  constructor(minutes: number, day: number) {
    this.minutes = minutes;
    this.day = day;
  }

  tick(dt: number): void {
    if (this.stopped) return;
    this.minutes += dt * MINUTES_PER_SECOND;
    while (this.minutes >= 1440) {
      this.minutes -= 1440;
      this.day++;
      if (this.day >= 365) { this.day = 0; this.year++; }
    }
  }

  /** Jumps forward by `minutes` (a ride skipped, ISSUES P49). */
  advance(minutes: number): void {
    const stopped = this.stopped;
    this.stopped = false;
    this.tick(minutes / MINUTES_PER_SECOND);
    this.stopped = stopped;
  }

  /** "HH:MM". */
  get text(): string {
    const m = Math.floor(this.minutes);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
}

/** "HH:MM" or "HH" to minutes; null if it isn't one. */
export function parseTime(s: string | null): number | null {
  if (!s) return null;
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
