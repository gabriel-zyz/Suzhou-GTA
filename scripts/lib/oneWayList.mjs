// 单行名单的行 (red7 批四 split out of oneWays.mjs, ISSUES R86): data only, read by the check (oneWays.mjs checkOneWays) and
// by build-mini, which leaves a `twoWay` row two-way where the 路面表 says one-way. In the generator's code (buildStamp.mjs):
// a row added or changed here asks for a new build-mini; the check's code stays check-only in oneWays.mjs.

/**
 * { cell, road, from, to (the row's x从 x到), dir: the way cars go, 层?, carFree? }. carFree (why, e.g. 「限时禁行，按步行街做」):
 * one-way in the panorama but closed to cars by a timed sign, made a pedestrian street in the game — checked the other way
 * round: the game's way there must carry no cars (k ≥ 3), else wrong (r7 批三). twoWay (why): one-way in the panorama but
 * the compact map's only way in for cars, kept two-way (大儒巷's west mouth, 用户 11-20) — build-mini leaves the row two-way
 * and the check asks for that: a way cars drive (k ≤ 2) with no `o` (red7 批四, ISSUES R86).
 */
export const ONE_WAYS = [
  { cell: 'C6', road: '花街巷', from: -560, to: -590, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -590, to: -648, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -648, to: -690, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -690, to: -752, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '花街巷', from: -752, to: -766, dir: '东' }, // 表头：车只能由西往东开
  { cell: 'C6', road: '西美巷', from: -410, to: -453, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -453, to: -508, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -508, to: -521, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'C6', road: '西美巷', from: -521, to: -550, dir: '南' }, // 表头：只许从干将西路往南开
  { cell: 'D3', road: '皮市街', from: 950, to: 1347, dir: '南' }, // 行（单行…往X）
  { cell: 'D3', road: '皮市街', from: 1347, to: 1362, dir: '南' }, // 行（单行…往X）
  { cell: 'D3', road: '皮市街', from: 1362, to: 1371, dir: '南' }, // 行（单行…往X）
  { cell: 'D4', road: '皮市街', from: 636, to: 918, dir: '南' }, // 行（单行…往X）
  { cell: 'D4', road: '皮市街', from: 918, to: 950, dir: '南' }, // 表头（单行…往X）
  { cell: 'D5', road: '九胜巷', from: -290, to: -270, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -270, to: -214, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -214, to: -204, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -204, to: -142, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '九胜巷', from: -142, to: -94, dir: '西' }, // 表头：箭头都朝西
  { cell: 'D5', road: '塔倪巷', from: -94, to: -125, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -125, to: -175, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -175, to: -208, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -208, to: -250, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -250, to: -266, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '塔倪巷', from: -266, to: -279, dir: '西' }, // 表头（单行…往X）
  { cell: 'D5', road: '平安坊', from: 169, to: 178, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 178, to: 216, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 216, to: 229, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 229, to: 340, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '平安坊', from: 340, to: 351, dir: '南' }, // 表头：由北往南的单行道
  { cell: 'D5', road: '施相公弄', from: 186, to: 200, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 200, to: 216, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 216, to: 262, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 262, to: 352, dir: '北' }, // 表头：单行向北
  { cell: 'D5', road: '施相公弄', from: 352, to: 367, dir: '北' }, // 表头：单行向北
  { cell: 'D6', road: '三山街', from: -462, to: -386, dir: '北' }, // 行（单行…往X）
  { cell: 'E4', road: '皮市街', from: 478, to: 492, dir: '南' }, // 行（单行…往X）
  { cell: 'E4', road: '皮市街', from: 492, to: 636, dir: '南' }, // 行（单行…往X）
  { cell: 'E5', road: '乔司空巷', from: 0, to: 37, dir: '西' }, // 行：往西单行
  // (缩小版里是唯一走车的口，留双行: 大儒巷 meets no other street cars drive but 临顿路 (its east end is 平江路's slabs), and
  // one-way out its west mouth no car could get in, car-network 大儒巷 (489,228), R85; 用户 11-20.)
  { cell: 'E5', road: '大儒巷', from: 477, to: 500, dir: '西', twoWay: '缩小版里是唯一走车的口，留双行' }, // 表头：往西出口单行
  // (限时禁行，按步行街做: the panorama's one-way south with a 「禁止机动车通行 8:00–23:00」 sign at 富仁坊巷 (R37); the game
  // keeps it car-free as the sign says (用户 11-20), and the check asks for that instead: no car way there.)
  { cell: 'E5', road: '宫巷', from: -10, to: 76, dir: '南', carFree: '限时禁行，按步行街做' }, // 行（只准往南），限时禁行
  { cell: 'E5', road: '蔡汇河头', from: 306, to: 345, dir: '西' }, // 行：单行朝西
  { cell: 'E5', road: '蔡汇河头', from: 345, to: 415, dir: '西' }, // 行：单行朝西
  // (宫巷 south of 富仁坊巷, 干将路 to there: the blue 单行线 sign at the 干将路 end points north, the way the street is
  // entered, street_2019_south_h349 (二级清单宫巷, B245); the 路面表 had the direction 拿不准.)
  { cell: 'E6', road: '宫巷', from: -196, to: -118, dir: '北' }, // 全景 09002900121904121034346625R h349 2019-04 单行线牌
  { cell: 'E6', road: '宫巷', from: -118, to: -106, dir: '北' }, // 同上
  { cell: 'E6', road: '宫巷', from: -106, to: -62, dir: '北' }, // 同上
  { cell: 'E6', road: '宫巷', from: -62, to: -50, dir: '北' }, // 同上
  { cell: 'E6', road: '公园路', from: -210, to: -192, dir: '北' }, // 行（单行…往X）
  { cell: 'E6', road: '公园路', from: -192, to: -181, dir: '北' }, // 行（单行…往X）
  { cell: 'E6', road: '阔巷', from: -125, to: -95, dir: '南' }, // 行（单行…往X）
  { cell: 'F5', road: '丁家巷', from: -50, to: -10, dir: '北' }, // 行（单行…往X）
  { cell: 'F5', road: '丁家巷', from: -10, to: 6, dir: '北' }, // 表头（单行…往X）
  { cell: 'F5', road: '临顿路', from: -50, to: -28, dir: '南' }, // 行（单行…往X）
  { cell: 'F5', road: '建新巷', from: 541, to: 600, dir: '西' }, // 行（单行…往X）
  { cell: 'F5', road: '建新巷', from: 600, to: 669, dir: '西' }, // 行（单行…往X）
  { cell: 'F6', road: '丁家巷', from: -107, to: -98, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '丁家巷', from: -98, to: -50, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -50, to: -90, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -90, to: -115, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '临顿路', from: -115, to: -164, dir: '南' }, // 行（单行…往X）
  { cell: 'F6', road: '凤凰街', from: -268, to: -165, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '凤凰街', from: -165, to: -140, dir: '北' }, // 行（单行…往X）
  { cell: 'F6', road: '官太尉桥', from: -296, to: -104, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '官太尉桥', from: -104, to: -91, dir: '北' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 588, to: 605, dir: '东' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 605, to: 686, dir: '东' }, // 行（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: 686, to: 705, dir: '东' }, // 表头（单行…往X）
  { cell: 'F6', road: '鹅颈湾', from: -164, to: -283, dir: '南' }, // 行（单行…往X）
];
