import * as THREE from 'three';
import { RoadClass } from './types';
import { MeshBuilder, v3 } from './meshBuilder';
import { ROAD_Y, cutByWater } from './ground';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import { ZEBRA, type Signals } from '../vehicles/signals';

// Street-level detail on the main roads: kerbstones and paved footways
// (人行道) along both sides, lane markings (yellow centre lines, dashed white
// lane lines, edge lines), and at signalled crossroads a stop line and a
// zebra crossing (斑马线) on every arm. Everything stops short of the
// junctions, where the cross streets' carriageways begin.

const COLOR = {
  white: new THREE.Color('#e6e6df'),
  yellow: new THREE.Color('#dcae35'),
  kerb: new THREE.Color('#cdc8bd'),
  pavement: new THREE.Color('#b1a99b'),
};
const UP = new THREE.Vector3(0, 1, 0);
/** Height of the painted lines above their road ribbon. */
const PAINT = 0.012;
/** Kerb and footway heights: under every road ribbon, over plazas and grass. */
const KERB_Y = 0.066;
const PAVEMENT_Y = 0.058;
const KERB = 0.22;
const LINE = 0.15;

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

/** Dashes (`on` metres painted, `off` gap) of a line along an edge. */
function dashes(builder: MeshBuilder, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, offset: number, y: number, on: number, off: number): void {
  for (let s = t0 + off / 2; s + 0.5 < t1; s += on + off) band(builder, graph, e, s, Math.min(s + on, t1), offset - LINE / 2, offset + LINE / 2, y, COLOR.white);
}

export function buildMarkings(graph: RoadGraph, terrain: Terrain, signals: Signals): THREE.Group {
  const lines = new MeshBuilder();
  const pavements = new MeshBuilder();
  // A point on some carriageway other than e's.
  const onOther = (x: number, y: number, e: GraphEdge) => {
    let hit = false;
    graph.forEachNear(x, y, 14, (o, _s, dist) => {
      if (o !== e && o.k <= RoadClass.Minor && !o.elevated && dist < o.w / 2 + 0.3) hit = true;
    });
    return hit;
  };

  for (const e of graph.edges) {
    if (e.elevated || e.k > RoadClass.Medium || e.a === e.b) continue;
    const L = e.line.length;
    const half = e.w / 2;
    // Painted lines stop where the junction's turning curves begin; footways where the cross streets' kerbs are.
    const j0 = graph.isJunction(e.a), j1 = graph.isJunction(e.b);
    const t0 = j0 ? graph.cut(e.a, L) : 0, t1 = L - (j1 ? graph.cut(e.b, L) : 0);
    const walk = e.k <= RoadClass.Major ? 3.2 : 2.4;
    const p0 = j0 ? graph.clearance(e.a, e, half + walk) : 0, p1 = L - (j1 ? graph.clearance(e.b, e, half + walk) : 0);
    const y = ROAD_Y[e.k] + PAINT;

    // Kerbs and footways, unless that side is a median or runs into water.
    const dry = (x: number, yy: number) => !terrain.inWater(x, yy) && !onOther(x, yy, e);
    for (const side of [1, -1]) {
      band(pavements, graph, e, p0, p1, side * half, side * (half + KERB), KERB_Y, COLOR.kerb, dry);
      band(pavements, graph, e, p0, p1, side * (half + KERB), side * (half + walk), PAVEMENT_Y, COLOR.pavement, dry);
    }
    if (t1 - t0 < 2 || e.w < 6) continue;
    // Edge lines.
    for (const side of [1, -1]) band(lines, graph, e, t0, t1, side * (half - 0.35) - LINE / 2, side * (half - 0.35) + LINE / 2, y, COLOR.white);
    if (e.oneway) {
      // Lane lines across the motor lanes; behind a lane fence a solid line marks the non-motor lane.
      // Offsets here are right of a→b, which is right of travel when the traffic runs a→b.
      const width = e.w - e.fence, n = Math.max(1, Math.floor(width / 3.2));
      for (let i = 1; i < n; i++) dashes(lines, graph, e, t0, t1, e.oneway * (-half + (i * width) / n), y, 4, 6);
      if (e.fence) {
        const o = e.oneway * (half - e.fence);
        band(lines, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white);
      }
    } else {
      // Yellow centre line: double on wide roads.
      if (e.w >= 12) for (const o of [-0.13, 0.13]) band(lines, graph, e, t0, t1, o - 0.06, o + 0.06, y, COLOR.yellow);
      else band(lines, graph, e, t0, t1, -LINE / 2, LINE / 2, y, COLOR.yellow);
      const n = Math.max(1, Math.floor(half / 3.2));
      for (let i = 1; i < n; i++) for (const side of [1, -1]) dashes(lines, graph, e, t0, t1, side * ((i * half) / n), y, 4, 6);
    }
  }

  // Stop lines and zebra crossings on every arm of a signalled crossroads.
  let zebras = 0;
  for (const ix of signals.intersections) {
    const inside = new Set(ix.nodes);
    for (const n of ix.nodes) {
      for (const id of graph.nodes[n].edges) {
        const e = graph.edges[id];
        if (e.elevated || e.k > RoadClass.Minor || e.a === e.b) continue;
        const far = e.a === n ? e.b : e.a;
        if (inside.has(far)) continue;
        const L = e.line.length;
        const cut = graph.cut(n, L);
        if (L < cut + ZEBRA + 4) continue;
        // Distances measured from this end of the edge, in its a→b frame.
        const at = (s: number) => (e.a === n ? s : L - s);
        const y = ROAD_Y[e.k] + PAINT;
        const half = e.w / 2;
        const z0 = at(cut + 0.4), z1 = at(cut + ZEBRA - 0.4);
        for (let lat = -half + 0.5; lat + 0.45 <= half - 0.3; lat += 1.1) band(lines, graph, e, Math.min(z0, z1), Math.max(z0, z1), lat, lat + 0.45, y, COLOR.white);
        zebras++;
        // Stop line across the lanes coming in (all of them on a one-way street).
        const inbound = e.b === n ? 1 : -1;
        if (e.oneway && e.oneway !== inbound) continue;
        const s0 = at(cut + ZEBRA + 0.1), s1 = at(cut + ZEBRA + 0.5);
        // Right of travel toward the node is right of a→b when inbound is +1.
        const [l0, l1] = e.oneway ? [-half + 0.3, half - 0.3] : inbound > 0 ? [0.2, half - 0.3] : [-half + 0.3, -0.2];
        band(lines, graph, e, Math.min(s0, s1), Math.max(s0, s1), l0, l1, y, COLOR.white);
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'markings';
  const paint = cutByWater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
  const paving = cutByWater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  for (const [builder, material, name] of [[pavements, paving, 'pavements'], [lines, paint, 'road-lines']] as const) {
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  console.info(`[markings] ${lines.triangleCount} line and ${pavements.triangleCount} footway triangles, ${zebras} zebra crossings`);
  return group;
}
