// Lists of scenicGatesAndCells.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

export const SCENIC = { SPOT: 0, ZHUOZHENG: 1, MUSEUM: 2, SHIZILIN: 3, BEISITA: 4, SHUANGTA: 5, CANGLANG: 6, WANGSHI: 7, YIYUAN: 8, WENMIAO: 9, PANMEN: 10, ARCH: 11, TING: 12 };

// [place, street, real point of the gate's front middle, kind, set back (true: where the real point is, behind a
//  forecourt; false: its front at the back of the pavement), the ground it takes [u0, u1, depth] (u to the right
//  seen from the street), the core no building may reach into [u0, u1, depth], how far out the tour lands (m)]
export const SCENIC_GATES = [
  // 东北街 north side facing 园林路's mouth (全景 2017-05 (434,1501)): a gatehouse faced in grey square tiles
  // set diagonally (砖细), 拙政园 in gold on a dark board, black doors in a stone frame, a little tiled roof; east
  // a long board of the garden's picture on the wall, then the two-storey dark timber 西售票处; west a white wall
  // with a moon gate.
  ['拙政园', '东北街', [431, 1509], SCENIC.ZHUOZHENG, false, [-15, 27, 10], [-4, 26, 8], 6],
  // 东北街 north side (全景 2017-05 (305,1472)): 贝聿铭's gate, an opening framed in dark grey stone under a steel
  // truss canopy with a timber ceiling, white walls edged in grey; the name on a white panel to the east; a long
  // grey canvas awning along the west wall over the queue.
  ['苏州博物馆', '东北街', [303, 1482], SCENIC.MUSEUM, false, [-28, 17, 8], [-6.5, 6.5, 5], 7],
  // 园林路 west side (全景 2019-04 (490,1268)): a round-headed opening in a high white wall under a dark tiled
  // coping, black iron gates folded back, the name board over it, a poster frame beside.
  ['狮子林', '园林路', [482, 1266], SCENIC.SHIZILIN, false, [-12, 12, 3], [-2.5, 2.5, 2], 5],
  // The north edge of the forecourt at 人民路 and 西北街 (全景 2022-09 人民路, 2019-04 西北街, satellite): a gate of
  // three bays under three sweeping roofs, the middle one higher, on dark red posts, facing the square.
  ['北寺塔', '西北街', [-468, 1352], SCENIC.BEISITA, true, [-7, 7, 6], [-6.5, 6.5, 5], 9],
  // 定慧寺巷 north side on the 双塔 court's axis (全景 2017-05, 2019-04 (866,-339)): a three-bay gate hall open behind
  // red timber railings, red lanterns, a white gable wall on its west, a stone lion at its east corner.
  ['双塔', '定慧寺巷', [880, -332], SCENIC.SHUANGTA, false, [-6.5, 7.5, 7], [-5.5, 6, 5.5], 4],
  // 阔家头巷 north side (全景 2014-08 (936,-1285)): a gate house with a black door between grey stone piers and drum
  // stones, red lanterns and couplets, the heritage plates on the wall to its west. (On 轿厅's axis, below.)
  ['网师园', '阔家头巷', [931, -1279], SCENIC.WANGSHI, false, [-6, 9, 7], [-5, 8, 6.5], 3.5],
  // 人民路 west side (全景 2022-11 (-252,-162)): a white gate block a little higher than the wall of lattice windows
  // on its south, a stone-framed door with 怡园 over it, a big blue-framed picture of the garden beside.
  ['怡园', '人民路', [-270, -166], SCENIC.YIYUAN, false, [-5.5, 5.5, 5], [-4.6, 4.6, 4], 3],
  // 人民路 west side (全景 2022-01 (-67,-1501)): a plain opening in the long red wall, one dark red leaf open, black
  // plates either side, the blue number plate 人民路 613.
  ['苏州文庙', '人民路', [-79, -1503], SCENIC.WENMIAO, false, [-8, 8, 2], [-2, 2, 1], 3],
  // West of 东大街 at 西二路's mouth (全景 2022-01 (-495,-2227), satellite): across a big car park, a memorial gate of
  // three bays on granite posts with drum stones, red-lacquered beams, the middle roof high and sweeping, the
  // ticket hall behind it, 瑞光塔 beyond on the axis. The way in to both 盘门 and 瑞光塔 from the town.
  ['盘门景区', '东大街', [-540, -2238], SCENIC.PANMEN, true, [-9, 9, 16], [-8, 8, 14], 10],
  // F3 (B128): not a scenic spot but 狮林苑's gate on 狮子林巷's south side, built with the same kit (scenicGates.ts
  // estateArch; no tour stop): a round-headed opening in the estate's white wall, the middle raised under its own
  // tiled roof, black iron gates folded back, 狮林苑 on a stone tablet over it (全景 2019-04 狮子林巷 #4 looking
  // 132–171°, 传芳巷 #1 looking 172°).
  ['狮林苑', '狮子林巷', [621, 1226], SCENIC.ARCH, false, [-6, 6, 4], [-1.8, 1.8, 2], 3],
  // 平江路's stele pavilion at its south mouth, on the river side facing the street, under big camphors (全景
  // 2017-05 (966,-25) looking 270–300°; scenicGates.ts stelePavilion; ISSUES B129). No tour stop (the 平江路
  // landing is up the street).
  ['平江路碑亭', '平江路', [960, -21], SCENIC.TING, false, [-3.6, 3.6, 4.2], [-2.2, 2.2, 3.6], 3],
];
