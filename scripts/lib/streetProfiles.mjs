// Real cross-sections and frontages of named streets, section by section,
// read off Baidu street view (百度全景, 2021-2022). A street is cut into
// sections at its cross streets; each section says how the carriageway is
// laid out (what divides the two directions, how the non-motor lane is split
// off, which trees line it) and what stands along each side. build-mini.mjs
// applies the road part before the carriageways are pushed apart and lays
// out the frontages in place of the generic shophouse rows.

import { closestOnSegment, r1 } from './geometry.mjs';
import { frontOf } from './roadStandard.mjs';
import { TREE } from './streetscape.mjs';

/**
 * Section fields:
 * - until: the cross street where the section ends (the last runs to the road's end), or
 *   [a, b, f] for a point the fraction f of the way from cross street a to b.
 * - median: what divides the two carriageways: 'rail' a steel railing on the centre line,
 *   'paint' only the double yellow line, 'planters' a black railing with flower boxes in it (花箱护栏).
 * - split: how the non-motor lane is kept apart: 'paint' a solid white line, 'rail' a steel
 *   railing (机非隔离栏), 'belt' a planted strip (机非分隔带) `belt` metres wide, kerbed, with a
 *   hedge and trees.
 * - ways: { left, right }: fields that differ for the carriageway on that side (道前街's south
 *   half has a belt, its north half only a painted line). `walkTree`: the kind of tree in the
 *   pavement's pits, whatever the street's usual kind; `riverside`: the pavement is backed by a
 *   planted strip down to the river, not by houses (build-mini lays it out); `litter`: fallen
 *   ginkgo leaves left lying on the non-motor lane and the pavement (落叶缓扫).
 * - motor, lane: widths (m) of the motor lanes and of the non-motor lane, per carriageway (lane 0: none,
 *   the motor lanes run to the kerb).
 * - join: the two carriageways are drawn together to the median's width, over whatever the map leaves
 *   between them (新市路 east of 东大街: one plain road, the map's two ways some 9 m apart).
 * - kerbHedge: 'red' or 'green', a kerbed strip of shrubs along the kerb on the pavement, the street trees
 *   and lamps standing in it (新市路; greenBelts.ts, ISSUES B58).
 * - tree: what grows in the belt (null: only the hedge), treeScale how big; hedge 'red'
 *   for red-leaved shrubs instead of a green hedge. Belts carry the two-lantern lamps (宫灯),
 *   and the pavements beside them have no trees or lamps of their own (`walkTrees`: they keep
 *   them, 竹辉路's hedges have no trees); `bare` clears the pavements of a section without belts too.
 * - setback: { left, right }: that side's houses stand so much further back (桃花坞大街's shops behind their planters).
 * - left / right: frontage on each side, looking along the street from its start
 *   (人民路 starts at 南门: left is west, right is east). See FRONTAGE. malls: the names
 *   on the section's malls, in order; walls: a temple's wall along the front within
 *   `reach` of the named place, on one side.
 * - gates: a walled compound's gate on one side, `at` that far through the section (0..1):
 *   the opening `width` (m), whitewashed walls `wall` m either side running back `depth` m
 *   round a yard, and a hall at the back of it. The name goes on the gate's plaque.
 *
 * A street (or a section) with `lamps: 'lantern'` has the two-lantern lamps (宫灯) along its kerbs, not the
 * plain street lamp, and keeps them where its pavements are otherwise bare (人民路, 道前街: ISSUES B58).
 *
 * A street with `frontage: false` takes only the road part: its houses stay the generic rows (ROADMAP
 * phase 2 checks cross-sections; the frontages are phase 3's).
 *
 * A street with `layout: false` keeps its carriageways as build-mini lays them out (干将路, with
 * its river) and takes only the frontages. Where its carriageway dips into a cutting (乐桥), the
 * slip road running beside it at street level carries the frontage instead.
 *
 * A street with `fronts: true` (the 小马路, ISSUES B32) also keeps its road as it is and takes only the
 * frontages, on both sides of each of its ways (two-way or one-way) except where its other carriageway
 * runs, at the back of its pavement.
 *
 * A pedestrian street (`walk: true`, 观前街) is one line paved to the walls: it takes only the
 * frontages, on both sides of its line, right at the edge of the paving; lanes and other
 * pedestrian streets count as its cross streets.
 */
export const PROFILES = {
  人民路: {
    // From 南门 north to 平门. Lantern lamps all the way, in the belts or at the kerb (全景 2021-22).
    from: '南',
    lamps: 'lantern',
    sections: [
      // 南门商圈: big malls both sides, a steel railing down the middle, no trees to speak of.
      { name: '南门商圈', until: '竹辉路', median: 'rail', split: 'paint', motor: 7.3, lane: 2.6, tree: null, bare: true, left: ['mall'], right: ['mall', 'mall', 'office'],
        malls: [null, null, null, '宜必撕酒店'] },
      // 三元坊: the plane-tree boulevard, double yellow line, belts both sides; 文庙's ochre wall on the west.
      { name: '三元坊', until: '十全街', median: 'paint', split: 'belt', belt: 2.2, motor: 7.0, lane: 3.5, tree: TREE.PLANE,
        left: ['suzhou', 'suzhou', 'midrise'], right: ['suzhou', 'suzhou', 'suzhou', 'midrise'], walls: [{ near: '苏州文庙', reach: 95, side: 'left', color: 'ochre' }],
        // 苏州中学's gate (人民路 699号), north of 文庙: whitewashed walls with lattice windows, a hall behind.
        gates: [{ name: '江苏省苏州中学', at: 0.82, side: 'left', width: 6.4, wall: 13, depth: 24 }] },
      // 十全街 to 十梓街: the same boulevard past 苏州图书馆, white five- and six-storey blocks with shops under them.
      { name: '图书馆', until: '十梓街', median: 'paint', split: 'belt', belt: 2.2, motor: 7.0, lane: 3.5, tree: TREE.PLANE, left: ['midrise'], right: ['midrise', 'midrise', 'office'] },
      // 十梓街 to 乐桥: a railing in the middle now, belts of plane trees and camphors.
      { name: '十梓街—乐桥', until: '干将东路', median: 'rail', split: 'belt', belt: 2.0, motor: 7.0, lane: 3.5, tree: TREE.PLANE, left: ['midrise', 'office'], right: ['midrise'] },
      // 乐桥 to 察院场: the shopping stretch, malls and 仿古 blocks with wooden balconies; low hedges with young trees.
      { name: '乐桥—察院场', until: '景德路', median: 'rail', split: 'belt', belt: 1.6, motor: 7.0, lane: 3.8, tree: TREE.PLANE, treeScale: 0.62, left: ['fanggu', 'mall', 'fanggu'], right: ['fanggu', 'mall', 'mall'],
        // (人民商场 itself stands back at 北局, east of the road: build-mini's 观前街 section.)
        },
      // 察院场 north: 黄金大厦 and the banks, a railing, young camphors in the belts.
      { name: '察院场—因果巷', until: '因果巷', median: 'rail', split: 'belt', belt: 2.0, motor: 7.0, lane: 4.0, tree: TREE.CAMPHOR, treeScale: 0.8, left: ['office', 'midrise'], right: ['mall', 'midrise', 'office'] },
      // A green tunnel of camphors and planes, double yellow line, white blocks with grey eaves.
      { name: '因果巷—白塔西路', until: '白塔西路', median: 'paint', split: 'belt', belt: 2.2, motor: 7.0, lane: 3.5, tree: TREE.CAMPHOR, left: ['midrise', 'fanggu'], right: ['midrise', 'fanggu'] },
      // 白塔西路 to 桃花坞: railing, belts of green hedge with young plane trees in them (全景 2022-09, ISSUES B58;
      // the red-leaved flower beds were before), six-storey flats giving way to new three-storey 仿古 rows.
      // (D3, B122: as far as 装驾桥巷 white hotels and six-storey offices with blue glass among the 仿古 rows, 全景 2017-05,
      // 2022-09 人民路 #10–14; north of it both sides are one run of new three-storey 仿古 blocks, white walls, grey timber
      // frames and balconies, shops under them, to 西北街, #2–9 #17–18. The six-storey flats stood there till B122.)
      { name: '白塔西路—装驾桥巷', until: '装驾桥巷', median: 'rail', split: 'belt', belt: 1.6, motor: 7.0, lane: 3.5, tree: TREE.PLANE, treeScale: 0.75, left: ['midrise', 'fanggu', 'fanggu'], right: ['office', 'midrise', 'fanggu'] },
      { name: '装驾桥巷—桃花坞', until: '西北街', median: 'rail', split: 'belt', belt: 1.6, motor: 7.0, lane: 3.5, tree: TREE.PLANE, treeScale: 0.75, left: ['fanggu'], right: ['fanggu'] },
      // 北寺塔: the temple's yellow wall on the east, 仿古 houses and the silk museum on the west. A double yellow line,
      // kerbed belts of low hedge with young trees in them, a non-motor lane outside each; whitewashed plane trees and
      // lantern lamps in the pavements, in front of the wall too (全景 2016, 2022-09; ISSUES B29 B58 R43).
      // (C3, B127: for some 100 m north of the 西北街–桃花坞大街 crossing the road widens for its turning lanes, yellow
      // hatching down the middle, and has no belts: a grey steel railing along each kerb, no trees on the west pavement,
      // a few young whitewashed planes before the yellow wall; the belts begin again by 人民路 #6, 全景 2021-04, 2022-01,
      // 2022-09 #3–6. The belts' 1.6 m goes to the motor lanes, so the carriageway keeps its width and does not step
      // sideways where the section begins: with 7.3 it stepped 0.8 m, an S bend in the regression check.)
      // (r9: 0.167, not 0.2: the railed stretch ends at 现实 1380, where C3 路面表 9's belts begin; at 0.2 it ran on to 1395.)
      { name: '桃花坞口', until: ['西北街', '校场桥路', 0.167], median: 'paint', split: 'rail', motor: 8.9, lane: 2.6, tree: null, walkTree: TREE.PLANE, ways: { left: { walkTree: -1 } }, left: ['fanggu'], right: ['fanggu'], walls: [{ near: '北寺塔', reach: 70, side: 'right', color: 'yellow' }] },
      { name: '北寺塔', until: ['西北街', '校场桥路', 0.55], median: 'paint', split: 'belt', belt: 1.6, motor: 7.3, lane: 2.6, tree: TREE.PLANE, treeScale: 0.55, walkTrees: true, walkTree: TREE.PLANE, left: ['fanggu'], right: ['fanggu'], walls: [{ near: '北寺塔', reach: 70, side: 'right', color: 'yellow' }] },
      // (B122: the wall starts some 45 m north of 西北街; the temple's forecourt and its car park are before it, build-mini.)
      // On to 平门: plane trees again, double yellow line, two- and three-storey 仿古 rows.
      { name: '北寺塔—平门', median: 'paint', split: 'belt', belt: 2.2, motor: 7.0, lane: 3.5, tree: TREE.PLANE, left: ['fanggu', 'suzhou'], right: ['fanggu', 'suzhou', 'midrise'] },
    ],
  },
  // 临顿路, from 干将路 north to 齐门: two motor lanes each way on either side of a double yellow line,
  // belts of red-leaved shrubs (红叶石楠) with trees in them, a non-motor lane outside each belt
  // (百度全景, 2019). Shops along the east side; 临顿河 runs right behind the west pavement, so
  // nothing is built there. The map has it as one two-way way: build-mini divides it first.
  临顿路: {
    from: '南',
    sections: [
      // White blocks of five to eight storeys near 干将路 and the metro, big camphors in the belts. (观前街 is a
      // pedestrian street, not a cross street the axis finds: the section ends at 肖家巷 just south of it.)
      { name: '干将路—观前街', until: '肖家巷', median: 'paint', split: 'belt', belt: 1.8, motor: 7.0, lane: 3.5, tree: TREE.CAMPHOR, hedge: 'red',
        left: [], right: ['midrise', 'suzhou', 'office'] },
      // Two- and three-storey white 苏式 shops (稻香村, 七号仓), young trees in the belts.
      { name: '观前街—白塔东路', until: '白塔东路', median: 'paint', split: 'belt', belt: 1.8, motor: 7.0, lane: 3.5, tree: TREE.CAMPHOR, treeScale: 0.7, hedge: 'red',
        left: [], right: ['suzhou', 'fanggu', 'midrise'] },
      // Three-storey shop rows under grey eaves, and full-grown camphors.
      // (E3, B123: on the east three- to five-storey white walk-ups under grey eaves over shops (布丁酒店, FamilyMart),
      // a 仿古 one now and then; on the west big camphors along the river hide what is across it, 全景 2019-04 #1–11.)
      { name: '白塔东路—齐门', median: 'paint', split: 'belt', belt: 1.6, motor: 7.0, lane: 3.5, tree: TREE.CAMPHOR, hedge: 'red',
        left: [], right: ['walkup', 'fanggu', 'walkup', 'suzhou'] },
    ],
  },
  // 干将路 was rebuilt in the 1990s as two carriageways either side of 干将河 (两路夹一河), lined
  // with white four- to six-storey blocks under grey hipped roofs, shops in their ground floors.
  // Both halves start at their west end: left is the north side, right the south.
  干将西路: {
    from: '西',
    layout: false,
    sections: [
      { name: '学士街以西', until: '学士街', left: ['ganjiang', 'midrise'], right: ['ganjiang', 'midrise'] },
      // White blocks with shops, an institute with a colonnade on the north side.
      { name: '学士街—养育巷', until: '养育巷', left: ['ganjiang', 'office', 'midrise'], right: ['ganjiang'] },
      // Walk-ups with shops under big camphors on the north side; six-storey office blocks to the south.
      { name: '养育巷—三山街', until: '三山街', left: ['midrise', 'ganjiang'], right: ['ganjiang', 'ganjiang', 'office'] },
      // 乐桥's north-west corner: low new 仿古 shops (艺术苏州, HUAWEI) along the slip road; 怡园 to the south.
      { name: '三山街—乐桥', left: ['suzhou'], right: ['ganjiang'] },
    ],
  },
  干将东路: {
    from: '西',
    layout: false,
    sections: [
      // 乐桥's north-east corner is 乐乡饭店, seven storeys of brown timber balconies; a white hotel opposite.
      { name: '乐桥东', until: '锦帆路', left: ['lexiang'], right: ['ganjiang'] },
      { name: '锦帆路—五卅路', until: '五卅路', left: ['ganjiang', 'midrise'], right: ['ganjiang', 'office'] },
      // 仿古 blocks with 观音兜 gables and a covered walkway toward 临顿路.
      { name: '五卅路—临顿路', until: '临顿路', left: ['fanggu', 'ganjiang'], right: ['ganjiang'] },
      { name: '临顿路—平江路', until: '石匠弄', left: ['ganjiang', 'midrise'], right: ['ganjiang', 'midrise'] },
      // 市一中's louvred block on the north side.
      { name: '平江路—仓街', until: '仓街', left: ['office', 'ganjiang'], right: ['ganjiang'] },
      // East of 仓街 the river runs along the south kerb, 苏州大学 beyond it.
      { name: '仓街—相门', left: ['suzhou'], right: [] },
    ],
  },
  // 观前街, from 察院场 (人民路) east to 醋坊桥 (临顿路), as street view shows it (百度全景 2016, 2019):
  // granite paved from shopfront to shopfront, department stores and gold shops at the west end, then
  // 苏式 arcades under grey pent roofs, 玄妙观's forecourt, and 民国 fronts and 仿古 restaurants to the
  // east. Left is the north side, right the south. (The forecourt, 人民商场 and 开明大戏院 are laid out by
  // build-mini's 观前街 section first.)
  观前街: {
    from: '西',
    walk: true,
    sections: [
      // 察院场 to 邵磨针巷: four- to six-storey stores, the gold shops (龙凤金店, 恒孚银楼) in red and maroon.
      { name: '察院场—邵磨针巷', until: '平安坊', left: ['store', 'shop'], right: ['store', 'shop'] },
      // Brand stores (海澜之家, 百衣百顺, Baleno), modern blocks of three to five storeys.
      { name: '邵磨针巷—北局', until: '步行街', left: ['shop', 'store'], right: ['store', 'shop'] },
      // ZARA's five storeys and the Apple shop on the north; 新华书店 and smaller shops on the south.
      { name: '北局—大成坊', until: '大成坊', left: ['store'], right: ['shop', 'arcade'] },
      // 乾泰祥 under its pent roof; arcades on square white columns and the McDonald's block opposite.
      { name: '大成坊—西脚门', until: '西脚门', left: ['arcade', 'store'], right: ['arcade', 'shop'] },
      // 玄妙观's forecourt on the north; 三万昌茶馆's red lattice and the old brands on the south.
      { name: '玄妙观', until: '东脚门', left: [], right: ['loft', 'arcade'] },
      // Two-storey white 苏式 rows with lattice balconies over arcades (森马, 以纯).
      { name: '东脚门—洙泗巷', until: '洙泗巷', left: ['arcade', 'loft'], right: ['arcade', 'shop'] },
      // 民国 fronts with balustrades (真维斯), 仿古 restaurants hung with lanterns, 观前街1号 by the bridge.
      { name: '洙泗巷—醋坊桥', left: ['minguo', 'loft', 'shop'], right: ['loft', 'minguo'] },
    ],
  },
  // 太监弄, the food street south of 观前街, from 邵磨针巷 east to 宫巷 (百度全景 2014, 2016): 人民商场
  // along the south side of its west end, then two- and three-storey 仿古 restaurants (松鹤楼, 得月楼,
  // 王四酒家) with timber balconies and hanging signs. Left is the north side.
  太监弄: {
    from: '西',
    walk: true,
    sections: [
      { name: '人民商场', until: '北局一弄', left: ['shop'], right: [] },
      { name: '美食街', left: ['loft'], right: ['loft'] },
    ],
  },
  // 竹辉路, from 相王路 (the east end, over the moat) west to 人民路 (百度全景 2020-03, 2021-04; dug up for
  // the metro in 2022): one carriageway either side of a double yellow line, two motor lanes each way. East
  // of 相王路 the non-motor lanes are only painted off; west of it a low hedge (about 1.5 m, kerbed; red-leaved
  // as far as 带城桥路) keeps them apart. Big camphors in the pavements all the way, their crowns meeting
  // over the road (in full leaf in April, when the plane trees elsewhere are bare: ISSUES B58). Road only (R29).
  // Frontages (全景 2017-2022, ISSUES B31): four- to six-storey white walk-ups with shops under them most of the
  // way; 竹辉饭店's long white compound walls, then white three- and four-storey blocks at 带城桥路. Left is south.
  竹辉路: {
    from: '东',
    sections: [
      { name: '相王路以东', until: '相王路', median: 'paint', split: 'paint', motor: 7.0, lane: 2.6, join: true, walkTree: TREE.CAMPHOR, left: ['midrise'], right: ['midrise'] },
      // 竹辉饭店's long white wall along the north side (全景 2017-05, B37).
      { name: '相王路—带城桥路', until: '带城桥路', median: 'paint', split: 'belt', belt: 1.5, motor: 7.0, lane: 2.6, tree: null, hedge: 'red', walkTrees: true, walkTree: TREE.CAMPHOR, left: ['midrise', 'suzhou'], right: ['wall', 'wall', 'midrise'] },
      { name: '带城桥路—人民路', median: 'paint', split: 'belt', belt: 1.5, motor: 7.0, lane: 2.6, tree: null, walkTrees: true, walkTree: TREE.CAMPHOR, left: ['midrise', 'suzhou'], right: ['midrise', 'suzhou', 'office'] },
    ],
  },
  // 凤凰街, from 干将路 south to 十全街 (百度全景 2022-01, 2022-09): one yellow line down the middle, a kerbed
  // belt of hedge (green and red-leaved) each side, and outside it a wide non-motor lane where cars park.
  // North of 十梓街 two motor lanes each way and young ginkgos in the belts; south of it one lane each way,
  // the plane trees in the pavements. Road only (ISSUES R29).
  // Frontages (全景 2017-2022, B31): three- and four-storey white shop rows under grey eaves and five-storey white
  // blocks; south of 十梓街 three-storey 仿古 rows too. Left is west.
  凤凰街: {
    from: '北',
    sections: [
      { name: '干将路—十梓街', until: '十梓街', median: 'paint', split: 'belt', belt: 1.6, motor: 7.0, lane: 3.5, tree: TREE.GINKGO, treeScale: 0.7, left: ['suzhou', 'midrise'], right: ['suzhou', 'midrise'] },
      { name: '十梓街—十全街', median: 'paint', split: 'belt', belt: 1.6, motor: 3.8, lane: 3.5, tree: null, walkTrees: true, left: ['fanggu', 'suzhou'], right: ['suzhou', 'fanggu', 'midrise'] },
    ],
  },
  // 新市路, from 新市桥 (the west end, over the moat) east to 人民路 (百度全景 2021-04): one carriageway,
  // double yellow line. To 东大街 two motor lanes each way running to the kerb, no non-motor lane, a hedge of
  // red-leaved shrubs along the kerb with the pollarded plane trees and the tall grey lamps in it (B58); east
  // of 东大街 one lane each way, no trees, hoardings round a building site. Road only (ISSUES R29).
  // Frontages (全景 2021-22, B31): new 苏式 two- and three-storey white houses under grey roofs and white
  // blocks to 东大街; east of it the six-storey walk-ups of the 1980s. Left is north.
  新市路: {
    from: '西',
    sections: [
      // (One carriageway, no island between the directions: the map's two ways are drawn together, R43.)
      { name: '新市桥—东大街', until: '东大街', median: 'paint', split: 'paint', motor: 7.0, lane: 0, join: true, kerbHedge: 'red', walkTree: TREE.PLANE, left: ['suzhou', 'midrise'], right: ['suzhou', 'midrise'] },
      // (Two lanes and cars parked along both kerbs, some 12 m in all, no trees: 全景 2021-04, ISSUES R48. Just under
      // 6 m a carriageway, or applyRoadProfiles would take the map's narrower ways here for slip roads.)
      { name: '东大街—人民路', median: 'paint', split: 'paint', motor: 5.8, lane: 0, join: true, walkTree: -1, left: ['midrise'], right: ['midrise'] },
    ],
  },
  // 养育巷, from 景德路 south to 道前街 (百度全景 2020-03, 2022-09): one motor lane each way either side of a
  // yellow line, a kerbed belt of hedge with big camphors each side and a side lane outside it where cars
  // park and bikes ride; 2.5 m belts north of 干将路, about 1.8 m south of it. For some 50 m either side of
  // 干将路 the street opens out to two lanes each way with railings at the kerbs and no belts. The map has it
  // as one two-way way: build-mini divides it first (as 临顿路). Road only (ISSUES R29).
  // Frontages (全景 2015-2022, B31): three- and four-storey white shop rows, six-storey office blocks by 干将路,
  // new 苏式 two- and three-storey houses towards 道前街. Left is east.
  养育巷: {
    from: '北',
    sections: [
      // (The opening-out for 干将路 starts at 吴直殿巷: 全景 2022-09, R43.)
      // (B117: the belts' trees are planes, bare in 全景 2020-03 #2, their trunks whitewashed, 2017–22.)
      // (R70: the belts run on some 30 m past 吴直殿巷 — a wide gap for the lanes at 吴直殿巷, the belt's end at
      // 现实 y -325, 全景 0900290012220908104307712AP 2022-09; C6 路面表 10.)
      // (0.2 kept: at 0.3 (r9) and 0.41 (r10) C6 路面表 10's belts reached 现实 -325, but the carriageways bent an S at
      // (-397,-197) (-386,-212) both times — the belt-to-rail step stayed by 无名27's mouth whatever the fraction; R75, unfinished.)
      { name: '景德路—吴直殿巷', until: ['吴直殿巷', '干将西路', 0.2], median: 'paint', split: 'belt', belt: 2.5, motor: 4.0, lane: 3.5, tree: TREE.PLANE_STREET, left: ['suzhou', 'midrise'], right: ['suzhou', 'midrise'] },
      // (R70: two lanes each way, then a blue-grey steel railing on the carriageway's edge line and 2.5–3 m behind
      // it where bikes ride and e-bikes park, big camphors in the pavement: 全景 0900290012220908134943420AP,
      // 0900290012220908104101833AP 2022-09; C6 路面表 11、13. The carriageway keeps the 7 m it had: a lane of 2.4 m
      // out of it, not on top, or the corner block at 无名27's mouth gave way to the wider street, R70.)
      { name: '干将路口', until: '花街巷', median: 'paint', split: 'rail', motor: 4.6, lane: 2.4, walkTree: TREE.CAMPHOR, left: ['office', 'midrise'], right: ['office', 'midrise'] },
      { name: '花街巷—道前街', median: 'paint', split: 'belt', belt: 1.8, motor: 4.0, lane: 3.0, tree: TREE.CAMPHOR, left: ['suzhou', 'midrise'], right: ['suzhou', 'midrise'] },
    ],
  },
  // Four more streets laid out like 养育巷 (三块板), each divided by build-mini first (ISSUES R29). Frontages
// (全景 2017-2022, ISSUES B32): two- and three-storey white 苏式 shop rows and white walk-ups of three to five
// storeys, shops under them; 齐门路 is white compound walls and trees (B37).
  // 中街路, from 景德路 north to 桃花坞大街 (百度全景 2020-03, 2022-09): south of 西墙角 a yellow line, one lane
  // each way, kerbed hedge belts with whitewashed plane trees (a camphor here and there) and side lanes where cars
  // park; north of it a plain wide road (trees: 2020-03, ISSUES G8).
  中街路: {
    from: '南',
    sections: [
      { name: '景德路—西墙角', until: '西墙角', median: 'paint', split: 'belt', belt: 1.8, motor: 3.8, lane: 3.5, tree: TREE.PLANE, left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] },
      // (B3, B132, 全景 2022-09 #1–5: the 桃花坞 quarter being rebuilt on both sides, a long dark green hoarding under
      // big camphors (SWEEP_FINDS), nothing built along it; the east side's car park and a tiled white wall by the bridge.)
      // (B3 second re-sweep, 2022-09 #1, #4, 中街路-1巷: one yellow line, not two, and parked cars in white bays along
      // both kerbs before the hoardings; build-mini draws the pair together, `m` 2 and `pk`.)
      { name: '西墙角—桃花坞大街', median: 'paint', split: 'paint', motor: 5.0, lane: 0, walkTree: TREE.CAMPHOR, left: [], right: [] },
    ],
  },
  // 司前街, from 道前街 south to 书院巷 (2020-03, 2022-01): two lanes each way at the 道前街 crossing, then one
  // lane each way between belts of red-leaved hedge with plane trees, side lanes outside.
  司前街: {
    from: '北',
    sections: [
      { name: '道前街口', until: '西善长巷', median: 'paint', split: 'paint', motor: 7.0, lane: 0, left: ['walkup', 'suzhou'], right: ['walkup', 'suzhou'] },
      { name: '西善长巷—书院巷', median: 'paint', split: 'belt', belt: 1.8, motor: 3.8, lane: 3.5, tree: TREE.PLANE, hedge: 'red', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] },
    ],
  },
  // 东大街, from 书院巷 south to 新市路 between belts of red-leaved hedge with whitewashed plane trees and side
  // lanes (2020-03, 2022; trees ISSUES G8);
  // south of 新市路 a plain two-way road to 西二路, then a lane (not divided: 小巷).
  东大街: {
    from: '北',
    sections: [
      { name: '书院巷—新市路', until: '新市路', median: 'paint', split: 'belt', belt: 1.8, motor: 3.8, lane: 3.0, tree: TREE.PLANE, hedge: 'red', left: ['walkup', 'suzhou'], right: ['walkup', 'suzhou'] },
      { name: '新市路—西二路', median: 'paint', split: 'paint', motor: 4.5, lane: 0, left: ['suzhou'], right: ['suzhou'] },
    ],
  },
  // 齐门路, from 临顿路 north to 齐门 (2019-04): two lanes each way either side of a yellow line, hedge belts
  // with trees as far as 北园路, a side lane where cars park outside the west belt, only the pavement outside
  // the east one (苏州博物馆's wall, shops); north of 北园路 no belts. It carries straight on from 临顿路, and
  // moves west past the museum in the squeezed map: build-mini divides the two together (R30, R42).
  齐门路: {
    from: '南',
    sections: [
      { name: '临顿路—北园路', until: '北园路', median: 'paint', split: 'belt', belt: 1.8, motor: 7.0, lane: 3.0, tree: TREE.CAMPHOR,
        ways: { right: { lane: 0 } }, left: ['wall', 'suzhou'], right: ['wall'] },
      { name: '北园路—齐门', median: 'paint', split: 'paint', motor: 7.0, lane: 0, left: ['wall', 'walkup'], right: ['wall', 'walkup'] },
    ],
  },
  // 景德路, from 人民路 west to 景德桥 (2020-03, 2022): as far as 学士街 one lane each way between hedge belts
  // with camphors, side lanes outside; west of it two lanes each way, a double yellow line, no belts.
  景德路: {
    from: '东',
    sections: [
      { name: '人民路—学士街', until: '学士街', median: 'paint', split: 'belt', belt: 1.8, motor: 3.8, lane: 3.0, tree: TREE.CAMPHOR, left: ['walkup', 'midrise'], right: ['walkup', 'midrise'] },
      { name: '学士街—景德桥', median: 'paint', split: 'paint', motor: 7.0, lane: 0, left: ['walkup', 'suzhou'], right: ['walkup', 'suzhou'] },
    ],
  },
  // 带城桥路, from 竹辉路 north to 十梓街 (百度全景 2022): a steel railing down the middle, one motor lane each way
  // and a non-motor lane painted off along each kerb; plane trees in the pavements (ISSUES R30). White offices of
  // three and four storeys and new 苏式 compounds (B32).
  带城桥路: {
    from: '南',
    sections: [{ name: '竹辉路—十梓街', median: 'rail', split: 'paint', motor: 3.8, lane: 2.5, walkTree: TREE.PLANE, left: ['walkup', 'suzhou'], right: ['walkup', 'suzhou'] }],
  },
  // (Last, so the streets before it keep the frontages their seeds gave them.)
  // 道前街, from 饮马桥 (人民路) west to 胥门 (百度全景 2022-09; 2021-04 while the belt was being
  // planted). Two motor lanes each way either side of a black railing with flower boxes in it. A
  // river runs along the whole south side, 15-20 m off: the south pavement is lined with old
  // ginkgos (银杏) with whitewashed trunks and backed by a strip of lawn and shrubs down to the water,
  // the houses on the far bank. That carriageway has its non-motor lane behind a steel railing near
  // 饮马桥, behind a belt of green shrubs with young staked ginkgos from 金狮河沿 on. The north half
  // only paints its non-motor lane off; camphors in the pavement, shops and offices behind. In the
  // ginkgo season (late November to early December) the leaves are left lying (落叶缓扫), deepest
  // in the landscape strip by 饮马桥. Left is the south side.
  道前街: {
    from: '东',
    lamps: 'lantern',
    sections: [
      // 饮马桥: the ginkgo landscape strip along the river; white five-storey blocks with shops and offices opposite.
      { name: '饮马桥', until: '金狮河沿', median: 'planters', split: 'paint', motor: 7.0, lane: 3.0, tree: null,
        ways: { left: { split: 'rail', lane: 3.5, riverside: true, litter: true }, right: { walkTree: TREE.CAMPHOR } },
        left: [], right: ['midrise', 'office', 'midrise'] },
      // Three-storey 苏式 shop rows, then the big white offices set back behind lawns.
      { name: '金狮河沿—养育巷', until: '养育巷', median: 'planters', split: 'paint', motor: 7.0, lane: 3.0, tree: null,
        ways: { left: { split: 'belt', belt: 2.0, lane: 3.5, tree: TREE.GINKGO_GOLD, treeScale: 0.6, riverside: true }, right: { walkTree: TREE.CAMPHOR } },
        left: [], right: ['fanggu', 'suzhou', 'office'] },
      // The glass corner block at 养育巷, then two-storey white shops and five-storey flats.
      // (西支家巷 stops short of 道前街 in the compact map: the section ends where it would meet it, 45% of the way on to 吉庆街.)
      { name: '养育巷—西支家巷', until: ['东支家巷', '吉庆街', 0.45], median: 'planters', split: 'paint', motor: 7.0, lane: 3.0, tree: null,
        ways: { left: { split: 'belt', belt: 2.0, lane: 3.5, tree: TREE.GINKGO_GOLD, treeScale: 0.6, riverside: true }, right: { walkTree: TREE.CAMPHOR } },
        left: [], right: ['mall', 'suzhou', 'midrise'] },
      // Whitewashed 苏式 houses and walls with lattice windows; the gardens across the river have little bridges.
      { name: '西支家巷—胥门', median: 'planters', split: 'paint', motor: 7.0, lane: 3.0, tree: null,
        ways: { left: { split: 'belt', belt: 2.0, lane: 3.5, tree: TREE.GINKGO_GOLD, treeScale: 0.6, riverside: true }, right: { walkTree: TREE.CAMPHOR } },
        left: [], right: ['suzhou', 'suzhou', 'midrise'] },
    ],
  },
  // The 小马路 in town (ISSUES B32), frontages only (`fronts`), the same on both sides; 百度全景 years and what
  // stands there. (清塘路, 东北街, 园林路 and 阊门西街 keep the generic rows: the moat's greenery, old one- and
  // two-storey timber shops; 阊门西街's panorama is a 2014 clearance.)
  // 2020-22: two- and three-storey white shop rows under grey tile eaves, dark shopfronts.
  十全街: { fronts: true, sections: [{ name: '十全街', left: ['suzhou', 'fanggu'], right: ['suzhou', 'fanggu'] }] },
  // 2020-22: white walk-ups of three to five storeys with shops, offices.
  十梓街: { fronts: true, sections: [{ name: '十梓街', left: ['walkup', 'midrise', 'office'], right: ['walkup', 'midrise', 'office'] }] },
  // 2020-22: two-storey 苏式 shop rows and white four-storey walk-ups.
  东中市: { fronts: true, sections: [{ name: '东中市', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] }] },
  // 2020-22: two- and three-storey white 苏式 shop rows.
  学士街: { fronts: true, sections: [{ name: '学士街', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] }] },
  // 2021-22: six- to eight-storey blocks and offices.
  // 南园北路 (全景 2021-04, ISSUES R48): two lanes each way to the kerb, a low kerbed hedge with lamps down the middle
  // (no `median`: the kerbed strip the map's two ways leave stays, and grows no street trees: streetscape.mjs).
  南园北路: { fronts: true, road: true, sections: [{ name: '南园北路', median: null, split: 'paint', motor: 7.5, lane: 0, left: ['midrise', 'office'], right: ['midrise', 'office'] }] },
  // 2017-22: white three- and four-storey houses by 阊门.
  金门路: { fronts: true, sections: [{ name: '金门路', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] }] },
  // 2019: white walls, new 苏式 compounds and white walk-ups.
  // F1 (全景 2019-04, ISSUES B114): toward 百家巷 white walls under grey tiles with bamboo behind them both sides; from
  // 百家巷 east the north side is 政园小区 and the old workshops (build-mini's QUARTERS lines it), the south side a long
  // hoarding, walls and two-storey sheds.
  北园路: { fronts: true, from: '西', sections: [
    { name: '齐门路—百家巷西', until: ['齐门路', '百家巷', 0.68], left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] },
    { name: '百家巷西', until: '百家巷', left: ['wall'], right: ['wall'] },
    { name: '百家巷—普福寺路', until: '普福寺路', left: [], right: ['wall', 'wall', 'shed'] },
    { name: '普福寺路以东', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] },
  ] },
  // A lane between high old walls of rubble and render under trees, nothing else (全景 2017-05, F1 sweep, B114).
  普福寺路: { fronts: true, sections: [{ name: '普福寺路', left: ['wall'], right: ['wall'] }] },
  // 2022: 民国 fronts and 仿古 shops of two and three storeys.
  西中市: { fronts: true, sections: [{ name: '西中市', left: ['minguo', 'suzhou'], right: ['minguo', 'suzhou'] }] },
  // 2019: white walk-ups of three and four storeys, shops under them.
  // (D3, B122: north of 白塔西路 two-storey shabby shophouses under tiled eaves between the three- and four-storey
  // white-tiled walk-ups, red awnings, 全景 2019-04 皮市街 #1–10.)
  皮市街: { fronts: true, from: '南', sections: [
    { name: '白塔西路以南', until: '白塔西路', left: ['walkup'], right: ['walkup'] },
    { name: '白塔西路以北', left: ['walkup', 'oldrow', 'walkup', 'suzhou'], right: ['oldrow', 'walkup', 'suzhou', 'walkup'] },
  ] },
  // 2020-22: two-storey white 苏式 houses (the city wall across the road).
  平四路: { fronts: true, sections: [{ name: '平四路', left: ['suzhou'], right: ['suzhou'] }] },
  // 2019: five-storey walk-ups among trees.
  平齐路: { fronts: true, sections: [{ name: '平齐路', left: ['walkup', 'midrise'], right: ['walkup', 'midrise'] }] },
  // 2019: one- to three-storey white 苏式 shop rows. From 临顿路 to short of 平江路 a yellow line, one lane each way, kerbed
  // belts of hedge with whitewashed camphors (planes east of 园林路) and lantern lamps, a non-motor lane outside each
  // (全景 2019-04); on east of it a plain road, plane trees in the pavements. build-mini divides it as far as the bridge
  // over 平江河 first (R43); the last section narrows it into the bridge.
  白塔东路: { fronts: true, road: true, from: '西', sections: [
    // (E3, B123: three- and four-storey white walk-ups under grey eaves over shops both sides, 中国银行 at 狮林寺巷's
    // corner, 全景 2019-04 #1–5.)
    { name: '临顿路—园林路', until: '园林路', median: 'paint', split: 'belt', belt: 1.5, motor: 3.5, lane: 2.5, tree: TREE.CAMPHOR, lamps: 'lantern', left: ['walkup', 'walkup', 'suzhou'], right: ['walkup', 'suzhou', 'walkup'] },
    // (F3, B128: four-storey white walk-ups both sides, balconies with dark rails, grey pent eaves and roof caps, shops and
    // 工商银行 under them, 全景 2019-04 #8–12; the corner tower at 园林路 is the cell's site in build-mini.)
    { name: '园林路—平江路', until: ['金刀桥巷', '管家园', 0.45], median: 'paint', split: 'belt', belt: 1.5, motor: 3.5, lane: 2.5, tree: TREE.PLANE, lamps: 'lantern', left: ['walkup'], right: ['walkup'] },
    // (F3, B128, 全景 2019-04 #1–7: east of 平江路 one- and two-storey shabby shops under tiles, rolling shutters, a garish
    // 超市 and restaurant, wires, with 1980s walk-ups standing back between; on the north the hotel's timber porch and
    // high white wall (书香府邸, the cell's site), a yellow box before its drive. 平江路 is a pedestrian street, not
    // found as a cross street: the ends are fractions from 园林路 to 北仓街, read off the warped map.)
    { name: '平江路—书香府邸', until: ['园林路', '北仓街', 0.467], median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: ['oldrow', 'walkup', 'oldrow'], right: ['oldrow', 'oldrow', 'walkup'] },
    { name: '书香府邸门', until: ['园林路', '北仓街', 0.482], median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: [], right: ['oldrow'] },
    { name: '书香府邸墙', until: ['园林路', '北仓街', 0.519], median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: ['wall'], right: ['oldrow', 'walkup'] },
    { name: '平江路—仓街', until: '仓街', median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: ['oldrow', 'walkup', 'oldrow'], right: ['oldrow', 'walkup', 'oldrow', 'oldrow'] },
    // (G3, B131, 全景 2019-04 #1–7: west of 仓街 the north side's five-storey hotel and shabby three-storey shops, the
    // south side one-storey shops under tiles and a white wall with hexagonal windows; east of 仓街 the north side's
    // walk-ups over shops standing back behind a strip of parked cars, the south side shabby two-storey shops, then a
    // big car park under plane trees to 北仓街 (the cell's sites), its entrance and P sign at the north-east corner.)
    { name: '仓街—停车场', until: ['仓街', '北仓街', 0.4], median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: ['walkup', 'oldrow'], right: ['oldrow'] },
    { name: '停车场—北仓街', median: 'paint', split: 'paint', motor: 5.5, lane: 0, join: true, walkTree: TREE.PLANE, left: ['walkup', 'oldrow', 'wall'], right: [] },
  ] },
  // 2016-21: new 苏式 two- and three-storey houses.
  南新路: { fronts: true, sections: [{ name: '南新路', left: ['suzhou'], right: ['suzhou'] }] },
  // 2019-22: new 苏式 houses behind white walls.
  // (B3, B132, 全景 2017-05, 2019-04, 2022-01 #1–5; from 平四路 south, left is east. North of 大营弄: on the east a
  // green mesh fence before new white three-storey buildings of glass, a tiled grey wall under trees; on the west
  // estate walk-ups, a care home's gate, whitewashed walls. South of it one- and two-storey old houses, peeling, a
  // block in scaffolding. No shops. North of the cell left as it was.)
  廖家巷: { fronts: true, from: '北', sections: [
    { name: '廖家巷北段', until: ['平四路', '大营弄', 0.7], left: ['suzhou'], right: ['suzhou'] },
    // (B3 third re-sweep: in the cell the houses are build-mini's QUARTERS '廖家巷', zone by zone from the panoramas.)
    { name: '平四路—大营弄', until: '大营弄', left: [], right: [] },
    { name: '大营弄—桃花坞大街', left: [], right: [] },
  ] },
  // 2017-19: three- and four-storey white walk-ups with shops; west of 皮市街 the south side is the old town's low
  // houses, one and two storeys of shabby shops under dark tiles (全景 2019-04, ISSUES B107).
  // The road (全景 2019-04, R31 and the road pass of the grid sweep, R57): one lane each way either side of a yellow line;
  // on the north side a kerbed belt of hedge with plane trees in it and a non-motor lane outside it, on the south the
  // lane runs to the kerb; whitewashed plane trees in the pavements. build-mini divides it first.
  白塔西路: { fronts: true, road: true, from: '西', sections: [
    { name: '人民路—皮市街', until: '皮市街', median: 'paint', split: 'paint', motor: 4.5, lane: 0, tree: TREE.PLANE, treeScale: 0.8, walkTrees: true, walkTree: TREE.PLANE,
      ways: { left: { split: 'belt', belt: 1.5, lane: 2.5 } }, left: ['walkup'], right: ['oldrow', 'oldrow', 'oldrow', 'walkup'] },
    // (E3, B123: east of 谈家弄 the north side is 苏州市立医院东区, white ward blocks with blue glass behind a forecourt of
    // parked e-bikes, then the hospital's garden behind a low wall to 临顿路; the south side walk-ups over shops and
    // shabby one-storey shops under tiles, 全景 2019-04 #1–6.)
    { name: '皮市街—谈家弄', until: ['皮市街', '临顿路', 0.33], median: 'paint', split: 'paint', motor: 4.5, lane: 0, tree: TREE.PLANE, treeScale: 0.8, walkTrees: true, walkTree: TREE.PLANE,
      ways: { left: { split: 'belt', belt: 1.5, lane: 2.5 } }, left: ['walkup'], right: ['walkup'] },
    { name: '市立医院东区', until: ['皮市街', '临顿路', 0.74], median: 'paint', split: 'paint', motor: 4.5, lane: 0, tree: TREE.PLANE, treeScale: 0.8, walkTrees: true, walkTree: TREE.PLANE,
      ways: { left: { split: 'belt', belt: 1.5, lane: 2.5 } }, left: ['ward'], right: ['walkup', 'oldrow', 'walkup'] },
    { name: '医院花园—临顿路', median: 'paint', split: 'paint', motor: 4.5, lane: 0, tree: TREE.PLANE, treeScale: 0.8, walkTrees: true, walkTree: TREE.PLANE,
      ways: { left: { split: 'belt', belt: 1.5, lane: 2.5 } }, left: ['wall'], right: ['oldrow', 'walkup', 'oldrow'] },
  ] },
  // 2019: two- and three-storey white shop rows. One way east; from a little past 人民路 to short of 齐门路 a side road
  // (西北街辅路) along the south kerb where cars park and bikes ride, behind a kerbed belt of red-leaved shrubs with
  // whitewashed plane trees (全景 2019-04, R43).
  // (D3, B122: by 人民路 the done-up white two- and three-storey rows; past them old two-storey shops peeling under
  // dark tiles, poles and wires, and the odd three-storey white-tiled walk-up, 全景 2016-03, 2019-04 西北街 #2–12.)
  西北街: { fronts: true, road: true, from: '西', sections: [
    { name: '人民路口', until: ['人民路', '庭园路', 0.2], median: null, split: 'paint', motor: 6.6, lane: 0, left: ['suzhou'], right: ['suzhou'] },
    { name: '辅路', until: ['庭园路', '齐门路', 0.85], median: null, split: 'belt', belt: 1.5, motor: 6.6, lane: 3.0, tree: TREE.PLANE, hedge: 'red', walkTrees: true, left: ['oldrow', 'suzhou', 'oldrow', 'walkup'], right: ['oldrow', 'oldrow', 'walkup', 'suzhou'] },
    { name: '齐门路口', median: null, split: 'paint', motor: 6.6, lane: 0, left: ['suzhou'], right: ['suzhou'] },
  ] },
  // 2020-22: three- and four-storey white walk-ups with shops.
  乌鹊桥路: { fronts: true, sections: [{ name: '乌鹊桥路', left: ['walkup'], right: ['walkup'] }] },
  // 2020-22: new 苏式 two- and three-storey houses.
  吉庆街: { fronts: true, sections: [{ name: '吉庆街', left: ['suzhou'], right: ['suzhou'] }] },
  // 2022: three- to five-storey walk-ups and old one- and two-storey houses.
  相王路: { fronts: true, sections: [{ name: '相王路', left: ['walkup', 'suzhou'], right: ['walkup', 'suzhou'] }] },
  // E6 (全景 2019-04, 2022-11; the grid sweep, ISSUES B115): north of 元和路 the west side walk-ups and the kindergarten's
  // gate, the east side 市一中's long white wall under a wave of grey tiles; south of it the park on the west (苏州公园,
  // B60) and white three-storey houses with a few shops on the east. Few shops: schools, walls, the park.
  公园路: { fronts: true, from: '北', sections: [
    { name: '干将路—元和路', until: '元和路', left: ['wall'], right: ['walkup', 'wall', 'walkup'] },
    { name: '元和路以南', left: ['walkup', 'minguo'], right: [] },
  ] },
  // E6 (全景 2019-04, 2022-11; B115): a tall slab and walk-ups behind railings at 干将路; then old two-storey houses,
  // a red-brick house of the 1930s with a fan gable and white walls with lattice windows under grey tiles both sides;
  // old shophouses toward the stadium.
  五卅路: { fronts: true, from: '北', sections: [
    { name: '干将路—草桥弄', until: '草桥弄', left: ['walkup'], right: ['midrise', 'walkup'] },
    { name: '草桥弄—环体路北', until: ['草桥弄', '环体路', 0.75], left: ['wall', 'oldrow', 'wall'], right: ['oldrow', 'minguo', 'wall', 'oldrow'] },
    { name: '环体路北', left: ['oldrow'], right: ['walkup'] },
  ] },
  // 2019: two- and three-storey 苏式 houses along the canal.
  // G3 (ISSUES B131, 全景 2019-04 #1–9, satellite): from 白塔东路 to 张家巷 the west side is the estates' whitewashed walls
  // under tiles with lattice windows, five-storey walk-ups behind; the east side 东园's long white lattice wall, its lake
  // behind (laid with the cell's finds; the compact map has the water right at the kerb). North of 张家巷 shabby two- and
  // three-storey old houses over shops and stalls both sides, walk-ups among them, to the bridge by 葛百户巷. (North of
  // 葛百户巷, G2, as it was.)
  北仓街: { fronts: true, from: '南', sections: [
    { name: '白塔东路—张家巷', until: '张家巷', left: ['estate'], right: [] },
    { name: '张家巷—葛百户巷', until: '葛百户巷', left: ['oldrow', 'walkup', 'oldrow'], right: ['oldrow', 'oldhouse', 'walkup'] },
    { name: '葛百户巷北', left: ['suzhou'], right: ['suzhou'] },
  ] },
  // 2016-20: white walk-ups of four to six storeys with shops.
  书院巷: { fronts: true, sections: [{ name: '书院巷', left: ['midrise', 'walkup'], right: ['midrise', 'walkup'] }] },
  // 2019-22: white walk-ups of four and five storeys.
  // (D6 sweep, 全景 2019-04 #4–5: the east side south of 干将路 a long row of one-storey roller-shuttered sheds under a
  // lottery hoarding, old walk-ups opposite; B113.)
  锦帆路: { fronts: true, from: '北', sections: [{ name: '锦帆路', left: ['walkup', 'walkup', 'oldrow'], right: ['oldrow', 'oldrow', 'walkup'] }] },
  // 2017-22: white walk-ups of four and five storeys with shops.
  民治路: { fronts: true, sections: [{ name: '民治路', left: ['walkup'], right: ['walkup'] }] },
  // 2020-22: new 苏式 houses and white four-storey blocks.
  西大街: { fronts: true, sections: [{ name: '西大街', left: ['suzhou', 'walkup'], right: ['suzhou', 'walkup'] }] },
  // 2020-22: new 苏式 houses behind white walls.
  东二路: { fronts: true, sections: [{ name: '东二路', left: ['suzhou'], right: ['suzhou'] }] },
  // 2020-22: five- and six-storey walk-ups with shops.
  西二路: { fronts: true, sections: [{ name: '西二路', left: ['midrise', 'walkup'], right: ['midrise', 'walkup'] }] },
  // 2022: new 苏式 two- and three-storey houses.
  // (B3, B132, 全景 2022-09 #1–10; from 平四路 south, left is east. By 平四路 a long dark green hoarding on the east
  // (SWEEP_FINDS), estate walk-ups on the west; then on the east three-storey new 苏式 blocks, white under grey eaves,
  // shops below and parking bays before them, on the west long one-storey white houses, old houses and white garden
  // walls behind a green railing; no street trees north of 韩衙庄. South of it big camphors both sides, old one- and
  // two-storey shops on the east, old houses behind the railing on the west. `road`: the way is cut at the sections
  // so each piece takes its trees, build-mini.)
  // (B3 second re-sweep: the houses along both sides are build-mini's QUARTERS `桃花桥路`, zone by zone from the
  // panoramas; the sections only cut the way for its trees and parking bays, `pk`: white bays along the kerbs north
  // of 韩衙庄, 2022-09 #1, #3–6.)
  桃花桥路: { fronts: true, road: true, from: '北', sections: [
    { name: '平四路—围挡', until: ['平四路', '韩衙庄', 0.3], walkTree: -1, pk: true, left: [], right: [] },
    { name: '围挡—韩衙庄', until: '韩衙庄', walkTree: -1, pk: true, left: [], right: [] },
    { name: '韩衙庄—桃花坞大街', walkTree: TREE.CAMPHOR, left: [], right: [] },
  ] },
  // 2020-22: white blocks of three to six storeys.
  东一路: { fronts: true, sections: [{ name: '东一路', left: ['walkup', 'midrise'], right: ['walkup', 'midrise'] }] },
  // 2020-22: three- and four-storey white walk-ups with shops.
  平桥直街: { fronts: true, sections: [{ name: '平桥直街', left: ['walkup'], right: ['walkup'] }] },
  // The long white walls of new 苏式 estates (B37): 星桥巷 and 庭园路 (2019) between them; 校场桥路 (2017-22) walls and gardens.
  星桥巷: { fronts: true, sections: [{ name: '星桥巷', left: ['wall', 'wall', 'suzhou'], right: ['wall', 'wall', 'suzhou'] }] },
  庭园路: { fronts: true, sections: [{ name: '庭园路', left: ['wall'], right: ['wall'] }] },
  校场桥路: { fronts: true, sections: [{ name: '校场桥路', left: ['wall', 'wall', 'suzhou'], right: ['wall', 'wall', 'suzhou'] }] },
  // 2022: hotels and walk-ups with shops on the east; on the west a long white wall round a cleared site (全景 2022-11,
  // the D6 sweep, B113).
  庆元坊: { fronts: true, from: '南', sections: [{ name: '庆元坊', left: ['wall'], right: ['walkup', 'office', 'walkup'] }] },
  // 2019: six-storey blocks with shops.
  丁家巷: { fronts: true, sections: [{ name: '丁家巷', left: ['midrise'], right: ['midrise'] }] },
  // 2020: offices and shops.
  三山街: { fronts: true, sections: [{ name: '三山街', left: ['office'], right: ['office'] }] },
  // Pedestrian streets (ISSUES B33). 桃花坞大街's paved east part (百度全景 2020-22): two-storey white 苏式 houses
  // under grey tiles, shops in them. (Its west part is a car road and keeps the generic rows.)
  // (C3, B127, 全景 2020-03, 2022-09 #1–14: not a street of white 苏式 shops. From 人民路 to 官库巷 three- and four-storey
  // white walk-ups of the 1980s and 90s on the north, a row of shops under dark brown boards and timber planters before
  // them; one- and two-storey old shophouses on the south, shutters and small shops. On to 河沿街 the same, a long
  // four-storey block set back behind shrubs on the north. West of 单家桥 (河沿街) it is a lane of six or seven metres
  // where people live: on the north long whitewashed walls with trees behind, five-storey estate blocks behind their
  // gates, a tall grey wall painted with a mural; on the south one- and two-storey old houses, peeling whitewash, dark
  // tiles, timber doors and a few shuttered shops. Left is the south side.)
  // (B3 re-sweep: west of 单家桥 it is a 小巷 of herringbone pavers by the standard, `lanes`; roadStandard.mjs.)
  桃花坞大街: {
    from: '东', walk: true, lanes: true, sections: [
      // (The north side's shops 1.2 m back: their timber planters stand before them, off the 9 m the cars use,
      // SWEEP_FINDS woodBoxes.)
      { name: '人民路—官库巷', until: '官库巷', left: ['oldrow', 'oldrow', 'suzhou'], right: ['walkup'], setback: { right: 1.2 } },
      { name: '官库巷—河沿街', until: '河沿街', left: ['oldrow'], right: ['walkup'] },
      { name: '河沿街—中街路', until: ['河沿街', '中街路', 0.68], left: ['oldhouse', 'oldhouse', 'oldrow'], right: ['wall', 'estate', 'oldhouse'] },
      // (B3, B132, 全景 2020-03 #3: the last stretch to 中街路 has on the north a car park behind a clipped hedge and a
      // three-storey walk-up of restaurants back behind it; one-storey whitewashed old houses on the south.)
      { name: '中街路口', left: ['oldhouse'], right: ['walkup'], setback: { right: 8 } },
    ],
  },
  // 宫巷 (2019): three- and four-storey modern shop blocks under big trees, white and grey fronts.
  宫巷: { from: '北', walk: true, sections: [{ name: '宫巷', left: ['shop', 'walkup'], right: ['shop', 'walkup'] }] },
};

/**
 * Building kinds along a frontage: building style, storeys, frontage width and depth
 * (m, min and max), storey height, and whether it has a pitched roof (hipped with `hip`).
 * `white`: whitewashed whatever the style; `timber`: timber balconies on every upper floor;
 * `least`: never narrower than this (no slivers of a big building); `flat`: a flat roof whatever the dice (b.fl, the walk-ups
 * the game would otherwise give a pitched roof at random); `brick`: bare brick all round (b.bk; 'red' red brick, b.bk 2);
 * `tar`: the foot of the walls tarred black a metre up (b.dk). 'mall' department
 * stores and malls (商场); 'office' stone-faced office blocks; 'midrise' the white five-
 * and six-storey blocks of the 1990s under grey hipped roofs, shops under them; 'suzhou' white two- and
 * three-storey new 苏式 houses under grey tiles; 'fanggu' the long three-storey white 仿古 rows; 'walkup' the
 * white walk-ups of three to five storeys along the 小马路.
 * The pedestrian streets' kinds (观前街): 'store' the department and brand stores, 'shop' the
 * three- and four-storey shops with big boards, 'arcade' two-storey white 苏式 rows under grey
 * tiles with a pent roof over the shopfronts, 'loft' their 仿古 cousins with timber balconies
 * (teahouses, restaurants), 'minguo' the whitewashed fronts of the 1930s, flat-roofed.
 * Along a pedestrian street every shop is open: no roller-shuttered fronts (`op`).
 */
export const FRONTAGE = {
  mall: { style: 'commercial', storeys: [5, 7], width: [26, 46], depth: [18, 30], level: 4.2 },
  office: { style: 'commercial', storeys: [5, 7], width: [16, 28], depth: [12, 18], level: 3.6 },
  midrise: { style: 'modern', storeys: [5, 6], width: [18, 36], depth: [10, 13], level: 3.0, roof: true, hip: true, white: true },
  suzhou: { style: 'traditional', storeys: [2, 3], width: [12, 24], depth: [9, 13], level: 3.4, roof: true, white: true },
  fanggu: { style: 'traditional', storeys: [3, 3], width: [16, 34], depth: [10, 14], level: 3.4, roof: true, white: true },
  // The white walk-ups of the 1980s and 90s along the 小马路: three to five storeys, shops under them, a grey hipped roof.
  walkup: { style: 'modern', storeys: [3, 5], width: [14, 28], depth: [9, 12], level: 3.0, roof: true, hip: true, white: true },
  // 干将路's white blocks of the 1990s: four to six storeys, whitewashed, under a grey hipped roof.
  ganjiang: { style: 'modern', storeys: [4, 6], width: [20, 40], depth: [11, 15], level: 3.0, roof: true, hip: true, white: true },
  // 乐乡饭店 at 乐桥: cream walls, seven storeys of brown timber balconies, a grey hipped roof.
  lexiang: { style: 'traditional', storeys: [7, 7], width: [44, 70], depth: [15, 18], level: 3.2, roof: true, hip: true, timber: true, least: 28 },
  store: { style: 'commercial', storeys: [4, 5], width: [16, 28], depth: [12, 18], level: 4.0 },
  shop: { style: 'commercial', storeys: [3, 4], width: [9, 16], depth: [9, 13], level: 3.8 },
  arcade: { style: 'traditional', storeys: [2, 2], width: [10, 18], depth: [8, 11], level: 3.4, roof: true, white: true },
  loft: { style: 'traditional', storeys: [2, 3], width: [9, 16], depth: [9, 12], level: 3.4, roof: true, timber: true },
  minguo: { style: 'modern', storeys: [3, 3], width: [10, 16], depth: [10, 13], level: 3.6, white: true },
  // The old town's own low houses (白塔西路's south side, 闾邱坊巷's west end; ISSUES B107): one and two storeys under
  // dark tiles, whitewash gone grey, shuttered shops and timber doors; the old wear grade (b.od) whatever the street.
  oldrow: { style: 'traditional', storeys: [1, 2], width: [8, 16], depth: [8, 11], level: 3.2, roof: true, old: true },
  // The same old houses where people only live (装驾桥巷's west end, ISSUES B122): front doors and barred windows on the
  // lane, no shops (b.ns). (QUARTERS, and since B127 the street profiles, 桃花坞大街's west part.)
  oldhouse: { style: 'traditional', storeys: [1, 2], width: [8, 16], depth: [8, 11], level: 3.2, roof: true, old: true, noShops: true },
  // (B3 re-sweep, 桃花坞大街 west of 中街路, 全景 2020-03, 2022-09 #6–16.) Two-storey old houses all along, whitewashed
  // under dark tiles, roller-shuttered shops and front doors below: not the one-storey ones oldrow mixes in.
  oldrow2: { style: 'traditional', storeys: [2, 2], width: [8, 14], depth: [8, 11], level: 3.1, roof: true, white: true, old: true },
  // One- and two-storey old houses whitewashed under dark tiles, small door hoods, timber doors, lattice windows and the
  // odd roller shutter, where people live (桃花坞大街 between 单家桥 and 中街路, 2020-03 #1–3).
  oldwhite: { style: 'traditional', storeys: [1, 2], width: [7, 13], depth: [8, 11], level: 3.1, roof: true, white: true, old: true, noShops: true },
  // The same with the storeys the panorama shows (B3 lanes' empty frontage, 11-10): two storeys, or one.
  oldwhite2: { style: 'traditional', storeys: [2, 2], width: [7, 13], depth: [8, 11], level: 3.1, roof: true, white: true, old: true, noShops: true },
  oldwhite1: { style: 'traditional', storeys: [1, 1], width: [7, 13], depth: [8, 11], level: 3.1, roof: true, white: true, old: true, noShops: true },
  // Shabby three-storey white blocks of the 1970s and 80s under a grey gable roof, a row of shops below them under one long
  // board, air-conditioners on the walls (桃花坞大街's north side by 中街路, #8, #9, #12, #13; east of 中街路 back behind a
  // car park, #3).
  oldblock: { style: 'modern', storeys: [3, 3], width: [10, 15], depth: [9, 11], level: 3.0, roof: true, white: true, old: true },
  // The same set back behind a car park with a clipped hedge along the street (east of 中街路, 2020-03 #3).
  oldblockBack: { style: 'modern', storeys: [3, 3], width: [14, 22], depth: [9, 11], level: 3.0, roof: true, white: true, old: true, back: 9 },
  // A three-storey white block, flat-roofed, two wide roller doors of a garage below (桃花坞大街's south side, #7, #15).
  garage: { style: 'modern', flat: true, storeys: [3, 3], width: [10, 13], depth: [9, 11], level: 3.2, white: true, old: true, shutters: true },
  // A two-storey white house under grey tiles, newer, its upper floor a band of lattice windows (the south-west corner of
  // 桃花坞大街 and 中街路, #10, #11).
  suzhou2: { style: 'traditional', storeys: [2, 2], width: [12, 18], depth: [9, 12], level: 3.4, roof: true, white: true },
  // Estate walk-ups standing far back from the street behind a low white wall, its hedge and big trees (桃花坞大街's
  // north side west of the moon gate, #5, #6, #15, #16; the wall, hedge and trees are SWEEP_FINDS).
  estateFar: { style: 'modern', storeys: [4, 6], width: [18, 30], depth: [10, 12], level: 3.0, roof: true, hip: true, white: true, back: 13, noShops: true },
  // (B3 second re-sweep, 桃花桥路 全景 2022-09.) Three-storey white 公房 of the 1980s under a grey gable roof, balconies,
  // garage doors and front doors below, no shops, a low white wall with a wavy coping before them (west side by 平四路, #1, #2).
  walkup3: { style: 'modern', storeys: [3, 3], width: [11, 15], depth: [9, 11], level: 3.0, roof: true, white: true, old: true, noShops: true, back: 4 },
  // A row of new one-storey white halls under big grey gables turned to the street, tall inside (west side south of the
  // hoarding, #3).
  hall1: { style: 'traditional', storeys: [1, 1], width: [10, 13], depth: [13, 16], level: 4.6, roof: true, white: true, noShops: true },
  // One-storey old houses whitewashed under grey tiles, timber doors, where people live (west side, #4; east side south
  // of 韩衙庄 under the camphors, #8, #9).
  oldlow: { style: 'traditional', storeys: [1, 1], width: [8, 14], depth: [8, 10], level: 3.2, roof: true, white: true, old: true, noShops: true },
  // The same behind a low white wall and big trees, 6 m back (west side 韩衙庄 to 桃花坞大街, #5–#9).
  oldlowBack: { style: 'traditional', storeys: [1, 1], width: [8, 14], depth: [8, 10], level: 3.2, roof: true, white: true, old: true, noShops: true, back: 6 },
  // 桃花坞's old white one- and two-storey houses standing back behind a lot (中街路 by 西墙角, #5; 桃花桥路's west side, #7).
  oldwhiteBack: { style: 'traditional', storeys: [1, 2], width: [7, 13], depth: [8, 11], level: 3.1, roof: true, white: true, old: true, noShops: true, back: 10 },
  // (B3 third re-sweep, 韩衙庄 全景 2014-05 #2–7, 廖家巷 2017–22.) The lane's homes, no shops: one-storey old houses under
  // dark tiles, walls gone grey and yellow, peeling, barred windows, timber doors, washing (北 side #5–#7, 南 #3, #6) …
  oldhome1: { style: 'traditional', storeys: [1, 1], width: [6, 11], depth: [7, 9], level: 3.0, roof: true, old: true, noShops: true },
  // … and two-storey ones, whitewash peeling, barred windows, a timber rain hood, AC units (南 side #2, #3, #5, #7;
  // 廖家巷's corners by 大营弄 and 前新街, #1, #5).
  oldhome2: { style: 'traditional', storeys: [2, 2], width: [7, 12], depth: [8, 10], level: 3.0, roof: true, white: true, old: true, noShops: true },
  // The same a step back from a narrow lane, room for the scaffolding up its front (廖家巷 south of 大营弄, 2022-01 #5).
  oldhome2b: { style: 'traditional', storeys: [2, 2], width: [10, 14], depth: [8, 10], level: 3.0, roof: true, white: true, old: true, noShops: true, back: 1.2 },
  // A shack of bare brick under corrugated sheet, low and flat, rubble about it (韩衙庄's south side, #4).
  shack: { style: 'modern', flat: true, storeys: [1, 1], width: [5, 8], depth: [4, 6], level: 2.5, old: true, noShops: true, brick: true },
  // Two- and three-storey shabby old houses over small shops at a lane's mouth (桃花桥路 at 韩衙庄's south corner,
  // 2022-09 韩衙庄 #1).
  // (D5 spot-check 11-10) flat-roofed four- to six-storey white blocks with shops below, old: 泗通桥弄's east side.
  block5: { style: 'modern', flat: true, storeys: [4, 6], width: [12, 22], depth: [9, 12], level: 3.0, white: true, old: true },
  oldrow23: { style: 'traditional', storeys: [2, 3], width: [8, 13], depth: [8, 11], level: 3.0, roof: true, white: true, old: true },
  // A long two-storey white block, flat-roofed with a railing round the roof, standing a little back behind a one-storey
  // white house and a green railing (桃花桥路's west side by 韩衙庄, 2022-09 韩衙庄 #1 back and left).
  flat2Back: { style: 'modern', flat: true, storeys: [2, 2], width: [14, 24], depth: [9, 11], level: 3.1, white: true, old: true, noShops: true, back: 4 },
  // A new three-storey 苏式 block of white walls and deep red timber: lattice windows and a gallery on each upper floor,
  // grey tiles, standing back behind a paved forecourt, hedges and ginkgos (大营弄's north side, 2022-09 #1, #2).
  redloft: { style: 'traditional', storeys: [3, 3], width: [18, 30], depth: [10, 13], level: 3.3, roof: true, white: true, timber: true, noShops: true, back: 6 },
  // Modern white blocks of three storeys, glass along the ground floor up a few steps, flat roofs (廖家巷's east side
  // north of 大营弄, 2019-04 #4; the office by 平四路 behind its mesh fence and lawn, 2022-01 #2: `back` 10).
  // (Commercial: the glass and stone office front, not a walk-up's balconies and washing.)
  modern3: { style: 'commercial', flat: true, storeys: [3, 3], width: [14, 24], depth: [11, 15], level: 3.6, white: true, noShops: true, back: 6 },
  modern3Back: { style: 'commercial', flat: true, storeys: [3, 3], width: [18, 30], depth: [12, 16], level: 3.6, white: true, noShops: true, back: 10 },
  // A four-storey white block, flat-roofed (廖家巷's west side, the nursing home behind its folding gate, 2019-04 #4).
  flat4: { style: 'modern', flat: true, storeys: [4, 4], width: [14, 22], depth: [10, 13], level: 3.0, white: true, old: true, noShops: true, back: 8 },
  // One- and two-storey old white houses with a row of little shops under awnings (廖家巷's west side by 平四路, 2022-01 #2).
  oldshop12: { style: 'traditional', storeys: [1, 2], width: [8, 14], depth: [8, 11], level: 3.1, roof: true, white: true, old: true },
  // (B3 fourth re-sweep, 宝城桥街 2019-04 #1, 2017-05 #2–3; 前新街 2017-05 #1–3; 无名巷 2014-05 #1.)
  // A two-storey white house under grey tiles, no shop, standing back behind a white wall with lattice windows and a
  // hedge (宝城桥街's north corner at 桃花桥路, 2019-04 #1 looking west).
  white2Back: { style: 'traditional', storeys: [2, 2], width: [10, 16], depth: [8, 11], level: 3.2, roof: true, white: true, noShops: true, back: 11, fresh: true },
  // The newer two-storey white house of the south corner, a long one under grey tiles, upper windows in a band, back
  // behind a low tiled wall, a hedge and ivy (宝城桥街's south corner, 全景 2022-09 from 桃花桥路 and 桃花坞大街).
  suzhou2Back: { style: 'traditional', storeys: [2, 2], width: [12, 18], depth: [9, 12], level: 3.4, roof: true, white: true, noShops: true, back: 12, fresh: true },
  // One-storey old houses under dark tiles across a yard from the lane: cars parked, washing, blue bins and a big tree
  // in the yard (宝城桥街 #3 looking north) …
  oldhome1Yard: { style: 'traditional', storeys: [1, 1], width: [6, 11], depth: [7, 9], level: 3.0, roof: true, old: true, noShops: true, back: 7 },
  // … or just behind a long whitewashed yard wall with little tiled door hoods (前新街's east side by the bend, #2).
  oldhome1Back: { style: 'traditional', storeys: [1, 1], width: [6, 11], depth: [7, 9], level: 3.0, roof: true, old: true, noShops: true, back: 3 },
  // (B3 fifth re-sweep) … or two and three storeys, whitewashed, ivy up one, behind it by the bend (前新街 2017-05 #2
  // looking 42°: they stand between the lane and the works).
  oldhome23Back: { style: 'traditional', storeys: [2, 3], width: [7, 12], depth: [8, 10], level: 3.0, roof: true, white: true, old: true, noShops: true, back: 3 },
  // The lane's one- and two-storey homes with the foot of the wall tarred black a metre up (b.dk), barred windows and
  // little door hoods (无名巷, the compact map's 韩衙庄, 2014-05 #1).
  oldhome1d: { style: 'traditional', storeys: [1, 1], width: [6, 11], depth: [7, 9], level: 3.0, roof: true, old: true, noShops: true, tar: true },
  oldhome2d: { style: 'traditional', storeys: [2, 2], width: [7, 12], depth: [8, 10], level: 3.0, roof: true, white: true, old: true, noShops: true, tar: true },
  // Shabby two- and three-storey blocks, grey-streaked whitewash, barred windows, a little shop shut behind its roller
  // shutter below (宝城桥街's south side west of #3, 2017-05 #3 front and left).
  // (B3 fifth re-sweep: the shops shut, `closed`: shop fronts behind their roller shutters but none let, no awnings.)
  shutter23: { style: 'modern', storeys: [2, 3], width: [8, 13], depth: [8, 11], level: 3.0, roof: true, white: true, old: true, shutters: true, closed: true },
  // The same 公房 narrower, as the compact map squeezes a lane's length (前新街's south side, 2017-05 #3 left and back).
  walkup3n: { style: 'modern', storeys: [3, 3], width: [9, 11], depth: [8, 10], level: 3.0, roof: true, white: true, old: true, noShops: true, back: 1.5 },
  // A works building of bare red brick under a grey gable, two storeys high, a little back from the lane where a
  // wheel loader stands parked (前新街's east side by 大营弄, #1 looking east and north; b.bk 2).
  // (Narrow to the lane and deep, so its gable faces the lane as the panorama's does.)
  brick2: { style: 'traditional', storeys: [2, 2], width: [7, 9], depth: [10, 12], level: 3.4, roof: true, old: true, noShops: true, brick: 'red', back: 3 },
  // New 苏式 halls of a compound behind its hedges and a brick-paved forecourt: white walls, several tile-capped gables,
  // a timber lattice window (前新街's west side by 大营弄, #1 looking west).
  hall1Back: { style: 'traditional', storeys: [1, 1], width: [10, 13], depth: [10, 13], level: 4.6, roof: true, white: true, noShops: true, back: 4 },
  // Old two-storey workshops and stores (北园路 by 普福寺路, ISSUES B114): flat roofs, grey render, roller shutters; old grade.
  shed: { style: 'modern', storeys: [1, 2], width: [14, 30], depth: [9, 12], level: 3.4, old: true },
  // A 1980s estate's walk-up seen from its lane (东百花巷, 花驳巷; ISSUES B109): four or five storeys set back `back` m
  // behind a whitewashed wall under grey tiles (yardWall), a hedge between, no shops (b.ns). The lane-lining
  // quarters of build-mini (QUARTERS) take it, and since B127 the street profiles (the wall without the hedge).
  estate: { style: 'modern', storeys: [4, 5], width: [18, 30], depth: [10, 12], level: 3.0, roof: true, hip: true, white: true, back: 5, yardWall: true, noShops: true },
  // A hospital's ward block seen from the lane through its campus (附一院, ISSUES B120): five or six storeys of white
  // under grey eaves, a little back from the lane, no shops. Only QUARTERS takes it.
  ward: { style: 'modern', storeys: [5, 6], width: [16, 34], depth: [11, 14], level: 3.3, roof: true, hip: true, white: true, back: 3, noShops: true },
  // New 仿古 houses of a quarter being rebuilt, standing back behind the site's hoarding (西大营门's west side, 全景
  // 2022-09; ISSUES B127): two and three storeys, white gables, dark timber fronts, not yet open. The hoarding is a
  // SWEEP_FINDS 'art' along the lane.
  rebuilt: { style: 'traditional', storeys: [2, 3], width: [14, 26], depth: [10, 13], level: 3.4, roof: true, white: true, back: 3.5, noShops: true },
  // A compound's whitewashed wall under grey tiles along the front (新苏式 estates, 竹辉饭店; ISSUES B37): a run this
  // long, then a gap for a gate.
  wall: { wall: true, width: [20, 50] },
};

/** A section as it applies to the carriageway on one side ('left' or 'right'): its own `ways` fields over the section's. */
export function wayOf(sec, side) {
  return { ...sec, ...(sec.ways?.[side] ?? {}) };
}

/** Widest carriageway (motor lanes, belt and non-motor lane) of a profiled street's sections. */
export function carriagewayWidth(name) {
  return Math.max(...PROFILES[name].sections.flatMap((sec) => ['left', 'right'].map((side) => {
    const s = wayOf(sec, side);
    return s.motor + (s.split === 'belt' ? s.belt : 0) + s.lane;
  })));
}

/** Gap left (m) between neighbouring frontage buildings. */
const FRONTAGE_GAP = 1.2;

/**
 * The street's axis: its carriageways' points projected on their principal
 * direction (oriented so the street runs from its `from` end), with the cross
 * streets located along it. Returns null when the street isn't there.
 */
export function streetAxis(roads, names, name, from, walk = false) {
  // (A pedestrian street by the road standard, `s` 3, whatever its class in the data: 桃花坞大街 is mapped as a street.)
  // (`walk` 'lanes': its lane pieces too, a part of it that is a 小巷 by the standard: 桃花坞大街 west of 单家桥, B3.)
  const own = roads.filter((r) => names[r.n] === name && (walk ? r.k === 3 || r.s === 3 || (walk === 'lanes' && r.k === 1 && r.s === 2) : r.k <= 1));
  if (!own.length) return null;
  let mx = 0, my = 0, n = 0;
  for (const r of own) for (let i = 0; i < r.p.length; i += 2) { mx += r.p[i]; my += r.p[i + 1]; n++; }
  mx /= n; my /= n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const r of own) for (let i = 0; i < r.p.length; i += 2) {
    const dx = r.p[i] - mx, dy = r.p[i + 1] - my;
    sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ux = Math.cos(ang), uy = Math.sin(ang);
  // Start at the named end: 南 = the southern end first.
  const toward = { 南: [0, 1], 北: [0, -1], 东: [-1, 0], 西: [1, 0] }[from] ?? [ux, uy];
  if (ux * toward[0] + uy * toward[1] < 0) { ux = -ux; uy = -uy; }
  const along = (x, y) => (x - mx) * ux + (y - my) * uy;
  const segs = [];
  for (const r of own) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(r.p.slice(i, i + 4));
  const near = (x, y, reach) => segs.some((s) => closestOnSegment(x, y, s[0], s[1], s[2], s[3])[2] < reach);
  // Cross streets: the median position of their vertices close to the street.
  const hits = new Map();
  for (const r of roads) {
    const nm = names[r.n];
    if (!nm || nm === name || r.k > (walk ? 3 : 2)) continue;
    for (let i = 0; i < r.p.length; i += 2) {
      if (!near(r.p[i], r.p[i + 1], 20)) continue;
      if (!hits.has(nm)) hits.set(nm, []);
      hits.get(nm).push(along(r.p[i], r.p[i + 1]));
    }
  }
  const cross = new Map();
  for (const [nm, list] of hits) { list.sort((a, b) => a - b); cross.set(nm, list[list.length >> 1]); }
  return { name, ux, uy, along, cross, own };
}

/** Position along the axis where a section ends (Infinity for the last one, NaN if its street is missing). */
export function sectionEnd(axis, until) {
  if (until == null) return Infinity;
  if (Array.isArray(until)) {
    const [a, b, f] = until;
    const sa = axis.cross.get(a), sb = axis.cross.get(b);
    return sa == null || sb == null ? NaN : sa + (sb - sa) * f;
  }
  return axis.cross.get(until) ?? NaN;
}

/**
 * The profiled streets of `roads` (warped and kept): each with its axis and
 * section ends, and sectionAt(x, y) giving the section a point belongs to.
 */
export function locateProfiles(roads, names, log = () => {}) {
  const out = [];
  for (const [name, prof] of Object.entries(PROFILES)) {
    const axis = streetAxis(roads, names, name, prof.from, prof.walk && prof.lanes ? 'lanes' : prof.walk);
    if (!axis) continue;
    const ends = prof.sections.map((s) => sectionEnd(axis, s.until));
    const missing = prof.sections.filter((_, i) => Number.isNaN(ends[i])).map((s) => s.name);
    if (missing.length) log(`[profiles] ${name}: cross streets not found for ${missing.join(' ')}`);
    const sectionAt = (x, y) => {
      const s = axis.along(x, y);
      for (let i = 0; i < ends.length; i++) if (!(s > ends[i])) return prof.sections[i];
      return prof.sections[prof.sections.length - 1];
    };
    out.push({ name, prof, axis, ends, sectionAt });
  }
  return out;
}

/**
 * Ways running across a section end are split there, so each piece can take
 * its own section's layout. The pieces share the vertex they are split at, so
 * the network stays joined.
 */
function splitAtSections(roads, L) {
  const ends = L.ends.filter((e) => Number.isFinite(e));
  // Vertices other ways share: junctions, where a section is best cut.
  const uses = new Map();
  for (const r of roads) for (let i = 0; i < r.p.length; i += 2) { const k = `${r.p[i]},${r.p[i + 1]}`; uses.set(k, (uses.get(k) ?? 0) + 1); }
  for (let w = 0; w < L.axis.own.length; w++) {
    const r = L.axis.own[w];
    if (r.p.length < 4) continue;
    const s = [];
    for (let i = 0; i < r.p.length; i += 2) s.push(L.axis.along(r.p[i], r.p[i + 1]));
    const lo = Math.min(s[0], s[s.length - 1]), hi = Math.max(s[0], s[s.length - 1]);
    // An end already met: the way stops at a junction close to it.
    const met = (e) => [0, s.length - 1].some((i) => Math.abs(s[i] - e) < 25 && (uses.get(`${r.p[i * 2]},${r.p[i * 2 + 1]}`) ?? 0) > 1);
    const cut = ends.find((e) => e > lo + 10 && e < hi - 10 && !met(e));
    if (cut === undefined) continue;
    // The vertex to split at: the junction with the cross street (within 25 m), else a vertex near the
    // end, else a new one on the segment crossing it. (A cut just short of a junction would leave a
    // stub of road there.)
    let at = -1, best = 25;
    for (let i = 1; i < s.length - 1; i++) {
      if ((uses.get(`${r.p[i * 2]},${r.p[i * 2 + 1]}`) ?? 0) > 1 && Math.abs(s[i] - cut) < best) { best = Math.abs(s[i] - cut); at = i; }
    }
    if (at < 0) {
      best = 8;
      for (let i = 1; i < s.length - 1; i++) if (Math.abs(s[i] - cut) < best) { best = Math.abs(s[i] - cut); at = i; }
    }
    const p = r.p.slice();
    if (at < 0) {
      for (let i = 0; i + 1 < s.length; i++) {
        if ((s[i] - cut) * (s[i + 1] - cut) > 0) continue;
        const t = (cut - s[i]) / (s[i + 1] - s[i] || 1);
        p.splice(i * 2 + 2, 0, r1(p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t), r1(p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t));
        at = i + 1;
        break;
      }
    }
    if (at <= 0) continue;
    const second = { ...r, p: p.slice(at * 2) };
    r.p = p.slice(0, at * 2 + 2);
    roads.push(second);
    L.axis.own.push(second);
    // The pieces may cross further ends: look at this one again.
    w--;
  }
}

/**
 * Lays each profiled street's carriageways out as its sections say (in place):
 * widths, the non-motor lane (f), the belt beside it (v), a painted line only
 * (fp) or neither (a railing), and what divides the two directions (m: 1 railing,
 * 2 paint, 3 flower boxes). Bridges keep the painted line: a belt can't be planted
 * on a deck. Per carriageway also: pt, the pavement trees' kind; rv, a riverside
 * strip behind the pavement; lf, fallen leaves left lying; kl, its kerb lamps are lantern lamps;
 * kh, a hedge along its kerb on the pavement.
 */
export function applyRoadProfiles(roads, located) {
  const stats = {};
  /** Carriageways whose pavements get no street trees or lamps (the belts have them, or there are none). */
  const bare = new Set();
  for (const L of located) {
    // (A 小马路 laid out only for its frontages keeps its road, unless it says otherwise: `road`, R43.)
    if (L.prof.layout === false || L.prof.walk || (L.prof.fronts && !L.prof.road)) continue;
    splitAtSections(roads, L);
    let n = 0;
    for (const r of L.axis.own) {
      if (!roads.includes(r) || !r.o || r.u || r.p.length < 4) continue;
      const mid = Math.floor(r.p.length / 4) * 2;
      const x = (r.p[mid] + r.p[Math.min(r.p.length - 2, mid + 2)]) / 2, y = (r.p[mid + 1] + r.p[Math.min(r.p.length - 1, mid + 3)]) / 2;
      // Which side of the street it runs on: traffic keeps to the right, so the carriageway heading
      // along the axis (away from the street's start) is the right-hand one.
      const ahead = ((r.p[r.p.length - 2] - r.p[0]) * L.axis.ux + (r.p[r.p.length - 1] - r.p[1]) * L.axis.uy) * r.o;
      const s = wayOf(L.sectionAt(x, y), ahead >= 0 ? 'right' : 'left');
      // (Slip roads keep their own width, unless the section is that narrow itself: 新市路 east of 东大街.)
      if (r.w < 6 && s.motor >= 6) continue;
      for (const k of ['f', 'v', 'vt', 'vs', 'vh', 'fp', 'm', 'pt', 'rv', 'lf', 'jn', 'kl', 'kh', 'vb']) delete r[k];
      const belt = s.split === 'belt' && !r.b ? s.belt : 0;
      const lane = s.split === 'belt' && r.b ? s.lane + s.belt : s.lane;
      r.w = r1(s.motor + belt + lane);
      // (lane 0: no non-motor lane, the motor lanes run to the kerb: 新市路.)
      if (lane) r.f = r1(lane);
      if (belt) {
        r.v = r1(belt);
        if (s.tree != null) { r.vt = s.tree; if (s.treeScale) r.vs = s.treeScale; }
        if (s.hedge === 'red') r.vh = 1;
      } else if (lane && (s.split !== 'rail' || r.b)) r.fp = 1;
      // (The belt folded into a bridge's non-motor lane, vb: a 路面表 row that has the belt on the bridge plants it again,
      // build-mini cutByRoadTables, R70; dropped before the data is written.)
      if (s.split === 'belt' && r.b && s.belt) r.vb = r1(s.belt);
      // (median null: a one-way street with no carriageway the other way beside it, 西北街.)
      if (s.median !== null) r.m = s.median === 'rail' ? 1 : s.median === 'planters' ? 3 : 2;
      if (s.join) r.jn = 1;
      if (s.walkTree != null) r.pt = s.walkTree;
      if ((s.lamps ?? L.prof.lamps) === 'lantern') r.kl = 1;
      if (s.kerbHedge && !r.b) r.kh = s.kerbHedge === 'red' ? 2 : 1;
      if (s.riverside && !r.b) r.rv = 1;
      if (s.litter && !r.b) r.lf = 1;
      if ((belt && !s.walkTrees) || s.bare || r.rv) bare.add(r);
      n++;
    }
    stats[L.name] = n;
  }
  return { stats, bare };
}

/**
 * Slip roads beside a street's sunk carriageways (乐桥): unnamed one-way roads at street level
 * running within 16 m of a sunk carriageway for most of their length (they curve away into the
 * cross street at their ends). The stretch of a cutting that stays up where a slip road forks off
 * it (`lu`, build-mini.mjs) counts as the cutting.
 */
function slipRoads(roads, names, L) {
  const sunk = [];
  // (The street's ways are found before the cuttings' ends are lifted, so those stretches are looked up here.)
  for (const r of [...L.axis.own, ...roads.filter((o) => o.lu && names[o.n] === L.name)]) if (r.u || r.lu) for (let i = 0; i + 3 < r.p.length; i += 2) sunk.push(r.p.slice(i, i + 4));
  if (!sunk.length) return [];
  const near = (x, y) => sunk.some((q) => closestOnSegment(x, y, q[0], q[1], q[2], q[3])[2] < 16);
  return roads.filter((r) => {
    if (names[r.n] || !r.o || r.k > 1 || r.b || r.u || r.p.length < 4) return false;
    let total = 0, hit = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
      for (let t = 0.5; t < len; t += 1) { total++; if (near(ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len)) hit++; }
    }
    return total > 20 && hit >= total * 0.55;
  });
}

/** Pavement in front of the frontage on a main road (as src/world/pavements.ts draws it), and a little more. */
const SETBACK = 3.7;
/** Shopfronts along a pedestrian street stand just off its edge (roadStandard.mjs frontOf: 0.3 m). */
const WALK_SETBACK = 0.3;
/** Wall colours along a frontage: 0 the ochre red of 文庙, 1 the yellow of a Buddhist temple, 2 whitewash (院墙). */
export const WALL_COLOR = { ochre: 0, yellow: 1, white: 2, grey: 3 };
/** Storey heights are the kind's `level`; flat roofs get a parapet, and malls are capped at the old town's 24 m. */
const PARAPET = 0.6;
const HEIGHT_CAP = 24;

/**
 * Buildings (and walls) along the profiled streets, laid out section by
 * section in place of the generic shophouse rows: each carriageway's kerb
 * side, from junction to junction, gets a run of the section's kinds of
 * building at the back of the pavement, as wide and deep as the real ones
 * where they fit (`occ`, a raster of what is already taken, is updated).
 * Walls go wherever no building or street is in the way (`wallClear`), landmark patches included.
 * Returns { buildings: [{ p, h, s, g? }], walls: [x0, y0, x1, y1, color, ...], malls: [{ building, name }],
 * gates: [x, y, angle along the street, opening width, name index, ...] (the street to the left of
 * the angle), gateWalls: [polyline, ...] (the compounds' walls), stats } (stats: metres of
 * frontage, built, outside the town, kept clear at junctions, already taken). Gate names are
 * added to `names`.
 */
export function layFrontages(located, roads, names, { occ, boxRing, hash01, inTown, poi, wallClear, STYLE }) {
  const buildings = [], walls = [], malls = [], gates = [], gateWalls = [];
  const stats = { length: 0, built: 0, outside: 0, junctions: 0, taken: 0 };
  const users = new Map();
  for (const r of roads) for (let i = 0; i < r.p.length; i += 2) {
    const k = `${r.p[i]},${r.p[i + 1]}`;
    if (!users.has(k)) users.set(k, []);
    users.get(k).push(r);
  }
  let seed = 0;
  for (const L of located) {
    if (L.prof.frontage === false) continue;
    const mallNames = new Map();
    // Where each gate falls along the axis.
    const span = L.axis.own.flatMap((r) => r.p.filter((_, i) => i % 2 === 0).map((x, i) => L.axis.along(x, r.p[i * 2 + 1])));
    const gateAt = [];
    L.prof.sections.forEach((sec, i) => {
      const lo = i > 0 ? L.ends[i - 1] : Math.min(...span), hi = Number.isFinite(L.ends[i]) ? L.ends[i] : Math.max(...span);
      for (const g of sec.gates ?? []) gateAt.push({ g, along: lo + (hi - lo) * g.at, done: false });
    });
    const free = L.prof.layout === false, walk = L.prof.walk === true, fronts = L.prof.fronts === true;
    // (A side of a way is the median side when the street's other carriageway runs within 16 m of it.)
    const median = (r, pts) => {
      const m = pts.length >> 1, [ax, ay] = pts[m - 1], [bx, by] = pts[m];
      const l = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / l, ny = -(bx - ax) / l;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      for (let d = r.w / 2 + 2; d <= r.w / 2 + 16; d += 2) {
        const x = mx + nx * d, y = my + ny * d;
        for (const o of L.axis.own) {
          if (o === r) continue;
          for (let i = 0; i + 3 < o.p.length; i += 2) if (closestOnSegment(x, y, o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3])[2] < o.w / 2 + 0.5) return true;
        }
      }
      return false;
    };
    // Each run of frontage: a way and its points in order, the frontage on their right. A carriageway
    // has its kerb side on the right of travel; a pedestrian street has frontage both sides.
    const runs = [];
    for (const r of [...L.axis.own, ...(free ? slipRoads(roads, names, L) : [])]) {
      if (!roads.includes(r) || r.b || r.u || r.p.length < 4) continue;
      const pts = [];
      for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
      if (walk) {
        if (r.o && r.s !== 3) continue;
        runs.push({ r, pts }, { r, pts: pts.slice().reverse() });
        continue;
      }
      if (fronts) {
        for (const q of [pts, pts.slice().reverse()]) if (!median(r, q)) runs.push({ r, pts: q });
        continue;
      }
      if ((!r.m && !free) || !r.o) continue;
      if (r.o < 0) pts.reverse();
      runs.push({ r, pts });
    }
    for (const { r, pts } of runs) {
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = cum[cum.length - 1];
      const at = (s) => {
        let i = 0;
        while (i < pts.length - 2 && cum[i + 1] < s) i++;
        const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      };
      // Junctions along the way (vertices other streets use): keep clear of them by their half width and a corner.
      const clear = [];
      pts.forEach((q, i) => {
        const others = (users.get(`${q[0]},${q[1]}`) ?? []).filter((o) => o !== r && names[o.n] !== L.name);
        if (!others.length) return;
        // A lane or footpath only needs its own width (and a step); a street its pavements round the corner too.
        // (Along a pedestrian street the lanes crossing it are paved to their walls too: their own width and a step.)
        const reach = Math.max(...others.map((o) => o.w / 2 + (o.k <= 1 || (o.w >= 7 && !walk) ? SETBACK + 1.5 : walk ? 0.6 : 1.2)));
        clear.push([cum[i] - reach, cum[i] + reach]);
      });
      const off = r.w / 2 + (walk ? WALK_SETBACK : fronts ? frontOf(r) + 0.2 : SETBACK);
      // Walls a little behind the house fronts. (On a pedestrian street 0.3 m more: build-mini's `wallClear` keeps 0.5 m
      // off every street's paving, and at off + 0.3 every piece along a pedestrian street fell on it and was left out,
      // 桃花坞大街's west part bare where its walls should be, B127.)
      const wallOff = off + (walk ? 0.6 : 0.3);
      // A gate on this side: its stretch of frontage is kept for it.
      for (const G of gateAt) {
        if (G.done) continue;
        let sg = 0, best = Infinity;
        for (let t = 0; t <= total; t += 0.5) {
          const [x, y] = at(t);
          const d = Math.abs(L.axis.along(x, y) - G.along);
          if (d < best) { best = d; sg = t; }
        }
        const half = G.g.width / 2 + G.g.wall;
        if (best > 2 || sg - half < 0 || sg + half > total) continue;
        const [x0, y0] = at(sg - 1), [x1, y1] = at(sg + 1), [px, py] = at(sg);
        const tl = Math.hypot(x1 - x0, y1 - y0) || 1, tx = (x1 - x0) / tl, ty = (y1 - y0) / tl;
        // Right of travel, into the block.
        const nx = ty, ny = -tx;
        if ((nx * L.axis.uy - ny * L.axis.ux > 0 ? 'right' : 'left') !== G.g.side) continue;
        G.done = true;
        clear.push([sg - half - FRONTAGE_GAP, sg + half + FRONTAGE_GAP]);
        const fx = px + nx * (off + 0.3), fy = py + ny * (off + 0.3);
        const P = (u, d) => [r1(fx + tx * u + nx * d), r1(fy + ty * u + ny * d)];
        const { width, depth } = G.g, door = width / 2 + 2.7;
        let n = names.indexOf(G.g.name);
        if (n < 0) { n = names.length; names.push(G.g.name); }
        gates.push(r1(fx), r1(fy), Math.round(Math.atan2(ty, tx) * 1000) / 1000, width, n);
        // The wall round the yard, from one side of the gate to the other.
        gateWalls.push([...P(-door, 0), ...P(-half, 0), ...P(-half, depth), ...P(half, depth), ...P(half, 0), ...P(door, 0)]);
        occ.fill([boxRing(fx + nx * depth / 2, fy + ny * depth / 2, Math.atan2(ty, tx), half + 0.5, depth / 2 + 0.5)], 1, 0.3);
        // The hall across the back of the yard.
        const hw = 5, hl = half - 3, cx = fx + nx * (depth - hw - 2.5), cy = fy + ny * (depth - hw - 2.5), ang = Math.atan2(ty, tx);
        buildings.push({ p: boxRing(cx, cy, ang, hl, hw).map((v) => r1(v)), h: 7.2, s: STYLE.TRADITIONAL, g: [r1(cx), r1(cy), Math.round(ang * 1000) / 1000, r1(hl), hw, 0], ns: 1 });
      }
      clear.sort((a, b) => a[0] - b[0]);
      const blocked = (s0, s1) => clear.some(([a, b]) => s1 > a && s0 < b);
      const nextFree = (s) => { for (const [a, b] of clear) if (s >= a && s < b) return b; return s; };
      stats.length += total;
      let reached = 0;
      for (const [a, b] of clear) { const lo = Math.max(reached, a, 0), hi = Math.min(total, b); if (hi > lo) stats.junctions += hi - lo; reached = Math.max(reached, b); }
      let s = nextFree(0.5);
      while (s < total - 4) {
        seed++;
        const [px, py] = at(s);
        const [qx, qy] = at(Math.min(total, s + 1));
        const tx = qx - px, ty = qy - py, tl = Math.hypot(tx, ty) || 1;
        const nx = ty / tl, ny = -tx / tl;
        if (!inTown(px + nx * off, py + ny * off)) { s += 4; stats.outside += 4; continue; }
        const sec = L.sectionAt(px, py);
        const side = nx * L.axis.uy - ny * L.axis.ux > 0 ? 'right' : 'left';
        // A wall along the front of a temple compound.
        const wall = (sec.walls ?? []).find((w) => {
          if (w.side !== side) return false;
          const c = poi(w.near);
          return c && Math.hypot(px + nx * off - c.x, py + ny * off - c.y) < w.reach;
        });
        if (wall) {
          const s1 = Math.min(total, s + 2);
          if (!blocked(s, s1)) {
            const [ex, ey] = at(s1);
            const a = [px + nx * (off + 0.3), py + ny * (off + 0.3)], b = [ex + nx * (off + 0.3), ey + ny * (off + 0.3)];
            const ring = boxRing((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0]), Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, 0.3);
            if (wallClear(ring)) {
              walls.push(r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), WALL_COLOR[wall.color]);
              occ.fill([ring], 1, 0.3);
            }
          }
          s = nextFree(s1);
          continue;
        }
        const kinds = sec[side] ?? ['midrise'];
        if (!kinds.length) { s += 4; continue; }
        const kind = kinds[Math.floor(hash01(seed * 3 + 1) * kinds.length)];
        const K = FRONTAGE[kind];
        if (K.wall) {
          // A run of whitewashed wall to the next junction at most, in 2 m pieces where nothing stands; then a gate's gap.
          let end = s + K.width[0] + hash01(seed * 3 + 2) * (K.width[1] - K.width[0]);
          for (const [a] of clear) if (a > s) { end = Math.min(end, a); break; }
          end = Math.min(end, total);
          for (let u = s; u + 0.5 < end; u += 2) {
            const u1 = Math.min(end, u + 2);
            const [ax, ay] = at(u), [bx, by] = at(u1);
            const tl = Math.hypot(bx - ax, by - ay) || 1, wx = (by - ay) / tl, wy = -(bx - ax) / tl;
            const a = [ax + wx * wallOff, ay + wy * wallOff], b = [bx + wx * wallOff, by + wy * wallOff];
            const ring = boxRing((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0]), Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, 0.3);
            if (occ.hits([ring], 0.1) || !wallClear(ring)) continue;
            walls.push(r1(a[0]), r1(a[1]), r1(b[0]), r1(b[1]), WALL_COLOR.white);
            occ.fill([ring], 1, 0.3);
            stats.built += u1 - u;
          }
          s = nextFree(end + 3);
          continue;
        }
        // Up to the next junction.
        let room = total - s;
        for (const [a] of clear) if (a > s) { room = Math.min(room, a - s); break; }
        let width = K.width[0] + hash01(seed * 3 + 2) * (K.width[1] - K.width[0]);
        if (room - width < K.width[0] * 0.6) width = room;
        // (A big building is never squeezed into a sliver.)
        const least = Math.max(6, K.least ?? 0);
        if (width < least) { s = nextFree(s + Math.max(1, width) + 0.5); continue; }
        width = Math.min(width, room);
        // As wide and deep as it fits: narrower and shallower until it clears what is there already (a lane, a yard).
        let placed = null, ang = 0;
        // (A kind that stands back, an estate's block behind its yard wall; or a section's side set back, `setback`,
        // room before the shops for what stands there off the street's car width: B127, 桃花坞大街's planters.)
        const back = (K.back ?? 0) + (sec.setback?.[side] ?? 0);
        for (const w of [width, width * 0.7, width * 0.5, 9, 6.5]) {
          if (w > width || w < least) continue;
          const [ex, ey] = at(s + w);
          const ux = ex - px, uy = ey - py, ul = Math.hypot(ux, uy) || 1;
          const cnx = uy / ul, cny = -ux / ul;
          ang = Math.atan2(uy, ux);
          for (const depth of [K.depth[1], (K.depth[0] + K.depth[1]) / 2, K.depth[0], 8, 6]) {
            const d = off + back + depth / 2;
            const cx = (px + ex) / 2 + cnx * d, cy = (py + ey) / 2 + cny * d;
            const ring = boxRing(cx, cy, ang, ul / 2 - FRONTAGE_GAP / 2, depth / 2);
            if (occ.hits([ring], 0.3)) continue;
            placed = { ring, cx, cy, hl: ul / 2 - FRONTAGE_GAP / 2, hw: depth / 2, w };
            break;
          }
          if (placed) break;
        }
        if (!placed) { s += 2; stats.taken += 2; continue; }
        width = placed.w;
        stats.built += width;
        const storeys = K.storeys[0] + Math.floor(hash01(seed * 3 + 3) * (K.storeys[1] - K.storeys[0] + 1));
        const style = K.style === 'commercial' ? STYLE.COMMERCIAL : K.style === 'modern' ? STYLE.MODERN : STYLE.TRADITIONAL;
        const h = Math.min(HEIGHT_CAP, storeys * K.level + (K.roof ? 0 : PARAPET));
        const p = placed.ring.map((v) => r1(v));
        const b = { p, h: r1(h), s: style };
        if (K.roof) b.g = [r1(placed.cx), r1(placed.cy), Math.round(ang * 1000) / 1000, r1(placed.hl), r1(placed.hw), K.hip ? 1 : 0];
        if (K.white) b.wt = 1;
        if (K.old) b.od = 1;
        if (K.noShops) b.ns = 1;
        else if (walk) b.op = 1;
        if (K.timber) b.tm = 1;
        buildings.push(b);
        occ.fill([placed.ring], 1, 0.3);
        // An estate's whitewashed yard wall along the front, a gate's gap of 3 m at its far end (as QUARTERS lays it).
        if (K.yardWall) {
          for (let u = s; u + 0.5 < s + width - 3; u += 2) {
            const u1 = Math.min(s + width - 3, u + 2);
            const [ax, ay] = at(u), [bx, by] = at(u1);
            const tl = Math.hypot(bx - ax, by - ay) || 1, wx = (by - ay) / tl, wy = -(bx - ax) / tl;
            const a = [ax + wx * wallOff, ay + wy * wallOff], c = [bx + wx * wallOff, by + wy * wallOff];
            const ring = boxRing((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, Math.atan2(c[1] - a[1], c[0] - a[0]), Math.hypot(c[0] - a[0], c[1] - a[1]) / 2, 0.3);
            if (occ.hits([ring], 0.1) || !wallClear(ring)) continue;
            walls.push(r1(a[0]), r1(a[1]), r1(c[0]), r1(c[1]), WALL_COLOR.white);
            occ.fill([ring], 1, 0.3);
          }
        }
        if (kind === 'mall') {
          // The section's malls by name, in order along the street; a null leaves that mall without a name.
          const pool = sec.malls ?? [];
          const used = mallNames.get(sec) ?? 0;
          if (used < pool.length && pool[used]) malls.push({ building: b, name: pool[used], slot: used });
          mallNames.set(sec, used + 1);
        }
        s = nextFree(s + width);
      }
    }
  }
  for (const k of Object.keys(stats)) stats[k] = Math.round(stats[k]);
  return { buildings, walls, malls, gates, gateWalls, stats };
}
