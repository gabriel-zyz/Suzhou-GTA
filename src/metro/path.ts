// Coordinates are metres in the currently occupied platform's frame.
export const side = (i: number) => (i % 2 ? -1 : 1);
export const lane = (i: number) => 24.5 + 5 * Math.floor(i / 2);
export const opposite = (x: number, z: number) => ({ x: -x, z: 64 - z });
// Island platform. The occupied face has its track centre on z = 0 and the
// other face on z = ISLAND. Both trains keep the island on their left, so the
// near train runs towards -x. The stair core stands on the island's axis:
// a flight climbs towards +x, then a level corridor crosses above the far
// track to the ticket hall. Coordinates named canonical are those of face A.
// Sign of a train's travel along x at the occupied face.
export const RUN = -1;
export const ISLAND = 12.2;
export const MID = ISLAND / 2;
export const RAMP = -11.5;
export const EDGE = 1.94;
// Walkable half-length of the island; only the middle of the car is open.
export const PLATFORM_END = 59.25;
// Half-lengths of a 4-car (Line 1) and 6-car train. Every door of the train is
// usable; the cab partition stands 2.5 m inside each nose.
export const SHORT_HALF = 40;
export const LONG_HALF = 60;
export const carReach = (line: number) => (line === 1 ? SHORT_HALF : LONG_HALF) - 2.5;
const CORE_END = 3.5;
// Benches back to back on the axis, halfway between two columns (2.5 + 5k),
// and none in the run-out at the foot of the stair.
export const benches = [25, -20, 45, -40];
// Tactile guide in the paid area. It runs down the corridor from the hall
// mouth and turns at the head of the flight onto the fixed stair, between the
// escalator and the railing, instead of running on into the end wall. A
// warning tile lies across the stair before its top and bottom treads.
// Segments are [x0, z0, x1, z1]; tiles are centred boxes, y is the floor.
export const GUIDE_Z = MID + 0.6;
export const guideLines = [
  [2, 22, 2, GUIDE_Z],
  [2, GUIDE_Z, RAMP + 12.45, GUIDE_Z],
] as const;
export const guideTiles = [
  { x: RAMP + 12.25, z: GUIDE_Z, dx: 0.4, dz: 1, y: 6 },
  { x: RAMP - 0.5, z: GUIDE_Z, dx: 0.4, dz: 1, y: 0 },
] as const;
export const otherFace = (x: number, z: number) => ({ x: -x, z: ISLAND - z });
const onRamp = (x: number, z: number) => x >= RAMP - 0.35 && x < 0.92 && Math.abs(z - MID) < 1.5;
/** Columns stand on the island's axis every 5 m, between two doors, but
 * none within 5.5 m of either end of the stair core: walkers come off the
 * escalator and round the core there (B254). */
export const hasColumn = (x: number) => Math.abs((((x - 2.5) % 5) + 5) % 5) < 1e-6 && (x < RAMP - 5.5 || x > CORE_END + 5.5);
export const inCore = (x: number, z: number) => x >= RAMP && x <= CORE_END && Math.abs(z - MID) < 1.5;
const onBridge = (x: number, z: number) => Math.abs(x - 2) < 1.08 && z > MID - 1.08;
/** The corridor passes above the far aisle. Which of the two floors a walker
 * stands on follows from the flight they last used. Canonical coordinates. */
export function level(x: number, z: number, upper: boolean) {
  if (z >= ISLAND - 1.58) return true;
  if (onRamp(x, z)) return x - RAMP > 6;
  return upper;
}
function drop(x: number, z: number, upper: boolean) {
  // Below the corridor lies the far face's aisle, its doors and car: the
  // occupied car itself once face B is turned into these coordinates.
  if (z >= ISLAND - 1.58) return upper ? 6 : 0;
  if (onRamp(x, z)) return Math.max(0, Math.min(6, (x - RAMP) * 0.5));
  return upper && Math.abs(x - 2) < 1.5 && z > MID - 1.5 ? 6 : 0;
}
// Schematic allocation from each station's floor plan. Even bays face the
// lower edge of the plan. Runs are compressed corridor lengths in game metres.
export interface Branch {
  number: string;
  bay: number;
  run: number;
  lift?: boolean;
  scale?: number;
  belts?: number;
}
function plan(...labels: string[]): Branch[] {
  return labels.flatMap((label, bay) => {
    if (!label) return [];
    const [number, run, mode] = label.split('/');
    return [{ number, bay, run: Number(run || 0), lift: mode === 'lift' }];
  });
}
export const layouts: Record<string, Branch[]> = {
  苏州火车站: plan('4', '2a', '', '', '', '', '3', '1a'),
  养育巷: plan('1', '3', '', '', '', '', '', '2/3'),
  乐桥: plan('8/6', '7/9', '1/3', '6/8', '2/4', '5', '3/5', '4/3'),
  临顿路: plan('', '5/12', '', '', '4/3', '3/4', '1/7', '2/6'),
  相门: plan('2', '1', '', '', '', '', '3/2'),
  北寺塔: plan('5', '4', '', '3/2', '', '', '1/4'),
  察院场: plan('5', '4/2', '', '3', '1A/3', '', '1B/5', '2/3'),
  三元坊: plan('4', '3', '', '', '', '', '1', '2'),
  南门: plan('6/5', '5/7', '7/4', '4/4/lift', '8/3', '3/3', '1', '2/2'),
  南园北路: plan('1/6', '4/14', '', '', '', '', '2', '3/7'),
  拙政园苏博: plan('', '3/3', '', '', '', '', '1/2', '2/10'),
  悬桥巷: plan('', '2/4', '', '', '', '', '1/10'),
  望星桥苏大: plan('', '4/6', '', '', '3/4', '', '', '2/2/lift'),
};
export function height(
  x: number,
  z: number,
  branches: Branch[],
  reverse: boolean,
  car = 12,
  upper = true,
  faceB = false,
) {
  if (faceB) ({ x, z } = otherFace(x, z));
  // The rail halls (z > 12.38) lie beside the island in plan; on the island
  // itself the platform runs on to its end walls (B254).
  if (branches === layouts.苏州火车站 && z > ISLAND - 1.58) {
    if (Math.abs(x) >= 30) return 12 + Math.min(6, Math.max(0, (Math.abs(x) - 66) * 0.5));
    if (z > 41.6) return 6;
  }
  const passage = passageAt(x, z, branches, reverse);
  if (passage?.clear) return 6 + (passage.exit ? Math.max(0, Math.min(6, (Math.abs(z - 32) - 2.4) * 0.5)) : 0);
  const lower = z > 32 ? drop(-x, 64 - z, upper) : drop(x, z, upper);
  if (z < 22 || z > 42 || Math.abs(x) < 14) return lower;
  const i = exitAt(x, z, branches, reverse);
  if (branches[i]?.lift) return Math.abs(x) >= 26 + branches[i].run ? car : 6;
  return lower + Math.max(0, Math.min((Math.abs(x) - 14 - (branches[i]?.run ?? 0)) * 0.5, 6));
}
export function exitAt(x: number, z: number, branches: Branch[], reverse: boolean) {
  // Gallery coordinates can share a lane number with a regular entrance
  // over 100 metres away. Never resolve that lane inside a walkable link.
  if (passageAt(x, z, branches, reverse)?.clear) return -1;
  const p = reverse ? opposite(x, z) : { x, z };
  return branches.findIndex(({ bay, scale }) => p.x * side(bay) > 0 && Math.abs(p.z - lane(bay)) < clearWidth(scale));
}
const clearWidth = (scale = 1) => scale * 1.5 - 0.42;
function escalatorLane(x: number, z: number, b: Branch, reverse: boolean) {
  const ahead = Math.abs(x) - 14 - b.run;
  if (!b.belts || ahead < -0.17 || ahead > 12.26) return;
  const u = ((lane(b.bay) - 32 - (z - 32) * (reverse ? -1 : 1)) * side(b.bay)) / (b.scale ?? 1);
  return b.belts === 1 ? { gap: u - 0.307, dir: 1 } : { gap: Math.abs(u) - 0.685, dir: Math.sign(u) };
}
export function streetBelt(x: number, z: number, branches: Branch[], reverse: boolean) {
  if (Math.abs(x) < 13.7 || z < 22 || z > 42) return 0;
  const b = branches[exitAt(x, z, branches, reverse)];
  if (!b?.belts) return 0;
  const lane = escalatorLane(x, z, b, reverse);
  return lane && lane.gap > 0 ? Math.sign(x) * lane.dir * beltSpeed : 0;
}
export const beltSpeed = 0.48;
export const onBelt = (x: number, z: number) =>
  MID - z > 0.52 && MID - z < 1.08 && x >= RAMP - 0.09 && x < RAMP + 12.17;
export const atDoor = (x: number) => Math.abs(x - 5 * Math.round(x / 5)) < 0.51;
export function walkable(
  x: number,
  z: number,
  branches: Branch[],
  reverse: boolean,
  transfer: boolean,
  aboard: boolean,
  open: boolean,
  upper = false,
  faceB = false,
  reach = 17.2,
) {
  // The car and both sets of doors belong to the occupied face.
  if (z < EDGE && !upper) {
    if (Math.abs(x) > reach || z < -0.53) return false;
    if (open && atDoor(x)) return true;
    return aboard && z < (atDoor(x) ? 1.09 : 0.51);
  }
  if (aboard && !open) return false;
  if (faceB) ({ x, z } = otherFace(x, z));
  if (!aboard && branches === layouts.苏州火车站 && z > ISLAND - 1.58) {
    const inside = railWalk(x, z);
    if (inside !== undefined) return inside;
  }
  if (!aboard && passageAt(x, z, branches, reverse)?.clear) return true;
  if (z < 22.32) {
    if (z >= ISLAND - 1.58) return onBridge(x, z);
    if (x >= RAMP - 0.12 && x < 0.92 && Math.abs(z - MID) < 1.5) {
      // Fixed stair and the up escalator share one flight, with a rail between.
      const u = MID - z;
      return (x < RAMP || Math.abs(u) < 1.08) && Math.abs(u - 0.31) >= 0.218;
    }
    if (upper) return onBridge(x, z);
    if (inCore(x, z)) return false;
    // The whole 120 m island is open, up to the end walls at ±59.85.
    if (z < EDGE || z > ISLAND - EDGE || Math.abs(x) > PLATFORM_END) return false;
    // Columns on the axis of the island, outside the stair core.
    if (
      Math.abs(z - MID) < 0.76 &&
      hasColumn(2.5 + Math.round((x - 2.5) / 5) * 5) &&
      Math.abs(x - 2.5 - Math.round((x - 2.5) / 5) * 5) < 0.78
    )
      return false;
    if (Math.abs(z - MID) < 0.84 && benches.some((b) => Math.abs(x - b) < 1.86)) return false;
    return true;
  }
  if (z > 41.68) return transfer && Math.abs(x + 2) < 1.08 && z < 54;
  if (Math.abs(x) > 13.6) {
    const i = exitAt(x, z, branches, reverse);
    const branch = branches[i];
    if (branch?.belts) {
      const lane = escalatorLane(x, z, branch, reverse);
      if (lane && Math.abs(lane.gap) < (branch.belts === 2 ? 0.138 : 0.176)) return false;
    }
    if (i >= 0 && branches[i].lift && Math.abs(x) > 25.63 + branches[i].run) {
      return (
        Math.abs(z - (reverse ? 64 - lane(branches[i].bay) : lane(branches[i].bay))) < 0.608 &&
        Math.abs(x) <= 30.45 + branches[i].run
      );
    }
    return i >= 0 && Math.abs(x) <= 30.5 + branches[i].run;
  }
  if (Math.abs(Math.abs(x) - 8) < 0.86 && Math.abs(Math.abs(z - 32) - 5) < 0.86) return false;
  for (const k of transfer ? [1, -1] : [1]) {
    if ((32 - z) * k > 8.62 && x * k > 7.02 && x * k < 11) return false;
    if (Math.abs(z - 32 + 6 * k) < 1.08) {
      for (let j = -3; j <= 2; j++) if (Math.abs(x - 2 * k - 2 * j - 1) < 0.44) return false;
    }
  }
  return true;
}

// The public walkways between adjacent stations are outside the paid area.
// Their own exit numbers (including 7A/7B) do not refer to platform exits.
// Canonical +X runs from north to south, with the west kerb on its right.
export interface Connection {
  name: string;
  north: string;
  south: string;
  length: number;
  branches: {
    number: string;
    along: number;
    side: number;
    landmark: string;
    scale?: number;
  }[];
}
export const connections: Connection[] = [
  {
    name: '察乐通道',
    north: '察院场',
    south: '乐桥',
    length: 150,
    branches: [
      { number: '6', along: 31, side: 1, landmark: '观前街' },
      { number: '7A', along: 43, side: 1, landmark: '人民路' },
      { number: '7B', along: 57, side: 1, landmark: '人民路' },
      { number: '1', along: 98, side: 1, landmark: '嘉馀坊' },
      { number: '3', along: 122, side: -1, landmark: '人民路' },
      { number: '4', along: 101, side: -1, landmark: '富仁坊巷' },
    ],
  },
  {
    name: '悬临通道',
    north: '悬桥巷',
    south: '临顿路',
    length: 200,
    branches: [
      { number: '5', along: 44, side: -1, landmark: '大儒巷' },
      { number: '2', along: 92, side: 1, landmark: '观前街' },
      { number: '4', along: 166, side: -1, landmark: '钮家巷' },
      { number: '1', along: 153, side: 1, landmark: '临顿路' },
    ],
  },
];
export const passageFor = (station: string) => connections.find((c) => c.north === station || c.south === station);
export const byPassageName = (name: string) => connections.find((c) => c.name === name);
const fromBranches = new Map(
  connections.flatMap(
    (c) =>
      [
        [layouts[c.north], { c, base: 14 }],
        [layouts[c.south], { c, base: -14 - c.length }],
      ] as const,
  ),
);
export function passageAt(x: number, z: number, branches: Branch[], reverse: boolean) {
  if (Math.abs(x) < 13.6 || Math.abs(z - 32) > 19.18) return;
  const link = fromBranches.get(branches);
  if (!link) return;
  const { c, base } = link,
    sign = reverse ? -1 : 1;
  const along = sign * x - base;
  if (along < -0.41 || along > c.length + 0.41) return;
  const width = Math.abs(z - 32);
  const exit =
    width > 1.95
      ? c.branches.find((b) => Math.abs(along - b.along) < clearWidth(b.scale) && b.side * (z - 32) * sign > 0)
      : undefined;
  // The mouths at the ticket halls are narrower than the gallery itself.
  const clear = width < 0.69 || (width < 2.03 && along > 26.37 && along < c.length - 26.37) || !!exit;
  return { c, base, sign, along, exit, clear };
}
export function passageShift(x: number, z: number, branches: Branch[], reverse: boolean) {
  const p = passageAt(x, z, branches, reverse);
  if (!p || !p.clear) return;
  const north = p.base === 14;
  if (north ? p.along < p.c.length * 0.5 + 1 : p.along > p.c.length * 0.5 - 1) return;
  return {
    station: north ? p.c.south : p.c.north,
    x: p.sign * x + (north ? -1 : 1) * (p.c.length + 28),
    z: 32 + p.sign * (z - 32),
    turn: reverse ? Math.PI : 0,
  };
}

// A threshold's local +Z points out of the station. The same transform drives
// street entry, exit and the two cameras on opposite sides of the opening.
export function threshold(owner: string, number: string, reverse = false, station = owner) {
  if (owner === '苏州火车站') {
    const index = railDoors.find((d) => d.number === number)!;
    return { x: index.side * 82, z: index.z, dx: index.side, dz: 0 };
  }
  const sign = reverse ? -1 : 1;
  const c = byPassageName(owner);
  if (c) {
    const door = c.branches.find((b) => b.number === number)!;
    const base = station === c.north ? 14 : -14 - c.length;
    return {
      x: (base + door.along) * sign,
      z: 32 + door.side * sign * 18.4,
      dx: 0,
      dz: door.side * sign,
    };
  }
  const { bay, run } = layouts[owner].find((b) => b.number === number)!;
  return {
    x: sign * side(bay) * (30 + run),
    z: 32 + sign * (lane(bay) - 32),
    dx: sign * side(bay),
    dz: 0,
  };
}
export type Threshold = ReturnType<typeof threshold>;
export function entryPoint(t: Threshold, u: number, d: number) {
  return { x: t.x + u * t.dz - d * t.dx, z: t.z - u * t.dx - d * t.dz };
}
export function doorLocal(t: Threshold, x: number, z: number) {
  return {
    u: (x - t.x) * t.dz - (z - t.z) * t.dx,
    d: (t.x - x) * t.dx + (t.z - z) * t.dz,
  };
}
export function hallFor(owner: string, number: string) {
  const link = byPassageName(owner);
  if (!link) return owner;
  const b = link.branches.find((b) => b.number === number)!;
  return b.along < link.length / 2 ? link.north : link.south;
}

// Four landings in the south and north railway vestibules. 3 and 4 are
// downstairs in Arrivals. 1a / 2a are also inside, below their b landings.
export const railDoors = [
  { number: '4', side: 1, z: 16 },
  { number: '3', side: 1, z: 48 },
  { number: '1b', side: -1, z: 48 },
  { number: '2b', side: -1, z: 16 },
];
export const railDoorAt = (x: number, z: number) =>
  railDoors.find((d) => x * d.side >= 65.6 && Math.abs(z - d.z) <= 1.08);
function railWalk(x: number, z: number) {
  const a = Math.abs(x);
  if (a >= 29.6) {
    if (a > 82.5) return false;
    if (railDoorAt(x, z)) return true;
    if (a < 30.38 && (Math.abs(z - 24.5) < 1.08 || Math.abs(z - 39.5) < 1.08)) return true;
    if (a <= 30.38 || a >= 65.62 || z <= 12.38 || z >= 51.62) return false;
    // Pillars, arrival gates and concessions.
    if ((Math.abs(a - 39) < 0.94 || Math.abs(a - 55) < 0.94) && Math.abs(Math.abs(z - 32) - 10) < 0.94) return false;
    if ((z < 14.4 || z > 49.6) && a > 35.7 && a < 60.3) return false;
    return true;
  }
  if (z > 41.66) {
    // The two red platforms border the public interchange island at B2.
    if (Math.abs(x + 2) < 1.08 && z < 48.55) return true;
    if (z < 46.38 || z > 54.62 || a > 27.56) return false;
    if (Math.abs(z - 50.5) < 0.92 && Math.abs(x - 2.5 - 7 * Math.round((x - 2.5) / 7)) < 0.92) return false;
    return true;
  }
}
