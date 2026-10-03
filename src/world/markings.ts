import * as THREE from 'three';
import { RoadClass, RoadStandard } from './types';
import { MeshBuilder, v3 } from './meshBuilder';
import { ROAD_Y, cutByWater } from './ground';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Signals } from '../vehicles/signals';

// Lane markings on the 大马路 and 小马路 (yellow centre lines, dashed white
// lane lines, edge lines, the line marking off a 小马路's non-motor lanes);
// lanes, pedestrian and stone streets have none (docs/road-standard.md).
// At signalled crossroads a stop line and a zebra crossing (斑马线) on every arm. Everything stops short of the junctions,
// where the cross streets' carriageways begin. The kerbs and pavements are
// in pavements.ts.

const COLOR = {
  white: new THREE.Color('#e6e6df'),
  yellow: new THREE.Color('#dcae35'),
};
const UP = new THREE.Vector3(0, 1, 0);
/** Height of the painted lines above their road ribbon. */
const PAINT = 0.012;
const LINE = 0.15;
/** Width of a zebra stripe. */
const STRIPE = 0.45;

const a = [0, 0, 0, 0], b = [0, 0, 0, 0], c = [0, 0, 0, 0], d = [0, 0, 0, 0];

/**
 * A band along edge e (in its a→b direction) between lateral offsets o1 and
 * o2 (right positive), from distance t0 to t1. `keep` can drop pieces.
 */
function band(
  builder: MeshBuilder, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, o1: number, o2: number, y: number, color: THREE.Color,
  keep?: (x: number, y: number) => boolean,
): void {
  if (t1 - t0 < 0.3) return;
  const leg: Leg = { edge: e, dir: 1 };
  const st = [t0, t1];
  for (const s of e.line.cum) if (s > t0 + 0.05 && s < t1 - 0.05) st.push(s);
  if (keep) for (let s = t0 + 6; s < t1 - 1; s += 6) st.push(s);
  st.sort((p, q) => p - q);
  // Runs of kept pieces within one polyline segment become one quad (the band is straight there).
  const segOf = (t: number) => {
    let i = 0;
    while (i + 2 < e.line.cum.length && e.line.cum[i + 1] <= t + 1e-6) i++;
    return i;
  };
  const emit = (sa: number, sb: number) => {
    graph.point(leg, sa, o1, a);
    graph.point(leg, sa, o2, b);
    graph.point(leg, sb, o2, c);
    graph.point(leg, sb, o1, d);
    builder.quad(v3(a[0], a[1], y), v3(b[0], b[1], y), v3(c[0], c[1], y), v3(d[0], d[1], y), color, UP);
  };
  let run = -1, runSeg = -1;
  for (let i = 0; i + 1 < st.length; i++) {
    const sa = st[i], sb = st[i + 1];
    if (sb - sa < 0.05) continue;
    let ok = true;
    if (keep) {
      graph.point(leg, (sa + sb) / 2, (o1 + o2) / 2, a);
      ok = keep(a[0], a[1]);
    }
    const seg = segOf((sa + sb) / 2);
    if (run >= 0 && (!ok || seg !== runSeg)) {
      emit(run, sa);
      run = -1;
    }
    if (ok && run < 0) {
      run = sa;
      runSeg = seg;
    }
  }
  if (run >= 0) emit(run, st[st.length - 1]);
}

/** Lane lines: 2 m painted, 4 m gap, as on the old town's roads (百度全景). */
const DASH = 2, GAP = 4;
/** A 小马路's non-motor lane, painted off along each kerb when its carriageway is this wide. */
const BIKE_LANE = 2.25, BIKE_LANES_FROM = 10.5;

/** Dashes (`on` metres painted, `off` gap) of a line along an edge. */
function dashes(builder: MeshBuilder, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, offset: number, y: number, on: number, off: number): void {
  for (let s = t0 + off / 2; s + 0.5 < t1; s += on + off) band(builder, graph, e, s, Math.min(s + on, t1), offset - LINE / 2, offset + LINE / 2, y, COLOR.white);
}

export function buildMarkings(graph: RoadGraph, signals: Signals): THREE.Group {
  const lines = new MeshBuilder();

  for (const e of graph.edges) {
    if (e.elevated || e.a === e.b || e.s === null || e.s > RoadStandard.Street) continue;
    const L = e.line.length;
    const half = e.w / 2;
    // Painted lines stop where the junction's turning curves begin.
    const j0 = graph.isJunction(e.a), j1 = graph.isJunction(e.b);
    const t0 = j0 ? graph.cut(e.a, L) : 0, t1 = L - (j1 ? graph.cut(e.b, L) : 0);
    const y = ROAD_Y[e.k] + PAINT;

    if (t1 - t0 < 2 || e.w < 6) continue;
    // Edge lines. Next to the opposite carriageway (a railing or nothing between) the line is yellow:
    // either side of the railing, or the two halves of a double yellow line.
    for (const side of [1, -1]) {
      const centre = e.median && side === -e.oneway;
      const o = side * (half - (centre ? (e.median === 1 ? 0.25 : 0.05) : 0.35));
      band(lines, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, centre ? COLOR.yellow : COLOR.white);
    }
    if (e.oneway) {
      // Lane lines across the motor lanes; a solid line marks off the non-motor lane behind a
      // railing or painted, or edges the motor lanes along a planted belt.
      // Offsets here are right of a→b, which is right of travel when the traffic runs a→b.
      const width = e.w - e.fence - e.belt, n = Math.max(1, Math.floor(width / 3.2));
      for (let i = 1; i < n; i++) dashes(lines, graph, e, t0, t1, e.oneway * (-half + (i * width) / n), y, DASH, GAP);
      if (e.fence) {
        const o = e.oneway * (half - e.fence - (e.belt ? e.belt + 0.35 : 0));
        band(lines, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white);
      }
    } else {
      // Yellow centre line: double on wide roads.
      if (e.w >= 12) for (const o of [-0.13, 0.13]) band(lines, graph, e, t0, t1, o - 0.06, o + 0.06, y, COLOR.yellow);
      else band(lines, graph, e, t0, t1, -LINE / 2, LINE / 2, y, COLOR.yellow);
      if (e.s === RoadStandard.Street && e.w >= BIKE_LANES_FROM) {
        // One motor lane each way, and a non-motor lane along each kerb behind a solid line.
        for (const side of [1, -1]) band(lines, graph, e, t0, t1, side * (half - BIKE_LANE) - LINE / 2, side * (half - BIKE_LANE) + LINE / 2, y, COLOR.white);
      } else {
        const n = Math.max(1, Math.floor(half / 3.2));
        for (let i = 1; i < n; i++) for (const side of [1, -1]) dashes(lines, graph, e, t0, t1, side * ((i * half) / n), y, DASH, GAP);
      }
    }
  }

  // Zebra crossings straight across every arm of a signalled crossroads, over
  // both halves of a dual carriageway (the median between is left open).
  const zebras = signals.crosswalks.length;
  for (const cw of signals.crosswalks) {
    const P = (s: number, l: number, y: number) => v3(cw.ox + cw.ux * s - cw.uy * l, cw.oy + cw.uy * s + cw.ux * l, y);
    for (let l = cw.lo + 0.35; l + STRIPE <= cw.hi - 0.25; l += 1.0) {
      const lane = cw.lanes.find((ln) => l >= ln.lo + 0.2 && l + STRIPE <= ln.hi - 0.2);
      if (!lane) continue;
      const y = ROAD_Y[lane.edge.k] + PAINT;
      lines.quad(P(cw.near, l + STRIPE, y), P(cw.near, l, y), P(cw.far, l, y), P(cw.far, l + STRIPE, y), COLOR.white, UP);
    }
  }
  // Stop lines across the lanes coming in, just short of the crossing.
  for (const ix of signals.intersections) {
    for (const ap of ix.approaches) {
      const e = ap.leg.edge;
      if (e.elevated || e.k > RoadClass.Minor) continue;
      const L = e.line.length;
      const n = graph.endNode(ap.leg);
      const back = graph.cut(n, L) + signals.stopBack(ap.leg);
      if (L < back + 0.5) continue;
      // Distances measured from the junction end of the edge, in its a→b frame.
      const at = (s: number) => (e.a === n ? s : L - s);
      const y = ROAD_Y[e.k] + PAINT;
      const half = e.w / 2;
      const s0 = at(back - 0.4), s1 = at(back);
      // Right of travel toward the node is right of a→b when inbound is +1.
      const inbound = ap.leg.dir;
      const [l0, l1] = e.oneway ? [-half + 0.3, half - 0.3] : inbound > 0 ? [0.2, half - 0.3] : [-half + 0.3, -0.2];
      band(lines, graph, e, Math.min(s0, s1), Math.max(s0, s1), l0, l1, y, COLOR.white);
    }
  }

  const group = new THREE.Group();
  group.name = 'markings';
  const paint = cutByWater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
  const lineTriangles = lines.triangleCount;
  const mesh = new THREE.Mesh(lines.build(), paint);
  mesh.name = 'road-lines';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  console.info(`[markings] ${lineTriangles} line triangles, ${zebras} zebra crossings`);
  return group;
}
