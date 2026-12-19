import { NIGHT_MULLIONS, REAL_GLAZING, REAL_LAYERS, WOOD_LATTICE } from './realLook';
import { REAL_LAUNDRY } from './laundry';
import * as THREE from 'three';
import { releaseCanvasAfterUpload } from './meshBuilder';
import { BUILD_KNOB } from './buildLook';

/**
 * Procedurally painted facade atlas: a grid of tiles, one "bay" wide and one
 * storey tall each, 4 variants per row. Painted on a canvas at startup so no
 * image assets need downloading.
 */

export const Facade = {
  None: 0,
  TradSide: 1, // 粉墙: blank whitewashed side/back walls
  TradHouse: 2, // street-facing house: doors, lattice windows
  TradShop: 3, // old-street shophouse: wooden shopfront, lattice upper floor
  Residential: 4, // 1980s-90s tiled walk-up: grilles, AC units, laundry
  ResidentialShop: 5, // walk-up with shops on the ground floor
  Commercial: 6, // glass / stone commercial block
  TempleFront: 7,
  TempleSide: 8,
  Roof: 9, // 小青瓦 roof tiles
  Stone: 10, // 条石: granite ashlar of canal embankments (驳岸) and bridges
  Paving: 11, // 青石板: granite slabs of bridge decks
  GardenFront: 12, // garden halls: chestnut lattice doors (格扇) between dark columns
  Sidewalk: 13, // 人行道: grey granite paving slabs with a darker border course
  BrickSide: 14, // 青砖: bare grey-brick side and back walls of older houses
  TradTimber: 15, // street-facing house with a timber-boarded upper floor and balcony rail
  ResidentialNew: 16, // 2000s walk-up: white tiles, big aluminium windows, no grilles
  ShutterShop: 17, // walk-up whose ground floor is roller-shuttered shops (卷帘门)
  Xincun: 18, // 老新村 walk-up of the old town, repainted white with grey trim: cages, AC covers, enclosed balconies, garages below
  XincunSide: 19, // its gable ends and short walls: whitewash, downpipes, a few small windows
  PedTiles: 20, // 步行街: warm granite tiles, 60 cm square (观前街)
  Setts: 21, // 老巷: small granite setts (小方石) in rows across the lane (悬桥巷, 醋库巷)
  Hedge: 22, // clipped hedge (绿篱, 红叶石楠): leaves in light and shade over the vertex colour
  Granite: 23, // fine-grained granite without joints: the stone balls (石球)
  Herringbone: 24, // 人字纹砖: grey concrete pavers laid herringbone, a lane's carriageway (定慧寺巷)
  TradShopWhite: 25, // whitewashed 仿古 shop row (人民路, 观前街's arcades): the shophouse's ground floor, lattice windows in white walls above
  WallPlain: 26, // garden, yard and temple walls: plaster over a plinth, no doors or windows (their 漏窗 are modelled)
  WallCement: 27, // bare cement render of a compound wall along the lanes (平家巷): roughcast, a joint every 3 m, a darker skirting
  TradVacant: 28, // an empty old house (空关老宅): windows and side doors bricked up, a rusty iron sheet on the door, 危房 sign
  Renheng: 29, // 仁恒仓街 (2023): full-height glass shopfronts in dark steel below, white ceramic louvres woven in diamonds above
  GlassBrick: 30, // 狮子口遗址馆's curving walls of white glass brick
  MetalRoof: 31, // dark grey standing-seam metal roof (仁恒仓街)
  // The landmarks drawn each in its own way (ISSUES B60, buildings.ts addCivic):
  CivicStone: 32, // 苏州图书馆: light stone panels, square windows in dark frames, the glass entrance below
  CivicWhite: 33, // whitewashed public buildings under grey roofs: grey aluminium windows, a grey plinth (图书馆's wings, 吴宫, 十中)
  Colonial: 34, // 东吴大学 (1903-): grey brick, red-brick arches and quoins, white keystones and sills, arcades
  Ashlar: 35, // rough granite blocks with deep barred windows (吴宫泛太平洋's podium, 苏州公园's gate piers)
  Stand: 36, // 苏州市体育场's stands from the street: dark grey brick and glass below a red band, white above with slit windows
  // Public toilets (ISSUES B64, buildings.ts addCivic): each front one tile across.
  Toilet: 37, // a new 苏式 one's front: white walls over a grey plinth, barred frosted windows, the door in a cream surround, the plaque
  ToiletOld: 38, // an older one on a lane: peeling whitewash, a cement plinth, two doorways under 女 and 男, a barred window
  ToiletSide: 39, // the new one's ends and back: the same wall and plinth, a small high window
  Substation: 40, // a transformer room's front (配电房, 平家巷): grey brick, a rusty steel double door, louvres, the 高压危险 sign
  ChurchGrey: 41, // the old churches of grey brick (圣约翰堂, 使徒堂, 天主堂): tall round-headed windows of coloured glass ringed in red brick, buttresses
  ChurchPink: 42, // 乐群社会堂 on 宫巷: orange-pink render, round-headed windows in white surrounds (B245)
  ChurchRed: 43, // red brick (救世堂, 苏州中学's 红楼): round-headed windows with white keystones and sills
  SilkStone: 44, // 苏州丝绸博物馆: pale grey stone in horizontal bands of light and dark, narrow vertical slits of glass
  GlassWall: 45, // a whole glass curtain wall, dark blue-grey panes in silver mullions on every storey (美罗商城 on 人民路, the ONLY mall at 临顿路; ISSUES B105)
  BrickBond: 46, // 砖巷: grey concrete pavers in rows across the lane, each half a brick on (大王家巷; ISSUES R61)
  BrickAlong: 47, // the same in rows along the lane
  BrickOld: 48, // old pavers worn round, sunk and patched, wide dirty joints (敬文里, 河沿街)
  // 平江路 (用户 11-06, ISSUES B129; 全景 2015-07 新桥, 2017-05 干将路口):
  Cobbles: 49, // 弹石: dark grey river cobbles packed in dark mortar, worn round and polished on top, either side of the slabs
  SlabBand: 50, // the street's spine: two rows of long blue-grey granite slabs laid along it, joints staggered, feet-worn
  ShutterShut: 51, // ShutterShop with every shutter down: shops long shut (现实表 卷帘关, b.cl); the shader keeps to the shut variants
  // Clad blocks (现实表 墙 石材/金属板, ISSUES B143; 全景 2022-09 人民路 美罗、中国银行, 观前街 2016-22): the street fronts with
  // shops below, the other sides clad down to the ground. The stone takes its colour from the wall tint (b.sc).
  StoneClad: 52, // dry-hung stone panels, windows in silver frames
  StoneCladSide: 53,
  MetalClad: 54, // aluminium panels, a band of windows along each floor
  MetalCladSide: 55,
} as const;
/** Number of facade kinds (the shader's layout table has one entry per kind). */
export const FACADE_KINDS = 56;

const TILE = 256;
export const NEW_FLAT_WINDOW = { x: 34, y: 54, height: 120 } as const;
const COLS = 4;
const Row = {
  TradBlankUpper: 0,
  TradBlankGround: 1,
  TradHouseGround: 2,
  TradHouseUpper: 3,
  TradShopGround: 4,
  TradShopUpper: 5,
  ResUpper: 6,
  ShopGround: 7,
  CommercialUpper: 8,
  TempleFront: 9,
  TempleWall: 10,
  Roof: 11,
  ResGround: 12,
  Stone: 13,
  Paving: 14,
  GardenFront: 15,
  Sidewalk: 16,
  Brick: 17,
  TimberUpper: 18,
  ResUpperNew: 19,
  ShutterGround: 20,
  XincunUpper: 21,
  XincunGround: 22,
  XincunSide: 23,
  Tiles: 24,
  Setts: 25,
  Hedge: 26,
  Granite: 27,
  // (The silk museum's stone on the first page, so the brick rows sit together on the second: at a lane's grazing
  // angle the far mip levels take in the next row, and a pale row there drew a pale line along every tile edge.)
  SilkStone: 28,
  WallGround: 29,
  WallUpper: 30,
  // The second page (a texture of its own: the first is 7936 px tall, near the 8192 most GPUs take).
  VacantGround: 31,
  VacantUpper: 32,
  Cement: 33,
  RenhengGround: 34,
  RenhengUpper: 35,
  GlassBrick: 36,
  MetalRoof: 37,
  CivicStoneGround: 38,
  CivicStoneUpper: 39,
  CivicWhiteGround: 40,
  CivicWhiteUpper: 41,
  ColonialGround: 42,
  ColonialUpper: 43,
  Ashlar: 44,
  StandGround: 45,
  StandUpper: 46,
  Toilet: 47,
  ToiletOld: 48,
  ToiletSide: 49,
  Substation: 50,
  ChurchGrey: 51,
  ChurchPink: 52,
  ChurchRed: 53,
  GlassWall: 54,
  BrickBond: 55,
  BrickAlong: 56,
  BrickOld: 57,
  Herringbone: 58,
  Cobbles: 59,
  SlabBand: 60,
  CladStone: 61,
  CladMetal: 62,
} as const;
/** Rows of the first page; rows from here on are on the second page (FACADE_ROWS2 of them). */
export const FACADE_ROWS = 31;
export const FACADE_ROWS2 = 32;

interface Layout {
  /** Bay width in meters (one tile across). */
  bay: number;
  /** Ground floor height and upper floor height in meters. */
  ground: number;
  upper: number;
  rowGround: number;
  rowUpper: number;
}

export const FACADE_LAYOUT: Record<number, Layout> = {
  [Facade.TradSide]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradBlankGround, rowUpper: Row.TradBlankUpper },
  [Facade.TradHouse]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradHouseGround, rowUpper: Row.TradHouseUpper },
  [Facade.TradShop]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradShopGround, rowUpper: Row.TradShopUpper },
  [Facade.Residential]: { bay: 3.3, ground: 3.2, upper: 3.0, rowGround: Row.ResGround, rowUpper: Row.ResUpper },
  [Facade.ResidentialShop]: { bay: 3.4, ground: 3.6, upper: 3.0, rowGround: Row.ShopGround, rowUpper: Row.ResUpper },
  [Facade.Commercial]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.ShopGround, rowUpper: Row.CommercialUpper },
  [Facade.TempleFront]: { bay: 3.8, ground: 4.8, upper: 4.0, rowGround: Row.TempleFront, rowUpper: Row.TempleWall },
  [Facade.TempleSide]: { bay: 3.8, ground: 4.8, upper: 4.0, rowGround: Row.TempleWall, rowUpper: Row.TempleWall },
  [Facade.Roof]: { bay: 2, ground: 2, upper: 2, rowGround: Row.Roof, rowUpper: Row.Roof },
  [Facade.Stone]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Stone, rowUpper: Row.Stone },
  [Facade.Paving]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Paving, rowUpper: Row.Paving },
  [Facade.GardenFront]: { bay: 3.4, ground: 3.4, upper: 3.0, rowGround: Row.GardenFront, rowUpper: Row.GardenFront },
  [Facade.Sidewalk]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Sidewalk, rowUpper: Row.Sidewalk },
  [Facade.BrickSide]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.Brick, rowUpper: Row.Brick },
  [Facade.TradTimber]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradHouseGround, rowUpper: Row.TimberUpper },
  [Facade.ResidentialNew]: { bay: 3.3, ground: 3.2, upper: 3.0, rowGround: Row.ResGround, rowUpper: Row.ResUpperNew },
  [Facade.ShutterShop]: { bay: 3.4, ground: 3.6, upper: 3.0, rowGround: Row.ShutterGround, rowUpper: Row.ResUpper },
  [Facade.ShutterShut]: { bay: 3.4, ground: 3.6, upper: 3.0, rowGround: Row.ShutterGround, rowUpper: Row.ResUpper },
  [Facade.Xincun]: { bay: 3.3, ground: 2.6, upper: 2.9, rowGround: Row.XincunGround, rowUpper: Row.XincunUpper },
  [Facade.XincunSide]: { bay: 3.3, ground: 2.6, upper: 2.9, rowGround: Row.XincunSide, rowUpper: Row.XincunSide },
  [Facade.PedTiles]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Tiles, rowUpper: Row.Tiles },
  [Facade.Setts]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Setts, rowUpper: Row.Setts },
  [Facade.Hedge]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Hedge, rowUpper: Row.Hedge },
  [Facade.Granite]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Granite, rowUpper: Row.Granite },
  [Facade.Herringbone]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Herringbone, rowUpper: Row.Herringbone },
  [Facade.BrickBond]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.BrickBond, rowUpper: Row.BrickBond },
  [Facade.BrickAlong]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.BrickAlong, rowUpper: Row.BrickAlong },
  [Facade.BrickOld]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.BrickOld, rowUpper: Row.BrickOld },
  [Facade.Cobbles]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Cobbles, rowUpper: Row.Cobbles },
  [Facade.SlabBand]: { bay: 2.4, ground: 2.4, upper: 2.4, rowGround: Row.SlabBand, rowUpper: Row.SlabBand },
  [Facade.TradShopWhite]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradShopGround, rowUpper: Row.TradHouseUpper },
  [Facade.WallPlain]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.WallGround, rowUpper: Row.WallUpper },
  [Facade.WallCement]: { bay: 3.0, ground: 3.0, upper: 3.0, rowGround: Row.Cement, rowUpper: Row.Cement },
  [Facade.TradVacant]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.VacantGround, rowUpper: Row.VacantUpper },
  [Facade.Renheng]: { bay: 4.0, ground: 5.0, upper: 4.6, rowGround: Row.RenhengGround, rowUpper: Row.RenhengUpper },
  [Facade.GlassBrick]: { bay: 2.4, ground: 2.4, upper: 2.4, rowGround: Row.GlassBrick, rowUpper: Row.GlassBrick },
  [Facade.MetalRoof]: { bay: 2.4, ground: 2.4, upper: 2.4, rowGround: Row.MetalRoof, rowUpper: Row.MetalRoof },
  [Facade.CivicStone]: { bay: 4.2, ground: 5.0, upper: 4.0, rowGround: Row.CivicStoneGround, rowUpper: Row.CivicStoneUpper },
  [Facade.CivicWhite]: { bay: 3.6, ground: 3.6, upper: 3.3, rowGround: Row.CivicWhiteGround, rowUpper: Row.CivicWhiteUpper },
  [Facade.Colonial]: { bay: 3.8, ground: 4.2, upper: 4.0, rowGround: Row.ColonialGround, rowUpper: Row.ColonialUpper },
  [Facade.Ashlar]: { bay: 3.0, ground: 3.0, upper: 3.0, rowGround: Row.Ashlar, rowUpper: Row.Ashlar },
  [Facade.Stand]: { bay: 4.0, ground: 4.0, upper: 3.6, rowGround: Row.StandGround, rowUpper: Row.StandUpper },
  // (The toilets' sizes are build-mini.mjs's: 6.4 x 3.2 m and 5.0 x 2.9 m fronts.)
  [Facade.Toilet]: { bay: 6.4, ground: 3.2, upper: 3.2, rowGround: Row.Toilet, rowUpper: Row.Toilet },
  [Facade.ToiletOld]: { bay: 5.0, ground: 2.9, upper: 2.9, rowGround: Row.ToiletOld, rowUpper: Row.ToiletOld },
  [Facade.ToiletSide]: { bay: 3.8, ground: 3.2, upper: 3.2, rowGround: Row.ToiletSide, rowUpper: Row.ToiletSide },
  [Facade.Substation]: { bay: 3.6, ground: 3.0, upper: 3.0, rowGround: Row.Substation, rowUpper: Row.Substation },
  [Facade.ChurchGrey]: { bay: 3.6, ground: 4.6, upper: 4.2, rowGround: Row.ChurchGrey, rowUpper: Row.ChurchGrey },
  // (Its towers four storeys in 13.5 m, a window a storey on each face 3.3 m across: church_2019_front_h79_up, B245.)
  [Facade.ChurchPink]: { bay: 3.3, ground: 3.6, upper: 3.2, rowGround: Row.ChurchPink, rowUpper: Row.ChurchPink },
  [Facade.ChurchRed]: { bay: 3.4, ground: 3.8, upper: 3.6, rowGround: Row.ChurchRed, rowUpper: Row.ChurchRed },
  [Facade.SilkStone]: { bay: 4.0, ground: 4.0, upper: 4.0, rowGround: Row.SilkStone, rowUpper: Row.SilkStone },
  [Facade.GlassWall]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.ShopGround, rowUpper: Row.GlassWall },
  [Facade.StoneClad]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.ShopGround, rowUpper: Row.CladStone },
  [Facade.StoneCladSide]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.CladStone, rowUpper: Row.CladStone },
  [Facade.MetalClad]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.ShopGround, rowUpper: Row.CladMetal },
  [Facade.MetalCladSide]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.CladMetal, rowUpper: Row.CladMetal },
};

// ---------- painting helpers ----------

type Ctx = CanvasRenderingContext2D;

// ---------- the night glow (art-style「昼夜、天气、季节」: 每张立面多一张发光图, ISSUES B55) ----------
//
// While the atlas is painted, a second, half-size canvas gets the light that shows at night: each
// window's glass and each shop's lit inside, painted where the helpers paint them (lightUp). Everything
// the painters draw after that (glazing bars, frames, cages, a translucent film) is drawn again on the
// glow canvas in black at its own opacity (mirrored), so the bars stay dark against the lit glass.

/** The glow canvas being painted alongside the atlas, or null. */
let glowCtx: Ctx | null = null;
/** The gloss canvas painted alongside too (ISSUES B94): white where there is glass, so the PBR facade mirrors the sky there. */
let glossCtx: Ctx | null = null;
/**
 * The windows lit on the page being painted, each with a number (1-254) that goes into the gloss's green channel
 * once the page is done (the shader reads only its red): the facade shader lights each window of a bay on its own
 * by it (ISSUES B124), rather than the whole bay's storey together.
 */
let windowIds: { m: DOMMatrix; x: number; y: number; w: number; h: number; id: number }[] | null = null;

// ---------- the relief (ISSUES B102) ----------
//
// A third canvas painted alongside holds how far each texel stands out from the wall's quad: 1 at the quad
// (a sill, a cage, an AC unit, the paving's slabs), RELIEF.wall the wall itself a little behind, the glass,
// doors and shop rooms set back further, the paving's joints a centimetre or two down. The facade shader
// (buildings.ts) marches the view ray through it (parallax occlusion), shades it from the sun (self-shadow)
// and tilts the normal by its slope, so the painted windows become hollows and the ledges throw shadows.

/** The relief canvas being painted alongside, or null. */
let reliefCtx: Ctx | null = null;
/**
 * ?real=1 (not with ?rwin=0; realWalls.ts REAL_WINDOWS, the same test; ISSUES B192 第十二轮): every pane of glass marked
 * on the gloss, a cage's glass less; and the windows' frames set back in their openings (RELIEF.sash).
 */
const REAL_GLASS = REAL_LAYERS >= 2 && new URLSearchParams(location.search).get('rwin') !== '0';
export const RELIEF = {
  /** Metres between relief 0 and 1. */
  scale: 0.22,
  /** The wall itself (0.04 m behind the quad), its frames and trim a hair in front of it, what stands on the quad. */
  wall: 0.82, frame: 0.87, trim: 0.92, proud: 1.0,
  /** Glass 0.15 m behind the wall; a timber lattice or a door less; a shop's room the deepest. */
  glass: 0.14, lattice: 0.32, door: 0.42, room: 0.0,
  /**
   * A window's own frame and mullions over its glass: at the wall's face as painted (the frame's level); under ?real=1
   * a centimetre proud of the glass at the back of the opening, as windows are set, so the opening's edge is the wall
   * itself and its reveal shows in the wall's colour (buildings.ts, the facade shader's winSide). Off unless ?rwinsash=1:
   * seen close and at a slant the set-back frame smeared into a blue-grey band and left a pale line hanging over the
   * window (第十二轮第三次返工); the reveal that went with it is off too (?rwinside=1).
   */
  sash: REAL_GLASS && new URLSearchParams(location.search).get('rwinsash') === '1' ? 0.05 : 0,
  /** A cage or grille over a window: its plane behind the wall, its bars standing proud. */
  cage: 0.6, bar: 0.97,
  /** Paving: the slabs near the quad (the feet stand on it), the joints a centimetre and a half down. */
  ground: 0.95, joint: 0.88,
};
const reliefGrey = (k: number) => { const v = Math.round(255 * Math.max(0, Math.min(1, k))); return `rgb(${v},${v},${v})`; };
/** Sets a rectangle's relief. */
function relief(x: number, y: number, w: number, h: number, k: number): void {
  const g = reliefCtx;
  if (!g) return;
  g.fillStyle = reliefGrey(k);
  g.fillRect(x, y, w, h);
}
/** A straight bar (a cage bar, a mullion) in relief. */
function reliefLine(x0: number, y0: number, x1: number, y1: number, width: number, k: number): void {
  const g = reliefCtx;
  if (!g) return;
  g.strokeStyle = reliefGrey(k);
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}
/** A shape's relief: `draw` traces the path on the relief canvas (arches, lanterns). */
function reliefPath(draw: (g: Ctx) => void, k: number): void {
  const g = reliefCtx;
  if (!g) return;
  g.fillStyle = reliefGrey(k);
  g.beginPath();
  draw(g);
  g.fill();
}
/** A relief that runs from `k0` to `k1` across a rectangle (a rounded cover tile, a worn sett), horizontally or down. */
function reliefGradient(x: number, y: number, w: number, h: number, stops: [number, number][], down = false): void {
  const g = reliefCtx;
  if (!g) return;
  const grad = down ? g.createLinearGradient(0, y, 0, y + h) : g.createLinearGradient(x, 0, x + w, 0);
  for (const [t, k] of stops) grad.addColorStop(t, reliefGrey(k));
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
}

/** Marks glass on the gloss canvas (`k` 0..1: how glossy), in its red, or (`pane`, ?real=1's clear panes) in its blue. */
function glossy(x: number, y: number, w: number, h: number, k = 1, pane = false): void {
  const g = glossCtx;
  if (!g) return;
  g.save();
  g.globalCompositeOperation = 'lighten';
  const v = Math.round(255 * k);
  g.fillStyle = pane ? `rgb(0,0,${v})` : `rgb(${v},${v},${v})`;
  g.fillRect(x, y, w, h);
  g.restore();
}

const MIRRORED = new Set(['beginPath', 'moveTo', 'lineTo', 'arc', 'ellipse', 'rect', 'closePath', 'quadraticCurveTo', 'bezierCurveTo', 'save', 'restore', 'clip', 'translate', 'rotate', 'scale']);
const MIRRORED_PROPS = new Set(['globalAlpha', 'lineCap', 'lineJoin', 'font', 'textAlign', 'textBaseline']);

/** Black at the opacity of a canvas style (gradients and patterns count as opaque). */
function blackOf(style: string | CanvasGradient | CanvasPattern): string {
  if (typeof style !== 'string') return '#000';
  const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(style);
  return m ? `rgba(0,0,0,${m[1]})` : '#000';
}

/** The painter's context, every shape also drawn in black on the glow (and gloss) canvases. */
function mirrored(g: Ctx, ...others: Ctx[]): Ctx {
  const each = (fn: (o: Ctx) => void) => { for (const o of others) fn(o); };
  return new Proxy(g, {
    get(t, p) {
      const v = (t as unknown as Record<string | symbol, unknown>)[p];
      if (typeof v !== 'function') return v;
      const fn = v as (...a: unknown[]) => unknown;
      const call = (o: Ctx, a: unknown[]) => (o as unknown as Record<string, (...a: unknown[]) => unknown>)[p as string](...a);
      if (p === 'fill' || p === 'fillRect' || p === 'fillText') return (...a: unknown[]) => { each((o) => { o.fillStyle = blackOf(t.fillStyle); call(o, a); }); return fn.apply(t, a); };
      if (p === 'stroke' || p === 'strokeRect') return (...a: unknown[]) => { each((o) => { o.strokeStyle = blackOf(t.strokeStyle); o.lineWidth = t.lineWidth; call(o, a); }); return fn.apply(t, a); };
      if (typeof p === 'string' && MIRRORED.has(p)) return (...a: unknown[]) => { each((o) => call(o, a)); return fn.apply(t, a); };
      return fn.bind(t);
    },
    set(t, p, value) {
      (t as unknown as Record<string | symbol, unknown>)[p] = value;
      if (typeof p === 'string' && MIRRORED_PROPS.has(p)) each((o) => { (o as unknown as Record<string, unknown>)[p] = value; });
      return true;
    },
  });
}

/**
 * Lights a window's glass or a shop's inside on the glow canvas: a shop warm and full; a window warm
 * (a lamp) or cool white (a tube, a screen), sometimes half behind a drawn curtain. Brighter where it
 * already was (a shop's inside seen through its glass stays the shop's light).
 */
function lightUp(x: number, y: number, w: number, h: number, kind: 'window' | 'shop', idMargin = 0): void {
  const g = glowCtx;
  if (!g) return;
  g.save();
  g.globalCompositeOperation = 'lighten';
  const r = mulberry32(Math.round(x * 7 + y * 13));
  if (kind === 'shop') {
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#fff2d0');
    grad.addColorStop(1, '#e8b878');
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
  } else {
    // (Its number from where it is, not from `r`: the curtains stay as they were.)
    windowIds?.push({ m: g.getTransform(), x: x - idMargin, y: y - idMargin, w: w + 2 * idMargin, h: h + 2 * idMargin, id: 1 + Math.floor(mulberry32(Math.round(x * 3 + y * 5) + 99)() * 254) });
    const warm = r() < 0.62;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, warm ? '#f2c47e' : '#c8d4e8');
    grad.addColorStop(1, warm ? '#b87a3c' : '#8494ac');
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    if (r() < 0.35) {
      // A curtain drawn across part of it, the light coming through dim and warm.
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = warm ? 'rgba(120,70,30,0.75)' : 'rgba(70,80,100,0.7)';
      const cw = w * (0.3 + r() * 0.3);
      g.fillRect(r() < 0.5 ? x : x + w - cw, y, cw, h);
    }
  }
  g.restore();
}
/**
 * ?real=1: the glass behind a cage or a grille is left off the gloss, as it always was: marked even faintly, the bars'
 * black lines over it took the pane in and out of what the facade shader treats as glass from pixel to pixel, and the
 * strips between the bars flickered as the camera moved (ISSUES B192 第十二轮).
 */
function glossBehind(x: number, y: number, w: number, h: number): void {
  const g = glossCtx;
  if (!g || !REAL_GLASS) return;
  g.save();
  g.fillStyle = '#000';
  g.fillRect(x, y, w, h);
  g.restore();
}
type Rng = () => number;

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function speckle(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, amount = 0.05, count = 900): void {
  for (let i = 0; i < count; i++) {
    const dark = rng() < 0.6;
    g.fillStyle = dark ? `rgba(40,40,35,${rng() * amount})` : `rgba(255,255,250,${rng() * amount})`;
    g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 2.5, 1 + rng() * 2.5);
  }
}

/**
 * Street wear on paving (docs/art-style.html, step 2): grit trodden into the joints and a few old
 * gum spots (the per-pixel grain is added over the whole atlas, GRAIN). Small things only, so
 * tiles mixed at random still meet without a seam.
 */
function streetWear(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, gum: number, grit = true): void {
  for (let i = 0; i < gum; i++) {
    g.fillStyle = `rgba(48,46,42,${0.3 + rng() * 0.05})`;
    g.beginPath();
    g.arc(x + 6 + rng() * (w - 12), y + 6 + rng() * (h - 12), 1.5 + rng() * 1.0, 0, Math.PI * 2);
    g.fill();
  }
  // (The big slabs and tiles have their own flecks; the grit is for the setts and stone: ISSUES B95.)
  for (let i = 0; i < (grit ? 260 : 0); i++) {
    g.fillStyle = `rgba(25,24,22,${0.18 + rng() * 0.3})`;
    g.fillRect(x + rng() * w, y + rng() * h, 1, 1);
  }
}

/**
 * Dirty water run down the wall from a sill or an AC unit's drip (docs/art-style.html, step 3):
 * a few thin streaks from (x, y) fading out over `len` pixels. Fixed-seed per call site's rng.
 */
function drips(g: Ctx, x: number, y: number, w: number, len: number, rng: Rng, alpha = 0.16): void {
  for (let i = 0; i < 3; i++) {
    const sx = x + rng() * w, sw = 2 + rng() * 5, sl = len * (0.45 + rng() * 0.55), a = alpha * (0.5 + rng() * 0.5);
    if (BUILD_KNOB.plaster) {
      // (B272: soft-edged, a column at a time thinning to the sides, and fading in under the sill, not a hard bar.)
      for (let k = -2; k <= Math.ceil(sw) + 2; k++) {
        const across = 1 - Math.abs((k - sw / 2) / (sw / 2 + 2)), ak = a * Math.max(0, across) ** 1.5, lk = sl * (0.7 + 0.3 * Math.max(0, across));
        if (ak <= 0.004) continue;
        const grad = g.createLinearGradient(0, y, 0, y + lk);
        grad.addColorStop(0, 'rgba(60,58,52,0)');
        grad.addColorStop(0.12, `rgba(60,58,52,${ak})`);
        grad.addColorStop(1, 'rgba(60,58,52,0)');
        g.fillStyle = grad;
        g.fillRect(sx + k, y, 1, lk);
      }
      continue;
    }
    const grad = g.createLinearGradient(0, y, 0, y + sl);
    grad.addColorStop(0, `rgba(60,58,52,${a})`);
    grad.addColorStop(1, 'rgba(60,58,52,0)');
    g.fillStyle = grad;
    g.fillRect(sx, y, sw, sl);
  }
}

/** Whitewash with rain streaks from the eaves and damp creeping up from the ground. */
function plaster(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, dirt: number, base = '#f1eee7'): void {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  speckle(g, x, y, w, h, rng, 0.06);
  const streaks = Math.floor(2 + dirt * 8);
  for (let i = 0; i < streaks; i++) {
    const sx = x + rng() * w, sw = 4 + rng() * 22, sh = h * (0.2 + rng() * 0.6);
    // (B272: not since; see below. The rng still drawn, so every other cell keeps its own dice.)
    if (BUILD_KNOB.plaster) continue;
    const grad = g.createLinearGradient(0, y, 0, y + sh);
    grad.addColorStop(0, `rgba(70,72,70,${0.05 + dirt * 0.14})`);
    grad.addColorStop(1, 'rgba(70,72,70,0)');
    g.fillStyle = grad;
    g.fillRect(sx, y, sw, sh);
  }
  // (B272, structure 0.3: every storey's cell drew its streaks from its own top edge down and its damp at its own
  // foot, so each storey line was a hard horizontal seam with a row of hard-edged grey bars hanging from it, half way
  // up every white wall. The dirt is the shader's now, by metres down from the eaves and up from the ground, unbroken
  // (buildings.ts streaks and foot, realWalls.ts rwDirt). ?rplaster=0 as before.)
  if (BUILD_KNOB.plaster) return;
  const damp = g.createLinearGradient(0, y + h, 0, y + h - h * 0.35);
  damp.addColorStop(0, `rgba(88,96,84,${0.06 + dirt * 0.16})`);
  damp.addColorStop(1, 'rgba(88,96,84,0)');
  g.fillStyle = damp;
  g.fillRect(x, y + h * 0.65, w, h * 0.35);
}

/** Grey brick plinth (勒脚) along the bottom of a wall. */
function plinth(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  g.fillStyle = '#7f7d77';
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, RELIEF.trim);
  const bh = 8, bw = 24;
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = -off; bx < w; bx += bw) {
      const shade = 110 + Math.floor(rng() * 30);
      g.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
      g.fillRect(x + bx + 1, y + row * bh + 1, bw - 2, bh - 2);
    }
  }
  speckle(g, x, y, w, h, rng, 0.12, 200);
}

function wood(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, color = '#5d3f29', vertical = true): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(20,10,5,0.25)';
  g.lineWidth = 1;
  const lines = Math.floor((vertical ? w : h) / 4);
  for (let i = 0; i < lines; i++) {
    g.beginPath();
    if (vertical) {
      const lx = x + rng() * w;
      g.moveTo(lx, y);
      g.lineTo(lx + (rng() - 0.5) * 3, y + h);
    } else {
      const ly = y + rng() * h;
      g.moveTo(x, ly);
      g.lineTo(x + w, ly + (rng() - 0.5) * 3);
    }
    g.stroke();
  }
}

/** Timber-framed window with a lattice (花格) pattern over dark glazing/paper. */
function latticeWindow(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, pattern: 'grid' | 'nested' | 'diamond' = 'grid'): void {
  const f = Math.max(4, Math.round(w * 0.06));
  wood(g, x - f, y - f, w + f * 2, h + f * 2, rng, '#3e2a1c');
  relief(x - f, y - f, w + f * 2, h + f * 2, RELIEF.sash ? RELIEF.lattice + RELIEF.sash : RELIEF.frame);
  relief(x, y, w, h, RELIEF.lattice);
  const glass = g.createLinearGradient(x, y, x + w, y + h);
  glass.addColorStop(0, '#4d575d');
  glass.addColorStop(0.5, '#343c42');
  glass.addColorStop(1, '#262c31');
  g.fillStyle = glass;
  g.fillRect(x, y, w, h);
  glossy(x, y, w, h, 0.5);
  // (?real=1: a clear pane too, in the blue: the stroke below masks the lattice in the gloss and glow maps.)
  if (REAL_GLASS) glossy(x, y, w, h, 1, true);
  // Keep the household ID constant under the opaque wood surround when the gloss map is filtered.
  lightUp(x, y, w, h, 'window', WOOD_LATTICE ? f : 0);
  g.strokeStyle = '#8c6445';
  g.lineWidth = 3.2;
  g.beginPath();
  if (pattern === 'grid') {
    const step = Math.max(9, w / 7);
    for (let lx = x + step; lx < x + w - 2; lx += step) { g.moveTo(lx, y); g.lineTo(lx, y + h); }
    for (let ly = y + step; ly < y + h - 2; ly += step) { g.moveTo(x, ly); g.lineTo(x + w, ly); }
  } else if (pattern === 'nested') {
    // 步步锦-style nested rectangles.
    for (let i = 1; i <= 3; i++) {
      const ix = (w / 8) * i, iy = (h / 8) * i;
      g.rect(x + ix, y + iy, w - ix * 2, h - iy * 2);
    }
    g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h / 8 * 3);
    g.moveTo(x + w / 2, y + h); g.lineTo(x + w / 2, y + h - h / 8 * 3);
  } else {
    const step = Math.max(10, w / 6);
    for (let d = -h; d < w; d += step) {
      g.moveTo(x + d, y); g.lineTo(x + d + h, y + h);
      g.moveTo(x + d + h, y); g.lineTo(x + d, y + h);
    }
  }
  g.save();
  if (WOOD_LATTICE) {
    // clip(path) preserves the lattice path for the stroke on colour, gloss and night glow.
    const bounds = new Path2D();
    bounds.rect(x, y, w, h);
    g.clip(bounds);
  } else {
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
  }
  g.stroke();
  // The inner edge of the surround also masks glow spilling onto the window's boundary.
  if (WOOD_LATTICE) g.strokeRect(x, y, w, h);
  g.restore();
  // Sill shadow.
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - f, y + h + f, w + f * 2, 3);
  relief(x - f, y + h + f - 3, w + f * 2, 5, RELIEF.proud);
  drips(g, x, y + h + f + 3, w, h * 0.7, rng, 0.14);
}

function blackDoor(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  // Stone frame (石库门框) around a black-lacquered double door.
  g.fillStyle = '#9a968d';
  g.fillRect(x - 8, y - 8, w + 16, h + 8);
  speckle(g, x - 8, y - 8, w + 16, h + 8, rng, 0.15, 150);
  relief(x - 8, y - 8, w + 16, h + 8, RELIEF.trim);
  relief(x, y, w, h, RELIEF.door);
  wood(g, x, y, w, h, rng, '#1f1b19');
  g.fillStyle = '#141110';
  g.fillRect(x + w / 2 - 1, y, 2, h);
  g.fillStyle = '#b08a3e';
  for (const cx of [x + w / 2 - 9, x + w / 2 + 9]) {
    g.beginPath();
    g.arc(cx, y + h * 0.5, 3.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#8c8880';
  g.fillRect(x - 10, y + h - 4, w + 20, 6);
  relief(x - 10, y + h - 4, w + 20, 6, RELIEF.proud);
}

function glassPane(g: Ctx, x: number, y: number, w: number, h: number, tint = ['#8fa6b3', '#4d6270', '#2f3d47'], clear = true, paintedGlint = true): void {
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, tint[0]);
  grad.addColorStop(0.55, tint[1]);
  grad.addColorStop(1, tint[2]);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  // (?real=1 only, ISSUES B192 第十二轮: the panes were never marked on the gloss, so ordinary windows had no sheen and
  // no street in them; after the fill, which the mirrored context paints black on the gloss. In the gloss's blue, not
  // its red: the red is also what realWalls.ts takes for「a window above this point」when it runs the scanned dirt
  // down from the sills, and with every pane in it a dark block hung under each pane of every window.)
  // (`clear` false: the dark of an open balcony's recess painted with this, no pane at all: no mirror, no curtain.)
  if (REAL_GLASS && clear) glossy(x, y, w, h, 1, true);
  relief(x, y, w, h, RELIEF.glass);
  lightUp(x, y, w, h, 'window');
  if (!paintedGlint) return;
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.moveTo(x + w * 0.1, y);
  g.lineTo(x + w * 0.35, y);
  g.lineTo(x + w * 0.05, y + h);
  g.lineTo(x - w * 0.2, y + h);
  g.closePath();
  g.fill();
}

/** Lit shop interior seen through an opening. */
function interior(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, warm: boolean): void {
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, warm ? '#f3d39a' : '#eef2f2');
  grad.addColorStop(1, warm ? '#9c6a3a' : '#9aa6aa');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, RELIEF.room);
  lightUp(x, y, w, h, 'shop');
  // Shelves with goods.
  for (let sy = y + h * 0.18; sy < y + h * 0.75; sy += h * 0.17) {
    g.fillStyle = 'rgba(60,40,25,0.55)';
    g.fillRect(x + 4, sy, w - 8, 3);
    for (let gx = x + 6; gx < x + w - 10; gx += 6 + rng() * 10) {
      const hue = Math.floor(rng() * 360);
      g.fillStyle = `hsl(${hue},${40 + rng() * 40}%,${40 + rng() * 25}%)`;
      const gh = 6 + rng() * 12;
      g.fillRect(gx, sy - gh, 4 + rng() * 6, gh);
    }
  }
}

/** Small eatery interior: menu plaques on the back wall, tables and stools. */
function eateryInterior(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, '#f0cf93');
  grad.addColorStop(1, '#8e5f33');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, RELIEF.room);
  lightUp(x, y, w, h, 'shop');
  // Menu plaques (水牌) with dark lettering strokes.
  const plaques = Math.max(2, Math.floor(w / 40));
  for (let i = 0; i < plaques; i++) {
    const px = x + 8 + i * ((w - 16) / plaques);
    g.fillStyle = i % 3 === 0 ? '#b3261e' : '#e9dcc0';
    g.fillRect(px + 3, y + 14, (w - 16) / plaques - 6, 40);
    g.fillStyle = i % 3 === 0 ? '#f6e3a8' : '#3a2616';
    for (let k = 0; k < 3; k++) g.fillRect(px + 10, y + 20 + k * 11, (w - 16) / plaques - 20, 4);
  }
  // Tables and stools.
  for (let tx = x + 18; tx < x + w - 40; tx += 62 + rng() * 10) {
    g.fillStyle = '#4a2f1b';
    g.fillRect(tx, y + h * 0.62, 44, 6);
    g.fillRect(tx + 4, y + h * 0.62, 4, h * 0.3);
    g.fillRect(tx + 36, y + h * 0.62, 4, h * 0.3);
    g.fillStyle = '#6d4526';
    g.fillRect(tx - 12, y + h * 0.75, 12, 5);
    g.fillRect(tx + 44, y + h * 0.75, 12, 5);
  }
}

function acUnit(g: Ctx, x: number, y: number, w: number, h: number, rng?: Rng): void {
  relief(x, y, w, h + 3, RELIEF.proud);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x + 3, y + 3, w, h);
  g.fillStyle = '#e9e9e4';
  g.fillRect(x, y, w, h);
  g.strokeStyle = '#a9aaa6';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(x + w * 0.62, y + h / 2, h * 0.36, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(x + 4, y + 5 + i * (h - 10) / 4);
    g.lineTo(x + w * 0.35, y + 5 + i * (h - 10) / 4);
    g.stroke();
  }
  g.fillStyle = '#7a7b77';
  g.fillRect(x - 3, y + h, w + 6, 3);
  // The condensate drip stains the wall under it; rust from the bracket.
  if (rng) drips(g, x + w * 0.2, y + h + 3, w * 0.5, h * 2.2, rng, 0.2);
}

/** Protruding steel security grille (防盗窗) over a window. */
function grille(g: Ctx, x: number, y: number, w: number, h: number): void {
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(x + 4, y + h, w, 5);
  g.strokeStyle = '#8d9194';
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.4;
  g.beginPath();
  for (let lx = x + 9; lx < x + w; lx += 9) { g.moveTo(lx, y); g.lineTo(lx, y + h); }
  g.moveTo(x, y + h * 0.5); g.lineTo(x + w, y + h * 0.5);
  g.stroke();
  // In relief: the window behind it a shallow hollow, the bars and frame standing out of it.
  glossBehind(x, y, w, h);
  relief(x, y, w, h, RELIEF.cage);
  for (let lx = x + 9; lx < x + w; lx += 9) reliefLine(lx, y, lx, y + h, 2, RELIEF.bar);
  reliefLine(x, y + h * 0.5, x + w, y + h * 0.5, 2, RELIEF.bar);
  for (const [x0, y0, x1, y1] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x, y + h, x + w, y + h], [x, y, x, y + h]]) reliefLine(x0, y0, x1, y1, 2.5, RELIEF.bar);
}

/**
 * (?real=1, not with ?rlaundry=0: the line, the poles and the washing are not painted; they are small models on the wall,
 * buildings.ts addDryingRack, laundry.ts. The dice are thrown all the same, so the rest of the tile is as it was.)
 */
function laundry(g: Ctx, x: number, y: number, w: number, rng: Rng): void {
  if (!REAL_LAUNDRY) {
    g.strokeStyle = '#9b8a62';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.stroke();
  }
  for (let cx = x + 4; cx < x + w - 12; cx += 10 + rng() * 14) {
    const cw = 9 + rng() * 14, ch = 16 + rng() * 26;
    garment(g, cx, y + 1, cw, ch, rng);
  }
}

/**
 * One thing on the line (ISSUES B102): a shirt with its sleeves, trousers, or a towel, in a dyed cloth colour, a fold
 * of shadow down it and the lit edge along the top, the pegs at the line; it hangs a little proud of the wall.
 */
function garment(g: Ctx, cx: number, top: number, cw: number, ch: number, rng: Rng): void {
  const hue = Math.floor(rng() * 360), sat = 25 + rng() * 45, lum = 38 + rng() * 40, kind = rng();
  if (REAL_LAUNDRY) return;
  const col = (dl: number) => `hsl(${hue},${sat}%,${Math.max(8, Math.min(92, lum + dl))}%)`;
  g.fillStyle = col(0);
  g.beginPath();
  if (kind < 0.45) {
    // A shirt: shoulders, short sleeves out to the sides, the body narrowing a touch.
    const sl = Math.min(6, cw * 0.4);
    g.moveTo(cx + cw * 0.2, top);
    g.lineTo(cx + cw * 0.8, top);
    g.lineTo(cx + cw + sl, top + ch * 0.3);
    g.lineTo(cx + cw * 0.92, top + ch * 0.4);
    g.lineTo(cx + cw * 0.95, top + ch);
    g.lineTo(cx + cw * 0.05, top + ch);
    g.lineTo(cx + cw * 0.08, top + ch * 0.4);
    g.lineTo(cx - sl, top + ch * 0.3);
    g.closePath();
    g.fill();
    relief(cx - sl, top, cw + 2 * sl, ch, RELIEF.trim);
  } else if (kind < 0.75) {
    // Trousers folded over the line: two legs with a gap between.
    g.rect(cx, top, cw * 0.46, ch);
    g.rect(cx + cw * 0.54, top, cw * 0.46, ch);
    g.fill();
    relief(cx, top, cw, ch, RELIEF.trim);
  } else {
    // A towel or a sheet, hanging straight.
    g.rect(cx, top, cw, ch);
    g.fill();
    relief(cx, top, cw, ch, RELIEF.trim);
  }
  // A fold of shadow down one side, a lit edge along the top, the pegs.
  g.fillStyle = col(-14);
  g.fillRect(cx + cw * 0.55, top + 2, cw * 0.12, ch - 3);
  g.fillStyle = col(-8);
  g.fillRect(cx + cw * 0.2, top + 2, cw * 0.06, ch * 0.7);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(cx, top, cw, 1.5);
  g.fillStyle = '#d8c7a0';
  g.fillRect(cx + 2, top - 1, 2, 4);
  g.fillRect(cx + cw - 4, top - 1, 2, 4);
}

function lantern(g: Ctx, x: number, y: number, r: number): void {
  g.strokeStyle = '#2b1d12';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, y - r * 2.2);
  g.lineTo(x, y - r);
  g.stroke();
  const grad = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
  grad.addColorStop(0, '#ff5a3c');
  grad.addColorStop(1, '#a8181c');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(x, y, r * 0.9, r, 0, 0, Math.PI * 2);
  g.fill();
  reliefPath((c) => c.ellipse(x, y, r * 0.9, r * 1.2, 0, 0, Math.PI * 2), RELIEF.proud);
  g.fillStyle = '#d8a93c';
  g.fillRect(x - r * 0.4, y - r - 2, r * 0.8, 3);
  g.fillRect(x - r * 0.4, y + r - 1, r * 0.8, 3);
  g.fillStyle = '#c0392b';
  g.fillRect(x - 1, y + r + 2, 2, r * 0.8);
}

function tiles(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, base = '#dcd9d2'): void {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  // (The joints between the glazed tiles are the shader's, by the metre on the wall: buildings.ts, ISSUES B101. The
  // 7 px grid drawn here before would have crossed them.)
  speckle(g, x, y, w, h, rng, 0.05, 500);
  // Rust/grime streaks under windows.
  for (let i = 0; i < 3; i++) {
    const sx = x + rng() * w;
    const grad = g.createLinearGradient(0, y + h * 0.5, 0, y + h);
    grad.addColorStop(0, 'rgba(90,80,65,0.12)');
    grad.addColorStop(1, 'rgba(90,80,65,0)');
    g.fillStyle = grad;
    g.fillRect(sx, y + h * 0.5, 3 + rng() * 8, h * 0.5);
  }
}

function aluminiumWindow(g: Ctx, x: number, y: number, w: number, h: number, rng?: Rng): void {
  g.fillStyle = '#c3c7c9';
  g.fillRect(x - 4, y - 4, w + 8, h + 8);
  const sash = RELIEF.sash ? RELIEF.glass + RELIEF.sash : RELIEF.frame;
  relief(x - 4, y - 4, w + 8, h + 8, sash);
  glassPane(g, x, y, w, h, ['#7d97a5', '#3f5561', '#2a3a44']);
  g.fillStyle = '#c3c7c9';
  g.fillRect(x + w / 2 - 2, y, 4, h);
  g.fillRect(x, y + h * 0.3, w, 3);
  relief(x + w / 2 - 2, y, 4, h, sash);
  relief(x, y + h * 0.3, w, 3, sash);
  relief(x - 6, y + h + 4, w + 12, 4, RELIEF.proud);
  if (rng) drips(g, x, y + h + 4, w, h * 0.6, rng, 0.13);
}

/** Window in a dark grey aluminium frame (the old town's repainted walk-ups), `panes` across. */
function greyWindow(g: Ctx, x: number, y: number, w: number, h: number, panes = 2, rng?: Rng): void {
  g.fillStyle = '#4a4f55';
  g.fillRect(x - 5, y - 5, w + 10, h + 10);
  const sash = RELIEF.sash ? RELIEF.glass + RELIEF.sash : RELIEF.frame;
  relief(x - 5, y - 5, w + 10, h + 10, sash);
  glassPane(g, x, y, w, h, ['#879fac', '#455b67', '#2b3a43']);
  g.fillStyle = '#4a4f55';
  for (let k = 1; k < panes; k++) { g.fillRect(x + (w * k) / panes - 2, y, 4, h); relief(x + (w * k) / panes - 2, y, 4, h, sash); }
  g.fillRect(x, y + h * 0.28, w, 3);
  relief(x, y + h * 0.28, w, 3, sash);
  // Sill.
  g.fillStyle = '#d9d7d1';
  g.fillRect(x - 8, y + h + 5, w + 16, 6);
  relief(x - 8, y + h + 5, w + 16, 6, RELIEF.proud);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - 8, y + h + 11, w + 16, 3);
  if (rng) drips(g, x - 4, y + h + 14, w + 8, h * 0.6, rng, 0.12);
}

/** Stainless-steel security cage (不锈钢防盗窗) standing out from a window, catching the light. */
function steelCage(g: Ctx, x: number, y: number, w: number, h: number): void {
  g.fillStyle = 'rgba(0,0,0,0.2)';
  g.fillRect(x + 6, y + h, w, 6);
  g.strokeStyle = '#dfe3e6';
  g.lineWidth = 3;
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.6;
  g.beginPath();
  for (let lx = x + 10; lx < x + w - 2; lx += 10) { g.moveTo(lx, y); g.lineTo(lx, y + h); }
  g.moveTo(x, y + h * 0.62); g.lineTo(x + w, y + h * 0.62);
  g.stroke();
  // The bottom tray sticking out: flower pots, a bucket.
  g.fillStyle = '#c9cdd0';
  g.fillRect(x - 2, y + h - 6, w + 4, 6);
  // In relief: the window behind it a shallow hollow, the bars, frame and tray standing out of it.
  glossBehind(x, y, w, h);
  relief(x, y, w, h, RELIEF.cage);
  for (let lx = x + 10; lx < x + w - 2; lx += 10) reliefLine(lx, y, lx, y + h, 2, RELIEF.bar);
  reliefLine(x, y + h * 0.62, x + w, y + h * 0.62, 2, RELIEF.bar);
  for (const [x0, y0, x1, y1] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x, y + h, x + w, y + h], [x, y, x, y + h]]) reliefLine(x0, y0, x1, y1, 3, RELIEF.bar);
  relief(x - 2, y + h - 6, w + 4, 6, RELIEF.proud);
}

/** Grey louvred cover over an outdoor AC unit (空调罩), fitted in the renovation. */
function acCover(g: Ctx, x: number, y: number, w: number, h: number, rng?: Rng): void {
  relief(x, y, w, h, RELIEF.proud);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(x + 4, y + 4, w, h);
  g.fillStyle = '#7f858a';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#5d6267';
  for (let ly = y + 5; ly < y + h - 3; ly += 6) g.fillRect(x + 3, ly, w - 6, 2.5);
  g.fillStyle = '#9aa0a5';
  g.fillRect(x, y, w, 3);
  if (rng) drips(g, x + w * 0.2, y + h, w * 0.5, h * 1.8, rng, 0.16);
}

/** Drying poles (晾衣杆) poking out from a window, with the washing on them. */
function dryingPoles(g: Ctx, x: number, y: number, w: number, rng: Rng): void {
  g.strokeStyle = '#b9bcbf';
  g.lineWidth = 2;
  if (!REAL_LAUNDRY) for (const dy of [0, 12]) { g.beginPath(); g.moveTo(x, y + dy); g.lineTo(x + w, y + dy); g.stroke(); }
  for (let cx = x + 6; cx < x + w - 10; cx += 9 + rng() * 12) {
    const cw = 8 + rng() * 12, ch = 18 + rng() * 34;
    garment(g, cx, y + (rng() < 0.5 ? 0 : 12), cw, ch, rng);
  }
}

function downpipe(g: Ctx, x: number, y: number, h: number): void {
  g.fillStyle = '#9ea2a4';
  g.fillRect(x, y, 7, h);
  relief(x, y, 7, h, RELIEF.bar);
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(x + 7, y, 3, h);
}

/** Bricked up (封死) in new brick that doesn't match the wall, the mortar smeared thick, a dark line round it. */
function bricked(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, color: string): void {
  g.fillStyle = '#b8b3a6';
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, 0.72);
  const bh = 5, bw = 17;
  const [r0, g0, b0] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = -off; bx < w; bx += bw) {
      const k = 0.88 + rng() * 0.24;
      g.fillStyle = `rgb(${Math.round(r0 * k)},${Math.round(g0 * k)},${Math.round(b0 * k)})`;
      const x0 = Math.max(x, x + bx + 1);
      g.fillRect(x0, y + row * bh + 1, Math.min(bw - 2, x + w - x0), bh - 1.5);
    }
  }
  for (let i = 0; i < 4; i++) {
    g.fillStyle = 'rgba(200,196,182,0.5)';
    g.fillRect(x + rng() * w * 0.8, y + rng() * h * 0.8, 6 + rng() * 14, 3 + rng() * 6);
  }
  g.strokeStyle = 'rgba(30,28,24,0.55)';
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
}

/** A rusty iron sheet nailed over a door, corrugated, rust running down; `sign`: the red 危房 请勿靠近 board on it. */
function rustSheet(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, sign: boolean): void {
  g.fillStyle = '#4a3a2e';
  g.fillRect(x - 4, y - 4, w + 8, h + 4);
  relief(x - 4, y - 4, w + 8, h + 4, RELIEF.trim);
  relief(x, y, w, h, RELIEF.door);
  g.fillStyle = '#7c7f7c';
  g.fillRect(x, y, w, h);
  for (let xx = x; xx < x + w; xx += 6) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(xx, y, 2, h);
  }
  for (let i = 0; i < 9; i++) {
    g.fillStyle = `rgba(${130 + rng() * 20},${66 + rng() * 14},${28 + rng() * 10},${0.3 + rng() * 0.3})`;
    g.beginPath();
    g.ellipse(x + rng() * w, y + rng() * h, 5 + rng() * 14, 4 + rng() * 10, 0, 0, Math.PI * 2);
    g.fill();
  }
  drips(g, x, y + h * 0.3, w, h * 0.6, rng, 0.25);
  if (!sign) return;
  const sx = x + w * 0.1, sy = y + h * 0.16, sw = w * 0.8, sh = h * 0.3;
  g.fillStyle = '#f3f1ea';
  g.fillRect(sx, sy, sw, sh);
  g.strokeStyle = '#c8352e';
  g.lineWidth = 2;
  g.strokeRect(sx + 2, sy + 2, sw - 4, sh - 4);
  g.fillStyle = '#c8352e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(sh * 0.42)}px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
  g.fillText('危房', sx + sw / 2, sy + sh * 0.36);
  g.font = `700 ${Math.round(sh * 0.22)}px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
  g.fillText('请勿靠近', sx + sw / 2, sy + sh * 0.76);
}

/** A broken window: black inside, a few lattice bars left, a shard of glass catching the sky. */
function brokenWindow(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  g.fillStyle = '#3e3128';
  g.fillRect(x - 5, y - 5, w + 10, h + 10);
  g.fillStyle = '#16130f';
  g.fillRect(x, y, w, h);
  relief(x - 5, y - 5, w + 10, h + 10, RELIEF.frame);
  relief(x, y, w, h, RELIEF.glass);
  g.strokeStyle = '#4a3a2e';
  g.lineWidth = 2;
  for (let k = 1; k < 4; k++) {
    if (rng() < 0.3) continue;
    g.beginPath();
    g.moveTo(x + (k * w) / 4, y);
    g.lineTo(x + (k * w) / 4 + (rng() - 0.5) * 8, y + h * (0.5 + rng() * 0.5));
    g.stroke();
  }
  g.fillStyle = 'rgba(200,210,215,0.35)';
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w * 0.3, y);
  g.lineTo(x, y + h * 0.4);
  g.fill();
}

/** A window boarded over with grey planks nailed across. */
function boarded(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  g.fillStyle = '#16130f';
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, RELIEF.lattice);
  for (let i = 0; i < 5; i++) {
    g.save();
    g.translate(x + w / 2, y + 10 + (i * (h - 20)) / 4);
    g.rotate((rng() - 0.5) * 0.25);
    const shade = 120 + Math.floor(rng() * 30);
    g.fillStyle = `rgb(${shade},${shade - 8},${shade - 18})`;
    g.fillRect(-w * 0.58, -9, w * 1.16, 18);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(-w * 0.58, 7, w * 1.16, 2);
    g.restore();
  }
}

// ---------- rows ----------

type Painter = (g: Ctx, x: number, y: number, v: number, rng: Rng) => void;

const S = TILE;
const PAINTERS: Record<number, Painter> = {
  [Row.TradBlankUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, v === 1 ? 0.8 : 0.3);
    if (v === 1) acUnit(g, x + 150, y + 120, 56, 38, rng);
    if (v === 2) latticeWindow(g, x + 92, y + 70, 72, 80, rng, 'grid');
    if (v === 3) {
      latticeWindow(g, x + 40, y + 80, 50, 56, rng, 'diamond');
      g.fillStyle = '#8d8e8a';
      g.fillRect(x + 214, y, 8, S);
    }
  },
  [Row.TradBlankGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, v === 1 ? 0.9 : 0.4);
    if (v === 2) latticeWindow(g, x + 100, y + 60, 56, 50, rng, 'grid');
    if (v === 3) {
      wood(g, x + 92, y + 90, 72, 160, rng, '#4a3526');
      g.fillStyle = '#8c8880';
      g.fillRect(x + 84, y + 84, 88, 6);
    }
    plinth(g, x, y + S - 44, S, 44, rng);
  },
  // A wall's plain bays: the blank house wall's whitewash and plinth without its doors, windows and AC units.
  [Row.WallGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, [0.4, 0.9, 0.5, 0.65][v]);
    plinth(g, x, y + S - 44, S, 44, rng);
  },
  [Row.WallUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, [0.3, 0.8, 0.45, 0.6][v]);
  },
  // An empty old house (空关老宅, art-style「街头和破旧」paintRuin): the house front's openings in the same places,
  // bricked up in new brick that doesn't match the wall, or broken and black inside; the door under a rusty
  // iron sheet with the 危房 sign. The shader peels and cracks the whitewash round them (old wear grade).
  [Row.VacantGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.8);
    g.fillStyle = '#3c4046';
    g.fillRect(x, y, S, 10);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x, y + 10, S, 8);
    plinth(g, x, y + S - 40, S, 40, rng);
    if (v === 0) bricked(g, x + 78, y + 76, 100, 140, rng, '#8a7e72');
    if (v === 1) bricked(g, x + 50, y + 70, 156, 90, rng, '#97938a');
    if (v === 2) rustSheet(g, x + 78, y + 76, 100, 140, rng, true);
    if (v === 3) {
      rustSheet(g, x + 26, y + 90, 70, 126, rng, false);
      brokenWindow(g, x + 140, y + 82, 80, 76, rng);
    }
    drips(g, x + 40, y + 160, 170, 50, rng, 0.2);
  },
  [Row.VacantUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.8);
    if (v === 0) bricked(g, x + 42, y + 50, 172, 118, rng, '#8f8b84');
    if (v === 1) {
      brokenWindow(g, x + 28, y + 56, 76, 104, rng);
      bricked(g, x + 152, y + 56, 76, 104, rng, '#97938a');
    }
    if (v === 2) brokenWindow(g, x + 50, y + 44, 156, 100, rng);
    if (v === 3) boarded(g, x + 60, y + 60, 136, 104, rng);
    drips(g, x + 30, y + 170, 190, 70, rng, 0.22);
  },
  // Bare cement render (平家巷's compound wall, 百度全景 2016): a warm pale grey, darker than whitewash, roughcast,
  // trowel marks, a joint at each tile's edge (3 m), a dark cement skirting; now and then a scrap of old whitewash,
  // a rust run from the coping or a painted-out block.
  [Row.Cement]: (g, x, y, v, rng) => {
    g.fillStyle = '#d2cbbf';
    g.fillRect(x, y, S, S);
    for (let i = 0; i < 3000; i++) {
      const r = rng();
      g.fillStyle = r < 0.5 ? `rgba(70,66,58,${0.12 + rng() * 0.2})` : `rgba(255,252,244,${0.12 + rng() * 0.2})`;
      g.fillRect(x + rng() * S, y + rng() * S, 1 + rng(), 1 + rng());
    }
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '90,86,78' : '240,236,228'},${0.05 + rng() * 0.06})`;
      g.beginPath();
      g.ellipse(x + rng() * S, y + rng() * S, 20 + rng() * 40, 4 + rng() * 8, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    drips(g, x, y, S, 90, rng, 0.22);
    if (v === 1) for (let i = 0; i < 3; i++) {
      g.fillStyle = 'rgba(244,242,236,0.85)';
      g.beginPath();
      const cx = x + 30 + rng() * 190, cy = y + 40 + rng() * 120;
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, q = 10 + rng() * 22; g.lineTo(cx + Math.cos(a) * q * 1.6, cy + Math.sin(a) * q); }
      g.fill();
    }
    if (v === 2) {
      const rx = x + 40 + rng() * 170, grad = g.createLinearGradient(0, y, 0, y + 150);
      grad.addColorStop(0, 'rgba(130,72,32,0.45)');
      grad.addColorStop(1, 'rgba(130,72,32,0)');
      g.fillStyle = grad;
      g.fillRect(rx, y, 6, 150);
    }
    if (v === 3) {
      g.fillStyle = 'rgba(120,116,108,0.55)';
      g.fillRect(x + 70 + rng() * 60, y + 120 + rng() * 30, 50 + rng() * 40, 26 + rng() * 20);
    }
    // The joint, and the skirting: darker cement, splashed.
    g.fillStyle = 'rgba(50,48,44,0.55)';
    g.fillRect(x, y, 2, S);
    relief(x, y, 2, S, 0.76);
    g.fillStyle = '#a49e93';
    g.fillRect(x, y + S - 30, S, 30);
    relief(x, y + S - 30, S, 30, RELIEF.trim);
    g.fillStyle = 'rgba(40,38,34,0.35)';
    g.fillRect(x, y + S - 31, S, 2);
    speckle(g, x, y + S - 60, S, 60, rng, 0.12, 400);
  },
  // 仁恒仓街 (开业实拍 2023-10, 华丽志; ISSUES B52): the shop floor all glass from the paving to the fascia, in dark
  // steel frames, lit warm inside; the floor above clad in white ceramic louvres set in a diamond weave (苏州丝绸的
  // 经纬织纹, as the developer has it) over pale grey, here and there a tall window or a band of timber slats.
  [Row.RenhengGround]: (g, x, y, v, rng) => {
    g.fillStyle = '#3b3f45';
    g.fillRect(x, y, S, S);
    if (v === 3) {
      g.fillStyle = '#e8e6e0';
      g.fillRect(x, y + 34, S, S - 34);
      speckle(g, x, y + 34, S, S - 34, rng, 0.04);
      for (let k = 0; k < 16; k++) { g.fillStyle = k % 2 ? '#9a7653' : '#8a6848'; g.fillRect(x + 24 + k * 13, y + 60, 9, S - 90); }
    } else {
      interior(g, x + 6, y + 40, S - 12, S - 46, rng, true);
      glassPane(g, x + 6, y + 40, S - 12, S - 46, ['rgba(150,170,180,0.55)', 'rgba(70,90,100,0.45)', 'rgba(40,52,60,0.5)']);
      g.fillStyle = '#2f3338';
      for (const mx of v === 2 ? [6, 96, 160, S - 12] : [6, S / 2 - 3, S - 12]) g.fillRect(x + mx, y + 34, 6, S - 34);
      if (v === 2) { g.fillRect(x + 96, y + 120, 64, 5); g.fillStyle = '#c9c4b6'; g.fillRect(x + 125, y + 160, 3, 26); }
    }
    // Fascia under the floor above, a little lighter, and the granite step.
    g.fillStyle = '#4a4f55';
    g.fillRect(x, y, S, 34);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(x, y + 30, S, 4);
    g.fillStyle = '#b9b6ae';
    g.fillRect(x, y + S - 6, S, 6);
  },
  [Row.RenhengUpper]: (g, x, y, v) => {
    g.fillStyle = '#d9d8d3';
    g.fillRect(x, y, S, S);
    const weave = (x0: number, w: number) => {
      // Diamonds 32 px across: white louvres catching the light on their upper edges, grey shadow under.
      g.save();
      g.beginPath();
      g.rect(x0, y + 10, w, S - 22);
      g.clip();
      for (let k = -8; k < 16; k++) {
        for (const dir of [1, -1]) {
          const ox = x0 + k * 32;
          g.strokeStyle = 'rgba(90,92,94,0.45)';
          g.lineWidth = 7;
          g.beginPath(); g.moveTo(ox, y + 14); g.lineTo(ox + dir * S, y + 14 + S); g.stroke();
          g.strokeStyle = '#f6f5f1';
          g.lineWidth = 5;
          g.beginPath(); g.moveTo(ox, y + 10); g.lineTo(ox + dir * S, y + 10 + S); g.stroke();
        }
      }
      g.restore();
    };
    if (v === 1) {
      weave(x, 60); weave(x + S - 60, 60);
      glassPane(g, x + 66, y + 14, S - 132, S - 30);
      g.fillStyle = '#3b3f45';
      g.fillRect(x + 62, y + 10, 4, S - 22); g.fillRect(x + S - 66, y + 10, 4, S - 22); g.fillRect(x + S / 2 - 2, y + 10, 4, S - 22);
    } else if (v === 2) {
      weave(x, S);
      g.fillStyle = 'rgba(0,0,0,0.1)';
      g.fillRect(x, y + S - 60, S, 4);
    } else if (v === 3) {
      for (let k = 0; k < 20; k++) { g.fillStyle = k % 2 ? '#a17b55' : '#8f6b49'; g.fillRect(x + 4 + k * 12.6, y + 12, 8, S - 24); }
    } else weave(x, S);
    // The floor edge above (white) and the cornice band under the roof's soffit.
    g.fillStyle = '#f1f0ec';
    g.fillRect(x, y, S, 10);
    g.fillStyle = '#c4c3be';
    g.fillRect(x, y + S - 12, S, 12);
  },
  // 狮子口遗址馆 (日清设计, 2020): curving walls of white glass brick, 20 cm blocks, faintly green in their depth.
  [Row.GlassBrick]: (g, x, y, v, rng) => {
    g.fillStyle = '#cfd6d4';
    g.fillRect(x, y, S, S);
    for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
      const k = 0.92 + rng() * 0.1;
      g.fillStyle = `rgb(${Math.round(232 * k)},${Math.round(240 * k)},${Math.round(238 * k)})`;
      g.fillRect(x + c * 21.3 + 1.5, y + r * 21.3 + 1.5, 18.3, 18.3);
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillRect(x + c * 21.3 + 3, y + r * 21.3 + 3, 7, 3);
    }
    if (v === 1) { g.fillStyle = 'rgba(60,72,76,0.18)'; g.fillRect(x, y + S * 0.4, S, S * 0.3); }
  },
  // Standing-seam metal roof: dark slate grey sheets 40 cm wide, a light seam on each, a few streaks.
  [Row.MetalRoof]: (g, x, y, _v, rng) => {
    g.fillStyle = '#585d63';
    g.fillRect(x, y, S, S);
    for (let k = 0; k < 6; k++) {
      const sx = x + k * (S / 6);
      g.fillStyle = `rgba(${rng() < 0.5 ? '255,255,255' : '0,0,0'},0.04)`;
      g.fillRect(sx, y, S / 6, S);
      g.fillStyle = '#787d83';
      g.fillRect(sx, y, 3, S);
      relief(sx, y, 3, S, RELIEF.proud);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(sx + 3, y, 2, S);
    }
    drips(g, x, y, S, S * 0.8, rng, 0.08);
  },
  [Row.TradHouseGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.35);
    // Small tiled eave (腰檐) between storeys.
    g.fillStyle = '#3c4046';
    g.fillRect(x, y, S, 10);
    relief(x, y, S, 10, RELIEF.proud);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x, y + 10, S, 8);
    plinth(g, x, y + S - 40, S, 40, rng);
    if (v === 0) blackDoor(g, x + 78, y + 76, 100, 180, rng);
    if (v === 1) latticeWindow(g, x + 50, y + 70, 156, 90, rng, 'nested');
    if (v === 3) {
      wood(g, x + 26, y + 90, 70, 166, rng, '#5a3b25');
      relief(x + 26, y + 90, 70, 166, RELIEF.door);
      latticeWindow(g, x + 140, y + 82, 80, 76, rng, 'grid');
    }
  },
  [Row.TradHouseUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.35);
    if (v === 0) latticeWindow(g, x + 42, y + 50, 172, 118, rng, 'nested');
    if (v === 1) {
      latticeWindow(g, x + 28, y + 56, 76, 104, rng, 'grid');
      latticeWindow(g, x + 152, y + 56, 76, 104, rng, 'grid');
    }
    if (v === 2) {
      latticeWindow(g, x + 50, y + 44, 156, 100, rng, 'diamond');
      laundry(g, x - 4, y + 168, S + 8, rng);
    }
    if (v === 3) {
      latticeWindow(g, x + 96, y + 70, 64, 70, rng, 'grid');
      // The old houses have their air conditioners too, hung on the whitewash.
      acUnit(g, x + 178, y + 150, 56, 38, rng);
    }
  },
  [Row.TradShopGround]: (g, x, y, v, rng) => {
    // Timber frame: posts, a fascia beam where the signboard hangs, stone sill.
    wood(g, x, y, S, 54, rng, '#3b281b', false);
    relief(x, y, S, 54, RELIEF.trim);
    g.fillStyle = '#34383e';
    g.fillRect(x, y, S, 9);
    const top = y + 54, bottom = y + S - 10, inner = bottom - top;
    if (v === 0) {
      eateryInterior(g, x + 10, top, S - 20, inner, rng);
    } else if (v === 3) {
      eateryInterior(g, x + 10, top, S - 20, inner, rng);
      // Counter.
      wood(g, x + 10, bottom - 62, S - 20, 62, rng, '#6b4629');
      relief(x + 10, bottom - 62, S - 20, 62, 0.55);
      if (v === 3) {
        // Stacked bamboo steamers (蒸笼) on the counter.
        for (let i = 0; i < 3; i++) {
          for (let k = 0; k < 3 - (i % 2); k++) {
            const cx = x + 50 + i * 70, cy = bottom - 70 - k * 14;
            g.fillStyle = k % 2 ? '#c9a46a' : '#b58f55';
            g.beginPath();
            g.ellipse(cx, cy, 26, 8, 0, 0, Math.PI * 2);
            g.fill();
            g.fillRect(cx - 26, cy, 52, 10);
          }
        }
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(x + 40, top + 20, 150, 30);
      }
    } else if (v === 1) {
      // Removable plank shutters (排门板): half up, half taken down.
      interior(g, x + 10, top, S - 20, inner, rng, true);
      wood(g, x + 10, top, 118, inner, rng, '#7a5230');
      relief(x + 10, top, 118, inner, RELIEF.frame);
      g.strokeStyle = 'rgba(30,15,5,0.6)';
      g.lineWidth = 2;
      for (let px = x + 10; px < x + 128; px += 19) {
        g.beginPath(); g.moveTo(px, top); g.lineTo(px, bottom); g.stroke();
      }
    } else {
      // Glazed doors in a timber frame.
      interior(g, x + 10, top, S - 20, inner, rng, true);
      g.fillStyle = 'rgba(255,245,220,0.18)';
      g.fillRect(x + 10, top, S - 20, inner);
      g.fillStyle = '#4a321f';
      for (let px = x + 10; px <= x + S - 10; px += (S - 20) / 4) { g.fillRect(px - 3, top, 6, inner); relief(px - 3, top, 6, inner, RELIEF.frame); }
      g.fillRect(x + 10, top + inner * 0.35, S - 20, 5);
      relief(x + 10, top, S - 20, inner * 0.35, RELIEF.glass);
      relief(x + 10, top + inner * 0.35, S - 20, 5, RELIEF.frame);
    }
    wood(g, x, y, 12, S, rng, '#3b281b');
    wood(g, x + S - 12, y, 12, S, rng, '#3b281b');
    relief(x, y, 12, S, RELIEF.trim);
    relief(x + S - 12, y, 12, S, RELIEF.trim);
    g.fillStyle = '#8e8a82';
    g.fillRect(x, bottom, S, 10);
    relief(x, bottom, S, 10, RELIEF.trim);
  },
  [Row.TradShopUpper]: (g, x, y, v, rng) => {
    if (v === 1) {
      plaster(g, x, y, S, S, rng, 0.4);
      latticeWindow(g, x + 40, y + 52, 176, 116, rng, 'nested');
    } else {
      wood(g, x, y, S, S, rng, '#5b3d27');
      if (v === 3) {
        g.strokeStyle = 'rgba(25,12,5,0.5)';
        g.lineWidth = 2;
        for (let px = x; px < x + S; px += 22) { g.beginPath(); g.moveTo(px, y); g.lineTo(px, y + S); g.stroke(); }
        latticeWindow(g, x + 88, y + 60, 80, 90, rng, 'grid');
      } else {
        latticeWindow(g, x + 16, y + 40, S - 32, 140, rng, v === 2 ? 'diamond' : 'grid');
      }
      // Balustrade rail below the windows.
      g.fillStyle = '#3f2a1b';
      g.fillRect(x, y + 196, S, 8);
      relief(x, y + 196, S, 8, RELIEF.proud);
      for (let px = x + 6; px < x + S; px += 14) { g.fillRect(px, y + 204, 4, 40); relief(px, y + 204, 4, 40, RELIEF.trim); }
    }
    if (v === 2) {
      lantern(g, x + 64, y + 222, 16);
      lantern(g, x + 192, y + 222, 16);
    }
  },
  [Row.ResUpper]: (g, x, y, v, rng) => {
    tiles(g, x, y, S, S, rng);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, y + S - 6, S, 6);
    if (v === 2) {
      // Balcony with laundry.
      glassPane(g, x + 30, y + 40, 196, 170, ['#6b7f8a', '#34444e', '#252f36'], false);
      g.fillStyle = '#d2cfc8';
      g.fillRect(x + 18, y + 150, 220, 90);
      relief(x + 18, y + 150, 220, 90, RELIEF.proud);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x + 18, y + 150, 220, 6);
      laundry(g, x + 24, y + 60, 208, rng);
      return;
    }
    aluminiumWindow(g, x + 64, y + 56, 128, 124, rng);
    if (v === 0 || v === 1) grille(g, x + 56, y + 48, 144, 142);
    if (v === 1) acUnit(g, x + 190, y + 190, 58, 40, rng);
    if (v === 3) acUnit(g, x + 8, y + 150, 50, 36, rng);
  },
  [Row.ResGround]: (g, x, y, v, rng) => {
    tiles(g, x, y, S, S, rng, '#cfcbc3');
    g.fillStyle = '#9d9a93';
    g.fillRect(x, y + S - 30, S, 30);
    relief(x, y + S - 30, S, 30, RELIEF.trim);
    if (v === 1) {
      // Stairwell entrance (单元门).
      g.fillStyle = '#8f9396';
      g.fillRect(x + 76, y + 62, 104, 164);
      g.fillStyle = '#35503f';
      g.fillRect(x + 84, y + 70, 88, 156);
      relief(x + 76, y + 62, 104, 164, RELIEF.frame);
      relief(x + 84, y + 70, 88, 156, RELIEF.door);
      g.fillStyle = '#c9cccd';
      g.fillRect(x + 156, y + 130, 8, 18);
    } else if (v !== 2) {
      aluminiumWindow(g, x + 72, y + 70, 112, 96, rng);
      grille(g, x + 64, y + 62, 128, 112);
    } else {
      g.fillStyle = '#8b8e90';
      g.fillRect(x + 200, y, 8, S);
      relief(x + 200, y, 8, S, RELIEF.bar);
    }
  },
  [Row.ShopGround]: (g, x, y, v, rng) => {
    // Fascia band for the signboard.
    g.fillStyle = '#3a3d42';
    g.fillRect(x, y, S, 58);
    relief(x, y, S, 58, RELIEF.trim);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(x, y + 50, S, 4);
    const top = y + 58, bottom = y + S - 8, inner = bottom - top;
    if (v === 1) {
      // Roller shutter (卷帘门), half open.
      interior(g, x + 8, top, S - 16, inner, rng, false);
      g.fillStyle = '#a4a7a8';
      g.fillRect(x + 8, top, S - 16, inner * 0.55);
      relief(x + 8, top, S - 16, inner * 0.55, RELIEF.frame);
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      for (let ly = top; ly < top + inner * 0.55; ly += 5) { g.beginPath(); g.moveTo(x + 8, ly); g.lineTo(x + S - 8, ly); g.stroke(); }
    } else {
      interior(g, x + 8, top, S - 16, inner, rng, v === 2);
      g.fillStyle = 'rgba(200,225,235,0.18)';
      g.fillRect(x + 8, top, S - 16, inner);
      // (Glazed: the room behind its glass, the glass itself in relief.)
      relief(x + 8, top, S - 16, inner, RELIEF.glass);
      g.fillStyle = '#2d3034';
      g.fillRect(x + 8, top, S - 16, 5);
      relief(x + 8, top, S - 16, 5, RELIEF.frame);
      if (v !== 3) { g.fillRect(x + S / 2 - 3, top, 6, inner); relief(x + S / 2 - 3, top, 6, inner, RELIEF.frame); }
      if (v === 2) {
        for (let i = 0; i < 2; i++) {
          g.fillStyle = `hsl(${Math.floor(rng() * 360)},60%,55%)`;
          g.fillRect(x + 30 + i * 130, top + 40, 60, 80);
        }
      }
    }
    g.fillStyle = '#2d3034';
    g.fillRect(x, y, 8, S);
    g.fillRect(x + S - 8, y, 8, S);
    relief(x, y, 8, S, RELIEF.trim);
    relief(x + S - 8, y, 8, S, RELIEF.trim);
    g.fillStyle = '#8e8b85';
    g.fillRect(x, bottom, S, 8);
    relief(x, bottom, S, 8, RELIEF.trim);
  },
  // The town's shopping blocks as street view shows them (人民路 南门、察院场, 观前街: 泰华、第一百货、美罗; 全景 2021-22,
  // ISSUES B29 R43): white stone and silver-grey aluminium panels, big panes of grey-blue glass in silver frames.
  // (Before: cream walls and bands of green glass.)
  [Row.CommercialUpper]: (g, x, y, v, rng) => {
    if (v === 1) {
      // White stone, a tall window in a grey aluminium surround.
      g.fillStyle = '#dedbd4';
      g.fillRect(x, y, S, S);
      speckle(g, x, y, S, S, rng, 0.07, 600);
      g.strokeStyle = 'rgba(0,0,0,0.09)';
      for (let ly = 64; ly < S; ly += 64) { g.beginPath(); g.moveTo(x, y + ly + 0.5); g.lineTo(x + S, y + ly + 0.5); g.stroke(); }
      g.fillStyle = '#8f9397';
      g.fillRect(x + 86, y + 12, 84, 232);
      relief(x + 86, y + 12, 84, 232, RELIEF.frame);
      glassPane(g, x + 96, y + 20, 64, 216, ['#a8b7c0', '#5e6f79', '#39454d']);
    } else if (v === 3) {
      // Silver-grey aluminium panels in a grid of dark joints, a band of glass across.
      g.fillStyle = '#aeb1b4';
      g.fillRect(x, y, S, S);
      speckle(g, x, y, S, S, rng, 0.05, 500);
      g.fillStyle = 'rgba(40,44,48,0.35)';
      for (let lx = 0; lx <= S; lx += 64) { g.fillRect(x + lx - 1, y, 2, S); relief(x + lx - 1, y, 2, S, 0.76); }
      for (let ly = 0; ly <= S; ly += 48) { g.fillRect(x, y + ly - 1, S, 2); relief(x, y + ly - 1, S, 2, 0.76); }
      glassPane(g, x + 10, y + 88, S - 20, 92, ['#a8b7c0', '#5e6f79', '#39454d']);
      g.fillStyle = '#9da2a6';
      for (let lx = 10; lx <= S - 10; lx += 59) { g.fillRect(x + lx - 2, y + 88, 4, 92); relief(x + lx - 2, y + 88, 4, 92, RELIEF.frame); }
    } else {
      // A glass curtain wall: grey-blue panes between silver mullions and transoms.
      glassPane(g, x, y, S, S, v === 0 ? ['#a8b7c0', '#5e6f79', '#39454d'] : ['#b3bec4', '#68767e', '#414b52'], true, !REAL_GLAZING);
      // (Nearly flush: the panes a few centimetres behind the mullions.)
      relief(x, y, S, S, 0.72);
      g.fillStyle = '#9da2a6';
      for (let lx = 0; lx <= S; lx += 64) { g.fillRect(x + lx - 2, y, 4, S); relief(x + lx - 2, y, 4, S, RELIEF.wall); }
      g.fillRect(x, y + S - 12, S, 12);
      relief(x, y + S - 12, S, 12, RELIEF.wall);
    }
  },
  [Row.TempleFront]: (g, x, y, v, rng) => {
    // Lattice leaf doors (格扇) between red lacquered columns, under a painted beam.
    g.fillStyle = '#7a2b1e';
    g.fillRect(x, y, S, S);
    const beam = g.createLinearGradient(0, y, 0, y + 40);
    beam.addColorStop(0, '#2f5a55');
    beam.addColorStop(0.5, '#b8963e');
    beam.addColorStop(1, '#5b1f16');
    g.fillStyle = beam;
    g.fillRect(x, y, S, 40);
    relief(x, y, S, 40, RELIEF.trim);
    const leaves = 4, lw = (S - 56) / leaves;
    for (let i = 0; i < leaves; i++) {
      const lx = x + 28 + i * lw;
      g.fillStyle = '#6a2418';
      g.fillRect(lx + 2, y + 44, lw - 4, S - 70);
      relief(lx + 2, y + 44, lw - 4, S - 70, 0.55);
      latticeWindow(g, lx + 10, y + 56, lw - 20, 110, rng, v % 2 ? 'diamond' : 'grid');
      g.fillStyle = '#58201a';
      g.fillRect(lx + 10, y + 180, lw - 20, 50);
      relief(lx + 10, y + 180, lw - 20, 50, 0.5);
    }
    for (const cx of [x, x + S - 28]) {
      const col = g.createLinearGradient(cx, 0, cx + 28, 0);
      col.addColorStop(0, '#8c1f18');
      col.addColorStop(0.45, '#c1392b');
      col.addColorStop(1, '#6d1812');
      g.fillStyle = col;
      g.fillRect(cx, y + 40, 28, S - 40);
      reliefGradient(cx, y + 40, 28, S - 40, [[0, 0.86], [0.5, RELIEF.proud], [1, 0.86]]);
    }
    g.fillStyle = '#9a958b';
    g.fillRect(x, y + S - 22, S, 22);
    relief(x, y + S - 22, S, 22, RELIEF.trim);
  },
  [Row.GardenFront]: (g, x, y, v, rng) => {
    // Garden hall bay: chestnut lattice leaves (长窗) between dark columns, under a plain beam, on a stone sill.
    g.fillStyle = '#3a2a20';
    g.fillRect(x, y, S, S);
    g.fillStyle = '#2b1f18';
    g.fillRect(x, y, S, 30);
    relief(x, y, S, 30, RELIEF.trim);
    const leaves = v === 3 ? 2 : 4, lw = (S - 44) / leaves;
    for (let i = 0; i < leaves; i++) {
      const lx = x + 22 + i * lw;
      g.fillStyle = '#5b412f';
      g.fillRect(lx + 2, y + 34, lw - 4, S - 58);
      relief(lx + 2, y + 34, lw - 4, S - 58, 0.55);
      g.fillStyle = 'rgba(236,228,206,0.85)';
      g.fillRect(lx + 9, y + 44, lw - 18, 118);
      latticeWindow(g, lx + 9, y + 44, lw - 18, 118, rng, v % 2 ? 'nested' : 'grid');
      g.fillStyle = '#4a3426';
      g.fillRect(lx + 9, y + 172, lw - 18, 52);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.strokeRect(lx + 14, y + 178, lw - 28, 40);
    }
    for (const cx of [x, x + S - 22]) {
      g.fillStyle = '#2a1e17';
      g.fillRect(cx, y + 30, 22, S - 30);
      reliefGradient(cx, y + 30, 22, S - 30, [[0, 0.86], [0.5, RELIEF.proud], [1, 0.86]]);
    }
    g.fillStyle = '#8d897f';
    g.fillRect(x, y + S - 22, S, 22);
    relief(x, y + S - 22, S, 22, RELIEF.trim);
  },
  [Row.TempleWall]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.3 + v * 0.15, '#caa04e');
    g.fillStyle = 'rgba(120,40,20,0.35)';
    g.fillRect(x, y, S, 6);
  },
  [Row.Roof]: (g, x, y, v, rng) => {
    // 小青瓦 (docs/art-style.html, step 3): rows of concave pan tiles (底瓦) running down the slope,
    // each pair of them capped by a narrower convex cover tile (盖瓦) that catches the light; every
    // 12.5 cm the next course overlaps with a dark gap and a pale lip. Moss and 瓦松 in the pans,
    // soot and dirt washed down them. 8 columns and 16 courses to the tile, so cells meet seamlessly.
    const base = [58, 62, 68, 60][v];
    g.fillStyle = `rgb(${base},${base + 3},${base + 8})`;
    g.fillRect(x, y, S, S);
    const col = 32, pan = 18, course = 16;
    for (let cx = 0; cx < S; cx += col) {
      // In relief: the pan a hollow, the cover tile a rounded ridge over it (its light and shade then the sun's).
      reliefGradient(x + cx, y, pan, S, [[0, 0.9], [0.5, 0.78], [1, 0.9]]);
      reliefGradient(x + cx + pan, y, col - pan, S, [[0, 0.84], [0.5, RELIEF.ground], [1, 0.84]]);
      // Pan: darker in the hollow.
      const pg = g.createLinearGradient(x + cx, 0, x + cx + pan, 0);
      pg.addColorStop(0, 'rgba(255,255,255,0.06)');
      pg.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      pg.addColorStop(1, 'rgba(255,255,255,0.04)');
      g.fillStyle = pg;
      g.fillRect(x + cx, y, pan, S);
      // Cover: lit on its crown, in shadow at the sides.
      const c0 = x + cx + pan, cw = col - pan;
      const cg = g.createLinearGradient(c0, 0, c0 + cw, 0);
      cg.addColorStop(0, 'rgba(0,0,0,0.45)');
      cg.addColorStop(0.4, 'rgba(255,255,255,0.20)');
      cg.addColorStop(0.6, 'rgba(255,255,255,0.14)');
      cg.addColorStop(1, 'rgba(0,0,0,0.42)');
      g.fillStyle = cg;
      g.fillRect(c0, y, cw, S);
    }
    for (let ly = 0; ly < S; ly += course) {
      for (let cx = 0; cx < S; cx += col) {
        // Each tile a shade off its neighbours.
        g.fillStyle = rng() < 0.5 ? `rgba(0,0,0,${rng() * 0.1})` : `rgba(255,255,255,${rng() * 0.06})`;
        g.fillRect(x + cx, y + ly, col, course);
      }
      g.fillStyle = 'rgba(8,8,10,0.42)';
      g.fillRect(x, y + ly, S, 2);
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.fillRect(x, y + ly + 2, S, 1);
      // Each course's lower edge stands a little over the next one down.
      reliefGradient(x, y + ly, S, course, [[0, 0.84], [0.25, 1.0], [1, 0.94]], true);
    }
    // Soot and dirt washed down the pans.
    for (let cx = 0; cx < S; cx += col) {
      if (rng() < 0.5) continue;
      const sy = y + rng() * S * 0.6;
      const grad = g.createLinearGradient(0, sy, 0, sy + S * 0.5);
      grad.addColorStop(0, 'rgba(20,20,18,0)');
      grad.addColorStop(0.5, `rgba(20,20,18,${0.08 + rng() * 0.1})`);
      grad.addColorStop(1, 'rgba(20,20,18,0)');
      g.fillStyle = grad;
      g.fillRect(x + cx + 3, sy, pan - 6, S * 0.5);
    }
    // Moss and 瓦松 in the pans: a little everywhere, a lot on the damp variant.
    const moss = v === 3 ? 34 : 6;
    for (let i = 0; i < moss; i++) {
      const cx = x + Math.floor(rng() * (S / col)) * col + 3 + rng() * (pan - 8);
      g.fillStyle = `rgba(${78 + rng() * 20},${96 + rng() * 20},${56 + rng() * 10},${0.2 + rng() * 0.3})`;
      g.beginPath();
      g.ellipse(cx, y + rng() * S, 2 + rng() * 4, 3 + rng() * 9, 0, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, x, y, S, S, rng, 0.12, 700);
  },
  [Row.Stone]: (g, x, y, v, rng) => {
    // 条石驳岸: courses of granite blocks. Every course has a joint at the tile
    // edges, so randomly mixed variants still line up.
    g.fillStyle = BUILD_KNOB.paveWear ? '#4a4842' : '#6a675f';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, 0.74);
    const courses = 3, ch = S / courses;
    for (let c = 0; c < courses; c++) {
      const cy = y + c * ch;
      const joints = [0, 56 + rng() * 90];
      if (joints[1] < 130 && rng() < 0.6) joints.push(joints[1] + 60 + rng() * 40);
      joints.push(S);
      for (let b = 0; b + 1 < joints.length; b++) {
        const bx0 = x + joints[b] + 2, bx1 = x + joints[b + 1] - 2;
        // (B272 ⑤: one batch of stone, the blocks close in colour, pj_commons_12 / _07: ?rpavetone, 1 as before.)
        const shade = 185 + (rng() * 34 - 17) * BUILD_KNOB.paveTone - v * 5;
        g.fillStyle = `rgb(${shade | 0},${(shade - 4) | 0},${(shade - 12) | 0})`;
        g.fillRect(bx0, cy + 2, bx1 - bx0, ch - 4);
        relief(bx0, cy + 2, bx1 - bx0, ch - 4, RELIEF.wall + 0.03 * (rng() - 0.5));
        g.fillStyle = 'rgba(255,255,250,0.12)';
        g.fillRect(bx0, cy + 2, bx1 - bx0, 3);
        g.fillStyle = 'rgba(30,28,24,0.16)';
        g.fillRect(bx0, cy + ch - 7, bx1 - bx0, 5);
      }
    }
    speckle(g, x, y, S, S, rng, 0.16, 1500);
    if (v === 3) {
      // Lichen and damp in the joints.
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(70,92,58,${0.12 + rng() * 0.2})`;
        g.fillRect(x + rng() * S, y + rng() * S, 6 + rng() * 26, 3 + rng() * 8);
      }
    }
    streetWear(g, x, y, S, S, rng, 0);
  },
  [Row.Paving]: (g, x, y, v, rng) => {
    // 青石板: blue-grey slabs laid across the deck, polished in the middle by feet. The middle row
    // is two half slabs, so the joints break as in a laid course (the stone streets use it too).
    g.fillStyle = BUILD_KNOB.paveWear ? '#33363a' : '#4f5254';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, RELIEF.joint);
    const rows = 3, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const shade = 135 + (rng() * 34 - 17) * BUILD_KNOB.paveTone + v * 3;
      g.fillStyle = `rgb(${(shade - 6) | 0},${shade | 0},${(shade + 5) | 0})`;
      g.fillRect(x + 2, y + r * rh + 2, S - 4, rh - 4);
      relief(x + 2, y + r * rh + 2, S - 4, rh - 4, RELIEF.ground - 0.02 * rng());
      if (r === 1) {
        g.fillStyle = '#4f5254';
        g.fillRect(x + S / 2 - 2, y + r * rh + 2, 4, rh - 4);
        relief(x + S / 2 - 2, y + r * rh + 2, 4, rh - 4, RELIEF.joint);
        const other = 135 + (rng() * 34 - 17) * BUILD_KNOB.paveTone + v * 3;
        g.fillStyle = `rgb(${(other - 6) | 0},${other | 0},${(other + 5) | 0})`;
        g.fillRect(x + S / 2 + 2, y + r * rh + 2, S / 2 - 4, rh - 4);
      }
      const worn = g.createLinearGradient(x, 0, x + S, 0);
      worn.addColorStop(0, 'rgba(255,255,255,0)');
      worn.addColorStop(0.5, `rgba(255,255,255,${0.06 + rng() * 0.06})`);
      worn.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = worn;
      g.fillRect(x + 2, y + r * rh + 2, S - 4, rh - 4);
      if (rng() < 0.35) {
        g.strokeStyle = 'rgba(30,32,34,0.35)';
        g.lineWidth = 1.5;
        g.beginPath();
        const cx = x + 20 + rng() * (S - 40);
        g.moveTo(cx, y + r * rh + 3);
        g.lineTo(cx + (rng() - 0.5) * 30, y + (r + 1) * rh - 3);
        g.stroke();
      }
    }
    speckle(g, x, y, S, S, rng, 0.12, 1100);
    streetWear(g, x, y, S, S, rng, 1);
  },
};

// Rows added for street paving and for more variety in the houses.
Object.assign(PAINTERS, {
  [Row.Sidewalk]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // Granite paving (花岗岩): two courses of 60 x 30 cm slabs across the tile, staggered, in greys.
    // (B272 ⑤: the joints dark with the dirt in them, so the slabs read by their joints and not by their shades.)
    g.fillStyle = BUILD_KNOB.paveWear ? '#3a3b38' : '#5e5f5b';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, RELIEF.joint);
    const courses = 4, ch = S / courses;
    for (let c = 0; c < courses; c++) {
      const off = c % 2 ? S / 4 : 0;
      for (let bx = -off; bx < S; bx += S / 2) {
        const tone = 167 + (rng() * 34 - 17) * BUILD_KNOB.paveTone - (v === 2 ? 14 : 0);
        const warm = v === 1 ? 6 : 0;
        g.fillStyle = `rgb(${(tone + warm) | 0},${(tone + warm / 2) | 0},${(tone - 4) | 0})`;
        g.fillRect(x + bx + 2, y + c * ch + 2, S / 2 - 4, ch - 4);
        relief(x + bx + 2, y + c * ch + 2, S / 2 - 4, ch - 4, RELIEF.ground - 0.025 * rng());
        // (A pale bevel line along the slab's top and left: ISSUES B95.)
        g.fillStyle = 'rgba(255,255,255,0.22)';
        g.fillRect(x + bx + 2, y + c * ch + 2, S / 2 - 4, 1);
        g.fillRect(x + bx + 2, y + c * ch + 2, 1, ch - 4);
        // Flecks of the granite.
        for (let k = 0; k < 40; k++) {
          g.fillStyle = rng() < 0.5 ? 'rgba(30,30,30,0.25)' : 'rgba(255,255,255,0.22)';
          g.fillRect(x + bx + 2 + rng() * (S / 2 - 6), y + c * ch + 2 + rng() * (ch - 6), 1.5, 1.5);
        }
      }
    }
    if (v === 3) {
      // Old chewing gum and stains.
      for (let i = 0; i < 4; i++) {
        g.fillStyle = `rgba(40,38,34,${0.08 + rng() * 0.04})`;
        g.beginPath();
        g.arc(x + rng() * S, y + rng() * S, 2 + rng() * 6, 0, Math.PI * 2);
        g.fill();
      }
    }
    speckle(g, x, y, S, S, rng, 0.1, 700);
    streetWear(g, x, y, S, S, rng, 1, false);
  },
  [Row.Brick]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // 青砖: small grey bricks, 15 a bay in 50 courses, each its own grey, patches of old whitewash. The lime joints
    // are drawn by the shader on the same grid (buildings.ts BRICK_GRID, ISSUES B101), so near to they stay hard
    // lines; here only the bricks' shades (a hair lighter all over for the lime they'd average to afar).
    g.fillStyle = '#a9a69d';
    g.fillRect(x, y, S, S);
    const bw = S / BRICK_GRID[0], bh = S / BRICK_GRID[1];
    for (let row = 0; row < BRICK_GRID[1]; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let bx = -bw; bx < S; bx += bw) {
        const shade = 98 + rng() * 34;
        g.fillStyle = `rgb(${shade | 0},${(shade + 2) | 0},${(shade + 6) | 0})`;
        const x0 = Math.max(x, x + bx + off), x1 = Math.min(x + S, x + bx + off + bw);
        if (x1 > x0) g.fillRect(x0, y + row * bh, x1 - x0, bh);
      }
    }
    if (v === 1 || v === 3) {
      // Remains of whitewash.
      for (let i = 0; i < 4; i++) {
        const fillA = 0.35 + rng() * 0.4;
        const fill = `rgba(235,232,224,${fillA})`;
        const px = x + rng() * S * 0.8, py = y + rng() * S * 0.7, pw = 30 + rng() * 80, ph = 20 + rng() * 70;
        if (!BUILD_KNOB.plaster) {
          g.fillStyle = fill;
          g.fillRect(px, py, pw, ph);
          continue;
        }
        // (B272, materials 1.6 ⑤: a patch of old whitewash with a ragged edge, a cluster of blobs inside the old box,
        // clipped to the cell; the boxes read as a stack of falling blocks on the gables.)
        g.save(); g.beginPath(); g.rect(x, y, S, S); g.clip();
        // A ragged outline: 22 points round the box's middle, each radius wandering from the last; then chips of the
        // brick showing through inside it (the lime gone in flakes), and a few flakes left outside.
        // (B276 ⑪: it was one crisp sheet of near-white (235,232,224) at up to 0.75 with grey chips in it, a white
        // cartoon sticker on the grey brick, day-lane2. Now old lime gone grey-buff, thin (0.22–0.45), its edge blurred
        // over a couple of centimetres with a fainter wash round it where it has worn to a film, and the brick's own
        // colour through the flakes.)
        const cx = px + pw / 2, cy = py + ph / 2;
        const ring: number[] = [];
        let rr = 0.75;
        for (let k = 0; k < 22; k++) {
          rr = Math.min(1.1, Math.max(0.45, rr + (rng() - 0.5) * 0.35));
          ring.push(rr);
        }
        const outline = (grow: number) => {
          g.beginPath();
          for (let k = 0; k < 22; k++) {
            const a = (k / 22) * Math.PI * 2;
            const qx = cx + Math.cos(a) * pw * 0.5 * ring[k] * grow, qy = cy + Math.sin(a) * ph * 0.5 * ring[k] * grow;
            if (k) g.lineTo(qx, qy); else g.moveTo(qx, qy);
          }
          g.closePath();
        };
        // (From the old patch's own die, so the dice after it fall as before.)
        const lime = 0.22 + ((fillA - 0.35) / 0.4) * 0.23;
        g.filter = 'blur(4px)';
        g.fillStyle = `rgba(196,192,181,${(lime * 0.45).toFixed(3)})`;
        outline(1.25); g.fill();
        g.filter = 'blur(1.5px)';
        g.fillStyle = `rgba(201,197,186,${lime.toFixed(3)})`;
        outline(1); g.fill();
        g.filter = 'none';
        for (let k = 0; k < 7; k++) {
          const shade = 78 + rng() * 26;
          g.fillStyle = `rgba(${shade | 0},${(shade + 2) | 0},${(shade + 6) | 0},0.55)`;
          const fx = px + pw * (0.2 + 0.6 * rng()), fy = py + ph * (0.2 + 0.6 * rng()), fw = 3 + rng() * 9, fh = 2 + rng() * 6;
          g.beginPath();
          g.moveTo(fx, fy); g.lineTo(fx + fw, fy + rng() * 2); g.lineTo(fx + fw * (0.6 + 0.4 * rng()), fy + fh); g.lineTo(fx - rng() * 2, fy + fh * 0.8);
          g.closePath(); g.fill();
        }
        g.fillStyle = `rgba(201,197,186,${(lime * 0.8).toFixed(3)})`;
        for (let k = 0; k < 5; k++) g.fillRect(cx + (rng() - 0.5) * pw * 1.3, cy + (rng() - 0.5) * ph * 1.3, 2 + rng() * 5, 2 + rng() * 3);
        g.restore();
      }
    }
    if (v === 2) latticeWindow(g, x + 96, y + 74, 64, 70, rng, 'grid');
    // (B272: no damp at every storey's foot; the shader's foot is at the ground. ?rplaster=0 as before.)
    if (!BUILD_KNOB.plaster) {
      const damp = g.createLinearGradient(0, y + S, 0, y + S * 0.6);
      damp.addColorStop(0, 'rgba(60,70,55,0.28)');
      damp.addColorStop(1, 'rgba(60,70,55,0)');
      g.fillStyle = damp;
      g.fillRect(x, y + S * 0.6, S, S * 0.4);
    }
    speckle(g, x, y, S, S, rng, 0.12, 500);
  },
  [Row.TimberUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // Timber upper floor of an old-street house: dark boards, a long lattice window, a balcony rail (栏杆) below it.
    wood(g, x, y, S, S, rng, v === 1 ? '#4b3424' : '#5a3d28', true);
    g.fillStyle = '#2e2017';
    g.fillRect(x, y, 10, S);
    g.fillRect(x + S - 10, y, 10, S);
    g.fillRect(x, y + 14, S, 8);
    relief(x, y, 10, S, RELIEF.trim);
    relief(x + S - 10, y, 10, S, RELIEF.trim);
    relief(x, y + 14, S, 8, RELIEF.trim);
    const pattern = v === 2 ? 'diamond' : v === 3 ? 'nested' : 'grid';
    latticeWindow(g, x + 30, y + 46, S - 60, 108, rng, pattern);
    // Balcony rail with balusters.
    g.fillStyle = '#3a281b';
    g.fillRect(x, y + 182, S, 9);
    g.fillRect(x, y + S - 22, S, 10);
    relief(x, y + 182, S, 9, RELIEF.proud);
    relief(x, y + S - 22, S, 10, RELIEF.proud);
    for (let bx = x + 8; bx < x + S - 4; bx += 14) { g.fillRect(bx, y + 191, 5, S - 213); relief(bx, y + 191, 5, S - 213, RELIEF.trim); }
    if (v === 0) lantern(g, x + S / 2, y + 40, 12);
    if (v === 3) laundry(g, x + 26, y + 176, 120, rng);
  },
  [Row.ResUpperNew]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // 2000s walk-up: white tiles, big aluminium windows, an AC unit on a bracket.
    tiles(g, x, y, S, S, rng, v === 1 ? '#ece9e2' : v === 2 ? '#e3e6e8' : '#f0eee8');
    aluminiumWindow(g, x + NEW_FLAT_WINDOW.x, y + NEW_FLAT_WINDOW.y, S - 2 * NEW_FLAT_WINDOW.x, NEW_FLAT_WINDOW.height, rng);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x + 28, y + 182, S - 56, 6);
    if (v !== 3) acUnit(g, v === 1 ? x + 22 : x + S - 86, y + 196, 64, 40, rng);
    if (v === 3) laundry(g, x + 40, y + 190, 150, rng);
  },
  [Row.ShutterGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // Roller-shuttered shopfronts (卷帘门), some open on a lit interior.
    tiles(g, x, y, S, S, rng, '#d8d4cb');
    const open = v === 1 || v === 3;
    const sx = x + 18, sy = y + 46, sw = S - 36, sh = S - 46;
    if (open) {
      interior(g, sx, sy, sw, sh, rng, v === 1);
      g.fillStyle = '#9ea2a4';
      g.fillRect(sx, sy, sw, 20);
      relief(sx, sy, sw, 20, RELIEF.frame);
    } else {
      g.fillStyle = v === 2 ? '#8e9599' : '#a3a8aa';
      g.fillRect(sx, sy, sw, sh);
      relief(sx, sy, sw, sh, 0.74);
      g.strokeStyle = 'rgba(40,44,48,0.45)';
      g.lineWidth = 1.5;
      g.beginPath();
      for (let ly = sy + 6; ly < sy + sh; ly += 7) { g.moveTo(sx, ly); g.lineTo(sx + sw, ly); }
      g.stroke();
      // Graffiti-like phone numbers of the 开锁 men.
      g.fillStyle = 'rgba(20,20,20,0.55)';
      for (let k = 0; k < 9; k++) g.fillRect(sx + 30 + k * 13, sy + sh * 0.45, 8, 14);
    }
    // Lintel and the box the shutter rolls into.
    g.fillStyle = '#6d7275';
    g.fillRect(x + 12, y + 30, S - 24, 18);
    relief(x + 12, y + 30, S - 24, 18, RELIEF.proud);
  },
  [Row.XincunUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // One flat's bay of a 1980s walk-up in the old town, as repainted: white walls, grey trim.
    plaster(g, x, y, S, S, rng, 0.3, '#f3f1ec');
    g.fillStyle = '#6a6f74';
    g.fillRect(x, y + S - 9, S, 9);
    relief(x, y + S - 9, S, 9, RELIEF.trim);
    g.fillStyle = 'rgba(0,0,0,0.1)';
    g.fillRect(x, y + S - 13, S, 4);
    if (v === 1) {
      // Enclosed balcony (封闭阳台): white parapet, grey-framed glazing, washing poked out on poles.
      greyWindow(g, x + 22, y + 26, S - 44, 108, 4, rng);
      g.fillStyle = '#ebe9e3';
      g.fillRect(x + 14, y + 146, S - 28, 98);
      relief(x + 14, y + 146, S - 28, 98, RELIEF.proud);
      g.fillStyle = '#5b6065';
      g.fillRect(x + 10, y + 140, S - 20, 9);
      relief(x + 10, y + 140, S - 20, 9, RELIEF.proud);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(x + 14, y + 149, S - 28, 6);
      dryingPoles(g, x + 26, y + 34, S - 52, rng);
      // (?real=1: washing hung before the glass keeps the pane as painted, as a cage does: the clothes stand at the
      // quad, 19 cm before the glass, and on a mirrored, curtained pane their parallax and their sun shadow came out as
      // stepped black gaps with a bright rim round every garment. Not once the washing is off the picture, laundry.ts.)
      if (!REAL_LAUNDRY) glossBehind(x + 22, y + 26, S - 44, 108);
    } else if (v === 3) {
      // Kitchen or bathroom: a small window, frosted, caged, an AC cover beside it.
      greyWindow(g, x + 52, y + 60, 84, 84, 2, rng);
      g.fillStyle = 'rgba(235,238,240,0.45)';
      g.fillRect(x + 52, y + 60, 84, 84);
      steelCage(g, x + 44, y + 52, 100, 98);
      acCover(g, x + 168, y + 150, 66, 48, rng);
      downpipe(g, x + 238, y, S);
    } else {
      greyWindow(g, x + 52, y + 46, 152, 124, 3, rng);
      if (v === 0) steelCage(g, x + 44, y + 38, 168, 140);
      if (v === 2) {
        acCover(g, x + 176, y + 184, 66, 48, rng);
        dryingPoles(g, x + 40, y + 30, 150, rng);
        if (!REAL_LAUNDRY) glossBehind(x + 52, y + 46, 152, 124);
      }
    }
  },
  [Row.XincunGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    // The ground floor of garages and store rooms (车库), and the stairwell doors.
    plaster(g, x, y, S, S, rng, 0.55, '#efede7');
    g.fillStyle = '#8b8f92';
    g.fillRect(x, y + S - 34, S, 34);
    relief(x, y + S - 34, S, 34, RELIEF.trim);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, y + S - 38, S, 4);
    if (v === 1) {
      // Stairwell entrance (单元门): grey security door under a little canopy, a red unit plate.
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x + 60, y + 54, 136, 12);
      g.fillStyle = '#50555a';
      g.fillRect(x + 54, y + 44, 148, 12);
      relief(x + 54, y + 44, 148, 12, RELIEF.proud);
      g.fillStyle = '#9da1a4';
      g.fillRect(x + 76, y + 66, 104, S - 100);
      relief(x + 76, y + 66, 104, S - 100, RELIEF.frame);
      g.fillStyle = '#3f464c';
      g.fillRect(x + 82, y + 72, 92, S - 106);
      relief(x + 82, y + 72, 92, S - 106, RELIEF.door);
      g.fillStyle = '#5d656b';
      for (let ly = y + 84; ly < y + S - 44; ly += 22) g.fillRect(x + 88, ly, 80, 12);
      g.fillStyle = '#b8262b';
      g.fillRect(x + 196, y + 82, 30, 20);
      g.fillStyle = '#f2f2f2';
      g.fillRect(x + 202, y + 88, 18, 3);
      g.fillRect(x + 202, y + 94, 12, 3);
      // Papers stuck round the door (art-style「街头和破旧」, ISSUES B67): small ads for locksmiths and drain clearing
      // on the jambs, a printed notice from the residents' committee, older ones torn off leaving a pale patch.
      const slips = ['#f2f0e8', '#f4e7a8', '#e9e9e4', '#f6d6d0'];
      for (let k = 0; k < 7; k++) {
        const left = k % 2 === 0, sx = left ? x + 36 + rng() * 26 : x + 186 + rng() * 34, sy = y + 120 + rng() * 80;
        const sw = 12 + rng() * 10, sh = 8 + rng() * 8;
        g.fillStyle = slips[k % 4];
        g.fillRect(sx, sy, sw, sh);
        g.fillStyle = k % 3 ? 'rgba(30,30,30,0.6)' : 'rgba(170,30,30,0.7)';
        for (let l = 0; l < 3; l++) g.fillRect(sx + 2, sy + 2 + l * 3, sw - 4 - l * 2, 1);
      }
      g.fillStyle = 'rgba(230,226,214,0.9)';
      g.fillRect(x + 192, y + 112, 40, 52);
      g.fillStyle = '#b8262b';
      g.fillRect(x + 196, y + 116, 32, 5);
      g.fillStyle = 'rgba(40,40,40,0.55)';
      for (let l = 0; l < 7; l++) g.fillRect(x + 196, y + 126 + l * 5, 32 - (l % 3) * 5, 1.5);
      g.fillStyle = 'rgba(200,196,186,0.5)';
      g.fillRect(x + 40, y + 96, 22, 16);
    } else if (v === 2) {
      // Store rooms: two small high windows behind bars.
      for (const wx of [x + 34, x + 146]) {
        greyWindow(g, wx, y + 58, 76, 58, 2, rng);
        steelCage(g, wx - 4, y + 54, 84, 66);
      }
    } else {
      // Garage doors: aluminium roller doors, or older green-painted boards.
      const dx = x + 36, dy = y + 64, dw = S - 72, dh = S - 98;
      relief(dx, dy, dw, dh, 0.7);
      if (v === 0) {
        g.fillStyle = '#d3d6d8';
        g.fillRect(dx, dy, dw, dh);
        g.fillStyle = 'rgba(60,64,68,0.35)';
        for (let ly = dy + 6; ly < dy + dh; ly += 7) g.fillRect(dx, ly, dw, 1.5);
        g.fillStyle = '#9aa0a3';
        g.fillRect(dx - 6, dy - 16, dw + 12, 16);
        relief(dx - 6, dy - 16, dw + 12, 16, RELIEF.proud);
      } else {
        g.fillStyle = '#3f6a52';
        g.fillRect(dx, dy, dw, dh);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        for (let lx = dx + 14; lx < dx + dw; lx += 16) g.fillRect(lx, dy, 2, dh);
        g.fillRect(dx + dw / 2 - 1, dy, 3, dh);
        speckle(g, dx, dy, dw, dh, rng, 0.25, 300);
      }
      // The flat number stencilled by the door.
      g.fillStyle = 'rgba(40,40,40,0.6)';
      for (let k = 0; k < 3; k++) g.fillRect(dx + 8 + k * 10, dy - 30, 7, 11);
    }
  },
  [Row.XincunSide]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    plaster(g, x, y, S, S, rng, 0.45, '#f1efea');
    g.fillStyle = '#6a6f74';
    g.fillRect(x, y + S - 9, S, 9);
    relief(x, y + S - 9, S, 9, RELIEF.trim);
    if (v === 1) {
      // A stair-landing window.
      greyWindow(g, x + 96, y + 70, 64, 82, 1, rng);
      steelCage(g, x + 90, y + 64, 76, 94);
    } else if (v === 2) {
      downpipe(g, x + 40, y, S);
    }
  },
} satisfies Record<number, Painter>);

// 步行街 paving (观前街, 百度全景 2016): 60 cm granite tiles in a warm grey, the colour of the city's
// squares, each tile a shade off its neighbours, in fine pale joints.
Object.assign(PAINTERS, {
  [Row.Tiles]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    if (REAL_LAYERS >= 2) {
      // (?real=1, world/realLook.ts, ISSUES B192: as a photograph has a granite square. The joints a hair's width and
      // hardly darker than the stone, no bevel line; each slab its own tone, some a good deal darker or warmer; the
      // stone's own cloudy grain; stains that run across the joints.)
      // (B272 评审: with the paving's tones damped to 0.35 and the shader's broad dirt over them, 观前街 read as one sheet
      // of terrazzo; gq_commons_08 shows grey slabs a little apart in tone with their joints plain to see. The joints
      // now a darker grey, 0.9 px each side (a pixel 4.7 mm of the 1.2 m tile: under a centimetre; ?rpavewear=0 as before), the
      // slabs' tones by their own knob, BUILD_KNOB.granTone.)
      const gj = BUILD_KNOB.paveWear ? 0.9 : 0.6, gk = BUILD_KNOB.paveWear ? BUILD_KNOB.granTone : BUILD_KNOB.paveTone;
      g.fillStyle = BUILD_KNOB.paveWear ? '#776f64' : '#a59d90';
      g.fillRect(x, y, S, S);
      relief(x, y, S, S, RELIEF.joint);
      const n = 2, t = S / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const tone = 178 + (rng() - 0.5) * 26 * gk - (v === 2 ? 8 : 0) - (rng() < 0.2 ? 14 * gk : 0), warm = rng() * 8 * gk;
          g.fillStyle = `rgb(${(tone + 4 + warm * 0.5) | 0},${(tone - 2) | 0},${(tone - 12 - warm) | 0})`;
          g.fillRect(x + i * t + gj, y + j * t + gj, t - 2 * gj, t - 2 * gj);
          relief(x + i * t + gj, y + j * t + gj, t - 2 * gj, t - 2 * gj, RELIEF.ground - 0.02 * rng());
          // Clouds in the stone: a few soft lighter and darker patches a third of a slab across.
          for (let k = 0; k < 7; k++) {
            const cx = x + i * t + rng() * t, cy = y + j * t + rng() * t, r = t * (0.12 + rng() * 0.22);
            const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r), dark = rng() < 0.55;
            grad.addColorStop(0, dark ? 'rgba(70,60,48,0.10)' : 'rgba(255,248,236,0.10)');
            grad.addColorStop(1, dark ? 'rgba(70,60,48,0)' : 'rgba(255,248,236,0)');
            g.save(); g.beginPath(); g.rect(x + i * t + 0.6, y + j * t + 0.6, t - 1.2, t - 1.2); g.clip();
            g.fillStyle = grad; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); g.restore();
          }
        }
      }
      // Stains across the joints: water marks and trodden dirt.
      for (let i = 0; i < (v === 3 ? 5 : 2); i++) {
        const cx = x + rng() * S, cy = y + rng() * S, r = S * (0.1 + rng() * 0.25);
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, `rgba(58,50,42,${0.07 + rng() * 0.07})`);
        grad.addColorStop(1, 'rgba(58,50,42,0)');
        g.save(); g.beginPath(); g.rect(x, y, S, S); g.clip();
        g.fillStyle = grad; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); g.restore();
      }
      speckle(g, x, y, S, S, rng, 0.06, 500);
      streetWear(g, x, y, S, S, rng, v === 1 || v === 3 ? 1 : 0, false);
      return;
    }
    // Joints a mid grey (ISSUES B95; the old #9a9083 vanished a few metres off), a pale bevel line along
    // each tile's top and left so that one grey line survives the mipmaps; one tile in eight a shade darker.
    g.fillStyle = '#7a746b';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, RELIEF.joint);
    const n = 2, t = S / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const tone = 176 + rng() * 16 - (v === 2 ? 8 : 0) - (rng() < 0.125 ? 10 : 0);
        g.fillStyle = `rgb(${(tone + 6) | 0},${(tone - 1) | 0},${(tone - 14) | 0})`;
        g.fillRect(x + i * t + 1.5, y + j * t + 1.5, t - 3, t - 3);
        relief(x + i * t + 1.5, y + j * t + 1.5, t - 3, t - 3, RELIEF.ground - 0.02 * rng());
        g.fillStyle = 'rgba(255,255,255,0.22)';
        g.fillRect(x + i * t + 1.5, y + j * t + 1.5, t - 3, 1);
        g.fillRect(x + i * t + 1.5, y + j * t + 1.5, 1, t - 3);
        for (let k = 0; k < 60; k++) {
          g.fillStyle = rng() < 0.5 ? 'rgba(60,50,40,0.22)' : 'rgba(255,250,240,0.25)';
          g.fillRect(x + i * t + 2 + rng() * (t - 5), y + j * t + 2 + rng() * (t - 5), 1.5, 1.5);
        }
      }
    }
    if (v === 3) {
      // Old stains where the crowds stop.
      for (let i = 0; i < 3; i++) {
        g.fillStyle = `rgba(60,52,44,${0.06 + rng() * 0.04})`;
        g.beginPath();
        g.arc(x + rng() * S, y + rng() * S, 3 + rng() * 8, 0, Math.PI * 2);
        g.fill();
      }
    }
    speckle(g, x, y, S, S, rng, 0.08, 300);
    streetWear(g, x, y, S, S, rng, v === 1 || v === 3 ? 1 : 0, false);
  },
} satisfies Record<number, Painter>);

// 老巷 paving (悬桥巷 2017, 醋库巷 and 滚绣坊 2017-19, 百度全景): small granite setts (小方石), 10 cm
// rows across the lane, each stone 9-17 cm long, joints broken from row to row; mid greys, a few
// darker or warmer stones, moss in the joints where it is damp. The rows stack along u and each
// runs the tile's height, so with u along the lane they lie across it. One stone in every row
// straddles the tile's top and bottom edges and is the same in every variant, so tiles meet
// without a joint line down the lane. Turned a quarter (u across the lane), the same tile gives
// the rows laid along the lane at its edges (醋库巷).
Object.assign(PAINTERS, {
  [Row.Setts]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    g.fillStyle = v === 3 ? '#50534a' : '#55564f';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, 0.84);
    const rows = 12, rw = S / rows, J = 1.25;
    const shade = (r: Rng, dark: number) => {
      const odd = r();
      const tone = odd < 0.05 ? 104 + r() * 14 : 134 + r() * 30 - dark;
      const warm = odd > 0.92 ? 8 : 0;
      return `rgb(${(tone + warm) | 0},${(tone + warm / 2) | 0},${(tone - 2 - warm / 2) | 0})`;
    };
    // Worn round on top: lighter at one end, darker at the other.
    const stone = (cx: number, s0: number, s1: number, fill: string) => {
      g.fillStyle = fill;
      g.fillRect(cx + J, y + s0 + J, rw - 2 * J, s1 - s0 - 2 * J);
      // Worn round: highest down the middle, falling away to the joints.
      reliefGradient(cx + J, y + s0 + J, rw - 2 * J, s1 - s0 - 2 * J, [[0, 0.88], [0.5, RELIEF.ground], [1, 0.88]]);
      reliefGradient(cx + J, y + s0 + J, rw - 2 * J, 3, [[0, 0.88], [1, RELIEF.ground]], true);
      reliefGradient(cx + J, y + s1 - J - 3, rw - 2 * J, 3, [[0, RELIEF.ground], [1, 0.88]], true);
      g.fillStyle = 'rgba(255,255,250,0.09)';
      g.fillRect(cx + J, y + s0 + J, rw - 2 * J, 3);
      g.fillStyle = 'rgba(20,20,18,0.10)';
      g.fillRect(cx + J, y + s1 - J - 3, rw - 2 * J, 3);
    };
    const edge = mulberry32(977);
    for (let c = 0; c < rows; c++) {
      const cx = x + c * rw;
      const L = 20 + edge() * 16, a = L * (0.15 + edge() * 0.7), fill = shade(edge, 0);
      stone(cx, S - a, S - a + L, fill);
      stone(cx, -a, L - a, fill);
      let at = L - a;
      while (at < S - a) {
        const next = at + 20 + rng() * 16;
        const e = S - a - next < 12 ? S - a : next;
        stone(cx, at, e, shade(rng, v === 2 ? 8 : 0));
        at = e;
      }
    }
    if (v === 3) {
      // Moss in the joints.
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(66,88,52,${0.15 + rng() * 0.2})`;
        const c = 1 + Math.floor(rng() * (rows - 1));
        g.fillRect(x + c * rw - 1.5, y + 10 + rng() * (S - 60), 3, 8 + rng() * 30);
      }
    }
    speckle(g, x, y, S, S, rng, 0.12, 900);
    streetWear(g, x, y, S, S, rng, 0);
  },
} satisfies Record<number, Painter>);

// ---------- brick lanes (ISSUES R61; 百度全景 looking down the lanes, 2014-22) ----------
//
// Most of the old town's lanes are paved in grey concrete pavers about 20 x 10 cm, wall to wall: in rows
// across the lane each half a brick on from the last (大王家巷, 官库巷), in herringbone (定慧寺巷), now and then in
// rows along it, or old ones worn round, sunk and patched (敬文里, 河沿街, 骆驼桥浜). Never a smooth sheet: every
// brick a shade off its neighbours, their edges worn round and dirty, the joints dark with grit, here a brick
// sunk and darker, there one cracked or chipped, a patch of newer ones, a damp or oily stain.
// Worked out per pixel: a layout puts each pixel in its brick (an id, where in the brick, its size); a brick that
// crosses the tile's edge is drawn the same in every variant (its look from its place in the tile alone), so the
// variants, which the shader picks tile by tile, meet without a seam; the bricks inside differ from variant to
// variant, which keeps the repeat from showing.

interface Brick {
  /** Which brick: the same for the same brick seen from either side of the tile's edge. */
  id: number;
  /** Where in the brick (px from its corner) and its size (px). */
  lx: number; ly: number; w: number; h: number;
  /** It crosses the tile's edge. */
  fixed: boolean;
}
type BrickLayout = (px: number, py: number, out: Brick) => void;
/** A brick's along-the-lane (u, px) and across (v, py) size: 10 x 20 cm at 256 px to 1.2 m. */
const BRICK_A = S / 12, BRICK_B = S / 6;

/** A 0..1 hash of three integers. */
function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Rows across the lane (the brick's long side across), each half a brick on from the last. */
const bondAcross: BrickLayout = (px, py, o) => {
  const r = Math.floor(px / BRICK_A), off = r % 2 ? BRICK_B / 2 : 0;
  const c = Math.floor((py + off) / BRICK_B);
  o.lx = px - r * BRICK_A; o.w = BRICK_A;
  o.ly = py + off - c * BRICK_B; o.h = BRICK_B;
  o.fixed = c * BRICK_B - off < 0 || (c + 1) * BRICK_B - off > S;
  o.id = r * 8 + (((c % 6) + 6) % 6);
};
/** Rows along the lane (the long side along it), each half a brick on from the last. */
const bondAlong: BrickLayout = (px, py, o) => {
  const r = Math.floor(py / BRICK_A), off = r % 2 ? BRICK_B / 2 : 0;
  const c = Math.floor((px + off) / BRICK_B);
  o.lx = px + off - c * BRICK_B; o.w = BRICK_B;
  o.ly = py - r * BRICK_A; o.h = BRICK_A;
  o.fixed = c * BRICK_B - off < 0 || (c + 1) * BRICK_B - off > S;
  o.id = r * 8 + (((c % 6) + 6) % 6);
};
/**
 * 人字纹, the zigzag running along the lane (定慧寺巷, 2019): in the pavers' own frame (turned 45° to the lane, a
 * unit a paver's width) a staircase of lying and standing pavers, repeating every (1, 1) and (2, -2) units: 32 px
 * along the lane and 64 across it, so the tile holds whole repeats and meets itself.
 */
const HB_W = 16 * Math.SQRT2;
const herringboneLayout: BrickLayout = (px, py, o) => {
  const k2 = Math.SQRT2 * HB_W;
  const bx = (px + 0.5 + py + 0.5) / k2, by = (px + 0.5 - py - 0.5) / k2;
  // The cell, moved back by whole repeats along (2, -2) into the strip of diagonals d = -2..1.
  const dd = Math.floor(bx) - Math.floor(by), strip = Math.floor((dd + 2) / 4);
  const fx = bx - 2 * strip, fy = by + 2 * strip, cx = Math.floor(fx), cy = Math.floor(fy), d = dd - 4 * strip;
  // Lying pavers cover cells (k, k) and (k + 1, k) (d 0, 1); standing ones (k, k + 1) and (k, k + 2) (d -1, -2).
  const lying = d >= 0, k = lying ? cy : cx;
  const x0 = lying ? (d === 0 ? cx : cx - 1) : k, y0 = lying ? cy : k + 1;
  const [ax, ay] = lying ? [2, 1] : [1, 2];
  o.lx = (fx - x0) * HB_W; o.ly = (fy - y0) * HB_W; o.w = ax * HB_W; o.h = ay * HB_W;
  // Its corners back in the tile's pixels: inside it, or across its edge.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [ux, uy] of [[0, 0], [ax, 0], [0, ay], [ax, ay]]) {
    const qx = x0 + ux + 2 * strip, qy = y0 + uy - 2 * strip;
    const X = ((qx + qy) * k2) / 2 - 0.5, Y = ((qx - qy) * k2) / 2 - 0.5;
    minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y);
  }
  o.fixed = minX < 0 || maxX > S || minY < 0 || maxY > S;
  o.id = ((lying ? 0 : 1) * 8 + (((k % 8) + 8) % 8)) * 4 + (((strip % 4) + 4) % 4);
};

interface BrickStyle {
  /** Joint width either side (px) and its wobble from brick to brick; corners' radius. */
  joint: number; wobble: number; round: number;
  /** Mean tone and spread; share of bricks sunk, cracked, chipped. */
  tone: number; spread: number; sunk: number; cracked: number; chipped: number;
  /** Joint colour (grit), and the share of joints with moss. */
  grit: [number, number, number]; moss: number;
}
const NEW_BRICKS: BrickStyle = { joint: 1.1, wobble: 0.3, round: 3, tone: 128, spread: 8, sunk: 0.04, cracked: 0.03, chipped: 0.04, grit: [66, 63, 58], moss: 0 };
const OLD_BRICKS: BrickStyle = { joint: 2.0, wobble: 1.8, round: 6, tone: 120, spread: 11, sunk: 0.16, cracked: 0.1, chipped: 0.12, grit: [56, 53, 46], moss: 0.18 };

function pavers(g: Ctx, x: number, y: number, v: number, rng: Rng, layout: BrickLayout, st: BrickStyle): void {
  const img = g.createImageData(S, S), px4 = img.data;
  const rel = reliefCtx ? g.createImageData(S, S) : null, rel4 = rel?.data;
  // A patch of newer bricks inside variants 1 and 3, clear of the tile's edges; in the old lanes, in variant 3, a brick
  // or two of red instead (敬文里).
  const red = st === OLD_BRICKS && v === 3;
  const patch = v === 1 || v === 3 ? { x: 50 + rng() * (S - 150), y: 50 + rng() * (S - 150), w: red ? 16 + rng() * 14 : 40 + rng() * 50, h: red ? 20 + rng() * 26 : 40 + rng() * 50, red } : null;
  const b: Brick = { id: 0, lx: 0, ly: 0, w: 0, h: 0, fixed: false };
  const cracks: { x: number; y: number; w: number; h: number; id: number }[] = [];
  const seenCrack = new Set<number>();
  /** Each brick's random draws, by brick and variant key. Cracks only where the bricks lie square to the tile. */
  const drawn = new Map<number, number[]>(), square = layout !== herringboneLayout;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      layout(px, py, b);
      const key = b.fixed ? 0 : v + 1, bk = b.id * 8 + key;
      let draws = drawn.get(bk);
      if (!draws) drawn.set(bk, (draws = Array.from({ length: 15 }, (_, salt) => hash3(b.id, key, salt))));
      const h = (salt: number) => draws![salt];
      // The brick's own outline: each side in or out a little (the old ones a lot), the corners worn round.
      const jl = st.joint + (h(11) - 0.5) * st.wobble, jr = st.joint + (h(12) - 0.5) * st.wobble;
      const jt = st.joint + (h(13) - 0.5) * st.wobble, jb = st.joint + (h(14) - 0.5) * st.wobble;
      const ex = Math.min(b.lx - jl, b.w - b.lx - jr), ey = Math.min(b.ly - jt, b.h - b.ly - jb);
      const chip = h(5) < st.chipped ? Math.floor(h(6) * 4) : -1;
      const corner = (b.lx < b.w / 2 ? 0 : 1) + (b.ly < b.h / 2 ? 0 : 2);
      const R = st.round + (chip === corner ? 5 + h(7) * 4 : 0);
      const e = ex < R && ey < R ? R - Math.hypot(R - ex, R - ey) : Math.min(ex, ey);
      const i = (py * S + px) * 4;
      let r: number, gg: number, bl: number, k: number;
      if (e < 0) {
        // The joint: dark grit, here and there sand, in the old lanes moss.
        const sand = hash3(px >> 2, py >> 2, 7) < 0.12 ? 18 : 0;
        const mossy = st.moss && hash3(px >> 3, py >> 3, v + 3) < st.moss;
        [r, gg, bl] = mossy ? [62, 76, 48] : [st.grit[0] + sand, st.grit[1] + sand, st.grit[2] + sand * 0.7];
        k = RELIEF.joint;
      } else {
        const inPatch = patch && !b.fixed && px > patch.x && px < patch.x + patch.w && py > patch.y && py < patch.y + patch.h;
        const odd = h(1);
        let t = st.tone + (h(2) - 0.5) * 2 * st.spread;
        if (odd < 0.05) t -= 12 + h(3) * 10; else if (odd > 0.97) t += 10;
        const sunk = h(4) < st.sunk;
        if (sunk) t -= 12;
        // Worn round: the face falls away into the joint, darker with the dirt in it.
        if (e < 3) t -= (1 - e / 3) * (st === OLD_BRICKS ? 22 : 15);
        // Mottled: a few pixels' grain in the concrete.
        t += (hash3(px, py, 31) - 0.5) * 7 + (hash3(px >> 2, py >> 2, 32) - 0.5) * 6;
        if (chip === corner && e < R) t -= 8;
        const warm = h(8) < 0.18 ? 4 : h(8) > 0.88 ? -3 : 0;
        if (inPatch && patch!.red) [r, gg, bl] = [t + 18, t - 22, t - 30];
        else if (inPatch) { t = 140 + (h(2) - 0.5) * 8 + (e < 2 ? -8 : 0); [r, gg, bl] = [t, t, t + 1]; }
        else [r, gg, bl] = [t + 2 + warm, t + 1, t - 2 - warm];
        k = RELIEF.ground - (sunk ? 0.025 : 0) - (e < 3 ? (1 - e / 3) * (RELIEF.ground - RELIEF.joint) * 0.6 : 0);
        if (square && h(9) < st.cracked && !b.fixed && !seenCrack.has(bk)) {
          seenCrack.add(bk);
          cracks.push({ x: px - b.lx, y: py - b.ly, w: b.w, h: b.h, id: b.id });
        }
      }
      px4[i] = Math.max(0, Math.min(255, r)); px4[i + 1] = Math.max(0, Math.min(255, gg)); px4[i + 2] = Math.max(0, Math.min(255, bl)); px4[i + 3] = 255;
      if (rel4) { rel4[i] = rel4[i + 1] = rel4[i + 2] = Math.round(255 * k); rel4[i + 3] = 255; }
    }
  }
  g.putImageData(img, x, y);
  if (rel && reliefCtx) {
    // (putImageData ignores the relief canvas's half scale: drawn through a canvas instead.)
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = S;
    tmp.getContext('2d')!.putImageData(rel, 0, 0);
    reliefCtx.drawImage(tmp, x, y);
  }
  // Cracks across a brick, from edge to edge with a kink (the bricks inside the tile).
  g.strokeStyle = 'rgba(40,38,34,0.55)';
  g.lineWidth = 0.8;
  for (const c of cracks) {
    const across = c.w < c.h;
    g.beginPath();
    if (across) {
      const ya = y + c.y + c.h * (0.3 + hash3(c.id, v, 1) * 0.4);
      g.moveTo(x + c.x + 1, ya);
      g.lineTo(x + c.x + c.w * 0.5, ya + (hash3(c.id, v, 2) - 0.5) * 6);
      g.lineTo(x + c.x + c.w - 1, ya + (hash3(c.id, v, 3) - 0.5) * 8);
    } else {
      const xa = x + c.x + c.w * (0.3 + hash3(c.id, v, 1) * 0.4);
      g.moveTo(xa, y + c.y + 1);
      g.lineTo(xa + (hash3(c.id, v, 2) - 0.5) * 6, y + c.y + c.h * 0.5);
      g.lineTo(xa + (hash3(c.id, v, 3) - 0.5) * 8, y + c.y + c.h - 1);
    }
    g.stroke();
  }
  // Stains, clear of the tile's edges: damp patches (variant 1), oil where cars stand (3), and in the old lanes
  // the dark of the damp in the lows (all but 0).
  const stains = v === 3 ? 8 : v === 1 ? 4 : st === OLD_BRICKS && v ? 3 : 0;
  for (let n = 0; n < stains; n++) {
    const sx = x + 24 + rng() * (S - 48), sy = y + 24 + rng() * (S - 48), rx = 6 + rng() * (v === 3 ? 16 : 22), ry = 4 + rng() * 10;
    const grad = g.createRadialGradient(sx, sy, 0, sx, sy, Math.max(rx, ry));
    grad.addColorStop(0, `rgba(${v === 3 ? '34,32,30' : '52,54,50'},${0.12 + rng() * 0.12})`);
    grad.addColorStop(1, 'rgba(40,40,38,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(sx, sy, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  speckle(g, x, y, S, S, rng, 0.1, 700);
  streetWear(g, x, y, S, S, rng, v === 2 ? 5 : 1);
}

Object.assign(PAINTERS, {
  [Row.Herringbone]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => pavers(g, x, y, v, rng, herringboneLayout, NEW_BRICKS),
  [Row.BrickBond]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => pavers(g, x, y, v, rng, bondAcross, NEW_BRICKS),
  [Row.BrickAlong]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => pavers(g, x, y, v, rng, bondAlong, NEW_BRICKS),
  [Row.BrickOld]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => pavers(g, x, y, v, rng, bondAcross, OLD_BRICKS),
  [Row.Cobbles]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => cobbles(g, x, y, v, rng),
  [Row.SlabBand]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => slabBand(g, x, y, v, rng),
} satisfies Record<number, Painter>);

/**
 * 弹石 (平江路, 全景 2015-07, 2017-05): river cobbles a hand across, grey with a few brown and near-black, packed in dark
 * mortar, worn round and smooth on top, a little lighter where the feet go. The tile is 1.2 m; the stones lie on a
 * jittered grid and wrap round its edges, so the tiles join without a seam.
 */
function cobbles(g: Ctx, x: number, y: number, v: number, rng: Rng): void {
  g.fillStyle = v === 3 ? '#2c2d29' : '#302f2b';
  g.fillRect(x, y, S, S);
  relief(x, y, S, S, 0.86);
  const N = 11, cell = S / N, place = mulberry32(331 + v);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = (i + 0.5 + (place() - 0.5) * 0.45 + (j % 2) * 0.5) * cell, cy = (j + 0.5 + (place() - 0.5) * 0.4) * cell;
    const rx = cell * (0.4 + place() * 0.13), ry = cell * (0.36 + place() * 0.12), a = place() * Math.PI;
    const odd = place(), t = odd < 0.08 ? 66 + place() * 14 : odd > 0.93 ? 98 : 84 + place() * 30 + (v === 2 ? -8 : 0);
    const warm = odd > 0.93 ? 14 : odd < 0.08 ? 0 : place() * 6;
    for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
      const px = x + cx + ox, py = y + cy + oy;
      if (px + rx < x || px - rx > x + S || py + ry < y || py - ry > y + S) continue;
      g.fillStyle = `rgb(${(t + warm) | 0},${(t + warm * 0.6) | 0},${(t - 3) | 0})`;
      g.beginPath(); g.ellipse(px, py, rx, ry, a, 0, Math.PI * 2); g.fill();
      // Polished on top, darker at the foot of each stone.
      g.fillStyle = 'rgba(255,255,248,0.10)';
      g.beginPath(); g.ellipse(px - rx * 0.2, py - ry * 0.25, rx * 0.55, ry * 0.45, a, 0, Math.PI * 2); g.fill();
      reliefPath((r) => r.ellipse(px, py, rx, ry, a, 0, Math.PI * 2), 0.91);
      reliefPath((r) => r.ellipse(px, py, rx * 0.62, ry * 0.6, a, 0, Math.PI * 2), RELIEF.ground);
    }
  }
  speckle(g, x, y, S, S, rng, 0.08, 700);
}

/**
 * The slabs down 平江路's middle (全景 2015-07 新桥): two rows of long blue-grey granite slabs along the street (the tile
 * is 2.4 m along and spans the band's width across, `pavedStreets.ts`), a joint in each row, staggered; polished pale
 * down the middle by the feet, an old crack or a mended corner here and there.
 */
function slabBand(g: Ctx, x: number, y: number, v: number, rng: Rng): void {
  g.fillStyle = '#34373a';
  g.fillRect(x, y, S, S);
  relief(x, y, S, S, RELIEF.joint);
  const J = 3.5, half = S / 2;
  // One joint a row in each 2.4 m (no joint at the tile's ends: the slab runs on into the next), staggered.
  const cuts = [[0.22 + v * 0.12], [0.68 + v * 0.06]];
  for (let r = 0; r < 2; r++) {
    const y0 = y + r * half;
    const edges = [0, ...cuts[r].map((c) => c * S), S];
    for (let k = 0; k + 1 < edges.length; k++) {
      const x0 = x + edges[k] + (k ? J / 2 : 0), x1 = x + edges[k + 1] - (k + 2 < edges.length ? J / 2 : 0);
      const tone = 92 + rng() * 26;
      g.fillStyle = `rgb(${(tone - 6) | 0},${(tone + 1) | 0},${(tone + 7) | 0})`;
      g.fillRect(x0, y0 + J, x1 - x0, half - 2 * J);
      relief(x0, y0 + J, x1 - x0, half - 2 * J, RELIEF.ground - 0.015 * rng());
      // Worn smooth and pale along the middle of each row.
      const worn = g.createLinearGradient(0, y0, 0, y0 + half);
      worn.addColorStop(0, 'rgba(255,255,255,0)');
      worn.addColorStop(0.5, `rgba(255,255,255,${0.07 + rng() * 0.06})`);
      worn.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = worn;
      g.fillRect(x0, y0 + J, x1 - x0, half - 2 * J);
      if (rng() < 0.4) {
        g.strokeStyle = 'rgba(28,30,32,0.4)';
        g.lineWidth = 1.5;
        g.beginPath();
        const cx = x0 + 10 + rng() * (x1 - x0 - 20);
        g.moveTo(cx, y0 + J + 2);
        g.lineTo(cx + (rng() - 0.5) * 24, y0 + half - J - 2);
        g.stroke();
      }
    }
  }
  speckle(g, x, y, S, S, rng, 0.1, 900);
}

// ---------- the landmarks drawn each in its own way (ISSUES B60) ----------

/** Light stone cladding in 1 m panels (苏州图书馆, Commons 2015 and 百度全景 2022-09): joints, a little weathering. */
function stonePanels(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, pw = 64, ph = 51): void {
  g.fillStyle = '#d9d6ce';
  g.fillRect(x, y, w, h);
  for (let r = 0; r * ph < h; r++) for (let c = 0; c * pw < w; c++) {
    const k = 0.96 + rng() * 0.06;
    g.fillStyle = `rgba(${Math.round(217 * k)},${Math.round(214 * k)},${Math.round(206 * k)},1)`;
    g.fillRect(x + c * pw + 1, y + r * ph + 1, pw - 2, ph - 2);
  }
  g.fillStyle = 'rgba(110,104,94,0.35)';
  for (let c = 0; c * pw <= w; c++) { g.fillRect(x + c * pw - 1, y, 2, h); relief(x + c * pw - 1, y, 2, h, 0.76); }
  for (let r = 0; r * ph <= h; r++) { g.fillRect(x, y + r * ph - 1, w, 2); relief(x, y + r * ph - 1, w, 2, 0.76); }
  speckle(g, x, y, w, h, rng, 0.05, 500);
}

/** Old brick laid in courses, the mortar lighter: grey (东吴大学's walls) or dark (the stadium's base). */
function brickWall(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, base: [number, number, number], mortar: string): void {
  g.fillStyle = mortar;
  g.fillRect(x, y, w, h);
  relief(x, y, w, h, 0.76);
  const bh = 7, bw = 22;
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = -off; bx < w; bx += bw) {
      const k = 0.88 + rng() * 0.2;
      g.fillStyle = `rgb(${Math.round(base[0] * k)},${Math.round(base[1] * k)},${Math.round(base[2] * k)})`;
      g.fillRect(x + bx + 1, y + row * bh + 1, bw - 2, bh - 1.5);
      relief(x + bx + 1, y + row * bh + 1, bw - 2, bh - 1.5, RELIEF.wall);
    }
  }
  speckle(g, x, y, w, h, rng, 0.08, 300);
}

/** A church's tall window: round-headed (or pointed, a lancet) in a surround of `frame`, coloured glass in lead cames. */
function churchWindow(g: Ctx, x: number, y: number, w: number, h: number, pointed: boolean, frame: string, rng: Rng, sash = false): void {
  const r = w / 2, cx = x + r, spring = y + (pointed ? w * 0.8 : r);
  const shape = (pad: number, c: Ctx = g) => {
    c.beginPath();
    c.moveTo(x - pad, y + h);
    c.lineTo(x - pad, spring);
    if (pointed) {
      c.quadraticCurveTo(x - pad, y - pad * 0.5 + w * 0.15, cx, y - pad);
      c.quadraticCurveTo(x + w + pad, y - pad * 0.5 + w * 0.15, x + w + pad, spring);
    } else c.arc(cx, spring, r + pad, Math.PI, 0);
    c.lineTo(x + w + pad, y + h);
    c.closePath();
  };
  g.fillStyle = frame;
  shape(8);
  g.fill();
  reliefPath((c) => shape(8, c), RELIEF.trim);
  reliefPath((c) => shape(0, c), RELIEF.glass);
  if (sash) {
    glassPane(g, x, y, w, h);
    g.fillStyle = frame;
    shape(0); g.globalAlpha = 0; g.fill(); g.globalAlpha = 1;
    g.save(); shape(0); g.clip();
    glassPane(g, x, y, w, h);
    g.fillStyle = '#efe9dd';
    g.fillRect(cx - 2, y, 4, h);
    for (let k = 1; k < 4; k++) g.fillRect(x, y + (h * k) / 4, w, 3);
    g.restore();
  } else {
    g.save(); shape(0); g.clip();
    // Seen from the street by day the glass reads dark, the colours only a tint (百度全景 宫巷, 十梓街).
    g.fillStyle = '#2c3036';
    g.fillRect(x, y, w, h);
    const cols = ['#4a6a90', '#8a4a44', '#9c8448', '#4a7058', '#6a5a80'];
    for (let yy = y; yy < y + h; yy += 12) for (let xx = x; xx < x + w; xx += 12) {
      g.fillStyle = cols[Math.floor(rng() * cols.length)];
      g.globalAlpha = 0.18 + rng() * 0.2;
      g.fillRect(xx, yy, 12, 12);
    }
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(20,20,20,0.7)';
    g.lineWidth = 1.5;
    for (let yy = y; yy < y + h; yy += 12) { g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke(); }
    for (let xx = x; xx < x + w; xx += 12) { g.beginPath(); g.moveTo(xx, y); g.lineTo(xx, y + h); g.stroke(); }
    g.restore();
  }
  lightUp(x, y + h * 0.2, w, h * 0.8, 'window');
}

/** A round-headed opening ringed in red brick with a white keystone: dark inside (an arcade) or a white-framed sash. */
function brickArch(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, open: boolean): void {
  const r = w / 2, cx = x + r, spring = y + r;
  const shape = (pad: number, c: Ctx = g) => {
    c.beginPath();
    c.moveTo(x - pad, y + h);
    c.lineTo(x - pad, spring);
    c.arc(cx, spring, r + pad, Math.PI, 0);
    c.lineTo(x + w + pad, y + h);
    c.closePath();
  };
  // The red-brick ring (voussoirs) and jambs.
  g.fillStyle = '#8b3f2f';
  shape(9);
  g.fill();
  reliefPath((c) => shape(9, c), RELIEF.trim);
  reliefPath((c) => shape(0, c), open ? 0.2 : RELIEF.glass);
  g.strokeStyle = 'rgba(40,20,15,0.35)';
  g.lineWidth = 1;
  for (let a = Math.PI; a <= 2 * Math.PI + 0.01; a += Math.PI / 9) {
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r, spring + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r + 9), spring + Math.sin(a) * (r + 9)); g.stroke();
  }
  if (open) {
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#2c2b29');
    grad.addColorStop(1, '#4a4743');
    g.fillStyle = grad;
    shape(0);
    g.fill();
    // The wall at the back of the veranda: a door and a window, faintly lit.
    g.fillStyle = 'rgba(120,96,70,0.5)';
    g.fillRect(cx - w * 0.18, y + h * 0.42, w * 0.36, h * 0.58);
    lightUp(cx - w * 0.18, y + h * 0.42, w * 0.36, h * 0.3, 'window');
  } else {
    g.fillStyle = '#f0ede6';
    shape(0);
    g.fill();
    g.save();
    shape(-6);
    g.clip();
    glassPane(g, x, y, w, h, ['#7f97a3', '#3f5560', '#283842']);
    g.restore();
    g.fillStyle = '#f0ede6';
    g.fillRect(cx - 2, y + 6, 4, h - 6);
    for (let k = 1; k < 4; k++) g.fillRect(x + 4, spring + ((h - r) * k) / 4, w - 8, 3);
  }
  // Keystone and imposts.
  g.fillStyle = '#e9e5dc';
  g.fillRect(cx - 7, y - 10, 14, 16);
  g.fillRect(x - 12, spring - 3, 12, 7);
  g.fillRect(x + w, spring - 3, 12, 7);
  speckle(g, x - 10, y - 10, w + 20, h + 10, rng, 0.06, 120);
}

Object.assign(PAINTERS, {
  // 苏州图书馆 (2001): the ground floor is glass between stone piers, the entrance hall lit behind (books on its
  // shelves), a plain stone base; granite steps run up to it (modelled).
  [Row.CivicStoneGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    stonePanels(g, x, y, S, S, rng);
    if (v === 0 || v === 3) {
      interior(g, x + 10, y + 50, S - 20, S - 66, rng, false);
      glassPane(g, x + 10, y + 50, S - 20, S - 66, ['rgba(150,170,180,0.55)', 'rgba(70,90,100,0.45)', 'rgba(40,52,60,0.5)']);
      g.fillStyle = '#3a3f45';
      for (const mx of [10, 70, 128, 186, S - 16]) g.fillRect(x + mx, y + 50, 6, S - 66);
      g.fillRect(x + 10, y + 118, S - 20, 5);
      if (v === 3) { g.fillStyle = '#c9c4b6'; g.fillRect(x + 122, y + 150, 3, 30); g.fillRect(x + 133, y + 150, 3, 30); }
    } else if (v === 1) {
      greyWindow(g, x + 64, y + 70, 128, 110, 3, rng);
    }
    g.fillStyle = '#b9b6ae';
    g.fillRect(x, y + S - 16, S, 16);
  },
  [Row.CivicStoneUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    stonePanels(g, x, y, S, S, rng);
    if (v === 0 || v === 3) greyWindow(g, x + 62, y + 60, 132, 118, 3, rng);
    else if (v === 1) greyWindow(g, x + 104, y + 34, 48, 186, 1, rng);
    // The floor line: a shadowed joint.
    g.fillStyle = 'rgba(80,76,70,0.4)';
    g.fillRect(x, y + S - 4, S, 4);
  },
  // Whitewashed public buildings under grey tiled roofs (the library's wings, 吴宫泛太平洋, 十中; 百度全景 2017-22):
  // grey aluminium windows, a grey band at each floor, a grey brick plinth; now and then a lattice window or a door.
  [Row.CivicWhiteGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    plaster(g, x, y, S, S, rng, 0.25);
    g.fillStyle = '#5d6166';
    g.fillRect(x, y, S, 8);
    plinth(g, x, y + S - 36, S, 36, rng);
    if (v === 0) greyWindow(g, x + 58, y + 62, 140, 112, 2, rng);
    else if (v === 1) {
      g.fillStyle = '#4a4f55';
      g.fillRect(x + 76, y + 70, 104, S - 106);
      glassPane(g, x + 82, y + 76, 92, S - 112, ['#879fac', '#455b67', '#2b3a43']);
      g.fillStyle = '#4a4f55';
      g.fillRect(x + 126, y + 76, 4, S - 112);
      // A little grey tiled hood over the door.
      g.fillStyle = '#3c4046';
      g.fillRect(x + 64, y + 56, 128, 12);
    } else if (v === 2) greyWindow(g, x + 34, y + 70, 188, 100, 3, rng);
    else downpipe(g, x + 200, y, S - 36);
  },
  [Row.CivicWhiteUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    plaster(g, x, y, S, S, rng, 0.25);
    g.fillStyle = '#5d6166';
    g.fillRect(x, y, S, 7);
    if (v === 0 || v === 2) greyWindow(g, x + 58, y + 56, 140, 120, v === 2 ? 3 : 2, rng);
    else if (v === 1) latticeWindow(g, x + 64, y + 60, 128, 110, rng, 'grid');
    else downpipe(g, x + 200, y, S);
  },
  // 东吴大学 (林堂 1903, 百度全景 2016 and Commons): grey brick, red-brick arches and string courses, white keystones,
  // the arcaded verandas (外廊) of the main front, arched sash windows elsewhere, a granite base course.
  [Row.ColonialGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    brickWall(g, x, y, S, S, rng, [112, 108, 102], '#8d8a84');
    if (v === 3) {
      // A pilaster of red brick.
      brickWall(g, x + 108, y, 40, S, rng, [140, 64, 48], '#6d3a2e');
    } else brickArch(g, x + 58, y + 40, 140, S - 66, rng, v !== 2);
    g.fillStyle = '#9c3f2d';
    g.fillRect(x, y, S, 10);
    g.fillStyle = '#b4b0a6';
    g.fillRect(x, y + S - 22, S, 22);
    speckle(g, x, y + S - 22, S, 22, rng, 0.12, 120);
  },
  [Row.ColonialUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    brickWall(g, x, y, S, S, rng, [112, 108, 102], '#8d8a84');
    if (v === 3) brickWall(g, x + 108, y, 40, S, rng, [140, 64, 48], '#6d3a2e');
    else {
      brickArch(g, x + 62, y + 36, 132, S - 54, rng, v !== 2);
      if (v !== 2) {
        // The veranda's balustrade across the arch.
        g.fillStyle = '#e4e0d6';
        g.fillRect(x + 56, y + S - 70, 144, 10);
        for (let k = 0; k < 9; k++) g.fillRect(x + 62 + k * 16, y + S - 60, 7, 42);
        g.fillRect(x + 56, y + S - 20, 144, 6);
      }
    }
    g.fillStyle = '#9c3f2d';
    g.fillRect(x, y, S, 10);
  },
  // 吴宫泛太平洋's podium on 新市路 (百度全景 2017-05): big rough-cut granite blocks, warm grey-brown, in courses of
  // about 50 cm; now and then a deep window in a smooth granite surround, a black lozenge grille in it.
  [Row.Ashlar]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    g.fillStyle = '#7d6f62';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, 0.7);
    const ch = 42;
    for (let r = 0; r * ch < S; r++) {
      let bx = -rng() * 60;
      while (bx < S) {
        const bw = 70 + rng() * 80, k = 0.86 + rng() * 0.22;
        g.fillStyle = `rgb(${Math.round(168 * k)},${Math.round(148 * k)},${Math.round(126 * k)})`;
        g.fillRect(x + bx + 2, y + r * ch + 2, bw - 4, ch - 4);
        // Rock-faced: each block stands out its own distance.
        relief(x + bx + 2, y + r * ch + 2, bw - 4, ch - 4, 0.8 + rng() * 0.12);
        // The rough face: lighter knobs and darker pits.
        for (let i = 0; i < 26; i++) {
          g.fillStyle = rng() < 0.5 ? 'rgba(255,245,230,0.12)' : 'rgba(40,30,20,0.14)';
          g.fillRect(x + bx + 4 + rng() * (bw - 10), y + r * ch + 4 + rng() * (ch - 10), 3 + rng() * 6, 2 + rng() * 4);
        }
        bx += bw;
      }
    }
    if (v === 1) {
      g.fillStyle = '#c9bba8';
      g.fillRect(x + 72, y + 54, 112, 150);
      g.fillStyle = '#1f2022';
      g.fillRect(x + 88, y + 70, 80, 118);
      g.strokeStyle = '#3a3c3f';
      g.lineWidth = 2;
      for (let k = -6; k < 12; k++) {
        g.beginPath(); g.moveTo(x + 88 + k * 14, y + 70); g.lineTo(x + 88 + k * 14 + 118, y + 188); g.stroke();
        g.beginPath(); g.moveTo(x + 88 + k * 14, y + 188); g.lineTo(x + 88 + k * 14 + 118, y + 70); g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(x + 88, y + 70, 80, 10);
    }
  },
  // 苏州市体育场's stands from 环体路 (百度全景 2019-04): the ground floor dark grey brick with glass shopfronts and
  // offices, a red band over them, the floor above white with a few small and slit windows.
  [Row.StandGround]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    brickWall(g, x, y, S, S, rng, [66, 68, 72], '#55575b');
    if (v === 0 || v === 1) {
      interior(g, x + 22, y + 60, S - 44, S - 84, rng, true);
      glassPane(g, x + 22, y + 60, S - 44, S - 84, ['rgba(120,150,175,0.6)', 'rgba(60,85,110,0.5)', 'rgba(35,50,65,0.55)']);
      g.fillStyle = '#2b2e32';
      g.fillRect(x + 18, y + 56, S - 36, 5);
      g.fillRect(x + S / 2 - 2, y + 60, 4, S - 84);
      g.fillStyle = '#2f6fb3';
      g.fillRect(x + 22, y + S - 60, S - 44, 5);
    } else if (v === 2) {
      g.fillStyle = '#c7c8c6';
      g.fillRect(x + 70, y + 70, 116, S - 94);
      for (let k = 0; k < 18; k++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 70, y + 72 + k * 9, 116, 2); }
    }
    g.fillStyle = '#9b3b2e';
    g.fillRect(x, y, S, 14);
  },
  [Row.StandUpper]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    plaster(g, x, y, S, S, rng, 0.3, '#eceae4');
    if (v === 0) greyWindow(g, x + 84, y + 80, 88, 80, 2, rng);
    else if (v === 1) { greyWindow(g, x + 96, y + 60, 18, 120, 1, rng); greyWindow(g, x + 140, y + 60, 18, 120, 1, rng); }
    else if (v === 3) greyWindow(g, x + 70, y + 84, 116, 72, 2, rng);
  },
  // A new 苏式 public toilet (学士街 2020, 百步街 2019, 十全街 2022 on 百度全景; art-style.html publicToilet), 6.4 x 3.2 m:
  // white walls, a grey brick plinth, two windows of frosted glass behind dark bars, the door in a cream surround with
  // a frosted pane, the brown plaque 公共卫生间 beside it, a green notice board. The tiled hoods over the door and
  // windows are modelled (addCivic), so every variant has them in the same places: only cleaner or dirtier.
  [Row.Toilet]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    const X = (m: number) => x + m * 40, Y = (m: number) => y + S - m * 80;
    const span = (a: number, b: number): [number, number] => { const p = X(a), q = X(b); return [Math.min(p, q), Math.abs(q - p)]; };
    plaster(g, x, y, S, S, rng, v < 2 ? 0.15 : 0.35, '#eeede7');
    plinth(g, x, Y(0.6), S, 0.6 * 80, rng);
    g.fillStyle = '#8a8c88';
    g.fillRect(x, Y(0.6) - 3, S, 3);
    const win = (a: number, b: number) => {
      const [wx, ww] = span(a, b), wy = Y(2.2), wh = Y(1.1) - Y(2.2);
      g.fillStyle = '#2b2d2f';
      g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      const grad = g.createLinearGradient(0, wy, 0, wy + wh);
      grad.addColorStop(0, '#e6e8e6');
      grad.addColorStop(1, '#bfc4c2');
      g.fillStyle = grad;
      g.fillRect(wx, wy, ww, wh);
      lightUp(wx, wy, ww, wh, 'window');
      g.fillStyle = '#3a3c3e';
      for (let k = wx + 5; k < wx + ww - 2; k += 8) g.fillRect(k, wy - 2, 2, wh + 4);
      g.fillRect(wx - 2, wy + wh / 2 - 1, ww + 4, 3);
      drips(g, wx, wy + wh + 3, ww, 40, rng, 0.14);
    };
    win(0.55, 2.05);
    win(4.85, 5.85);
    // The door: a cream surround, a dark leaf with a frosted pane, the step's shadow.
    const [dx, dw] = span(2.75, 3.95), top = Y(2.25);
    g.fillStyle = '#cdbb8e';
    g.fillRect(dx - 6, top - 6, dw + 12, Y(0) - top + 6);
    const dg = g.createLinearGradient(0, top, 0, Y(0));
    dg.addColorStop(0, '#2a2622');
    dg.addColorStop(1, '#4a443c');
    g.fillStyle = dg;
    g.fillRect(dx, top, dw, Y(0) - top);
    g.fillStyle = 'rgba(222,222,214,0.45)';
    g.fillRect(dx + 8, top + 10, dw - 16, Y(1.0) - top - 10);
    lightUp(dx + 8, top + 10, dw - 16, Y(1.0) - top - 10, 'window');
    g.fillStyle = '#b8342c';
    g.fillRect(dx + dw / 2 - 6, Y(1.95), 12, 8);
    // The plaque: dark brown, 公共卫生间 down it in pale gold.
    const [px, pw] = span(2.22, 2.52), py = Y(2.05), ph = Y(0.95) - py;
    g.fillStyle = '#5a3324';
    g.fillRect(px, py, pw, ph);
    g.fillStyle = '#e8d9a8';
    g.font = `700 ${Math.round(ph / 5.6)}px "Kaiti SC", "STKaiti", "PingFang SC", serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [...'公共卫生间'].forEach((ch, i) => g.fillText(ch, px + pw / 2, py + (ph * (i + 0.55)) / 5.1));
    // The notice board (管理公示) on the other side of the door.
    const [nx, nw] = span(4.1, 4.55), ny = Y(1.8);
    g.fillStyle = '#2f7a4c';
    g.fillRect(nx, ny, nw, Y(1.2) - ny);
    g.fillStyle = '#f2f2ea';
    g.fillRect(nx + 2, ny + 8, nw - 4, Y(1.2) - ny - 12);
    g.fillStyle = 'rgba(40,40,40,0.55)';
    for (let k = 0; k < 6; k++) g.fillRect(nx + 4, ny + 12 + k * 5, nw - 10 - (k % 3) * 3, 1.5);
  },
  // An older public toilet on a lane (曹胡徐巷 2014, 悬桥巷 2015, 大新巷 2014, 东北街 2017 on 百度全景), 5.0 x 2.9 m:
  // whitewash gone grey and peeling to the brick, a rough cement plinth, the women's doorway and the men's under red
  // 女 and 男, a small barred window between them under a blue enamel 公共厕所 plate.
  [Row.ToiletOld]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    const X = (m: number) => x + m * 51.2, Y = (m: number) => y + S - m * 88.3;
    plaster(g, x, y, S, S, rng, 0.75, '#e6e3da');
    // Peeling: patches of the brick showing through, a ragged edge of whitewash round them.
    for (let k = 0; k < 3 + (v % 2); k++) {
      const px = x + 10 + rng() * (S - 60), py = y + 20 + rng() * (S - 110), pw = 18 + rng() * 34, ph = 10 + rng() * 22;
      g.fillStyle = 'rgba(150,146,138,0.9)';
      g.fillRect(px - 2, py - 2, pw + 4, ph + 4);
      brickWall(g, px, py, pw, ph, rng, [120, 116, 108], '#8d8a84');
    }
    g.fillStyle = '#8f8c84';
    g.fillRect(x, Y(0.45), S, Y(0) - Y(0.45));
    speckle(g, x, Y(0.45), S, Y(0) - Y(0.45), rng, 0.3, 300);
    const doorway = (a: number, b: number, sign: string) => {
      const dx = X(a), dw = X(b) - X(a), top = Y(2.05);
      g.fillStyle = '#c9c5bb';
      g.fillRect(dx - 5, top - 5, dw + 10, Y(0) - top + 5);
      g.fillStyle = '#1f1d1b';
      g.fillRect(dx, top, dw, Y(0) - top);
      // The screen wall inside (白瓷砖) a step in, in the dark of the doorway: a strip of grimy tile down one side.
      const sx = dx + dw * 0.55, sw = dw * 0.45 - 4, sy = top + 30;
      g.fillStyle = '#6e726e';
      g.fillRect(sx, sy, sw, Y(0) - sy);
      g.strokeStyle = 'rgba(30,32,30,0.45)';
      g.lineWidth = 1;
      for (let k = sy + 6; k < Y(0); k += 9) { g.beginPath(); g.moveTo(sx, k); g.lineTo(sx + sw, k); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(sx, sy, 5, Y(0) - sy);
      lightUp(sx, sy, sw, Y(0) - sy, 'window');
      g.fillStyle = '#f2f0ea';
      g.fillRect(dx + dw / 2 - 13, Y(2.55), 26, 26);
      g.fillStyle = '#b52a22';
      g.font = `700 22px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(sign, dx + dw / 2, Y(2.55) + 14);
    };
    doorway(0.45, 1.45, v % 2 ? '男' : '女');
    doorway(3.55, 4.55, v % 2 ? '女' : '男');
    const wx = X(2.0), ww = X(3.0) - X(2.0), wy = Y(2.2), wh = Y(1.55) - Y(2.2);
    g.fillStyle = '#3f3d3a';
    g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
    glassPane(g, wx, wy, ww, wh, ['#9aa29f', '#6b7370', '#4a504e']);
    lightUp(wx, wy, ww, wh, 'window');
    grille(g, wx, wy, ww, wh);
    g.fillStyle = '#1d4f9a';
    g.fillRect(X(1.85), Y(2.6), X(3.15) - X(1.85), 26);
    g.fillStyle = '#f4f4f0';
    g.font = `700 16px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
    g.fillText('公共厕所', X(2.5), Y(2.6) + 13);
    drips(g, x, y, S, 60, rng, 0.2);
  },
  // A transformer room (配电房, 平家巷 2016 on 百度全景; ISSUES B67), 3.6 x 3.0 m: bare grey brick, a steel double
  // door gone to rust under flaking grey paint, louvres over it, the yellow 高压危险 triangle and a 配电房 plate.
  [Row.Substation]: (g: Ctx, x: number, y: number, _v: number, rng: Rng) => {
    const X = (m: number) => x + m * (S / 3.6), Y = (m: number) => y + S - m * (S / 3.0);
    brickWall(g, x, y, S, S, rng, [118, 116, 110], '#8d8b85');
    g.fillStyle = '#6f6e69';
    g.fillRect(x, y, S, 10);
    const dx = X(0.95), dw = X(2.65) - dx, top = Y(2.3);
    g.fillStyle = '#5c5f60';
    g.fillRect(dx - 4, top - 4, dw + 8, Y(0) - top + 4);
    g.fillStyle = '#7b7f80';
    g.fillRect(dx, top, dw, Y(0) - top);
    // Rust coming through the paint, worst at the foot.
    for (let k = 0; k < 40; k++) {
      const rx = dx + rng() * dw, ry = top + Math.pow(rng(), 0.6) * (Y(0) - top);
      g.fillStyle = `rgba(${130 + rng() * 40},${60 + rng() * 20},${30 + rng() * 10},${0.35 + rng() * 0.4})`;
      g.fillRect(rx, ry, 3 + rng() * 8, 2 + rng() * 6);
    }
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(dx + dw / 2 - 1, top, 2, Y(0) - top);
    for (let ly = top + 10; ly < top + 46; ly += 6) g.fillRect(dx + 8, ly, dw - 16, 2.5);
    g.fillStyle = '#3a3c3c';
    g.fillRect(dx + dw / 2 - 10, Y(1.1), 6, 12);
    g.fillRect(dx + dw / 2 + 4, Y(1.1), 6, 12);
    // 高压危险: a yellow triangle with a black bolt, the words under it.
    const tx = X(0.45), ty = Y(1.9);
    g.fillStyle = '#f2c21b';
    g.beginPath(); g.moveTo(tx, ty - 22); g.lineTo(tx + 20, ty + 12); g.lineTo(tx - 20, ty + 12); g.closePath(); g.fill();
    g.strokeStyle = '#1b1b1b'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#1b1b1b';
    g.beginPath(); g.moveTo(tx + 3, ty - 12); g.lineTo(tx - 5, ty + 2); g.lineTo(tx + 1, ty + 1); g.lineTo(tx - 3, ty + 10); g.lineTo(tx + 6, ty - 3); g.lineTo(tx, ty - 2); g.closePath(); g.fill();
    g.fillStyle = '#f4f2ea';
    g.fillRect(tx - 22, ty + 16, 44, 16);
    g.fillStyle = '#c4161c';
    g.font = `700 11px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('高压危险', tx, ty + 24);
    g.fillStyle = '#e9e9e4';
    g.fillRect(X(2.85), Y(1.8), 40, 20);
    g.fillStyle = '#1d4f9a';
    g.fillText('配电房', X(2.85) + 20, Y(1.8) + 10);
    drips(g, x, y + 10, S, 60, rng, 0.2);
  },
  // Church walls (ISSUES B78). Variant 3 a buttress; the others a tall window, coloured glass in lead.
  [Row.ChurchGrey]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    brickWall(g, x, y, S, S, rng, [116, 114, 110], '#8e8c87');
    if (v === 3) { brickWall(g, x + 104, y, 48, S, rng, [102, 100, 96], '#7d7b76'); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 150, y, 4, S); }
    else churchWindow(g, x + 92, y + 34, 72, S - 70, false, '#8b3f2f', rng);
    g.fillStyle = '#9a9792';
    g.fillRect(x, y + S - 16, S, 16);
  },
  // (乐群社会堂, 百度全景 2019-04 church_2019_front_h79, _SW_h50; B245: every window and door a round arch, not pointed, in a
  // white surround; the render an orange flesh-pink; no buttresses.)
  [Row.ChurchPink]: (g: Ctx, x: number, y: number, _v: number, rng: Rng) => {
    plaster(g, x, y, S, S, rng, 0.25, '#e6b597');
    churchWindow(g, x + 98, y + 44, 60, S - 96, false, '#f3eee4', rng);
    g.fillStyle = '#f3eee4';
    g.fillRect(x + 90, y + S - 54, 76, 6);
    g.fillStyle = '#d9a587';
    g.fillRect(x, y + S - 10, S, 10);
  },
  [Row.ChurchRed]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    brickWall(g, x, y, S, S, rng, [150, 66, 50], '#7a4a3e');
    if (v === 3) { brickWall(g, x + 106, y, 44, S, rng, [132, 58, 44], '#6d3a2e'); }
    else {
      churchWindow(g, x + 86, y + 50, 84, S - 96, false, '#e8e2d6', rng, true);
      g.fillStyle = '#e8e2d6';
      g.fillRect(x + 78, y + S - 48, 100, 8);
    }
    g.fillStyle = '#e4ded2';
    g.fillRect(x, y, S, 8);
  },
  // 苏州丝绸博物馆 (人民路 2022-09): pale grey stone laid in bands of light and darker courses, a few narrow slits.
  [Row.SilkStone]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    for (let r = 0; r * 16 < S; r++) {
      const k = r % 3 === 0 ? 0.82 : 0.96 + rng() * 0.04;
      g.fillStyle = `rgb(${Math.round(206 * k)},${Math.round(206 * k)},${Math.round(200 * k)})`;
      g.fillRect(x, y + r * 16, S, 16);
      relief(x, y + r * 16, S, 16, r % 3 === 0 ? 0.76 : RELIEF.wall);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(x, y + r * 16 + 15, S, 1);
    }
    speckle(g, x, y, S, S, rng, 0.05, 400);
    if (v === 1 || v === 2) {
      const sx = x + (v === 1 ? 60 : 160);
      glassPane(g, sx, y + 20, 18, S - 40, ['#9fb3bd', '#5c7280', '#33424c']);
      lightUp(sx, y + 20, 18, S - 40, 'window');
    }
  },
  // A glass curtain wall on every storey (美罗商城, ISSUES B105): dark blue-grey panes, nearly flush, silver mullions every
  // bay and a transom at each floor; the darker variants carry the sky's reflection as a paler band high up.
  [Row.GlassWall]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    glassPane(g, x, y, S, S, v % 2 ? ['#8fa0ab', '#4a5a66', '#2a343c'] : ['#7f909b', '#3f4f5a', '#242d34'], true, !REAL_GLAZING);
    relief(x, y, S, S, 0.72);
    if (v >= 2) {
      const bandY = y + 20 + Math.floor(rng() * 20);
      if (!REAL_GLAZING) { g.fillStyle = 'rgba(190,205,215,0.18)'; g.fillRect(x, bandY, S, 40); }
    }
    g.fillStyle = '#a6abb0';
    for (let lx = 0; lx <= S; lx += 64) { g.fillRect(x + lx - 2, y, 4, S); relief(x + lx - 2, y, 4, S, RELIEF.wall); }
    g.fillRect(x, y + S - 10, S, 10);
    relief(x, y + S - 10, S, 10, RELIEF.wall);
    // glassPane already lit the room. The metal painted above must mask that light.
    if (!NIGHT_MULLIONS) lightUp(x + 4, y + 4, S - 8, S - 18, 'window');
  },
  // Dry-hung stone (干挂石材, 全景 2022-09 人民路 美罗南楼、中国银行; 观前街 人民商场; 施相公弄 2016 花岗岩): panels about
  // 1.05 x 0.8 m in a light neutral stone, the colour from the wall tint (b.sc); faint veins, polished granite's
  // speckle. Windows in silver aluminium frames, one or two panes high; one bay in four blank (the malls' long walls).
  [Row.CladStone]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    stonePanels(g, x, y, S, S, rng, 64, 51);
    g.strokeStyle = 'rgba(150,140,125,0.18)';
    g.lineWidth = 1.2;
    for (let k = 0; k < 5; k++) {
      const vx = x + rng() * S, vy = y + rng() * S;
      g.beginPath(); g.moveTo(vx, vy); g.bezierCurveTo(vx + 20 - rng() * 40, vy + 15, vx + 30 - rng() * 60, vy + 30, vx + 40 - rng() * 80, vy + 45); g.stroke();
    }
    speckle(g, x, y, S, S, rng, 0.07, 1400);
    const win = (wx: number, wy: number, ww: number, wh: number, panes: number) => {
      g.fillStyle = '#b4b8bb';
      g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      relief(wx - 4, wy - 4, ww + 8, wh + 8, RELIEF.frame);
      glassPane(g, wx, wy, ww, wh, ['#8ea3ae', '#4c606b', '#2e3c45']);
      g.fillStyle = '#b4b8bb';
      for (let k = 1; k < panes; k++) { g.fillRect(wx + (ww * k) / panes - 2, wy, 4, wh); relief(wx + (ww * k) / panes - 2, wy, 4, wh, RELIEF.frame); }
      g.fillRect(wx, wy + wh * 0.7, ww, 3);
      relief(wx, wy + wh * 0.7, ww, 3, RELIEF.frame);
      lightUp(wx, wy, ww, wh, 'window');
      // The reveal's shadow under the head, the stone's dirt below the sill.
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(wx - 4, wy - 4, ww + 8, 5);
      drips(g, wx - 2, wy + wh + 5, ww + 4, 40, rng, 0.08);
    };
    if (v === 0) win(x + 32, y + 56, S - 64, 140, 3);
    else if (v === 1) win(x + 64, y + 50, 128, 150, 2);
    else if (v === 3) win(x + 32, y + 72, S - 64, 104, 4);
    // The floor line: a shadowed joint.
    g.fillStyle = 'rgba(80,76,70,0.35)';
    g.fillRect(x, y + S - 4, S, 4);
  },
  // Aluminium panels (铝板, 全景 2022-09 观前街 Leysen 那栋, 2016 苹果店、海澜之家): pale silver-grey panels about 1.4 x 1 m
  // with dark open joints, each a shade off its neighbour as the light catches it; a band of dark glass along each floor
  // (the same height in every variant, so it runs on from bay to bay); one variant with vertical fins over it (格栅).
  [Row.CladMetal]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    const pw = 86, ph = 64;
    g.fillStyle = '#3c4044';
    g.fillRect(x, y, S, S);
    relief(x, y, S, S, RELIEF.wall);
    for (let r = 0; r * ph < S; r++) for (let c = 0; c * pw < S; c++) {
      const k = 0.94 + rng() * 0.08, top = 1 - r * 0.015;
      g.fillStyle = `rgb(${Math.round(222 * k * top)},${Math.round(225 * k * top)},${Math.round(228 * k * top)})`;
      g.fillRect(x + c * pw + 2, y + r * ph + 2, Math.min(pw, S - c * pw) - 4, Math.min(ph, S - r * ph) - 4);
      relief(x + c * pw + 2, y + r * ph + 2, Math.min(pw, S - c * pw) - 4, Math.min(ph, S - r * ph) - 4, 0.8);
      // A panel's lit top edge and its shaded foot.
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(x + c * pw + 2, y + r * ph + 2, Math.min(pw, S - c * pw) - 4, 2);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(x + c * pw + 2, y + r * ph + Math.min(ph, S - r * ph) - 6, Math.min(pw, S - c * pw) - 4, 4);
    }
    speckle(g, x, y, S, S, rng, 0.03, 400);
    // The window band (and its dark frame) from 1.1 m to 2.9 m up the storey.
    const wy = y + 72, wh = 116;
    g.fillStyle = '#5b6066';
    g.fillRect(x, wy - 5, S, wh + 10);
    relief(x, wy - 5, S, wh + 10, RELIEF.frame);
    glassPane(g, x, wy, S, wh, v % 2 ? ['#93a5b0', '#506470', '#303e47'] : ['#869aa6', '#475b67', '#2b3842']);
    g.fillStyle = '#5b6066';
    for (let mx = 0; mx <= S; mx += 64) { g.fillRect(x + mx - 2, wy, 4, wh); relief(x + mx - 2, wy, 4, wh, RELIEF.frame); }
    lightUp(x + 4, wy, S - 8, wh, 'window');
    if (v === 2) {
      // Vertical fins standing out over the band and the panels.
      for (let fx = 10; fx < S; fx += 24) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + fx + 7, y, 4, S);
        g.fillStyle = '#d6d9dc';
        g.fillRect(x + fx, y, 7, S);
        relief(x + fx, y, 7, S, RELIEF.proud);
      }
    }
    drips(g, x, wy + wh + 5, S, 30, rng, 0.06);
  },
  // The new toilet's ends and back: the same white wall and grey plinth; a small high window, a downpipe, an AC unit.
  [Row.ToiletSide]: (g: Ctx, x: number, y: number, v: number, rng: Rng) => {
    const Y = (m: number) => y + S - m * 80;
    plaster(g, x, y, S, S, rng, 0.3, '#eeede7');
    plinth(g, x, Y(0.6), S, 0.6 * 80, rng);
    g.fillStyle = '#8a8c88';
    g.fillRect(x, Y(0.6) - 3, S, 3);
    if (v === 0 || v === 2) {
      const wx = x + 90, ww = 76, wy = Y(2.55), wh = Y(2.05) - Y(2.55);
      g.fillStyle = '#2b2d2f';
      g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      g.fillStyle = '#d4d8d6';
      g.fillRect(wx, wy, ww, wh);
      lightUp(wx, wy, ww, wh, 'window');
      g.fillStyle = '#3a3c3e';
      for (let k = wx + 5; k < wx + ww - 2; k += 8) g.fillRect(k, wy - 2, 2, wh + 4);
      drips(g, wx, wy + wh + 3, ww, 50, rng, 0.14);
    } else if (v === 1) downpipe(g, x + 220, y, Y(0.6) - y);
    else acUnit(g, x + 70, Y(1.5), 70, 48, rng);
  },
} satisfies Record<number, Painter>);

/** Per-pixel grain, the painted-photo look up close: stronger on the paving than on walls and roofs. */
/** (The flat slabs and tiles less grainy than the setts and stone, so they read as even granite: ISSUES B95.) */
const GRAIN = { paving: 0.55, slabs: 0.35, other: 0.4 };
/** The grey bricks' grid in a Row.Brick tile (bricks across, courses up): the shader draws the joints on it (buildings.ts). */
export const BRICK_GRID: [number, number] = [15, 50];
const SLAB_ROWS = new Set<number>([Row.Sidewalk, Row.Tiles]);
const PAVING_ROWS = new Set<number>([Row.MetalRoof, Row.Stone, Row.Paving, Row.Sidewalk, Row.Tiles, Row.Setts, Row.Granite, Row.Herringbone, Row.BrickBond, Row.BrickAlong, Row.BrickOld, Row.Cobbles, Row.SlabBand]);

/**
 * A tile of mid-grey noise, laid over each cell in 'overlay' mode (grey leaves the colour as it is).
 * Drawn, not read back: reading the big atlas canvas back from the GPU costs over a second.
 */
function grainTile(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const g = c.getContext('2d')!, id = g.createImageData(TILE, TILE), d = id.data, rng = mulberry32(5);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = 128 + Math.round((rng() - 0.5) * 40);
    d[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return c;
}

/**
 * The hedge and granite cells are light grey, about 0.6 and 0.87 of white on average (linear): the
 * colours of the surfaces using them are raised by as much, so on average they stay as they were.
 */
export const HEDGE_GAIN = 1.6;
export const GRANITE_GAIN = 1.15;

// Planting and stone (docs/art-style.html, step 4). These two are light and nearly grey: they
// multiply the vertex colours the hedges and stone balls always had (#355423 and #47702c, the red
// shrubs' #5e3634, the balls' #d9d4c8), so the colours stay and only the leaves and flecks show.
Object.assign(PAINTERS, {
  [Row.Hedge]: (g: Ctx, x: number, y: number, _v: number, rng: Rng) => {
    if (REAL_LAYERS >= 3) {
      // (?real=1, world/realGreens.ts, ISSUES B192: the box under the scanned leaves laid over it. Not an even
      // sprinkle of leaves: clumps a hand or two across in light and others in shade, holes into the dark inside,
      // leaves of every size. Scaled at the end to the brightness the plain cell has (HEDGE_GAIN is for that), so
      // a hedge's colour from afar stays its own.)
      const cellN = 7, field = Array.from({ length: (cellN + 1) * (cellN + 1) }, () => rng());
      const lightAt = (px: number, py: number) => {
        const fx = (px / S) * cellN, fy = (py / S) * cellN, ix = Math.min(cellN - 1, Math.floor(fx)), iy = Math.min(cellN - 1, Math.floor(fy));
        const ux = fx - ix, uy = fy - iy, at = (i: number, j: number) => field[j * (cellN + 1) + i];
        return (at(ix, iy) * (1 - ux) + at(ix + 1, iy) * ux) * (1 - uy) + (at(ix, iy + 1) * (1 - ux) + at(ix + 1, iy + 1) * ux) * uy;
      };
      g.save();
      g.beginPath(); g.rect(x, y, S, S); g.clip();
      g.fillStyle = '#4c4e46';
      g.fillRect(x, y, S, S);
      const leaves = (n: number, lo: number) => {
        for (let i = 0; i < n; i++) {
          const lx = rng() * S, ly = rng() * S;
          const lit = Math.max(0, Math.min(1, lo + lightAt(lx, ly) * 0.75 + (rng() - 0.5) * 0.5));
          const k = 70 + lit * 185, warm = rng() < 0.3 ? 12 : 0;
          g.fillStyle = `rgb(${(k + warm) | 0},${k | 0},${(k - 10 - warm) | 0})`;
          g.save();
          g.translate(x + lx, y + ly);
          g.rotate(rng() * Math.PI * 2);
          g.beginPath();
          g.ellipse(0, 0, 2.5 + rng() * 5.5, 1.5 + rng() * 2.6, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      };
      leaves(1700, 0.0);
      // Holes into the hedge, the later leaves growing over their edges.
      for (let i = 0; i < 34; i++) {
        const cx = x + rng() * S, cy = y + rng() * S, r = S * (0.02 + rng() * 0.045);
        const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, `rgba(16,20,12,${0.6 + rng() * 0.3})`);
        grad.addColorStop(1, 'rgba(16,20,12,0)');
        g.fillStyle = grad;
        g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      }
      leaves(900, 0.18);
      g.restore();
      // To the plain cell's mean (linear): 0.6 of white, as HEDGE_GAIN has it.
      const id = g.getImageData(x, y, S, S), d = id.data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += Math.pow((d[i] + d[i + 1] + d[i + 2]) / 765, 2.2);
      const f = Math.pow(0.6 / Math.max(0.01, sum / (d.length / 4)), 1 / 2.2);
      for (let i = 0; i < d.length; i += 4) { d[i] = Math.min(255, d[i] * f); d[i + 1] = Math.min(255, d[i + 1] * f); d[i + 2] = Math.min(255, d[i + 2] * f); }
      g.putImageData(id, x, y);
      return;
    }
    // Small clipped leaves packed tight, the gaps between them in shade, a little lighter toward the top.
    g.fillStyle = '#8c8c86';
    g.fillRect(x, y, S, S);
    for (let i = 0; i < 2800; i++) {
      const lx = rng() * S, ly = rng() * S;
      const lit = Math.max(0, Math.min(0.999, 1 - ly / S * 0.5 + (rng() - 0.5) * 0.9));
      const k = 150 + lit * 105;
      const warm = rng() < 0.3 ? 10 : 0;
      g.fillStyle = `rgb(${(k + warm) | 0},${k | 0},${(k - 8 - warm) | 0})`;
      g.save();
      g.translate(x + lx, y + ly);
      g.rotate(rng() * Math.PI * 2);
      g.beginPath();
      g.ellipse(0, 0, 3 + rng() * 4, 1.8 + rng() * 2, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(30,32,26,${0.25 + rng() * 0.3})`;
      g.fillRect(x + rng() * S, y + rng() * S, 2 + rng() * 3, 2 + rng() * 3);
    }
  },
  [Row.Granite]: (g: Ctx, x: number, y: number, _v: number, rng: Rng) => {
    // Fine grey granite: black and white flecks, a few rusty spots, faint mottling.
    g.fillStyle = '#efeeea';
    g.fillRect(x, y, S, S);
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '120,118,110' : '255,255,250'},${0.06 + rng() * 0.08})`;
      g.beginPath();
      g.arc(x + rng() * S, y + rng() * S, 20 + rng() * 40, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 2600; i++) {
      const r = rng();
      g.fillStyle = r < 0.45 ? `rgba(40,40,40,${0.3 + rng() * 0.4})` : r < 0.95 ? `rgba(255,255,255,${0.3 + rng() * 0.4})` : 'rgba(150,100,60,0.4)';
      g.fillRect(x + rng() * S, y + rng() * S, 1 + rng() * 1.5, 1 + rng() * 1.5);
    }
  },
} satisfies Record<number, Painter>);

/** The atlas's pages: `page` 0 the first FACADE_ROWS rows, 1 the FACADE_ROWS2 after them. */
export function createFacadeAtlas(anisotropy: number, page = 0): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const first = page ? FACADE_ROWS : 0, rows = page ? FACADE_ROWS2 : FACADE_ROWS;
  canvas.width = TILE * COLS;
  canvas.height = TILE * rows;
  const g = canvas.getContext('2d')!, grain = grainTile();
  // The night glow, at half the size (ISSUES B55).
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = (TILE * COLS) / 2;
  glowCanvas.height = (TILE * rows) / 2;
  const glow = glowCanvas.getContext('2d')!;
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, glowCanvas.width, glowCanvas.height);
  glow.scale(0.5, 0.5);
  // The gloss (ISSUES B94), the same way.
  const glossCanvas = document.createElement('canvas');
  glossCanvas.width = glowCanvas.width;
  glossCanvas.height = glowCanvas.height;
  const gloss = glossCanvas.getContext('2d')!;
  gloss.fillStyle = '#000';
  gloss.fillRect(0, 0, glossCanvas.width, glossCanvas.height);
  gloss.scale(0.5, 0.5);
  // The relief (ISSUES B102), the same way: everything at the wall's level until a painter says otherwise.
  const reliefCanvas = document.createElement('canvas');
  reliefCanvas.width = glowCanvas.width;
  reliefCanvas.height = glowCanvas.height;
  const rel = reliefCanvas.getContext('2d')!;
  rel.fillStyle = reliefGrey(RELIEF.wall);
  rel.fillRect(0, 0, reliefCanvas.width, reliefCanvas.height);
  rel.scale(0.5, 0.5);
  const both = mirrored(g, glow, gloss);
  windowIds = [];
  for (let row = first; row < first + rows; row++) {
    for (let v = 0; v < COLS; v++) {
      const x = v * TILE, y = (row - first) * TILE;
      both.save();
      both.beginPath();
      both.rect(x, y, TILE, TILE);
      both.clip();
      glowCtx = glow;
      glossCtx = gloss;
      reliefCtx = rel;
      // (The paving stands at the quad, its joints down; the hedge and the stone balls flat.)
      if (PAVING_ROWS.has(row)) relief(x, y, TILE, TILE, row === Row.Hedge || row === Row.Granite || row === Row.MetalRoof ? RELIEF.wall : RELIEF.ground);
      rel.save();
      rel.beginPath();
      rel.rect(x, y, TILE, TILE);
      rel.clip();
      // (Paving and roofs never light up: painted without the glow.)
      PAINTERS[row](PAVING_ROWS.has(row) ? g : both, x, y, v, mulberry32(row * 131 + v * 17 + 7));
      rel.restore();
      glowCtx = glossCtx = reliefCtx = null;
      both.restore();
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = SLAB_ROWS.has(row) ? GRAIN.slabs : PAVING_ROWS.has(row) ? GRAIN.paving : GRAIN.other;
      g.drawImage(grain, x, y);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
  }
  // Each lit window's number into the gloss's green channel (0 elsewhere), for lighting them one by one (B124).
  {
    const img = gloss.getImageData(0, 0, glossCanvas.width, glossCanvas.height), d = img.data, W = glossCanvas.width, H = glossCanvas.height;
    for (let i = 1; i < d.length; i += 4) d[i] = 0;
    for (const r of windowIds) {
      const a = r.m.transformPoint({ x: r.x, y: r.y }), b = r.m.transformPoint({ x: r.x + r.w, y: r.y + r.h });
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x))), x1 = Math.min(W, Math.ceil(Math.max(a.x, b.x)));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y))), y1 = Math.min(H, Math.ceil(Math.max(a.y, b.y)));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[(y * W + x) * 4 + 1] = r.id;
    }
    gloss.putImageData(img, 0, 0);
    windowIds = null;
  }
  const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  const glowTexture = releaseCanvasAfterUpload(new THREE.CanvasTexture(glowCanvas));
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  glowTexture.generateMipmaps = true;
  glowTexture.minFilter = THREE.LinearMipmapLinearFilter;
  glowPages[page] = glowTexture;
  const glossTexture = releaseCanvasAfterUpload(new THREE.CanvasTexture(glossCanvas));
  glossTexture.generateMipmaps = true;
  glossTexture.minFilter = THREE.LinearMipmapLinearFilter;
  glossPages[page] = glossTexture;
  const reliefTexture = releaseCanvasAfterUpload(new THREE.CanvasTexture(reliefCanvas));
  reliefTexture.generateMipmaps = true;
  reliefTexture.minFilter = THREE.LinearMipmapLinearFilter;
  reliefTexture.anisotropy = anisotropy;
  reliefPages[page] = reliefTexture;
  return texture;
}

const glowPages: THREE.CanvasTexture[] = [];
const glossPages: THREE.CanvasTexture[] = [];
const reliefPages: THREE.CanvasTexture[] = [];
/** The relief of an atlas page (painted with it, RELIEF): how far out each texel stands, 1 at the wall's quad (ISSUES B102). */
export function facadeRelief(page = 0): THREE.CanvasTexture {
  const t = reliefPages[page];
  if (!t) throw new Error(`facade atlas page ${page} not painted yet`);
  return t;
}
/** The gloss of an atlas page (painted with it): glass white on black (ISSUES B94); under ?real=1 the clear panes in its blue (glassPane); each lit window's number in its green (B124). */
export function facadeGloss(page = 0): THREE.CanvasTexture {
  const t = glossPages[page];
  if (!t) throw new Error(`facade atlas page ${page} not painted yet`);
  return t;
}
/** The night glow of an atlas page (painted with it by createFacadeAtlas): lit windows and shops on black. */
export function facadeGlow(page = 0): THREE.CanvasTexture {
  const t = glowPages[page];
  if (!t) throw new Error(`facade atlas page ${page} not painted yet`);
  return t;
}

/** Shader uniform table: per facade kind [groundHeight, upperHeight, rowGround, rowUpper]. */
export function facadeLayoutUniform(): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (let k = 0; k < FACADE_KINDS; k++) {
    const l = FACADE_LAYOUT[k];
    out.push(l ? new THREE.Vector4(l.ground, l.upper, l.rowGround, l.rowUpper) : new THREE.Vector4(1, 1, 0, 0));
  }
  return out;
}

/** Shader uniform table: per facade kind, the bay width in metres (wall uvs count bays across). */
export function facadeBayUniform(): number[] {
  const out: number[] = [];
  for (let k = 0; k < FACADE_KINDS; k++) out.push(FACADE_LAYOUT[k]?.bay ?? 1);
  return out;
}

export const FACADE_COLS = COLS;
/** Pixels across one cell of the atlas. */
export const FACADE_TILE = TILE;
