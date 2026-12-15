import * as THREE from 'three';
import { RoadStandard, isPaved, standardOf, type RoadData, type WorldData } from './types';
import { MeshBuilder, addFlatPolygon, addRibbon, ribbonEdges, v3 } from './meshBuilder';
import { WATER_STENCIL } from './canals';
import { moundHeight } from './terrain';
import { groundDetail } from './surfaceDetail';
import { SKY_HORIZON } from './night';
import { surface as shaded } from './shading';
import { APRON, EDGE_BAND, SURFACE_Y as Y, asphaltHalf, narrowLane, roadLevel } from './surfaceLevels';
import { junctionFills } from './junctionFills';
import { BIKE_LANE, BIKE_LANES_FROM, PARKING_BAY } from './turnLanes';
import { asphaltTrims, trimEnds } from './roadTrims';
import { apronOuter, apronQuads, apronSpans, asphaltApron, laneAprons, type LaneApron } from './laneAprons';

export { APRON, EDGE_BAND };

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

/** Height of each road class's ribbon (markings sit on top); a road's own is roadLevel (by its standard). */
export const ROAD_Y = Y.road;

/**
 * Highest a surface cut by the water may stand (m; the road ribbons top out at 0.13): the water's stencil is laid at
 * y = 0, so anything higher, seen with water behind it, loses the pixels whose line of sight goes on to that water (G18).
 */
export const CUT_TOP = 0.15;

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
    // (Sand and gravel painted in, fading to the plain colour far off: surfaceDetail.ts lotTexture, ISSUES B168.)
    groundDetail(cutByWater(shaded({ color: COLORS.ground }, { roughness: 0.95 })), 'lot', anisotropy),
  );
  // Far off, the plain's haze turns to the sky's colour at the horizon (ISSUES B260 待办 ⑤, 12-15): with the city fog's
  // colour all the way out its far edge stood as a flat grey band under a paler sky (by night a dark one), the farthest
  // towers ghosts in front of it. The skyline's own haze does the same over the same distances (skyline.ts).
  const planeMaterial = plane.material as THREE.MeshLambertMaterial;
  const detailCompile = planeMaterial.onBeforeCompile;
  planeMaterial.onBeforeCompile = (shader, renderer) => {
    detailCompile.call(planeMaterial, shader, renderer);
    shader.uniforms.uHorizon = SKY_HORIZON;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform vec3 uHorizon;')
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
        #ifdef FOG_EXP2
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        #endif`,
      )
      // (After the tone mapping, as the sky is drawn untoned: the same colour either side of the horizon.)
      .replace(
        '#include <dithering_fragment>',
        `#if defined(USE_FOG) && !defined(FOG_EXP2)
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizon, smoothstep(fogNear, fogFar, vFogDepth) * smoothstep(1200.0, 2400.0, vFogDepth));
        #endif
        #include <dithering_fragment>`,
      );
  };
  const detailKey = planeMaterial.customProgramCacheKey.bind(planeMaterial);
  planeMaterial.customProgramCacheKey = () => `${detailKey()}|horizon`;
  plane.rotation.x = -Math.PI / 2;
  plane.position.set((minX + maxX) / 2, 0, -(minY + maxY) / 2);
  plane.receiveShadow = true;
  group.add(plane);

  // Three layers, each with its own grain (surfaceDetail.ts): lawns, concrete and flags, asphalt.
  // (The lawns a layer of their own with the grass grain, ISSUES B100; the gardens' bare ground and hills without.)
  const surface = new MeshBuilder(), lawn = new MeshBuilder(), hard = new MeshBuilder(), asphalt = new MeshBuilder(), hill = new MeshBuilder();
  for (const g of world.green) addFlatPolygon(g.k === 1 ? surface : lawn, g.p, g.hl, Y.green, g.k === 1 ? COLORS.garden : COLORS.park);
  // Garden hills (沧浪亭's 土山): a 1 m grid of the dome over each, in the gardens' ground colour; the paths running
  // into it go under (people walk over the top, Terrain.heightAt). Its foot (every corner under CUT_TOP) stays with the
  // garden ground, cut where the pond reaches it; the rest is a layer of its own, not cut by the water: the water's
  // stencil is laid at y = 0, so a pond behind the hill, seen past its slope, had cut cracks across the slope (修A, G18).
  const mounds = world.mounds ?? [];
  for (let i = 0; i + 5 < mounds.length; i += 6) {
    const cx = mounds[i], cy = mounds[i + 1], r = Math.max(mounds[i + 2], mounds[i + 3]), STEP = 1;
    const at = (x: number, y: number) => v3(x, y, Y.green + 0.06 + moundHeight(mounds, x, y));
    const inside = (x: number, y: number) => moundHeight(mounds, x, y) > 0;
    for (let x = cx - r; x < cx + r; x += STEP) {
      for (let y = cy - r; y < cy + r; y += STEP) {
        const corners = [at(x, y), at(x + STEP, y), at(x + STEP, y + STEP), at(x, y + STEP)];
        if (![[x, y], [x + STEP, y], [x, y + STEP], [x + STEP, y + STEP]].some(([px, py]) => inside(px, py))) continue;
        (corners.every((c) => c.y <= CUT_TOP) ? surface : hill).quad(corners[0], corners[1], corners[2], corners[3], COLORS.garden, UP);
      }
    }
  }
  // (The paved squares are tiled with the pedestrian streets: pavedStreets.ts.)
  // (An asphalt yard, p.as: a lane's mouth or the wide corner of a junction the map has no road for, B3 桃花坞大街.)
  for (const p of world.plazas) if (!p.pv && !p.as) addFlatPolygon(hard, p.p, p.hl, Y.plaza, COLORS.plaza);
  const trimAt = asphaltTrims(world.roads);
  // (A brick lane's band at the walls stops where its bricks run on to the walls past it, 丙3: the band, pulled toward
  // the camera as the ground layers are, would show through them; its strips' stretches by side, in m along the
  // trimmed line.)
  const spans = apronSpans(world);
  const gaps = (r: RoadData): BandGaps | undefined => {
    const list = spans.get(r);
    if (!list) return undefined;
    const t = Math.max(0, trimAt(r, 0));
    return { left: list.filter((q) => q.side > 0).map((q) => [q.s0 - t, q.s1 - t]), right: list.filter((q) => q.side < 0).map((q) => [q.s0 - t, q.s1 - t]) };
  };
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
      if (s === RoadStandard.Lane && (r.w < 5.5 || r.nw)) addBands(hard, p, r.w + (APRON - EDGE_BAND) * 2 - 0.1, r.w + APRON * 2, y - 0.004, COLORS.edge, gaps(r));
      continue;
    }
    if (s === null) { if (r.ws === 1) addRibbon(asphalt, p, r.w, y, COLORS.asphalt[RoadStandard.Lane]); else addRibbon(hard, p, r.w, y, COLORS.footway); continue; }
    // A lane of asphalt with brick to the walls each side (殿基巷): the asphalt only down the middle, clear of the brick
    // (pavedStreets.ts, SIDE_IN 0.8 m in over the lane's edge), the concrete bands at the walls.
    // (Every asphalt's width is surfaceLevels.ts asphaltHalf's, which the generator keeps the poles, lamps and trees off, 修B.)
    if (r.hs) {
      addBands(hard, p, r.w + (APRON - EDGE_BAND) * 2 - 0.1, r.w + APRON * 2, y - 0.004, COLORS.edge, gaps(r));
      addRibbon(asphalt, p, asphaltHalf(r) * 2, y, COLORS.asphalt[RoadStandard.Lane], trackLanes(r, s));
      continue;
    }
    // A lane too narrow for pavements runs its asphalt on to the walls, which it meets with a concrete band.
    if (narrowLane(r)) addRibbon(hard, p, r.w + APRON * 2, y - 0.004, COLORS.edge);
    // Carriageways that meet edge to edge (a railing or a painted line between) are drawn a little
    // wider, so no ground shows in the hand's breadth between them; with flower boxes between them
    // (道前街) the asphalt runs on under the boxes.
    addRibbon(asphalt, p, asphaltHalf(r) * 2, y, COLORS.asphalt[Math.min(s, RoadStandard.Lane)], trackLanes(r, s));
  }
  // The lanes paved on to the walls (丙3, ISSUES R91, laneAprons.ts): an asphalt lane's concrete band runs on from its
  // edge to the walls, 1.5 m wide at most (the asphalt keeps its width, 用户 11-24); a brick lane's band at the walls moves out to them (its
  // bricks pavedStreets.ts's); an old lane's setts are all pavedStreets.ts's.
  for (const a of laneAprons(world)) {
    const r = world.roads[a.road];
    if (elevated.has(a.road)) continue;
    const y = roadLevel(r.s, r.k) - 0.004;
    if (asphaltApron(r)) addApron(hard, world, a, () => a.inner, apronOuter(world, a), y, COLORS.edge);
    else if (r.hb || r.hs) addApron(hard, world, a, (_f, R) => Math.max(a.inner, R - EDGE_BAND), (_f, R) => R, y, COLORS.edge);
  }
  // Under each junction where a street ends, asphalt out to its reach, below every street there: no bare ground
  // left where ribbons end square at a slant or round a bend (临顿路 into 齐门路, R42), or stop short of a paved
  // street that begins behind them (ISSUES R46).
  for (const j of junctionFills(world.roads, elevated)) addFlatPolygon(asphalt, j.ring, undefined, j.y, COLORS.asphalt[j.s]);
  for (const p of world.plazas) if (p.as) addFlatPolygon(asphalt, p.p, p.hl, Y.plaza, COLORS.asphalt[RoadStandard.Lane]);
  // Pulled toward the camera in depth so the far-reaching ground plane under it can never show through,
  // whatever the depth precision at long range.
  const layer = (b: MeshBuilder, name: string, detail?: 'asphalt' | 'concrete' | 'grass', cut = true) => {
    if (!b.triangleCount) return;
    const base = shaded({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { roughness: 0.88 });
    const material = cut ? cutByWater(base) : base;
    const geometry = b.build();
    // Anything raised in a layer the water cuts gets cracks wherever water lies behind it (the stencil is laid at
    // y = 0, G18): said on the console, which npm run check's load-errors counts.
    if (cut) {
      geometry.computeBoundingBox();
      if (geometry.boundingBox!.max.y > CUT_TOP) console.error(`[ground] ${name}：地面层里有高出 ${CUT_TOP} m 的面（${geometry.boundingBox!.max.y.toFixed(2)} m），会被水面遮罩切出裂缝（G18）`);
    }
    const mesh = new THREE.Mesh(geometry, detail ? groundDetail(material, detail, anisotropy) : material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  layer(surface, 'surface');
  layer(lawn, 'surface-lawn', 'grass');
  layer(hard, 'surface-hard', 'concrete');
  layer(asphalt, 'surface-asphalt', 'asphalt');
  layer(hill, 'surface-hill', undefined, false);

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

/** A lane's strip out to the walls (laneAprons.ts) between l0 and l1 out, flat at y, facing up. */
function addApron(builder: MeshBuilder, world: WorldData, a: LaneApron, l0: (f: number, r: number) => number, l1: (f: number, r: number) => number, y: number, color: THREE.Color): void {
  for (const { ring: q } of apronQuads(world, a, l0, l1)) {
    const i0 = v3(q[0], q[1], y), i1 = v3(q[2], q[3], y), o1 = v3(q[4], q[5], y), o0 = v3(q[6], q[7], y);
    // (Wound up as addBands' bands are: outer, inner on the left of the line; inner, outer on its right.)
    if (a.side > 0) builder.quad(o0, i0, i1, o1, color, UP);
    else builder.quad(i0, o0, o1, i1, color, UP);
  }
}

/** Stretches of a ribbon's two sides left out (m along its line from its start). */
type BandGaps = { left: number[][]; right: number[][] };

/**
 * The two strips of a ribbon between widths `inner` and `outer` along a map-space polyline (a brick lane's bands at the
 * walls), less the stretches in `gaps`.
 */
function addBands(builder: MeshBuilder, flat: number[], inner: number, outer: number, y: number, color: THREE.Color, gaps?: BandGaps): void {
  const a = ribbonEdges(flat, inner), b = ribbonEdges(flat, outer);
  const at = (e: number[], i: number, j: number, t: number) => v3(e[i] + (e[j] - e[i]) * t, e[i + 1] + (e[j + 1] - e[i + 1]) * t, y);
  let cum = 0;
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const j = i + 2, L = Math.hypot(flat[j] - flat[i], flat[j + 1] - flat[i + 1]);
    for (const left of [true, false]) {
      // The pieces of this quad's stretch [cum, cum + L] outside the gaps, as fractions of it.
      let pieces: number[][] = [[0, 1]];
      for (const [g0, g1] of (left ? gaps?.left : gaps?.right) ?? []) {
        if (L <= 0) break;
        const u0 = (g0 - cum) / L, u1 = (g1 - cum) / L;
        pieces = pieces.flatMap(([p0, p1]) => (u1 <= p0 || u0 >= p1 ? [[p0, p1]] : [[p0, Math.max(p0, u0)], [Math.min(p1, u1), p1]].filter(([q0, q1]) => q1 - q0 > 1e-6)));
      }
      for (const [t0, t1] of pieces) {
        if (left) builder.quad(at(b.left, i, j, t0), at(a.left, i, j, t0), at(a.left, i, j, t1), at(b.left, i, j, t1), color, UP);
        else builder.quad(at(a.right, i, j, t0), at(b.right, i, j, t0), at(b.right, i, j, t1), at(a.right, i, j, t1), color, UP);
      }
    }
    cum += L;
  }
}
