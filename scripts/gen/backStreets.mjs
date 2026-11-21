// 商业背街 (B103): the shopping quarters' back streets, the estates' gates.
// (A part of the build: scripts/build-mini.mjs runs the parts in order, each given `soFar`, what the parts before it made,
// and giving what it makes for the parts after.)
// Reads: warp, kaimingPark, outBuildings, waterPolys, green, plazas, kept, nameOf, streetFrameAt, clearSite,
//   rectRing, addPlaza, civicKeepOut, estateGates, r3, nameIndex, segsCross, yellowBoxes, paintMarks, bridgeWalks
// Changes (what it changes itself; not what it hands to a function, nor a list's members): civicKeepOut, estateGates,
//   yellowBoxes, paintMarks, bridgeWalks, names (by nameIndex), plazas (by addPlaza)
// Gives: STYLE_OF, sidesOf, zoned, zoneAt, sideKey, quarterKeepOut, estateGateGround, lateWalls, estateWalls,
//   QUARTERS, keepReal, bboxOf, overlaps, lanesOf, done
import { STYLE } from '../lib/streetscape.mjs';
import { frontOf } from '../lib/roadStandard.mjs';
import { closestOnSegment, pointInRing, r1, signedArea, unflat } from '../lib/geometry.mjs';

export function backStreets(soFar) {
  const { warp, kaimingPark, outBuildings, waterPolys, green, plazas, kept, nameOf, streetFrameAt, clearSite,
    rectRing, addPlaza, civicKeepOut, estateGates, r3, nameIndex, segsCross, yellowBoxes, paintMarks, bridgeWalks } = soFar;
  // ----- 商业背街 (ISSUES B103; the grid sweep's D5 cell, 2026-11-03) -----
  // The lanes of the 观前 shopping quarter west of 北局 are not old lanes but the malls' back streets (百度全景 2016-19):
  // four- to seven-storey blocks in stone and tile cladding and glass, roller-shuttered shops and parking entrances
  // below, big posters above; 第一百货's annex is carried over 九胜巷 on columns, a two-storey arch spans 泗通桥弄, and
  // a railed pocket park of camphors faces 平安坊. 乔司空巷 is lined with six-storey flats and older walk-ups; 马医科
  // west of 人民路 with grey walk-ups. Each quarter is cleared of its small houses (the real commercial blocks stay),
  // then its lanes are lined both sides with blocks of the frontage kinds (streetProfiles.mjs FRONTAGE), as 人民路's
  // and the 小马路's frontages are, kept off the streets, the junctions and one another.
  const STYLE_OF = { commercial: STYLE.COMMERCIAL, modern: STYLE.MODERN, traditional: STYLE.TRADITIONAL };
  /** [quarter name, clearing ring (real metres; null: a strip along each lane), { lane: kinds }] */
  /** A lane's kinds given by side ({ north, south, east, west }), or null when they go both sides. */
  const sidesOf = (kinds) => (!Array.isArray(kinds) && kinds && typeof kinds === 'object' ? kinds : null);
  /** Whether a lane's kinds go by zone ([[real anchor, kinds], ...]), on either side. */
  const zoned = (kinds) => (sidesOf(kinds) ? Object.values(kinds) : [kinds]).some((k) => Array.isArray(k) && Array.isArray(k[0]));
  /** The kinds of the zone nearest (x, y): [] a zone cleared and left empty, null one left as it is (B117). */
  const zoneAt = (theKinds, x, y) => (Array.isArray(theKinds[0]) ? theKinds.map(([a, k]) => [Math.hypot(...warp(...a).map((v, i) => v - [x, y][i])), k]).sort((a, b) => a[0] - b[0])[0][1] : theKinds);
  /** The side a normal (nx, ny) faces: north or south where it is more north–south, else east or west. */
  const sideName = (nx, ny) => (Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'north' : 'south') : nx > 0 ? 'east' : 'west');
  /**
   * The side of `own` a normal faces: its sideName, or where the lane gives no kinds for that (it names the sides on the
   * other axis), the named side the normal is nearest, within 60°. (B132: 韩衙庄 runs north-east, given north and south;
   * where a piece of it ran steeper than 45° its sides counted as east and west and it was neither cleared nor lined,
   * its old shops left standing; so on bends of 官库巷, 河沿街 and 元和路.)
   */
  const DIRS = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
  const sideKey = (own, nx, ny) => {
    const k = sideName(nx, ny);
    if (k in own) return k;
    let best = null, dot = 0.5;
    for (const key of Object.keys(own)) { const d = DIRS[key]; if (d && d[0] * nx + d[1] * ny > dot) { dot = d[0] * nx + d[1] * ny; best = key; } }
    return best;
  };
  /** Ground the lane-lining blocks keep off (城隍庙's wall, B109). */
  const quarterKeepOut = [];
  /** The estate gates' ground (B114): no block, and no yard wall across it. */
  const estateGateGround = [];
  /** Street walls laid after the quarters (城隍庙's, B109). */
  const lateWalls = [];
  /** Estate yard walls (B109), handed to the yard walls (2.5 m) once they are laid out. */
  const estateWalls = [];
  const QUARTERS = [
    ['观前西南', [[-292, -48], [-62, -48], [-62, 126], [-292, 126]], { 邵磨针巷: ['store', 'office', 'store'], 塔倪巷: ['store', 'office'], 九胜巷: ['store', 'shop', 'office'], 大井巷: ['shop', 'store'] }],
    ['观前西北', [[-170, 178], [8, 178], [8, 345], [-170, 345]], { 施相公弄: ['store', 'shop', 'walkup'], 平安坊: ['store', 'walkup', 'office'] }],
    ['乔司空巷', null, { 乔司空巷: ['midrise', 'walkup', 'midrise'] }],
    ['马医科西', [[-392, 12], [-300, 12], [-300, 62], [-392, 62]], { 马医科: ['walkup'] }],
    // E5 (ISSUES B104): 碧凤坊 is the 仿古 food street of 2015 (全景 2019-04: two and three storeys, white walls, dark timber
    // shopfronts under big red and black boards, tile roofs); 大成坊's north half has white walk-ups with shops on the west
    // and 玄妙观's timber-galleried 仿古 wing on the east; 观成巷 is lined both sides with two-storey white 仿古 shops.
    ['碧凤坊', null, { 碧凤坊: ['fanggu', 'arcade', 'fanggu'] }],
    ['大成坊', null, { 大成坊: ['walkup', 'fanggu'] }],
    ['观成巷', null, { 观成巷: ['arcade'] }],
    // D4 (ISSUES B106): 因果巷 is lined with four- and five-storey white-tiled walk-ups over kitchenware and hotel-supply
    // shops (全景 2019-04); 闾邱坊巷 with five-storey white flats of the 1980s estates and old whitewashed houses with
    // shuttered shops (2017-05); 沙皮巷 with low old houses and white walk-ups (2022-01); 财神里弄 runs between a blank
    // white wall and a six-storey walk-up (2017-05).
    // (B119: the north side by 全景 2019-04 #5–6, west to east: at 人民路's corner the five-storey 百顺温泉会所, black
    // granite steps under blue glass; a three-storey white walk-up; a four-storey office with a blue-glass stair tower
    // and a gated car-park yard east of it; then walk-ups again. It stood empty under a lawn till B119.)
    ['因果巷', null, { 因果巷: { north: [[[-336, 432], ['office']], [[-302, 430], ['walkup']], [[-279, 430], ['store']], [[-258, 433], []], [[-236, 436], ['walkup']], [[-120, 460], ['walkup', 'store', 'walkup']]], south: ['walkup', 'store', 'walkup'] } }],
    // (B107: 闾邱坊巷's west half is one-storey old houses under dark tiles, ivy over the walls, 全景 2017-05 #4–5; its
    // east half the walk-ups and the grey-brick three-storey 经纬宾馆 of the 1930s, #8–10. Kinds by the nearer anchor.)
    ['闾邱坊巷', null, { 闾邱坊巷: [[[-270, 662], ['oldrow', 'oldrow', 'suzhou']], [[-80, 696], ['walkup', 'minguo', 'walkup', 'oldrow']]] }],
    ['沙皮巷', null, { 沙皮巷: ['suzhou', 'walkup'] }],
    ['财神里弄', null, { 财神里弄: ['walkup'] }],
    // E4 (ISSUES B108): 旧学前 is lined both sides with four- and five-storey white-tiled walk-ups over shops and banks
    // (全景 2019-04, #1–10); 曹胡徐巷's west end with walk-ups over shuttered shops and hotels, its east end old
    // houses behind peeling walls (2019-04); 东花桥巷 walk-ups with small shops, then old walls (2017-05, 2014-05);
    // 史家巷 walk-ups, white walls and shabby two-storey shops (2017-05); 菉葭巷 walk-ups west, old low houses east (2019-04).
    // C5 (ISSUES B109): 东百花巷, 花驳巷 and 王天井巷's north end run through 1980s estates, four- and five-storey walk-ups
    // set back behind low whitewashed walls under grey tiles, hedges and shrubs between, no shops (全景 2019-04, 2022-09).
    ['东百花巷', null, { 东百花巷: ['estate'] }],
    ['花驳巷', null, { 花驳巷: ['estate', 'estate', 'oldrow'] }],
    // 范庄前 and 新春巷: shabby two-storey shophouses and old houses, a street market of stalls in 新春巷 (2016-03, 2019-04).
    ['范庄前', null, { 范庄前: ['oldrow', 'oldrow', 'walkup'] }],
    // (C6, B117: between 西麒麟巷 and 吴直殿巷 its west side is a 3.8 m white wall round a cleared lot gone to grass,
    // 全景 2016-03 #2–5, satellite; the wall is laid with the sweep's finds.)
    // (South of 西麒麟巷 the old houses the map fills in stand as they are: a strip cleared for a row of 老房子 a few
    // metres deep left the lanes off it, 长春巷, 金太史巷, 永定寺弄, a bare yard, B117.)
    ['新春巷', null, { 新春巷: { east: [[[-645, 30], ['oldrow']], [[-600, -160], null]], west: [[[-645, 30], ['oldrow']], [[-612, -170], []], [[-592, -310], null]] } }],
    // C6 (ISSUES B117): 西美巷 and 花街巷 run through 1980s estates, five-storey walk-ups behind whitewashed walls with
    // lattice windows under dark tiles (laid with the sweep's finds), hedges, no shops (全景 2019-04, 2022-09).
    ['西美巷', null, { 西美巷: ['estate'] }],
    ['花街巷', null, { 花街巷: ['estate'] }],
    // F5 (ISSUES B110): 钮家巷 is a lane people live on, one-storey old houses under dark tiles between four-storey
    // walk-ups, a corner shop or two (全景 2019-04 #4–11); not the 仿古 shop street it was.
    // C4 (ISSUES B111): 曹家巷 is old whitewashed walls and roller-shuttered sheds, one- and two-storey houses with tiled
    // door hoods, and the walk-ups of an estate behind low walls (全景 2019-04 #3–4); not 仿古 timber shops.
    // (B115: its first stretch the long row of shuttered sheds, B111's leftovers.)
    ['曹家巷', null, { 曹家巷: ['shed', 'oldrow', 'estate'] }],
    // D6 (ISSUES B113): 富仁坊巷 is a restaurant street of five- to seven-storey walk-ups and hotels, signs over every
    // shopfront, motorbikes parked along both kerbs (全景 2019-04 #3–4); not two-storey 仿古 shops.
    // F1 (ISSUES B114): 北园路's north side from 百家巷 east: 政园小区's five-storey walk-ups behind railings, its gate at
    // 59号, then a row of two-storey shuttered workshops and stores (津津食品 at 75号; 全景 2019-04 #6–10). Its south
    // side is walls and hoardings, laid by streetProfiles.mjs.
    // (East of about 880 the north side is lorries parked on open ground behind low walls, #11–12: a zone of no kinds.)
    ['北园路北', null, { 北园路: { north: [[[740, 1990], ['estate']], [[855, 1975], ['shed', 'shed', 'oldrow']], [[950, 1962], []]] } }],
    ['富仁坊巷', null, { 富仁坊巷: ['walkup', 'midrise', 'store'] }],
    // 吉由巷: five- and six-storey hotels and walk-ups, a convenience store and a café on the ground floor (全景 2019-04).
    ['吉由巷', null, { 吉由巷: ['walkup', 'midrise'] }],
    ['钮家巷', null, { 钮家巷: ['oldrow', 'oldrow', 'walkup'] }],
    ['旧学前', null, { 旧学前: ['walkup', 'walkup', 'store', 'walkup'] }],
    // (F4, B112: past 佛兰弄 its south side is an estate's long wall, walk-ups behind; old houses opposite, 全景 #3–4.)
    ['曹胡徐巷', null, { 曹胡徐巷: [[[416, 792], ['walkup', 'walkup', 'oldrow']], [[489, 807], ['oldrow', 'walkup', 'oldrow']], [[605, 830], ['estate', 'oldrow']]] }],
    ['东花桥巷', null, { 东花桥巷: [[[383, 874], ['walkup', 'walkup', 'oldrow']], [[491, 901], ['oldrow', 'oldrow', 'walkup']]] }],
    ['史家巷', null, { 史家巷: [[[161, 745], ['walkup', 'walkup', 'oldrow']], [[310, 775], ['oldrow', 'walkup', 'oldrow']]] }],
    // (F4, B112: its east end, new three-storey 苏式 houses behind white walls and a grey-brick four-storey hotel, 全景 #5–6.)
    // E6 (ISSUES B115, 全景 2019-04): 调丰巷 and 阔巷 between five- and six-storey walk-ups, roller-shuttered shops and
    // a car park's ramp under them; 莲目巷's west half walk-ups and a bank's tax office, its east half old houses;
    // 草桥弄 old white walls and small houses, walk-ups behind fences, a school's gate; 元和路's south side white
    // three- and four-storey blocks (its north side 市一中's railed wall, laid with the sweep's finds).
    ['调丰巷', null, { 调丰巷: ['walkup', 'midrise'] }],
    ['阔巷', null, { 阔巷: ['walkup', 'store', 'walkup'] }],
    ['莲目巷', null, { 莲目巷: [[[230, -112], ['walkup', 'office', 'walkup']], [[330, -92], ['oldrow']]] }],
    ['草桥弄', null, { 草桥弄: ['oldrow', 'walkup', 'estate'] }],
    // (F6, B120: east of 草桥弄's school gate the south side is the school playground's railed wall, nothing built along it.)
    ['元和路', null, { 元和路: { south: [[[430, -358], ['walkup']], [[530, -343], []]], north: [] } }],
    ['菉葭巷', null, { 菉葭巷: [[[429, 654], ['walkup', 'walkup', 'oldrow']], [[468, 663], ['oldrow', 'oldrow', 'walkup']], [[680, 702], ['suzhou', 'suzhou', 'walkup']]] }],
    // F6 (ISSUES B120). 附一院's campus south of 定慧寺巷 (全景 2017-05 无名巷 #1–13, satellite): rows of five-storey
    // walk-ups of the 1980s behind whitewashed walls under grey tiles in its north half, then the hospital's ward blocks,
    // five and six storeys of white under grey eaves, glass porches, car parks between; the map had filled it with
    // one-storey old houses. '*': the unnamed lanes inside the ring. (South of 550 it goes on into F7, to 十梓街.)
    ['附一院', [[785, -372], [995, -372], [995, -552], [785, -552]], { '*': [[[880, -405], ['estate']], [[860, -500], ['ward', 'ward', 'estate']]], 八宝街: [[[898, -405], ['estate']], [[898, -500], ['ward']]] }],
    // 官太尉桥's west side, along the canal (全景 2019-04 #2–5): an estate's whitewashed wall with lattice windows under
    // grey tiles (laid with the sweep's finds), five-storey walk-ups behind, bamboo; no shops. By 干将路 a car park.
    ['官太尉桥', null, { 官太尉桥: { west: [[[925, -105], []], [[960, -200], ['estate']]] } }],
    // 石匠弄 (2019-04 #1–4): two-storey white houses with shops on the east side, a three-storey hotel by 干将路; on the
    // west a car park under the trees between it and the canal, a public toilet by the bridge (laid with the toilets).
    ['石匠弄', null, { 石匠弄: { east: [[[952, -100], ['walkup']], [[980, -190], ['oldrow', 'suzhou']]], west: [] } }],
    // 甫桥下塘 (2017-05 #1–8): five-storey walk-ups of the 1980s behind whitewashed walls and iron gates, small gardens;
    // a four-storey hotel with shops at 鹅颈湾's corner.
    ['甫桥下塘', null, { 甫桥下塘: [[[630, -313], ['walkup', 'store']], [[658, -420], ['estate', 'estate', 'walkup']]] }],
    // 皇宫后 (2016-03, 2019-04 #1–6): on the west a school's playground behind a wave-topped wall with railings, then a
    // long whitewashed wall (both laid with the sweep's finds); on the east walk-ups behind hedges, then two-storey old
    // houses with garage doors.
    ['皇宫后', null, { 皇宫后: { east: [[[547, -371], ['estate']], [[564, -505], ['oldrow']]], west: [] } }],
    // D3 (ISSUES B122). 装驾桥巷 (全景 2014-05, 2017-05 #1–9): at the 皮市街 end four-storey walk-ups over a fruit market
    // and a corner shop; then the 1980s estates, four- and five-storey walk-ups (some painted dark red) behind
    // whitewashed walls with lattice windows; west of 殿基巷 one- and two-storey old houses behind peeling walls under
    // dark tiles, front doors and vegetable plots on the lane. Not the dark timber 仿古 shops it had.
    ['装驾桥巷', null, { 装驾桥巷: [[[-90, 1076], ['walkup', 'store', 'walkup']], [[-165, 1060], ['estate']], [[-215, 1045], ['estate', 'oldhouse']], [[-320, 1020], ['oldhouse']]] }],
    // 谢衙前 (2014-05 #1–2): on the north a courtyard house's tall white wall with a stone door frame, a one-storey
    // shuttered shop under tiles, walk-ups behind; on the south an estate behind a lattice-windowed wall.
    // (E3, B123: east of 谢衙前 #4 its north side is 苏州市第三中学, a modern block behind white railings on grey piers
    // and the school's gate; its south side 苏州市立医院东区's wards behind the same railings, car parks between; at
    // #4–5 an old two-storey community office and shabby shops, 全景 2014-05, 2017-05 #2–5.)
    ['谢衙前', null, { 谢衙前: { north: [[[-40, 1092], ['oldhouse', 'walkup']], [[60, 1110], ['oldhouse']], [[210, 1146], ['ward']]], south: [[[-40, 1088], ['estate']], [[40, 1100], ['oldrow']], [[90, 1112], ['estate']], [[210, 1138], ['ward']]] } }],
    // 大王家巷 (2014-05, 2017-05 #1–10): the estates' grey-streaked four-storey walk-ups with iron window grilles, behind
    // low walls under tiles; at its west end a long white wall with a stone doorway and two-storey shops (棋牌室).
    ['大王家巷', null, { 大王家巷: [[[-160, 1190], ['estate']], [[-280, 1156], ['estate', 'oldrow']], [[-380, 1135], ['oldrow', 'walkup']]] }],
    // 敬文里 (2017-05 #1–7): tall old whitewashed walls at its west end, then walk-ups of the estates both sides.
    ['敬文里', null, { 敬文里: [[[-420, 1197], ['oldhouse', 'suzhou']], [[-320, 1218], ['estate']]] }],
    // 前庙巷 (2014-05, 2017-05 #1–2): four-storey walk-ups, one-storey shuttered shops under tiles between them.
    // (E3, B123: east of 前庙巷 #3 a three-metre lane of one-storey old houses, peeling whitewash, dark tiles, front
    // doors and drying washing, 全景 2014-05, 2017-05 #4–10.)
    ['前庙巷', null, { 前庙巷: [[[-60, 1214], ['estate', 'oldrow', 'walkup']], [[100, 1290], ['oldhouse']]] }],
    // 殿基巷 (2014-05, 2017-05 #1–4): one-storey white houses on the lane, walk-ups behind low walls.
    ['殿基巷', null, { 殿基巷: ['oldhouse', 'estate'] }],
    // E3 (ISSUES B123). 狮林寺巷 (全景 2019-04 #1–5): on the south three- and four-storey shabby walk-ups over silk and
    // clothes shops for the garden's visitors, wires everywhere; on the north one-storey shops under tiles, and toward
    // 园林路 old whitewashed walls and gables with a gate. Not the dark timber 仿古 teahouses it had.
    ['狮林寺巷', null, { 狮林寺巷: { north: [[[340, 1182], ['oldrow']], [[470, 1209], ['oldhouse', 'oldrow']]], south: ['walkup'] } }],
    // 潘儒巷 (2017-05 #2–6): 狮子林's tall white wall all along the south (left as it is); on the north one-storey old
    // houses with dark timber doors, two- and three-storey white houses at the 临顿路 end.
    // (F3, B128: east of 园林路, 2017-05 #1–3: on the north old houses behind whitewashed walls with lattice windows and
    // an old gatehouse, the lane brick-paved; on the south two-storey shabby shops under fret-patterned fascias.)
    ['潘儒巷', null, { 潘儒巷: { north: [[[300, 1340], ['walkup', 'oldhouse']], [[400, 1362], ['oldhouse']], [[545, 1400], ['oldhouse']], [[640, 1425], null]], south: [[[470, 1378], null], [[545, 1392], ['oldrow']], [[700, 1430], null]] } }],
    // 园林路 (2017-05, 2019-04 #1–5): south of 潘儒巷 狮子林's wall on the west, two-storey shabby shops for the visitors on
    // the east; north of it the shops on the west and a long white wall with fan-shaped pictures on the east (not laid: an
    // unnamed lane runs right behind the compact map's pavement there). (South of
    // 狮林寺巷 and on into E2 left as they are.)
    // (F3, B128: from 白塔东路 to 狮子林巷, 2019-04 #2–5, three- and four-storey white walk-ups under grey pent eaves both
    // sides, shops under them: hotels, jade and tea, a dark-clad tea house; low black rails along the kerbs.)
    ['园林路', null, { 园林路: { east: [[[546, 1050], ['walkup', 'fanggu']], [[524, 1125], ['walkup', 'fanggu']], [[508, 1190], ['walkup', 'fanggu']], [[490, 1280], ['oldrow']], [[455, 1420], null], [[430, 1520], null]], west: [[[546, 1050], ['walkup', 'fanggu']], [[524, 1125], ['walkup', 'fanggu']], [[508, 1190], ['walkup', 'fanggu']], [[490, 1280], null], [[452, 1415], ['oldrow']], [[430, 1520], null]] } }],
    // F3 (B128). 狮子林巷 (2019-04 #1–4): on the north three- and four-storey shabby walk-ups over rolling shutters, then
    // a little garden (laid with the cell's sites); on the south 狮林苑's walk-ups, the first over shops, then the
    // estate's white wall with a double door, a 配电所 and the arch gate. Not the bare paving and 仿古 shops it had.
    ['狮子林巷', null, { 狮子林巷: { north: [[[515, 1220], ['walkup']], [[590, 1230], ['walkup']], [[614, 1240], []]], south: [[[515, 1215], ['walkup']], [[575, 1222], ['estate']]] } }],
    // 传芳巷 west of 平江路 (2019-04 #1, 2017-05 #2): on the north one-storey old houses, peeling plaster, a little gate
    // porch and an octagonal window; on the south 狮林苑 behind its wall. East of it (#3) a car park on the north, the
    // hotel on the south (the cell's sites); then old houses (satellite). Not the timber 仿古 shops it had both sides.
    ['传芳巷', null, { 传芳巷: { north: [[[650, 1240], ['oldhouse', 'oldrow']], [[745, 1250], ['oldrow', 'oldhouse']], [[830, 1258], []], [[880, 1262], ['oldhouse']]], south: [[[650, 1236], ['estate']], [[750, 1246], ['oldrow']], [[820, 1250], null]] } }],
    // 坝上巷 (2019-04 #1–4): on the north a three-storey 苏式 hotel with a red timber porch, then the walk-ups of the
    // estate between 坝上巷 and 潘儒巷 behind white walls and red-framed gates; on the south five-storey walk-ups, a
    // little car park under big trees with a pavilion (the cell's sites), then a walk-up on a grey stone base.
    ['坝上巷', null, { 坝上巷: { north: [[[508, 1303], ['suzhou']], [[570, 1320], ['estate']]], south: [[[525, 1300], ['estate']], [[583, 1316], []], [[616, 1330], ['walkup']]] } }],
    // 后芳弄 (2017-05 #1–2): on the south a five-storey walk-up on a stone base and a car park; on the north the estate's
    // white wall under tiles, walk-ups behind.
    ['后芳弄', null, { 后芳弄: { south: ['walkup', 'oldrow'], north: ['estate'] } }],
    // G3 (ISSUES B131). 仓街 from 张家巷's latitude to the cell's south edge (全景 2014-05 #6, 2019-04 #1–5): north of
    // 白塔东路 old whitewashed house walls on the west, a car park and walk-ups on the east; at 白塔东路 shabby two-storey
    // shops both sides; south of it on the west long whitewashed walls and gables of one-storey old houses, a courtyard
    // gate, on the east two-storey shabby houses with a striped awning, then blue corrugated hoardings round cleared
    // ground (the cell's finds). Not the timber 仿古 shops both sides it had. (South of the cell as it was.)
    ['仓街', null, { 仓街: { west: [[[1100, 1190], ['oldhouse']], [[1102, 1142], ['oldrow', 'oldhouse']], [[1122, 1085], ['oldhouse']], [[1150, 955], null]], east: [[[1100, 1190], ['estate']], [[1104, 1142], ['oldrow', 'oldhouse']], [[1130, 1066], []], [[1150, 955], null]] } }],
    // 张家巷 (2014-05 #1–4): a lane of one-storey whitewashed old houses under dark tiles, peeling, washing under little
    // tin awnings, front doors and barred windows, no shops; east of 1140 five-storey walk-ups behind a white wall
    // on the south and on the north behind the houses.
    ['张家巷', null, { 张家巷: { north: [[[1055, 1298], ['oldhouse']], [[1140, 1320], ['oldhouse', 'estate']]], south: [[[1055, 1294], ['oldhouse']], [[1140, 1316], ['estate']]] } }],
    // C3 (ISSUES B127). 西大营门 (全景 2019-04, 2022-09 #1–3; satellite where there is no panorama): from 桃花坞大街 to
    // 大营弄 one- and two-storey old houses both sides; north of 大营弄 the west side is the 桃花坞 quarter being rebuilt,
    // new 仿古 houses with white gables standing back behind a green printed hoarding (SWEEP_FINDS), the east side old
    // houses and five-storey walk-ups of the 1980s behind old walls. Not the timber 仿古 shops both sides it had.
    // (The hoarding runs on some 60 m into C2, #2 looking north; beyond that left as it is.)
    ['西大营门', null, { 西大营门: { west: [[[-870, 1300], ['oldhouse', 'oldrow']], [[-900, 1440], ['rebuilt']], [[-940, 1620], null]], east: [[[-870, 1300], ['oldhouse', 'oldrow']], [[-900, 1440], ['oldhouse', 'estate']], [[-940, 1620], null]] } }],
    // 大营弄 (2019-04 #1–2, satellite): the north side's new dark timber 仿古 houses left as they are; on the south
    // three-storey walk-ups of the 1980s behind an old whitewashed wall. (West of 1040, in B3, left as it is.)
    // (B3, B132, 2022-09 #1–5: west of about -1000 the south side is one long whitewashed wall under tiles, fan-shaped
    // paintings on it, a white railing along the kerb (SWEEP_FINDS); on the north the new houses end at about -1040,
    // then the rebuilt quarter's green hoarding, big trees behind a hedge and a tiled grey wall, and a guard booth by
    // 廖家巷. Cleared and left empty.)
    // (B3 third re-sweep, 2022-09 #1–5, every way looked at again. North side: from about -985 to -1045 a new
    // three-storey 苏式 block of white walls and deep red timber galleries standing back behind a paved forecourt,
    // hedges, ginkgos and stone blocks (#1, #2), not the timber shopfronts on the lane; then the rebuilt quarter's
    // hoarding with new 苏式 houses and big trees behind it (#3); then to 廖家巷 a row of big trees over a hedge before
    // a high grey wall (#4), the five-storey blue glass block that stood there cleared. South side: the fan-painted wall
    // (SWEEP_FINDS); at 廖家巷's corner a one- and two-storey white house with lattice windows and a timber door (#5).)
    ['大营弄', null, { 大营弄: { south: [[[-950, 1380], ['estate']], [[-1060, 1352], []], [[-1120, 1338], []], [[-1156, 1327], ['!', 'oldwhite']]],
      north: [[[-960, 1378], null], [[-1012, 1365], ['!', 'redloft']], [[-1078, 1353], ['!', 'rebuilt']], [[-1125, 1343], ['!']], [[-1152, 1338], ['!']]] } }],
    // 官库巷 (2017-05 #1–3): at 桃花坞大街 four- and five-storey walk-ups both sides over phone shops and a cheap hotel;
    // then walk-ups on the east with a row of stalls under striped awnings before them, old houses on the west; north of
    // there a four-metre lane between one-storey old houses, peeling whitewash, timber doors, washing, a bath house's
    // sign. (On into C2 left as it is.)
    ['官库巷', null, { 官库巷: { east: [[[-652, 1265], ['walkup']], [[-662, 1300], ['walkup']], [[-677, 1370], ['oldhouse']], [[-700, 1480], null]], west: [[[-652, 1265], ['walkup']], [[-662, 1300], ['oldhouse']], [[-677, 1370], ['oldhouse']], [[-700, 1480], null]] } }],
    // 骆驼桥浜 (2017-05 #1–5): four-storey walk-ups both sides at 桃花坞大街, a guest house and shops over the corner's
    // food cart and vegetable stall; north of them one- and two-storey old houses, a yard wall with a hexagonal lattice
    // window, then an alley between high whitewashed walls.
    ['骆驼桥浜', null, { 骆驼桥浜: [[[-598, 1285], ['walkup']], [[-618, 1390], ['oldhouse']]] }],
    // 河沿街 (2015-07 #1–6, satellite): a three-metre alley between two-storey old houses, shops under awnings, washing
    // and wires overhead. The river runs behind the east row, the houses' backs on the water; it only comes out beside
    // the lane for the last stretch to 单家桥 (left open). (Its south end, in C4, the same: 2015-07 #1 looking south,
    // the satellite's close roofs.)
    ['河沿街', null, { 河沿街: { west: [[[-740, 1060], ['oldrow', 'oldhouse']], [[-765, 1195], ['oldrow']]], east: [[[-740, 1060], ['oldrow', 'oldhouse']], [[-756, 1150], ['oldrow', 'oldhouse']], [[-767, 1200], null]] } }],
    // 前同仁街 (2015-07 #1): two-storey old houses, a tailor's, shutters, washing on poles.
    ['前同仁街', null, { 前同仁街: ['oldrow', 'oldhouse'] }],
    // 西墙角's east end at 河沿街 (2015-07 #1): a crowded lane of one-storey shops under blue awnings, a wine shop's
    // banner, two-storey old houses behind. (The rest has no panorama: left as it is.)
    ['西墙角', null, { 西墙角: [[[-790, 1156], ['oldrow']], [[-880, 1125], null], [[-885, 1000], null], [[-1300, 700], null]] }],
    // B3 (ISSUES B132). 桃花坞大街 west of 中街路 (全景 2020-03, 2022-09 #5–17), a car road now (its paved part east of
    // 中街路 the street profile's): on the north shabby three-storey walk-ups over a supermarket and fruit shops and old
    // two-storey shops to about -1260; a white garden wall with a moon gate under big trees (SWEEP_FINDS); then estate
    // walk-ups behind low white walls and railings to 桃花桥路. On the south two-storey old white shophouses, shutters,
    // a three-storey garage block, a few houses. Not the white 苏式 shop rows both sides it had.
    // (B3 second re-sweep: the corner by 桃坞桥 open as far as about -1100, granite, stone balls and trees by the bridge's
    // balustrade, 中街路 #1; the old houses begin east of there.)
    // (B3 re-sweep, every point and way looked at again, 2020-03 and 2022-09 #1–18. West of 中街路, north side, east to
    // west: the corner a green hoarding over a low wall (#11), two-storey old houses (#10), a shabby three-storey block
    // over shops (#12), a white wall with lattice windows (SWEEP_FINDS), a house, three-storey gable-roofed blocks over a
    // row of shops under one long blue board, air-conditioners (#8, #13), a two-storey fruit shop and a one-storey house
    // (#14); then from about -1290 to 桃花桥路 no house on the street: a low white wall under tiles, a hedge, big trees,
    // e-bikes and bollards (SWEEP_FINDS), the estates' walk-ups far behind (#5–7, #15–17). South side: the corner a
    // two-storey white house (#10), two-storey old houses with shutters all along (#9, #12, #13, #16), the moon gate's
    // garden wall under a big camphor (#14, SWEEP_FINDS), a three-storey white garage block (#7, #15). East of 中街路
    // (the street profile's 小巷 to 单家桥): one- and two-storey old houses both sides (#1, #2); on the north the corner
    // a car park (#4) and back behind a hedged car park a three-storey block of restaurants (#3).)
    // (B3 road re-sweep 11-07, every row of 桃花坞大街 again after an independent check: the quarter's rows, whose blocks
    // run 8–14 compact-map metres from wherever a zone begins, came out a storey or a block off where the warp squeezes
    // the street to a third (a two-storey shop where the panorama has a low wall, a block across the lane's mouth). The
    // quarter now only clears, the real blocks as well, east of about -965 to 桃花桥路; every house is laid out by
    // itself from the panoramas below (SWEEP_BLOCKS, 桃花坞大街).)
    ['桃花坞大街西段', null, { 桃花坞大街: {
      north: [[[-950, 1166], null], [[-1010, 1150], ['!']], [[-1090, 1135], ['!']], [[-1122, 1131], ['!']], [[-1150, 1128], ['!']],
        [[-1172, 1122], ['!']], [[-1192, 1116], ['!']], [[-1207, 1112], ['!']], [[-1218, 1109], ['!']], [[-1230, 1106], ['!']], [[-1248, 1101], ['!']],
        [[-1272, 1095], ['!']], [[-1292, 1090], ['!']], [[-1310, 1085], ['!']], [[-1393, 1065], ['!']], [[-1360, 1073], ['!']], [[-1375, 1069], ['!']]],
      south: [[[-950, 1160], null], [[-1010, 1145], ['!']], [[-1080, 1131], ['!']], [[-1124, 1125], ['!']], [[-1160, 1115], ['!']],
        [[-1200, 1103], ['!']], [[-1250, 1090], ['!']], [[-1279, 1083], ['!']], [[-1296, 1078], ['!']], [[-1313, 1073], ['!']],
        [[-1350, 1064], ['!']], [[-1385, 1056], ['!']]],
    } }],
    // 韩衙庄 (2014-05 #2–7, 无名巷 #1; 2022-09 #1 at 桃花桥路): a lane of one- and two-storey old houses, whitewash peeling
    // off grey render and tiled fronts, barred windows, washing on poles, tin shacks, no shops; on the north from 桃花桥路
    // a grass plot, then a long high whitewashed wall with lattice windows (SWEEP_FINDS). Not the timber shops it had.
    // (B3 third re-sweep, 2014-05 #2–7 and 2022-09 #1, every point and way again. North side: from 桃花桥路 a grass strip
    // before the high white wall (#2), the wall on with grey brick lattice windows (#3, #4); then one-storey old houses
    // under dark tiles, grey and dirty, timber doors, washing on bamboo (#5–#7), five-storey estate blocks left standing
    // behind them (#7); tall dawn redwoods and parked e-bikes by 廖家巷 (大营弄 #5). South side: two-storey shabby white
    // houses at 桃花桥路 (#1, #2), one- and two-storey homes (#3), a brick shack under corrugated sheet among rubble (#4),
    // two-storey tiled and rendered houses with AC units and barred windows (#5, #7), one-storey ones with awnings (#6).
    // No shops, no roller shutters.)
    // (B3 fourth re-sweep, 无名巷 #1, 2014-05, which the compact map has as 韩衙庄 by -1230: one-storey old houses on the
    // north, a two-storey one with a door hood on the south, one-storey ones west of it both sides (#1 front), all of
    // them with the foot of the wall tarred black a metre up: oldhome1d, oldhome2d.)
    ['韩衙庄', null, { 韩衙庄: {
      north: [[[-1410, 1206], []], [[-1380, 1228], []], [[-1345, 1255], []], [[-1318, 1280], []], [[-1299, 1295], ['!', 'oldhome1']], [[-1265, 1308], ['!', 'oldhome1d']],
        [[-1230, 1322], ['!', 'oldhome1d']], [[-1193, 1328], ['oldhome1']], [[-1172, 1334], ['!']]],
      south: [[[-1405, 1201], ['!', 'oldhome2']], [[-1385, 1212], ['!', 'oldhome2']], [[-1358, 1232], ['!', 'oldhome1', 'oldhome2']], [[-1336, 1255], ['!', 'shack']],
        [[-1318, 1272], ['!', 'oldhome2']], [[-1299, 1281], ['!', 'oldhome2']], [[-1265, 1294], ['!', 'oldhome1d']], [[-1230, 1309], ['!', 'oldhome2d']], [[-1193, 1315], ['!', 'oldhome1']]],
    } }],
    // 宝城桥街 (2017-05 #2–3, 2019-04 #1): one- and two-storey old houses, peeling whitewash, shutters and a shop or two,
    // wires and washing; a white wall with a lattice window at 桃花桥路.
    // (B3 fourth re-sweep, 2019-04 #1, 2017-05 #2–3, 2022-09 from 桃花桥路 and 桃花坞大街; real anchors, '!' clearing the
    // real blocks too. North side from 桃花桥路: a white wall with lattice windows behind a hedge, a two-storey white
    // house back behind it (#1); one-storey old houses under tiled eaves, grey peeling walls and timber doors (#2); two-
    // storey white houses (#3 back); a yard open to the lane with cars, washing, bins and a big tree, one-storey houses
    // across it (#3). South side: the corner a low tiled white wall, trees and a newer two-storey white house back
    // behind it (#1, 2022-09); two-storey old houses, barred windows, timber doors, AC units, no shops (#2); two- and
    // three-storey shabby blocks over shuttered little shops (#3). West of the cell (A3) as it was.)
    ['宝城桥街', null, { 宝城桥街: {
      north: [[[-1412, 1062], ['!', 'white2Back']], [[-1438, 1055], ['!', 'oldhome1']], [[-1458, 1051], ['!', 'oldhome2']], [[-1474, 1050], ['!', 'oldhome1Yard']],
        [[-1492, 1047], ['!', 'oldhome1Yard', 'oldhome2']], [[-1520, 1044], ['oldhouse', 'oldrow', 'oldhouse']]],
      south: [[[-1412, 1054], ['!', 'suzhou2Back']], [[-1440, 1047], ['!', 'oldhome2']], [[-1460, 1044], ['!', 'oldhome2']], [[-1474, 1042], ['!', 'shutter23']],
        [[-1492, 1040], ['!', 'shutter23']], [[-1520, 1038], ['oldhouse', 'oldrow', 'oldhouse']]],
    } }],
    // 前新街 (2017-05 #1–3): old white houses and walls, a red-brick works wall, a small new garden with a pavilion, a
    // three-storey walk-up at 韩衙庄.
    // (B3 fourth re-sweep, 2017-05 #1–3, every way again; real anchors. East side from 大营弄: a red-brick works under a
    // grey gable (#1 left and back), a high wall smothered in ivy over a red brick foot (#1 front, SWEEP_FINDS), then a
    // long peeling white yard wall with little tiled door hoods and one-storey old houses behind it to the bend (#2 left
    // and back). West side: a new 苏式 compound of white halls under tile-capped gables behind hedges and a paved
    // forecourt (#1 right and back); at the bend a small garden, a pavilion, a lake rock, a big tree and a one-storey
    // white house (#2 right; placed after the quarters). Along the west-running end, north: one-storey old white houses
    // behind a yard with a tree, bins and a van (#3 right), one-storey ones on (#3 front); south: one-storey old houses
    // at the bend (#2 front), a three-storey white block with balconies behind a hedge (#3 left and back), one-storey
    // houses on (#3 front). Not the two-storey timber houses and roller-shuttered garages it had.)
    ['前新街', null, { 前新街: {
      // (B3 fifth re-sweep: behind the yard wall by the bend two- and three-storey white houses, ivy up one, 2017-05 #2
      // looking 42°: they hide the works and the five-storey block from there. The hall opposite the works, its gables
      // and timber window, is laid out by itself below, SWEEP_BLOCKS.)
      east: [[[-1082, 1316], ['brick2']], [[-1084, 1292], ['!', 'oldhome23Back']], [[-1087, 1275], ['!', 'oldhome23Back']]],
      west: [[[-1090, 1328], ['!', 'hall1Back']], [[-1093, 1300], ['!']], [[-1096, 1278], ['!']]],
      north: [[[-1104, 1262], ['!']], [[-1118, 1259], ['!', 'oldlowBack']], [[-1138, 1257], ['!', 'oldhome1']]],
      // (Anchors on the lane's own line: the warp folds points a few metres south of it far off along it.)
      south: [[[-1104, 1254], ['!', 'walkup3n']], [[-1128, 1251], ['!', 'oldhome1']]],
    } }],
    // 桃花桥路 (B3 second re-sweep, 全景 2022-09 #1–10; zones by the real point nearest, '!' clearing the real blocks
    // too). East side from 平四路: the long hoarding of the rebuilt quarter, trees behind it (#1, SWEEP_FINDS); a shabby
    // three-storey block with an outside gallery by the lane's mouth (#2); trees behind a low white wall (#3); a row of
    // three-storey new 苏式 blocks, white under grey eaves and balconies, shops below and parking bays before them, to
    // 韩衙庄 (#4–#7); one-storey old houses under the camphors, a non-motor parking strip before them (#8, #9); a car
    // park (#10) and two-storey white shops at 桃花坞大街's corner (#10). West side: three-storey white 公房 behind a low
    // wavy-topped wall and a big tree (#1, #2); a row of new one-storey halls under big gables (#3); one-storey old
    // houses (#4); then to 桃花坞大街 big trees, low white walls and old one-storey houses well back behind them, a green
    // railing along the kerb (#5–#9, SWEEP_FINDS); two-storey shops behind parked cars at the corner (#10). Not the
    // 苏式 gateways, timber restaurants and four-storey flat-roofed blocks it had.
    // (B3 third re-sweep, 韩衙庄 #1 at the lane's mouth, 2022-09: on the east its south corner two- and three-storey
    // shabby houses over little shops; on the west across from it a long two-storey white block, flat-roofed with a
    // railing round the roof, a little back behind the green railing.)
    ['桃花桥路', null, { 桃花桥路: {
      // (B3 fifth re-sweep: south of the lane at about 1320 the long new 苏式 block is laid out by itself below, SWEEP_BLOCKS;
      // the quarter only clears its ground, and builds on from about 1252.)
      east: [[[-1458, 1440], ['!']], [[-1452, 1393], ['!', 'oldblock']], [[-1449, 1373], ['!']], [[-1446, 1320], ['!']], [[-1438, 1252], ['!', 'fanggu']], [[-1434, 1230], ['!', 'fanggu']],
        [[-1427, 1189], ['!', 'oldrow23']], [[-1422, 1160], ['!', 'oldlow']], [[-1408, 1100], ['!']], [[-1403, 1074], ['!', 'suzhou2']]],
      west: [[[-1458, 1428], ['!', 'walkup3']], [[-1451, 1380], ['!', 'hall1']], [[-1447, 1322], ['!', 'oldlow']], [[-1440, 1250], ['!', 'oldlowBack', 'oldwhiteBack']],
        // (B3 fifth re-sweep: opposite 韩衙庄 the one-storey house and the railed two-storey block behind it, SWEEP_BLOCKS.)
        // (桃花坞大街 second road re-sweep 11-07: the two-storey shops stand north of about 1090, 桃花桥路 2022-09 #10
        // looking 257°; the compact map had put them on the corner itself, where 桃花坞大街 #5 looking 257° and #17
        // looking 257° have a big tree and the low white wall.)
        [[-1433, 1202], ['!']], [[-1422, 1150], ['!', 'oldlowBack']], [[-1413, 1104], ['!', 'oldrow2']], [[-1410, 1088], ['!']],
        // (B3 fourth re-sweep, 2022-09 at (-1410,1080) looking 220–250°, 宝城桥街 2019-04 #1 right: the last stretch to
        // 宝城桥街 is the corner's lattice-windowed wall behind a hedge and the green railing, no house on the street.)
        [[-1414, 1066], ['!']]],
    } }],
    // 中街路 from 西墙角 to 桃花坞大街 (B3 second re-sweep, 全景 2022-09 #1–5, 中街路-1巷): the 桃花坞 quarter being rebuilt,
    // a dark green hoarding along both sides under the camphors with nothing to be seen behind but trees (SWEEP_FINDS);
    // on the east the public bike dock and a hedge by the bridge, granite paving, stone balls and trees at 桃坞桥, no
    // kiosk shops; at 西墙角 on the east an open lot with stone balls and a P sign, old white houses well back behind
    // it, a three-storey old block among trees on the west (#5). The corner of 廖家巷 north of 桃花坞大街 on the east, the
    // quarter's hoarding (中街路 #2).
    ['中街路', null, {
      中街路: {
        east: [[[-1088, 945], null], [[-1097, 977], ['!', 'oldwhiteBack']], [[-1105, 1012], ['!']], [[-1118, 1060], ['!']], [[-1129, 1100], ['!']], [[-1134, 1120], ['!']]],
        west: [[[-1094, 945], null], [[-1103, 972], ['!', 'oldblock']], [[-1113, 1010], ['!']], [[-1124, 1060], ['!']], [[-1132, 1100], ['!']], [[-1137, 1120], ['!']]],
      },
      廖家巷: { east: [[[-1139, 1150], ['!']], [[-1144, 1215], null]] },
    }],
    // 廖家巷 in the cell (B3 third re-sweep, 全景 2017-05 #1, #3, 2019-04 #4, 2022-01 #2, #5; from north, real points):
    // east side by 平四路 a lawn behind a green mesh fence, a modern three-storey office of white and grey glass far back
    // (#2); a grey stone-faced wall under trees, a strip of grass (#3, SWEEP_FINDS); a modern white block, glass up a few
    // steps, e-bikes before it (#4); at 大营弄 the corner's forecourt, a guard booth, stone balls and dawn redwoods
    // (大营弄 #5). South of 大营弄 a high whitewashed two-storey old house, one end in scaffolding (#5); at 前新街 a
    // two-storey white gable, an open lot of parked cars (#1). West side by 平四路 white houses with little shops under
    // awnings (#2); estate blocks of five and six storeys behind thick trees (#3); the nursing home's four-storey white
    // block behind its folding gate (ESTATE_GATES), a two-storey tiled house, a row of dawn redwoods (#4); at 韩衙庄 an
    // old two-storey white gable, barred windows, a green cabinet (#5); south of it shabby one-storey houses; at 前新街 a
    // two-storey white house (#1). No shops but by 平四路. Not the timber shopfronts, the 生煎 shop and the six-storey
    // block it had.
    ['廖家巷', null, { 廖家巷: {
      east: [[[-1144, 1172], null], [[-1148, 1222], ['!']], [[-1151, 1262], ['!', 'oldhome2']], [[-1153, 1300], ['!', 'oldhome2b']], [[-1158, 1322], ['!']],
        [[-1162, 1346], ['!']], [[-1167, 1372], ['!', 'modern3']], [[-1173, 1405], ['!']], [[-1181, 1445], ['!', 'modern3Back']]],
      west: [[[-1150, 1172], null], [[-1156, 1225], ['!', 'oldlow']], [[-1159, 1258], ['!', 'oldhome2']], [[-1163, 1295], ['!', 'oldhome2', 'oldlow']], [[-1167, 1322], ['!', 'oldhome2']],
        [[-1170, 1345], ['!', 'flat4']], [[-1177, 1372], ['!', 'flat4', 'oldhome2']], [[-1183, 1425], ['!', 'estateFar']], [[-1192, 1475], ['!', 'oldshop12']]],
    } }],
  ];
  const keepReal = (b) => Array.isArray(b) ? false : b.n != null || b.civic || ((b.s === STYLE.COMMERCIAL || b.s === STYLE.MODERN) && b.h >= 11);
  const bboxOf = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return [x0, y0, x1, y1]; };
  const overlaps = (ring) => {
    const [x0, y0, x1, y1] = bboxOf(ring), R = unflat(ring);
    for (const k of [...quarterKeepOut, ...estateGateGround, ...kaimingPark]) { const K = unflat(k); if (R.some((pt) => pointInRing(pt, K)) || K.some((pt) => pointInRing(pt, R))) return true; }
    for (const q of outBuildings) {
      if (q.gone) continue;
      const [qx0, qy0, qx1, qy1] = bboxOf(q.p);
      if (qx1 < x0 || qx0 > x1 || qy1 < y0 || qy0 > y1) continue;
      const Q = unflat(q.p);
      if (Q.some((pt) => pointInRing(pt, R)) || R.some((pt) => pointInRing(pt, Q))) return true;
    }
    // Nor on water, a lawn or a square.
    for (const list of [waterPolys, green, plazas]) for (const g of list) { const [gx0, gy0, gx1, gy1] = bboxOf(g.p); if (gx1 < x0 || gx0 > x1 || gy1 < y0 || gy0 > y1) continue; const G = unflat(g.p); if (R.some((pt) => pointInRing(pt, G))) return true; }
    return false;
  };
  const lanesOf = (names) => kept.filter((r) => names.has(nameOf(r.n)) && !r.u && !r.b);
  const done = [];
  // (The white-stone ONLY mall seen from 碧凤坊's east end stands across 临顿路, in cell F5: that sweep places it.)
  // The old estates' gates on the streets (ISSUES B114, src/world/estateGates.ts): piers, a canopied side door, a
  // folding gate, a guard booth. Placed before the lanes are lined, so the blocks and yard walls keep off them.
  // Every estate gate the grid sweep finds goes in this list, from the panorama.
  // [name, street, real point of the drive's middle, drive width (m), how far the folding gate is drawn (0..1)]
  const ESTATE_GATES = [
    // 政园小区, 北园路 59号 (全景 2019-04 from (770,1980) looking 300-315°: square grey piers, a curved canopy over the
    // side door on the west, a folding gate half across, a blue booth and notice board; five-storey walk-ups behind).
    ['政园小区', '北园路', [752, 1990], 6, 0.45],
    // 草桥实验小学 on 草桥弄 (E6, 全景 2022-11 #2: a folding gate between stone piers, the guard's room, the name on a
    // granite tablet; B115). A school, not an estate, but the gate is the same kind of thing.
    ['草桥实验小学', '草桥弄', [283, -310], 5, 0.6],
    // The school gates on 元和路 (E6, the user 11-04: school gates too; B119), facing each other: 江苏省苏州第一中学's
    // on the north side between tall grey stone piers with ball lamps, iron gates behind (全景 2019-04 from (466,-340)
    // looking 358°); 苏州国际预科学校's on the south side, a folding gate between brick piers (looking 176°).
    ['苏州第一中学', '元和路', [466, -326], 7, 0.3],
    ['苏州国际预科学校', '元和路', [466, -355], 6, 0.6],
    // D3 (B122): on 大王家巷's north side, green iron gates through a three-storey white block, the playground behind
    // (全景 2017-05 大王家巷 #2 looking 339°). OSM puts 苏州敬文实验小学 just north of it; the name is ours, not read.
    ['苏州敬文实验小学', '大王家巷', [-192, 1189], 5, 0.85],
    // E3 (B123): 苏州市第三中学 on 谢衙前's north side, a folding gate between grey stone piers, the name on a tablet
    // (全景 2017-05 谢衙前 #3 looking 349°).
    ['苏州市第三中学', '谢衙前', [194, 1146], 6, 0.75],
    // B3 third re-sweep: a nursing home's gate on 廖家巷's west side, a folding gate drawn most of the way across between
    // piers, its four-storey white block behind with 护理院 along the top (全景 2019-04 廖家巷 #4 looking 257°; the
    // name only as far as it can be read).
    ['护理院', '廖家巷', [-1177, 1367], 6, 0.8],
    // D5 spot-check 11-10: the 老年大学 gate on the west of 庆元坊's arm north to 马医科 (brought back to the map), a folding
    // gate by a granite name wall over a hedge, the white-tiled guard's room north of it (全景 2014-05 庆元坊 #1 looking
    // 259°, 169°; the name only as far as it can be read).
    ['老年大学', '', [-459, -47], 6, 0.6],
  ];
  for (const [name, street, [rx, ry], width, drawn] of ESTATE_GATES) {
    const F = streetFrameAt(street, rx, ry);
    if (!F) { done.push(`${name}大门：没有${street}`); continue; }
    const half = width / 2, w0 = F.w0;
    // The gate and its booth's ground, and a drive in: cleared, paved, kept clear of trees and parked cars.
    const cleared = clearSite(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.2, w0 + 4), keepReal) + clearSite(rectRing(F, -half, half, w0, w0 + 14), keepReal);
    const drive = rectRing(F, -half, half, w0, w0 + 14);
    addPlaza({ p: signedArea(unflat(drive)) > 0 ? drive : unflat(drive).reverse().flat() });
    civicKeepOut.push(rectRing(F, -half - 2.6, half + 2.8, w0 - 0.5, w0 + 14));
    estateGateGround.push(rectRing(F, -half - 2.8, half + 3.0, w0 - 0.5, w0 + 14));
    // (Blocks reaching onto it go too, whatever their middle: the shops' rows stood against the piers.)
    const G = unflat(rectRing(F, -half - 2.6, half + 2.8, w0, w0 + 6));
    for (const b of outBuildings) if (!b.gone && !b.civic && b.n == null && (unflat(b.p).some((pt) => pointInRing(pt, G)) || G.some((pt) => pointInRing(pt, unflat(b.p))))) b.gone = true;
    const [gx, gy] = F.at(0, w0);
    estateGates.push(r1(gx), r1(gy), r3(F.ang), width, nameIndex(name), drawn);
    // (The drive through the gate and the lanes behind it are the estate's: gated, no town traffic, as the panorama's
    // 禁止驶入 board has it. 无名41 ran through 政园小区's gate: the cars stuck at the folding gate, 汽车不连通, and the
    // gate stood on its carriageway. Flooded over the car lanes sharing points behind it, not past a street of a
    // higher class nor beyond 600 m: then only the drive itself.)
    const line = [...F.at(-half, w0 + 0.5), ...F.at(half, w0 + 0.5)];
    const isLane = (r) => !r.u && !r.b && r.k === 2 && !r.nt;
    const through = kept.filter((r) => isLane(r) && r.w >= 3 && segsCross(r.p, line));
    if (through.length) {
      // (Points behind the gate line only: lanes meeting the drive out on the street stay open.)
      const vk = (r) => { const s = new Set(); for (let i = 0; i < r.p.length; i += 2) if (F.uw(r.p[i], r.p[i + 1])[1] > w0 + 0.5) s.add(`${r.p[i]},${r.p[i + 1]}`); return s; };
      const inside = new Set(through), todo = [...through];
      let len = 0;
      while (todo.length && len <= 600) {
        const r = todo.pop(), V = vk(r);
        for (let i = 0; i + 3 < r.p.length; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
        for (const o of kept) if (!inside.has(o) && isLane(o) && !nameOf(o.n) && [...vk(o)].some((k) => V.has(k))) { inside.add(o); todo.push(o); }
      }
      const gated = len <= 600 ? [...inside] : through;
      for (const r of gated) r.nt = 1;
      done.push(`${name}大门 门里 ${gated.length} 段${len > 600 ? '（超 600 m，只封门口那段）' : ''}`);
    }
    done.push(`${name}大门 清 ${cleared}`);
  }
  // Yellow box markings (黄色网状线, no stopping; ISSUES R62) where the panoramas show them, painted by markings.ts:
  // [where, street, real middle, length along the street (m), width across (null: the carriageway's, kerb to kerb
  // less 0.3 m each side)]. On a street of two carriageways each gets one.
  const YELLOW_BOXES = [
    // C6: 养育巷 across 花街巷 and 富郎中巷, the whole crossing (全景 2019-04 花街巷 #6).
    ['养育巷花街巷口', '养育巷', [-766, -537], 11, null],
    // F3: 白塔东路 across 园林路's mouth (全景 2019-04 园林路 #1, 白塔东路 #13); before the hotel's drive (#5–6).
    ['白塔东路园林路口', '白塔东路', [549, 1024], 9, null],
    ['书香府邸门口', '白塔东路', [826, 1079], 9, null],
    // B3 re-sweep: 桃花坞大街 at the mouth of the lane north into the estates (全景 2022-09 #7, #15, #16).
    // (Second road re-sweep 11-07: along the kerb only, not across the carriageways: on the north at the lane's mouth
    // (#7 looking 76°, 346°, #15 looking 256°, 346°), two little ones in the parking strip on the south before the two-
    // storey houses (#16 looking 166°, 256°, #6 looking 77°); none before the garage (#15 looking 166°). [.., true: against
    // the kerb on the real point's side, the nearest carriageway only.])
    ['桃花坞大街侧巷口', '桃花坞大街', [-1318, 1086], 9, 2.4, true],
    // (And on into the lane's mouth past the kerb, where #7 looking 346° and #15 looking 346° have it at their feet: a
    // number for `kerb`, metres on out past it.)
    ['桃花坞大街侧巷口里', '桃花坞大街', [-1318, 1088], 5, 4, 5.3],
    ['桃花坞大街南停车带东', '桃花坞大街', [-1338, 1072.5], 4, 2.2, true],
    ['桃花坞大街南停车带西', '桃花坞大街', [-1349, 1070.5], 4, 2.2, true],
    ['桃花坞大街南停车带西头', '桃花坞大街', [-1362, 1068], 4, 2.2, true],
    // B3 second re-sweep: 桃花桥路 across 韩衙庄's mouth (全景 2022-09 #7).
    ['桃花桥路韩衙庄口', '桃花桥路', [-1430, 1201], 10, null],
  ];
  for (const [where, street, [rx, ry], len, wid, kerb] of YELLOW_BOXES) {
    const [mx, my] = warp(rx, ry);
    const near = [];
    for (const r of kept) {
      if (nameOf(r.n) !== street || r.u || r.b) continue;
      let best = null;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
        if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
      }
      if (best && best.d < 14) near.push(best);
    }
    near.sort((a, b) => a.d - b.d);
    const boxes = kerb ? near.slice(0, 1) : near.filter((q, i) => i === 0 || (Math.abs(Math.cos(q.ang - near[0].ang)) > 0.9 && Math.hypot(q.x - near[0].x, q.y - near[0].y) > 3)).slice(0, 2);
    for (const q of boxes) {
      // (Against the kerb: moved out from the carriageway's line to the side the real point is on.)
      const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((mx - q.x) * -uy + (my - q.y) * ux) || 1, o = kerb ? side * (q.w / 2 - 0.3 - wid / 2 + (typeof kerb === 'number' ? kerb : 0)) : 0;
      yellowBoxes.push(r1(q.x - uy * o), r1(q.y + ux * o), r3(q.ang), len, r1(wid ?? q.w - 0.6));
    }
    done.push(boxes.length ? `${where}网状线${boxes.length > 1 ? ' ×2' : ''}` : `${where}网状线：没有${street}`);
  }
  // Other road paint (B3 second re-sweep; markings.ts paintMarks): a zebra crossing away from any signal, straight
  // across the street (kind 0: [kind, street, real middle, its depth along the street]); a yellow box along a kerb, a
  // non-motor parking strip (1), or the yellow zigzag before a bus stop (2) ([kind, street, real from, real to, width
  // across]; the side the real points are on).
  const PAINT_MARKS = [
    // 桃花桥路: a zebra by the lane's mouth south of the hoarding (#2); the zigzag before the bus stop on the east by
    // 韩衙庄 (#7); yellow non-motor parking strips under the camphors, the east side south of 韩衙庄 (#8) and the west
    // side either side of it (#7, #8).
    [0, '桃花桥路', [-1452, 1404], 4],
    [2, '桃花桥路', [-1432, 1244], [-1429, 1226], 2.2],
    [1, '桃花桥路', [-1418, 1186], [-1413, 1160], 1.6],
    [1, '桃花桥路', [-1440, 1218], [-1435, 1176], 1.6],
    // (B3 third re-sweep) 大营弄 west of the new houses (全景 2022-09 #1–5): a dashed yellow centre line, a white diamond
    // ahead of the zebra at 廖家巷 on the side leaving it (#5 looking east), the zebra across the junction's mouth (#5).
    [3, '大营弄', [-990, 1368], [-1150, 1332]],
    [4, '大营弄', [-1112, 1340], 1.4, 1.4],
    [0, '大营弄', [-1153, 1332], 4],
    // (B3 fifth re-sweep) 桃花桥路 coming south to 桃花坞大街 (2022-09 #10 looking 167°): a white straight-on arrow in
    // its one lane before the stop line ([7, street, real point, real point the way of travel, arrow mask (2 straight)]).
    // (Painted here, not by the junction's lane rule, which paints none in a lane going every way: turnLanes.ts.)
    // (Just ahead of the panorama's point: the compact map has the stop line five metres on.)
    [7, '桃花桥路', [-1402, 1082], [-1400, 1070], 2],
    // (B3 桃花坞大街 road re-sweep 11-07) A zebra across both carriageways some thirty metres east of 桃花桥路 (2022-09
    // #17 looking 77°, right ahead), and one across 廖家巷's mouth (#11 looking 350°).
    [0, '桃花坞大街', [-1378, 1075], 4],
    [0, '桃花坞大街', [-1378, 1064], 4],
    [0, '廖家巷', [-1163, 1137], 4],
    // (#11 stands on the junction's west crossing, 2022-09 #11 looking 80° and 350°: the zebra runs on west under it.)
    [0, '桃花坞大街', [-1149, 1129], 4],
    [0, '桃花坞大街', [-1151, 1121], 4],
    // (Second road re-sweep 11-07) Straight-on arrows in the westbound lane west of 中街路 (2022-09 #11 looking 260°) and
    // east of the side lane (#16 looking 76°).
    [7, '桃花坞大街', [-1165, 1127.3], [-1178, 1124], 2],
    [7, '桃花坞大街', [-1327, 1082], [-1339, 1079.6], 2],
  ];
  for (const [kind, street, p0, p1, wid] of PAINT_MARKS) {
    const near = (mx, my) => {
      let best = null;
      for (const r of kept) {
        if (nameOf(r.n) !== street || r.u || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), [px, py, d] = closestOnSegment(mx, my, ax, ay, bx, by);
          if (!best || d < best.d) best = { d, x: px, y: py, ang: Math.atan2(by - ay, bx - ax), w: r.w };
        }
      }
      return best && best.d < 14 ? best : null;
    };
    if (kind === 3) {
      // Along every piece of the street between the two points' feet.
      const a = warp(...p0), b = warp(...p1), D = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / D, dy = (b[1] - a[1]) / D;
      let n = 0;
      for (const r of kept) {
        if (nameOf(r.n) !== street || r.u || r.b) continue;
        for (let j = 0; j + 3 < r.p.length; j += 2) {
          const [ax, ay, bx, by] = r.p.slice(j, j + 4), ta = (ax - a[0]) * dx + (ay - a[1]) * dy, tb = (bx - a[0]) * dx + (by - a[1]) * dy;
          const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(D, Math.max(ta, tb));
          if (hi - lo < 1 || closestOnSegment((ax + bx) / 2, (ay + by) / 2, a[0], a[1], b[0], b[1])[2] > 14) continue;
          const f0 = (lo - ta) / (tb - ta), f1 = (hi - ta) / (tb - ta), mx = ax + (bx - ax) * (f0 + f1) / 2, my = ay + (by - ay) * (f0 + f1) / 2;
          paintMarks.push(3, r1(mx), r1(my), r3(Math.atan2(by - ay, bx - ax)), r1(Math.abs(f1 - f0) * Math.hypot(bx - ax, by - ay)), 0);
          n++;
        }
      }
      done.push(`${street}中心虚线 ${n} 段`);
      continue;
    }
    if (kind === 7) {
      // In the lane of travel from p0 toward p1: the middle of the motor lane right of the centre line (the parking
      // strip, where there is one, left out).
      const a = warp(...p0), b = warp(...p1), q = near(...a);
      if (!q) { done.push(`${street}导向箭头：没有路`); continue; }
      let tx = Math.cos(q.ang), ty = Math.sin(q.ang);
      if (tx * (b[0] - a[0]) + ty * (b[1] - a[1]) < 0) { tx = -tx; ty = -ty; }
      const pkRoad = kept.find((r) => nameOf(r.n) === street && r.pk), lane = (q.w / 2 - (pkRoad ? 2.2 : 0)) / 2;
      paintMarks.push(7, r1(q.x + ty * lane), r1(q.y - tx * lane), r3(Math.atan2(ty, tx)), 4.5, wid);
      done.push(`${street}导向箭头`);
      continue;
    }
    if (kind === 4) {
      const q = near(...warp(...p0));
      if (q) paintMarks.push(4, r1(q.x - Math.sin(q.ang) * p1), r1(q.y + Math.cos(q.ang) * p1), r3(q.ang), 3, wid);
      done.push(q ? `${street}菱形预告` : `${street}菱形预告：没有路`);
      continue;
    }
    if (kind === 0) {
      const q = near(...warp(...p0));
      if (q) paintMarks.push(0, r1(q.x), r1(q.y), r3(q.ang), p1, r1(q.w - 0.6));
      done.push(q ? `${street}斑马线` : `${street}斑马线：没有路`);
      continue;
    }
    const a = warp(...p0), b = warp(...p1), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = near(...m);
    if (!q) { done.push(`${street}路面黄线：没有路`); continue; }
    const ux = Math.cos(q.ang), uy = Math.sin(q.ang), side = Math.sign((m[0] - q.x) * -uy + (m[1] - q.y) * ux) || 1;
    const len = Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uy), o = side * (q.w / 2 - 0.3 - wid / 2);
    // (Turned so the kerb is on its left, +w in markings.ts.)
    paintMarks.push(kind, r1(q.x - uy * o), r1(q.y + ux * o), r3(side > 0 ? q.ang : q.ang + Math.PI), r1(len), wid);
    done.push(`${street}${kind === 1 ? '非机动车停车框' : '公交站折线'}`);
  }
  // A bridge's wide paved terraces either side beyond its pavements, a granite balustrade along their outer edge, the
  // water out of sight behind it (B3 fifth re-sweep; terrain.ts makes them decks level with the pavements): [street,
  // terrace width (m)]. 中街路's 桃坞桥 (全景 2022-09 中街路 #3 looking 76° and 256°, 桃花坞大街 #18 looking 160°): brick
  // paving some 7 m out on either side, bins, e-bikes and a lamp on it, the balustrade at its edge.
  for (const [street, real, width] of [['中街路', [-1128, 1104], 6]]) {
    const [qx, qy] = warp(...real);
    const decks = kept.filter((r) => nameOf(r.n) === street && r.b && !r.u && r.p.length >= 4 && unflat(r.p).some(([x, y]) => Math.hypot(x - qx, y - qy) < 25));
    let n = 0;
    for (const r of decks) {
      const [ax, ay] = r.p.slice(0, 2), [bx, by] = r.p.slice(-2), L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
      const reach = r.w / 2 + frontOf(r), hw = width / 2;
      for (const side of [1, -1]) {
        // (Left of a→b is side 1.) Not toward the street's other carriageway beside it.
        const nx = -uy * side, ny = ux * side;
        if (decks.some((q) => q !== r && closestOnSegment((ax + bx) / 2 + nx * 4, (ay + by) / 2 + ny * 4, ...q.p.slice(0, 2), ...q.p.slice(-2))[2] < 4)) continue;
        const o = reach + hw, ext = 3;
        const p0 = [ax - ux * ext + nx * o, ay - uy * ext + ny * o], p1 = [bx + ux * ext + nx * o, by + uy * ext + ny * o];
        // (Its outer edge on the left: the balustrade side.)
        const [s0, s1] = side > 0 ? [p0, p1] : [p1, p0];
        bridgeWalks.push(...[...s0, ...s1].map(r1), hw);
        n++;
      }
    }
    done.push(`${street}桥两侧砖铺平台 ${n}`);
  }
  // Parking bays painted on a lot off the street (B3 fifth re-sweep; markings.ts paintMarks kind 5): any lot, given as
  // a ring of real points; the bays stand in rows along its first edge (a→b), the first row against it, then a 6 m
  // aisle and two rows back to back, and so on while they fit inside the ring. Each bay at its real size, [where, real
  // ring, { w across, d deep, look 0 yellow-filled with white lines between, 1 white outline only }].
  const LOT_BAYS = [
    // 桃花坞大街's north-east corner at 中街路 (全景 2020-03 #4 looking 353°): a little lot between the corner and the old
    // white block, four or five bays painted yellow with white lines between them and a white word in each, nose-in
    // from the street with a strip of paving before them, a notice board and trees behind.
    ['桃花坞大街中街路口停车场', [[-1130, 1135.5], [-1120, 1135.8], [-1120, 1146], [-1130, 1146]], { w: 2.5, d: 5, look: 1 }],
    // Across 廖家巷's mouth west of it (2022-09 #11 looking 350°, 中街路 #2 looking 345°): the brick forecourt before the
    // old white houses, bays marked out in yellow lines, nose-in from the street.
    ['廖家巷口停车场', [[-1158, 1133.5], [-1146, 1135], [-1146, 1141], [-1158, 1140]], { w: 2.5, d: 5, look: 1 }],
  ];
  for (const [where, ring, { w = 2.5, d = 5, look = 0 } = {}] of LOT_BAYS) {
    const R = ring.map(([x, y]) => warp(x, y));
    const [a, b] = R, L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    // Inward: toward the ring's middle.
    const cx = R.reduce((t, p) => t + p[0], 0) / R.length, cy = R.reduce((t, p) => t + p[1], 0) / R.length;
    const sgn = ((cx - a[0]) * -uy + (cy - a[1]) * ux) > 0 ? 1 : -1, nx = -uy * sgn, ny = ux * sgn;
    const inside = (x, y) => pointInRing([x, y], R);
    let n = 0;
    // Row lines: 0, then pairs after each 6 m aisle.
    for (let row = 0; row < 12; row++) {
      const off = row === 0 ? 0 : d + 6 + (row - 1) * d + Math.floor((row - 1) / 2) * 6;
      let put = 0;
      for (let u = 0; u + w <= L + 0.01; u += w) {
        const corners = [[u, off], [u + w, off], [u + w, off + d], [u, off + d]].map(([p, q]) => [a[0] + ux * p + nx * q, a[1] + uy * p + ny * q]);
        if (!corners.every(([x, y]) => inside(x, y) || closestOnSegment(x, y, a[0], a[1], b[0], b[1])[2] < 0.05)) continue;
        const mx = a[0] + ux * (u + w / 2) + nx * (off + d / 2), my = a[1] + uy * (u + w / 2) + ny * (off + d / 2);
        // (Kind 5 a yellow bay, 6 a white-outlined one: along the row its width, across it its depth.)
        paintMarks.push(look ? 6 : 5, r1(mx), r1(my), r3(Math.atan2(uy, ux)), w, d);
        put++; n++;
      }
      if (!put && row > 0) break;
    }
    done.push(`${where}车位 ${n}`);
  }
  return { STYLE_OF, sidesOf, zoned, zoneAt, sideKey, quarterKeepOut, estateGateGround, lateWalls, estateWalls,
    QUARTERS, keepReal, bboxOf, overlaps, lanesOf, done };
}
