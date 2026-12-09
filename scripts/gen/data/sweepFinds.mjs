// Lists of sweepFinds.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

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
export const KERB_RAIL_OFF = -0.5;

export const SWEEP_FINDS = [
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
  // (B245 第二批) 宫巷南段's east kerb bays full of cars nose to tail from 干将路 up to 莲目巷 (street_2019_south_h349,
  // _lianmu_h169): in the 路面表's bays (东 -196..-118), not out in the one lane.
  ['parked', '宫巷', [235, -188], [223.4, -125], { at: 'road', off: 0.35 }],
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
