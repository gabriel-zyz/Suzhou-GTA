// Island platform constants, shared by the station plan and the platform
// model. Coordinates are metres in a face's own frame.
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
export const CORE_END = 3.5;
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
/** Side platforms (乐桥 4 号线, B255). Each face is the island's near half,
 * its stair core against a back wall just past the core; the other face lies
 * across both tracks, its track centre on z = -SIDE_GAP. Walkers change face
 * through the hall only. */
// Three tracks, the middle one a siding (metro-refs「站台形式」): the far
// running track two track spacings away.
export const SIDE_GAP = 9.6;
export const SIDE_WALL = MID + 1.56;
export const acrossTracks = (x: number, z: number) => ({ x: -x, z: -SIDE_GAP - z });
/** 乐桥 (B256): the door in each side platform's back wall onto line 1's
 * transfer escalator, TRANSFER_X towards 龙道浜 from the middle of the
 * platforms: at -x on face A, +x on face B, whose frame is turned. */
export const TRANSFER_X = 18;
export const TRANSFER_W = 3;
export const transferDoor = (faceB: boolean) => (faceB ? TRANSFER_X : -TRANSFER_X);
/** Near either door's x: no column, bench or lightbox on a side platform there. */
/** Line 1's island at 乐桥 has a second stair core, the first turned about
 * x = TWIN_X / 2 on its axis: the point under the middle of the three tracks.
 * The first core's head (CORE_TOP 0.92) lies HEAD_OUT behind face A's back
 * wall, SIDE_WALL + SIDE_GAP / 2 from that point (stationPlan, B256). */
export const HEAD_OUT = 2.5;
export const TWIN_X = 2 * (0.92 + HEAD_OUT + SIDE_WALL + SIDE_GAP / 2);
/** Around the second core no column or bench stands (B256). */
export const byTwin = (x: number) => x > TWIN_X - CORE_END - 5.5 && x < TWIN_X - RAMP + 5.5;
export const nearTransfer = (x: number, m = 0) => Math.abs(Math.abs(x) - TRANSFER_X) < TRANSFER_W / 2 + m;
/** Columns stand on the island's axis every 5 m, between two doors, but
 * none within 5.5 m of either end of the stair core: walkers come off the
 * escalator and round the core there (B254). */
export const hasColumn = (x: number) => Math.abs((((x - 2.5) % 5) + 5) % 5) < 1e-6 && (x < RAMP - 5.5 || x > CORE_END + 5.5);
export const inCore = (x: number, z: number) => x >= RAMP && x <= CORE_END && Math.abs(z - MID) < 1.5;
