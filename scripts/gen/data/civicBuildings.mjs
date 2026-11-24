// Lists of civicBuildings.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

// ---------- 医院、派出所、消防站 (ISSUES B76) ----------
// Their own buildings as the 百度全景 shows them, outside only (the user, 10-18; what goes on inside is phase 7). The
// compact map's frontages stand on the back of the pavement, so each is put up as the landmarks were (B60): a stretch of
// the street's frontage at the real place cleared, the building set back behind a forecourt where the duty vehicles
// park; no shops in it, white. What marks it out is drawn by dutySites.ts along the wall that faces the street (a
// hospital's name on the roof in red, a red cross and 急诊; a police station's blue band with 公安 POLICE; the fire
// station's blue canopy over red engine doors). `at`: the real place (full-size map metres), `street` the one it faces;
// `size`: [along the street, deep, high, forecourt] (half size or so, as the blocks are). Police `look`: 1 the 观前 band
// with the words, 2 blue bands only (大石头巷: no sign seen from the street).
export const DUTY_SITES = [
  // 十梓街 2020-03: a long white block behind a forecourt, the name in red characters along the roof, a red name wall.
  { k: 0, name: '苏州大学附属第一医院', at: [931, -745], street: '十梓街', size: [40, 16, 16, 11], cars: [0, 0], wall: true },
  // 道前街 2022-09: white and blue glass behind the camphors.
  { k: 0, name: '苏州市立医院', at: [-300, -895], street: '道前街', size: [30, 14, 19, 9], cars: [0] },
  // 白塔西路 2019-04: white with blue glass curtain walls above, railings, rows of e-bikes.
  { k: 0, name: '苏州市立医院东区', at: [186, 975], street: '白塔西路', size: [28, 14, 16, 8], cars: [0] },
  // 景德路 2020-03: low white blocks behind the trees and railings.
  { k: 0, name: '苏州大学附属儿童医院', at: [-1106, 45], street: '景德路', size: [28, 13, 15, 8], cars: [0] },
  // 西二路 2022-01: a tiled gatehouse, white blocks behind.
  { k: 0, name: '苏州市第五人民医院', at: [-368, -2248], street: '西二路', size: [26, 13, 15, 8], cars: [0] },
  // 皮市街 2019-04, by 白塔西路: three storeys of white, a blue band along the top of the ground floor, 公安, the badge, POLICE.
  { k: 1, name: '观前派出所', at: [-18, 872], street: '皮市街', size: [16, 10, 11, 5], cars: [1, 1], look: 1 },
  // 大石头巷 at 三山巷 2014, 2019: three storeys of white with blue bands at the floors (大石头巷21号, the city's list).
  { k: 1, name: '沧浪派出所', at: [-322, -580], street: '大石头巷', size: [14, 9, 10, 4.5], cars: [1], look: 2 },
  // 因果巷 2016-19: a five-storey white block, along its foot a blue canopy with 人民消防为人民 in red and the badge.
  { k: 2, name: '因果巷消防站', at: [-200, 446], street: '因果巷', size: [26, 12, 17, 8], cars: [2, 2] },
];
