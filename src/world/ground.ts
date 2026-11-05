import * as THREE from 'three';
import { RoadClass, RoadStandard, isPaved, standardOf, type RoadData, type WorldData } from './types';
import { MeshBuilder, addFlatPolygon, addRibbon, ribbonEdges, v3 } from './meshBuilder';
import { WATER_STENCIL } from './canals';
import { moundHeight } from './terrain';
import { groundDetail } from './surfaceDetail';
import { surface as shaded } from './shading';
import { APRON, PLANTER_GAP, SURFACE_Y as Y, roadLevel } from './surfaceLevels';
import { junctionFills } from './junctionFills';
import { BIKE_LANE, BIKE_LANES_FROM, PARKING_BAY } from './turnLanes';

export { APRON };

const UP = new THREE.Vector3(0, 1, 0);

const COLORS = {
  ground: new THREE.Color('#9d9788'),
  park: new THREE.Color('#7c9763'),
  /** The walled gardens' ground under the trees: earth and 书带草, no lawns (卫星图, ISSUES G13). */
  garden: new THREE.Color('#6d7253'),
  plaza: new THREE.Color('#b3ab99'),
  /** Asphalt by road standard: 大马路, 小马路, 小巷 (docs/road-standard.md). */
  // Mid grey by day, as 百度全景 2022 shows 干将东路 and 人民路 (sRGB 85–100 in sun; ISSUES B95): the old
  // #3d3f43 / #46484c / #57585b were new-laid-black for the San Andreas look.
  asphalt: [new THREE.Color('#55585c'), new THREE.Color('#5e6064'), new THREE.Color('#6a6b6d')],
  /** The concrete band a narrow lane's asphalt meets the walls with. */
  edge: new THREE.Color('#8c8982'),
  footway: new THREE.Color('#b7af9f'),
};

/** Asphalt colour of a road standard (大马路, 小马路, 小巷). */
export const ASPHALT = COLORS.asphalt;
/** Width of the concrete band at the outer edge of that. */
export const EDGE_BAND = 0.3;

/** Height of each road class's ribbon (markings sit on top); a road's own is roadLevel (by its standard). */
export const ROAD_Y = Y.road;

/** Street-level surfaces leave holes over the canals (see canals.ts). */
export function cutByWater<T extends THREE.Material>(material: T): T {
  material.stencilWrite = true;
  material.stencilRef = WATER_STENCIL;
  material.stencilFunc = THREE.NotEqualStencilFunc;
  // Underpass cuttings set this bit too.
  material.stencilFuncMask = WATER_STENCIL;
  material.stencilWriteMask = 0;
  return material;
}

/** `elevated`: roads carried on viaducts, which draw their own deck. */
export function buildGround(world: WorldData, elevated: ReadonlySet<number> = new Set(), anisotropy = 1): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ground';
  const { minX, minY, maxX, maxY } = world.bounds;
  // Out past the skyline, so the distant towers stand on (fogged) ground.
  const margin = 24000;

  // Tessellated: depth interpolated across a few kilometre-wide triangles is too coarse to keep it
  // under the road surface (13 cm up) when seen from a distance.
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX - minX + margin, maxY - minY + margin, 128, 128),
    cutByWater(shaded({ color: COLORS.ground }, { roughness: 0.95 })),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.set((minX + maxX) / 2, 0, -(minY + maxY) / 2);
  plane.receiveShadow = true;
  group.add(plane);

  // Three layers, each with its own grain (surfaceDetail.ts): lawns, concrete and flags, asphalt.
  // (The lawns a layer of their own with the grass grain, ISSUES B100; the gardens' bare ground and hills without.)
  const surface = new MeshBuilder(), lawn = new MeshBuilder(), hard = new MeshBuilder(), asphalt = new MeshBuilder();
  for (const g of world.green) addFlatPolygon(g.k === 1 ? surface : lawn, g.p, g.hl, Y.green, g.k === 1 ? COLORS.garden : COLORS.park);
  // Garden hills (沧浪亭's 土山): a 1 m grid of the dome over each, in the gardens' ground colour; the paths running
  // into it go under (people walk over the top, Terrain.heightAt).
  const mounds = world.mounds ?? [];
  for (let i = 0; i + 5 < mounds.length; i += 6) {
    const cx = mounds[i], cy = mounds[i + 1], r = Math.max(mounds[i + 2], mounds[i + 3]), STEP = 1;
    const at = (x: number, y: number) => v3(x, y, Y.green + 0.06 + moundHeight(mounds, x, y));
    const inside = (x: number, y: number) => moundHeight(mounds, x, y) > 0;
    for (let x = cx - r; x < cx + r; x += STEP) {
      for (let y = cy - r; y < cy + r; y += STEP) {
        if (![[x, y], [x + STEP, y], [x, y + STEP], [x + STEP, y + STEP]].some(([px, py]) => inside(px, py))) continue;
        surface.quad(at(x, y), at(x + STEP, y), at(x + STEP, y + STEP), at(x, y + STEP), COLORS.garden, UP);
      }
    }
  }
  // (The paved squares are tiled with the pedestrian streets: pavedStreets.ts.)
  for (const p of world.plazas) if (!p.pv) addFlatPolygon(hard, p.p, p.hl, Y.plaza, COLORS.plaza);
  const trimAt = asphaltTrims(world.roads);
  // Draw minor roads first; higher classes sit slightly above them anyway.
  const roads = world.roads.filter((_r, i) => !elevated.has(i)).sort((a, b) => b.k - a.k);
  for (const r of roads) {
    const s = standardOf(r);
    // Pedestrian and stone streets are paved in tiles and slabs (pavedStreets.ts), their bridges' ends too.
    // So are brick lanes (ISSUES R61), from the edge of each street they meet; a narrow one keeps the concrete
    // band at the walls, the brick running on to it.
    // A bridge's way runs on over land at each end (OSM): there it is its street, in the street's own
    // surface, under the streets above it; over the water its deck (terrain.ts) carries it (ISSUES R46).
    if (isPaved(s)) continue;
    const p = trimEnds(r.p, trimAt(r, 0), trimAt(r, r.p.length - 2));
    if (p.length < 4) continue;
    // (The moat belt's footpath is tarmac, as a lane's; its 盘门 stretch porous concrete, the footway colour: R43.)
    const y = roadLevel(r.s, r.k);
    if (r.hb) {
      // (Only the two bands at the walls: a sheet the whole width under the brick would show through it further off,
      // the ground layers being pulled toward the camera in depth.)
      if (s === RoadStandard.Lane && r.w < 5.5) addBands(hard, p, r.w + (APRON - EDGE_BAND) * 2 - 0.1, r.w + APRON * 2, y - 0.004, COLORS.edge);
      continue;
    }
    if (s === null) { if (r.ws === 1) addRibbon(asphalt, p, r.w, y, COLORS.asphalt[RoadStandard.Lane]); else addRibbon(hard, p, r.w, y, COLORS.footway); continue; }
    // A lane of asphalt with brick to the walls each side (殿基巷): the asphalt only down the middle, clear of the brick
    // (pavedStreets.ts, SIDE_IN 0.8 m in over the lane's edge), the concrete bands at the walls.
    if (r.hs) {
      addBands(hard, p, r.w + (APRON - EDGE_BAND) * 2 - 0.1, r.w + APRON * 2, y - 0.004, COLORS.edge);
      addRibbon(asphalt, p, r.w - 1.6 + 0.1, y, COLORS.asphalt[RoadStandard.Lane], trackLanes(r, s));
      continue;
    }
    // A lane too narrow for pavements runs its asphalt on to the walls, which it meets with a concrete band.
    if (s === RoadStandard.Lane && r.w < 5.5) addRibbon(hard, p, r.w + APRON * 2, y - 0.004, COLORS.edge);
    // Carriageways that meet edge to edge (a railing or a painted line between) are drawn a little
    // wider, so no ground shows in the hand's breadth between them; with flower boxes between them
    // (道前街) the asphalt runs on under the boxes.
    const wide = s === RoadStandard.Lane && r.w < 5.5 ? (APRON - EDGE_BAND) * 2 : r.m === 3 ? PLANTER_GAP + 0.1 : r.m ? 0.4 : 0;
    addRibbon(asphalt, p, r.w + wide, y, COLORS.asphalt[Math.min(s, RoadStandard.Lane)], trackLanes(r, s));
  }
  // Under each junction where a street ends, asphalt out to its reach, below every street there: no bare ground
  // left where ribbons end square at a slant or round a bend (临顿路 into 齐门路, R42), or stop short of a paved
  // street that begins behind them (ISSUES R46).
  for (const j of junctionFills(world.roads, elevated)) addFlatPolygon(asphalt, j.ring, undefined, j.y, COLORS.asphalt[j.s]);
  // Pulled toward the camera in depth so the far-reaching ground plane under it can never show through,
  // whatever the depth precision at long range.
  const layer = (b: MeshBuilder, name: string, detail?: 'asphalt' | 'concrete' | 'grass') => {
    if (!b.triangleCount) return;
    const material = cutByWater(shaded({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { roughness: 0.88 }));
    const mesh = new THREE.Mesh(b.build(), detail ? groundDetail(material, detail, anisotropy) : material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  layer(surface, 'surface');
  layer(lawn, 'surface-lawn', 'grass');
  layer(hard, 'surface-hard', 'concrete');
  layer(asphalt, 'surface-asphalt', 'asphalt');

  for (const child of group.children) {
    child.updateMatrix();
    child.matrixAutoUpdate = false;
  }
  return group;
}

/**
 * The lanes of a road for the wheel tracks on its asphalt (surfaceDetail.ts, ISSUES B101): [lane width, where the
 * lanes are counted from across the ribbon] as markings.ts lays them out (3.2 m lanes from the centre line on a two-way
 * road, across the width on a one-way one; a 小马路 with non-motor lanes has one motor lane each way inside them, the
 * width given negative so the tracks stop there). None on the lanes, which have no lanes.
 */
function trackLanes(r: RoadData, s: RoadStandard): [number, number] | undefined {
  if (s > RoadStandard.Street || r.w < 6) return undefined;
  const half = r.w / 2;
  if (s === RoadStandard.Street && !r.o && r.w >= BIKE_LANES_FROM && (r.ln ?? 1) <= 1 && !r.pk) return [-(half - BIKE_LANE), 0];
  if (!r.o && r.pk) return [-(half - PARKING_BAY), 0];
  // (The street's own count where it has one, ISSUES R55.)
  const span = r.o ? r.w : half, n = r.ln || Math.max(1, Math.floor(span / 3.2));
  return [span / n, r.o ? half : 0];
}

/**
 * How far the asphalt of a road stops short of each end (m), as `trimAt(road, index of the end's x)`.
 * A street for cars ending on a pedestrian or stone street (or only footpaths) stops at its edge: its
 * ribbon would otherwise run on to the shared centre line, a patch of asphalt over the paving (R4). It
 * stops there too where a lane goes on across the paving (平江路's lane mouths: the slabs run across,
 * R27), and coming in at a slant it stops further back, by the half width over the sine of the angle
 * (观巷 into 观前街). Shared with the regression check, which measures what is drawn.
 */
export function asphaltTrims(roads: RoadData[]): (r: RoadData, i: number) => number {
  const users = new Map<string, RoadData[]>();
  const add = (r: RoadData, i: number) => {
    const k = `${r.p[i]},${r.p[i + 1]}`;
    if (!users.has(k)) users.set(k, []);
    users.get(k)!.push(r);
  };
  for (const r of roads) for (let i = 0; i < r.p.length; i += 2) add(r, i);
  /** Unit direction of `r` at its vertex `i`, from its neighbouring vertices. */
  const dirAt = (r: RoadData, i: number): [number, number] => {
    const a = Math.max(0, i - 2), b = Math.min(r.p.length - 2, i + 2);
    const dx = r.p[b] - r.p[a], dy = r.p[b + 1] - r.p[a + 1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  // A lane lying piece for piece along a paved street, each of its pieces one of the street's (the map's
  // 颜家巷 jogging 8 m down 宫巷 to 富仁坊巷): the paving is drawn there, the lane's asphalt not at all (ISSUES R54).
  const vertexOf = (o: RoadData, x: number, y: number) => {
    for (let k = 0; k < o.p.length; k += 2) if (o.p[k] === x && o.p[k + 1] === y) return k;
    return -1;
  };
  const along = new Map<RoadData, boolean>();
  const alongPaved = (r: RoadData) => {
    let a = along.get(r);
    if (a === undefined) {
      a = false;
      if (standardOf(r) === RoadStandard.Lane) {
        a = true;
        for (let i = 0; a && i + 3 < r.p.length; i += 2) {
          a = (users.get(`${r.p[i]},${r.p[i + 1]}`) ?? []).some((o) => {
            if (o === r || !isPaved(standardOf(o))) return false;
            const j = vertexOf(o, r.p[i], r.p[i + 1]), k = vertexOf(o, r.p[i + 2], r.p[i + 3]);
            return j >= 0 && k >= 0 && Math.abs(j - k) === 2;
          });
        }
      }
      along.set(r, a);
    }
    return a;
  };
  return (r, end) => {
    if (r.k > RoadClass.Minor) return 0;
    if (alongPaved(r)) return Infinity;
    // The junction: the end itself, or a vertex up to 2 m in from a loose end the map overshoots by (胡厢使巷 at 平江路).
    const step = end === 0 ? 2 : -2;
    let i = end, past = 0;
    while (!(users.get(`${r.p[i]},${r.p[i + 1]}`) ?? []).some((o) => o !== r)) {
      const j = i + step;
      if (j < 0 || j > r.p.length - 2) return 0;
      past += Math.hypot(r.p[j] - r.p[i], r.p[j + 1] - r.p[i + 1]);
      if (past > 2) return 0;
      i = j;
    }
    const key = `${r.p[i]},${r.p[i + 1]}`;
    const others = (users.get(key) ?? []).filter((o) => o !== r);
    // (For a lane, so do the paved streets cars use: 宫巷 south of 富仁坊巷, 仓街, R38.)
    const lane = standardOf(r) === RoadStandard.Lane;
    const paved = others.filter((o) => o.k === RoadClass.Pedestrian || (lane && isPaved(standardOf(o))));
    // Only footpaths: back to their edge, as before. Another street carrying on and no paving: no trim.
    const against = paved.length ? paved : others.every((o) => o.k > RoadClass.Minor) ? others : [];
    if (!against.length) return 0;
    const [tx, ty] = dirAt(r, i);
    // A street carrying on into another for cars (bending 30° at most), where one paved street ends against it from the side
    // (临顿路 into 齐门路, 东北街 ending there: ISSUES R42): a crossing, not an end; the paving stops at its edge.
    const endsHere = (o: RoadData) => (o.p[0] === r.p[i] && o.p[1] === r.p[i + 1]) || (o.p[o.p.length - 2] === r.p[i] && o.p[o.p.length - 1] === r.p[i + 1]);
    const carriesOn = others.some((o) => {
      if (o.k > RoadClass.Minor || isPaved(standardOf(o)) || !endsHere(o)) return false;
      const j = o.p[0] === r.p[i] && o.p[1] === r.p[i + 1] ? 0 : o.p.length - 2;
      const [ox, oy] = dirAt(o, j);
      return Math.abs(tx * oy - ty * ox) < 0.5;
    });
    // A 大马路 or 小马路 carrying on runs straight across a paved street that crosses it too (平江路 over
    // 干将东路): the higher class goes on through, the paving stops at its kerbs (road-standard「相接」, ISSUES R46).
    if (carriesOn && (!lane || (paved.length === 1 && endsHere(paved[0])))) return past;
    // Another street for cars meeting here: the junction is theirs, in asphalt (a fill under it, junctionFills.ts).
    const cars = others.some((o) => o.k <= RoadClass.Minor && !isPaved(standardOf(o)) && standardOf(o) !== null);
    let trim = 0;
    for (const o of against) {
      const j = o.p.findIndex((_v, k) => k % 2 === 0 && `${o.p[k]},${o.p[k + 1]}` === key);
      const [ox, oy] = dirAt(o, j < 0 ? 0 : j);
      const sin = Math.abs(tx * oy - ty * ox);
      // A paved street carrying on from it (洙泗巷, 第一天门, 肖家巷: asphalt, then paving), straight on or
      // round a bend with nothing else there: they meet end to end (R38).
      const ends = j === 0 || j === o.p.length - 2;
      if ((sin < 0.3 || (others.length === 1 && ends)) && isPaved(standardOf(o))) continue;
      // A paved street ending here too, with other streets for cars: its paving starts at their edges
      // (pavedStreets.ts); only one going on across stops the asphalt at its edge (东脚门 at 观成巷, ISSUES R46).
      const through = !ends || paved.some((q) => q !== o && (q.n === o.n && o.n !== undefined && o.n >= 0));
      if (isPaved(standardOf(o)) && !through && cars) continue;
      trim = Math.max(trim, o.w / 2 / Math.max(sin, 0.4));
    }
    return trim + past;
  };
}

/** The polyline with `a` metres cut off its start and `b` off its end (empty if nothing is left). */
export function trimEnds(p: number[], a: number, b: number): number[] {
  if (a <= 0 && b <= 0) return p;
  let total = 0;
  for (let i = 0; i + 3 < p.length; i += 2) total += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  if (a + b >= total - 0.3) return [];
  const at = (s: number): [number, number, number] => {
    let acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (acc + L >= s || i + 4 >= p.length) {
        const t = L > 0 ? Math.min(1, Math.max(0, (s - acc) / L)) : 0;
        return [p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t, i / 2];
      }
      acc += L;
    }
    return [p[p.length - 2], p[p.length - 1], p.length / 2 - 2];
  };
  const [sx, sy, si] = at(Math.max(0, a)), [ex, ey, ei] = at(total - Math.max(0, b));
  const out = [sx, sy];
  for (let k = si + 1; k <= ei; k++) out.push(p[k * 2], p[k * 2 + 1]);
  out.push(ex, ey);
  return out;
}

/** The two strips of a ribbon between widths `inner` and `outer` along a map-space polyline (a brick lane's bands at the walls). */
function addBands(builder: MeshBuilder, flat: number[], inner: number, outer: number, y: number, color: THREE.Color): void {
  const a = ribbonEdges(flat, inner), b = ribbonEdges(flat, outer);
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const j = i + 2;
    builder.quad(v3(b.left[i], b.left[i + 1], y), v3(a.left[i], a.left[i + 1], y), v3(a.left[j], a.left[j + 1], y), v3(b.left[j], b.left[j + 1], y), color, UP);
    builder.quad(v3(a.right[i], a.right[i + 1], y), v3(b.right[i], b.right[i + 1], y), v3(b.right[j], b.right[j + 1], y), v3(a.right[j], a.right[j + 1], y), color, UP);
  }
}
