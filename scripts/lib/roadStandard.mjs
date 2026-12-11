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
import { cutAt as cutWay } from './lanePaving.mjs';

export const STD = { MAIN: 0, STREET: 1, LANE: 2, PEDESTRIAN: 3, STONE: 4, OLD_LANE: 5 };

/** Medium class in the data, two lanes each way in reality (百度全景 2019-22; 竹辉路 from the satellite view; 西汇路's east end, 2021). */
const MAIN_STREETS = new Set(['道前街', '凤凰街', '养育巷', '新市路', '竹辉路', '临顿路', '西汇路']);
/** Minor class in the data, really streets with a yellow centre line and pavements (百度全景 2020-21, R26). */
const STREET_LANES = new Set(['南新路', '东二路']);
/** Medium class in the data, really lanes with no centre line and no pavements (百度全景 2017). */
const LANE_STREETS = new Set(['宝城桥街']);
/** Lanes by their name, really streets with a yellow centre line (the grid sweep: 富仁坊巷 全景 2019-04, 嘉馀坊 2020-03 about
 * 9 m with parked cars along the kerb; ISSUES B113). */
const LANE_NAMED_STREETS = new Set(['富仁坊巷', '嘉馀坊']);
/** A single yellow line along each kerb, no waiting (`ye` 2; the grid sweep, ISSUES B115): 吉由巷 (全景 2019-04), 旧学前 (2019-04), 富仁坊巷 by 宫巷 (2019-04, E6). */
const NO_WAITING = new Set(['吉由巷', '旧学前', '富仁坊巷']);
/**
 * Two-way streets with parking bays painted along both kerbs, white boxes about 6 m long (`pk`; the grid sweep, ISSUES
 * R56): 锦帆路 (全景 2019-04, a P sign), 庆元坊 (2022-11).
 */
const KERB_PARKING = new Set(['锦帆路', '庆元坊']);
/** Medium class in the data, really paved in granite from shopfront to shopfront like the shopping
 * streets, and still driven one way (宫巷: 百度全景 2016, 2019, one-way signs and parked cars at the 干将路 end; the
 * 干将路 end is entered northward, its 单行线 sign 2019-04, B245). Cars keep the class; the surface is the pedestrian street's, and the width
 * its pedestrian end's (the data's 4.8 m leaves 7 m of paving; the photos show about 9 between the shops). */
const PAVED_CAR_STREETS = { 宫巷: 12, 仓街: 7 };
/**
 * Paved car streets that cars may not drive on one side of a cross street: 宫巷 north of 富仁坊巷, a no-motor-
 * vehicle sign at its mouth (8:00-23:00, 百度全景 2019) and 用户 10-07. That part is a pedestrian street.
 * 宫巷 is about 12 m from shopfront to shopfront its whole length, up to 15 by 观前街 (全景 2016-19, ISSUES R37).
 */
const CAR_FREE_PARTS = { 宫巷: { northOf: '富仁坊巷' } };
/**
 * Lanes whose only way out for cars was through a car-free part: the town's traffic stays out (`nt`), as by day
 * (宫巷's mouth at 珍珠弄 signed 7:00-22:30, 全景 2019); cars still stand parked along them and the player may
 * drive in and out (用户 10-07, R37).
 */
const BEHIND_CAR_FREE = new Set(['碧凤坊', '珍珠弄', '第一天门', '观巷']);
/** Bridges ending at a barrier gate, behind which the town's traffic stays out (`nt`, as the campus lanes, R36):
 * 开泰桥 leads only to 苏州大学's north gate (B11), ISSUES R39; 东吴桥 comes down its spiral inside the campus (R43). */
const BARRIER_BRIDGES = new Set(['开泰桥', '东吴桥']);
/** 仓街 (above) is paving from wall to wall its whole length, no kerbs or markings, cars both ways (百度全景 2019,
 * ISSUES R31). 桃花坞大街 is paved so only east of 中街路, with planters along the shops (全景 2020-22); west of it
 * it is an asphalt street. A street listed here takes the pedestrian street's surface on its car ways east of
 * where it meets the cross street. `narrow`: west of where it meets that street it is narrower (桃花坞大街 west of 单家桥,
 * where 河沿街 comes in, is a lane of 6-7 m between houses and walls, 全景 2020-03, 2022-09 C3 #2–6; ISSUES B127);
 * `lane`: that narrow part is not paved street but a 小巷 (B3 re-sweep, 全景 2020-03 looking down at (-1000,1151),
 * (-958,1159), (-929,1165), 2022-09 (-878,1175): grey pavers in herringbone down the middle some 4.5-5 m, a strip of
 * slabs at the walls; its bricks are LANE_PAVING's, lanePaving.mjs). */
const PAVED_CAR_PARTS = { 桃花坞大街: { w: 9, eastOf: '中街路', narrow: { westOf: '河沿街', w: 4.8, lane: true } } };
/**
 * Paved car streets that are really lanes north of a line (compact-map y, ends' mean): 仓街 in G3, from about 张家巷's
 * latitude down past 白塔东路 to the cell's south edge, is five metres of grey concrete pavers from wall to wall between
 * old whitewashed walls, gables and blue hoardings, cars both ways (全景 2014-05, 2019-04 G3 仓街 #1–6; ISSUES B131),
 * not the 7 m of shopping street's granite R31 gave its whole length. Under 5.5 m: no pavements, the lane's paving to
 * the walls (walkOf). Its bricks are LANE_PAVING's (lanePaving.mjs).
 */
const PAVED_LANE_PARTS = { 仓街: { northOf: 530, w: 5.4 } };
/** Real widths of the old-lane (setts) parts of lanes the data draws too narrow: 肖家巷 east of 临顿路 has cars
 * parked along one side of about 4.5 m of setts between whitewashed walls (百度全景 2017, ISSUES R32). */
const OLD_LANE_WIDTHS = { 肖家巷: 4.5 };
/**
 * Lanes in the data that are really other kinds of street, whole or in parts between cross streets
 * (百度全景 2017-22). A part runs from the cross street `from` (or the lane's start) to `to` (or its end),
 * x growing, and covers the lane's ways at least 4.5 m wide there (narrow bits, bridges and footpaths keep
 * theirs). `s`, `w`: its kind and width; `f`: a painted non-motor lane that wide along the right of a one-way
 * street; `twoWay`: driven both ways, whatever the data says; `brick`: its carriageway paved in grey concrete
 * pavers laid herringbone (人字纹砖) instead of asphalt, kerbs and pavements as any lane's.
 * - 建新巷 (ISSUES R33): from 临顿路 to 丁家巷 about 10 m of asphalt one way, two lanes and a non-motor lane,
 *   pavements, buses; east of 丁家巷 a lane about 3 m wide between walls. 丁家巷 runs on from it the same (R34).
 * - 西中市 inside the moat (2022): about 9 m, a yellow centre line, pavements and flower boxes, both ways (用户 10-07).
 * - 星桥巷, 园林路, 庆元坊, 西二路, 东一路: a yellow centre line and pavements, like 南新路 (R34). (廖家巷 had one too
 *   until the B3 third re-sweep: below.)
 * - 定慧寺巷 from 凤凰街 to 官太尉桥 (2019): about 6 m of herringbone pavers between kerbs, one way, granite
 *   pavements; asphalt again by 石匠弄.
 */
const LANE_PARTS = {
  建新巷: [
    { to: '丁家巷', s: STD.STREET, w: 10, f: 2.2 },
    { from: '丁家巷', to: '东大园', s: STD.LANE, w: 3 },
  ],
  丁家巷: [{ s: STD.STREET, w: 10, f: 2.2 }],
  西中市: [{ from: '南新路', s: STD.STREET, w: 9, twoWay: true }],
  // 东中市 west of 中街路 (全景 2022-01, ISSUES R48): divided by build-mini, each carriageway a lane and a painted non-motor lane.
  东中市: [{ to: '中街路', s: STD.STREET, w: 6.5, f: 3 }],
  // 廖家巷 (B3 third re-sweep, ISSUES B132): from 大营弄 north to 平四路 about 7 m of asphalt with narrow pavements, cars
  // parked along one side, no centre line (全景 2017-05 #3, 2022-01 #2 looking north to 平四路; R34's yellow line is gone);
  // south of 大营弄 a lane of 4–5 m between old houses and walls, no markings, a car parked along it (2017-05 #1, 2022-01
  // #5). (`yMin`, `yMax`: a part bounded by compact-map y, its ends' mean, for a lane running north–south; its ways are
  // cut at a vertex within 3 m of a bound.)
  廖家巷: [{ yMin: 754, s: STD.LANE, w: 7 }, { yMax: 754, s: STD.LANE, w: 4.5 }],
  星桥巷: [{ s: STD.STREET, w: 7 }],
  园林路: [{ s: STD.STREET, w: 7.5 }],
  // (North of 宜多宾巷, compact y over −58 (宜多宾巷's crossing is the vertex at −59.3), the spur OSM 525823907 that
  // build-world also names 庆元坊 (T44): a lane of 3.5 m asphalt, brick to the walls either side, no kerbs or lines —
  // D5-庆元坊-路面 6, r9; it had been made the street's 7.5 m with bays and its cars' lanes ran into the east yard wall,
  // walls-on-carriageways (-303,-20). At −45 the rule never cut: no vertex within 3 m of it, and the whole way's middle,
  // −52.5, fell south of it, r11 diag B.)
  庆元坊: [{ yMin: -58, s: STD.LANE, w: 3.5 }, { yMax: -58, s: STD.STREET, w: 7.5 }],
  西二路: [{ s: STD.STREET, w: 9 }],
  东一路: [{ s: STD.STREET, w: 8 }],
  定慧寺巷: [{ to: '官太尉桥', s: STD.LANE, w: 6, brick: true }],
  // 装驾桥巷 (D3, R59; 全景 2014-05, 2017-05): from 皮市街 to 殿基巷 about 6 m with cars parked along it and a fruit
  // market at the 皮市街 end; west of 殿基巷 a lane of 3.5–4.5 m between old whitewashed walls, cars squeezing through.
  装驾桥巷: [
    { to: '殿基巷', s: STD.LANE, w: 4.5 },
    { from: '殿基巷', s: STD.LANE, w: 6 },
  ],
  // 专诸巷 (2014, 2019): about 4.5 m of setts between walls from 五爱巷 to 天库前, cars parked; about 5.5 m with
  // narrow pavements on to 西中市; the 景德路 end as the data has it (ISSUES R36).
  专诸巷: [
    { to: '天库前', s: STD.LANE, w: 5.5 },
    { from: '天库前', to: '五爱巷', s: STD.LANE, w: 4.5 },
  ],
  // 百步街 from 十全街 to 盛家带 (2019): about 4 m of brick between white walls, which Baidu's car drives;
  // 4.5 m, the least cars are let through (R27 widened its bridge for them). North of 盛家带 a 4 m lane.
  百步街: [{ to: '盛家带', s: STD.LANE, w: 4.5 }],
};
/** 仁恒仓街, the shopping quarter built 2019-23 on the 狮子口 prison site between 仓街 and the moat: light granite
 * from shopfront to shopfront, no kerbs (photos at its opening, 2023-10). Its paths without names go with it. */
const CANGJIE_LANES = ['塔巷', '三官弄', '戴家弄', '狮子口'];
/** The shopping streets round 观前街 and in 仁恒仓街. Other pedestrian streets are stone streets. */
const PEDESTRIAN_STREETS = new Set(['观前街', '太监弄', '宫巷', '北局', '北局一弄', '东脚门', '西脚门', '大成坊', '洙泗巷', '第一天门', '碧凤坊', '步行街', ...CANGJIE_LANES]);
const STONE_STREETS = new Set(['平江路', '山塘街', '中张家巷']);
/** Lanes paved in granite though outside 平江路's and 山塘街's reach (百度全景 2017-19). */
const OLD_LANES = new Set(['悬桥巷', '醋库巷', '滚绣坊']);
/** Lanes within 平江路's reach that are really asphalt between the walls (百度全景 2017-19; 后芳弄 2017-05, B128). */
const ASPHALT_LANES = new Set(['石匠弄', '混堂巷', '坝上巷', '后芳弄']);
/** Mapped as footpaths, really lanes that cars drive and park in: 悬桥巷 is about 6 m of setts between the houses (百度全景 2015-17). */
const FOOTWAY_LANES = { 悬桥巷: 6 };
/** Narrow lanes this close to a stone street are in its historic quarter. */
const QUARTER_REACH = 120;
/** Unnamed pedestrian ways this close to 观前街, or to 仁恒仓街's lanes, belong to their shopping streets. */
const SHOPPING_REACH = 200, CANGJIE_REACH = 40;
/** Real widths where the data's differ: 观前街 is 12-15 m between its shopfronts (全景、卫星图); 宝城桥街 is asphalt
 * from wall to wall, room for a parked car and one passing (全景 2017), four and a half metres (B3 fourth re-sweep,
 * 2017-05 #2 three and a half between the walls, 2019-04 #1 a car parked and one by); 南新路, 东二路 about 7 m between kerbs (全景 2020-21).
 * Phase 2 (全景 2019-22, ISSUES R30): 平四路 about 10 m under the city wall; 平齐路, 桃花桥路 11 m with a non-motor lane
 * painted off each side; 北仓街 8 m, 书院巷 9 m, a yellow line and no non-motor lanes. (白塔西路, 9 m two-way in R31, is
 * laid out by streetProfiles.mjs since R57: a belt on its north side.) */
const WIDTHS = { 嘉馀坊: 9, 宫巷: 12, 观前街: 13, 宝城桥街: 4.5, 南新路: 7, 东二路: 7, 平四路: 10, 平齐路: 11, 桃花桥路: 11, 北仓街: 8, 书院巷: 9,
  // 平江路 (用户 11-06, ISSUES B129; 全景 2015-07 新桥, 2017-05 干将路口): five to six metres from the house fronts to the
  // river's edge, two rows of long slabs down the middle and cobbles either side; it was drawn 7 m with the houses
  // standing back from that, about nine between them and the water.
  平江路: 5.5 };
/** Real widths of lanes (小巷) the data draws too wide or too narrow (百度全景 2014-22, ISSUES R34). A lane cars are
 * seen parked in keeps at least 4.5 m, so cars still get in; the ones under that are walled paths with no car in
 * sight (宝林寺前, 皇宫后, 东潘儒巷), for people and e-bikes. */
const LANE_WIDTHS = {
  汤家巷: 6.5, 平家巷: 6, 官库巷: 4, 西大营门: 6, 河西巷: 4.5, 邵磨针巷: 8,
  施相公弄: 8, 新桥巷: 5, 富仁坊巷: 9, 河沿街: 4, 桥湾街: 4.5, 苏公弄: 4, 韩衙庄: 4.5, 敬文里: 4.5, 调丰巷: 7, 金狮巷: 4.5,
  坝上巷: 6, 观巷: 7, 殿基巷: 4.5, 前新街: 4.5, 曹胡徐巷: 4.5, 谢衙前: 6, 兴业路: 7.5, 东美巷: 4, 西瓦爿弄: 4.5, 洋环路: 4.5,
  憩桥巷: 6.5, 南采莲巷: 4.5, 庙堂巷: 4.5, 富郎中巷: 4.5, 吏舍弄: 4.5, 东潘儒巷: 3, 元和路: 4.5, 甲辰巷: 4.5, 西美巷: 6,
  梵门桥弄: 4.5, 阔家头巷: 4.5, 迎枫桥弄: 4.5, 皇宫后: 3, 鹅颈湾: 8, 胥门路: 7.5, 宝林寺前: 3, 大石头巷: 5.5, 张家巷: 4.5,
  东百花巷: 4.5, 剪金桥巷: 4.5, 长洲路: 4.5, 仓米巷: 4.5, 包衙前: 4.5, 祥符寺巷: 4.5, 西百花巷: 4.5, 三茅观巷: 4.5,
  石匠弄: 6.5, 乔司空巷: 9, 宋仙洲巷: 6, 网师巷: 4.5, 因果巷: 9,
  // D3 (the grid sweep, ISSUES R59, 全景 2014-17): concrete pavers between the estates' walls, cars parked along one side.
  大王家巷: 4.5, 前庙巷: 4.5,
  // C3 (ISSUES B127, 全景 2019-04 #1–2, satellite): asphalt between the estates' wall and the new 仿古 houses, no
  // pavements, cars parked along both sides.
  大营弄: 6,
  // F3 (ISSUES B128, 全景 2014-05 大管弄 #1, 无名巷 #11): an alley of three metres between a tiled white wall and old
  // cement-rendered walls, no car in sight.
  大管弄: 3,
};
/**
 * The lanes of 苏州大学's main campus, behind the barrier at its north gate (B11): the town's traffic stays out
 * (`nt`), the cars of the place stand along them. 百度全景 2017: 文星东路 about 7 m at its north end, 5 at its
 * south, 晴岚路 about 6, both with a double yellow no-parking line along each kerb (`ye`; R26 took them for a
 * centre line); 文星西路 about 5 m, unmarked. Grass and trees, not pavements, along most of them (ISSUES R36).
 */
const CAMPUS_LANES = { 文星东路: { w: 6, ye: true }, 晴岚路: { w: 6, ye: true }, 文星西路: { w: 5 } };
/** Two-way main streets of medium class (养育巷) get room for two lanes each way. */
const MAIN_TWO_WAY = 13.2;

/** Pavement width (m) as src/world/pavements.ts draws it (walkWidth). */
export function walkOf(r) {
  if (r.nw) return 0;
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
 * Turns the named footpaths inside the town that are lanes into lanes at their own width (2-2.5 m), so they
 * survive the squeeze with the other named lanes and take e-bikes; at under 4.5 m cars stay out (用户 10-06,
 * R26). Bridges, walks in gardens and the footpath ends of stone and pedestrian streets stay footpaths. `inTown(r)` says whether a road is inside the moat.
 * Returns the names turned.
 */
export function walkedLanes(roads, nameOf, inTown) {
  const names = new Set();
  for (const r of roads) {
    const name = nameOf(r.n);
    if (r.k !== 4 || !name || /桥$|步道/.test(name) || STONE_STREETS.has(name) || PEDESTRIAN_STREETS.has(name) || !inTown(r)) continue;
    r.k = 2;
    names.add(name);
  }
  return [...names];
}

/**
 * Carries the cars of a paved car street (PAVED_CAR_STREETS) on through a stretch mapped as pedestrian,
 * where that stretch joins the street's car part to a car road: 宫巷 from 碧凤坊 down to where the data's
 * one-way part starts is the same granite with cars and parking lines (百度全景 2014-19), and it is how
 * 碧凤坊's one-way traffic from 临顿路 gets out. Run on the full map before the squeeze. Returns how many.
 */
export function driveThroughPaved(roads, nameOf) {
  const at = new Map();
  const key = (r, end) => (end ? `${r.p[r.p.length - 2]},${r.p[r.p.length - 1]}` : `${r.p[0]},${r.p[1]}`);
  for (const r of roads) for (const end of [0, 1]) {
    const k = key(r, end);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(r);
  }
  let n = 0;
  for (const r of roads) {
    const name = nameOf(r.n);
    if (r.k !== 3 || !PAVED_CAR_STREETS[name]) continue;
    for (const end of [0, 1]) {
      // The car part of the same street starting here, and a car road of another name at the far end.
      const car = (at.get(key(r, end)) ?? []).find((o) => o !== r && o.k === 1 && nameOf(o.n) === name && o.o === 1 && key(o, 0) === key(r, end));
      const feeder = (at.get(key(r, 1 - end)) ?? []).some((o) => o.k <= 2 && nameOf(o.n) !== name);
      if (!car || !feeder) continue;
      r.k = 1;
      r.o = end ? 1 : -1;
      n++;
      break;
    }
  }
  return n;
}

/**
 * Lanes picked by place (unnamed: compact-map metres, the way's two ends' mean within `r` of `at`, at least `len` long) or by `name`,
 * made a lane with no pavements, paved wall to wall in brick of bond `hb` (1 人字纹), no kerb anywhere (`nw`):
 * - 沧浪亭街 before 沧浪亭 (二级清单「沧浪亭」, ISSUES B247): the street along the pond's north bank, from 人民路 to where it
 *   turns south, is grey brick laid herringbone over its whole width, one surface from the north side's walls to the stone
 *   rail at the water, no kerb (百度全景 2019-04 street_2019_h100, ground_2019_h120_p-35, fulang_2019_h200_x105; 2022-01
 *   overview_2022-01_h191). Cars may come down it (the survey car did, bridge_2022-01_h200_p-20); motorbikes and e-bikes
 *   stand parked along it. The core has it without a name (its roads[214]).
 * - 阔家头巷 before 网师园 (二级清单「网师园」, ISSUES B248): by its name, its whole length. A narrow lane paved down its
 *   middle in grey brick laid herringbone with cement and broken slabs either side, no asphalt, no pavement, no kerb
 *   (百度全景 2014-08 lane_2014_h90_x918, ground_2014_h90_p-30, hall_2014_h45_x923; its west part too, westlane_2014_h80_x797).
 *   Kept 4.5 m wide (LANE_WIDTHS) with cars: one stands parked in it (hall_2014_h45_x923), and 天薇巷 and 网师巷 join it.
 *   West of 网师园's tablet wall it is a walk (WALK_STRETCHES below).
 * - 网师巷 behind 网师园 (二级清单「网师园」第二批, ISSUES B249): grey brick laid herringbone from wall to wall, a strip of small
 *   square setts along one side, no asphalt, no pavement (百度全景 2014-05 north_2014_h180_x915, north_2014_h270_x927,
 *   north_2014_h270_x915). Width kept (LANE_WIDTHS 4.5 m); cars stand parked in it.
 */
const PLACED_LANES = [{ what: '沧浪亭街', at: [63, -853], r: 20, len: 120, hb: 1 }, { what: '阔家头巷', name: '阔家头巷', hb: 1 }, { what: '网师巷', name: '网师巷', hb: 1 }];

/**
 * Stretches of a named lane that are walks, not car lanes (k 3, 步行街 paving: square slabs), cut out of it by place:
 * - 阔家头巷 west of 网师园's tablet wall (二级清单「网师园」第二批, ISSUES B249; arch_2014_h250_x918, arch_2014_h215_x918,
 *   arch_2014_h285_z45): the wall stands across the lane, a square opening in it with two low stone posts; through it a
 *   walk of square slabs, grass to its south. The survey car stopped at the wall; the lane's west end (westlane_2014_h80_x779,
 *   x797) is a herringbone lane cars come into from 带城桥路. So from `east` (compact-map metres: three metres east of the tablet
 *   wall's face (the lane's end with cars clear of the wall and its posts by more than its half width), where src/world/wangshi.ts wangshiPlan finds the wall from this joint) to `westReal` (data/suzhou-core.json
 *   metres, warped: where the panoramas take the lane up again, core x 830) the lane is a walk; east of it the lane with
 *   cars ends at the wall (a dead end), west of it the lane carries on to 带城桥路.
 */
const WALK_STRETCHES = [{ what: '阔家头巷', name: '阔家头巷', east: [494.7, -757.4], westReal: [830, -1287] }];

/**
 * Cuts the WALK_STRETCHES out of their lanes (after classifyRoads; the compact map). The lane's piece keeps its place in
 * the list, the walk and what lies beyond go on the end (as lanePaving.mjs paveLanes). Returns what it did, for the log.
 */
export function cutWalkStretches(roads, nameOf, warp) {
  const out = [];
  for (const q of WALK_STRETCHES) {
    const lane = roads.filter((r) => r.k <= 2 && nameOf(r.n) === q.name);
    const along = (r, [x, y]) => {
      let best = null, t0 = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const L = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
        const dx = r.p[i + 2] - r.p[i], dy = r.p[i + 3] - r.p[i + 1], t = L ? Math.max(0, Math.min(1, ((x - r.p[i]) * dx + (y - r.p[i + 1]) * dy) / (L * L))) : 0;
        const d = Math.hypot(r.p[i] + dx * t - x, r.p[i + 1] + dy * t - y);
        if (!best || d < best.d) best = { d, s: t0 + t * L };
        t0 += L;
      }
      return best;
    };
    // (Each end onto the lane's line: the warped real point can lie a few metres off it, the town being squeezed.)
    const snap = ([x, y]) => {
      let best = null;
      for (const r of lane) for (let i = 0; i + 3 < r.p.length; i += 2) {
        const dx = r.p[i + 2] - r.p[i], dy = r.p[i + 3] - r.p[i + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - r.p[i]) * dx + (y - r.p[i + 1]) * dy) / L2));
        const px = r.p[i] + dx * t, py = r.p[i + 1] + dy * t, d = Math.hypot(px - x, py - y);
        if (!best || d < best.d) best = { d, pt: [px, py] };
      }
      return best && best.d < 8 ? best.pt : [x, y];
    };
    const west = snap(warp(...q.westReal)), E = snap(q.east);
    // Cut each piece of the lane where either end of the walk falls inside it; then every piece whose middle lies
    // between the two ends (along the line from one to the other, within 3 m of it) is the walk.
    const L = Math.hypot(west[0] - E[0], west[1] - E[1]), ex = (west[0] - E[0]) / L, ey = (west[1] - E[1]) / L;
    const between = (x, y) => { const t = (x - E[0]) * ex + (y - E[1]) * ey; return t > 0 && t < L && Math.abs(-(x - E[0]) * ey + (y - E[1]) * ex) < 3; };
    let cuts = 0;
    const walks = [];
    for (const r of lane) {
      const at = [E, west].map((pt) => along(r, pt)).filter((b) => b.d < 3 && b.s > 0.5 && b.s < lengthOf(r.p) - 0.5).map((b) => b.s).sort((a, b) => a - b);
      const parts = at.length ? cutWay(r.p, at) : [r.p];
      const made = parts.map((p) => ({ ...r, p }));
      const k = roads.indexOf(r);
      roads[k] = made[0];
      roads.push(...made.slice(1));
      cuts += made.length - 1;
      for (const m of made) { const n = m.p.length / 2, mi = Math.floor(n / 2) * 2, mx = n % 2 ? m.p[mi] : (m.p[mi - 2] + m.p[mi]) / 2, my = n % 2 ? m.p[mi + 1] : (m.p[mi - 1] + m.p[mi + 1]) / 2; if (between(mx, my)) walks.push(m); }
    }
    if (!walks.length) { out.push(`${q.what}：两头之间没有路段（${lane.map((o) => `(${o.p[0]},${o.p[1]})→(${o.p.at(-2)},${o.p.at(-1)})`).join('；')}，东头 (${E})，西头 (${west.map((v) => v.toFixed(1))})）`); continue; }
    let len = 0;
    for (const walk of walks) {
      walk.k = 3;
      walk.s = STD.PEDESTRIAN;
      for (const key of ['hb', 'hs', 'nw', 'o', 'f', 'fp', 'ln', 'pk', 'nt', 'ye']) delete walk[key];
      len += lengthOf(walk.p);
    }
    out.push(`${q.what} 步行段 ${walks.length} 段 ${len.toFixed(1)} m，切 ${cuts} 刀：${walks.map((w) => `(${w.p[0]},${w.p[1]})→(${w.p.at(-2)},${w.p.at(-1)})`).join('；')}`);
  }
  return out;
}
const lengthOf = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
const placedHere = (r, q) => {
  const n = r.p.length, mx = (r.p[0] + r.p[n - 2]) / 2, my = (r.p[1] + r.p[n - 1]) / 2;
  let len = 0;
  for (let i = 0; i + 3 < n; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
  return Math.hypot(mx - q.at[0], my - q.at[1]) < q.r && len >= q.len;
};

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
  const nearShopping = near(new Set(['观前街'])), nearCangjie = near(new Set(CANGJIE_LANES)), nearQuarter = near(new Set(['平江路', '山塘街']));
  // Where each paved part starts: the street's vertices shared with its cross street.
  const partFrom = new Map();
  for (const [name, part] of Object.entries(PAVED_CAR_PARTS)) {
    const cross = new Set(roads.filter((r) => nameOf(r.n) === part.eastOf).flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [`${v},${r.p[i + 1]}`]))));
    const xs = roads.filter((r) => nameOf(r.n) === name).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && cross.has(`${v},${r.p[i + 1]}`) ? [v] : [])));
    if (xs.length) partFrom.set(name, Math.max(...xs));
  }
  // And where a narrow part begins (the shared vertex's x).
  const narrowFrom = new Map();
  for (const [name, part] of Object.entries(PAVED_CAR_PARTS)) {
    if (!part.narrow) continue;
    const cross = new Set(roads.filter((r) => nameOf(r.n) === part.narrow.westOf).flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [`${v},${r.p[i + 1]}`]))));
    const xs = roads.filter((r) => nameOf(r.n) === name).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && cross.has(`${v},${r.p[i + 1]}`) ? [v] : [])));
    if (xs.length) narrowFrom.set(name, Math.min(...xs));
  }
  const pavedCar = (r, name) => {
    if (r.k !== 1) return null;
    if (PAVED_CAR_STREETS[name]) return PAVED_CAR_STREETS[name];
    const x = partFrom.get(name);
    if (x === undefined) return null;
    let mx = 0;
    for (let i = 0; i < r.p.length; i += 2) mx += r.p[i];
    mx /= r.p.length / 2;
    if (mx <= x) return null;
    const nx = narrowFrom.get(name);
    return nx !== undefined && mx < nx ? PAVED_CAR_PARTS[name].narrow.w : PAVED_CAR_PARTS[name].w;
  };
  /** Whether a paved car street's piece lies in its narrow part, where that part is a lane (`narrow.lane`). */
  const narrowLane = (r, name) => {
    const nx = narrowFrom.get(name);
    if (nx === undefined || !PAVED_CAR_PARTS[name]?.narrow?.lane) return false;
    let mx = 0;
    for (let i = 0; i < r.p.length; i += 2) mx += r.p[i];
    return mx / (r.p.length / 2) < nx;
  };
  // A lane in parts is cut where it meets the cross streets the parts run between, so each way lies in one part.
  for (const [name, parts] of Object.entries(LANE_PARTS)) {
    const cuts = new Set();
    for (const part of parts) for (const cross of [part.from, part.to]) {
      if (!cross) continue;
      for (const r of roads) if (nameOf(r.n) === cross) for (let i = 0; i < r.p.length; i += 2) cuts.add(`${r.p[i]},${r.p[i + 1]}`);
    }
    const yCuts = parts.flatMap((part) => [part.yMin, part.yMax]).filter((y) => y !== undefined);
    for (const r of roads) if (nameOf(r.n) === name) for (let i = 2; i + 2 < r.p.length; i += 2) if (yCuts.some((y) => Math.abs(r.p[i + 1] - y) < 3)) cuts.add(`${r.p[i]},${r.p[i + 1]}`);
    for (let k = 0; k < roads.length; k++) {
      const r = roads[k];
      if (nameOf(r.n) !== name) continue;
      for (let i = 2; i + 2 < r.p.length; i += 2) {
        if (!cuts.has(`${r.p[i]},${r.p[i + 1]}`)) continue;
        roads.splice(k + 1, 0, { ...r, p: r.p.slice(i) });
        r.p = r.p.slice(0, i + 2);
        break;
      }
    }
  }
  // The car-free parts of paved car streets become pedestrian streets (no cars, no one-way).
  for (const [name, part] of Object.entries(CAR_FREE_PARTS)) {
    const at = new Set(roads.filter((r) => nameOf(r.n) === part.northOf).flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [`${v},${r.p[i + 1]}`]))));
    const ys = roads.filter((r) => nameOf(r.n) === name).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 1 && at.has(`${r.p[i - 1]},${v}`) ? [v] : [])));
    if (!ys.length) continue;
    const y0 = Math.max(...ys);
    for (const r of roads) {
      if (nameOf(r.n) !== name || r.k > 3) continue;
      if ((r.p[1] + r.p[r.p.length - 1]) / 2 <= y0) continue;
      r.k = 3;
      delete r.o;
    }
  }
  // Where each lane's parts meet their cross streets (x of the shared vertex).
  const crossAt = (name, cross) => {
    const at = new Set(roads.filter((r) => nameOf(r.n) === cross).flatMap((r) => r.p.flatMap((v, i) => (i % 2 ? [] : [`${v},${r.p[i + 1]}`]))));
    const xs = roads.filter((r) => nameOf(r.n) === name).flatMap((r) => r.p.flatMap((v, i) => (i % 2 === 0 && at.has(`${v},${r.p[i + 1]}`) ? [v] : [])));
    return xs.length ? Math.min(...xs) : undefined;
  };
  const partBounds = new Map(Object.entries(LANE_PARTS).map(([name, parts]) => [name, parts.map((p) => [p.from ? crossAt(name, p.from) : -Infinity, p.to ? crossAt(name, p.to) : Infinity])]));
  const lanePart = (r, name) => {
    const bounds = partBounds.get(name);
    if (!bounds || r.k > 2) return null;
    // Between its ends (cut at the parts' cross streets above), not the mean of its bends: 专诸巷 bends out to 金门路.
    const mx = (r.p[0] + r.p[r.p.length - 2]) / 2, my = (r.p[1] + r.p[r.p.length - 1]) / 2;
    const i = bounds.findIndex(([a, b], k) => {
      const part = LANE_PARTS[name][k];
      if (part.yMin !== undefined || part.yMax !== undefined) return my > (part.yMin ?? -Infinity) && my < (part.yMax ?? Infinity);
      return a !== undefined && b !== undefined && mx > a && mx < b;
    });
    return i < 0 ? null : LANE_PARTS[name][i];
  };
  const stats = { 大马路: 0, 小马路: 0, 小巷: 0, 步行街: 0, 石板路: 0, 老巷: 0, widened: 0 };
  const placedHits = [];
  const label = ['大马路', '小马路', '小巷', '步行街', '石板路', '老巷'];
  for (const r of roads) {
    const name = nameOf(r.n);
    delete r.s;
    delete r.hb;
    delete r.nt;
    delete r.ye;
    if (r.k <= 2 && BARRIER_BRIDGES.has(name)) r.nt = 1;
    const pl = r.k === 1 ? PAVED_LANE_PARTS[name] : undefined;
    if (pl && (r.p[1] + r.p[r.p.length - 1]) / 2 > pl.northOf) {
      r.s = STD.LANE;
      if (r.w !== pl.w) { r.w = pl.w; stats.widened++; }
      stats.小巷++;
      continue;
    }
    if (r.k === 0 || MAIN_STREETS.has(name)) r.s = STD.MAIN;
    else if (pavedCar(r, name) && narrowLane(r, name)) {
      r.s = STD.LANE;
      if (r.w !== pavedCar(r, name)) { r.w = pavedCar(r, name); stats.widened++; }
      stats.小巷++;
      continue;
    } else if (pavedCar(r, name)) r.s = STD.PEDESTRIAN;
    else if (r.k === 1) r.s = !LANE_STREETS.has(name) && (/(街|路)$/.test(name) || LANE_NAMED_STREETS.has(name) || r.w >= 11 || (!name && r.w >= 9.9)) ? STD.STREET : STD.LANE;
    else if (r.k === 2) r.s = STREET_LANES.has(name) ? STD.STREET : STD.LANE;
    else if (r.k === 3) r.s = STONE_STREETS.has(name) ? STD.STONE : PEDESTRIAN_STREETS.has(name) || (!name && (nearShopping(r, SHOPPING_REACH) || nearCangjie(r, CANGJIE_REACH))) ? STD.PEDESTRIAN : STD.STONE;
    if (r.s === STD.LANE && (OLD_LANES.has(name) || (r.w < 5.5 && !ASPHALT_LANES.has(name) && nearQuarter(r, QUARTER_REACH)))) r.s = STD.OLD_LANE;
    const placed = r.k <= 2 ? PLACED_LANES.find((q) => (q.name ? name === q.name : !name && placedHere(r, q))) : undefined;
    if (placed) {
      // (By place, no name in the data: 沧浪亭街 before 沧浪亭; or by name: 阔家头巷 before 网师园. PLACED_LANES.)
      r.s = STD.LANE;
      r.nw = 1;
      r.hb = placed.hb;
      // (A named one keeps its width from LANE_WIDTHS, as below: the branch ends here.)
      if (name && LANE_WIDTHS[name] && r.w !== LANE_WIDTHS[name]) { r.w = LANE_WIDTHS[name]; stats.widened++; }
      stats.小巷++;
      placedHits.push(`${placed.what} (${r.p[0]},${r.p[1]})→(${r.p.at(-2)},${r.p.at(-1)})`);
      continue;
    }
    const part = r.w >= 4.5 ? lanePart(r, name) : null;
    if (part) {
      r.s = part.s;
      if (part.w !== r.w) { r.w = part.w; stats.widened++; }
      // Too narrow for cars: a lane for people and e-bikes, both ways.
      if (part.w < 4.5 || part.twoWay) delete r.o;
      if (part.f && r.o) { r.f = part.f; r.fp = 1; }
      if (part.brick) r.hb = 1;
      stats[label[r.s]]++;
      continue;
    }
    if (r.s === undefined) continue;
    stats[label[r.s]]++;
    const w = pavedCar(r, name) ?? WIDTHS[name] ?? (MAIN_STREETS.has(name) && !r.o && !r.u && r.w < MAIN_TWO_WAY ? MAIN_TWO_WAY : null);
    if (w && w !== r.w) { r.w = w; stats.widened++; }
    if (r.s === STD.OLD_LANE && OLD_LANE_WIDTHS[name] && r.w !== OLD_LANE_WIDTHS[name]) { r.w = OLD_LANE_WIDTHS[name]; stats.widened++; }
    if (r.k <= 2 && BEHIND_CAR_FREE.has(name)) r.nt = 1;
    const campus = r.s === STD.LANE && r.k <= 2 ? CAMPUS_LANES[name] : undefined;
    if (campus) {
      if (r.w !== campus.w) { r.w = campus.w; stats.widened++; }
      r.nt = 1;
      if (campus.ye) r.ye = 1;
    }
    if (!r.ye && r.k <= 2 && NO_WAITING.has(name)) r.ye = 2;
    if (r.s === STD.LANE && LANE_WIDTHS[name] && r.w !== LANE_WIDTHS[name]) {
      r.w = LANE_WIDTHS[name];
      // Too narrow for cars: a lane for people and e-bikes, both ways.
      if (r.w < 4.5) delete r.o;
      stats.widened++;
    }
  }
  stats.placed = placedHits;
  return stats;
}

/**
 * Motor lanes each way, as seen in the panorama (百度全景; the grid sweep, ISSUES R55). Overrides what the road's kind
 * and width give (laneCounts). Only roads checked against a panorama go here.
 */
const LANES = {};

/**
 * Sets `ln` (motor lanes each way, src/world/turnLanes.ts carLanes) on the roads cars drive whose widths are the map's,
 * so a street keeps one count along its whole length (ISSUES R55): the count its width gives, by length the commonest
 * over the street's pieces, then by its kind — a 小马路 one lane each way, a 大马路 at least two — then LANES. No piece
 * takes more lanes than fit at 2.6 m each. Inside the moat only: outside it the standard was never laid down road by
 * road (阊胥路 and 莫邪路 along the moat are taken for 小马路 by their class). Left to their width: unnamed roads, and the streets in `measured`, whose
 * carriageways streetProfiles.mjs laid out section by section from the panorama (养育巷 one lane each way between its
 * belts, two at 干将路; 景德路 one, then two west of 学士街) — their widths already give the right count.
 */
/**
 * Marks the far-bank approaches moatCrossings.mjs cuts off a moat bridge's way (丙1, ISSUES R88): ordinary road now, but
 * laneCounts leaves them out as it did while they were the bridge's. A symbol, so it never reaches the map.
 */
export const FAR_BANK = Symbol('far bank');
/**
 * Marks the pieces only the 丙1 cuts make (the far bank's deck end, the crossings on land, ISSUES R88): they stay last
 * in the road list (roadNetwork's addRoad puts other roads before them, stationSquare clears them apart), so every road
 * keeps the number it had before 丙1 and only those pieces are new numbers at the end. A symbol: never in the map.
 */
export const LATE_ROAD = Symbol('late road');

export function laneCounts(roads, nameOf, measured = new Set(), inTown = () => true) {
  const width = (r) => (r.o ? r.w - (r.f ?? 0) - (r.v ?? 0) : r.w / 2);
  // Parking bays (R56), once the streets have their final kind (庆元坊 is made a street after classifyRoads).
  for (const r of roads) if (KERB_PARKING.has(nameOf(r.n)) && !r.o && r.s === STD.STREET && !r.lt) r.pk = 1;
  const groups = new Map();
  for (const r of roads) {
    // (Nor a moat bridge's far-bank approach, FAR_BANK: once part of its bridge way, b, ISSUES R88.)
    if (r.b || r[FAR_BANK] || r.u || r.k > 1 || r.w < 4.5 || !nameOf(r.n)) continue;
    if (r.s !== STD.MAIN && r.s !== STD.STREET) continue;
    // (A piece whose count a 路面表 set, lt: build-mini's cutByRoadTables, R65.)
    if (r.lt) continue;
    if (measured.has(nameOf(r.n)) && LANES[nameOf(r.n)] == null) continue;
    // (Its one-way carriageways apart from its two-way stretches: 莫邪路 is both.)
    const key = `${nameOf(r.n)}|${r.s}|${r.o ? 1 : 0}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const stats = { roads: 0, pieces: 0, changed: 0 };
  for (const [key, list] of groups) {
    const [name, s] = key.split('|');
    const votes = new Map();
    for (const r of list) {
      let L = 0;
      for (let i = 2; i < r.p.length; i += 2) L += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
      const n = Math.max(1, Math.floor(width(r) / 3.2));
      votes.set(n, (votes.get(n) ?? 0) + L);
    }
    let n = [...votes].sort((a, b) => b[1] - a[1])[0][0];
    // (Inside the moat only: outside it the standard was never laid down road by road, and a count held along a road
    // put lanes against the houses where it narrows, 平泉路 and 娄门路 in walls-on-carriageways.)
    const town = list.every((r) => inTown(r.p[0], r.p[1]) && inTown(r.p[r.p.length - 2], r.p[r.p.length - 1]));
    if (!town) continue;
    n = +s === STD.STREET ? 1 : Math.max(2, n);
    if (LANES[name] != null) n = LANES[name];
    stats.roads++;
    for (const r of list) {
      const fit = Math.max(1, Math.floor(width(r) / 2.6));
      const ln = Math.min(n, fit);
      if (ln !== Math.max(1, Math.floor(width(r) / 3.2))) stats.changed++;
      r.ln = ln;
      stats.pieces++;
    }
  }
  return stats;
}
