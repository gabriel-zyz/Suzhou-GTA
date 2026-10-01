// Schema of public/data/<region>.json, produced by scripts/build-world.mjs.
// Coordinates are local meters: x = east, y = north. In the 3D scene the
// north axis maps to -z.

/** The last four appear in the compact map only: Suzhou Museum, the station, garden halls and garden pavilions. */
export const BuildingStyle = { Traditional: 0, Modern: 1, Temple: 2, Pagoda: 3, Commercial: 4, Museum: 5, Station: 6, Garden: 7, Pavilion: 8 } as const;
export type BuildingStyle = (typeof BuildingStyle)[keyof typeof BuildingStyle];

/** How a wall meets the street: not at all, faces a street, or is a shopfront. */
export const Front = { None: 0, Street: 1, Shop: 2 } as const;
export type Front = (typeof Front)[keyof typeof Front];

/** Gable (硬山), hip (庑殿), double-eaved hip (重檐, the great halls) and hip-and-gable with upswept corners (歇山, garden halls). */
/** Gate: Suzhou Museum's entrance gatehouse; its front (the street side) is the box's -v side. */
export const RoofKind = { Gable: 0, Hip: 1, DoubleHip: 2, HipGable: 3, Gate: 4 } as const;
export type RoofKind = (typeof RoofKind)[keyof typeof RoofKind];

export const RoadClass = { Major: 0, Medium: 1, Minor: 2, Pedestrian: 3, Footway: 4 } as const;
export type RoadClass = (typeof RoadClass)[keyof typeof RoadClass];

/** Flat [x0, y0, x1, y1, ...] list. */
export type FlatPoints = number[];

export interface PolygonData {
  /** Outer ring, counter-clockwise. */
  p: FlatPoints;
  /** Holes, clockwise. */
  hl?: FlatPoints[];
}

export interface BuildingData extends PolygonData {
  h: number;
  s: BuildingStyle;
  n?: number;
  /** Pitched roof over the oriented bounding box: [cx, cy, angle, halfLength, halfWidth, kind]. */
  g?: [number, number, number, number, number, RoofKind];
  /** Pagoda: [cx, cy, radius, tiers]. */
  pg?: [number, number, number, number];
  /** Street-facing walls of the outer ring as [edgeIndex, Front] pairs. */
  fr?: number[];
}

export interface RoadData {
  k: RoadClass;
  w: number;
  p: FlatPoints;
  /** Index into names, -1 when unnamed. */
  n: number;
  b?: 1;
  /** One-way: traffic only along (1) or against (-1) the point order. */
  o?: 1 | -1;
  /** Underpass: the carriageway drops this deep (m) below the street, ramping from where it meets other roads. */
  u?: number;
  /** Width (m) of a non-motor lane railed off along the kerb side (right of travel) of a one-way carriageway. */
  f?: number;
  /** A green verge, no pavement, left of travel of a one-way carriageway (干将路 along its river). */
  g?: 1;
}

export interface WaterLineData {
  w: number;
  p: FlatPoints;
  n: number;
}

export interface GreenData extends PolygonData {
  /** 0 park/grass, 1 garden (园林). */
  k: 0 | 1;
  n?: number;
}

export interface PoiData {
  n: number;
  x: number;
  y: number;
  k: string;
}

export interface WorldData {
  meta: {
    region: string;
    name: { zh: string; en: string };
    origin: { lat: number; lon: number };
    retrievedAt: string | null;
    osmBase: string | null;
    attribution: string;
    attributionUrl: string;
    buildingsAttribution: string | null;
    buildingsAttributionUrl: string | null;
    /** Linear scale of a shrunken map against the real city (1 or absent: real size). */
    scale?: number;
    /** Region the shrunken map was made from. */
    derivedFrom?: string;
  };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  spawn: { x: number; y: number; heading: number };
  /** Edge of the playable town (the moat's centre line), a closed ring. The player can't cross it. */
  boundary?: FlatPoints;
  names: string[];
  buildings: BuildingData[];
  /**
   * Procedural houses filling blocks OSM leaves empty, 7 numbers each:
   * [cx, cy, angle, halfLength, halfWidth, height, fronts], where fronts packs
   * a 2-bit Front code per edge. Expanded into `buildings` at load time.
   */
  infill: number[];
  roads: RoadData[];
  plazas: PolygonData[];
  water: { polys: PolygonData[]; lines: WaterLineData[] };
  green: GreenData[];
  pois: PoiData[];
  /**
   * Shop signboards, 8 numbers each: [xLeft, yLeft, xRight, yRight, bottom,
   * height, style, textIndex]. The two points are the board's bottom edge on
   * the facade, left to right as seen from the street.
   */
  signs: number[];
  signTexts: string[];
  /** Trees and plants: [x, y, scale, kind] each (see TreeKind). */
  trees: number[];
  /** Street lamps: [x, y, armAngle] per lamp (angle in map space, toward the road). */
  lamps: number[];
  /** Parked vehicles: [x, y, heading, type, colorIndex] each; heading is the map-space angle of the nose. */
  vehicles: number[];
  /**
   * Bus shelters, 6 numbers each: [x, y, face, nameIndex, subIndex, routesIndex]; face is the
   * map-space angle the shelter looks toward (the road). subIndex: a second line under the name;
   * routesIndex: the routes calling there, space-separated. Both -1 when absent.
   */
  busStops?: number[];
  /** Whitewashed walls round the classical gardens: open polylines. */
  gardenWalls?: FlatPoints[];
  /**
   * Openings in the garden walls, 6 numbers each: [x, y, wallAngle, width, main, nameIndex].
   * People walk through, vehicles can't; the main one has a gatehouse with the garden's name.
   */
  gardenGates?: number[];
  /** Courtyard walls (院墙) closing yards off the lanes, 4 numbers each: [x0, y0, x1, y1]. */
  yardWalls?: number[];
  /** Rockeries (假山) in the gardens, 5 numbers each: [x, y, radius, height, seed]. */
  rockeries?: number[];
}

/**
 * Tree and plant kinds in WorldData.trees, mirrored in scripts/lib/streetscape.mjs:
 * camphor (香樟), plane tree (悬铃木), weeping willow (垂柳), osmanthus (桂花),
 * pine, bamboo, maple, ginkgo, a shrub, a potted plant.
 */
export const TreeKind = { Camphor: 0, Plane: 1, Willow: 2, Osmanthus: 3, Pine: 4, Bamboo: 5, Maple: 6, Ginkgo: 7, Shrub: 8, Pot: 9 } as const;
export type TreeKind = (typeof TreeKind)[keyof typeof TreeKind];
export const TREE_STRIDE = 4;
export const ROCKERY_STRIDE = 5;

/** Numbers per bus stop in WorldData.busStops. */
export const BUS_STOP_STRIDE = 6;
