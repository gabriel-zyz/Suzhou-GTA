// Lists of fillGaps.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

// ----- 补空当 (ISSUES B119) -----
// Frontage the panoramas and the satellite show built up to the pavement that came out empty in the cells swept so
// far (no house fitted there, or a block was left out): [street (null: the nearest), real point on the empty
// frontage, kinds]. Blocks along that side of the street, 25 m either way of the point, wherever one fits clear of
// the streets, the houses, the walls and the lawns (scripts: the empty-frontage scan, ISSUES B119).
export const GAP_FILLS = [
  // C4: 曹家巷 old two-storey houses (#8), 东中市's south side shops and a walk-up (#3), 王天井巷 a white three-storey
  // block by the school's wall (#11).
  ['曹家巷', [-952, 636], ['oldrow']],
  ['东中市', [-923, 775], ['oldrow', 'walkup']],
  ['河沿下塘', [-658, 465], ['walkup', 'oldrow']],
  // C5: 西百花巷 old houses and a walk-up behind a lattice-windowed wall (#3), 斑竹巷's corner shop (#2), 景德路 a
  // four-storey block (#3).
  ['西百花巷', [-1052, 230], ['oldrow', 'walkup']],
  ['斑竹巷', [-640, 106], ['oldrow']],
  ['景德路', [-896, 88], ['walkup', 'store']],
  // C6: 养育巷's west side, a row of two-storey shops behind the parking strip (#4).
  ['养育巷', [-841, -167], ['shop']],
  // D4: 皮市街 four-storey shops (圆通, #7), 人民路's low shops under the trees (#8), 白塔西路's south side (#7).
  ['皮市街', [-15, 663], ['walkup', 'store']],
  ['人民路', [-408, 670], ['shop']],
  ['白塔西路', [-243, 911], ['oldrow']],
  // D6: the lane by 庆元坊, a four-storey block with garages (庆元坊 #3).
  [null, [-386, -258], ['walkup']],
  // E4: 雅园里 walk-ups (史家巷 #12), the lane off 旧学前 (#5), 临顿路's two-storey 仿古 shops (#4).
  ['雅园里', [157, 722], ['walkup']],
  [null, [237, 486], ['walkup', 'shop']],
  ['临顿路', [382, 822], ['arcade']],
  // E5: 珍珠弄 old four-storey blocks (#3), 第一天门's mall building (#1).
  ['珍珠弄', [237, 106], ['walkup', 'oldrow']],
  ['第一天门', [126, 5], ['store']],
  // E6: 前根子巷 at 五卅路 (五卅路 #1). F5: 临顿路's three-storey 仿古 shops (#3).
  ['前根子巷', [126, -334], ['walkup', 'shop']],
  ['临顿路', [530, 128], ['fanggu']],
  // Left after the first pass (the scan again): 王天井巷's two-storey shops (#4, 2022-09); 皮市街's four-storey shops
  // (#6); 祥符寺巷 where 詹氏花园's lawn was (#2); 大井巷's vivo block (#1); 调丰巷 (宫巷 #4); 临顿路's two-storey
  // 仿古 row (#7) and a three-storey block (#11), where its profiled row came out shifted; 嘉馀坊's south side, dark
  // timber 仿古 shops between the street and 怡园 all the way (#3, 2020-03).
  ['王天井巷', [-687, 695], ['oldrow', 'shop']],
  ['皮市街', [-26, 765], ['walkup', 'store']],
  ['祥符寺巷', [-32, 782], ['oldrow']],
  ['大井巷', [-220, -64], ['store', 'shop']],
  ['调丰巷', [141, -113], ['walkup']],
  ['调丰巷', [175, -108], ['walkup']],
  ['临顿路', [402, 705], ['arcade']],
  ['临顿路', [450, 529], ['walkup']],
  ['嘉馀坊', [-312, -149], ['loft']],
  ['嘉馀坊', [-349, -154], ['loft']],
  ['嘉馀坊', [-385, -159], ['loft']],
  // F6 (B120): 定慧寺巷's south side west of the garden, two-storey white 仿古 houses with lattice balconies over shops
  // (#5). (凤凰街's west side opposite it, shops under the camphors, #7, has no room: 甫桥下塘 runs 20 m behind.)
  ['定慧寺巷', [825, -356], ['arcade']],
  // E3 (B123): 谢衙前 #5, a shabby two-storey shop row on the south (福恒便利店) and one-storey whitewashed houses on the
  // north; 前庙巷 #3, one-storey shops under tiles by the walk-ups.
  ['谢衙前', [42, 1097], ['oldrow']],
  ['谢衙前', [46, 1118], ['oldhouse']],
  [null, [-22, 1256], ['oldrow']],
  // F3 (B128, the empty-frontage scan): the alley north from 东潘儒巷, white walls and one-storey houses with round
  // windows both sides (无名巷 #12); the alley by 后芳弄, a four-storey walk-up on the west and old walls on the east
  // (无名巷 #10); 狮林苑's south lane behind 白塔东路's walk-ups; 后芳弄's south side (#1); 白塔东路's south side by
  // 金刀桥巷 (#11) and across from the hotel (#5, one-storey old shops).
  [null, [603, 1450], ['oldhouse']],
  [null, [614, 1450], ['oldhouse']],
  [null, [654, 1379], ['oldrow']],
  [null, [666, 1379], ['oldhouse']],
  [null, [590, 1068], ['oldrow']],
  ['后芳弄', [640, 1336], ['oldrow']],
  ['白塔东路', [600, 1023], ['oldrow']],
  ['白塔东路', [850, 1076], ['oldrow']],
  // B3 (B132): 廖家巷's west side by 中街路, old white houses (2022-09 桃花坞大街 #10); 桃花桥路's east side by 韩衙庄, the
  // three-storey new 苏式 block of shops (#7); 桃花坞大街's south corner at 中街路, a two-storey white house with lattice
  // windows (#10). (B3 third re-sweep: the 廖家巷 ones one-storey and whitewashed, low behind the hoarding at the
  // corner, 桃花坞大街 2022-09 #11, not the dark timber house it was; the one south of 大营弄 is QUARTERS' now.)
  // (B3 fifth re-sweep, 桃花坞大街 2022-09 #11 looking 350°: behind the forecourt two-storey houses of clean white
  // under grey tiles, not dark timber nor one-storey.)
  // (桃花坞大街 second road re-sweep 11-07: the forecourt's one-storey houses and the two-storey ones behind are laid out
  // house by house now, SWEEP_BLOCKS' 桃花坞大街北前场后一层屋 and 北前场后白屋; this fill had put a two-storey house on the
  // forecourt itself, 2022-09 #11 looking 350°.)
  // (B3 现实表 11-08: 桃花桥路's fill by 韩衙庄 went, its table builds that side, sweep-plan 第 5 步.)
  // (B3 road re-sweep 11-07: 桃花坞大街's corner house is SWEEP_BLOCKS' now, a flat-roofed one with a lattice band.)      // B3 第四轮 (sweep-plan 第 5 步, 11-10): the unnamed lanes' empty frontage the panoramas show built up (empty-frontage
  // #8, #15, #20, #21, #25: two-storey whitewashed houses on the lane; 石幢弄 #17: one-storey houses with railed
  // yards). The two by 中街路 behind its hoardings stay empty (B132), and #6 (seen only from 桃花桥路) waits for a
  // nearer panorama.
  [null, [-1369, 1210], ['oldwhite2']],
  [null, [-1208, 1236], ['oldwhite2'], { eat: true }],
  [null, [-1420, 1299], ['oldwhite2'], { eat: true }],
  [null, [-1172, 1257], ['oldwhite2']],
  [null, [-1127, 988], ['oldwhite2']],
  ['石幢弄', [-1489, 1087], ['oldwhite1']],
  // D5 现实表重做 (sweep-plan 第 8 步, 11-10): empty-frontage #8 the block over the car-park ramp by 邵磨针巷, #21 a big
  // block's wall by 宜多宾巷, #10 富仁坊巷's shops under a block (罗莱家纺), #15 a row of open shops on 景德路's side
  // road. (#20, the mall's corner on 太监弄, the table's 无资料 stretch: no fill fits there, eat or not.) #8's store stands in
  // 人民商场's block: fillGaps.mjs's 人民商场 paragraph takes it down for the block's core (ISSUES B244).
  [null, [-16, 85], ['store']],
  [null, [-309, -35], ['store']],
  ['富仁坊巷', [-164, -116], ['walkup', 'store']],
  [null, [-527, 177], ['shop']],
  // D5 spot-check 11-10 (马医科 #1巷 looking 261°, 全景 2017-05): west of the lane north to 景德路 马医科 goes on between
  // two- and three-storey white houses, cars parked before them; the squeeze had left it open ground and sheds.
  ['马医科', [-525, 13], ['oldrow23'], { eat: true }],
  ['马医科', [-525, -3], ['oldrow23'], { eat: true }],
];
