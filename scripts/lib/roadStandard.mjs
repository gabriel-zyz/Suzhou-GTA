// Road surface standards (docs/road-standard.md, agreed 2026-10-03): every
// street is one of five kinds, and each kind looks the same wherever it is.
// The kind follows the real lane count read off Baidu street view, not the
// class in the map data: 道前街 is medium class but has two lanes each way,
// 大儒巷 is medium class but is a lane with no centre line.
//
// - MAIN (大马路): two or more motor lanes each way; dark asphalt, lane lines, 3.4 m pavements.
// - STREET (小马路): one lane each way with a centre line; 2.6 m pavements, street trees in pits.
// - LANE (小巷): no centre line; 1.2 m pavements without tactile paving when 5.5 m or wider,
//   asphalt to the walls when narrower.
// - PEDESTRIAN (步行街): the 观前街 shopping streets; warm granite tiles from shopfront to shopfront.
// - STONE (石板路): the old streets of the historic quarters (平江路, 山塘街); 青石板 slabs.
// - OLD_LANE (老巷): a narrow lane in those quarters, paved in small granite setts (小方石) in rows
//   across the lane, as 悬桥巷, 醋库巷 and 滚绣坊 are (百度全景 2017-19).
// Mirrored in src/world/types.ts (RoadStandard).

import { BoxGrid, closestOnSegment } from './geometry.mjs';

export const STD = { MAIN: 0, STREET: 1, LANE: 2, PEDESTRIAN: 3, STONE: 4, OLD_LANE: 5 };

/** Medium class in the data, two lanes each way in reality (百度全景 2019-22; 竹辉路 from the satellite view; 西汇路's east end, 2021). */
const MAIN_STREETS = new Set(['道前街', '凤凰街', '养育巷', '新市路', '竹辉路', '临顿路', '西汇路']);
/** Medium class in the data, really lanes with no centre line and no pavements (百度全景 2017). */
const LANE_STREETS = new Set(['宝城桥街']);
/** The shopping streets round 观前街. Other pedestrian streets are stone streets. */
const PEDESTRIAN_STREETS = new Set(['观前街', '太监弄', '宫巷', '北局', '北局一弄', '东脚门', '西脚门', '大成坊', '洙泗巷', '第一天门', '碧凤坊', '步行街']);
const STONE_STREETS = new Set(['平江路', '山塘街', '中张家巷']);
/** Lanes paved in granite though outside 平江路's and 山塘街's reach (百度全景 2017-19). */
const OLD_LANES = new Set(['悬桥巷', '醋库巷', '滚绣坊']);
/** Mapped as footpaths, really lanes that cars drive and park in: 悬桥巷 is about 6 m of setts between the houses (百度全景 2015-17). */
const FOOTWAY_LANES = { 悬桥巷: 6 };
/** Narrow lanes this close to a stone street are in its historic quarter. */
const QUARTER_REACH = 120;
/** Unnamed pedestrian ways this close to 观前街 belong to its shopping streets. */
const SHOPPING_REACH = 200;
/** Real widths where the data's differ: 观前街 is 12-15 m between its shopfronts (全景、卫星图); 宝城桥街 is asphalt
 * from wall to wall, room for a parked car and one passing (全景 2017). */
const WIDTHS = { 观前街: 13, 宝城桥街: 5.4 };
/** Two-way main streets of medium class (养育巷) get room for two lanes each way. */
const MAIN_TWO_WAY = 13.2;

/** Pavement width (m) as src/world/pavements.ts draws it (walkWidth). */
export function walkOf(r) {
  if (r.s === STD.MAIN) return 3.4;
  if (r.s === STD.STREET) return 2.6;
  if (r.s === STD.LANE && r.w >= 5.5) return 1.2;
  return 0;
}

/** How far the paving of lanes without pavements, pedestrian and stone streets runs past their edge, to the walls. */
export const APRON = 1.1;

/** Distance (m) from a road's edge to where buildings may stand: the back of its pavement, or just past the edge. */
export function frontOf(r) {
  const walk = walkOf(r);
  return walk ? walk + 0.1 : 0.3;
}

/** Turns the footpaths that are really lanes into lanes (k 2, real width). Returns how many. */
export function fixMappedLanes(roads, nameOf) {
  let n = 0;
  for (const r of roads) {
    const w = r.k === 4 ? FOOTWAY_LANES[nameOf(r.n)] : undefined;
    if (!w) continue;
    r.k = 2;
    r.w = w;
    n++;
  }
  return n;
}

/**
 * Sets `s` on every road (footways get none) and the real widths where the data's differ.
 * Returns counts per kind for the log.
 */
export function classifyRoads(roads, nameOf) {
  const near = (names) => {
    const grid = new BoxGrid(40);
    for (const r of roads) {
      if (!names.has(nameOf(r.n))) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, ay, bx, by] = r.p.slice(i, i + 4);
        grid.add(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), [ax, ay, bx, by]);
      }
    }
    return (r, reach) => {
      for (let i = 0; i < r.p.length; i += 2) {
        for (const [ax, ay, bx, by] of grid.near(r.p[i], r.p[i + 1], reach)) if (closestOnSegment(r.p[i], r.p[i + 1], ax, ay, bx, by)[2] < reach) return true;
      }
      return false;
    };
  };
  const nearShopping = near(new Set(['观前街'])), nearQuarter = near(new Set(['平江路', '山塘街']));
  const stats = { 大马路: 0, 小马路: 0, 小巷: 0, 步行街: 0, 石板路: 0, 老巷: 0, widened: 0 };
  const label = ['大马路', '小马路', '小巷', '步行街', '石板路', '老巷'];
  for (const r of roads) {
    const name = nameOf(r.n);
    delete r.s;
    if (r.k === 0 || MAIN_STREETS.has(name)) r.s = STD.MAIN;
    else if (r.k === 1) r.s = !LANE_STREETS.has(name) && (/(街|路)$/.test(name) || r.w >= 11 || (!name && r.w >= 9.9)) ? STD.STREET : STD.LANE;
    else if (r.k === 2) r.s = STD.LANE;
    else if (r.k === 3) r.s = STONE_STREETS.has(name) ? STD.STONE : PEDESTRIAN_STREETS.has(name) || (!name && nearShopping(r, SHOPPING_REACH)) ? STD.PEDESTRIAN : STD.STONE;
    if (r.s === STD.LANE && (OLD_LANES.has(name) || (r.w < 5.5 && nearQuarter(r, QUARTER_REACH)))) r.s = STD.OLD_LANE;
    if (r.s === undefined) continue;
    stats[label[r.s]]++;
    const w = WIDTHS[name] ?? (MAIN_STREETS.has(name) && !r.o && !r.u && r.w < MAIN_TWO_WAY ? MAIN_TWO_WAY : null);
    if (w && w !== r.w) { r.w = w; stats.widened++; }
  }
  return stats;
}
