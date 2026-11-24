// Lists of cityWallsAndGates.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

// ---------- the rest of the city walls, from OSM (ISSUES B75) ----------
// What still stands of the walls, as OSM draws it (barrier=city_wall, each checked on the satellite): north of 阊门
// along the moat; 胥门 either side of the gate; 平门 west and round the corner, and a little way east; north of 娄门,
// whose gate tower stands at its south end (百度全景 2019-04 from 娄门桥); the long stretch west of 齐门 with its
// bastions (马面); east from 盘门's barbican along the inner canal; the south-east corner. Each is its outline's centre
// line through the warp, carried through its gate's base, and cut where it would stand on a street. People climb
// them by stairs (马道) against the town side (WALL_STAIR, as STAIR in src/world/ramparts.ts).
export const OSM_WALLS = [
  { name: '阊门', ways: [783426392], gate: '阊门' },
  { name: '胥门', ways: [802089957, 802089956], gate: '胥门' },
  { name: '平门', ways: [1145006308], gate: '平门' },
  { name: '娄门', ways: [1145006306], gate: '娄门', newGate: 15 },
  { name: '齐门西', ways: [1145006307] },
  { name: '盘门', ways: [454323098], barbican: true },
  { name: '东南城角', ways: [1145006305] },
];
