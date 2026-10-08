// How far into the night it is, 0 (day) to 1 (night), for everything that lights up after dark: the
// facades' windows and shopfronts (buildings.ts, facadeAtlas.ts's glow), the shops' insides
// (interiors.ts), the signboards (signs.ts), the bus shelters' lightboxes (busStops.ts).
// art-style「昼夜、天气、季节」, ISSUES B55. The clock and the change of light and sky over the day are
// ROADMAP phase 8; until then the game stays at day, and ?night=1 shows the night for checking (main.ts).

/** Shared as a shader uniform: materials read `NIGHT.value` each frame. */
export const NIGHT = { value: 0 };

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
