// Build every station plan (src/metro/stationPlan.ts) in node from the
// entrances the game placed (data/cache/shots/metro-placements.json, written by
// `node scripts/metro-smoke.mjs --audit`). Shared by test-station-plans and
// the plan drawings of scripts/metro-plans.mjs.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.endsWith('.json')) return { ...next(spec, ctx), importAttributes: { type: 'json' } };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const plan = await import('../../src/metro/stationPlan.ts');
const plans = await import('../../src/metro/plans.ts');
export { plan };
export const cityStations = plans.cityStations;

export function loadEntries(file = 'data/cache/shots/metro-placements.json') {
  return JSON.parse(readFileSync(file, 'utf8'));
}
/** Same centres as MetroGuide: the mean of a station's street entrances. */
export function centres(entries) {
  const out = {};
  for (const s of new Set(entries.map((e) => e.station))) {
    const at = entries.filter((e) => e.station === s);
    out[s] = { x: at.reduce((a, e) => a + e.x, 0) / at.length, y: at.reduce((a, e) => a + e.y, 0) / at.length };
  }
  return out;
}
export const inputFor = (station, entries, c = centres(entries)) => plans.planInput(station, entries, (s) => c[s]);
