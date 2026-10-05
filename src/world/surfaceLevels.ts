// Drawn heights of the street-level surfaces (m above y = 0). Each layer sits a little above the
// one under it so coplanar surfaces don't z-fight; Terrain.heightAt stands people and vehicles on
// the same heights (ground.ts draws them, pavements.ts and greenBelts.ts the raised paving).

export const SURFACE_Y = {
  green: 0.03,
  plaza: 0.05,
  /** Road ribbons by road class (higher classes on top). */
  road: [0.13, 0.11, 0.09, 0.08, 0.07] as const,
  /** Small bridges drawn as a plain ribbon (no deck of their own). */
  bridge: 0.15,
};

/** How far past its edge a narrow lane's surface (and a paved street's paving) runs, to the walls (lib/roadStandard.mjs APRON). */
export const APRON = 1.1;

/** Top of the raised pavements and green-belt kerbs (a kerb above the main roads' ribbons). */
export const PAVEMENT_TOP = 0.27;

/** Viaduct decks and underpass floors are drawn this far above their walking height (viaducts.ts). */
export const VIADUCT_SKIN = 0.12;

/**
 * Gap between two carriageways with flower boxes down the middle (道前街's 花箱护栏): asphalt under the
 * boxes, no kerbed median (scripts/lib/carriageways.mjs PLANTER_MEDIAN).
 */
export const PLANTER_GAP = 1.0;
