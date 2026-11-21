// 扫街补的街头元素 (B115): SWEEP_FINDS and the tables' fixture rows.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: kept, keyOf, warp, wet, street, frontage, yardWalls, yardCement, MOUTH_YARDS, frontageRows, onCarriageway,
//   solid, outBuildings, outHouses, boxRing, fillTest, crossesWalls, frontageFixtures, finds, FIND_STRIDE, sites,
//   gardenWalls, gardenGates, lap, log, R9, poles, ringCentre, fronts, nameOf, scenicGround, estateFix, tableLampAt,
//   RUN_SKIPS, MOUTH_YARD_FRAME, addGreen, rockeries, dutyCars, Raster, gridBounds, fixRings, waterPolys, green,
//   plazas, civicSites, bounds, inTownNew, estateGround, soFar.onFillAt, soFar.hedgeBack, soFar.yardTrees
// Changes (what it changes itself; not what it hands to a function, nor a list's members): street, frontage,
//   yardWalls, yardCement, onFillAt, finds, sites, gardenWalls, gardenGates, R9, poles, hedgeBack, estateFix,
//   tableLampAt, rockeries, dutyCars, yardTrees, green (by addGreen)
// Gives: —
import { TREE, TREE_STRIDE, VEHICLE } from '../lib/streetscape.mjs';
import { WALL_COLOR } from '../lib/streetProfiles.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { awayFromOtherHalf, closestOnSegment, hash01, pointInRing, r1, ringsOverlap, signedArea, unflat } from '../lib/geometry.mjs';
import { FIXTURE_FINDS as FRONTAGE_FIXTURE_FINDS, rowCover } from '../lib/frontageTable.mjs';

export function sweepFinds(soFar) {
  const { kept, keyOf, warp, wet, street, frontage, yardWalls, yardCement, MOUTH_YARDS, frontageRows, onCarriageway,
    solid, outBuildings, outHouses, boxRing, fillTest, crossesWalls, frontageFixtures, finds, FIND_STRIDE, sites,
    gardenWalls, gardenGates, lap, log, R9, poles, ringCentre, fronts, nameOf, scenicGround, estateFix, tableLampAt,
    RUN_SKIPS, MOUTH_YARD_FRAME, addGreen, rockeries, dutyCars, Raster, gridBounds, fixRings, waterPolys, green,
    plazas, civicSites, bounds, inTownNew, estateGround } = soFar;
  // ----- 扫街补的街头元素 (ISSUES B115; docs/sweep.md, the user 11-04: everything seen on the streets goes in) -----
  // From the panoramas, by real points (data/suzhou-core.json metres) snapped to their street: [what, street, from, to,
  // opts]; `to` null for a single thing. what, in `finds` (streetFinds.ts): 'art' a printed hoarding (opts.n its first
  // picture), 'hoard' a plain one (n 0 green, 1 blue), 'ad' an advert on the wall (n which, h its foot), 'stall'
  // vegetable stalls one after another, 'banner' a red banner on the wall (n its words, h its foot), 'railwall' a
  // brick-and-railing front, 'archway' (n 0 granite, 1 timber), 'balustrade'; in `estateFix` (amenities.ts kinds): 'cones',
  // 'posts' (flexible bollards), 'balls' (stone balls), 'bollards' (yellow and black), 'water' (water barriers, n 1
  // yellow), 'crowd' (steel crowd barriers), and one each of 'mirror', 'mast', 'psign', 'canopy', 'poster' (a poster light
  // box), 'cabinet'; 'wall' a white wall with lattice windows (`gardenWalls`); 'rock' a 太湖石 (`rockeries`); 'truck',
  // 'van', 'container', 'lorry', 'crane' parked (`dutyCars`). opts.at: 'back' the back of the pavement (default), 'kerb'
  // on the pavement by the kerb, 'road' on the carriageway by the kerb, 'water' at the water's edge beyond the kerb (干将路's
  // river), 'free' at the real point itself; opts.off: metres further out from there; opts.len: the line's length on the
  // compact map, about its middle (things kept at their real size). The side of the street is the side the real points
  // are on.
  // A railing along the kerb stands just behind the kerb stone, its middle 0.25 m in (at 'kerb' is 0.75 in): the street
  // trees go behind it (kerbBand.mjs), road-standard 栏杆 (r12, 全景 0.2–0.5 m on 桃花桥路, 园林路, 干将东路).
  const KERB_RAIL_OFF = -0.5;
  const SWEEP_FINDS = [
    // D5 spot-check 11-10: 庆元坊's arm north to 马医科, the high white wall under grey tile coping along its east side,
    // a small door in it (全景 2014-05 庆元坊 #1 looking 79°, 349°, 169°).
    ['lowwall', '', [-450, -58], [-454, -33], { off: 0.3, h: 3.2 }],
    // D4 (B107's leftovers): 人民路's east side by the cleared lot north of 察院场, a white wall with lattice windows
    // under dark tiles, a blue printed hoarding at its south end (全景 2022-09 #17–18).
    ['wall', '人民路', [-358, 562], [-370, 606]],
    ['art', '人民路', [-354, 536], [-357, 559], { n: 4 }],
    // F1 (B114's leftovers): 北园路's south side east of 百家巷, printed hoardings of the city's public-service
    // pictures (全景 2019-04 #6–7); north of the road east of 880, lorries and a van on the open ground (#11–12).
    ['art', '北园路', [690, 1975], [768, 1966], { n: 0 }],
    ['truck', '北园路', [905, 1975], null, { at: 'free' }],
    ['truck', '北园路', [925, 1972], null, { at: 'free' }],
    ['van', '北园路', [945, 1969], null, { at: 'free' }],
    // D6 (B113's leftovers): along the shed row on 锦帆路's east side, the long 国家公益彩票 board over the shutters;
    // cones and flexible bollards by the gate opposite (全景 2019-04 #4–5).
    ['ad', '锦帆路', [-48, -446], [-48, -478], { n: 0, h: 3.0 }],
    ['cones', '锦帆路', [-75, -412], [-75, -424], { at: 'kerb' }],
    ['posts', '锦帆路', [-52, -414], [-52, -422], { at: 'kerb' }],
    // 吉由巷's corner: granite balls keeping cars off the step (#3).
    ['balls', '吉由巷', [-160, -190], [-150, -190], { at: 'kerb' }],
    // C5 (B109's leftovers): 新春巷's street market, stalls along both sides (全景 2016-03, 2022-01 #2).
    ['stall', '新春巷', [-655, 100], [-655, 72]],
    ['stall', '新春巷', [-638, 96], [-638, 76]],
    // E6 (B115). 干将东路's river belt by 宫巷: a terrace on the water with a big 太湖石, a red timber 牌楼 under grey
    // tiles between two granite 牌坊, a granite balustrade along the water (全景 2019-04 #18, 2021-04 #2).
    ['archway', '干将东路', [210, -228], [216, -228], { at: 'kerb', off: 3.5, len: 5, n: 0 }],
    ['archway', '干将东路', [232, -228], [240, -228], { at: 'kerb', off: 3.5, len: 7, n: 1 }],
    ['archway', '干将东路', [256, -228], [262, -228], { at: 'kerb', off: 3.5, len: 5, n: 0 }],
    ['rock', '干将东路', [224, -232], null, { at: 'kerb', off: 1.6 }],
    ['balustrade', '干将东路', [204, -228], [268, -228], { at: 'water', off: -0.5 }],
    // The telecom mast at 公园路's corner (干将东路 #9, 公园路 #2, 2021-22).
    ['mast', '干将东路', [334, -242], null],
    // 公园路: stone balls before the school's forecourt (#5), a blue canopy and crowd barriers at a school gate (#4),
    // cones by the park (#8), a poster box on the east side (#5).
    ['balls', '公园路', [356, -328], [357, -342], { at: 'kerb' }],
    ['canopy', '公园路', [376, -302], null, { at: 'back', off: -1.8 }],
    ['crowd', '公园路', [374, -296], [375, -308], { at: 'kerb' }],
    ['cones', '公园路', [387, -452], [388, -460], { at: 'kerb' }],
    ['poster', '公园路', [376, -338], null, { at: 'kerb' }],
    // 五卅路: stone balls and cones (#3), a water barrier and a flexible bollard (#4), a convex mirror at a lane's mouth
    // (#5), stone balls at the stadium end (#7), poster boxes (#4, #6).
    ['balls', '五卅路', [166, -386], [166, -394], { at: 'kerb' }],
    ['cones', '五卅路', [179, -396], [179, -400], { at: 'kerb' }],
    ['water', '五卅路', [181, -410], [181, -413], { at: 'kerb', n: 1 }],
    ['posts', '五卅路', [181, -418], null, { at: 'kerb' }],
    ['mirror', '五卅路', [164, -450], null, { at: 'kerb' }],
    ['balls', '五卅路', [184, -536], [184, -548], { at: 'kerb' }],
    ['poster', '五卅路', [181, -425], null, { at: 'kerb' }],
    ['poster', '五卅路', [168, -470], null, { at: 'kerb' }],
    // 富仁坊巷 by the little green: stone balls at the kerbs (#4–5).
    ['balls', '富仁坊巷', [44, -84], [52, -83], { at: 'kerb' }],
    ['balls', '富仁坊巷', [14, -77], [21, -76], { at: 'kerb' }],
    // 宫巷's P sign by the parked cars (#2); 阔巷's P sign, switch cabinets and red banner on the west wall (#2).
    ['psign', '宫巷', [228, -160], null, { at: 'back' }],
    ['psign', '阔巷', [52, -224], null, { at: 'back' }],
    ['cabinet', '阔巷', [52, -229], null, { at: 'kerb' }],
    ['banner', '阔巷', [51, -220], [51, -236], { n: 0, h: 1.9 }],
    // 由巷's stone balls by 干将路 (#1); 前根子巷's balls by 干将路 (#1); kept back from the junctions.
    ['balls', '由巷', [361, -158], [369, -158], { at: 'kerb' }],
    ['balls', '前根子巷', [66, -296], [76, -296], { at: 'kerb' }],
    // 草桥弄: the school gate is in ESTATE_GATES; blue crowd barriers round the car park (#3).
    ['crowd', '草桥弄', [238, -333], [246, -332], { at: 'kerb' }],
    // 元和路's north side: 市一中's front, grey brick under a white wave of coping between stone piers with lamp balls,
    // black railings over it (全景 2019-04 #1–3).
    // (In two, its gate between them: B119.)
    ['railwall', '元和路', [410, -352], [458, -342]],
    ['railwall', '元和路', [474, -338], [495, -332]],
    // 环体路 by the stadium: yellow and black bollards along the kerbs (#1, #2, #4); a red container lorry and a truck
    // crane on the north side, a blue lorry on the south (#3, 2019-04; the user, 11-04: build the big lorries).
    ['bollards', '环体路', [92, -514], [165, -510], { at: 'kerb' }],
    ['bollards', '环体路', [48, -540], [66, -522], { at: 'kerb' }],
    ['container', '环体路', [100, -498], null],
    ['crane', '环体路', [80, -500], null],
    ['lorry', '环体路', [128, -514], null],
    // ===== B116: the first ten cells looked at again for every street thing (the user, 11-04). =====
    // D5 (全景 2016-22). 乔司空巷: a yellow site cabin, a little square of palms (#1, #3), wooden tubs with trees along
    // both pavements (#4, #7–8), a P sign (#5).
    ['tubs', '乔司空巷', [-130, 350], [-110, 350], { at: 'kerb' }],
    ['tubs', '乔司空巷', [-280, 340], [-232, 340], { at: 'kerb' }],
    ['tubs', '乔司空巷', [-280, 324], [-232, 324], { at: 'kerb' }],
    ['psign', '乔司空巷', [-175, 342], null, { at: 'kerb' }],
    // 九胜巷: stone balls and a P sign at 观前's end (#1), a cone (#3), stone balls at 人民路 (#5).
    ['balls', '九胜巷', [-100, 106], [-92, 106], { at: 'kerb' }],
    ['psign', '九胜巷', [-106, 96], null, { at: 'kerb' }],
    ['cones', '九胜巷', [-188, 84], null, { at: 'kerb' }],
    ['balls', '九胜巷', [-270, 82], [-262, 82], { at: 'kerb' }],
    // 人民路: poster boxes on the east pavement (#4, #8), a two-sided poster board in the median (#16).
    ['poster', '人民路', [-270, 15], null, { at: 'kerb' }],
    ['poster', '人民路', [-269, 40], null, { at: 'kerb' }],
    ['polePoster', '人民路', [-340, 291], null, { at: 'kerb', off: 0.6 }],
    // 北局: A-boards (#1). 因果巷: a limit-5 sign (#4), public bike docks (#5).
    ['aboard', '北局', [-90, 10], null, { at: 'kerb', n: 0 }],
    ['aboard', '北局', [-80, 10], null, { at: 'kerb', n: 1 }],
    ['sign', '因果巷', [-238, 438], null, { at: 'kerb', n: 4 }],
    ['dock', '因果巷', [-286, 430], null, { at: 'kerb', n: 8 }],
    // 塔倪巷: no-parking, P and straight-on signs (#1), the big printed posters along the mall's foot (#3–4), cones
    // along the white wall (#5), a P sign (#4).
    ['sign', '塔倪巷', [-102, 52], null, { at: 'kerb', n: 3 }],
    ['ad', '塔倪巷', [-200, 44], [-160, 44], { n: 9, h: 0.3 }],
    ['cones', '塔倪巷', [-262, 14], [-250, 14], { at: 'kerb' }],
    ['psign', '塔倪巷', [-212, 22], null, { at: 'kerb' }],
    // 大井巷: an A-board, cones in the car park (#1–4). 宜多宾巷's cones.
    ['aboard', '大井巷', [-226, -36], null, { at: 'kerb', n: 0 }],
    ['cones', '大井巷', [-150, -14], [-146, -14], { at: 'kerb' }],
    // 平安坊: three flagpoles before the hall (#1), two more (#3), the brown 步行区域 sign (#5, 2016: a notice board).
    ['flags', '平安坊', [-138, 348], null, { at: 'back' }],
    ['notice', '平安坊', [-118, 186], null, { at: 'kerb' }],
    // 施相公弄: a P sign (#3), three red umbrellas by the chemist (#4). 泗通桥弄: a P sign, a stone bowl (#1).
    ['psign', '施相公弄', [-38, 262], null, { at: 'kerb' }],
    ['umbrellas', '施相公弄', [-42, 300], [-36, 306], { at: 'kerb', n: 0 }],
    // (泗通桥弄 is not in OSM: by 人民路 at its mouth.)
    ['psign', '人民路', [-102, 404], null, { at: 'back' }],
    ['pot', '人民路', [-114, 404], null, { at: 'back' }],
    // 邵磨针巷: red A-boards (#4), yellow cones along the east side (#6). 马医科: stone balls (#5).
    ['aboard', '邵磨针巷', [-92, 48], null, { at: 'kerb', n: 0 }],
    ['aboard', '邵磨针巷', [-84, 60], null, { at: 'kerb', n: 0 }],
    ['cones', '邵磨针巷', [-74, -30], [-74, -20], { at: 'kerb' }],
    ['balls', '马医科', [-308, 40], [-290, 40], { at: 'kerb' }],
    // E5 (2014-19). 大成坊: a P sign and cones (#1–2), the food stalls' green umbrellas down the east side (#3–6).
    ['psign', '大成坊', [40, 410], null, { at: 'kerb' }],
    ['cones', '大成坊', [44, 404], [44, 400], { at: 'kerb' }],
    ['umbrellas', '大成坊', [62, 262], [62, 300], { at: 'kerb', n: 1 }],
    // 宫巷: a P sign and a cone at 观前 (#1), no-parking signs (#4).
    ['psign', '宫巷', [170, 104], null, { at: 'kerb' }],
    ['cones', '宫巷', [186, 104], null, { at: 'kerb' }],
    ['sign', '宫巷', [200, -2], null, { at: 'kerb', n: 3 }],
    // 洙泗巷: a site's striped tarp wall and bollards across the end (#1), concrete bowls with trees (#2), the long
    // printed board along a shed's eaves (#5).
    ['hoard', '洙泗巷', [276, 262], [276, 280], { n: 1 }],
    ['posts2', '洙泗巷', [266, 266], [274, 266], { at: 'free', n: 0 }],
    ['pot', '洙泗巷', [254, 316], null, { at: 'kerb' }],
    ['pot', '洙泗巷', [264, 326], null, { at: 'kerb' }],
    ['ad', '洙泗巷', [252, 430], [252, 450], { n: 10, h: 3.2 }],
    // 珍珠弄: a no-parking sign (#2), stone balls (#4). 碧凤坊: white A-boards (#5), a red umbrella and a no-parking sign
    // (#8, #10). 碧凤坊一弄: glass notice cases along the wall (#4). 蔡汇河头: the same (#1).
    ['sign', '珍珠弄', [270, 86], null, { at: 'kerb', n: 3 }],
    ['balls', '珍珠弄', [188, 78], [188, 84], { at: 'kerb' }],
    ['aboard', '碧凤坊', [336, 166], null, { at: 'kerb', n: 1 }],
    ['aboard', '碧凤坊', [342, 178], null, { at: 'kerb', n: 1 }],
    ['umbrella', '碧凤坊', [468, 190], null, { at: 'kerb', n: 0 }],
    ['sign', '碧凤坊', [484, 206], null, { at: 'kerb', n: 3 }],
    ['cases', '碧凤坊一弄', [430, 58], [430, 80], { h: 1.0 }],
    ['cases', '蔡汇河头', [372, 96], [372, 104], { h: 1.0 }],
    // 第一天门 a switch cabinet; 落瓜桥下塘 a restaurant's tables out on the pavement; 西脚门 a no-parking sign, a P sign, a cone.
    ['cabinet', '第一天门', [160, 46], null, { at: 'kerb' }],
    ['stoneTable', '落瓜桥下塘', [460, 172], null, { at: 'kerb' }],
    ['sign', '西脚门', [106, 404], null, { at: 'kerb', n: 3 }],
    ['psign', '西脚门', [106, 410], null, { at: 'kerb' }],
    ['cones', '西脚门', [104, 400], null, { at: 'kerb' }],
    // 观巷: a cone and black-and-yellow bollards round the open ground (#2). 观成巷: orange cones (#4).
    ['bollards', '观巷', [284, 112], [284, 130], { at: 'kerb' }],
    ['cones', '观成巷', [48, 382], [56, 382], { at: 'kerb' }],
    // 青州观前: clothes racks out in the lane (#1–2). 颜家巷: the school's name board (#2), a no-parking sign (#4).
    ['rack', '青州观前', [258, 348], null, { at: 'kerb' }],
    ['rack', '青州观前', [300, 357], null, { at: 'kerb' }],
    ['notice', '颜家巷', [276, -10], null, { at: 'back', n: 1 }],
    ['sign', '颜家巷', [433, 40], null, { at: 'kerb', n: 3 }],
    // D4 (2017-22). 人民路: red-and-white crash posts on the medians' ends (#1–2), a two-sided light box in the median
    // (#19), the blue chevrons at a railing's end (#21), the green printed hoarding along the lot (#11–14, west side),
    // the blue one before the white wall (#17), an LED message board (马大篡巷 #3).
    ['posts2', '人民路', [-428, 925], null, { at: 'kerb', n: 1 }],
    ['posts2', '人民路', [-428, 885], null, { at: 'kerb', n: 1 }],
    ['polePoster', '人民路', [-386, 650], null, { at: 'kerb', off: 0.6 }],
    ['chevron', '人民路', [-404, 769], null, { at: 'kerb', face: 'along' }],
    ['art', '人民路', [-394, 455], [-396, 540], { n: 3 }],
    ['art', '人民路', [-360, 565], [-360, 585], { n: 5 }],
    ['polePoster', '人民路', [-385, 540], null, { at: 'kerb', off: 0.6, n: 1 }],
    // 察院场北's lot: a string of pennants and loose cones (无名巷 #5).
    ['pennants', '人民路', [-110, 554], [-80, 554], { at: 'free', h: 2.0 }],
    // 史家巷: a green switch cabinet (#1); 因果巷: a red hoarding round a shop being fitted out (#3).
    ['cabinet', '史家巷', [-10, 702], null, { at: 'kerb' }],
    ['hoard', '因果巷', [-92, 452], [-76, 452], { n: 0 }],
    // 白塔西路: walk-ups being done up under green nets (#2–3, #6), a yellow 注意行人 triangle (#4), a cone (#7).
    ['site', '白塔西路', [-46, 934], [-30, 934], { h: 15 }],
    ['site', '白塔西路', [-86, 928], [-68, 928], { h: 15 }],
    ['site', '白塔西路', [-206, 908], [-188, 908], { h: 15 }],
    ['triangle', '白塔西路', [-112, 918], null, { at: 'kerb' }],
    ['cones', '白塔西路', [-240, 900], null, { at: 'kerb' }],
    // 皮市街: a fruit stall (#1), a stall at the kerb (#4). 祥符寺巷: a coloured umbrella over a stall (#1).
    ['stall', '皮市街', [8, 594], [8, 600]],
    ['stall', '皮市街', [-32, 832], [-32, 838]],
    ['umbrella', '祥符寺巷', [-30, 794], null, { at: 'kerb', n: 4 }],
    // 闾邱坊巷: a red 足浴 A-board (#3), a red banner on the wall (#8). 马大篡巷: cones in the yellow bays (#1), a brick-red cabinet (#2).
    ['aboard', '闾邱坊巷', [-322, 648], null, { at: 'kerb', n: 1 }],
    ['banner', '闾邱坊巷', [-130, 696], [-112, 696], { n: 1, h: 1.6 }],
    ['cones', '马大篡巷', [-455, 512], [-450, 512], { at: 'kerb' }],
    ['cabinet', '马大篡巷', [-418, 515], null, { at: 'kerb' }],
    // E4 (2017-19). 临顿路: crash posts at a median (#5), poster boxes in the belt (#6–7: the light boxes rule).
    ['posts2', '临顿路', [376, 792], null, { at: 'kerb', n: 1 }],
    // 史家巷: a red banner hoarding (#1), quilts on a rack (#4), the community board (#5), a fruit stall (#8), a seafood
    // stall under a blue umbrella and the 中国福利彩票 board (#9).
    ['banner', '史家巷', [166, 742], [176, 742], { n: 2, h: 0.6 }],
    ['rack', '史家巷', [290, 776], null, { at: 'kerb' }],
    ['notice', '史家巷', [334, 772], null, { at: 'kerb' }],
    ['stall', '史家巷', [4, 720], [4, 726]],
    ['stall', '史家巷', [36, 726], [36, 731]],
    ['umbrella', '史家巷', [33, 728], null, { at: 'kerb', n: 3 }],
    ['ad', '史家巷', [36, 714], [46, 714], { n: 8, h: 2.4 }],
    // 大新巷: stone balls at 白塔西路 (#1), a fishmonger's tubs (#2), a red banner (#5).
    ['balls', '大新巷', [90, 488], [100, 488], { at: 'kerb' }],
    ['stall', '大新巷', [92, 528], [92, 533]],
    ['banner', '大新巷', [68, 640], [68, 660], { n: 3, h: 1.8 }],
    // 旧学前: an upright digital screen and a light box (#8, #10). 温家岸: a white umbrella (#2).
    ['poster', '旧学前', [127, 506], null, { at: 'kerb' }],
    ['umbrella', '温家岸', [316, 946], null, { at: 'kerb', n: 2 }],
    // 皮市街 #4: light boxes and a P sign; 苏绣里: a covered bike shed; 菉葭巷: a stall's blue awning (#2), a limit-5 sign (#4).
    ['psign', '皮市街', [30, 516], null, { at: 'kerb' }],
    ['umbrella', '菉葭巷', [432, 660], null, { at: 'kerb', n: 3 }],
    ['sign', '菉葭巷', [384, 634], null, { at: 'kerb', n: 4 }],
    // 落瓜桥下塘: a breakfast cart (#2), a red banner on the wall (#7). 赛银巷: three vans.
    ['foodCart', '落瓜桥下塘', [336, 778], null, { at: 'kerb' }],
    ['banner', '落瓜桥下塘', [374, 590], [374, 598], { n: 0, h: 1.6 }],
    ['van', '东花桥巷', [482, 944], null, { at: 'free' }],
    ['van', '东花桥巷', [490, 944], null, { at: 'free' }],
    // C5 (2016-22). 中街路, 养育巷辅路: red poster boxes in the belts (the light boxes rule; #1, #5). 包衙前: stone balls.
    ['balls', '包衙前', [-972, 444], [-960, 444], { at: 'kerb' }],
    // 斑竹巷: red and yellow water barriers at the corner (#2, 2017), by the wall a few metres in from 新春巷 (B118:
    // at the corner itself they stood on the junction's asphalt).
    ['water', '斑竹巷', [-642, 128], [-634, 128], { at: 'kerb', n: 0 }],
    // 新春巷: the 中国福利彩票 board over a shop (#5). 海红坊: more stalls under striped awnings (#1).
    ['ad', '新春巷', [-632, -26], [-632, -34], { n: 8, h: 2.6 }],
    ['stall', '海红坊', [-636, -12], [-636, 0]],
    // (城隍庙's yellow west wall under dark tiles, 无名巷 #1–4, is drawn with the temple now: templeLateWalls, B152.)
    // 景德路: red banners on the south side (#12). 王天井巷: P signs (#7, #9), no-parking (#9), parking fee boards and the
    // waste point's grey hut (#11–12), the little 仿古 pavilion (#14), bollards and a red barrier by the temple wall
    // (#15–17, C4 #10–11), cones (C4 #3, #10).
    ['banner', '景德路', [-570, 138], [-555, 138], { n: 1, h: 1.2 }],
    ['psign', '王天井巷', [-654, 212], null, { at: 'kerb' }],
    ['sign', '河沿下塘', [-625, 132], null, { at: 'kerb', n: 3 }],
    ['psign', '王天井巷', [-676, 492], null, { at: 'kerb' }],
    ['psign', '王天井巷', [-676, 500], null, { at: 'kerb' }],
    ['bollards', '河沿下塘', [-662, 370], [-662, 440], { at: 'kerb' }],
    ['bollards', '河沿下塘', [-660, 448], [-660, 462], { at: 'kerb' }],
    ['water', '河沿下塘', [-660, 446], null, { at: 'kerb', n: 0 }],
    ['cones', '河沿下塘', [-674, 448], null, { at: 'kerb' }],
    ['cones', '王天井巷', [-704, 738], null, { at: 'kerb' }],
    // 花驳巷: blue bins and a green cabinet (#7). 
    ['blueBins', '花驳巷', [-690, 386], null, { at: 'kerb' }],
    ['cabinet', '花驳巷', [-684, 390], null, { at: 'kerb' }],
    // F5 (2017-19). 临顿路: stone balls round a lingbi stone at 钮家巷 (#5). 大儒巷: a glass notice board (#1), the
    // factory's barrier (#2), cones (#7, #10), a P sign (#9).
    ['balls', '临顿路', [536, 74], [536, 80], { at: 'kerb' }],
    ['notice', '大儒巷', [504, 304], null, { at: 'kerb' }],
    // (The arm across the gate, along the street: B118, turned `along` it reached across the pavement into the lane.)
    ['boom', '大儒巷', [548, 314], null, { at: 'back' }],
    ['cones', '大儒巷', [744, 362], [752, 362], { at: 'kerb' }],
    ['psign', '大儒巷', [818, 374], null, { at: 'kerb' }],
    ['cones', '大儒巷', [858, 382], [864, 382], { at: 'kerb' }],
    // 平江路: a red umbrella (#1). 建新巷: a straight-on sign (#3), black-and-white bollards (#4).
    ['umbrella', '平江路', [962, 44], null, { at: 'kerb', n: 0 }],
    ['sign', '建新巷', [686, 8], null, { at: 'kerb', n: 5 }],
    ['posts2', '建新巷', [650, -6], [665, -6], { at: 'kerb', n: 2 }],
    // 肖家巷: notice cases on the walls (#3–4), a P sign (#3). 钮家巷: no-parking (#1), a planter (#3), a red banner and a
    // cabinet (#8), a stone table (#9), stone balls and a red planter at 临顿路 (#11).
    ['cases', '肖家巷', [536, 232], [548, 232], { h: 1.0 }],
    ['cases', '肖家巷', [580, 240], [594, 240], { h: 1.0 }],
    ['psign', '肖家巷', [548, 244], null, { at: 'kerb' }],
    ['sign', '钮家巷', [912, 146], null, { at: 'kerb', n: 3 }],
    ['pot', '钮家巷', [848, 130], null, { at: 'kerb' }],
    ['banner', '钮家巷', [646, 110], [660, 110], { n: 0, h: 1.4 }],
    ['cabinet', '钮家巷', [650, 108], null, { at: 'kerb' }],
    ['stoneTable', '钮家巷', [622, 92], null, { at: 'kerb' }],
    ['balls', '钮家巷', [532, 68], [544, 68], { at: 'kerb' }],
    // C4 (2015-22). 东中市: crash posts at the railings' ends (#1, #5). 中街路: poster boxes (the rule). 宋仙洲巷: a stall (#1).
    ['posts2', '东中市', [-595, 830], null, { at: 'kerb', n: 1 }],
    ['posts2', '东中市', [-837, 792], null, { at: 'kerb', n: 1 }],
    ['stall', '宋仙洲巷', [-990, 644], [-990, 648]],
    // 河沿街: blue bins under a shed (无名巷 #3), washing on a rack (无名巷 #5). 曹家巷: blue bins (#7).
    // (The bins 12 m south of the bend: on it they stood out on the corner's asphalt, B118.)
    ['blueBins', '河沿街', [-716, 834], null, { at: 'kerb' }],
    ['rack', '河沿街', [-608, 948], null, { at: 'kerb' }],
    ['blueBins', '曹家巷', [-890, 656], null, { at: 'kerb' }],
    // 桑叶弄: an estate's barrier arm and a red banner (#4). 沙皮巷: P signs (#1), a green lorry.
    ['boom', '桑叶弄', [-512, 716], null, { at: 'back' }],
    ['banner', '桑叶弄', [-512, 722], [-512, 712], { n: 2, h: 2.4 }],
    ['psign', '沙皮巷', [-670, 668], null, { at: 'kerb' }],
    ['truck', '沙皮巷', [-680, 680], null],
    // 阁村坊巷: a yellow water barrier and a crowd barrier (#1). 马大箓巷: a red banner (#6).
    // (Clear of the corner with 王天井巷 and 高师巷, B118.)
    ['water', '阁村坊巷', [-686, 588], null, { at: 'kerb', n: 1 }],
    ['crowd', '阁村坊巷', [-680, 588], null, { at: 'kerb' }],
    ['banner', '马大箓巷', [-712, 478], [-700, 478], { n: 3, h: 1.6 }],
    // F4 (2015-19). 平江路: a wooden A-board (#1). 菉葭巷: no-parking (#3), a red banner, a painted wall and a warning
    // triangle (#4), wooden tubs and a wooden bin by the hotel (#6), granite blocks and a P sign (#8).
    ['aboard', '平江路', [856, 590], null, { at: 'kerb', n: 2 }],
    ['sign', '菉葭巷', [588, 688], null, { at: 'kerb', n: 3 }],
    ['banner', '菉葭巷', [612, 698], [624, 698], { n: 1, h: 2.2 }],
    ['wallart', '菉葭巷', [620, 682], [640, 682], { n: 2, h: 0.5 }],
    ['triangle', '菉葭巷', [632, 684], null, { at: 'kerb' }],
    ['tubs', '菉葭巷', [696, 698], [702, 698], { at: 'kerb' }],
    ['blocks', '菉葭巷', [768, 714], [788, 714], { at: 'kerb' }],
    ['psign', '菉葭巷', [770, 716], null, { at: 'kerb' }],
    // D6 (2019-22). 人民路 by 乐桥: chevrons on the medians' noses (#1, #4), the LED screen's tall red board (#8), red-
    // and-white posts across the junction (#9), the TOD site's green hoarding (#8–9), a limit-30 sign (#10), a light
    // box (#11), the non-motor lane sign (#29).
    ['chevron', '人民路', [-214, -349], null, { at: 'kerb', face: 'along' }],
    ['chevron', '人民路', [-202, -465], null, { at: 'kerb', face: 'along' }],
    ['polePoster', '人民路', [-256, -90], null, { at: 'kerb' }],
    ['posts2', '人民路', [-262, -126], [-250, -126], { at: 'free', n: 1 }],
    ['art', '人民路', [-246, -82], [-246, -140], { n: 0 }],
    ['sign', '人民路', [-254, -170], null, { at: 'kerb', n: 0 }],
    ['poster', '人民路', [-240, -210], null, { at: 'kerb' }],
    ['sign', '人民路', [-206, -344], null, { at: 'kerb', n: 6 }],
    // 干将东路: the gantry advert over the tunnel's mouth at 乐桥 (#9).
    ['gantry', '干将东路', [-200, -301], [-200, -313], { at: 'free', h: 5.0 }],
    // 吉由巷: red flower troughs (#2: wooden tubs), a no-parking sign (#3). 嘉馀坊: the green hoarding (#2).
    ['tubs', '吉由巷', [-198, -214], [-192, -214], { at: 'kerb' }],
    ['sign', '吉由巷', [-152, -192], null, { at: 'kerb', n: 3 }],
    ['hoard', '嘉馀坊', [-305, -142], [-290, -142], { n: 0 }],
    // 富仁坊巷: a crash post in the junction (#1), a red kiosk (#3). 调丰巷 and 邵磨针巷: red kiosks (#1, #3).
    ['posts2', '富仁坊巷', [-246, -130], null, { at: 'free', n: 1 }],
    ['kiosk', '富仁坊巷', [-160, -114], null, { at: 'back', off: -0.4, n: 1 }],
    ['kiosk', '调丰巷', [-44, -176], null, { at: 'back', off: -0.4, n: 1 }],
    ['kiosk', '邵磨针巷', [-48, -170], null, { at: 'back', off: -0.4, n: 0 }],
    // 幽兰巷: green bins and a cabinet, a no-parking sign (#1). 庆元坊: cones along the cleared lot (#3). 张果老巷: a yellow
    // water barrier, a green cabinet (#1). 锦帆路: crash barrels (#2), yellow cones (#3), a P sign (#5).
    ['blueBins', '幽兰巷', [-414, -492], null, { at: 'kerb', n: 1 }],
    ['sign', '幽兰巷', [-418, -490], null, { at: 'kerb', n: 3 }],
    ['cones', '庆元坊', [-430, -280], [-430, -262], { at: 'kerb' }],
    ['water', '张果老巷', [-74, -356], null, { at: 'kerb', n: 1 }],
    ['cabinet', '张果老巷', [-80, -354], null, { at: 'kerb' }],
    ['barrel', '锦帆路', [-80, -334], null, { at: 'kerb' }],
    ['barrel', '锦帆路', [-80, -344], null, { at: 'kerb' }],
    ['cones', '锦帆路', [-72, -392], [-72, -388], { at: 'kerb' }],
    ['psign', '锦帆路', [-70, -458], null, { at: 'kerb' }],
    // F1 (2017-19). 北园路: dark granite blocks along the north pavement (#1–4), public bike docks and a clothes-recycling
    // bin (#5), cones at a gate (#9). 政园小区's notice board (无名巷 #1).
    ['blocks', '北园路', [500, 2015], [630, 1998], { at: 'kerb', n: 1 }],
    ['dock', '北园路', [660, 2000], null, { at: 'kerb', n: 8 }],
    ['blueBins', '北园路', [650, 2000], null, { at: 'kerb', n: 1 }],
    ['cones', '北园路', [800, 1966], [812, 1966], { at: 'kerb' }],
    ['notice', '北园路', [766, 2010], null, { at: 'back' }],
    // C6 (B117). 新春巷: the 3.8 m white wall round the cleared lot on its west side, 西麒麟巷 to 吴直殿巷 (全景 2016-03
    // #2–5, ivy over it); a blue-bin station on 长春巷 by the lot (#2).
    ['wwall', '新春巷', [-623, -100], [-609, -240]],
    ['blueBins', '长春巷', [-650, -180], null, { at: 'kerb', n: 0 }],
    // 西美巷's and 花街巷's estate walls with lattice windows under dark tiles (全景 2022-09 #2–3, 2019-04 #2–5); stone
    // balls at 西美巷's mouth and along its east pavement, a P sign (#1–2); a no-entry sign and green bins at 花街巷's
    // east end (#1).
    ['wall', '西美巷', [-575, -440], [-569, -520]],
    ['wall', '花街巷', [-585, -516], [-735, -526]],
    ['balls', '西美巷', [-580, -424], [-580, -434], { at: 'kerb' }],
    ['balls', '西美巷', [-561, -448], [-561, -462], { at: 'kerb' }],
    ['psign', '西美巷', [-566, -430], null, { at: 'kerb' }],
    ['sign', '花街巷', [-566, -519], null, { at: 'kerb', n: 7 }],
    ['blueBins', '花街巷', [-572, -506], null, { at: 'kerb', n: 1 }],
    // 养育巷: a red folding canopy on the east side (#2, 2020-03), a poster box in the east belt (#4). 干将西路: two
    // poster cases on the north pavement east of 芮桥 (#14), stone balls before the bank at the west end (#23).
    ['canopy', '养育巷', [-830, -98], null, { at: 'back', off: -1.8, n: 1 }],
    ['poster', '养育巷', [-814, -170], null, { at: 'kerb' }],
    ['poster', '干将西路', [-552, -374], null, { at: 'kerb' }],
    ['poster', '干将西路', [-544, -373], null, { at: 'kerb' }],
    ['balls', '干将西路', [-932, -431], [-920, -430], { at: 'kerb' }],
    // 古吴路: a noodle stall's green umbrella (#2).
    ['umbrella', '古吴路', [-898, -209], null, { at: 'back', n: 1 }],
    // F6 (B120). The building site between 干将东路, 凤凰街 and 鹅颈湾: green hoardings along 凤凰街 (中亿丰建设,
    // 全景 2022-11 凤凰街 #3–5), white ones printed with the city's blue public-service pictures over a yellow-and-black
    // footing along both arms of 鹅颈湾, both sides of its north–south arm (2021-04, 2022-09 鹅颈湾 #1–4), and round the
    // corner onto 干将东路 (2021-04 #3, 2022-11 #17).
    // (In three pieces along 凤凰街's bend, and clear of 鹅颈湾's corner: one straight run cut across the carriageway.)
    ['hoard', '凤凰街', [683, -160], [685, -195], { n: 0 }],
    ['hoard', '凤凰街', [685, -195], [687, -228], { n: 0 }],
    ['hoard', '凤凰街', [687, -228], [691, -260], { n: 0 }],
    ['art', '鹅颈湾', [614, -277], [684, -270], { n: 1 }],
    // (The corner where 鹅颈湾 turns is most of that side on the compact map: two short runs round it.)
    ['art', '鹅颈湾', [585, -262], [594, -276], { n: 4 }],
    ['art', '鹅颈湾', [596, -278], [612, -278], { n: 0 }],
    ['art', '鹅颈湾', [580, -172], [590, -262], { n: 3 }],
    ['art', '鹅颈湾', [562, -178], [574, -258], { n: 5 }],
    ['art', '干将东路', [640, -158], [680, -152], { n: 2 }],
    // 凤凰街: stone balls at 鹅颈湾's south-west corner (#5).
    ['balls', '凤凰街', [686, -292], [687, -302], { at: 'kerb' }],
    // 丁家巷 at 干将东路: stone balls along the west pavement, a big name rock at the corner (丁家巷 #1).
    ['balls', '丁家巷', [674, -97], [673, -86], { at: 'kerb' }],
    // (Up the lane a little: at the corner itself it came out on 干将东路's carriageway.)
    ['rock', '丁家巷', [672, -90], null, { at: 'back' }],
    // 苏公弄's mouth on 干将东路: stone balls on its west pavement (苏公弄 #1, 干将东路 #19).
    ['balls', '苏公弄', [762, -134], [763, -142], { at: 'kerb' }],
    // 官太尉桥: the estate's lattice-windowed wall along the west side (#2–4), a blue-bin station and a notice board at
    // its north end (#5).
    ['wall', '官太尉桥', [938, -165], [980, -268]],
    ['blueBins', '官太尉桥', [931, -140], null, { at: 'kerb', n: 1 }],
    ['notice', '官太尉桥', [928, -132], null, { at: 'back' }],
    // 元和路 east of 草桥弄: 市一中's grey-brick wall under a white wave, railings and ball-lamp piers goes on along the north
    // side; opposite, the school playground's wave-topped block wall with brown railings (元和路 #1).
    ['railwall', '元和路', [504, -330], [536, -320]],
    ['railwall', '元和路', [504, -346], [536, -336]],
    // 皇宫后's west side: the playground's wall with railings (#1–4), then a long whitewashed wall under dark tiles (#5–6).
    ['railwall', '皇宫后', [538, -340], [546, -446]],
    ['wwall', '皇宫后', [550, -462], [562, -540]],
    // 定慧寺巷's little garden (#4): stone tables and benches by the pavilion.
    ['stoneTable', '定慧寺巷', [884, -350], null, { at: 'back', off: 2 }],
    // D3 (B122). Granite balls along 西北街 before 北寺塔's forecourt (2017-05 无名巷 #8, 2019-04 西北街 #1).
    ['balls', '西北街', [-476, 1303], [-450, 1306], { at: 'kerb' }],
    // 装驾桥巷's fruit market at the 皮市街 end, stalls under umbrellas on both sides (2014-05 #1).
    ['stall', '装驾桥巷', [-82, 1081], [-98, 1078]],
    ['stall', '装驾桥巷', [-86, 1071], [-100, 1068]],
    ['umbrella', '装驾桥巷', [-104, 1077], null, { at: 'back', n: 1 }],
    // E3 (B123). 谢衙前: the school's and the hospital's railings on grey piers either side (全景 2017-05 #2–3).
    ['railwall', '谢衙前', [145, 1134], [186, 1142]],
    ['railwall', '谢衙前', [202, 1146], [268, 1159]],
    ['railwall', '谢衙前', [145, 1121], [268, 1146]],
    // 临顿路's covered walkway by the river (2019-04 #4–5): red posts and a tiled roof, the back wall to the river hung
    // with pictures, benches. (North of 潘儒巷 another stands between the road and its east service road, its back wall
    // to the road, 2019-04 #3: the compact map's service road lies over the pavement there, no room.)
    ['corridor', '临顿路', [274, 1252], [263, 1302], { at: 'back', off: -0.6, n: 1 }],
    // A convex mirror where 敬文里 bends (2017-05 #3); the estate's blue-bin station on 大王家巷 (#6).
    ['mirror', '敬文里', [-366, 1205], null, { at: 'kerb' }],
    ['blueBins', '大王家巷', [-282, 1160], null, { at: 'kerb', n: 1 }],
    // C3 (B127). 西大营门 north of 大营弄: the rebuilt quarter's dark green hoarding along the west side, a small fan-shaped
    // picture now and then (全景 2022-09 #2–3; the plain green, the big printed pictures were too much).
    ['hoard', '西大营门', [-897, 1400], [-918, 1508], { n: 0 }],
    // 桃花坞大街 by 骆驼桥浜 and 官库巷: brown timber planter boxes of shrubs before the north side's shops (2022-09 #9–10).
    // (Off the 9 m the cars use, the shops 1.2 m back for them: in the first go they stood 0.6 m inside it, 26 in the
    // regression check's furniture and trees on the carriageway.)
    ['woodBoxes', '桃花坞大街', [-530, 1284], [-588, 1271], { at: 'back', off: 0.05 }],
    ['woodBoxes', '桃花坞大街', [-600, 1268], [-640, 1258], { at: 'back', off: 0.05 }],
    // Its west part: the tall grey wall painted with a mural on the north side (2020-03 #6).
    ['wallart', '桃花坞大街', [-948, 1166], [-968, 1162], { n: 1, h: 0.6 }],
    // 官库巷: the stalls under striped awnings before the east side's walk-ups (2017-05 #1b); the blue bins by the bath
    // house (#2).
    ['stall', '官库巷', [-654, 1290], [-657, 1302]],
    ['blueBins', '官库巷', [-673, 1334], null, { at: 'kerb' }],
    // 骆驼桥浜 at 桃花坞大街: a street-food cart on the west corner, a vegetable stall on the east (2017-05 #1).
    ['foodCart', '骆驼桥浜', [-598, 1276], null, { at: 'kerb' }],
    ['stall', '骆驼桥浜', [-590, 1277], [-591, 1283]],
    // F3 (B128). 园林路 from 白塔东路 to 狮子林巷: low black steel rails along both kerbs, gaps at the shops' doors and the
    // lanes (全景 2019-04 #2–5). (r12, 全景 a h215 h150 h330: just in from the kerb stone, 0.2–0.3 m, the plane trees on
    // the same line a little further in and a gap at most of them, which kerbBand.mjs leaves where a tree stands.)
    ['kerbRail', '园林路', [547, 1050], [532, 1112], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
    ['kerbRail', '园林路', [529, 1125], [517, 1170], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
    ['kerbRail', '园林路', [537, 1050], [522, 1112], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
    ['kerbRail', '园林路', [519, 1125], [507, 1170], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
    // 坝上巷 #1: a timber-framed notice board under its little roof and a green electricity cabinet by the walk-up's
    // gable on the south side; #3 cones at the car park.
    ['notice', '坝上巷', [512, 1296], null, { at: 'kerb' }],
    ['cabinet', '坝上巷', [521, 1298], null, { at: 'kerb' }],
    ['cones', '坝上巷', [578, 1313], [586, 1315], { at: 'kerb' }],
    // 东麒麟巷 by the river (2014-05 #1): blue bins under a little timber shelter.
    ['blueBins', '东麒麟巷', [826, 1354], null, { at: 'kerb' }],
    // 后芳弄 #2: red market umbrellas over the car park's stalls on the south side.
    ['umbrellas', '后芳弄', [652, 1344], [664, 1346], { at: 'kerb', n: 0 }],
    // 白塔东路: granite blocks on the pavement before the shops (#2 north, #6 south), stone balls on the corner by
    // 平江路's bridge (#8 north).
    ['blocks', '白塔东路', [952, 1112], [960, 1114], { at: 'kerb' }],
    ['blocks', '白塔东路', [792, 1062], [808, 1066], { at: 'kerb' }],
    ['balls', '白塔东路', [732, 1066], [740, 1068], { at: 'kerb' }],
    // 潘儒巷's north side at its west end: a long white wall under tiles with lattice windows between the lane and
    // 狮子林's coach park behind it (2017-05 #1–2; the park had lain open to the lane).
    ['wwall', '潘儒巷', [440, 1376], [500, 1391]],
    // G3 (B131). 仓街 south of 白塔东路: blue corrugated hoardings along the east side round cleared ground, blue bins
    // before them (2019-04 #3–5); a grey electricity cabinet on the west side (#2).
    ['hoard', '仓街', [1133, 1072], [1141, 1025], { n: 1 }],
    ['hoard', '仓街', [1141, 1025], [1151, 975], { n: 1 }],
    ['blueBins', '仓街', [1133, 1052], null],
    ['cabinet', '仓街', [1113, 1100], null],
    // 北仓街 from 白塔东路 to 张家巷: 东园's long whitewashed wall under tiles with lattice windows along the east side,
    // the lake behind it (2019-04 #1–5); granite balls along both kerbs.
    ['wall', '北仓街', [1238, 1186], [1234, 1250]],
    ['wall', '北仓街', [1234, 1250], [1224, 1322]],
    ['balls', '北仓街', [1219, 1236], [1215, 1316], { at: 'kerb' }],
    ['balls', '北仓街', [1231, 1240], [1226, 1300], { at: 'kerb' }],
    // 白塔东路: the car park's P sign by its entrance on the south side (#1–2).
    ['psign', '白塔东路', [1214, 1148], null, { at: 'kerb' }],
    // B3 (B132). 中街路 from 西墙角 to the bridge: the rebuilt 桃花坞 quarter's dark green hoarding along both sides under
    // the camphors (2022-09 #1, #4); on the east by the bridge a tiled white wall behind the bike dock (#1), at 西墙角 a
    // car park, its P sign and stone balls by the entrance (#5).
    // (B3 second re-sweep: the hoarding stands at the kerb, white roundels printed on its green every few panels, n 3;
    // trees behind it, not houses (#4, 中街路-1巷). On the east by the bridge no white wall: the public bike dock along
    // the kerb, a hedge and trees behind it (中街路-1巷). At 桃坞桥 granite, stone balls and camphors, no willows and no
    // kiosk shops (#1, #3); bins and e-bikes by the balustrade south of it (#3). At 西墙角 on the east a blue board on
    // posts and cars in the lot (#5). North of 桃花坞大街 the quarter's hoarding round 廖家巷's east corner (#2).)
    ['hoard', '中街路', [-1111, 1000], [-1132, 1085], { n: 3, at: 'kerb' }],
    ['hoard', '中街路', [-1099, 1004], [-1104, 1045], { n: 3, at: 'kerb' }],
    ['wall', '中街路', [-1093, 986], [-1097, 1000]],
    ['tree', '中街路', [-1100, 1058], null, { at: 'free', n: 14 }],
    ['tree', '中街路', [-1097, 1076], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1103, 1067], null, { at: 'free', n: 14 }],
    ['tree', '中街路', [-1092, 1064], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1093, 1048], null, { at: 'free', n: 12 }],
    ['tree', '中街路', [-1137, 1042], null, { at: 'free', n: 14 }],
    ['tree', '中街路', [-1142, 1064], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1131, 1016], null, { at: 'free', n: 12 }],
    ['hedge', '中街路', [-1108, 1052], [-1116, 1088], { off: 1.5 }],
    ['dock', '中街路', [-1109, 1066], null, { at: 'kerb', n: 8 }],
    ['clearTrees', '中街路', [-1150, 1108], [-1100, 1108], { at: 'free', n: 14 }],
    ['tree', '中街路', [-1114, 1074], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1112, 1088], null, { at: 'free', n: 12 }],
    ['tree', '中街路', [-1119, 1124], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1110, 1120], null, { at: 'free', n: 12 }],
    ['tree', '中街路', [-1146, 1100], null, { at: 'free', n: 12 }],
    ['tree', '中街路', [-1112, 1100], null, { at: 'free', n: 12 }],
    ['balls', '中街路', [-1125, 1124], [-1124, 1119], { at: 'kerb' }],
    ['blueBins', '中街路', [-1121, 1101], null],
    ['ebikes', '中街路', [-1119, 1097], [-1114, 1098], { at: 'free' }],
    ['tree', '中街路', [-1121, 1030], null, { at: 'free', n: 14 }],
    ['tree', '中街路', [-1127, 1060], null, { at: 'free', n: 13 }],
    ['tree', '中街路', [-1086, 1025], null, { at: 'free', n: 14 }],
    ['tree', '中街路', [-1092, 1040], null, { at: 'free', n: 12 }],
    ['psign', '中街路', [-1089, 984], null, { at: 'kerb' }],
    // (B3 third re-sweep: at the lot's mouth behind the pavement, not on it: at the kerb one left no room to walk past,
    // the check's 0.6 m.)
    ['balls', '中街路', [-1089, 977], [-1090, 981], { off: 0.4 }],
    ['ad', '中街路', [-1078, 990], [-1079, 985], { n: 14, h: 1.0 }],
    ['cars', '中街路', [-1080, 970], [-1078, 976], { at: 'free' }],
    ['tree', '中街路', [-1113, 968], null, { at: 'free', n: 13 }],
    // (桃花坞大街 second road re-sweep 11-07: not on the corner itself, where 2020-03 桃花坞大街 #4 looking 353° and 263° has
    // the hedge and one-storey white houses behind the car park; from some thirty metres up.)
    ['hoard', '廖家巷', [-1134, 1160], [-1135, 1172], { n: 3, at: 'kerb' }],
    // 桃花桥路: the hoarding along the east side by 平四路, small fan pictures on its dark green (2022-09 #1–2); a green
    // steel railing along the west kerb from 韩衙庄's latitude to 桃花坞大街 before the old houses (#7–10).
    // (B3 second re-sweep, 2022-09 #1–10. The hoarding is hung all along with coloured boards and fans, n 2, trees
    // behind it, and a short stretch of it on the west by the 公房 (#1, #2); the 公房's low white wall with a wavy coping
    // and a big tree (#1); on the east trees behind a low white wall (#3); stone balls before the new shops (#6); on the
    // west from 韩衙庄's latitude big trees and low white walls before old houses (#5–#9); a direction sign on an arm
    // over the road (#9, #10); the green railing on the east kerb too at the corner (#10), a hedge and e-bikes before
    // the shops there, cars in the lot north of them and before the shops opposite (#10).)
    ['hoard', '桃花桥路', [-1449, 1462], [-1444, 1404], { n: 2 }],
    ['hoard', '桃花桥路', [-1460, 1404], [-1461, 1392], { n: 2 }],
    ['tree', '桃花桥路', [-1437, 1452], null, { at: 'free', n: 13 }],
    ['tree', '桃花桥路', [-1435, 1432], null, { at: 'free', n: 12 }],
    ['tree', '桃花桥路', [-1432, 1412], null, { at: 'free', n: 14 }],
    ['lowwall', '桃花桥路', [-1466, 1452], [-1464, 1420], { off: 0.5 }],
    ['tree', '桃花桥路', [-1468, 1428], null, { at: 'free', n: 14 }],
    ['lowwall', '桃花桥路', [-1444, 1386], [-1442, 1352], { off: 0.5 }],
    ['tree', '桃花桥路', [-1436, 1380], null, { at: 'free', n: 14 }],
    ['tree', '桃花桥路', [-1434, 1364], null, { at: 'free', n: 13 }],
    ['tree', '桃花桥路', [-1435, 1354], null, { at: 'free', n: 12 }],
    ['balls', '桃花桥路', [-1438, 1262], [-1436, 1244], { at: 'kerb' }],
    ['lowwall', '桃花桥路', [-1451, 1300], [-1449, 1274], { off: 0.5 }],
    ['lowwall', '桃花桥路', [-1447, 1266], [-1441, 1214], { off: 0.5 }],
    ['tree', '桃花桥路', [-1456, 1294], null, { at: 'free', n: 14 }],
    ['tree', '桃花桥路', [-1452, 1258], null, { at: 'free', n: 13 }],
    ['tree', '桃花桥路', [-1449, 1240], null, { at: 'free', n: 14 }],
    ['tree', '桃花桥路', [-1446, 1222], null, { at: 'free', n: 12 }],
    ['tree', '桃花桥路', [-1438, 1180], null, { at: 'free', n: 14 }],
    ['tree', '桃花桥路', [-1430, 1150], null, { at: 'free', n: 13 }],
    ['tree', '桃花桥路', [-1424, 1120], null, { at: 'free', n: 14 }],
    // (r12 全景 2022-09 B h255 h285, C h275: the west side's rail 0.3–0.5 m behind the kerb stone, the trees right behind
    // it; the east side's round the corner lawn 2.5–3 m back, the trees in pits at the kerb in front, D h70, B h85.)
    ['greenRail', '桃花桥路', [-1440, 1228], [-1411, 1098], { at: 'kerb', off: KERB_RAIL_OFF, n: 20 }],
    ['signArm', '桃花桥路', [-1421, 1122], null, { n: 6 }],
    ['greenRail', '桃花桥路', [-1401, 1106], [-1397, 1080], { n: 20 }],
    ['hedge', '桃花桥路', [-1398, 1092], [-1395, 1076], { off: 0.3 }],
    ['ebikes', '桃花桥路', [-1395, 1090], [-1393, 1080], { off: -1 }],
    ['cars', '桃花桥路', [-1396, 1112], [-1394, 1100], { off: 3 }],
    ['cars', '桃花桥路', [-1416, 1090], [-1413, 1078], { off: 2 }],
    // 桃花坞大街 west of 中街路 (B3 re-sweep, 2020-03 and 2022-09 #4–18). North side: at 中街路's corner a dark green
    // hoarding with a red banner (#11); a white wall with lattice windows between the old blocks (#9, #12); from about
    // -1290 to 桃花桥路 a low whitewashed wall under grey tiles, broken at the lane into the estates, a clipped hedge before
    // it, big camphors behind, a row of e-bikes, a red banner on the hedge, black-and-yellow bollards along the kerb, a
    // green railing at the west end (#5, #6, #15, #16); a direction sign on an arm in a grey lattice frame (#16); a light
    // box at 桃花桥路's corner under a big camphor (#17). South side: the moon gate (月洞门) in a garden's white wall
    // under a big camphor (#14); the direction sign over the road at about -1200 (#9, #12); at 中街路's corner a light
    // box, bins and a map board (#10). East of 中街路 on the north: the corner car park, a red tent, a notice board and
    // trees, a blue board about the quarter's rebuilding (#4, #18); a hedged car park full of cars before the block (#3).
    // (B3 fifth re-sweep, 2022-09 #11 looking 350°, 中街路 #2 looking 345°: the hoarding is only a small square of it
    // back behind the forecourt by the lane, white roundels on its green; west of it the brick forecourt, yellow bays
    // and the old white houses are open to the street.)
    // (Second road re-sweep: the hoarding's square at the corner only, the forecourt's one-storey houses west of it,
    // 2022-09 #11 looking 350°; the lattice wall from #12's point to #9's, 2020-03 #9 looking 344°, #12 looking 344°.)
    ['hoard', '桃花坞大街', [-1142.5, 1138], [-1147.5, 1138.8], { n: 3, at: 'free', across: 1 }],
    // (B3 现实表 11-07: the hoardings either side of the ramp up into the site, -1135 and -1141.)
    ['hoard', '桃花坞大街', [-1134.6, 1138], [-1134.6, 1145], { n: 3, at: 'free', across: 1 }],
    ['hoard', '桃花坞大街', [-1141.4, 1137.5], [-1141.4, 1145], { n: 3, at: 'free', across: 1 }],
    ['wall', '桃花坞大街', [-1193, 1121.5], [-1206, 1118]],
    ['lowwall', '桃花坞大街', [-1290, 1095], [-1311, 1090], { off: 1.0 }],
    ['lowwall', '桃花坞大街', [-1327, 1086], [-1382, 1074], { off: 1.0 }],
    ['hedge', '桃花坞大街', [-1290, 1095], [-1311, 1090], { off: 0.2 }],
    ['hedge', '桃花坞大街', [-1327, 1086], [-1382, 1074], { off: 0.2 }],
    ['greenRail', '桃花坞大街', [-1384, 1074], [-1396, 1070], { n: 20 }],
    ['tree', '桃花坞大街', [-1300, 1101], null, { at: 'free', n: 12 }],
    ['tree', '桃花坞大街', [-1331, 1094], null, { at: 'free', n: 13 }],
    ['tree', '桃花坞大街', [-1353, 1088], null, { at: 'free', n: 12 }],
    ['tree', '桃花坞大街', [-1374, 1083], null, { at: 'free', n: 18 }],
    ['tree', '桃花坞大街', [-1392, 1078], null, { at: 'free', n: 20 }],
    ['bollards', '桃花坞大街', [-1295, 1094], [-1385, 1072], { at: 'kerb' }],
    ['ebikes', '桃花坞大街', [-1338, 1086], [-1362, 1080], { off: -1.1 }],
    ['banner', '桃花坞大街', [-1364, 1080], [-1371, 1078], { n: 0, h: 0.5, off: 0.1 }],
    // (A small lattice-framed sign on its pole at the kerb, not a board across the road: 2022-09 #6 looking 77°, #16.)
    // (B3 现实表 11-07: a direction gantry's post after all, white lattice, its blue board for 桃花桥路, row -1325..-1340.)
    ['signArm', '桃花坞大街', [-1336, 1083.5], null, { n: 6 }],
    ['poster', '桃花坞大街', [-1388, 1073], null, { at: 'kerb' }],
    // (B3 road re-sweep 11-07: the gate in the middle of the wall at about -1268, right across from #14, 2022-09 #14
    // looking 165°; its camphor behind it, the biggest tree on the street.)
    // (Second road re-sweep: a short wall, the gate's two-storey neighbours close either side, 2022-09 #8 looking 254°,
    // #13 looking 254°, #15 looking 76°; west of it a hedge and trees, #14 looking 255°.)
    ['moon', '桃花坞大街', [-1261, 1085.2], [-1271.5, 1082.5]],
    ['hedge', '桃花坞大街', [-1274, 1081.5], [-1287, 1078.5], { off: 0.3 }],
    ['tree', '桃花坞大街', [-1279, 1076], null, { at: 'free', n: 14 }],
    ['tree', '桃花坞大街', [-1285, 1075], null, { at: 'free', n: 12 }],
    ['tree', '桃花坞大街', [-1265, 1080], null, { at: 'free', n: 26 }],
    // (Its arm 4.9 m up: the warp leaves #9 and #12 a metre and a half either side of it, and at 5.6 m its board was
    // above both their views, B3 road re-sweep.)
    // (B3 现实表 11-07: its post at about -1198 on the south side, row -1197..-1209, 2020-03 only. West of 中街路 the
    // 2020 panoramas' concrete poles too, the table's rows -1163..-1222: two on the north before the houses, a pair with
    // a transformer and one more on the south.)
    ['signArm', '桃花坞大街', [-1198, 1104], null, { n: 8, h: 5.2 }],
    ['pole', '桃花坞大街', [-1171, 1130], null, { at: 'back', off: 0.2, run: 910 }],
    ['pole', '桃花坞大街', [-1184, 1127], null, { at: 'back', off: 0.2, run: 910 }],
    ['pole', '桃花坞大街', [-1194, 1125], null, { at: 'back', off: 0.2, run: 910 }],
    ['pole', '桃花坞大街', [-1218, 1118], null, { at: 'back', off: 0.2, run: 910 }],
    ['pole', '桃花坞大街', [-1200, 1101], null, { at: 'back', off: 0.2, run: 911, n: 2 }],
    ['pole', '桃花坞大街', [-1205, 1100], null, { at: 'back', off: 0.2, run: 911, n: 2 }],
    ['pole', '桃花坞大街', [-1215, 1097], null, { at: 'back', off: 0.2, run: 911 }],
    // (A lattice-framed advert board on its arm over the south kerb where #12 looks west, 2020-03 #12 looking 254°, 164°;
    // the direction gantry is east of #12, #9 looking 74°. A second gantry over the westbound way some 25 m short of
    // 桃花桥路, 2022-09 #7 looking 256°.)
    // (Second road re-sweep 11-07: no gantry over the westbound way short of 桃花桥路, 2022-09 #5 looking 77°, #6 looking
    // 257°, #17 looking 77°; the lattice frame over the south kerb was the direction sign's back, seen from #12.)
    ['poster', '桃花坞大街', [-1150, 1116], null],
    ['blueBins', '桃花坞大街', [-1157, 1114], null],
    ['notice', '桃花坞大街', [-1170, 1110], null],
    ['canopy', '桃花坞大街', [-1117, 1137], null, { n: 2, off: 1.0 }],
    ['notice', '桃花坞大街', [-1108, 1138], null, { off: 0.5, n: 2 }],
    // (B3 fifth re-sweep, 2022-09 #18 looking 70° and 340°, 中街路 #2 looking 35° and 75°: big camphors over the corner
    // and before the old block, which they hide but for its gable; a blue board on posts at the corner.)
    ['tree', '桃花坞大街', [-1126, 1161], null, { at: 'free', n: 17 }],
    ['tree', '桃花坞大街', [-1116, 1153], null, { at: 'free', n: 16 }],
    ['tree', '桃花坞大街', [-1105, 1151], null, { at: 'free', n: 15 }],
    ['tree', '桃花坞大街', [-1133, 1149], null, { at: 'free', n: 14 }],
    ['ad', '桃花坞大街', [-1134, 1137], [-1131, 1137.5], { n: 14, h: 0.3, at: 'free' }],
    ['ad', '桃花坞大街', [-1100, 1140], [-1106, 1139], { n: 14, h: 1.0, off: 1.5 }],
    // (B3 fifth re-sweep) The crossing's tall lamps (2022-09 #18 looking 70°, 160°, 250°; 中街路 #2 looking 75°): two-
    // headed ones on its south-east and south-west corners and either side of the bridge's north end, a high mast with
    // floodlights by the south-east one; big camphors and a blue board on posts on the south-east corner too.
    ['mastLamp', '桃花坞大街', [-1112, 1119], null, { n: 0 }],
    ['mastLamp', '桃花坞大街', [-1104, 1121], null, { n: 1 }],
    ['mastLamp', '中街路', [-1121, 1106], null, { n: 0 }],
    ['mastLamp', '桃花坞大街', [-1150, 1117], null, { n: 0 }],
    ['mastLamp', '中街路', [-1144, 1104], null, { n: 0 }],
    ['tree', '桃花坞大街', [-1104, 1110], null, { at: 'free', n: 16 }],
    ['tree', '桃花坞大街', [-1094, 1113], null, { at: 'free', n: 15 }],
    // (At the real points: snapped to the pavement's back round the corner the two ends fell on different streets.)
    ['ad', '桃花坞大街', [-1121, 1114], [-1117, 1114.5], { n: 14, h: 1.0, at: 'free' }],
    // The supermarket's long blue board along the shops of the north side's blocks (#8, #13).
    // (B3 road re-sweep 11-07: its own words, 洋河蓝色经典 and 太平洋超市, along both the three-storey and the two-storey
    // blocks; the restaurant's dark red board at the east end (#13 looking 344°); the fruit shop's green one (#14).)
    ['ad', '桃花坞大街', [-1227, 1110], [-1239, 1106], { n: 15, h: 3.45 }],
    ['ad', '桃花坞大街', [-1241, 1105], [-1259, 1100], { n: 15, h: 3.45 }],
    ['ad', '桃花坞大街', [-1216.5, 1112.5], [-1223.5, 1110.5], { n: 17, h: 3.45 }],
    ['ad', '桃花坞大街', [-1261, 1100], [-1273, 1097], { n: 16, h: 3.45 }],
    ['wallBits', '桃花坞大街', [-1200, 1116], [-1207, 1114], { n: 1, h: 3.2 }],
    ['wallBits', '桃花坞大街', [-1208, 1114], [-1215, 1112], { n: 2, h: 3.2 }],
    ['wallBits', '桃花坞大街', [-1201, 1116], [-1206, 1115], { n: 0, h: 7.8 }],
    ['wallBits', '桃花坞大街', [-1305, 1074], [-1311, 1073], { n: 9, h: 5.0 }],
    ['wallBits', '桃花坞大街', [-1314, 1072], [-1320, 1071], { n: 9, h: 5.0 }],
    // (Second road re-sweep 11-07: no concrete poles west of 中街路 now, 2022-09 #8 looking 74°, 164°, #10 looking 256°,
    // #13 looking 74°, 164°, #14 looking 75°; the 2020-03 points, #9 and #12, still had them.)
    ['ad', '桃花坞大街', [-1057, 1145], [-1066, 1143], { n: 18, h: 3.45, off: 6 }],
    ['ad', '桃花坞大街', [-1068, 1143], [-1077, 1141], { n: 19, h: 3.45, off: 6 }],
    ['ad', '桃花坞大街', [-1079, 1141], [-1088, 1139], { n: 18, h: 3.45, off: 6 }],
    ['ad', '桃花坞大街', [-1090, 1139], [-1098, 1137], { n: 19, h: 3.45, off: 6 }],
    // (Second road re-sweep: the hedge on the car park's edge a couple of metres in, where #3 looking 354° has it.)
    ['hedge', '桃花坞大街', [-1058, 1142], [-1102, 1136], { off: 2.2 }],
    ['cars', '桃花坞大街', [-1062, 1146], [-1100, 1140], { off: 5 }],
    ['cars', '桃花坞大街', [-1110, 1142], [-1121, 1141], { off: 3 }],
    // 中街路 south of 桃花坞大街, its west side: the same blue board by the bridge (#18).
    ['ad', '中街路', [-1142, 1112], [-1143, 1105], { n: 14, h: 1.0 }],
    // (B3 桃花坞大街 road re-sweep 11-07, every row again.) East of 中街路, the lane (2020-03 #1–4): concrete poles with
    // orange and white sleeves on the north side by #1 and on the south by #3, the lines overhead; on the north old
    // house a notice board, an iron bar gate and a roller shutter, a notice board along the tall white house, hooded
    // timber doors on the two-storey ones; on the south a blue awning over a glass door (#1 looking 78°), a hooded door
    // and a lattice window (#1 looking 168°), a bicycle at a door (#2 looking 78°), another hooded door and a lamp (#2
    // looking 168°), the brick house's shutter, cones by the gabled houses (#3 looking 84°); the car park's pole with a
    // transformer and a green notice board (#4 looking 353°); a signal on an arm over the lane's mouth from the south
    // corner, red boards on its pole (#4 looking 83°, 173°).
    // (Poles both sides by turns, the lines strung across the lane between them as thick as the panorama has them.)
    // (B3 现实表 11-07: the poles stand along the south side, one on the north by the old house's shutter, -999; two
    // carrying a transformer at about -1080 and -1088; orange and white sleeves at their feet.)
    ['pole', '桃花坞大街', [-948, 1157], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
    ['pole', '桃花坞大街', [-972, 1150], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
    ['pole', '桃花坞大街', [-999, 1157], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
    ['pole', '桃花坞大街', [-1017, 1140], null, { at: 'back', off: 0.2, run: 901, n: 1 }],
    ['pole', '桃花坞大街', [-1061, 1131], null, { at: 'back', off: 0.4, run: 901, n: 1 }],
    ['pole', '桃花坞大街', [-1080, 1132], null, { at: 'back', off: 0.4, run: 903, n: 2 }],
    ['pole', '桃花坞大街', [-1088, 1131], null, { at: 'back', off: 0.4, run: 903, n: 2 }],
    ['pole', '桃花坞大街', [-1103, 1126], null, { at: 'back', off: 0.4, run: 903, n: 1 }],
    // (Second road re-sweep: the transformer pole at the car park's east edge before the four-storey block, its lines
    // on to the lane's poles, 2020-03 #4 looking 353°, 83°.)
    ['pole', '桃花坞大街', [-1118.5, 1137], null, { at: 'free', run: 903, n: 2 }],
    // (Second road re-sweep: the hedge along the back of the corner car park's bays, the signal mast on its corner at
    // 中街路, #4 looking 353°, 263°; a sign pole with a red board on the lane's south kerb by the mouth, #4 looking 173°.
    // B3 现实表 11-07: the south-east corner has its big camphors after all, the table's row -1107..-1124.)
    ['hedge', '桃花坞大街', [-1120, 1147], [-1131, 1147], { at: 'free' }],
    ['signArm', '桃花坞大街', [-1131, 1143], null, { n: 1, reach: 5, at: 'free' }],
    ['signArm', '桃花坞大街', [-1117, 1125], null, { n: 1, reach: 2, at: 'free' }],
    ['pole', '桃花坞大街', [-1112, 1137.5], null, { at: 'free', run: 903 }],
    ['notice', '桃花坞大街', [-1127, 1146], null, { at: 'free', n: 2 }],
    ['cases', '桃花坞大街', [-1001.5, 1155], [-1004, 1154.5]],
    ['wallBits', '桃花坞大街', [-997, 1156], [-1001, 1155], { n: 8 }],
    ['wallBits', '桃花坞大街', [-990, 1157], [-996, 1156], { n: 9, h: 2.4 }],
    ['cases', '桃花坞大街', [-1007, 1153], [-1016, 1152]],
    ['wallBits', '桃花坞大街', [-1019, 1150], [-1020.6, 1150], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1018.8, 1150], [-1020.8, 1150], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1040, 1146], [-1041.6, 1146], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1039.8, 1146], [-1041.8, 1146], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-992, 1149], [-998, 1148], { n: 2, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-993.5, 1149], [-996.5, 1148], { n: 11 }],
    ['wallBits', '桃花坞大街', [-1002, 1147], [-1005, 1146.5], { n: 9, h: 2.2 }],
    // Tiled eaves along the one-storey houses' fronts (#1 looking 168°, #2 looking 78°); long tiled hoods on brackets
    // over doors and windows (#2 looking 348°, 168°, 78°; #3 looking 174°).
    ['wallBits', '桃花坞大街', [-981, 1150], [-1005, 1146], { n: 7, h: 3.2 }],
    ['wallBits', '桃花坞大街', [-1007, 1146], [-1015, 1144.5], { n: 7, h: 3.0 }],
    ['wallBits', '桃花坞大街', [-1020, 1143], [-1029, 1141], { n: 7, h: 3.4 }],
    ['wallBits', '桃花坞大街', [-1005, 1154], [-1016, 1152], { n: 7, h: 3.5 }],
    ['wallBits', '桃花坞大街', [-1018, 1151], [-1029, 1149], { n: 7, h: 3.9 }],
    ['wallBits', '桃花坞大街', [-1042, 1147], [-1051, 1145], { n: 7, h: 2.4 }],
    ['wallBits', '桃花坞大街', [-1044, 1147], [-1045.6, 1147], { n: 10 }],
    // (Second road re-sweep: on the long-hooded house as it now stands, east of the brick house.)
    ['wallBits', '桃花坞大街', [-1021, 1141], [-1030, 1139.5], { n: 7, h: 2.4 }],
    ['wallBits', '桃花坞大街', [-1022, 1141], [-1023.6, 1141], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1027, 1140], [-1028.6, 1140], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1008, 1145], [-1012, 1144], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1009, 1145], [-1010.6, 1145], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1059, 1135], [-1063, 1134], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1072, 1133], [-1076, 1132], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1086, 1131], [-1090, 1130], { n: 7, h: 2.3 }],
    ['water', '桃花坞大街', [-1078, 1131], [-1080, 1131], { off: -0.3 }],
    ['wallBits', '桃花坞大街', [-997, 1147], [-998.6, 1147], { n: 10 }],
    ['wallBits', '桃花坞大街', [-996.8, 1147], [-998.8, 1147], { n: 7, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1002, 1146], [-1003.4, 1146], { n: 6, h: 1.1 }],
    ['wallBits', '桃花坞大街', [-1043, 1137], [-1049, 1136], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1067, 1133], [-1068.6, 1133], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1093, 1129], [-1094.6, 1129], { n: 10 }],
    ['bikes', '桃花坞大街', [-1025, 1140], [-1026, 1140], { off: -0.6 }],
    // (B3 现实表 11-07: the east part's lamps are black posts with one lantern on the south side, before the shop at
    // -980, the shutters at -1009 and -1038.)
    ['gardenLamp', '桃花坞大街', [-980, 1149], null, { off: -0.4 }],
    ['gardenLamp', '桃花坞大街', [-1009, 1144], null, { off: -0.4 }],
    ['gardenLamp', '桃花坞大街', [-1038, 1137], null, { off: -0.4 }],
    ['cones', '桃花坞大街', [-1081, 1131], [-1084, 1130.5], { off: -0.3 }],
    ['signArm', '桃花坞大街', [-1113, 1127], null, { n: 1, reach: 4 }],
    // The north blocks' AC units and the corner tree before the four-storey one (#3, #4, #18 looking 70°).
    ['wallBits', '桃花坞大街', [-1060, 1146], [-1061, 1146], { n: 0, h: 5.4 }],
    ['wallBits', '桃花坞大街', [-1072, 1144], [-1073, 1144], { n: 0, h: 5.4 }],
    ['wallBits', '桃花坞大街', [-1086, 1142], [-1087, 1142], { n: 0, h: 5.4 }],
    // West of 中街路. North side: a signal on an arm over the north carriageway at 廖家巷's west corner, a low white wall
    // before the house there (#10 looking 346°, #11 looking 350°, 260°), a red banner on the hoarding (#11 looking 350°);
    // the old house's blue awning and shutter, a pole with a sleeve (#12 looking 344°, 74°); the blocks' AC units (#13);
    // the one-storey house's shutter (#14 looking 345°). South side: the corner house's band of lattice windows round its
    // upper floor (#10 looking 166°), a tree on its wide pavement (#18 looking 250°), the map light box (#10 looking
    // 256°); shutters and doors along the old homes (#9, #12, #13, #16); the pole by #9; the garage's two big roller
    // doors (#7, #15 looking 166°); a hedge east of the moon gate (#14 looking 165°); trees by the low house (#14 looking 255°).
    ['signArm', '桃花坞大街', [-1156, 1134], null, { n: 1, reach: 5 }],
    ['banner', '桃花坞大街', [-1143, 1141], [-1150, 1140], { n: 0, h: 0.8, at: 'free' }],
    ['wallBits', '桃花坞大街', [-1182, 1128], [-1190, 1126], { n: 2, h: 2.6 }],
    ['wallBits', '桃花坞大街', [-1183, 1128], [-1187, 1127], { n: 9, h: 2.3 }],
    ['wallBits', '桃花坞大街', [-1206, 1117], [-1207, 1117], { n: 0, h: 5.6 }],
    ['wallBits', '桃花坞大街', [-1222, 1112], [-1223, 1112], { n: 0, h: 8.6 }],
    ['wallBits', '桃花坞大街', [-1230, 1110], [-1231, 1110], { n: 0, h: 5.6 }],
    ['wallBits', '桃花坞大街', [-1248, 1104], [-1249, 1104], { n: 0, h: 5.2 }],
    ['wallBits', '桃花坞大街', [-1277, 1096], [-1281, 1095], { n: 9, h: 2.4 }],
    ['wallBits', '桃花坞大街', [-1284, 1095], [-1288, 1094], { n: 9, h: 2.4 }],
    ['wallBits', '桃花坞大街', [-1291, 1093], [-1295, 1092], { n: 9, h: 2.3 }],
    ['hedge', '桃花坞大街', [-1290, 1094], [-1299, 1091], { off: -0.3 }],
    ['wallBits', '桃花坞大街', [-1149, 1111], [-1166, 1107], { n: 5, h: 5.0 }],
    // (Second road re-sweep: between the corner house and 中街路 a big tree by the bridge's balustrade, 2022-09 #18
    // looking 250°.)
    ['tree', '桃花坞大街', [-1141, 1116], null, { at: 'free', n: 15 }],
    ['wallBits', '中街路', [-1136, 1110], [-1137, 1120], { n: 5, h: 5.0 }],
    ['poster', '桃花坞大街', [-1168, 1117], null, { at: 'kerb' }],
    ['wallBits', '桃花坞大街', [-1166, 1112], [-1170, 1111], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1185, 1107], [-1189, 1106], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1192, 1105], [-1193.6, 1105], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1203, 1102], [-1207, 1101], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1222, 1097], [-1226, 1096], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1229, 1095], [-1230.6, 1095], { n: 10 }],
    ['wallBits', '桃花坞大街', [-1244, 1091], [-1248, 1090], { n: 9, h: 2.5 }],
    ['tree', '桃花坞大街', [-1383, 1078], null, { at: 'free', n: 22 }],
    ['tree', '桃花坞大街', [-1379, 1080], null, { at: 'free', n: 24 }],
    ['clearWillows', '桃花坞大街', [-1140, 1127], [-1410, 1067], { n: 22 }],
    // Parked cars in the bays both sides (2022-09 #8 looking 74°, #9 looking 74°, #12 looking 254°, 74°); the bridge's
    // granite balustrade at 中街路's north end and along the canal by the lane's mouth (#4 looking 83°, 173°, #18 160°);
    // the north house's two small upper windows (#2 looking 348°).
    ['parked', '桃花坞大街', [-1172, 1112], [-1186, 1108], { at: 'road', off: 0.35 }],
    ['parked', '桃花坞大街', [-1214, 1101], [-1228, 1097], { at: 'road', off: 0.35 }],
    ['parked', '桃花坞大街', [-1238, 1094], [-1250, 1091], { at: 'road', off: 0.35 }],
    ['parked', '桃花坞大街', [-1186, 1125], [-1196, 1122], { at: 'road', off: 0.35 }],
    ['parked', '桃花坞大街', [-1240, 1110], [-1252, 1107], { at: 'road', off: 0.35 }],
    ['balustrade', '中街路', [-1125, 1120], [-1124, 1110]],
    ['balustrade', '中街路', [-1141, 1120], [-1142, 1110]],
    ['balustrade', '桃花坞大街', [-1104, 1124], [-1118, 1123], { off: 2.5 }],
    ['wallBits', '桃花坞大街', [-1043, 1147], [-1044.4, 1147], { n: 6, h: 3.9 }],
    ['wallBits', '桃花坞大街', [-1048, 1146], [-1049.4, 1146], { n: 6, h: 3.9 }],
    // (Second road re-sweep: right across the mouth, 2022-09 桃花坞大街 #5 looking 167°; not cut where it crosses the road.)
    ['art', '阊门西街', [-1399.5, 1047.5], [-1389, 1048.5], { n: 0, at: 'free', across: 1 }],
    ['signArm', '阊门西街', [-1392, 1058], null, { n: 1, reach: 4 }],
    ['signArm', '阊门西街', [-1406, 1056], null, { n: 1, reach: 4 }],
    ['banner', '桃花坞大街', [-1352, 1083], [-1360, 1081], { n: 0, h: 0.6 }],
    ['wallBits', '桃花坞大街', [-1326, 1068], [-1330, 1067], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1342, 1064], [-1346, 1063], { n: 9, h: 2.5 }],
    ['wallBits', '桃花坞大街', [-1359, 1061], [-1363, 1060], { n: 9, h: 2.5 }],
    // Across 桃花桥路 at the west end: the blue sheet hoarding of a site along 阊门西街's west side and round the corner
    // into 宝城桥街, camphors on the north corner (#5, #17).
    // (B3 桃花坞大街 road re-sweep: low printed blue-and-white panels, not blue sheet, 2022-09 #5 looking 167°, 257°;
    // no willows at its mouth. Second road re-sweep: the panels stand across the mouth, not along its west side, #5
    // looking 167°: the `hoard` across it above.)
    ['clearTrees', '阊门西街', [-1401, 1064], [-1400, 1040], { n: 7 }],
    ['tree', '宝城桥街', [-1409, 1073], null, { at: 'free', n: 13 }],
    ['tree', '宝城桥街', [-1420, 1071], null, { at: 'free', n: 12 }],
    // 宝城桥街 (B3 fourth re-sweep, 2019-04 #1, 2017-05 #2–3; 2022-09 from (-1410,1080) and (-1392,1066)). The hoarding
    // does not turn the corner into it: the south corner is a low white wall under tiles with trees behind it (2019-04
    // #1 front, 2022-09 a newer two-storey house back behind, QUARTERS). The north corner a white wall with lattice
    // windows behind a hedge, round onto 桃花桥路 as far as the green railing (#1 front and right). At #3 the north
    // side a yard open to the lane: parked cars, a big tree, blue bins and washing on a rack (#3 right, front).
    ['wall', '宝城桥街', [-1409, 1063], [-1436, 1057], { off: 1.2 }],
    ['hedge', '宝城桥街', [-1411, 1062], [-1434, 1057], { off: 0.3 }],
    ['wall', '桃花桥路', [-1413, 1066], [-1416, 1079], { off: 1.2 }],
    ['hedge', '桃花桥路', [-1413, 1067], [-1416, 1078], { off: 0.3 }],
    ['lowwall', '宝城桥街', [-1409, 1055], [-1432, 1050], { off: 0.6 }],
    ['tree', '宝城桥街', [-1416, 1049], null, { at: 'free', n: 11 }],
    ['tree', '宝城桥街', [-1427, 1047], null, { at: 'free', n: 12 }],
    ['cars', '宝城桥街', [-1465, 1052], [-1478, 1051], { off: 1.5 }],
    ['tree', '宝城桥街', [-1470, 1058], null, { at: 'free', n: 12 }],
    ['tree', '宝城桥街', [-1484, 1053], null, { at: 'free', n: 11 }],
    ['blueBins', '宝城桥街', [-1480, 1050], null],
    ['rack', '宝城桥街', [-1473, 1056], null],
    // 前新街 (B3 fourth re-sweep, 2017-05 #1–3). East side: a yellow wheel loader parked before the red-brick works
    // (#1 left and back); south of it a high wall smothered in ivy over a red brick foot (#1 front); then the long
    // peeling white yard wall to the bend, two doors under little tiled hoods in it, one red (#2 left and back). West
    // side: hedges along the compound's forecourt (#1 right and back). The west-running end: a row of granite balls
    // along its north edge (#2, #3 back), a tree, blue bins and a van in the yard on the north (#3 right), a hedge
    // before the three-storey block on the south (#3 left), a green cabinet by the house past it (#3 front).
    ['loader', '前新街', [-1083, 1314], [-1083, 1308], { off: 0.1, len: 5.8 }],
    // (East of the line by a good margin: the compact map squeezes the lane's east side, and points a few metres east
    // of the real lane came out on its west.)
    ['ivy', '前新街', [-1074, 1303], [-1075, 1290], { off: 0.3, h: 4.5 }],
    ['yardwall', '前新街', [-1075, 1289], [-1082, 1270], { off: 0.2, hoods: 1 }],
    ['hedge', '前新街', [-1090, 1336], [-1091, 1294], { off: 0.3 }],
    // (B3 fifth re-sweep, 2017-05 #2 looking 42°: big trees over the garden's corner by the lane, the works and the
    // five-storey block out of sight behind them and the houses at the bend.)
    ['tree', '前新街', [-1093, 1276], null, { at: 'free', n: 16 }],
    ['tree', '前新街', [-1092, 1285], null, { at: 'free', n: 15 }],
    ['balls', '前新街', [-1098, 1262], [-1118, 1257], { at: 'kerb' }],
    ['tree', '前新街', [-1114, 1263], null, { at: 'free', n: 12 }],
    ['blueBins', '前新街', [-1121, 1257], null],
    ['van', '前新街', [-1126, 1258], null, { at: 'back', off: 2 }],
    ['hedge', '前新街', [-1108, 1250], [-1126, 1248], { off: 0.3 }],
    ['cabinet', '前新街', [-1134, 1251], null],
    // 大营弄 west of the new houses: the long whitewashed wall along the south side (fan paintings on it), a white
    // railing along its kerb (2022-09 #1–5); the rebuilt quarter's green hoarding on the north (#3).
    // (B3 third re-sweep, 2022-09 #1–5: east of 前新街 the wall has no lattice windows, a row of fans painted along it
    // instead, a five-storey block behind (the retouch after QUARTERS); west of it lattice windows (#4); at 廖家巷's
    // corner a no-entry sign by the house (#5).)
    ['yardwall', '大营弄', [-998, 1361], [-1084, 1342], { fans: 1, h: 1.2 }],
    ['wall', '大营弄', [-1084, 1342], [-1142, 1329]],
    // (Two runs, broken at 前新街's mouth: one panel stood on its junction fill, B132.)
    // (B3 fifth re-sweep: 前新街's mouth moved 4.5 m west along 大营弄, as the panorama has it from #3: the runs with it.)
    ['whiteRail', '大营弄', [-996, 1362], [-1080, 1344], { at: 'kerb', n: 20 }],
    ['whiteRail', '大营弄', [-1114, 1336], [-1144, 1328], { at: 'kerb', n: 20 }],
    ['sign', '大营弄', [-1152, 1327], null, { at: 'kerb', n: 7 }],
    // (B3 third re-sweep) North side: the red timber block's forecourt, a hedge along it, ginkgos and stone blocks at
    // the kerb (#1, #2); the hoarding only from about -1060, fans on its green and black-and-yellow stripes at its foot,
    // a no-left-turn sign before it, big trees behind (#3); then a hedge and a row of big trees before a high grey
    // stone-faced wall (#4); at 廖家巷 the corner's forecourt: a black guard booth, a row of stone balls, dawn redwoods
    // (#5).
    ['hedge', '大营弄', [-998, 1369], [-1022, 1364], { off: 0.4 }],
    ['hedge', '大营弄', [-1028, 1362], [-1048, 1358], { off: 0.4 }],
    ['tree', '大营弄', [-1002, 1373], null, { at: 'free', n: 9, sp: 'ginkgo' }],
    ['tree', '大营弄', [-1024, 1368], null, { at: 'free', n: 8, sp: 'ginkgo' }],
    ['tree', '大营弄', [-1044, 1364], null, { at: 'free', n: 9, sp: 'ginkgo' }],
    ['blocks', '大营弄', [-1006, 1366], [-1040, 1359], { at: 'kerb' }],
    ['hoard', '大营弄', [-1060, 1357], [-1102, 1350], { n: 4 }],
    ['sign', '大营弄', [-1080, 1355], null, { at: 'kerb', n: 8 }],
    ['tree', '大营弄', [-1068, 1366], null, { at: 'free', n: 13 }],
    ['tree', '大营弄', [-1090, 1362], null, { at: 'free', n: 14 }],
    ['hedge', '大营弄', [-1106, 1348], [-1140, 1340], { off: 0.3 }],
    ['gwall', '大营弄', [-1104, 1349], [-1142, 1340], { off: 3.5 }],
    ['tree', '大营弄', [-1110, 1351], null, { at: 'free', n: 13 }],
    ['tree', '大营弄', [-1122, 1348], null, { at: 'free', n: 14 }],
    ['tree', '大营弄', [-1134, 1346], null, { at: 'free', n: 13 }],
    ['booth', '大营弄', [-1151, 1340], [-1155, 1339], { off: 2.2, len: 1.8 }],
    ['balls', '大营弄', [-1143, 1338], [-1150, 1337], { at: 'kerb' }],
    ['tree', '大营弄', [-1146, 1347], null, { at: 'free', n: 10, sp: 'meta' }],
    ['tree', '大营弄', [-1156, 1349], null, { at: 'free', n: 11, sp: 'meta' }],
    // 韩衙庄's north side: the high whitewashed wall with lattice windows (2014-05 #3–4).
    // (B3 third re-sweep: from 桃花桥路 on, grass before it at first (#2), in pieces along the lane's bends so none cuts
    // across the lane (#4 had a gap where it did); tall dawn redwoods and parked e-bikes at the 廖家巷 end (大营弄 #5);
    // a row of black-and-yellow bollards along 桃花桥路's kerb at the lane's south corner (#1).)
    // (The grass past the lane's paving, which runs 1.1 m on from its edge: off 0.5.)
    ['grass', '韩衙庄', [-1412, 1207], [-1358, 1246], { off: 0.5, n: 0.9 }],
    ['wall', '韩衙庄', [-1414, 1206], [-1376, 1232], { off: 1.6 }],
    ['wall', '韩衙庄', [-1376, 1232], [-1356, 1247], { off: 1.6 }],
    ['wall', '韩衙庄', [-1356, 1247], [-1334, 1271], { off: 0.5 }],
    ['wall', '韩衙庄', [-1334, 1271], [-1310, 1291], { off: 0.5 }],
    ['tree', '韩衙庄', [-1176, 1338], null, { at: 'free', n: 11, sp: 'meta' }],
    ['tree', '韩衙庄', [-1186, 1336], null, { at: 'free', n: 10, sp: 'meta' }],
    ['ebikes', '韩衙庄', [-1190, 1330], [-1172, 1333], { off: -0.4 }],
    ['bollards', '桃花桥路', [-1427, 1193], [-1425, 1184], { at: 'kerb' }],
    ['rack', '韩衙庄', [-1296, 1296], null],
    ['rack', '韩衙庄', [-1200, 1315], null],
    // 廖家巷 (B3 third re-sweep, 2017-05, 2019-04, 2022-01 #1–5). East side by 平四路 a green mesh fence round a lawn
    // (#2); a grey stone-faced wall under trees, grass before it, black 仿古 lamps (#3, #4 looking north); e-bikes and a
    // tree before the modern block (#4).
    // West side: e-bikes before the little shops (#2); trees before the estates (#3); dawn redwoods and stone balls along
    // the kerb by the nursing home (#4); a green cabinet by the old gable at 韩衙庄 (#5). South of 大营弄 on the east
    // scaffolding in green net up the old house (#5), cars parked in the lot at 前新街 (#1).
    ['mesh', '廖家巷', [-1184, 1462], [-1179, 1428], { off: 0.2 }],
    ['grass', '廖家巷', [-1184, 1462], [-1179, 1428], { off: 0.4, n: 5 }],
    ['tree', '廖家巷', [-1170, 1450], null, { at: 'free', n: 9, sp: 'ginkgo' }],
    ['gwall', '廖家巷', [-1178, 1424], [-1171, 1392], { off: 1.6 }],
    ['grass', '廖家巷', [-1178, 1424], [-1171, 1392], { off: -0.2, n: 1.4 }],
    ['gardenLamp', '廖家巷', [-1176, 1432], null],
    ['gardenLamp', '廖家巷', [-1172, 1408], null],
    ['gardenLamp', '廖家巷', [-1168, 1384], null],
    ['tree', '廖家巷', [-1170, 1418], null, { at: 'free', n: 10 }],
    ['tree', '廖家巷', [-1167, 1402], null, { at: 'free', n: 11 }],
    ['ebikes', '廖家巷', [-1169, 1376], [-1167, 1366], { off: -0.6 }],
    ['tree', '廖家巷', [-1162, 1360], null, { at: 'free', n: 9, sp: 'ginkgo' }],
    ['ebikes', '廖家巷', [-1192, 1449], [-1191, 1440], { off: -0.6 }],
    ['tree', '廖家巷', [-1194, 1420], null, { at: 'free', n: 13 }],
    ['tree', '廖家巷', [-1192, 1404], null, { at: 'free', n: 12 }],
    ['hedge', '廖家巷', [-1188, 1425], [-1184, 1395], { off: 0.3 }],
    ['tree', '廖家巷', [-1179, 1356], null, { at: 'free', n: 11, sp: 'meta' }],
    ['tree', '廖家巷', [-1178, 1347], null, { at: 'free', n: 10, sp: 'meta' }],
    // (Not at -1177: in the compact map that stood on the carriageway, the check's 树不长在车道上.)
    ['tree', '廖家巷', [-1186, 1385], null, { at: 'free', n: 11, sp: 'meta' }],
    ['balls', '廖家巷', [-1171, 1360], [-1169, 1349], { at: 'kerb' }],
    ['cabinet', '廖家巷', [-1166, 1302], null],
    ['site', '廖家巷', [-1151, 1292], [-1150, 1280], { h: 7 }],
    ['cars', '廖家巷', [-1146, 1236], [-1145, 1216], { off: 2 }],
    // ===== B3 fifth re-sweep: the near things made as the panoramas have them. =====
    // 桃花坞大街's north-east corner lot (2020-03 #4 looking 353°): cars nose-in in its yellow bays.
    ['cars', '桃花坞大街', [-1129, 1138.5], [-1124, 1138.8], { at: 'free' }],
    // 桃花桥路: the green public-bike posts along the kerb before the long new block (2022-09 #4 looking 85°, 175°); the
    // notice case on the one-storey house opposite 韩衙庄 (韩衙庄 #1 looking 239°).
    ['dock', '桃花桥路', [-1436, 1296], null, { at: 'kerb', n: 8 }],
    ['cases', '桃花桥路', [-1439, 1186], [-1439, 1191], { h: 1.0 }],
    // 韩衙庄's brick shed (2014-05 #4 looking 135°): corrugated asbestos over it, a heap of broken brick before it, a
    // table under a tarp, washing on the line by it.
    ['sheetRoof', '韩衙庄', [-1336, 1257], null],
    ['rubble', '韩衙庄', [-1333, 1260], [-1329, 1263]],
    ['tarpTable', '韩衙庄', [-1327, 1264], [-1325, 1266]],
    // On the lane's house fronts (韩衙庄 #5–#7, 无名巷 2014-05; wallBits n: 0 AC unit, 1 green rain hood, 2 grey-blue
    // one, 3 doorstep clutter, 4 washing on a pole, 7 a tiled door hood; h their height).
    ['wallBits', '韩衙庄', [-1297.8, 1285.2], [-1297.0, 1285.6], { n: 0, h: 4.0 }],
    ['wallBits', '韩衙庄', [-1296.0, 1286.0], [-1294.7, 1286.6], { n: 1, h: 2.4 }],
    ['wallBits', '韩衙庄', [-1300.6, 1284.1], [-1298.3, 1285.0], { n: 4, h: 2.2 }],
    ['wallBits', '韩衙庄', [-1301.1, 1290.4], [-1298.7, 1291.4], { n: 4, h: 2.1 }],
    ['wallBits', '韩衙庄', [-1263.0, 1298.5], [-1261.7, 1299.0], { n: 1, h: 2.3 }],
    ['wallBits', '韩衙庄', [-1264.9, 1297.8], [-1264.1, 1298.1], { n: 0, h: 2.0 }],
    ['wallBits', '韩衙庄', [-1267.0, 1303.5], [-1264.5, 1304.4], { n: 3 }],
    ['wallBits', '韩衙庄', [-1192.4, 1319.1], [-1191.1, 1319.3], { n: 7, h: 2.3 }],
    ['wallBits', '韩衙庄', [-1194.1, 1324.8], [-1193.2, 1325.0], { n: 0, h: 2.2 }],
    ['wallBits', '韩衙庄', [-1197.5, 1324.2], [-1195.0, 1324.7], { n: 4, h: 2.1 }],
    ['wallBits', '韩衙庄', [-1192.6, 1325.1], [-1190.6, 1325.5], { n: 3 }],
    ['wallBits', '韩衙庄', [-1331, 1262], [-1328.5, 1264.5], { n: 4, h: 2.4 }],
    // 无名巷 (the compact map's 韩衙庄 there, 2014-05 #1): an AC unit and washing on the north side, tiled door hoods
    // and a rain hood over an upper window on the south, washing and more hoods on the two-storey house east of it.
    ['wallBits', '韩衙庄', [-1230.6, 1319.0], [-1229.8, 1319.3], { n: 0, h: 2.0 }],
    ['wallBits', '韩衙庄', [-1236.7, 1316.7], [-1234.3, 1317.5], { n: 4, h: 2.0 }],
    ['wallBits', '韩衙庄', [-1228.6, 1313.3], [-1227.3, 1313.8], { n: 7, h: 2.3 }],
    ['wallBits', '韩衙庄', [-1230.8, 1312.5], [-1229.5, 1313.0], { n: 2, h: 5.0 }],
    ['wallBits', '韩衙庄', [-1235.5, 1310.7], [-1234.2, 1311.2], { n: 7, h: 2.2 }],
    ['wallBits', '韩衙庄', [-1222.4, 1315.7], [-1219.6, 1316.8], { n: 2, h: 5.0 }],
    ['wallBits', '韩衙庄', [-1224.3, 1315.0], [-1221.5, 1316.1], { n: 4, h: 2.2 }],
  ];
  // (ground: a 现实表 fixture row's, where its street's nearest way at the point is a sunken one (乐桥's cutting, u) the
  // nearest way on the ground of any street, as frontage-check's fixture rows read it: 干将东路 28's booth, by 人民路,
  // went to 干将东路's ground piece 48 m off and the check, on the cutting, found none, r9.)
  const sunkenNearest = (name, x, y) => {
    let b = null;
    for (const r of kept) { if (keyOf(r) !== name) continue; for (let j = 0; j + 3 < r.p.length; j += 2) { const d = closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2]; if (!b || d < b.d) b = { d, r }; } }
    return !!b?.r.u;
  };
  const nearOn = (name, x, y, ground = false) => {
    let best = null;
    const any = ground && sunkenNearest(name, x, y);
    for (const r of kept) {
      if (any ? r.u || r.k > 3 || r.b || r.mp : keyOf(r) !== name || r.u) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4);
        const [px, py, d] = closestOnSegment(x, y, ax, ay, bx, by);
        if (best && d >= best.d) continue;
        const L = Math.hypot(bx - ax, by - ay) || 1;
        best = { x: px, y: py, d, ux: (bx - ax) / L, uy: (by - ay) / L, half: r.w / 2, reach: r.w / 2 + frontOf(r), r };
      }
    }
    return best;
  };
  /**
   * The line from real p0 to p1 set on its street at `at`, the street to the right of a→b; or null. `outer`: a 现实表
   * row's, on its half's outer side where the street has two (geometry.mjs awayFromOtherHalf, as tableFrameAt and
   * frontage-check's frameAt): the row's point, 14 m off the real middle line in 干将河, lands on its own half's
   * centre line on the compact map, and the side it fell on was a toss; 干将西路's signal masts and guide posts stood
   * by the river and frontage-check, looking on the outer side, found none (T47).
   */
  const lineOn = (street, p0, p1, at, off, len, outer = false) => {
    const [x0, y0] = warp(...p0), [x1, y1] = p1 ? warp(...p1) : [x0, y0];
    const M = nearOn(street, (x0 + x1) / 2, (y0 + y1) / 2, outer);
    if (!M) return null;
    let side = Math.sign(((x0 + x1) / 2 - M.x) * -M.uy + ((y0 + y1) / 2 - M.y) * M.ux) || 1;
    if (outer && keyOf(M.r) === street) { const [fx, fy] = awayFromOtherHalf(kept.filter((q) => keyOf(q) === street), M.r, M.x, M.y, M.ux * side, M.uy * side); if ((fx * M.ux + fy * M.uy) * side < 0) side = -side; }
    const put = (x, y) => {
      if (at === 'free') return [x, y];
      const R = nearOn(street, x, y, outer), nx = -R.uy * side, ny = R.ux * side;
      // (kerb: far enough in that a 0.35 m footprint keeps off the carriageway's 0.15 m margin, B116.)
      let o = at === 'kerb' ? R.half + 0.75 : at === 'road' ? R.half - 1.4 : R.reach + 0.3;
      if (at === 'water') { o = R.half + 0.5; while (o < 45 && !wet.get(R.x + nx * o, R.y + ny * o)) o += 0.25; }
      o += off;
      return [R.x + nx * o, R.y + ny * o];
    };
    let a = put(x0, y0), b = put(x1, y1);
    if (len) {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
      a = [cx - ux * len / 2, cy - uy * len / 2]; b = [cx + ux * len / 2, cy + uy * len / 2];
    }
    if (p1 && ((M.x - a[0]) * (b[1] - a[1]) - (M.y - a[1]) * (b[0] - a[0])) < 0) [a, b] = [b, a];
    return { a, b, M };
  };
  /** Takes out what stands within `pad` of the segment: parked vehicles, and street walls (a hoarding or wall replaces them). */
  const clearAlong = (a, b, pad, walls) => {
    const near = (x, y) => closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < pad;
    const keep = [];
    for (let i = 0; i + 4 < street.vehicles.length; i += 5) if (!near(street.vehicles[i], street.vehicles[i + 1])) keep.push(...street.vehicles.slice(i, i + 5));
    street.vehicles = keep;
    if (walls) {
      const out = [];
      for (let i = 0; i + 4 < frontage.walls.length; i += 5) {
        const w = frontage.walls.slice(i, i + 5);
        if (!near((w[0] + w[2]) / 2, (w[1] + w[3]) / 2)) out.push(...w);
      }
      frontage.walls = out;
      // (And an estate's low yard wall on the same line, B117: 西美巷's lattice-windowed wall replaces it.)
      // (The bare cement runs are listed by run number: the ones after a run taken out move down one. B3 fourth
      // re-sweep: they pointed at the wrong runs once a later find cleared an earlier wall.)
      for (let i = yardWalls.length - 4; i >= 0; i -= 4) {
        if (!near((yardWalls[i] + yardWalls[i + 2]) / 2, (yardWalls[i + 1] + yardWalls[i + 3]) / 2)) continue;
        yardWalls.splice(i, 4);
        const run = i / 4;
        for (let k = yardCement.length - 1; k >= 0; k--) { if (yardCement[k] === run) yardCement.splice(k, 1); else if (yardCement[k] > run) yardCement[k]--; }
      }
    }
  };
  /** The pieces of a→b clear of the other roads that cross it (a lane into the lot behind a hoarding keeps its mouth). */
  // (wide: off the other streets' pavements too, not only 1 m past their carriageways — a 现实表 row's hoarding had
  // reached a junction's rounded fill at 桃花坞大街 by 廖家巷, B3 11-10.)
  const mouthRings = [...MOUTH_YARDS].map((pl) => unflat(pl.p));
  // (A 现实表 row's own table's lane mouths and junctions on its side: its wall stops at them, though not at the next
  // table's yard (mouths, below). Each row lies in its own frame, and where the compact map squeezes a mouth to 3 m
  // the frame of the wall row before it carried the wall 2 m into it: 无名34 东15's side gate onto 临顿路, B147.)
  const rowMouths = (street, row) => frontageRows.filter((q) => q !== row && q.road === street && q.r.侧 === row.r.侧 && (q.r.类 === '巷口' || q.r.类 === '路口') && q.u1 - q.u0 > 1)
    .map((q) => [q.F.at(q.u0 + 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 - 3), q.F.at(q.u1 - 0.3, q.F.w0 + 6), q.F.at(q.u0 + 0.3, q.F.w0 + 6)]);
  const openings = (street, a, b, wide = false, mouths = false, tight = false, own = null) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), out = [];
    // (A 现实表 row's wall kept 1.5 m off another street's pavement (wide) and left under half its length — a short row
    // the compact map squeezes against a lane's mouth — keeps clear of that pavement only, as frontage-check reads the
    // row: 颜家巷 北19's lattice wall by 碧凤坊一弄, E5.)
    if (wide && !tight) {
      const runs = openings(street, a, b, true, mouths, 'probe', own), kept = runs.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
      if (kept < 0.5 * len) { const t = openings(street, a, b, true, mouths, true, own), kt = t.reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0); return kt > kept ? t : runs; }
      return runs;
    }
    if (len < 0.5) return out;
    const others = kept.filter((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3);
    // (And off every carriageway, its own street's too where the street bends away from the line: 元和路's railed
    // wall cut across its corner, B118.)
    // (A garden wall, mouths: nor across a 现实表 lane mouth's or junction's yard, MOUTH_YARDS: 韩衙庄 北14's drive into
    // the estate had the garden walls either side meet in the middle of it, B3 spot-check 11-10 evening. Not the low
    // walls and hoardings: the next table's yard at a corner overlaps their rows' ends and took whole rows away.)
    const blocked = (x, y) => onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])
      || (mouths && (Array.isArray(mouths) ? mouths : mouthRings).some((R) => pointInRing([x, y], R)))
      || (own && own.some((R) => pointInRing([x, y], R)))
      || others.some((r) => { const pad = tight === true ? Math.max(0.3, frontOf(r) - 0.1) : wide ? frontOf(r) + 1.5 : 1; for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + pad) return true; return false; });
    let from = null;
    // (Tight, every quarter metre and down to half a metre: the stub left by a cross street's mouth carries on the
    // wall that turns the corner along that street, 颜家巷 北19's 0.7 m after 碧凤坊一弄's pavement, E5.)
    const step = tight === true ? 0.25 : 0.5, least = tight === true ? 0.5 : 1.5;
    for (let t = 0; t <= len + 1e-6; t += step) {
      const f = Math.min(t, len) / len, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      if (blocked(x, y)) { if (from && t - step - from.t > least) out.push([from.p, [a[0] + (b[0] - a[0]) * (t - step) / len, a[1] + (b[1] - a[1]) * (t - step) / len]]); from = null; }
      else if (!from) from = { t, p: [x, y] };
    }
    if (from && len - from.t > least) out.push([from.p, b]);
    return out;
  };
  /** How far to move the line a→b (street to its right) away from the street onto the nearest house front behind it, or null. */
  const toWall = (a, b, ux, uy) => {
    const nx = -uy, ny = ux, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const hit = (d) => solid.get(mx + nx * d, my + ny * d);
    let shift = null;
    // (The raster is padded 0.2 m and 0.5 m a cell: refine to 5 cm on the house's own outline.)
    if (hit(0)) { for (let d = 0; d > -6; d -= 0.25) if (!hit(d)) { shift = d; break; } }
    else for (let d = 0.25; d < 12; d += 0.25) if (hit(d)) { shift = d - 0.5; break; }
    if (shift === null) return null;
    const inside = (d) => outBuildings.some((q) => !q.gone && pointInRing([mx + nx * d, my + ny * d], unflat(q.p)));
    let d = shift;
    while (d < shift + 1.5 && !inside(d + 0.05)) d += 0.05;
    return d - 0.03;
  };
  /**
   * The fixtures' footprints, [x0, x1, z0, z1] in their own frame (+z the way they face, x across it): each kind's
   * `solid` in amenities.ts. (B118: only the spot itself was tested, 0.35 m about it, so 因果巷's row of public
   * bikes, eight bikes and a kiosk 8 m long, stood on the pavement by its middle and reached across the lane.)
   */
  const FOOT = {
    9: [-0.1, 0.1, -0.53, 0.53], 19: [-0.53, 0.53, -0.24, 0.24], 23: [-0.06, 0.06, -0.06, 0.06], 35: [-0.15, 0.15, -0.15, 0.15],
    36: [-0.06, 0.06, -0.06, 0.06], 37: [-0.24, 0.24, -0.24, 0.24], 38: [-0.07, 0.07, -0.07, 0.07], 39: [-0.05, 0.05, -0.05, 0.05],
    40: [-0.45, 1.55, -0.45, 0.45], 41: [-0.05, 0.05, -0.05, 0.05], 42: [-0.75, 0.75, -0.21, 0.21], 43: [-1.0, 1.0, -0.05, 0.05],
    44: [-1.48, 1.48, -1.48, 1.48], 45: [-0.26, 0.26, -0.2, 0.2], 46: [-0.23, 0.23, -0.23, 0.23], 47: [-1.3, 1.3, -0.1, 0.1],
    48: [-0.4, 0.4, -0.4, 0.4], 49: [-0.1, 0.1, -0.1, 0.1], 50: [-0.6, 0.6, -0.05, 0.05], 51: [-0.92, 0.92, -0.72, 0.72],
    52: [-0.42, 0.42, -0.42, 0.42], 53: [-2.28, 2.0, -0.15, 0.15], 54: [-0.95, 0.95, -0.06, 0.06], 55: [-0.3, 0.3, -0.2, 0.2],
    56: [-0.95, 0.95, -0.3, 0.3], 57: [-1.0, 1.95, -0.36, 0.36], 58: [-0.5, 0.5, -0.5, 0.5], 59: [-0.78, 0.78, -0.42, 0.42],
    60: [-0.05, 0.05, -0.05, 0.05], 32: [-0.62, 0.62, -0.62, 0.62], 61: [-1.0, 1.0, -0.04, 0.04],
    62: [-1.0, 1.0, -0.05, 0.05], 63: [-1.0, 1.0, -0.05, 0.05], 15: [-0.11, 0.11, -0.11, 0.11],
    18: [-0.15, 0.15, -0.15, 0.15], 21: [-0.45, 0.45, -0.08, 0.08], 27: [-0.15, 0.15, -0.15, 0.15],
  };
  /** Whether a ring overlaps a building or a house, by their outlines (the 0.5 m raster, padded, shut 因果巷's dock out of a 3 m forecourt, B119). */
  const onBuilding = (ring) => {
    const bboxOf = (p) => [Math.min(...p.filter((_, i) => i % 2 === 0)), Math.min(...p.filter((_, i) => i % 2)), Math.max(...p.filter((_, i) => i % 2 === 0)), Math.max(...p.filter((_, i) => i % 2))];
    const R = unflat(ring), [x0, y0, x1, y1] = bboxOf(ring);
    const meets = (Q) => Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q));
    for (const b of outBuildings) { if (b.gone) continue; const [bx0, by0, bx1, by1] = bboxOf(b.p); if (bx1 >= x0 && bx0 <= x1 && by1 >= y0 && by0 <= y1 && meets(unflat(b.p))) return true; }
    for (const [cx, cy, ang, hl, hw] of outHouses) if (Math.abs(cx - (x0 + x1) / 2) < 30 && Math.abs(cy - (y0 + y1) / 2) < 30 && meets(unflat(boxRing(cx, cy, ang, hl, hw)))) return true;
    return false;
  };
  /** A dock of n bikes: the rail along local z, the bikes across it to +x, the kiosk past its +z end. */
  const dockFoot = (n) => [-0.65, 1.2, -n * 0.4 - 0.1, n * 0.4 + 0.95];
  /** The docks put so far (r9: none on another): street, the row's point, spot, footprint ring, locks, index in estateFix. */
  const docksPut = [];
  /** The footprint [x0, x1, z0, z1] of a fixture at (x, y) facing `face`, as a map ring. */
  const ringOf = (x, y, face, [x0, x1, z0, z1]) => {
    const fx = Math.cos(face), fy = Math.sin(face);
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([p, q]) => [x - fy * p + fx * q, y + fx * p + fy * q]);
  };
  /** Whether a footprint is off the carriageways and out of the mouths of the other streets, all round (R52's rule, B116, B118). */
  // The asphalt under the junctions (junctionFills.ts, as lib/junctionFillRings.mjs lays it): a fixture keeps off
  // where it shows — not under a pavement nor by a narrow lane's walls, where something else is drawn on top — as the
  // signal masts do (R67); 西北街's 人民路 corner and an unnamed lane's cabinet stood on it, invariants.mjs 压路口补底, R68.
  const { fillRings, onFill } = fillTest();
  // (The 现实表's single fixtures, fitStrict: off the fill as the game draws it, fillTest's strict reading with the green
  // verges; one with nowhere strict within reach as before, logged, so no row loses its thing. B156 r8.)
  const strictOnFill = fillTest(true, true).onFill, onFillLoose = onFill;
  let fitStrict = false, strictFallbacks = [];
  /** The pieces of a run [a, b] off the junctions' fill (0.25 m steps; pieces under 0.5 m dropped). */
  const offFill = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
    let start = null;
    for (let i = 0; i <= n; i++) {
      const p = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], ok = !onFill(p[0], p[1]);
      if (ok && !start) start = p;
      if (start && (!ok || i === n)) { const end = ok ? p : [a[0] + ((b[0] - a[0]) * (i - 1)) / n, a[1] + ((b[1] - a[1]) * (i - 1)) / n]; if (Math.hypot(end[0] - start[0], end[1] - start[1]) >= 0.5) out.push([start, end]); start = null; }
    }
    return out;
  };
  /** Points round a rectangular ring grown `pad` m each way, every 0.1 m, and its middle. */
  const outline = (ring, pad) => {
    const u = [ring[2] - ring[0], ring[3] - ring[1]], v = [ring[6] - ring[0], ring[7] - ring[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
    const du = [(u[0] / lu) * pad, (u[1] / lu) * pad], dv = [(v[0] / lv) * pad, (v[1] / lv) * pad];
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => [ring[2 * i] + a * du[0] + b * dv[0], ring[2 * i + 1] + a * du[1] + b * dv[1]]);
    const pts = [[(ring[0] + ring[4]) / 2, (ring[1] + ring[5]) / 2]];
    for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4], k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.1)); for (let t = 0; t < k; t++) pts.push([p[0] + ((q[0] - p[0]) * t) / k, p[1] + ((q[1] - p[1]) * t) / k]); }
    return pts;
  };
  soFar.onFillAt = strictOnFill;
  const fits = (ring, street) => {
    const onFill = fitStrict ? strictOnFill : onFillLoose;
    if (onCarriageway(ring)) return false;
    // (Its whole outline 0.1 m out, every 0.1 m, and its middle: the fill's edge cuts a corner off between two of the
    // footprint's corners, as invariants.mjs samples the collider — 大成坊's tall lamp by 观前街 and an unnamed lane's
    // cabinet stood on it with all four corners clear, R68.)
    {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
      const near = fillRings.filter((f) => f.x1 >= x0 - 0.2 && f.x0 <= x1 + 0.2 && f.y1 >= y0 - 0.2 && f.y0 <= y1 + 0.2);
      if (near.length && outline(ring, 0.1).some(([x, y]) => onFill(x, y, near))) return false;
    }
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, L = Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]), k = Math.max(1, Math.ceil(L / 0.5));
      for (let t = 0; t < k; t++) pts.push([ring[2 * i] + ((ring[2 * j] - ring[2 * i]) * t) / k, ring[2 * i + 1] + ((ring[2 * j + 1] - ring[2 * i + 1]) * t) / k]);
    }
    return !kept.some((q) => keyOf(q) !== street && q.k <= 3 && !q.u && !q.b && pts.some(([x, y]) => { for (let j = 0; j + 3 < q.p.length; j += 2) if (closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2] < q.w / 2 + 0.6) return true; return false; }));
  };
  /**
   * The nearest spot to (x, y) where the footprint fits: back from the street (out, up to `push` m, clear of the houses)
   * and along it (ux, uy, up to `slide` m either way, by half metres); or null. `behind`: off the pavement, clear of
   * the houses and walls wherever it is.
   */
  // (room, a 现实表 fixture row's street at the spot, M of lineOn: first where it leaves 0.6 m of pavement on its house
  // side or its kerb side, toward the kerb too (d down to -1 m); else as before, logged. 园林路's and an unnamed lane's
  // tall lamps stood mid-pavement with 0.5 m either side, fixtures-block-pavements, B156 r8.)
  const ROOM_BESIDE = 0.6;
  let roomFallbacks = 0;
  const leavesRoom = (ring, out, M) => {
    const lat = [0, 2, 4, 6].map((k) => (ring[k] - M.x) * out[0] + (ring[k + 1] - M.y) * out[1]), inner = Math.min(...lat), outer = Math.max(...lat);
    if (inner - M.half >= ROOM_BESIDE - 1e-6) return true;
    if (M.reach - outer < ROOM_BESIDE - 1e-6) return false;
    const shifted = ring.map((v, k) => v + out[k % 2] * ROOM_BESIDE);
    return !solid.hits([shifted], 0) && !onBuilding(shifted);
  };
  const placeFree = (x, y, face, foot, out, ux, uy, street, push = 1.5, slide = 6, behind = false, room = null) => {
    if (room && !behind) {
      // (Within 3 m along: 落瓜桥下塘 西36's cabinet went 5.5 m for its room and the check found none, gen 1.)
      for (let s = 0; s <= Math.min(slide, 3) + 1e-6; s += 0.5) {
        for (const sg of s ? [s, -s] : [0]) {
          for (let d = -1; d <= push + 1e-6; d += 0.1) {
            const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
            if (fits(ring, street) && (Math.abs(d) < 1e-6 || !solid.hits([ring], 0)) && leavesRoom(ring, out, room)) return [px, py];
          }
        }
      }
      roomFallbacks++;
    }
    for (let s = 0; s <= slide + 1e-6; s += 0.5) {
      for (const sg of s ? [s, -s] : [0]) {
        for (let d = 0; d <= push + 1e-6; d += 0.1) {
          const px = x + ux * sg + out[0] * d, py = y + uy * sg + out[1] * d, ring = ringOf(px, py, face, foot);
          if (fits(ring, street) && (behind ? !onBuilding(ring) && !crossesWalls(ring) : d === 0 || !solid.hits([ring], 0))) return [px, py];
        }
      }
    }
    return null;
  };
  const KIND = { art: 0, hoard: 1, ad: 2, stall: 3, banner: 4, railwall: 5, archway: 6, balustrade: 7, wallart: 8, cases: 9, gantry: 10, pennants: 11, corridor: 12, signArm: 13, lowwall: 14, booth: 15, mesh: 17, loader: 18, ivy: 19, doorHood: 20,
    // (B3 fifth re-sweep) tall lamps, a shed's asbestos roof, rubble, a tarped table, what hangs on a house front.
    mastLamp: 21, sheetRoof: 22, rubble: 23, tarpTable: 24, wallBits: 25, poleKit: 27 };
  // [amenity kind, spacing (0: one)]
  const FIX = {
    cones: [35, 1.4], posts: [36, 1.2], balls: [37, 1.6], bollards: [38, 1.5], water: [42, 1.6], crowd: [43, 2.1],
    mirror: [39, 0], mast: [40, 0], psign: [41, 0], canopy: [44, 0], poster: [9, 0], cabinet: [19, 0],
    // (B116) the first ten cells again.
    aboard: [45, 0], umbrella: [46, 0], umbrellas: [46, 3.2], flags: [47, 0], tubs: [48, 6], polePoster: [49, 0], chevron: [50, 0],
    kiosk: [51, 0], barrel: [52, 0], boom: [53, 0], notice: [54, 0], blocks: [55, 4], rack: [56, 0], blueBins: [57, 0],
    stoneTable: [58, 0], foodCart: [59, 0], triangle: [60, 0], sign: [23, 0], dock: [25, 0],
    // (Sweep-plan 第 7 步: the 现实表's 消防栓, 指路牌 and 路灯 rows.)
    hydrant: [18, 0], guide: [21, 0], tallLamp: [27, 0],
    // (B127) brown timber planter boxes (G15's 带城桥路 kind) one after another, a shrub in each: 桃花坞大街.
    woodBoxes: [32, 3.0],
    // (B118: the red-and-white and black-and-white posts, n 1 and 2, had no entry here and were never put down.)
    posts2: [38, 1.5],
    // (B128) the low kerb railing, 2 m panels with a metre's gap between for people and bikes (r12 全景 2019-04): 园林路.
    kerbRail: [61, 3.0],
    // (B132) the white pedestrian railing along a kerb (大营弄) and the dark green steel one (桃花桥路), 2 m panels.
    whiteRail: [62, 2.1], greenRail: [63, 2.1],
    // (B3 third re-sweep) the black 仿古 lamp with a square lantern, the moat walk's garden lamp (B71): 廖家巷 by the
    // compound's grass (全景 2017-05 #3, 2019-04 #4).
    gardenLamp: [15, 0],
  };
  const CAR = { truck: 3, van: 4, container: 5, lorry: 6, crane: 7 };
  const tally = {}, scape = street, gaveWay = [];
  // The 现实表 rows' trees, hedges and low walls (B3 11-07): one in each 树, 绿篱 or 矮墙 row that has none of its own by
  // then (opts.row), as frontage-check looks for them: a camphor 2.5 m in from the pavement's back at the row's middle,
  // a hedge or a low wall along the row just behind it.
  for (const row of frontageRows) {
    const { r, road, axis, side, realPoint } = row, t0 = +r.x从, t1 = +r.x到, tm = (t0 + t1) / 2;
    if (r.类 === '树') SWEEP_FINDS.push(['tree', road, realPoint(axis, side, tm), null, { at: 'back', off: 2.5, n: 14, row }]);
    if (r.类 === '绿篱') SWEEP_FINDS.push(['hedge', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    // (A row the compact map squeezes under 1.8 m gets a wall that long, the shortest run a wall is put down in.)
    // (Its colour and height as the 说明 has them, B152: a temple's yellow wall (城隍庙 on 无名5, 报恩寺 on 人民路) in
    // the temple yellow, 狮子林's 5 m white wall 5 m high; else white, 1.3 m.)
    if (r.类 === '矮墙') {
      const hm = /约\s*(\d+(?:\.\d+)?)\s*m\s*高|高约\s*(\d+(?:\.\d+)?)\s*m/.exec(r.说明), hv = hm ? +(hm[1] ?? hm[2]) : 0;
      const yellow = /黄(粉)?墙|黄色.{0,2}墙/.test(r.说明);
      SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: row.u1 - row.u0 < 1.8 ? 0 : 0.6, row, ...(row.u1 - row.u0 < 1.8 ? { len: 1.8 } : {}), ...(hv >= 1.5 && hv <= 5.5 ? { h: hv } : {}), ...(yellow ? { n: 1 } : {}) }]);
    }
    // (A 楼 row walled at the pavement with its house 2 m or more behind: the wall, as high as the 说明 has it, else
    // 2.2 m; frontage-check looks for it. 乔司空巷's block wall, D5 spot-check 11-10.)
    if (r.类 === '楼' && r.沿街 === '围墙' && row.back >= 2) {
      const hm = /(\d+(?:\.\d+)?)\s*m高/.exec(r.说明);
      SWEEP_FINDS.push(['lowwall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row: { ...row, back: row.back - 0.5 }, h: hm ? Math.min(3.5, +hm[1]) : 2.2 }]);
    }
    // (B3 现实表 11-08, sweep-plan 第 5 步: a white wall with lattice windows, a plain hoarding (blue where the 说明 says
    // so, else green), along the row at the pavement's back.)
    if (r.类 === '漏窗墙') SWEEP_FINDS.push(['wall', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    // (A garden wall with a moon gate in its middle, as frontage-check looks for one: 骆驼桥浜 14, 狮林寺巷 22 and 传芳巷 15
    // had no way from the table into the game, B148.)
    if (r.类 === '月洞门墙') SWEEP_FINDS.push(['moon', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, row }]);
    if (r.类 === '围挡') SWEEP_FINDS.push(['hoard', road, realPoint(axis, side, t0), realPoint(axis, side, t1), { off: 0.3, n: /蓝/.test(r.说明) && !/绿/.test(r.说明) ? 1 : 0, row }]);
  }
  // The tables' fixture rows (sweep-plan 第 7 步): each its thing at the kerb on its side, as a hand-written find would
  // be (FIXTURE_FINDS); a bus stop the game lays out itself (frontage-check looks for it).
  for (const { r, road, axis, side, realPoint } of frontageFixtures) {
    const spec = FRONTAGE_FIXTURE_FINDS[r.类];
    if (!spec) continue;
    const [what, o] = spec, t = (+r.x从 + +r.x到) / 2;
    const p1 = o.len ? realPoint(axis, side, t + o.len) : null;
    SWEEP_FINDS.push([what, road, realPoint(axis, side, t), p1, { at: 'kerb', fixture: r.line, ...o }]);
  }
  /** Whether a 现实表 row has its tree, hedge or low wall already (frontage-check's look-up). */
  const rowHas = (row, what) => {
    const { F, u0, u1 } = row, w1 = (row.back ?? 6) + 6, TOL = 1.5;
    const inBand = (x, y) => { const [u, w] = F.uw(x, y); return u >= u0 - TOL && u <= u1 + TOL && w - F.w0 >= -3 && w - F.w0 <= w1; };
    const segHits = (x0, y0, x1, y1) => [0, 0.25, 0.5, 0.75, 1].some((k) => inBand(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k));
    // (Along half the row at least, as frontage-check wants: rowCover. B3 spot-check 11-10.)
    const enough = (segs) => u1 - u0 < 2 ? segs.some((g) => segHits(...g)) : rowCover(F, u0 - TOL, u1 + TOL, segs, w1) * (u1 - u0 + 2 * TOL) >= 0.5 * (u1 - u0);
    if (what === 'lowwall' || what === 'hoard') {
      const kinds = what === 'lowwall' ? [KIND.lowwall] : [KIND.hoard, KIND.art, KIND.mesh];
      const segs = [];
      for (let i = 0; i + 6 < finds.length; i += FIND_STRIDE) if (kinds.includes(finds[i + 4])) segs.push(finds.slice(i, i + 4));
      // (A building site's fence counts as hoarding too.)
      if (what === 'hoard') for (let i = 0; i + 6 < (sites?.length ?? 0); i += 7) segs.push(sites.slice(i, i + 4));
      return enough(segs);
    }
    if (what === 'wall') return enough(gardenWalls.flatMap((q) => { const out = []; for (let i = 0; i + 3 < q.length; i += 2) out.push(q.slice(i, i + 4)); return out; }));
    if (what === 'moon') { for (let i = 0; i + 5 < gardenGates.length; i += 6) if (gardenGates[i + 3] < 3.2 && inBand(gardenGates[i], gardenGates[i + 1])) return true; return false; }
    let n = 0;
    for (let i = 0; i + 3 < scape.trees.length; i += TREE_STRIDE) {
      const k = scape.trees[i + 3], shrub = k === TREE.SHRUB;
      // (Not a willow: 桃花坞大街's go after the finds, below.)
      if (what === 'hedge' ? !shrub : shrub || k === TREE.POT || k === TREE.PLANTER || k === TREE.WILLOW) continue;
      if (inBand(scape.trees[i], scape.trees[i + 1])) n++;
    }
    return what === 'hedge' ? n >= 3 : n > 0;
  };
  lap('SWEEP_FINDS 扫街补件');
  for (const [what, street, p0, p1, opts = {}] of SWEEP_FINDS) {
    if (opts.row && rowHas(opts.row, what)) { tally[`${what} 表里那行已有`] = (tally[`${what} 表里那行已有`] ?? 0) + 1; if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} ${what} 已有`); continue; }
    const at = opts.at ?? (what in CAR ? 'road' : 'back');
    const L0 = lineOn(street, p0, p1, at, opts.off ?? 0, opts.len, opts.fixture != null || !!opts.row);
    if (!L0) { log(`[mini] 扫街补的街头元素：没有${street}`); continue; }
    // (A 现实表 row's wall, hedge or hoarding along the row's own frame, its street's main line: lineOn takes the nearest
    // line of the name, 廖家巷's old lane by the new road, sweep-plan 第 5 步.)
    if (opts.row && p1 && opts.row.F.w0) {
      const { F, u0: ru0, u1: ru1 } = opts.row, back = F.w0 - 0.4 + (opts.off ?? 0);
      const [c0, c1] = opts.len ? [(ru0 + ru1) / 2 - opts.len / 2, (ru0 + ru1) / 2 + opts.len / 2] : [ru0, ru1];
      L0.a = F.at(c0, back); L0.b = F.at(c1, back);
    }
    // (A 现实表 fixture row whose place the compact map squeezes onto a crossing street's carriageway, which keeps its
    // full width while the block shrinks: along this street, half a metre at a time either way up to 20 m, to the
    // nearest spot clear of it, as frontage-check measures it. 东花桥巷 南365's cabinet and 菉葭巷 南416's booth, a few
    // metres off 临顿路, had stood on 临顿路's lanes and were left out, E4.)
    if (opts.fixture != null) {
      // (And a piece of its own street wider than the piece it stands by: where the street steps out at a joint — the
      // ends of 西北街's main road and service road, r3 — the junction's fill fills the step, as far as the wider piece's
      // kerb and 0.3 m more.)
      const dTo = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
      const own = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dTo(q, ...L0.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
      const steps = own ? kept.filter((q) => q !== own && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > own.w + 0.5) : [];
      const onCross = (x, y, pad = 0.6) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + pad))
        || steps.some((q) => dTo(q, x, y) < q.w / 2 + 0.3);
      // (Only one right out on the other street's carriageway: one by a lane's mouth the placing below sees to.)
      if (onCross(...L0.a, 0) || onCross(...L0.b, 0)) for (let d = 0.5; d <= 20; d += 0.5) {
        const sg = [1, -1].find((s) => [L0.a, L0.b].every(([x, y]) => !onCross(x + L0.M.ux * d * s, y + L0.M.uy * d * s)));
        if (sg) { L0.alt = { a: [L0.a[0] + L0.M.ux * d * sg, L0.a[1] + L0.M.uy * d * sg], b: [L0.b[0] + L0.M.ux * d * sg, L0.b[1] + L0.M.uy * d * sg] }; break; }
      }
    }
    // (A 现实表 booth whose two ends the compact map puts on one point — its place past the end of its street on the
    // compact map, both ends taken to the street's end: 无名34 东21 at (136,574) out on the 无名 lane, 干将东路 北28 at
    // (-46.7,-202.7) on 人民路's corner — came out 0 m long, neither built nor slid nor logged: rebuilt along its street
    // at its length, its whole 1.6 m-deep footprint off every carriageway and the junctions' fill (fits), half a metre
    // at a time up to 6 m either way, frontage-check's reach, and up to 2 m further back; else left out and logged, B157.)
    if (opts.fixture != null && what === 'booth' && opts.len && Math.hypot(L0.b[0] - L0.a[0], L0.b[1] - L0.a[1]) < 0.5 * opts.len) {
      const M = L0.M, len = opts.len, c0 = L0.a, sd = ((c0[0] - M.x) * -M.uy + (c0[1] - M.y) * M.ux) < 0 ? -1 : 1, out = [-M.uy * sd, M.ux * sd];
      let got = null;
      for (let d = 0; d <= 6 + 1e-6 && !got; d += 0.5) for (const sg of d ? [1, -1] : [1]) for (const o of [0, 0.5, 1, 1.5, 2]) {
        if (got) break;
        const cx = c0[0] + M.ux * d * sg + out[0] * o, cy = c0[1] + M.uy * d * sg + out[1] * o;
        const a2 = [cx - (M.ux * len) / 2, cy - (M.uy * len) / 2], b2 = [cx + (M.ux * len) / 2, cy + (M.uy * len) / 2];
        if (fits([...a2, ...b2, b2[0] + out[0] * 1.6, b2[1] + out[1] * 1.6, a2[0] + out[0] * 1.6, a2[1] + out[1] * 1.6], street)) got = { a2, b2, d: d * sg, o };
      }
      if (got) {
        let { a2, b2 } = got;
        if (((M.x - a2[0]) * (b2[1] - a2[1]) - (M.y - a2[1]) * (b2[0] - a2[0])) < 0) [a2, b2] = [b2, a2];
        L0.a = a2; L0.b = b2; L0.alt = null;
        tally['现实表岗亭两头落一点、顺街重摆'] = (tally['现实表岗亭两头落一点、顺街重摆'] ?? 0) + 1;
        log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，顺街挪 ${got.d} m、往里 ${got.o} m 摆成 ${len} m (B157)`);
      } else {
        log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 booth 两头落在一点 ${c0.map(r1)}，前后 6 m、往里 2 m 都放不下，不放 (B157)`);
        continue;
      }
    }
    // (Taken where it can't be put at its own place: a one-off by placeFree's 6 m slide, a run by what openings leaves.)
    const useAlt = () => { if (!L0.alt) return false; for (const k of ['a', 'b']) { L0[k][0] = L0.alt[k][0]; L0[k][1] = L0.alt[k][1]; } L0.alt = null; tally['现实表设施挪出横街'] = (tally['现实表设施挪出横街'] ?? 0) + 1; return true; };
    const { a, b, M } = L0, len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / (len || 1), uy = (b[1] - a[1]) / (len || 1);
    if (what === 'signArm') {
      // (B3 re-sweep) A direction sign on an arm: its pole on the kerb of the side the point is on, the arm reaching
      // opts.n metres out across the street (square to it), 5.6 m up.
      // (opts.at 'free': its pole where given, off the kerb on a corner's open ground, B3 桃花坞大街 second road re-sweep.)
      let K = lineOn(street, p0, null, opts.at ?? 'kerb', 0, undefined, opts.fixture != null);
      // (On a pavement too narrow to leave 0.6 m behind its 0.5 m foot at the usual 0.75 m in, nearer the kerb, down to
      // 0.5 m in (a table's row comes with at 'kerb', so not only the hand-placed ones): 临顿路 东548's signal mast at 悬桥巷's corner left 0.5 m, R52's fixtures-block-pavements, E4.)
      if ((opts.at ?? 'kerb') === 'kerb' && K.M.reach - K.M.half - 1.0 < 0.6) K = lineOn(street, p0, null, 'kerb', Math.max(-0.25, K.M.reach - K.M.half - 1.6), undefined, opts.fixture != null);
      // (A signal mast at a corner: out of the corner's curve, where the pavement narrows to a strip along the kerb,
      // along its street half a metre at a time up to 6 m, to where a crossing street's carriageway is a pavement's
      // width and a metre off; 临顿路 东548 at 悬桥巷's mouth stood on a 1.5 m strip and left 0.5 m, R52's
      // fixtures-block-pavements, E4.)
      if (opts.fixture != null && opts.at === 'kerb' && opts.n === 1) {
        const pw = Math.max(1.5, K.M.reach - K.M.half), [kx, ky] = K.a;
        const cross = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) !== street && (() => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i + 1 < q.p.length; i += 2) { x0 = Math.min(x0, q.p[i]); x1 = Math.max(x1, q.p[i]); y0 = Math.min(y0, q.p[i + 1]); y1 = Math.max(y1, q.p[i + 1]); } return kx > x0 - 30 && kx < x1 + 30 && ky > y0 - 30 && ky < y1 + 30; })());
        // (Off the cross street's centre by the wider of the two half widths, as junctionFills.ts reaches along each arm
        // the widest street's half width and pavement: 干将东路's masts at 五卅路, 公园路 and 官太尉桥 had moved only 4.5 m
        // past their kerbs, by 五卅路's 3 m half width, and stood on the fill, R67.)
        const inCorner = (x, y) => cross.some((q) => unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < Math.max(q.w / 2, K.M.half) + pw + 1));
        let movedOut = !inCorner(kx, ky);
        if (!movedOut) for (let d = 0.5; d <= 6; d += 0.5) {
          const sg = [1, -1].find((s) => !inCorner(kx + K.M.ux * d * s, ky + K.M.uy * d * s));
          if (!sg) continue;
          const sx = K.M.ux * d * sg, sy = K.M.uy * d * sg;
          K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
          tally['信号灯挪出路口转角'] = (tally['信号灯挪出路口转角'] ?? 0) + 1;
          movedOut = true;
          break;
        }
        // (No spot clear of every corner within 6 m — a street crossing both halves of a dual carriageway, the corners of
        // the two junctions meeting on the bridge between — and within 3 m of a crossing kerb: up to 12 m either way, to
        // where it stands furthest from the crossing carriageways' edges, off both junctions' fills, R67.)
        if (!movedOut) {
          const clear = (x, y) => Math.min(...cross.map((q) => { let d = Infinity; for (let i = 0; i + 3 < q.p.length; i += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(i, i + 4))[2]); return d - q.w / 2; }));
          let best = { d: 0, c: clear(kx, ky) };
          // (Only one within 3 m of a crossing kerb, where a fill reaches; the rest stay as they were.)
          if (best.c < 3) for (let d = 0.5; d <= 12; d += 0.5) for (const sg of [1, -1]) { const c = clear(kx + K.M.ux * d * sg, ky + K.M.uy * d * sg); if (c > best.c + 0.25) best = { d: d * sg, c }; }
          if (best.d) {
            const sx = K.M.ux * best.d, sy = K.M.uy * best.d;
            K = { ...K, a: [kx + sx, ky + sy], M: { ...K.M, x: K.M.x + sx, y: K.M.y + sy } };
            tally['信号灯挪到两个路口转角之间'] = (tally['信号灯挪到两个路口转角之间'] ?? 0) + 1;
          }
        }
      }
      // (opts.n 1: a signal mast, its reach opts.reach: B3 桃花坞大街 road re-sweep.)
      const dx = K.M.x - K.a[0], dy = K.M.y - K.a[1], dl = Math.hypot(dx, dy) || 1, reach = opts.n === 1 ? opts.reach ?? 4 : opts.n === 3 ? 2.6 : opts.n ?? 6;
      const tip = [K.a[0] + (dx / dl) * reach, K.a[1] + (dy / dl) * reach];
      const spot = placeFree(K.a[0], K.a[1], 0, [-0.25, 0.25, -0.25, 0.25], [-dx / dl, -dy / dl], K.M.ux, K.M.uy, street);
      if (!spot) { tally['signArm 让路'] = (tally['signArm 让路'] ?? 0) + 1; gaveWay.push(`${street}signArm`); continue; }
      const shift = [spot[0] - K.a[0], spot[1] - K.a[1]];
      finds.push(r1(spot[0]), r1(spot[1]), r1(tip[0] + shift[0]), r1(tip[1] + shift[1]), KIND.signArm, opts.n === 1 || opts.n === 3 ? opts.n : 0, opts.h ?? 5.6);
    } else if (what === 'pole') {
      // (B3 桃花坞大街 road re-sweep 11-07) A concrete utility pole (B67's) where the panorama has one, at the kerb (or
      // opts.at) on the point's side; the overhead lines run between the poles of one opts.run in list order; opts.n what
      // it carries (FindKind.PoleKit: 1 an orange and white reflective sleeve, 2 a transformer).
      const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0, undefined, opts.fixture != null);
      // (Off another road's carriageway where the compact map puts a lane's mouth at its kerb: along the kerb a half
      // metre at a time either way, up to 6 m; 马医科's poles by 庆元坊's arm, D5 spot-check 11-10.)
      // (Its own street's wider piece at a step counts too, as for the fixtures above: E3 西北街 49's pole stood in the
      // round end of the main road's widened joint by the belt head, r3.)
      const dToK = (q, x, y) => { let d = Infinity; for (let j = 0; j + 3 < q.p.length; j += 2) d = Math.min(d, closestOnSegment(x, y, ...q.p.slice(j, j + 4))[2]); return d; };
      const ownK = kept.filter((q) => !q.u && q.k <= 3 && keyOf(q) === street).map((q) => [q, dToK(q, ...K.a)]).sort((p, q) => p[1] - q[1])[0]?.[0];
      const stepsK = ownK ? kept.filter((q) => q !== ownK && !q.u && !q.b && q.k <= 3 && keyOf(q) === street && q.w > ownK.w + 0.5) : [];
      const onCarriage = (x, y) => kept.some((q) => !q.u && q.k <= 3 && keyOf(q) !== street && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 0.6))
        || stepsK.some((q) => dToK(q, x, y) < q.w / 2 + 0.3);
      // (And off every carriageway and the junctions' fill as the game draws it: 潘儒巷 北300's pole stood on a w6 lane's
      // T fill (153,739), 悬桥巷's on the fill where #83 became a lane (462,324), 新春巷 东-71's in 永定寺弄's carriageway the
      // compact map squeezed 3.9 m off (-342,-53), r9. First along the kerb, then back toward the houses too; with nowhere,
      // left out and logged, for the check to report.)
      const offAll = (x, y) => !onCarriage(x, y) && !soFar.onFillAt(x, y) && !onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]);
      if (!offAll(...K.a)) {
        const bx = K.a[0] - K.M.x, by = K.a[1] - K.M.y, bl = Math.hypot(bx, by) || 1, ox = bx / bl, oy = by / bl;
        let sp = null;
        for (const back of [0, 0.5, 1, 1.5]) {
          for (let d = 0; d <= 6 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
          if (sp) break;
        }
        // (Nowhere within 6 m: the nearest spot further along, up to 12 m, rather than none — the pole is in the panorama.
        // The compact map squeezes 新春巷's kerb at 永定寺弄 to 0.06–0.26 m for 12 real metres; the pole stands at the first
        // spot past it, outside the check's window (C6-新春巷 57, C6-新春巷-路面 8 in known-spots), r10 diag C 1b.)
        for (const back of [0, 0.5, 1, 1.5]) {
          if (sp) break;
          for (let d = 6.5; d <= 12 && !sp; d += 0.5) sp = [1, -1].map((sg) => [K.a[0] + K.M.ux * d * sg + ox * back, K.a[1] + K.M.uy * d * sg + oy * back]).find((pt) => offAll(...pt) && (!back || !solid.hits([[pt[0] - 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] - 0.15, pt[0] + 0.15, pt[1] + 0.15, pt[0] - 0.15, pt[1] + 0.15]], 0))) ?? null;
          if (sp) { R9.polesFar = (R9.polesFar ?? 0) + 1; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 6 m 内放不下，挪到最近处：${K.a.map(r1)} → ${sp.map(r1)}`); }
        }
        if (!sp) { R9.polesOff++; log(`[mini] 电线杆 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 压车行道或路口补底、挪不开，不放：${K.a.map(r1)}`); tally['pole 让路'] = (tally['pole 让路'] ?? 0) + 1; continue; }
        if (Math.hypot(sp[0] - K.a[0], sp[1] - K.a[1]) > 0.01) R9.polesMoved = (R9.polesMoved ?? 0) + 1;
        K.a = sp;
      }
      poles.push(r1(K.a[0]), r1(K.a[1]), Math.round(Math.atan2(K.M.uy, K.M.ux) * 1000) / 1000, opts.run ?? 900);
      if (opts.n) finds.push(r1(K.a[0]), r1(K.a[1]), r1(K.a[0] + K.M.ux * 0.5), r1(K.a[1] + K.M.uy * 0.5), KIND.poleKit, opts.n, 0);
      tally.pole = (tally.pole ?? 0) + 1;
    } else if (what === 'bikes') {
      // A bicycle or two leant at a door, square to the line (B3 桃花坞大街 #2 looking 78°).
      const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
      scape.vehicles.push(r1(a[0]), r1(a[1]), Math.round(face * 1000) / 1000, VEHICLE.BIKE, 2);
    } else if (what === 'mastLamp') {
      // (B3 fifth re-sweep) A tall lamp at the point (kerb by default), its heads turned to the street: a→b along it with
      // the street on the right, 1 m.
      const K = lineOn(street, p0, null, opts.at ?? 'kerb', opts.off ?? 0);
      const tx = K.M.x - K.a[0], ty = K.M.y - K.a[1], tl = Math.hypot(tx, ty) || 1, dx = -ty / tl, dy = tx / tl;
      const spot = placeFree(K.a[0], K.a[1], 0, [-0.45, 0.45, -0.45, 0.45], [-tx / tl, -ty / tl], K.M.ux, K.M.uy, street);
      if (!spot) { tally['mastLamp 让路'] = (tally['mastLamp 让路'] ?? 0) + 1; gaveWay.push(`${street}mastLamp`); continue; }
      finds.push(r1(spot[0]), r1(spot[1]), r1(spot[0] + dx), r1(spot[1] + dy), KIND.mastLamp, opts.n ?? 0, opts.h ?? 0);
    } else if (what === 'sheetRoof') {
      // (B3 fifth re-sweep) A corrugated asbestos roof over the shed nearest the point (a bare-brick one first): over its
      // whole footprint from its wall nearest the street, at its height.
      const [px, py] = warp(...p0);
      let best = null;
      for (const q of outBuildings) {
        if (q.gone || q.h > 4) continue;
        const [cx, cy] = ringCentre(q.p), d = Math.hypot(cx - px, cy - py) - (q.bk ? 3 : 0);
        if (d < 10 && (!best || d < best.d)) best = { q, d };
      }
      if (!best) { tally['sheetRoof 没有棚'] = (tally['sheetRoof 没有棚'] ?? 0) + 1; continue; }
      const P = signedArea(unflat(best.q.p)) > 0 ? unflat(best.q.p) : unflat(best.q.p).reverse();
      let edge = null;
      for (let k = 0; k < P.length; k++) {
        const [ax, ay] = P[k], [bx, by] = P[(k + 1) % P.length], d = Math.hypot((ax + bx) / 2 - M.x, (ay + by) / 2 - M.y);
        if (Math.hypot(bx - ax, by - ay) > 1.5 && (!edge || d < edge.d)) edge = { ax, ay, bx, by, d };
      }
      const L = Math.hypot(edge.bx - edge.ax, edge.by - edge.ay), nx = (edge.by - edge.ay) / L, ny = -(edge.bx - edge.ax) / L;
      const depth = Math.max(...P.map(([x, y]) => -((x - edge.ax) * nx + (y - edge.ay) * ny)));
      // (Its flat roof's parapet would stand through it: none, b.sr.)
      best.q.fl = 1;
      best.q.sr = 1;
      finds.push(...[edge.ax, edge.ay, edge.bx, edge.by].map(r1), KIND.sheetRoof, Math.round(depth * 10), r1(best.q.h + 0.05));
    } else if (what === 'moon') {
      // (B3 re-sweep) A garden's whitewashed wall with a moon gate (月洞门) in its middle: the two runs either side of a
      // 2.6 m opening, and the gate (gardenWalls.ts draws an opening this narrow as a moon gate).
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = 1.3;
      for (const [pa, pb] of openings(street, a, [mx - ux * half, my - uy * half])) gardenWalls.push([...pa, ...pb].map(r1));
      for (const [pa, pb] of openings(street, [mx + ux * half, my + uy * half], b)) gardenWalls.push([...pa, ...pb].map(r1));
      gardenGates.push(r1(mx), r1(my), Math.round(Math.atan2(uy, ux) * 1000) / 1000, 2.6, 0, 0);
      clearAlong(a, b, 1.5, true);
    } else if (what === 'hedge') {
      // (B3 re-sweep) A clipped hedge along the line: shrubs close together.
      // (Three at least, as frontage-check wants of a 绿篱 row, where the compact map squeezes it to a metre: 大井巷, D5.
      // None on a carriageway: a row squeezed into a junction reached across the lane there, 乔司空巷 and 大成坊.)
      const n = Math.max(2, Math.round(len / 0.9));
      for (let k = 0; k <= n; k++) {
        let x = a[0] + ux * len * k / n, y = a[1] + uy * len * k / n;
        const onRoad = (px, py) => [...fronts.near(px, py, 0)].some((sg) => closestOnSegment(px, py, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.3);
        // (A shrub on a carriageway steps off it, straight away from the road's line to 0.5 m past its edge, before it
        // is left out: 无名34 北8's 2.4 m at the bend where the lane turns north kept none, B152.)
        if (onRoad(x, y)) {
          const sg = [...fronts.near(x, y, 0)].find((g) => closestOnSegment(x, y, g.ax, g.ay, g.bx, g.by)[2] < g.r.w / 2 + 0.3);
          const [cx, cy, d] = closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by);
          const sl = Math.hypot(sg.bx - sg.ax, sg.by - sg.ay) || 1;
          const [dx, dy] = d > 0.05 ? [(x - cx) / d, (y - cy) / d] : [(sg.by - sg.ay) / sl, -(sg.bx - sg.ax) / sl];
          for (const side of d > 0.05 ? [1] : [1, -1]) {
            const q = [cx + side * dx * (sg.r.w / 2 + 0.8), cy + side * dy * (sg.r.w / 2 + 0.8)];
            if (!onRoad(...q)) { [x, y] = q; break; }
          }
        }
        // (Still on a carriageway — stepped off one road onto the other at a bend, 无名34 北8 where the lane turns north
        // (all four shrubs, R6) — it goes back from the street along the row's frame, half a metre at a time up to 4 m.)
        if (onRoad(x, y) && opts.row?.F) {
          const F = opts.row.F, [x0, y0] = F.at(0, 0), [x1, y1] = F.at(0, 1), ix = x1 - x0, iy = y1 - y0;
          for (let d = 0.5; d <= 4 + 1e-6; d += 0.5) if (!onRoad(x + ix * d, y + iy * d)) { x += ix * d; y += iy * d; soFar.hedgeBack++; break; }
        }
        if (process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.row?.r.line}`)) log(`[mini] ${street}:${opts.row.r.line} 绿篱 ${[x, y].map(r1)}${onRoad(x, y) ? ' 在车行道上，不种' : ''}`);
        if (onRoad(x, y)) continue;
        scape.trees.push(r1(x), r1(y), 0.75, TREE.SHRUB);
      }
    } else if (what === 'clearWillows') {
      // (B3 桃花坞大街 road re-sweep) No weeping willow within opts.n metres of the line: the canal's willows the map lines
      // its banks with show along 桃花坞大街, whose panoramas have none.
      const pad = opts.n ?? 20;
      for (let i = scape.trees.length - TREE_STRIDE; i >= 0; i -= TREE_STRIDE) if (scape.trees[i + 3] === TREE.WILLOW && closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, TREE_STRIDE);
    } else if (what === 'clearTrees') {
      // (B3 second re-sweep) No tree within opts.n metres of the line a→b: 桃坞桥's banks have camphors on granite, not
      // the willows the canal banks get.
      const pad = opts.n ?? 10;
      for (let i = scape.trees.length - 4; i >= 0; i -= 4) if (closestOnSegment(scape.trees[i], scape.trees[i + 1], a[0], a[1], b[0], b[1])[2] < pad) scape.trees.splice(i, 4);
    } else if (what === 'tree') {
      // (B3 re-sweep) A big camphor where it stands; opts.n its size in tenths.
      // (B3 third re-sweep) opts.sp another kind: 'ginkgo', 'meta' a dawn redwood (水杉).
      // (Not on a carriageway: a lane moved off a 现实表's first row may run where one stood, sweep-plan 第 5 步.)
      const onRoad = (x, y) => [...fronts.near(x, y, 0)].some((sg) => closestOnSegment(x, y, sg.ax, sg.ay, sg.bx, sg.by)[2] < sg.r.w / 2 + 0.6);
      let spot = onRoad(a[0], a[1]) ? null : a;
      // (A 现实表 row's tree: elsewhere along its row, or further back, before giving way — 北局's south corner, where its
      // middle falls on 邵磨针巷 once that street's pavement trees went by its 路面表, R65.)
      if (!spot && opts.row?.F?.w0) {
        const { F, u0: ru0, u1: ru1 } = opts.row;
        for (const f of [0.25, 0.75, 0.1, 0.9]) for (const dw of [0, 1.5, 3]) { const q = F.at(ru0 + (ru1 - ru0) * f, F.w0 - 0.4 + (opts.off ?? 0) + dw); if (!spot && !onRoad(q[0], q[1])) spot = q; }
      }
      if (!spot) { tally['tree 让路'] = (tally['tree 让路'] ?? 0) + 1; gaveWay.push(`${street}tree`); continue; }
      scape.trees.push(r1(spot[0]), r1(spot[1]), (opts.n ?? 12) / 10, { ginkgo: TREE.GINKGO, meta: TREE.METASEQUOIA }[opts.sp] ?? TREE.CAMPHOR);
    } else if (what === 'parked') {
      // (B3 桃花坞大街 road re-sweep) Cars parked nose to tail along the kerb in the bays, 5.4 m apart (2022-09 #8, #12).
      const n = Math.max(1, Math.floor(len / 5.4) + 1);
      for (let k = 0; k < n; k++) {
        const hsh = hash01(Math.round(a[0] * 7 + k * 13));
        scape.vehicles.push(r1(a[0] + ux * 5.4 * k), r1(a[1] + uy * 5.4 * k), Math.round((Math.atan2(uy, ux) + (hsh < 0.5 ? Math.PI : 0)) * 1000) / 1000, VEHICLE.CAR, Math.floor(hsh * 8));
      }
    } else if (what === 'ebikes' || what === 'cars') {
      // (B3 re-sweep) Parked side by side square to the line, noses away from the street: e-bikes 0.8 m apart, cars 2.6.
      const step = what === 'cars' ? 2.6 : 0.8, n = Math.max(1, Math.floor(len / step) + 1);
      const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(-ux * fs, uy * fs);
      for (let k = 0; k < n; k++) {
        const hsh = hash01(Math.round(a[0] * 7 + k * 13));
        scape.vehicles.push(r1(a[0] + ux * step * k), r1(a[1] + uy * step * k), Math.round((face + (hsh - 0.5) * 0.12) * 1000) / 1000, what === 'cars' ? VEHICLE.CAR : VEHICLE.EBIKE, Math.floor(hsh * 8));
      }
    } else if (what in KIND) {
      if (what === 'stall') {
        // Stalls of 2.6 m with a metre between, each built out toward the street from the line (its trestles 1.1 m,
        // the stool 0.6 more, the crates 0.9 m past its end), set back from the line as far as 1.5 m to keep it
        // whole off the carriageway, or left out (B118: 新春巷's reached into the 4 m lane).
        const sx = uy, sy = -ux;
        for (let s = 0; s + 2.6 <= len + 0.01; s += 3.6) {
          let put = null;
          for (let d = 0; d <= 1.5 + 1e-6 && !put; d += 0.1) {
            const p0 = [a[0] + ux * s - sx * d, a[1] + uy * s - sy * d], p1 = [p0[0] + ux * 2.6, p0[1] + uy * 2.6];
            const ring = [p0[0] - ux * 0.2, p0[1] - uy * 0.2, p1[0] + ux * 0.9, p1[1] + uy * 0.9, p1[0] + ux * 0.9 + sx * 1.7, p1[1] + uy * 0.9 + sy * 1.7, p0[0] - ux * 0.2 + sx * 1.7, p0[1] - uy * 0.2 + sy * 1.7];
            if (fits(ring, street)) put = [p0, p1];
          }
          if (!put) { tally['stall 让路'] = (tally['stall 让路'] ?? 0) + 1; gaveWay.push(`${street}stall`); continue; }
          finds.push(...[...put[0], ...put[1]].map(r1), KIND.stall, finds.length / FIND_STRIDE % 8, 0);
        }
        clearAlong(a, b, 2.5, false);
      } else if (what === 'ad' || what === 'banner' || what === 'archway' || what === 'wallart' || what === 'cases' || what === 'gantry' || what === 'wallBits') {
        // What hangs on a wall goes onto the nearest house front behind the line, a few cm proud of it (B116: at the
        // pavement's back they stood inside the houses or out in the open).
        let [pa, pb] = [a, b];
        if (what !== 'archway' && what !== 'gantry') {
          const shift = toWall(a, b, ux, uy), nx = -uy, ny = ux;
          if (shift !== null) { pa = [a[0] + nx * shift, a[1] + ny * shift]; pb = [b[0] + nx * shift, b[1] + ny * shift]; }
          // No wall behind it: an advert or a banner stands on posts of its own (a negative h), a painting or a case is left out.
          else if (what === 'wallart' || what === 'cases' || what === 'wallBits') { tally[`${what} 没有墙`] = (tally[`${what} 没有墙`] ?? 0) + 1; continue; }
        }
        const standing = what !== 'archway' && what !== 'gantry' && pa === a;
        finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, standing ? -(opts.h || 2) : opts.h ?? 0);
        if (what === 'archway') clearAlong(a, b, 3, true);
      } else {
        // (Runs on the ground open where another road crosses: 察院场北's lot lane off 人民路, B115.)
        // (opts.across: right across a road shut behind it, not cut where it crosses: 阊门西街's mouth, B3 桃花坞大街 second
        // road re-sweep.)
        // (A run put down by hand before the street had a 现实表 gives way at the table's lane mouths and junctions,
        // MOUTH_YARDS: 桃花桥路's two low walls of the first sweep ran across 西40's and 西50's mouths, which
        // frontage-check's 「口子被墙封住」 found, 11-11. Not a table row's own: see openings.)
        const own = opts.row ? rowMouths(street, opts.row) : null;
        let runs = opts.across ? [[a, b]] : openings(street, a, b, !!opts.row, !opts.row && (what === 'lowwall' || what === 'hoard'), false, own);
        if (!runs.length && useAlt()) runs = openings(street, a, b, !!opts.row, false, false, own);
        // (A table row's low wall on the kerb line where its own street's carriageway, bending, takes every sample — 包衙前
        // 北8, 1.87 m set 2.53 m off the middle line of a 4.5 m lane at its bend, r11 diag B: stepped back from the street
        // a quarter metre at a time, up to 1 m, clear of houses.)
        let wa = a, wb = b;
        if (!runs.length && opts.row && what === 'lowwall' && !opts.across) {
          const toStreet = (M.x - a[0]) * -uy + (M.y - a[1]) * ux, sx = toStreet < 0 ? -uy : uy, sy = toStreet < 0 ? ux : -ux;
          for (let d = 0.25; d <= 1 + 1e-6 && !runs.length; d += 0.25) {
            const a2 = [a[0] + sx * d, a[1] + sy * d], b2 = [b[0] + sx * d, b[1] + sy * d];
            const got = openings(street, a2, b2, true, false, false, own);
            if (got.length && !onBuilding([...a2, ...b2, b2[0] + sx * 0.3, b2[1] + sy * 0.3, a2[0] + sx * 0.3, a2[1] + sy * 0.3])) { runs = got; wa = a2; wb = b2; tally['矮墙 往里挪'] = (tally['矮墙 往里挪'] ?? 0) + 1; log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行矮墙往里挪 ${d} m`); }
          }
        }
        // (Off the junctions' fill, R68: a run reaching onto it is cut back to where it shows no asphalt.)
        let pieces = runs.flatMap(([pa0, pb0]) => opts.across ? [[pa0, pb0]] : offFill(pa0, pb0));
        // (A 现实表 fixture row's booth with nothing left of it at its place — a corner's kerb within a metre of the cross
        // street, or on the junction's fill — slides along its street up to 4 m, whole, frontage-check looking 6 m either
        // way: the 交警 booths at 人民路 × 干将路 and the gate booths at lane mouths were never put down, B148.)
        if (!pieces.length && opts.fixture != null && len >= 0.5) {
          for (let d = 0.5; d <= 4 + 1e-6 && !pieces.length; d += 0.5) for (const sg of [1, -1]) {
            const a2 = [a[0] + ux * d * sg, a[1] + uy * d * sg], b2 = [b[0] + ux * d * sg, b[1] + uy * d * sg];
            const got = openings(street, a2, b2).flatMap(([p, q]) => offFill(p, q)).filter(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.8 * len);
            if (got.length) { pieces = got; tally[`${what} 顺街挪开`] = (tally[`${what} 顺街挪开`] ?? 0) + 1; break; }
          }
          if (!pieces.length) {
            const why = [];
            for (let t = 0; t <= len + 1e-6; t += 0.5) { const x = a[0] + ux * Math.min(t, len), y = a[1] + uy * Math.min(t, len); why.push(onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15]) ? 'c' : onFill(x, y) ? 'f' : (kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)) ? nameOf(kept.find((q) => keyOf(q) !== street && !q.u && !q.b && q.k <= 3 && unflat(q.p).some((pt, i, P) => i + 1 < P.length && closestOnSegment(x, y, ...pt, ...P[i + 1])[2] < q.w / 2 + 1)).n) || '无名' : '.')); }
            log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
          }
        }
        // (A table row's low wall stops at a scenic gate's ground: 狮子林's gate wall on 园林路 is the gate's own, the
        // row's 5 m wall carries it on either side, B152. The stretch the gate's wall stands in is kept as a record the
        // game does not draw (n 2), the row's wall there being the gate's.)
        const gateOwn = [];
        if (what === 'lowwall' && opts.row) pieces = pieces.flatMap(([pa, pb]) => {
          const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), n = Math.max(1, Math.ceil(L / 0.25)), out = [];
          const at = (t) => [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
          let s = 0, was = !scenicGround.get(...at(0));
          for (let k = 1; k <= n + 1; k++) {
            const free = k <= n ? !scenicGround.get(...at(k / n)) : !was;
            if (free === was) continue;
            const e = Math.min(1, k / n);
            if ((e - s) * L >= 0.3) (was ? out : gateOwn).push([at(s), at(e)]);
            s = e; was = free;
          }
          return out;
        });
        // (Table walls too, by their row: 包衙前 8's low wall went in openings, r10 diag C 三.)
        if ((opts.fixture ?? opts.row?.r.line) != null && process.env.FRONTAGE_DEBUG?.split(',').includes(`${street}:${opts.fixture ?? opts.row?.r.line}`)) log(`[mini] ${street}:${opts.fixture ?? opts.row?.r.line} ${what} a ${wa.map(r1)} b ${wb.map(r1)} runs ${JSON.stringify(runs.map((q) => q.flat().map(r1)))} pieces ${JSON.stringify(pieces.map((q) => q.flat().map(r1)))}`);
        for (const [pa, pb] of gateOwn) finds.push(...[...pa, ...pb].map(r1), KIND[what], 2, opts.h ?? 0);
        for (const [pa, pb] of pieces) finds.push(...[...pa, ...pb].map(r1), KIND[what], opts.n ?? 0, opts.h ?? 0);
        // (A door hood goes on the yard wall it is listed with, and a parked loader stands before one: neither takes
        // the walls away, B3 fourth re-sweep.)
        clearAlong(wa, wb, 1.5, what !== 'doorHood' && what !== 'loader' && what !== 'rubble' && what !== 'tarpTable');
      }
    } else if (what in FIX) {
      const [kind, step] = FIX[what];
      // Away from the street, on the side the line is on.
      const side = (a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux < 0 ? -1 : 1, out = [-M.uy * side, M.ux * side];
      if (!step || len < 0.1) {
        // One, facing the street (or, `face: 'along'`, along it: a chevron on a median's nose). A bike
        // dock runs along the kerb (found with its frame's +x away from the street, then turned round below).
        const face = what === 'dock' ? Math.atan2(-out[0], out[1])
          : opts.face === 'along' ? Math.atan2(M.uy, M.ux) + (opts.flip ? Math.PI : 0) : Math.atan2(M.y - a[1], M.x - a[0]);
        const foot = kind === 25 ? dockFoot(opts.n ?? 0) : FOOT[kind];
        // (A dock on a pavement too narrow to leave 0.6 m beside it, as on 因果巷's 1.2 m, goes just behind the
        // pavement where nothing stands there, the pavement kept clear: B118.)
        const room = M.reach - M.half - 0.1 - 0.3 - (foot[1] - foot[0]);
        const back = kind === 25 && room < 0.6 ? M.reach - M.half - 0.05 : null;
        const pick = () => (back !== null ? placeFree(a[0] + out[0] * back, a[1] + out[1] * back, face, foot, out, M.ux, M.uy, street, 0.6, 12, true) : null)
          ?? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street, 1.5, 6, false, opts.fixture != null ? M : null)
          ?? (useAlt() ? placeFree(a[0], a[1], face, foot, out, M.ux, M.uy, street) : null);
        fitStrict = opts.fixture != null;
        let spot = pick();
        if (!spot && fitStrict) { fitStrict = false; spot = pick(); if (spot) strictFallbacks.push(`${street}:${opts.fixture}${what}(${spot.map(r1)})`); }
        fitStrict = false;
        if (!spot) { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}`); if (opts.fixture != null) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 放不下：${a.map(r1)}`); continue; }
        if (opts.fixture != null && Math.hypot(spot[0] - a[0], spot[1] - a[1]) > 3) log(`[mini] 现实表 ${street} 第 ${opts.fixture} 行 ${what} 挪了 ${r1(Math.hypot(spot[0] - a[0], spot[1] - a[1]))} m：${a.map(r1)} → ${spot.map(r1)}（路中 ${r1(M.x)},${r1(M.y)}）`);
        // (Two docks never one on another: a dock whose spot overlaps one already put on its street joins it, one dock with
        // both rows' locks, moved to between the rows' points where it fits there — 景德路 北-955 and 北-938's stood
        // 0.3 m apart, the second shifted 10 m onto the first, and the check found none for row 51, r9. Only when the
        // joined dock stands within 6.5 m along the street of every row it holds (the check looks 8 m): 因果巷 北26 joined
        // a dock 9.4 m off and the check lost it, r9 gen 2; a limit of 2 m between the rows' points kept 景德路's two
        // apart, r9 gen 3. r10 diag C 二.)
        if (kind === 25) {
          const ring = ringOf(spot[0], spot[1], face, foot);
          let hit = docksPut.find((d) => d.street === street && ringsOverlap(unflat(d.ring), unflat(ring)));
          if (hit) {
            const a0s = [...hit.a0s, [...a]], n2 = hit.n + (opts.n ?? 0), foot2 = dockFoot(n2);
            const mid = [a0s.reduce((t, q) => t + q[0], 0) / a0s.length, a0s.reduce((t, q) => t + q[1], 0) / a0s.length];
            const sp2 = placeFree(mid[0], mid[1], face, foot2, out, M.ux, M.uy, street, 1.5, 6, false) ?? hit.spot;
            const along = (q) => Math.abs((sp2[0] - q[0]) * M.ux + (sp2[1] - q[1]) * M.uy);
            if (a0s.some((q) => along(q) > 6.5)) {
              log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠着，并了离某一行原点超过 6.5 m：不并，各放各的`);
              hit = null;
            } else {
              const turned = face + Math.PI, i = hit.at;
              estateFix[i] = r1(sp2[0] + out[0] * 0.55); estateFix[i + 1] = r1(sp2[1] + out[1] * 0.55);
              estateFix[i + 2] = Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000; estateFix[i + 4] = n2;
              Object.assign(hit, { n: n2, spot: sp2, ring: ringOf(sp2[0], sp2[1], face, foot2), a0s });
              R9.docksMerged++;
              log(`[mini] 自行车桩 ${street}${opts.fixture != null ? ` 第 ${opts.fixture} 行` : ''} 和同街已放的叠在一起，并成一座：(${sp2.map(r1)}) n ${n2}`);
              continue;
            }
          }
          docksPut.push({ street, a0s: [[...a]], spot, ring, n: opts.n ?? 0, at: estateFix.length });
        }
        a[0] = spot[0]; a[1] = spot[1];
        // A dock the other way about over the same ground: the rail and kiosk at the back, the bikes' front wheels
        // in the locks and their backs to the street (因果巷 2019, B118).
        if (kind === 25) { a[0] += out[0] * 0.55; a[1] += out[1] * 0.55; }
        const turned = kind === 25 ? face + Math.PI : face;
        estateFix.push(r1(a[0]), r1(a[1]), Math.round(Math.atan2(Math.sin(turned), Math.cos(turned)) * 1000) / 1000, kind, kind === 9 ? (Math.round(a[0] + a[1]) & 7) : opts.n ?? 0);
        if (what === 'tallLamp') tableLampAt.add(`${r1(a[0])},${r1(a[1])}`);
        clearAlong(a, [a[0] + 0.01, a[1]], kind === 25 ? 4.5 : 1.5, false);
      } else {
        const n = Math.max(1, Math.floor(len / step) + 1);
        // (All face the street, so the barriers' panels run along the line: B118, turned along it they stood across
        // the pavement, 公园路's crowd barriers out into the road; each kept whole off the carriageway, a little
        // further back if it must, else left out.)
        // (Square to their own line, toward the street: on a short bent lane the nearest point of it can be off to the side.)
        const fs = (M.x - a[0]) * -uy + (M.y - a[1]) * ux < 0 ? -1 : 1, face = Math.atan2(ux * fs, -uy * fs);
        // (A run's pieces by the strict reading of the junctions' fill too, as the single fixtures: 西北街's stone balls at
        // its 无名21 corner stood on the fill with the loose one, which takes a way's joint for pavement, (-240,737) r9; one
        // with no strict spot is left out, logged — unless none of the run has one: then the whole run as before, so no
        // row loses its thing; the strict reading takes a mouth's whole corner for fill, and 49 pieces of 16 runs went
        // with it in the first r9 generation, 人民路's eight posts across a mouth among them.)
        const at = (k) => [a[0] + ux * step * k, a[1] + uy * step * k];
        fitStrict = true;
        let spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2)));
        fitStrict = false;
        if (!spots.some(Boolean)) { R9.runsLoose++; spots = Array.from({ length: n }, (_, k) => placeFree(...at(k), face, FOOT[kind], out, ux, uy, street, 1.0, Math.min(1, step / 2))); }
        // (Pieces left out by where they come down, RUN_SKIPS: 西北街's last stone ball at (-240.1,737.3), red7 批五. The strict
        // reading has pavement there, but pavements.ts takes that station of #5's north pavement away — it falls in the
        // round start of #1207, the same street wider — and the ball stood on the junction's fill. Two near readings of the
        // runtime's in the strict one moved 56 and 21 fixtures over the town, so this one ball only; the corner is fill.)
        const skipped = new Set();
        for (let k = 0; k < n; k++) {
          const sp = spots[k];
          if (sp && RUN_SKIPS.some(([s, w, x, y]) => s === street && w === what && Math.hypot(r1(sp[0]) - x, r1(sp[1]) - y) < 0.3)) {
            skipped.add(k); R9.runSkips = (R9.runSkips ?? 0) + 1;
            log(`[mini] 成排 ${street} ${what} 第 ${k + 1} 个按坐标不放（RUN_SKIPS）：${sp.map(r1)}`);
          }
        }
        for (let k = 0; k < n; k++) {
          if (skipped.has(k)) continue;
          const spot = spots[k];
          if (!spot && spots.some(Boolean)) { R9.ballsDropped++; log(`[mini] 成排 ${street} ${what} 第 ${k + 1} 个压路口补底或车行道，不放：${at(k).map(r1)}`); }
          if (spot) {
            estateFix.push(r1(spot[0]), r1(spot[1]), Math.round(face * 1000) / 1000, kind, opts.n ?? k);
            // (A timber planter box holds a clipped shrub standing well out of its 0.8 m sides, B127: at 0.9 it hid inside.)
            if (what === 'woodBoxes') scape.trees.push(r1(spot[0]), r1(spot[1]), 1.4, TREE.SHRUB);
          } else { tally[`${what} 让路`] = (tally[`${what} 让路`] ?? 0) + 1; gaveWay.push(`${street}${what}#${k}`); }
        }
        fitStrict = false;
      }
    } else if (what === 'wall') {
      // (A 现实表 row's garden wall keeps off the yards of mouths along its own line only — those whose street runs
      // within 30° of it, as frontage-check's 「口子被墙封住」 counts a wall only along the mouth: a cross lane's junction
      // yard at its end lay over 马医科 南25's whole row and left it no wall, B148.)
      const yards = opts.row ? [...MOUTH_YARDS].filter((pl) => { const F = MOUTH_YARD_FRAME.get(pl); if (!F) return true; const p0 = F.at(0, F.w0), p1 = F.at(1, F.w0), fx = p1[0] - p0[0], fy = p1[1] - p0[1]; return Math.abs(fx * uy - fy * ux) / (Math.hypot(fx, fy) || 1) < Math.sin(Math.PI / 6); }).map((pl) => unflat(pl.p)) : true;
      const runs = openings(street, a, b, !!opts.row, yards);
      if (opts.row && !runs.length) {
        // (What is in the way, every half metre: c the carriageway, y a lane mouth's yard, or the street whose pavement.)
        const why = [];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0; t <= len + 1e-6; t += 0.5) {
          const f = Math.min(t, len) / (len || 1), x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
          if (onCarriageway([x - 0.15, y - 0.15, x + 0.15, y - 0.15, x + 0.15, y + 0.15, x - 0.15, y + 0.15])) { why.push('c'); continue; }
          if ((Array.isArray(yards) ? yards : mouthRings).some((R) => pointInRing([x, y], R))) { why.push('y'); continue; }
          const o = kept.find((r) => keyOf(r) !== street && !r.u && !r.b && r.k <= 3 && (() => { for (let j = 0; j + 3 < r.p.length; j += 2) if (closestOnSegment(x, y, ...r.p.slice(j, j + 4))[2] < r.w / 2 + Math.max(0.3, frontOf(r) - 0.1)) return true; return false; })());
          why.push(o ? nameOf(o.n) || '无名' : '.');
        }
        log(`[mini] 现实表 ${street} 第 ${opts.row.r.line} 行漏窗墙放不下：${JSON.stringify([a, b].map((q) => q.map(r1)))} ${why.join(' ')}`);
      }
      for (const [pa, pb] of runs) gardenWalls.push([...pa, ...pb].map(r1));
      clearAlong(a, b, 1.5, true);
    } else if (what === 'yardwall') {
      // (B3 third re-sweep) A whitewashed wall 2.5 m high under grey tiles with no lattice windows, in pieces under 6 m
      // so none has a door (大营弄's south side, 全景 2022-09 #1–3); opts.n 1 bare grey cement; opts.fans: fans painted
      // along its street face, opts.fans - 1 the first picture, opts.h their foot.
      clearAlong(a, b, 1.5, true);
      for (const [pa, pb] of openings(street, a, b)) {
        const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.ceil(L1 / 5.5));
        for (let i = 0; i < k; i++) {
          if (opts.n === 1) yardCement.push(yardWalls.length / 4);
          yardWalls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1));
        }
        if (opts.fans) finds.push(...[...pa, ...pb].map(r1), 16, opts.fans - 1, opts.h ?? 0);
        // (B3 fourth re-sweep) opts.hoods: a door under a little tiled hood (门罩) in the middle of each run of 2.4 m or
        // more, on the wall's own line, every other one red (前新街 2017-05 #2).
        if (opts.hoods && L1 >= 2.4) {
          const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2, dx = (pb[0] - pa[0]) / L1, dy = (pb[1] - pa[1]) / L1;
          finds.push(...[mx - dx * 0.9, my - dy * 0.9, mx + dx * 0.9, my + dy * 0.9].map(r1), KIND.doorHood, (tally.doorHood = (tally.doorHood ?? 0) + 1) % 2, 0);
        }
      }
    } else if (what === 'grass') {
      // (B3 third re-sweep) A strip of grass along the line, opts.n metres deep away from the street (韩衙庄's north side
      // before its wall, 2014-05 #2; 廖家巷's lawn behind the mesh fence, 2022-01 #2).
      const d = opts.n ?? 2, ax2 = -uy * d, ay2 = ux * d;
      const ring = [a[0], a[1], b[0], b[1], b[0] + ax2, b[1] + ay2, a[0] + ax2, a[1] + ay2].map(r1);
      addGreen({ p: signedArea(unflat(ring)) > 0 ? ring : unflat(ring).reverse().flat(), k: 0 });
    } else if (what === 'ywall' || what === 'wwall' || what === 'gwall') {
      // A temple's yellow wall under dark tiles (城隍庙's back lanes, C5, B116), or a 3.8 m whitewashed one round a
      // cleared lot (新春巷, C6, B117): street wall pieces in WALL_COLOR.
      for (const [pa, pb] of openings(street, a, b)) {
        const L1 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(1, Math.round(L1 / 2));
        for (let i = 0; i < k; i++) frontage.walls.push(...[pa[0] + (pb[0] - pa[0]) * i / k, pa[1] + (pb[1] - pa[1]) * i / k, pa[0] + (pb[0] - pa[0]) * (i + 1) / k, pa[1] + (pb[1] - pa[1]) * (i + 1) / k].map(r1), what === 'wwall' ? WALL_COLOR.white : what === 'gwall' ? WALL_COLOR.grey : WALL_COLOR.yellow);
      }
      clearAlong(a, b, 1.2, false);
    } else if (what === 'site') {
      // Scaffolding and a green net up a walk-up's front being done up (白塔西路 2019, B69's kind): the wall a→b, street to the right.
      // (On the house front behind the line, the hoarding out over the pavement short of the kerb.)
      const shift = toWall(a, b, ux, uy);
      if (shift === null) { tally['site 没有墙'] = (tally['site 没有墙'] ?? 0) + 1; continue; }
      const nx = -uy, ny = ux, room = (M.reach - M.half) + shift - 0.4;
      if (room < 0.9) { tally['site 太窄'] = (tally['site 太窄'] ?? 0) + 1; continue; }
      sites.push(...[a[0] + nx * shift, a[1] + ny * shift, b[0] + nx * shift, b[1] + ny * shift].map(r1), opts.h ?? 15, Math.round(Math.min(2.2, room) * 10) / 10, 0);
    } else if (what === 'pot') {
      scape.trees.push(r1(a[0]), r1(a[1]), 1, TREE.POT);
    } else if (what === 'rock') {
      rockeries.push(r1(a[0]), r1(a[1]), 1.5, 2.6, 733);
    } else if (what in CAR) {
      // Nose with the traffic on its side of the street (the kerb on its right): along the street, turned to suit.
      const side = Math.sign((a[0] - M.x) * -M.uy + (a[1] - M.y) * M.ux) || 1;
      const ang = Math.atan2(M.uy * -side, M.ux * -side);
      dutyCars.push(r1(a[0]), r1(a[1]), Math.round(ang * 1000) / 1000, CAR[what]);
      clearAlong(a, [a[0] + 0.01, a[1]], what === 'truck' || what === 'van' ? 4 : 7, false);
    }
    tally[what] = (tally[what] ?? 0) + 1;
  }
  log(`[mini] 扫街补的街头元素 (B115): ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join('，')}`);
  log(`[mini] 扫街补的街头元素让路的 (B118): ${gaveWay.join(' ')}`);
  log(`[mini] 现实表设施找不到两边留 0.6 m 的地方、照旧摆的 (B156 r8): ${roomFallbacks}`);
  log(`[mini] 现实表设施照严的路口补底读法放不下、照旧读法摆的 (B156 r8): ${strictFallbacks.length} ${strictFallbacks.join(' ')}`);

  // Trees in the yards: open ground well clear of houses, walls, streets and water.
  const busy = new Raster(gridBounds, 1);
  for (const ring of fixRings) busy.fill([ring], 1, 1);
  for (const b of outBuildings) busy.fill([b.p], 1, 1.2);
  for (const [cx, cy, ang, hl, hw] of outHouses) busy.fill([boxRing(cx, cy, ang, hl, hw)], 1, 1.2);
  for (const r of kept) busy.strokeLine(r.p, r.w / 2 + 1.5);
  for (const w of waterPolys) busy.fill([w.p, ...(w.hl ?? [])], 1, 1.5);
  for (const g of green) busy.fill([g.p, ...(g.hl ?? [])], 1, 0.5);
  for (const pz of plazas) busy.fill([pz.p, ...(pz.hl ?? [])], 1, 0.5);
  for (const w of gardenWalls) busy.strokeLine(w, 2);
  for (let i = 0; i + 3 < yardWalls.length; i += 4) busy.strokeLine(yardWalls.slice(i, i + 4), 1.2);
  for (let i = 0; i + 3 < street.trees.length; i += TREE_STRIDE) { const [x, y] = [street.trees[i], street.trees[i + 1]]; busy.strokeLine([x, y, x, y], 2.5); }
  for (const ring of civicSites) busy.fill([ring], 1, 0.5);
  const YARD_TREES = [TREE.CAMPHOR, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.MAPLE, TREE.PLANE];
  const ESTATE_TREES = [TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.OSMANTHUS, TREE.CAMPHOR, TREE.GINKGO, TREE.OSMANTHUS, TREE.CAMPHOR];
  let tseed = 0;
  for (let gx = bounds.minX + 3; gx < bounds.maxX; gx += 6)
    for (let gy = bounds.minY + 3; gy < bounds.maxY; gy += 6) {
      tseed++;
      const x = gx + (hash01(tseed * 7 + 1) - 0.5) * 3, y = gy + (hash01(tseed * 7 + 2) - 0.5) * 3;
      if (hash01(tseed * 7 + 3) > 0.6 || !inTownNew(x, y)) continue;
      let free = true;
      for (const [dx, dy] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (busy.get(x + dx, y + dy)) { free = false; break; }
      if (!free) continue;
      // In the estates (老新村) mostly osmanthus, the town's flower, as in any 小区 (art-style「银杏、桂花」, G7).
      const pool = estateGround.get(x, y) ? ESTATE_TREES : YARD_TREES;
      const kind = pool[Math.floor(hash01(tseed * 7 + 4) * pool.length)];
      street.trees.push(r1(x), r1(y), Math.round((0.6 + hash01(tseed * 7 + 5) * 0.35) * 100) / 100, kind);
      busy.strokeLine([x, y, x, y], 3);
      soFar.yardTrees++;
    }
  log(`[mini] courtyard walls: ${yardWalls.length / 4} runs (${Math.round((() => { let s = 0; for (let i = 0; i + 3 < yardWalls.length; i += 4) s += Math.hypot(yardWalls[i + 2] - yardWalls[i], yardWalls[i + 3] - yardWalls[i + 1]); return s; })())} m); ${soFar.yardTrees} trees in the yards`);

  return { };
}
