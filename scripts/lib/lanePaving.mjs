// 小巷的路面 (用户 11-05, ISSUES R61; docs/sweep.md step 5): which lanes are paved in brick, read off 百度全景
// looking down each lane (`node scripts/grid-sweep.mjs <cell> ground`, pitch -35, every point the sweep took on a
// 小巷). Most of the old town's lanes are not asphalt: grey concrete pavers about 20 x 10 cm, wall to wall,
// laid in rows across the lane, in herringbone, or old ones worn round and sunk; some have a strip of asphalt
// down the middle and brick on to the walls each side.
//
// POINTS: [lane, what, x, y]: where the panorama stands (data/suzhou-core.json metres), `lane` the compact map's
// name for the lane there ('' for one without a name: it marks only lanes without a name), `what` 'b' brick laid as
// BONDS has it for the lane, 'h' herringbone, 'o' old, 'l' rows along, whatever BONDS says; 's' asphalt in the middle
// and brick to the walls (lanes too narrow for pavements only); 't' small granite setts, an old lane's (落瓜桥下塘
// by 平江路, 2019); 'a' asphalt (only on lanes with brick somewhere: it stops the brick and cuts the lane). Points the panorama can't settle (a crossing, parked cars, a courtyard,
// the lane's pavement in view) are left out; so are poured-concrete lanes, which stay asphalt for now. Each point is warped to the compact
// map and put on the nearest lane of its name; along a lane each stretch takes the nearest point's paving, the
// lane cut in two half way between two points that differ. A lane's pieces without a point of their own take
// their neighbour's along the lane (same name), up to an asphalt piece.
// BONDS: how a lane's bricks are laid (default 'bond'): 'bond' 横排错缝, rows across the lane, each row half a
// brick on from the last (大王家巷); 'herringbone' 人字纹 (定慧寺巷); 'along' 顺排, rows along the lane; 'old' old
// pavers worn round, sunk and patched, wide dirty joints (敬文里, 河沿街).

import { closestOnSegment } from './geometry.mjs';

/** The compact map's `hb` for each bond (src/world/types.ts). */
export const BOND_CODES = { herringbone: 1, bond: 2, along: 3, old: 4 };

/** How each brick lane's bricks are laid, where it isn't 'bond' (百度全景, the ground views cropped at 1.6x, 11-05). */
export const BONDS = {
  // 人字纹: the zigzag along the lane.
  // (马医科 west of -380: herringbone, its 现实表 and 全景 2017-05 #1–2 looking down; D5 spot-check 11-10.)
  马医科: 'herringbone', 财神里弄: 'herringbone', 桃花坞大街: 'herringbone', 王天井巷: 'herringbone', 河沿下塘: 'herringbone', 花驳巷: 'herringbone', 海红坊: 'herringbone', 吴直殿巷: 'herringbone', 八宝街: 'herringbone',
  // Old pavers, worn round and sunk, wide dirty joints, patched.
  敬文里: 'old', 骆驼桥浜: 'old', 河沿街: 'old', 高师巷: 'old', 古吴路: 'old', 祥符寺巷: 'old', 曹胡徐巷: 'old', 书院弄: 'old', 潘儒巷: 'old', 皇宫后: 'old',
  // Rows along the lane.
  东百花巷: 'along', 大新巷: 'along',
};

/**
 * The ground views' verdicts (`grid-sweep.mjs <cell> ground`, 11-05), cell by cell in sweep order. The swept cells
 * before 11-05 were gone over again for this; the cells swept after add theirs as they go (docs/sweep.md step 5).
 */
export const POINTS = [
  // D3
  ['装驾桥巷', 'a', -77, 1078], ['装驾桥巷', 'a', -115, 1070], ['装驾桥巷', 'a', -153, 1063], ['装驾桥巷', 'a', -194, 1053], ['装驾桥巷', 'b', -228, 1037], ['装驾桥巷', 'b', -268, 1032], ['装驾桥巷', 'b', -311, 1020], ['装驾桥巷', 'b', -349, 1013], ['装驾桥巷', 'b', -387, 1002],
  ['谢衙前', 'b', -1, 1095], ['谢衙前', 'b', -39, 1086],
  ['大王家巷', 'a', -234, 1164], ['大王家巷', 'a', -193, 1182], ['大王家巷', 'a', -162, 1189], ['大王家巷', 'b', -240, 1168], ['大王家巷', 'b', -279, 1156], ['大王家巷', 'b', -322, 1147], ['大王家巷', 'b', -363, 1138], ['大王家巷', 'b', -394, 1130], ['大王家巷', 'a', -129, 1194],
  ['敬文里', 'b', -411, 1199], ['敬文里', 'b', -364, 1209], ['敬文里', 'b', -331, 1216], ['敬文里', 'b', -289, 1222], ['敬文里', 'b', -247, 1236], ['敬文里', 'b', -242, 1192], ['敬文里', 'b', -257, 1286],
  ['殿基巷', 's', -200, 1054], ['殿基巷', 's', -210, 1091], ['殿基巷', 's', -222, 1128], ['殿基巷', 'b', -238, 1176],
  ['前庙巷', 'b', -93, 1205], ['前庙巷', 'b', -54, 1213], ['前庙巷', 'b', -17, 1225],
  ['财神里弄', 'b', -220, 1001], ['财神里弄', 'b', -212, 958],
  ['', 'b', -47, 1298], ['', 'b', -498, 1042], ['', 'b', -497, 1107], ['', 'b', -485, 980], ['', 'b', -42, 1257],
  // C3
  ['官库巷', 'b', -649, 1256], ['官库巷', 'b', -669, 1334], ['官库巷', 'b', -675, 1359], ['官库巷', 'b', -660, 1298],
  ['骆驼桥浜', 'b', -595, 1270], ['骆驼桥浜', 'b', -603, 1303], ['骆驼桥浜', 'b', -609, 1343], ['骆驼桥浜', 'b', -617, 1383], ['骆驼桥浜', 'b', -625, 1422], ['骆驼桥浜', 'b', -564, 1361],
  ['河沿街', 'b', -722, 955], ['河沿街', 'b', -730, 994], ['河沿街', 'b', -736, 1033], ['河沿街', 'b', -759, 1152], ['河沿街', 'b', -765, 1190], ['河沿街', 'b', -767, 1198], ['河沿街', 'b', -748, 1087],
  // C4
  ['王天井巷', 'a', -706, 818], ['王天井巷', 'a', -700, 776], ['王天井巷', 'a', -698, 742], ['王天井巷', 'a', -695, 698], ['王天井巷', 'a', -691, 657], ['王天井巷', 'a', -687, 616], ['王天井巷', 'a', -684, 575], ['王天井巷', 'a', -683, 533], ['王天井巷', 'a', -683, 496], ['王天井巷', 'a', -681, 455], ['河沿下塘', 'a', -666, 454], ['河沿下塘', 'a', -666, 495], ['河沿下塘', 'a', -667, 535], ['河沿下塘', 'a', -669, 576], ['河沿下塘', 'b', -669, 616], ['河沿下塘', 'b', -673, 654], ['河沿下塘', 'b', -676, 687], ['河沿下塘', 'a', -680, 730], ['河沿下塘', 'a', -682, 768], ['河沿下塘', 'a', -685, 810],
  ['高师巷', 'b', -692, 583], ['高师巷', 'b', -734, 579], ['高师巷', 'b', -768, 577], ['高师巷', 'b', -801, 570], ['高师巷', 'b', -840, 563], ['高师巷', 'b', -879, 555], ['高师巷', 'b', -919, 548],
  ['马大箓巷', 'b', -908, 461], ['马大箓巷', 'b', -869, 467], ['马大箓巷', 'b', -829, 473], ['马大箓巷', 'b', -789, 478], ['马大箓巷', 'b', -748, 481], ['马大箓巷', 'b', -714, 486],
  ['河沿街', 'b', -715, 890], ['河沿街', 'b', -719, 932], ['河沿街', 'b', -711, 852],
  ['', 'b', -603, 950], ['', 'b', -598, 885],
  ['三茅观巷', 'b', -999, 515],
  // C5
  ['王天井巷', 'a', -681, 442], ['王天井巷', 'a', -682, 406], ['王天井巷', 'a', -677, 364], ['王天井巷', 'a', -674, 330], ['王天井巷', 'a', -671, 288], ['王天井巷', 'a', -666, 253], ['王天井巷', 'a', -660, 209], ['王天井巷', 'a', -655, 167], ['河沿下塘', 'a', -625, 139], ['河沿下塘', 'a', -631, 174], ['河沿下塘', 'a', -637, 215], ['河沿下塘', 'a', -643, 253], ['河沿下塘', 'a', -646, 293], ['河沿下塘', 'b', -655, 339], ['河沿下塘', 'b', -657, 370], ['河沿下塘', 'b', -662, 414], ['河沿下塘', 'b', -665, 445],
  ['东百花巷', 'b', -865, 271], ['东百花巷', 'b', -831, 277], ['东百花巷', 'b', -791, 285], ['东百花巷', 'b', -751, 292], ['东百花巷', 'b', -711, 298],
  ['西百花巷', 'b', -948, 254], ['西百花巷', 'b', -992, 247],
  ['百花巷', 'b', -669, 304],
  ['花驳巷', 'b', -889, 363], ['花驳巷', 'a', -844, 371], ['花驳巷', 'b', -814, 376], ['花驳巷', 'b', -776, 380], ['花驳巷', 'a', -732, 387],
  ['海红坊', 'b', -630, -7],
  ['新春巷', 'b', -637, 49], ['新春巷', 'b', -633, 9], ['新春巷', 'b', -626, -30],
  ['马医科', 'b', -592, -18], ['马医科', 'b', -549, -10], ['马医科', 'b', -512, 2],
  ['包衙前', 's', -995, 442],
  ['斑竹巷', 'b', -602, -21],
  ['永定寺弄', 'b', -599, -46],
  ['', 'b', -528, 214], ['', 'b', -531, 247], ['', 'b', -523, 183],
  // C6
  ['新春巷', 'h', -623, -55], ['新春巷', 'h', -617, -95], ['新春巷', 'h', -611, -135], ['新春巷', 'h', -606, -175], ['新春巷', 'h', -603, -216], ['新春巷', 'h', -595, -258], ['新春巷', 'h', -592, -292], ['新春巷', 'h', -587, -337], ['新春巷', 'h', -676, -331],
  ['吴县直街', 'b', -935, -400],
  ['西麒麟巷', 'b', -618, -87],
  ['长春巷', 'b', -649, -187], ['长春巷', 'b', -685, -193], ['长春巷', 'b', -725, -195], ['长春巷', 'b', -767, -199],
  ['吴直殿巷', 'b', -597, -248],
  ['古吴路', 'b', -857, -209], ['古吴路', 'b', -900, -214], ['古吴路', 'b', -942, -217], ['古吴路', 'b', -982, -221],
  ['金太史巷', 'b', -504, -163], ['金太史巷', 'b', -544, -169], ['金太史巷', 'b', -576, -176],
  ['富郎中巷', 'b', -870, -551], ['富郎中巷', 'a', -827, -542], ['富郎中巷', 'a', -797, -535],
  ['永定寺弄', 'b', -584, -177], ['永定寺弄', 'b', -597, -57], ['永定寺弄', 'b', -589, -322],
  // D4
  ['祥符寺巷', 'b', -21, 800], ['祥符寺巷', 'b', -62, 792], ['祥符寺巷', 'b', -99, 783],
  // D5
  ['马医科', 'b', -457, 13], ['马医科', 'b', -416, 19], ['马医科', 'a', -377, 27], ['马医科', 'a', -337, 33], ['马医科', 'b', -498, 6],
  ['', 'b', -317, -49],
  // (D5 spot-check 11-10: 庆元坊's arm north past the 老年大学 gate, brought back to the map, is poured concrete, 全景 2014-05
  // 庆元坊 #1 looking down 349°; the brick of the lane it meets stops here.)
  ['', 'a', -451, -49],
  // D6
  ['幽兰巷', 'a', -492, -500], ['幽兰巷', 'a', -451, -491], ['幽兰巷', 'a', -371, -479], ['幽兰巷', 'b', -413, -485],
  ['金太史巷', 'b', -488, -161],
  ['', 'b', -446, -58], ['', 'b', -374, -51], ['', 'b', -500, -68], ['', 'b', -413, -56],
  // E3
  ['谢衙前', 'a', 271, 1151], ['谢衙前', 'a', 231, 1145], ['谢衙前', 'a', 194, 1138], ['谢衙前', 'b', 78, 1109], ['谢衙前', 'b', 36, 1101], ['谢衙前', 'b', 4, 1099],
  ['前庙巷', 'h', 4, 1229], ['前庙巷', 'h', 45, 1238], ['前庙巷', 'h', 64, 1262], ['前庙巷', 'h', 82, 1284], ['前庙巷', 'h', 129, 1299], ['前庙巷', 'h', 155, 1307], ['前庙巷', 'h', 188, 1315], ['前庙巷', 'a', 234, 1322],
  ['潘儒巷', 'b', 347, 1346], ['潘儒巷', 'b', 387, 1356], ['潘儒巷', 'b', 421, 1365],
  // E4
  ['曹胡徐巷', 'b', 448, 800], ['曹胡徐巷', 'b', 489, 807], ['曹胡徐巷', 'b', 416, 792],
  ['史家巷', 'b', 171, 747], ['史家巷', 'b', 212, 756], ['史家巷', 'b', 255, 762], ['史家巷', 'a', 289, 770], ['史家巷', 'a', 332, 779], ['史家巷', 'b', 161, 745],
  ['大新巷', 'a', 87, 534], ['大新巷', 'b', 78, 571], ['大新巷', 'b', 69, 613], ['大新巷', 'b', 62, 652], ['大新巷', 'b', 58, 687],
  ['书院弄', 'b', 248, 762],
  ['东花桥巷', 'b', 383, 874], ['东花桥巷', 'b', 491, 901], ['东花桥巷', 'a', 329, 865],
  ['落瓜桥下塘', 'b', 336, 825], ['落瓜桥下塘', 'b', 348, 739], ['落瓜桥下塘', 'b', 356, 703], ['落瓜桥下塘', 'b', 364, 666], ['落瓜桥下塘', 'b', 367, 629], ['落瓜桥下塘', 'b', 379, 591],
  // E5
  ['颜家巷', 'b', 240, -15], ['颜家巷', 'b', 278, -2], ['颜家巷', 'a', 437, 33], ['颜家巷', 'a', 477, 39],
  ['碧凤坊一弄', 'a', 405, 187], ['碧凤坊一弄', 'b', 411, 140], ['碧凤坊一弄', 'b', 424, 72],
  ['落瓜桥下塘', 't', 467, 171], ['落瓜桥下塘', 't', 476, 131], ['落瓜桥下塘', 't', 483, 102], ['落瓜桥下塘', 't', 489, 59],
  ['', 'b', 275, -41],
  // E6
  ['草桥弄', 'b', 322, -306], ['草桥弄', 'b', 277, -317], ['草桥弄', 'b', 241, -325], ['草桥弄', 'b', 208, -332],
  ['莲目巷', 'b', 221, -114], ['莲目巷', 'a', 262, -106], ['莲目巷', 'a', 295, -99], ['莲目巷', 'b', 341, -90],
  ['元和路', 'b', 414, -358], ['元和路', 'b', 457, -346], ['元和路', 'b', 493, -338],
  ['', 'b', 282, -70],
  // F1
  ['', 'b', 755, 2120], ['', 'b', 763, 2043],
  // F4
  ['曹胡徐巷', 'b', 499, 809], ['曹胡徐巷', 'b', 539, 817], ['曹胡徐巷', 'b', 581, 826], ['曹胡徐巷', 'b', 629, 834], ['曹胡徐巷', 'b', 671, 841], ['曹胡徐巷', 'b', 742, 861],
  ['菉葭巷', 'a', 499, 669], ['菉葭巷', 'a', 541, 675], ['菉葭巷', 'a', 582, 683], ['菉葭巷', 'a', 617, 691], ['菉葭巷', 'a', 658, 698], ['菉葭巷', 'a', 700, 706], ['菉葭巷', 'a', 739, 714], ['菉葭巷', 'b', 776, 722],
  ['佛兰弄', 'b', 560, 822],
  ['东花桥巷', 'b', 491, 901],
  // F6
  ['甫桥下塘', 'h', 589, -307], ['甫桥下塘', 'a', 655, -366], ['甫桥下塘', 'a', 658, -405], ['甫桥下塘', 'b', 666, -530],
  ['皇宫后', 'b', 543, -325], ['皇宫后', 'b', 547, -371], ['皇宫后', 'b', 551, -408], ['皇宫后', 'b', 556, -448], ['皇宫后', 'b', 564, -487], ['皇宫后', 'b', 567, -528],
  ['苏公弄', 'b', 770, -168], ['苏公弄', 'b', 777, -205], ['苏公弄', 'b', 782, -247], ['苏公弄', 'b', 787, -286], ['苏公弄', 'b', 789, -329],
  ['元和路', 'b', 504, -335], ['元和路', 'b', 581, -311],
  ['八宝街', 'b', 899, -338],
  ['', 'b', 753, -400],
  // F3 (B128): 潘儒巷 east of 园林路 asphalt between brick pavement strips (2017-05 #1–3); 东麒麟巷 old brick along the
  // river (2014-05); 大管弄, 东潘儒巷 grey pavers (2014, 2017); the alley by 后芳弄 poured concrete with parking bays
  // (无名巷 #10, asphalt here). (Unnamed lanes the 平江路 quarter made 老巷 with setts are taken back by their points:
  // lanes of `s` 5 are paved too, and turned 小巷. Not the alley north from 东潘儒巷, grey pavers in #12: turned 小巷 its
  // asphalt reached into the setts of the old lane it meets at its north end, (345,846) in the compact map, which no
  // panorama shows; it keeps the setts.)
  ['潘儒巷', 'a', 501, 1384], ['潘儒巷', 'a', 541, 1394], ['潘儒巷', 'a', 581, 1405],
  ['东麒麟巷', 'o', 829, 1359],
  ['大管弄', 'b', 809, 1430],
  ['东潘儒巷', 'b', 610, 1415], ['东潘儒巷', 'b', 660, 1416],
  ['', 'a', 660, 1379],
  // G3 (B131): 张家巷 grey pavers in rows across, worn and patched (2014-05 #1–4); 仓街 north of the cell's south edge,
  // made a lane (roadStandard.mjs PAVED_LANE_PARTS), grey concrete pavers wall to wall (2014-05 #6, 2019-04 #1–5).
  ['张家巷', 'b', 1075, 1302], ['张家巷', 'b', 1106, 1311], ['张家巷', 'b', 1147, 1321], ['张家巷', 'b', 1183, 1328],
  ['仓街', 'b', 1100, 1179], ['仓街', 'b', 1118, 1098], ['仓街', 'b', 1128, 1059], ['仓街', 'b', 1136, 1021], ['仓街', 'b', 1145, 985],
  // B3 (B132): 韩衙庄 grey pavers in rows across from wall to wall, worn and patched (2014-05 #2–7 and the lane Baidu
  // calls 无名巷, which the compact map has as 韩衙庄), asphalt at 桃花桥路 (2022-09 #1). 宝城桥街 asphalt (2019-04 #1,
  // 2017-05 #2), at its west end asphalt down the middle and pavers to the walls (#3). 前新街 asphalt down the middle,
  // grey pavers either side to the walls (2017-05 #1–3). (大营弄 asphalt, 2022-09.)
  ['韩衙庄', 'a', -1428, 1196], ['韩衙庄', 'b', -1392, 1212], ['韩衙庄', 'b', -1358, 1239], ['韩衙庄', 'b', -1331, 1266],
  ['韩衙庄', 'b', -1299, 1288], ['韩衙庄', 'b', -1265, 1301], ['韩衙庄', 'b', -1230, 1316], ['韩衙庄', 'b', -1193, 1322],
  ['宝城桥街', 'a', -1405, 1060], ['宝城桥街', 'a', -1443, 1051], ['宝城桥街', 's', -1473, 1047],
  ['前新街', 's', -1085, 1307], ['前新街', 's', -1093, 1263], ['前新街', 's', -1120, 1252],
  // B3 re-sweep: 桃花坞大街 west of 单家桥, a lane now (roadStandard.mjs PAVED_CAR_PARTS `narrow.lane`): grey pavers in
  // herringbone down the middle, slabs at the walls (全景 2020-03 looking down at (-1000,1151), (-958,1159), (-929,1165);
  // 2022-09 (-878,1175); B3 #1–3, C3 #2–6); asphalt at its mouth on 中街路 (2020-03 B3 #4).
  ['桃花坞大街', 'b', -805, 1198], ['桃花坞大街', 'b', -846, 1183], ['桃花坞大街', 'b', -878, 1175], ['桃花坞大街', 'b', -929, 1165],
  ['桃花坞大街', 'b', -958, 1159], ['桃花坞大街', 'b', -1000, 1151], ['桃花坞大街', 'b', -1040, 1142], ['桃花坞大街', 'b', -1082, 1136],
  // (B3 桃花坞大街 road re-sweep 11-07: the brick runs on to within a few metres of the mouth, 2020-03 #3 looking 264°; the
  // asphalt only in the mouth itself, #4. Second road re-sweep: the mouth's asphalt runs some twenty metres in, past the
  // four-storey block, 2020-03 #4 looking 83°.)
  ['桃花坞大街', 'b', -1094, 1135], ['桃花坞大街', 'a', -1108, 1133], ['桃花坞大街', 'a', -1119, 1132],
];

/** A point this far (compact-map metres) from any lane of its name marks nothing. */
const NEAR = 7;
/** Pieces shorter than this (m) go with their neighbour rather than stand alone. */
const MIN_PIECE = 6;
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Sets `hb` (the bond's code) or `hs` (asphalt with brick sides) on the lanes of `roads` (compact map, after
 * classifyRoads) the panoramas show paved in brick, cutting lanes where the paving changes. `warp` takes real
 * metres to the compact map. Returns counts for the log.
 */
export function paveLanes(roads, nameOf, warp) {
  const stats = { points: 0, missed: 0, brick: 0, sides: 0, setts: 0, cut: 0, spread: 0, missedAt: [] };
  // (Old lanes too, `s` 5, which a point takes back to a 小巷 of brick or asphalt: the 平江路 quarter's rule made every
  // narrow lane near it setts, B128.)
  const isLane = (r) => (r.s === 2 || r.s === 5) && r.k <= 2 && !r.b && !r.hb;
  const byName = new Map();
  for (const r of roads) {
    if (!isLane(r)) continue;
    const name = nameOf(r.n) ?? '';
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(r);
  }
  // Each point on its lane, as the distance along it.
  const marks = new Map();
  for (const [lane, what, x, y] of POINTS) {
    stats.points++;
    const [mx, my] = warp(x, y);
    let best = null;
    for (const r of byName.get(lane) ?? []) {
      let t0 = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [cx, cy, d] = closestOnSegment(mx, my, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]);
        if (!best || d < best.d) best = { r, d, t: t0 + Math.hypot(cx - r.p[i], cy - r.p[i + 1]) };
        t0 += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      }
    }
    if (!best || best.d > NEAR) { stats.missed++; stats.missedAt.push(`${lane || '无名'}(${x},${y})${best ? ` ${best.d.toFixed(0)} m` : ''}`); continue; }
    if (!marks.has(best.r)) marks.set(best.r, []);
    marks.get(best.r).push({ t: best.t, what });
  }
  // Cut each marked lane where its points change, half way between them; short pieces go with their neighbour.
  const paving = new Map();
  for (const [r, list] of marks) {
    list.sort((a, b) => a.t - b.t);
    const L = lengthOf(r.p);
    const runs = [];
    for (const m of list) {
      if (runs.length && runs[runs.length - 1].what === m.what) runs[runs.length - 1].last = m.t;
      else runs.push({ what: m.what, first: m.t, last: m.t });
    }
    let cuts = runs.slice(1).map((run, i) => ({ at: (runs[i].last + run.first) / 2, what: run.what }));
    let pieces = [{ from: 0, what: runs[0].what }, ...cuts.map((c) => ({ from: c.at, what: c.what }))];
    for (let changed = true; changed && pieces.length > 1;) {
      changed = false;
      for (let i = 0; i < pieces.length; i++) {
        const end = i + 1 < pieces.length ? pieces[i + 1].from : L;
        if (end - pieces[i].from >= MIN_PIECE) continue;
        // (Into the longer neighbour.)
        const prev = pieces[i - 1], next = pieces[i + 1];
        const prevLen = prev ? pieces[i].from - prev.from : -1, nextLen = next ? (i + 2 < pieces.length ? pieces[i + 2].from : L) - next.from : -1;
        if (prevLen >= nextLen) pieces.splice(i, 1);
        else { next.from = pieces[i].from; pieces.splice(i, 1); }
        changed = true;
        break;
      }
    }
    // Neighbours the same after merging run together.
    pieces = pieces.filter((p, i) => i === 0 || p.what !== pieces[i - 1].what);
    pieces[0].from = 0;
    const parts = cutAt(r.p, pieces.slice(1).map((p) => p.from));
    // (The first piece keeps the lane's place in the list, the rest go on the end: the street trees and lamps are
    // seeded by a road's place in the list, so splicing pieces in would move every one after it.)
    const k = roads.indexOf(r);
    const made = parts.map((p) => ({ ...r, p }));
    roads[k] = made[0];
    roads.push(...made.slice(1));
    stats.cut += made.length - 1;
    made.forEach((m, i) => paving.set(m, pieces[i].what));
  }
  // Pieces without a point: their named neighbour's along the lane, from piece to piece.
  const ends = new Map();
  const key = (r, end) => (end ? `${r.p[r.p.length - 2]},${r.p[r.p.length - 1]}` : `${r.p[0]},${r.p[1]}`);
  for (const r of roads) {
    if (!isLane(r) || !nameOf(r.n)) continue;
    for (const end of [0, 1]) {
      const k = `${r.n}|${key(r, end)}`;
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(r);
    }
  }
  const queue = [...paving.keys()].filter((r) => paving.get(r) !== 'a' && nameOf(r.n));
  while (queue.length) {
    const r = queue.shift();
    for (const end of [0, 1]) {
      for (const o of ends.get(`${r.n}|${key(r, end)}`) ?? []) {
        if (o === r || paving.has(o)) continue;
        paving.set(o, paving.get(r));
        stats.spread++;
        queue.push(o);
      }
    }
  }
  const bonds = { h: 'herringbone', o: 'old', l: 'along' };
  for (const [r, what] of paving) {
    if (r.s === 5 && what !== 't') { r.s = 2; stats.unset = (stats.unset ?? 0) + 1; }
    if (what === 'b' || bonds[what]) {
      r.hb = BOND_CODES[bonds[what] ?? BONDS[nameOf(r.n) ?? ''] ?? 'bond'];
      stats.brick++;
    } else if (what === 't') {
      r.s = 5;
      stats.setts++;
    } else if (what === 's' && r.w < 5.5) {
      r.hs = 1;
      stats.sides++;
    }
  }
  return stats;
}

function lengthOf(p) {
  let L = 0;
  for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return L;
}

/**
 * A polyline cut at distances `at` (ascending) along it: the pieces, each starting where the last ends.
 * `snap` (m): a cut that near a vertex is made at the vertex itself (one at an end goes), so no piece starts or ends
 * with a stub of a few centimetres — the rounded cut point 0.1 m short of a vertex had left a stub turning off at an
 * angle, an S in the carriageway's line (干将西路 at (-500,-289), 养育巷 at (-372,-356), R70). paveLanes keeps one part
 * per piece and doesn't snap.
 */
export function cutAt(p, at, snap = 0) {
  if (snap > 0) {
    const cum = [0];
    for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    at = at.map((a) => { let best = a, bd = snap; for (const c of cum) if (Math.abs(c - a) < bd) { bd = Math.abs(c - a); best = c; } return best; });
  }
  const parts = [];
  let cur = [p[0], p[1]], t = 0, k = 0;
  for (let i = 2; i < p.length; i += 2) {
    const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    while (k < at.length && at[k] < t + L) {
      const f = (at[k] - t) / L, x = f === 0 ? p[i - 2] : r1(p[i - 2] + (p[i] - p[i - 2]) * f), y = f === 0 ? p[i - 1] : r1(p[i - 1] + (p[i + 1] - p[i - 1]) * f);
      if ((x !== cur[cur.length - 2] || y !== cur[cur.length - 1]) && (x !== p[i] || y !== p[i + 1])) {
        cur.push(x, y);
        parts.push(cur);
        cur = [x, y];
      } else if (x === cur[cur.length - 2] && y === cur[cur.length - 1] && cur.length >= 4) {
        // (A cut on a vertex itself: the way parts there.)
        parts.push(cur);
        cur = [x, y];
      }
      k++;
    }
    cur.push(p[i], p[i + 1]);
    t += L;
  }
  parts.push(cur);
  return parts.filter((q) => q.length >= 4);
}
