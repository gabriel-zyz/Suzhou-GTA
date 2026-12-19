// Schema of public/data/<region>.json, produced by scripts/build-world.mjs.
// Coordinates are local meters: x = east, y = north. In the 3D scene the
// north axis maps to -z.

/**
 * The last five appear in the compact map only: Suzhou Museum, the station, garden halls, garden pavilions, and
 * the landmarks drawn each in its own way (Civic, with `lm`: the library, the stadium, 东吴大学's halls, ISSUES B60).
 */
export const BuildingStyle = { Traditional: 0, Modern: 1, Temple: 2, Pagoda: 3, Commercial: 4, Museum: 5, Station: 6, Garden: 7, Pavilion: 8, Civic: 9 } as const;
export type BuildingStyle = (typeof BuildingStyle)[keyof typeof BuildingStyle];

/** How a wall meets the street: not at all, faces a street, or is a shopfront. */
export const Front = { None: 0, Street: 1, Shop: 2 } as const;
export type Front = (typeof Front)[keyof typeof Front];

/**
 * A wall's own 墙 (BuildingData.fw, ISSUES B151), in the order of scripts/lib/frontageTable.mjs FACE_WALLS: white new /
 * ordinary / old, bare brick, tiles, glass, cement, stone cream / grey / red, aluminium.
 */
export const FaceWall = { WhiteNew: 1, White: 2, WhiteOld: 3, Brick: 4, Tile: 5, Glass: 6, Cement: 7, StoneCream: 8, StoneGrey: 9, StoneRed: 10, Metal: 11 } as const;

/** Gable (硬山), hip (庑殿), double-eaved hip (重檐, the great halls) and hip-and-gable with upswept corners (歇山, garden halls). */
/** Gate: Suzhou Museum's entrance gatehouse; its front (the street side) is the box's -v side. */
export const RoofKind = { Gable: 0, Hip: 1, DoubleHip: 2, HipGable: 3, Gate: 4, DoubleHipGable: 5 } as const;
export type RoofKind = (typeof RoofKind)[keyof typeof RoofKind];

export const RoadClass = { Major: 0, Medium: 1, Minor: 2, Pedestrian: 3, Footway: 4 } as const;
export type RoadClass = (typeof RoadClass)[keyof typeof RoadClass];

/**
 * The five kinds of street, each with one look (docs/road-standard.md; scripts/lib/roadStandard.mjs
 * sets them): 大马路 (two or more lanes each way), 小马路 (one lane each way, a centre line), 小巷
 * (no centre line), 步行街 (观前街), 石板路 (平江路), and 老巷, a lane of the historic quarters paved
 * in small granite setts.
 */
export const RoadStandard = { Main: 0, Street: 1, Lane: 2, Pedestrian: 3, Stone: 4, OldLane: 5 } as const;
export type RoadStandard = (typeof RoadStandard)[keyof typeof RoadStandard];

/** A road's standard; maps without one (the full map) go by the road class. Footways have none. */
export function standardOf(r: { k: RoadClass; s?: RoadStandard }): RoadStandard | null {
  if (r.s !== undefined) return r.s;
  if (r.k === RoadClass.Footway) return null;
  return r.k === RoadClass.Pedestrian ? RoadStandard.Stone : (r.k as RoadStandard);
}

/** Streets paved in stone or tiles rather than asphalt, their paving carried on to the walls. */
export const isPaved = (s: RoadStandard | null): boolean => s === RoadStandard.Pedestrian || s === RoadStandard.Stone || s === RoadStandard.OldLane;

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
  /**
   * Pagoda: [cx, cy, radius, tiers, look?]; look 1: red walls and a red timber gallery round each storey (北寺塔);
   * 4: a small one of bare grey brick, corbelled brick eaves, a stone finial (甲辰巷砖塔, ISSUES B60).
   */
  pg?: [number, number, number, number, number?];
  /** Street-facing walls of the outer ring as [edgeIndex, Front] pairs. */
  fr?: number[];
  /** Whitewashed (干将路's blocks), whatever the style would pick. */
  wt?: 1;
  /** The old wear grade (houses on the lanes): plain walls peeling to the brick, cracked, small ads painted out (ISSUES B44). */
  od?: 1;
  /** An empty old house on a lane (空关老宅): its front's windows and side doors bricked up, an iron sheet on the door, a 危房 sign (ISSUES B50). */
  vc?: 1;
  /** 仁恒仓街 (ISSUES B52): 1 a block of the shopping quarter (glass below, white ceramic weave above, dark metal hipped roof), 2 狮子口遗址馆 (white glass brick). */
  rh?: 1 | 2;
  /** Its street walls blank: no doors, windows or shops (a 现实表 row's 沿街 围墙, a long high wall; B3 spot-check 11-10). */
  bw?: 1;
  /** Bare cement render all round, grey roughcast (a 现实表 row's 墙 水泥; B3 spot-check 11-10). */
  cm?: 1;
  /** Bare grey brick all round (开元寺无梁殿, a brick hall with no timber), whatever the style would pick; 2 red brick (a works on 前新街, B3 fourth re-sweep). */
  bk?: 1 | 2;
  /** Whitewashed all round: none of the bare brick side walls old houses get by chance (B3 桃花坞大街 road re-sweep). */
  ww?: 1;
  /** Freshly whitewashed: the facade's streaks and damp foot nearly gone (桃花坞大街 2022, B3 road re-sweep). */
  nw?: 1;
  /** A walk-up faced in white ceramic tiles over its shops, not one of the estates' whitewashed walk-ups (老新村) it would be in town (桃花坞大街's 白瓷砖商住楼, B3 现实表). */
  ti?: 1;
  /** The foot of the walls tarred black about a metre up (the lane's homes on 无名巷, 2014-05; B3 fourth re-sweep). */
  dk?: 1;
  /** Timber balconies on every upper floor (乐乡饭店). */
  tm?: 1;
  /** Shops all open, no roller-shuttered ground floor (the pedestrian streets' frontages, 观前街). */
  op?: 1;
  /** 观前街's white shop with the tiled pent eave (fillGaps.mjs; guanqianTileShop.ts draws its front and top). */
  g13?: 1;
  /** The 现实表 row that built it, '<road>:<line>', and that table's cell (landmark code finds its house by them: daoxiang.ts). */
  tr?: string;
  tc?: string;
  /** A 现实表 row's 店开 (docs/sweep.md): every unit of its shop fronts open, none left shut by the dice (D5 spot-check 11-10). */
  so?: 1;
  /** A glass curtain wall on every side (美罗商城 on 人民路, ISSUES B105). */
  gw?: 1;
  /** 美罗's glass drum on the corner of 人民路 and 观前街 (ISSUES B226): its first eleven points the street side, 1–9 the drum. */
  mr?: 1;
  /** 人民商场's block (ISSUES B244, fillGaps.mjs): 1 on its rows' houses; on its core the block's outline [x, y, …], the corner's arc first (nine points from 太监弄's front round to 邵磨针巷's), then the south-west, south-east and north-east corners; beiju.ts draws on it. */
  rm?: 1 | number[];
  /** Dry-hung stone cladding on every side (现实表 墙 石材米/石材灰/石材红: 1 cream, 2 grey, 3 red-brown granite; ISSUES B143). */
  sc?: 1 | 2 | 3;
  /** Aluminium panel cladding on every side (现实表 墙 金属板, ISSUES B143). */
  mp?: 1;
  /** Grey tiled pent eaves on its street fronts (现实表 檐, ISSUES B144): 1 over the ground floor, 2 at every floor line, 4 round the roof's edge. */
  ev?: number;
  /**
   * Walls of their own (ISSUES B151): a corner house another street's 现实表 row built shows each street the wall that
   * street's table writes. [edge, wall (FaceWall; 0 the house's own), eave bits as ev (-1 the house's own)] each, the
   * edge an index into p; the other walls are the house's.
   */
  fw?: number[];
  /** 现实表「一楼白方柱廊」(B244 第三批): square white columns along its ground floor's shop fronts (not the walls in fw), under the pent eave. */
  ac?: number;
  /** Its ground floor all roller shutters, whatever the dice say (a garage block's wide doors: 桃花坞大街, B3 re-sweep). */
  sh?: 1;
  /** A flat roof whatever the dice say (a walk-up the game would otherwise give a pitched roof: 大营弄, 廖家巷, B3 third re-sweep). */
  fl?: 1;
  /** Its shops long shut: shop fronts behind closed roller shutters, no shop let, no awning (宝城桥街, B3 fifth re-sweep). */
  cl?: 1;
  /** A steel railing round its flat roof in place of the parapet (桃花桥路 by 韩衙庄, B3 fifth re-sweep). */
  rr?: 1;
  /** Under a corrugated sheet roof (streetFinds' SheetRoof): no parapet on its flat roof (韩衙庄's brick shed, B3 fifth re-sweep). */
  sr?: 1;
  /** A block bridging a lane (过街楼, ISSUES B103): its walls start this many metres up, the lane passing under it between columns. */
  lf?: number;
  /** Lower floor subdivided to accommodate a metro entrance. */
  arcade?: boolean;
  /** A Civic landmark's look (ISSUES B60): see CivicLook. */
  lm?: CivicLook;
  /** A stand (CivicLook.Stand): the edge of its ring that faces the field, where the seats step down; a toilet's: the edge with its door. */
  lmf?: number;
  /** A temple's gate hall (城隍庙's 头门, ISSUES B152): 1 + the edge of its front, a yellow wall with a dark doorway between two lattice windows, a board over it, stone lions before it. */
  tg?: number;
  /** A small octagonal pavilion of two eaves on its roof (园林路 × 白塔东路's corner house, ISSUES B152): [x, y, radius, height]. */
  rp?: [number, number, number, number];
  /** A church tower with no spire (宫巷's two front towers, ISSUES B152): a parapet round its flat top. */
  tf?: 1;
}

/** What a duty site is (ISSUES B76): a hospital, a police station, a fire station. */
export const DutyKind = { Hospital: 0, Police: 1, Fire: 2 } as const;
export type DutyKind = (typeof DutyKind)[keyof typeof DutyKind];
/** The duty vehicles parked at them, by the cars.ts model ids: 0 ambulance, 1 police, 2 fire. */
/** The models of WorldData.dutyCars: the duty vehicles (B76), and the lorries and vans the grid sweep saw parked (B115). */
export const DUTY_CAR_MODELS = ['ambulance', 'police', 'fire', 'truck', 'van', 'container', 'lorry', 'crane'] as const;

/**
 * A hospital, police station or fire station (ISSUES B76): its building stands among the buildings (white, no shops);
 * this is what marks it out, drawn along its street wall `f` [ax, ay, bx, by] (the street on the right of a→b) by
 * dutySites.ts. `h` the building's height, `d` the forecourt's depth before the wall, `n` its name (names index).
 * `l`: a police station's look, 1 a blue band over the ground floor with 公安 POLICE, 2 blue bands at the floors only.
 * `w`: a red name wall in the forecourt (苏州大学附属第一医院).
 */
export interface DutySite { k: DutyKind; n: number; f: [number, number, number, number]; h: number; d: number; l?: 1 | 2; w?: 1 }

/**
 * How a Civic building is drawn (buildings.ts addCivic, ISSUES B60): Stone, light stone panels under a flat roof
 * with a thin projecting slab and a set-back top storey (苏州图书馆); White, whitewash and grey window frames under a
 * grey tiled roof `g` (the library's wings, 吴宫's blocks, 十中); Colonial, grey brick with red-brick arches under a
 * hipped roof (东吴大学); Clock, its clock tower; Stand, a grandstand, seats stepping down to the field from `lmf`;
 * Ashlar, rough granite blocks with deep barred windows (吴宫泛太平洋's podium, the park's gate piers);
 * Toilet, a new 苏式 public toilet, ToiletOld an older whitewashed one on a lane (ISSUES B64): their door on edge `lmf`;
 * Substation, a grey brick transformer room in an estate (配电房, B67), its door on `lmf`.
 * ChurchGrey, ChurchPink, ChurchRed: a church's hall (ISSUES B78) under a steep gable roof `g`, a cross on its front gable
 * (the end of the ridge nearest edge `lmf`); Tower, its bell tower, square, a pyramid spire and a cross, its walls as
 * the church's (`lmf`: 0 grey brick, 1 pink render, 2 red brick); Silk, 苏州丝绸博物馆's banded grey stone under a flat
 * roof; RedBrick, a red-brick hall under a hipped roof (苏州中学's 红楼).
 */
export const CivicLook = { Stone: 1, White: 2, Colonial: 3, Clock: 4, Stand: 5, Ashlar: 6, Toilet: 7, ToiletOld: 8, Substation: 9, ChurchGrey: 10, ChurchPink: 11, ChurchRed: 12, Tower: 13, Silk: 14, RedBrick: 15 } as const;
export type CivicLook = (typeof CivicLook)[keyof typeof CivicLook];

/**
 * The landmarks' own pieces that aren't buildings (ISSUES B60, civic.ts). Map metres throughout.
 * - stadium: [cx, cy, angle of the long axis, half length, half width, track band, colour (0 red, 1 blue)]: the
 *   running track's outer edge, straights joined by half circles of radius `half width`; inside it the pitch and,
 *   in the ends, courts.
 * - courts: hard courts, [cx, cy, angle, half length, half width, kind] each (0: blue; 1: a football pitch, B189).
 * - fences: iron railings, [x0, y0, x1, y1] each.
 * - gates: a park gate, [x, y, angle along the street, half width, nameIndex] each: granite piers with a name, iron gates.
 * - peaks: single tall Taihu stones on a stone base (瑞云峰), [x, y, height, heading] each.
 * - steps: granite steps up to a door, [x, y, angle down the flight, half width, depth, height] each.
 */
export interface CivicData {
  stadium?: number[];
  courts?: number[];
  fences?: number[];
  gates?: number[];
  peaks?: number[];
  steps?: number[];
}

/**
 * A signboard's look, from the 店面规范 (scripts/lib/shopfronts.mjs, whose header describes the fields):
 * board and letter colours, letter face, second line, layout, logo; and the shop behind it.
 */
export interface SignLook {
  /** Board colour, 'wood', 'lacquer' (black lacquer, gilt edge) or 'none' (letters on the wall). */
  bg: string;
  /** Letter colour, 'gold' or 'steel'; ink2 the second line's. */
  ink: string;
  ink2?: string;
  /** hei | song | kai | brush | round | latin | serif */
  font?: string;
  sub?: string;
  en?: string;
  /** left (the default) | center | latin | circles | logo */
  lay?: string;
  /** [shape, fill, ink, glyph] */
  logo?: [string, string, string, string?];
  /** Colours of the stripes along the board's foot (a chain's brand stripes). */
  band?: string[];
  /** The kind of room behind (ShopKind) and the trade (小类). */
  kind?: string;
  trade?: string;
  /** The chain's real name; set on chains only. */
  real?: string;
  /** One of the shops the user placed. */
  fixed?: 1;
  /** On 平江路: a timber front of its own, the floor above dressed by pingjiang.ts (scripts/lib/streetscape.mjs「平江路的门面」, ISSUES B234). */
  pj?: 1;
  /** A lightbox hung out from the wall (both faces are signs of their own), or a board upstairs: drawn in the near cells whatever its height, not a shop's own board (ISSUES B96). */
  blade?: 1;
  up?: 1;
  /** A company's name in big letters along a roof's front edge (ISSUES B101): drawn with the big names, never a shop's own board. */
  roof?: 1;
  door?: string;
  /** 精气旺座舞厅's own front after the user's photo (danceHall.ts, ISSUES B121): a stair door with a stone frame, its board over it. */
  hall?: 1;
  awn?: string | [string, string];
  wall?: string;
  frame?: string;
  props?: string[];
  /** A chain's shopfront after the real shop (scripts/lib/shopAssign.mjs chainFace, ISSUES B34); chains only. */
  face?: ChainFace;
}

/** What the game draws only for a chain's shopfront (scripts/lib/chainFaces.mjs). */
export interface ChainFace {
  /** glass | kiosk | shop | open | trad | wall | box | bank | hotel | arcade */
  f: string;
  /** The strip above the board: ['stripes', c1, c2] | ['band', c] | ['check', c] | ['eave']. */
  t?: string[];
  /** Upright stripes on the piers: ['stripes', c1, c2]. */
  p?: string[];
  /** The sill under the glass (a colour). */
  s?: string;
  /** What is on the glass: poster | film | listings | menu | dress | stained | comic | arches. */
  g?: string;
  /** The room's own colour, where the chain has one (a colour). */
  o?: string;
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
  /** Parking bays painted along both kerbs of a two-way street (ISSUES R56); 2 along the kerb right of travel of a one-way
   * service road (辅路, 西北街: the bays outside its lane, `vl`). */
  pk?: 1 | 2;
  /** Motor lanes each way (ISSUES R55: one count along the whole street, by its kind and the panorama); absent: by width. */
  ln?: number;
  /** Width (m) of a planted belt (机非分隔带) between the motor lanes and the non-motor lane `f`, in place of the railing. */
  v?: number;
  /** Tree kind (TreeKind) planted along the belt `v`, about one every 6.5 m; absent: only shrubs. */
  vt?: number;
  /** Size of those trees (1: full grown). */
  vs?: number;
  /** The belt's shrubs are red-leaved (红叶石楠, 红花檵木) rather than a green hedge. */
  vh?: 1;
  /**
   * The belt `v` lies along the left of travel of a one-way service road (辅路), inside its width, against the main
   * carriageway beside it (西北街's red-leaved belt between the two-way main road and the one-way service road south of
   * it, 全景 2019-04): no non-motor lane `f`; the lane and its bays right of the belt.
   */
  vl?: 1;
  /**
   * 汀步 across a service road's belt (vl): points [x, y, …] on this piece's line where a row of stepping slabs crosses
   * the hedge, which opens there over about 1.2 m (西北街 -61, 全景 2019-04; B156 r8).
   */
  vw?: number[];
  /** The non-motor lane `f` is only painted off: a solid white line, no railing. */
  fp?: 1;
  /**
   * The non-motor lane `f` and belt `v` are open here, only as drawn: no railing, belt or line, the motor lanes keeping
   * their place (a 路面表's short 机非分隔 无 stretch at a junction or a crossing through the belt; ISSUES R70).
   */
  fo?: 1;
  /**
   * What divides this carriageway from the opposite one, edge to edge: 1 a steel railing on the centre line, 2 only the
   * double yellow line, 3 a black railing with flower boxes (花箱护栏, on 干将桥 and down 道前街, 1 m apart: PLANTER_GAP).
   */
  m?: 1 | 2 | 3;
  /** A green verge, no pavement, left of travel of a one-way carriageway (干将路 along its river). */
  g?: 1;
  /** A bridge way carried on a modern flat slab, not a stone hump (人民桥). */
  fb?: 1;
  /** A covered walkway (廊) runs along this footway: pillars and a tiled roof, pavilions along it (人民桥). */
  cv?: 1;
  /**
   * A railing along the kerb side of a one-way carriageway: 1 black steel with flower boxes (花箱护栏, 干将西路),
   * 2 plain grey steel (干将东路; ISSUES B58).
   */
  kp?: 1 | 2;
  /**
   * Stretches (x0, y0, x1, y1 each) where the kerb railing (kp) gives way to another railing standing along the kerb
   * there (干将东路's brown lattice: one railing in the panoramas, not two; r13, user 11-16).
   */
  kx?: number[];
  /** An unnamed service road beside a cutting (乐桥): the street (WorldData.names) whose 路面表 地面 rows it is checked by (ISSUES R70). */
  gn?: number;
  /** Road standard (RoadStandard): how its surface, markings and pavements look. Footways have none. */
  s?: RoadStandard;
  /**
   * The lane is paved in grey concrete pavers, not asphalt (ISSUES R61): 1 herringbone (人字纹, 定慧寺巷), 2 rows across
   * the lane each half a brick on (横排错缝, 大王家巷), 3 rows along it, 4 old ones worn, sunk and patched (敬文里); 5 poured
   * concrete (水泥, a 路面表's, R65).
   */
  hb?: 1 | 2 | 3 | 4 | 5;
  /** Asphalt down the middle, brick on to the walls each side (殿基巷; a lane without pavements). */
  hs?: 1;
  /** Behind a barrier gate (道闸, 苏州大学): the town's traffic doesn't drive in, though cars may (the player's). */
  nt?: 1;
  /** In 平江路's quarter: few of the town's cars come down it (traffic.ts weights it low; ISSUES B129). */
  fc?: 1;
  /** No pavements, its surface laid wall to wall: a pedestrian street a 路面表 has in asphalt or brick, made a lane shut to traffic (build-mini cutByRoadTables, ISSUES R65). */
  nw?: 1;
  /** Yellow no-parking lines along each kerb: 1 double, no parking (禁停线, 苏州大学's roads); 2 single, no waiting (吉由巷, B115). */
  ye?: 1 | 2;
  /** Carried over the moat by one of WorldData.moatBridges: no deck of its own. */
  bx?: 1;
  /** A footbridge over the moat on this many stone arches, whatever the span (万年桥 3, 吴门桥 1; ISSUES B61). */
  ar?: number;
  /** Kind of tree (TreeKind) in the pavement's pits, in place of the street's usual one (道前街's north side: camphors); -1 none (ISSUES G8). */
  pt?: number;
  /** Its pavement is backed by a strip of lawn and ginkgos down to a river, not by houses (道前街's south side; build-mini lays it out). */
  rv?: 1;
  /** Fallen ginkgo leaves lie on its non-motor lane and pavement (道前街 by 饮马桥, 落叶缓扫; leafLitter.ts). */
  lf?: 1;
  /**
   * A kerbed strip of clipped shrubs along the kerb on its pavement, the street trees and lamps standing in it:
   * 1 a green hedge, 2 red-leaved shrubs (新市路, 百度全景 2021; greenBelts.ts, ISSUES B58).
   */
  kh?: 1 | 2;
  /** Its kerb lamps are lantern lamps (宫灯), not the plain street lamp (人民路, 道前街; build-mini puts them with the lanterns). */
  kl?: 1;
  /**
   * Stretches from a 路面表 (sweep-plan 第 9 步, scripts/lib/roadTable.mjs SG_STRIDE), flat [from, to, centre, edge, kerb]
   * each, from/to metres along `p` from its first point. centre: 0 none, 1 single yellow dashed, 2 single yellow solid,
   * 3 double yellow, 4 yellow dashed beside solid, -1 the way's own; edge: 0 none, 1 white, 2 yellow; kerb bits: 1 a
   * non-motor lane painted off along each kerb, 2 parking bays right of a→b, 4 left, -1 the way's own. markings.ts paints
   * a stretch by these in place of the way's own rule; past them the way's own.
   */
  sg?: number[];
  /**
   * A footbridge's deck this high above the street at its crown (m): 吴门桥 (about 10 m over the water), the flat-topped
   * one north of 阊门 (ISSUES R43). Its approaches run out as far as the height asks, as stone flights.
   */
  bh?: number;
  /**
   * A tall footbridge's one arch this wide (m), at the start of the water from the road's first point, the crown over it;
   * the rest of the water under a solid flight, both flights straight steps to a short level top (吴门桥, B204).
   */
  aw?: number;
  /** That footbridge is level across the water on stone piers, a straight flight up to it at either end (阊门 north). */
  bf?: 1;
  /** An elevated road bridge, its deck this high (m) over what it crosses, ramping down to the street (东吴桥; ISSUES R43). */
  vd?: number;
  /** A footpath's surface where it is known: 1 tarmac, 2 porous concrete (the moat belt's 步道; ISSUES R43). Else the pale footway band. */
  ws?: 1 | 2;
}

/** Parapets of the moat bridges: granite posts with carved panels between (栏板望柱), or with black iron lattice. */
export const Parapet = { Stone: 0, Lattice: 1 } as const;
export type Parapet = (typeof Parapet)[keyof typeof Parapet];

/**
 * 苏州站南广场 and the ferry to 平门 (ISSUES B74; scripts/lib/stationSquare.mjs). The square is laid out in its own
 * frame: u along the station front (east-north-east), v toward the station, the origin at 范仲淹's statue.
 */
export interface StationData {
  /** The frame's origin (the statue) and the angle of its u axis. */
  o: [number, number];
  a: number;
  /** v of the water's edge in front of the square; the viewing platform on the axis: [half width, how far out]. */
  quay: number;
  platform: [number, number];
  /**
   * The landings: 南广场码头 (the ferry's), 平门码头, and the other boats' in front of the west pavilion (no name).
   * Each a pontoon centred at (x, y), its long side along angle a, l long and w wide, and the gangway down to it
   * [land x, y, pontoon x, y].
   */
  docks: { n: string; x: number; y: number; a: number; l: number; w: number; g: [number, number, number, number] }[];
  /** The ferry's round: 南广场码头 to 平门码头, and back, each from berth to berth (flat x, y). */
  routes: [FlatPoints, FlatPoints];
}

/**
 * A bridge over the moat (护城河) as they really are: a modern concrete deck on piers, flat, from
 * parapet to parapet over every carriageway that crosses there, with a raised pavement along each
 * side (百度全景, 2019-22). The roads it carries are marked `bx`.
 */
export interface MoatBridgeData {
  /** Centre line, running on a little past the water at both ends. */
  p: FlatPoints;
  /** Width between the parapets. */
  w: number;
  /** Width of the pavement along each side, within w (0: none, the covered walkways of 平门桥 instead). */
  walk: number;
  /** Class and standard of the roads it carries, for its tarmac. */
  k: RoadClass;
  s?: RoadStandard;
  pa: Parapet;
  /**
   * The carriageways across the deck, 5 numbers each: the offset of its centre from the centre line
   * (right of the line's direction positive), its width, its traffic's direction along the line (1, -1,
   * or 0 both ways), and the width of a non-motor lane railed off along its kerb, or only painted off.
   * The deck carries their lines and railings itself: the moat bridges are past the town's edge,
   * where the road network (and with it markings.ts, pavements.ts, laneFences.ts) stops.
   */
  cw: number[];
  /** What divides two carriageways (as RoadData.m: 1 a railing, 2 the double yellow line, 3 flower boxes). */
  m?: 1 | 2 | 3;
  /** Steel tied arches (系杆拱) this far either side of the centre line, at the carriageway's edges (齐门大桥). */
  ta?: number;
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
  /**
   * Open paved places; `pv`: paved in the pedestrian streets' granite tiles (玄妙观's forecourt and court, 北局);
   * `tp`: its trees stand in low square granite planters (相门广场).
   */
  plazas: (PolygonData & { pv?: 1 | 2; tp?: 1; as?: 1 })[];
  /** The landmarks' own pieces that aren't buildings (ISSUES B60). */
  civic?: CivicData;
  /** Hospitals, police and fire stations, outside only (ISSUES B76, dutySites.ts). */
  duty?: DutySite[];
  /** Duty vehicles parked before them: [x, y, map angle of the nose, kind (DutyCar)] each. */
  dutyCars?: number[];
  /** 苏州站南广场 and the ferry's landings (ISSUES B74). */
  station?: StationData;
  water: { polys: PolygonData[]; lines: WaterLineData[] };
  green: GreenData[];
  pois: PoiData[];
  /**
   * Shop signboards, 8 numbers each: [xLeft, yLeft, xRight, yRight, bottom,
   * height, look, textIndex]. The two points are the board's bottom edge on
   * the facade, left to right as seen from the street; look indexes signLooks.
   */
  signs: number[];
  /**
   * Runtime only (beiju.ts makeRoomForTowers): stretches of wall, [x0, y0, x1, y1] each, before which no shop unit opens
   * (shops.ts): 人民商场's lift towers stand there (B244 第三批).
   */
  shopGaps?: number[];
  signTexts: string[];
  /** How each board looks and what shop it is (scripts/lib/shopAssign.mjs); 0-9 are plain boards. */
  signLooks?: SignLook[];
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
  /**
   * The first yard wall run (run number, not offset) of the walls joining the houses along the lanes (丁1c, ISSUES B170);
   * those have no door of their own, theirs are in yardGates.
   */
  yardLaneFrom?: number;
  /** Their yard doors, 4 numbers each: [x, y, angle along the wall, kind]; kind 0 a plain door, 1 under a small gate roof (门楼). */
  yardGates?: number[];
  /**
   * The lanes paved on to the walls (丙3, ISSUES R91; laneAprons.ts): [road, side (1 left, -1 right of its line's
   * direction), n, s1, r1, ..., sn, rn] each, the strip's outer edge as n points: m along the line (within one piece of
   * it), m out from its middle.
   */
  laneAprons?: number[];
  /**
   * The bare ground along the streets covered (沿街不留裸地, scripts/lib/vergeFill.mjs), as written: k 0 paving level with the
   * pavement behind it (surfaceLevels.ts VERGE_Y.paving), 1 lawn a little below that (VERGE_Y.lawn), 2 lawn and 3 paved
   * ground at the ground beside the lanes; read through vergeData.ts vergesOf. pavements.ts draws the raised paving and the
   * faces, ground.ts the lawns and the ground paving; people stand on the raised ones (Terrain.addPads).
   */
  verges?: VergeRaw[];
  /**
   * The old estates' fixtures (ISSUES B65, amenities.ts), 5 numbers each: [x, y, face, kind, n]; face the map angle its
   * front looks to; kind 0 a waste point, 1 a bike shed of n bays, 2 a parcel locker, 3 a bench, 5 a waist twister,
   * 6 leg-stretch bars, 7 a walker.
   */
  amenities?: number[];
  /** Texts of the street signs (amenities kinds 20-24, ISSUES G14): `名|PINYIN`, `左|直|右`, `景点|English|箭头|距离`, `停车场|空位`. */
  kitTexts?: string[];
  /** Concrete utility poles down the lanes (ISSUES B67, poles.ts): [x, y, angle along the street, run] each; lines run between neighbours of a run. */
  poles?: number[];
  /** What the grid sweep found on the streets (ISSUES B115, streetFinds.ts): FIND_STRIDE numbers each, the street to the right of a→b. */
  finds?: number[];
  /** Building sites (ISSUES B69, sites.ts): [ax, ay, bx, by, height, hoarding distance, look] each; the wall a→b, outside to its right. */
  sites?: number[];
  /** Indexes (run numbers, not offsets) of the yardWalls that are bare cement render, not whitewash (ISSUES B50). */
  yardCement?: number[];
  /**
   * Temple walls along a street front, 5 numbers each: [x0, y0, x1, y1, color]; color 0 the ochre
   * red of 文庙, 1 the yellow of a Buddhist temple (报恩寺 at 北寺塔).
   */
  streetWalls?: number[];
  /**
   * Gates of walled compounds on the street fronts (苏州中学), 5 numbers each: x, y, the
   * angle along the street (the street lies to its left), the opening's width, and the
   * name (index into names) on the plaque. Their walls are among gardenWalls.
   */
  compoundGates?: number[];
  /**
   * Gates of the old estates (老新村) on the streets (ISSUES B114), 6 numbers each: x, y (the drive's middle at the
   * back of the pavement), the angle along the street (the estate to its left), the drive's width, the name on the
   * pier, and how far the folding gate is drawn across (0..1). See src/world/estateGates.ts.
   */
  estateGates?: number[];
  /**
   * Yellow box markings (黄色网状线, no stopping) across a junction or before a gate (ISSUES R62), 5 numbers each: x, y
   * (the middle), the angle along the street, length along it, width across. Painted by markings.ts.
   */
  yellowBoxes?: number[];
  /**
   * Other road paint the grid sweep found (B3 second re-sweep), 6 numbers each: kind (0 a zebra crossing with no
   * signal, 1 a yellow box along a kerb where bikes park, 2 the yellow zigzag before a bus stop), x, y (the middle), the
   * angle along the street, length along it, width across. Painted by markings.ts.
   */
  paintMarks?: number[];
  /** 平江河's rowed tourist boats (ISSUES B129): their way down the river from the landing (flat x, y list), and the landing. */
  rowBoats?: { p: number[]; pier: [number, number]; landing?: [number, number] }[];
  /**
   * The scenic spots' main gates as the panoramas show them, and where the T-key tour lands (ISSUES B126), 7 numbers
   * each: x, y (the middle of the gate's front), the angle along its front (the place to its left), the kind (SCENIC
   * in src/world/scenicGates.ts; 0 a landing spot with no gate, x, y then what it faces), the place's name, and the
   * landing spot's x, y in front of it.
   */
  scenicGates?: number[];
  /** Rockeries (假山) in the gardens, 5 numbers each: [x, y, radius, height, seed]. */
  rockeries?: number[];
  /** Earth hills in the gardens (沧浪亭's 土山), [cx, cy, rx, ry, angle, height] each: Terrain.moundAt (ISSUES G13). */
  mounds?: number[];
  /** Lantern lamps outside the planted belts (干将河's banks, the 乐桥 cutting): [x, y, armAngle] each. */
  lanterns?: number[];
  /**
   * Planted beds beside the 乐桥 cutting, between each slip road and the cutting's flower boxes:
   * strips of stations from end to end, [kerbX, kerbY, farX, farY] at each, the kerb side along
   * the slip road. Kerbed and planted like the belts (GreenBelts): a hedge along the kerb, lawn behind.
   */
  plantedBeds?: number[][];
  /** City walls: centre lines, the moat (outside) to the right of each line's direction. */
  cityWalls?: FlatPoints[];
  /**
   * Stairs up the city walls (ISSUES B75), 4 numbers each: the wall (index into cityWalls), the distance along it
   * where the flight starts down from its landing, the way it goes down along the wall (+1 with the line, -1
   * against), and the side of the wall it stands on (+1 left of the line, the town side).
   */
  cityWallStairs?: number[];
  /** Gate towers on the city walls, 4 numbers each: [x, y, the wall's angle there, nameIndex]. */
  cityGates?: number[];
  /**
   * Campus gates (苏州大学's on 干将东路), 8 numbers each: x, y and the angle along the street (the
   * street to its left, the campus to its right), the drive's width, the forecourt's depth to the
   * main building, that building's half length and half depth, and the name (index into names).
   */
  campusGates?: number[];
  /** Bridges over the moat (the compact map's edge). */
  moatBridges?: MoatBridgeData[];
  /**
   * (B3 fifth re-sweep, 中街路's 桃坞桥 全景 2022-09 #3) A bridge's wide paved terrace beside its pavement, 5 numbers each:
   * x0, y0, x1, y1 (its middle line, the town's side of it on the right, its granite balustrade on the left), half width.
   */
  bridgeWalks?: number[];
  /**
   * Archways, 5 numbers each: [x, y, angle of the span, span, kind]; kind 0 a stone memorial archway
   * (牌坊) across a street, 1 a yellow temple gate across a lane (玄妙观's 西脚门 and 东脚门), 2 a stone one of two
   * posts and one opening that cars drive through (定慧寺巷, B120).
   */
  archways?: number[];
  /**
   * Temple gate halls (玄妙观's 山门), 6 numbers each: [x, y, angle along the front, half length,
   * half depth, nameIndex]; the front (the street) on the right of the angle.
   */
  templeHalls?: number[];
}

/**
 * Tree and plant kinds in WorldData.trees, mirrored in scripts/lib/streetscape.mjs:
 * camphor (香樟), plane tree (悬铃木), weeping willow (垂柳), osmanthus (桂花),
 * pine, bamboo, maple, ginkgo, a shrub, a potted plant; plane trees and camphors
 * along the streets with their trunks whitewashed (刷白) to a man's height; the big
 * round planters down 观前街, a young tree in a tub; and 道前街's ginkgos in their autumn
 * gold, those in the pavement whitewashed. GardenPine (18) is not from the generator: 拙政园's and 狮子林's pines are
 * replanted as it by their landmark code (gardenTrees.ts gardenPines; ISSUES B219), streetscape.mjs does not know it.
 */
export const TreeKind = { Camphor: 0, Plane: 1, Willow: 2, Osmanthus: 3, Pine: 4, Bamboo: 5, Maple: 6, Ginkgo: 7, Shrub: 8, Pot: 9, PlaneStreet: 10, CamphorStreet: 11, Planter: 12, GinkgoGold: 13, GinkgoGoldStreet: 14, CrapeMyrtle: 15, Palm: 16, Metasequoia: 17, GardenPine: 18 } as const;
export type TreeKind = (typeof TreeKind)[keyof typeof TreeKind];
export const TREE_STRIDE = 4;
export const ROCKERY_STRIDE = 5;

/** Numbers per bus stop in WorldData.busStops. */
export const BUS_STOP_STRIDE = 6;
/** Numbers per fixture in WorldData.amenities. */
export const AMENITY_STRIDE = 5;
/** WorldData.finds (streetFinds.ts): ax, ay, bx, by, kind, n, h. */
export const FIND_STRIDE = 7;
/** Numbers per pole in WorldData.poles. */
export const POLE_STRIDE = 4;
/** Numbers per building site in WorldData.sites. */
export const SITE_STRIDE = 7;

/**
 * One piece of WorldData.verges as written: its ring q (holes h) as the first point in decimetres and then each next
 * point's step from the last in decimetres; e (he for the holes) a digit per edge from each point to the next (raised
 * ones only): 0 no face (under the pavement, in a wall, under the paving), 1 a face down to the lawn, 2 down to the ground.
 * k 0 paving and 1 lawn level with the pavements, 2 lawn and 3 paving at the ground beside the lanes (a: 1 the lane's
 * asphalt, at a lane's mouth), 4 a ramp from the pavements' level at s's first point [x, y] down to the ground at its
 * second (decimetres), behind a pavement's ramped end.
 */
export interface VergeRaw { k: 0 | 1 | 2 | 3 | 4; q: number[]; h?: number[][]; e?: string; he?: string[]; a?: 1; s?: number[] }
/** One piece of WorldData.verges read (vergeData.ts): rings in map metres. */
export interface VergeData { k: 0 | 1 | 2 | 3 | 4; p: number[]; hl?: number[][]; e: string; he?: string[]; a?: 1; s?: number[] }
