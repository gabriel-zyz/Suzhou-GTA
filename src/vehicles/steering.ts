// How readily a vehicle answers A and D (the pause menu's 载具转向灵敏度, ISSUES P59): 1 as it always drove.
// Higher, the wheel turns quicker and keeps more of its lock at speed (sharper, twitchier); lower, slower and
// less at speed (steadier). At a crawl every vehicle still turns full lock, so parking and lanes don't change;
// the tyres' grip still caps how hard it turns (drive.ts). Kept in this browser, as the camera's settings are.

const STORE = 'suzhou-gta.steering';
/** The setting's range and step (%). */
export const STEERING_RANGE = { min: 50, max: 150, step: 5 };

export const steering = { value: 1 };
try {
  const saved = Number(JSON.parse(localStorage.getItem(STORE) ?? '{}').value);
  if (Number.isFinite(saved)) steering.value = Math.min(STEERING_RANGE.max, Math.max(STEERING_RANGE.min, saved)) / 100;
} catch { /* no storage: as it always drove */ }

/** Sets it (%) and keeps it. */
export function setSteering(percent: number): void {
  const p = Math.min(STEERING_RANGE.max, Math.max(STEERING_RANGE.min, Math.round(percent)));
  steering.value = p / 100;
  try {
    localStorage.setItem(STORE, JSON.stringify({ value: p }));
  } catch { /* not kept */ }
}
