// Lists of moatCrossings.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

// ---------- the moat bridges ----------
// The streets leave the town over the moat (外城河) on modern bridges, not stone humps: a flat
// concrete deck on a few piers carrying the street's lanes and lines, a raised pavement along
// each side, a parapet of granite posts with carved panels between (栏板望柱) or with black iron
// lattice, and lamps (百度全景, 2019-22). A divided road crosses on one deck, its carriageways
// side by side with a railing, flower boxes or only the double yellow line between them, and the
// non-motor lanes often railed off. 平门桥 and 阊门's bridge have covered walkways (廊) along both
// sides, as 人民桥 has; 齐门大桥 is a steel tied arch. 万年桥 at 胥门, for people only, really is a
// stone bridge of three arches (卫星图) and stays one; 人民桥 is laid out above.
// parapet: 'stone' or 'lattice'; median: what divides a divided road's carriageways ('rail', 'planters',
// or the double yellow line); fence: the non-motor lanes railed off; lamps: 'arm' (single-arm street
// lamps) or 'lantern' (宫灯); corridor: covered walkways in place of the pavements; arch: tied arches.
export const MOAT_BRIDGES = [
  { road: '景德路', bridge: '景德桥', parapet: 'stone', lamps: 'arm' },
  // (金门路's bridge is 南新桥: OSM, 全景 2022-09; ISSUES R40. Its name goes on the map: `poi`.)
  { road: '金门路', bridge: '南新桥', parapet: 'stone', lamps: 'lantern', poi: true },
  { road: '西中市', bridge: '阊门吊桥', corridor: true },
  { road: '清塘路', bridge: '惠济桥', parapet: 'stone', median: 'rail', lamps: 'arm' },
  { road: '人民路', north: true, bridge: '平门桥', corridor: true, median: 'rail' },
  { road: '齐门路', bridge: '齐门大桥', parapet: 'lattice', arch: true, lamps: 'arm' },
  { road: '东北街', bridge: '娄门桥', parapet: 'stone', fence: true, lamps: 'arm' },
  { road: '干将东路', bridge: '相门桥', parapet: 'lattice', median: 'planters', fence: true, lamps: 'arm' },
  { road: '十全街', parapet: 'lattice', lamps: 'lantern' },
  { road: '竹辉路', bridge: '竹辉桥', parapet: 'lattice', lamps: 'arm' },
  { road: '南园北路', bridge: '南园桥', parapet: 'lattice', median: 'rail', fence: true, lamps: 'arm' },
  { road: '新市路', bridge: '新市桥', parapet: 'stone', lamps: 'arm' },
  { road: '道前街', bridge: '姑胥桥', parapet: 'stone', median: 'planters', fence: true, lamps: 'lantern' },
  { road: '干将西路', bridge: '干将桥', parapet: 'lattice', median: 'planters', fence: true, lamps: 'arm' },
];
