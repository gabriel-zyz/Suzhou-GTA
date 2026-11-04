import { AMENITY_STRIDE, type WorldData } from './types';

/** amenities.ts Amenity.Dock (kept here as a number so terrain and the fleet need not load the fixtures' builder). */
export const DOCK_KIND = 25;

/**
 * The paved pad a public bike dock stands on (ISSUES V39), its top flush with the pavement (PAVEMENT_TOP): a dock
 * set just behind a narrow pavement stands on ground 0.27 m below it, and the bikes ridden or walked out of it would
 * have had to climb the kerb. In the dock's frame (amenities.ts: +z along it, +x out toward the street), from behind
 * the rail to just over the pavement's edge past the bikes' back wheels, the kiosk's end too.
 */
export const DOCK_PAD = { x0: -0.85, x1: 1.3, back: 0.35, front: 1.05 };

/** The docks' pads, for Terrain.heightAt (anyone and anything on one stands at the pavement's height). */
export function dockPads(world: WorldData): { contains(x: number, y: number): boolean } {
  const a = world.amenities ?? [];
  const pads: { x: number; y: number; fx: number; fy: number; half: number }[] = [];
  for (let i = 0; i + AMENITY_STRIDE - 1 < a.length; i += AMENITY_STRIDE) {
    if (a[i + 3] !== DOCK_KIND) continue;
    pads.push({ x: a[i], y: a[i + 1], fx: Math.cos(a[i + 2]), fy: Math.sin(a[i + 2]), half: a[i + 4] * 0.4 });
  }
  return {
    contains(x: number, y: number): boolean {
      for (const p of pads) {
        const dx = x - p.x, dy = y - p.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) continue;
        const lx = -dx * p.fy + dy * p.fx, lz = dx * p.fx + dy * p.fy;
        if (lx >= DOCK_PAD.x0 && lx <= DOCK_PAD.x1 && lz >= -p.half - DOCK_PAD.back && lz <= p.half + DOCK_PAD.front) return true;
      }
      return false;
    },
  };
}
