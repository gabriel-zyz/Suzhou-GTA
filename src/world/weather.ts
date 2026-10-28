import * as THREE from 'three';
import { L } from '../lang';

// The weather (art-style「昼夜、天气、季节」, ROADMAP phase 8, ISSUES B81): clear, overcast, rain and the
// winter mornings' thick fog, changing every few game hours, from one to the next gradually. The plum
// rains (mid June to early July) bring more rain. No snow (Suzhou seldom sees it), no seasons.

/** The colour a puddle mirrors: the sky's by day, a dark blue by night (set with the light, main.ts). Shader uniform. */
export const PUDDLE = { value: new THREE.Color('#8f9aa6') };
/** How overcast (0-1): the sun weak, the sky and the haze grey. Shader uniform. */
export const CLOUD = { value: 0 };
/** How hard it rains (0-1). Shader uniform. */
export const RAIN = { value: 0 };
/** How thick the fog (0-1). Shader uniform. */
export const FOG = { value: 0 };
/** How wet the ground is (0-1): darkened, puddles; it dries slowly after the rain. Shader uniform. */
export const WET = { value: 0 };

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog';
export const WEATHER_NAMES: Record<WeatherKind, string> = { clear: '晴', cloudy: '阴', rain: '雨', fog: '雾' };
/** The weather's name on the HUD, in the chosen language (lang.ts). */
export const weatherName = (k: WeatherKind): string => L(WEATHER_NAMES[k], { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', fog: 'Fog' }[k]);
/** What each kind of weather comes to, once it has set in. */
const LEVELS: Record<WeatherKind, { cloud: number; rain: number; fog: number }> = {
  clear: { cloud: 0, rain: 0, fog: 0 },
  cloudy: { cloud: 1, rain: 0, fog: 0 },
  rain: { cloud: 1, rain: 1, fog: 0 },
  fog: { cloud: 0.6, rain: 0, fog: 1 },
};
/** Game minutes for the weather to turn from one kind to the next; for the ground to get wet, and to dry. */
const TURN = 40, WETTING = 12, DRYING = 150;

/** The plum rains (梅雨, day of the year) and the winter (fog on its mornings). */
const PLUM = [165, 190], WINTER_END = 59, WINTER_START = 305;

export class Weather {
  kind: WeatherKind = 'clear';
  /** Game minutes till the weather may change; Infinity when held (?weather=…, the checks). */
  private left: number;
  private rng: () => number;

  constructor(kind: WeatherKind | null, seed = Date.now()) {
    let a = Math.floor(seed) % 2147483646 + 1;
    this.rng = () => ((a = (a * 16807) % 2147483647) / 2147483647);
    if (kind) {
      this.kind = kind;
      this.left = Infinity;
    } else this.left = 120 + this.rng() * 180;
    this.settle();
  }

  /** Straight to the present kind's levels, with no turning (at the start, after a jump in the clock). */
  settle(): void {
    const L = LEVELS[this.kind];
    CLOUD.value = L.cloud;
    RAIN.value = L.rain;
    FOG.value = L.fog;
    WET.value = L.rain;
  }

  /** Holds the weather at `kind` (null: lets it change again). */
  hold(kind: WeatherKind | null): void {
    if (kind) {
      this.kind = kind;
      this.left = Infinity;
    } else this.left = 60;
  }

  /** On by `minutes` of game time, at `minute` of the day `day`. */
  tick(minutes: number, day: number, minute: number): void {
    if (minutes <= 0) return;
    // The winter fog lifts by mid-morning.
    if (this.kind === 'fog' && this.left !== Infinity && (minute < 4 * 60 || minute > 10 * 60)) this.left = 0;
    this.left -= minutes;
    if (this.left <= 0) {
      this.kind = this.pick(day, minute);
      this.left = 180 + this.rng() * 180;
    }
    const L = LEVELS[this.kind], k = Math.min(1, minutes / TURN);
    CLOUD.value += (L.cloud - CLOUD.value) * k;
    RAIN.value += (L.rain - RAIN.value) * k;
    FOG.value += (L.fog - FOG.value) * k;
    // Wet as soon as it rains in earnest; drying slowly once it stops.
    const wet = Math.min(1, RAIN.value * 1.4);
    WET.value += (wet - WET.value) * Math.min(1, minutes / (wet > WET.value ? WETTING : DRYING));
    if (minutes > TURN * 3) this.settle();
  }

  /** The next weather: fog only on winter mornings; more rain in the plum rains. */
  private pick(day: number, minute: number): WeatherKind {
    const r = this.rng();
    const winter = day >= WINTER_START || day < WINTER_END;
    if (winter && minute >= 4 * 60 && minute < 9 * 60 && r < 0.3) return 'fog';
    const plum = day >= PLUM[0] && day <= PLUM[1];
    const [clear, cloudy] = plum ? [0.2, 0.5] : [0.5, 0.8];
    const u = this.rng();
    return u < clear ? 'clear' : u < cloudy ? 'cloudy' : 'rain';
  }
}

/** ?weather=… as a kind, or null. */
export function parseWeather(s: string | null): WeatherKind | null {
  if (!s) return null;
  const k = s.trim() as WeatherKind;
  if (k in LEVELS) return k;
  const byName = (Object.entries(WEATHER_NAMES) as [WeatherKind, string][]).find(([, n]) => n === s.trim());
  return byName?.[0] ?? null;
}
