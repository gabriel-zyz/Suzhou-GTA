// Drawn heights of the street-level surfaces (m above y = 0). Each layer sits a little above the
// one under it so coplanar surfaces don't z-fight; Terrain.heightAt stands people and vehicles on
// the same heights (ground.ts draws them, pavements.ts and greenBelts.ts the raised paving).

export const SURFACE_Y = {
  green: 0.03,
  plaza: 0.05,
  /** 苏州博物馆's granite forecourt inside its gate (scenicGates.ts), over the plaza (ISSUES B202). */
  museumForecourt: 0.09,
  /**
   * 盘门's barbican courtyard and the walled strip north of the water between its water gates, paved over their lawn
   * (landmarkGates.ts 盘门, B204 盲判第一轮后). (At 0.09 the lawn, drawn with a polygon offset toward the eye, still won
   * seen from above.)
   */
  panmenCourt: 0.14,
  /** Road ribbons by road class (higher classes on top). */
  road: [0.13, 0.11, 0.09, 0.08, 0.07] as const,
};

/**
 * Drawn height of a road's ribbon, by its kind (docs/road-standard.md): 大马路 over 小马路 over 小巷 over
 * the paved streets over footpaths, so at a junction the higher kind runs on across in its own colour
 * whatever the map's class (a 次干道 lane, 谢衙前, no longer drawn over 皮市街: ISSUES R46). `s`: the road
 * standard (types.ts RoadStandard; null for a footpath, undefined on maps without standards: by class).
 */
export function roadLevel(s: number | null | undefined, k: number): number {
  const Y = SURFACE_Y.road;
  if (s === undefined) return Y[Math.min(k, Y.length - 1)];
  return s === null ? Y[4] : Y[Math.min(s, 3)];
}

/** How far past its edge a narrow lane's surface (and a paved street's paving) runs, to the walls (lib/roadStandard.mjs APRON). */
export const APRON = 1.1;
/** Width of the concrete band a narrow lane's asphalt meets the walls with (ground.ts), the outer part of its APRON. */
export const EDGE_BAND = 0.3;

/** The road fields the asphalt's width goes by (types.ts RoadData; the generator's roads have the same). */
type AsphaltRoad = { w: number; k: number; s?: number | null; nw?: boolean | number; hb?: number | boolean; hs?: number | boolean; m?: number; ws?: number };

/**
 * A lane too narrow for pavements (小巷 under 5.5 m, or marked without them), all asphalt: its asphalt runs on past its
 * width to the concrete band at the walls (ground.ts). Not the brick lanes (hb), nor the asphalt-and-brick ones (hs).
 */
export const narrowLane = (r: AsphaltRoad): boolean => (r.s ?? r.k) === 2 && (r.w < 5.5 || !!r.nw) && !r.hb && !r.hs;

/**
 * How far from its middle a road's asphalt is drawn (m; ground.ts draws it so, 修B): a narrow lane's runs APRON − EDGE_BAND
 * past its width; a carriageway meeting another edge to edge a little wider (into the gap between them, a flower-box
 * median's PLANTER_GAP); an asphalt-and-brick lane's only down its middle; 0 where none (brick lanes, the paved streets).
 * The generator keeps whatever stands (poles, lamps, fixtures, trees) off it: scripts/lib/laneAsphalt.mjs.
 */
export function asphaltHalf(r: AsphaltRoad): number {
  const s = r.s === undefined ? (r.k === 4 ? null : r.k === 3 ? 4 : r.k) : r.s;
  if (s === null) return r.ws === 1 ? r.w / 2 : 0;
  if (s >= 3 || r.hb) return 0;
  if (r.hs) return (r.w - 1.6 + 0.1) / 2;
  if (narrowLane(r)) return r.w / 2 + APRON - EDGE_BAND;
  return r.w / 2 + (r.m === 3 ? PLANTER_GAP + 0.1 : r.m ? 0.4 : 0) / 2;
}

/** Top of the raised pavements and green-belt kerbs (a kerb above the main roads' ribbons). */
export const PAVEMENT_TOP = 0.27;

/**
 * The ground behind the pavements covered (沿街不留裸地, WorldData.verges): its paving a few mm under the pavement's top (the
 * pavement drawn over where they meet), its lawns a little lower inside the kerbs, as the 乐桥 beds' (greenBelts.ts LAWN_TOP).
 * Drawn in the building chunks and a layer of their own, not the ground's: above CUT_TOP (ground.ts), the water would cut them.
 */
export const VERGE_Y = { paving: PAVEMENT_TOP - 0.006, lawn: PAVEMENT_TOP - 0.06 };
/** A lane mouth's corner laid in the lane's asphalt (verges k 3 a, 沿街不留裸地 第二轮): a hair under the lane's own surface (SURFACE_Y.road[2]), flush with it. */
export const VERGE_ASPHALT_Y = SURFACE_Y.road[2] - 0.006;

/** Viaduct decks and underpass floors are drawn this far above their walking height (viaducts.ts). */
export const VIADUCT_SKIN = 0.12;
/** How far above the street a level bridge deck's sloped end stays (Terrain.rampDeckEnds, 修A R93): clear of the ground
 * layers pulled toward the camera in depth, too low to read as a step. */
export const DECK_LIP = 0.012;

/**
 * Gap between two carriageways with flower boxes down the middle (道前街's 花箱护栏): asphalt under the
 * boxes, no kerbed median (scripts/lib/carriageways.mjs PLANTER_MEDIAN).
 */
export const PLANTER_GAP = 1.0;

/**
 * 苏州站南广场 (ISSUES B74, stationLayout.ts): the square stands a metre above the waterfront walk, steps down to it
 * along its front; the floating landings' decks ride 0.35 m above the water (WATER_LEVEL -1.5).
 */
export const STATION_Y = { plaza: 1.0, walk: 0.06, pontoon: -1.15 };


/**
 * What the ground is paved with where a bike or scooter rolls (Terrain.pavingAt; vehicles/rattle.ts shakes it by
 * this, ISSUES V41): asphalt; grey concrete pavers (a brick lane's, R61), old ones worn round and sunk; small granite
 * setts (老巷); granite slabs (石板路, a stone bridge); a pedestrian street's big tiles (步行街); a pavement's (人行道).
 */
export const Paving = { Asphalt: 0, Pavers: 1, OldPavers: 2, Setts: 3, Slabs: 4, Tiles: 5, Sidewalk: 6 } as const;
export type Paving = (typeof Paving)[keyof typeof Paving];
