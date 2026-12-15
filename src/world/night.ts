// How far into the night it is, 0 (day) to 1 (night), for everything that lights up after dark: the
// facades' windows and shopfronts (buildings.ts, facadeAtlas.ts's glow), the shops' insides
// (interiors.ts), the signboards (signs.ts), the bus shelters' lightboxes (busStops.ts).
// art-style「昼夜、天气、季节」, ISSUES B55. Set from the game's clock (world/clock.ts, main.ts).

import * as THREE from 'three';

/** Shared as a shader uniform: materials read `NIGHT.value` each frame. */
export const NIGHT = { value: 0 };

/** Of the windows, the share lit (0-1); shader uniform. */
export const WINDOWS = { value: 0.6 };
/** Of the shops, the share still open (0-1, fewer after ten at night); shader uniform. */
export const SHOPS_OPEN = { value: 1 };
/** Street lamps on (0-1); shader uniform. */
export const LAMPS = { value: 0 };

/**
 * The sky's colour at the horizon (set each frame from the sky's own, main.ts): the farthest haze turns to it, so the
 * far plain and towers fade into the sky rather than into a flat grey band under it (ISSUES B260 待办 ⑤, 12-15;
 * world/skyline.ts, world/ground.ts).
 */
export const SKY_HORIZON = { value: new THREE.Color('#b8c4cf') };
/** And its colour overhead, so a far thing can take the sky's colour just where it stands against it (skyline.ts). */
export const SKY_TOP = { value: new THREE.Color('#8fb0d0') };

/** Vehicles' headlamps on (0-1): after dark, and by day in rain or fog (world/weather.ts). */
export const HEADLAMPS = { value: 0 };

const listeners: ((night: number) => void)[] = [];

/** Calls fn now and whenever the night changes (for materials that keep a plain number, not the uniform). */
export function onNight(fn: (night: number) => void): void {
  listeners.push(fn);
  fn(NIGHT.value);
}

export function setNight(night: number): void {
  NIGHT.value = Math.min(1, Math.max(0, night));
  for (const fn of listeners) fn(NIGHT.value);
}
