import * as THREE from 'three';
import { surface } from './shading';
import { RoadClass, RoadStandard, isPaved } from './types';
import { MeshBuilder, v3 } from './meshBuilder';
import { cutByWater } from './ground';
import { SURFACE_Y, roadLevel } from './surfaceLevels';
import { wornPaint } from './surfaceDetail';
import { DECK_BASE, DECK_SKIN, sampleAt, type Terrain } from './terrain';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Signals } from '../vehicles/signals';
import { ARROW, BAY_LENGTH, BIKE_LANE, PARKING_BAY, arrowGlyph, laneCount, paintsBikeLanes, type TurnLanes } from './turnLanes';
import { BoxGrid } from './boxGrid';

// Lane markings on the 大马路 and 小马路 (yellow centre lines, dashed white
// lane lines, edge lines, the line marking off a 小马路's non-motor lanes);
// lanes, pedestrian and stone streets have none (docs/road-standard.md).
// At signalled crossroads a stop line and a zebra crossing (斑马线) on every arm, and before the stop line the lane
// lines run solid (导向车道线) with an arrow in each lane for where it goes (导向箭头, turnLanes.ts, ISSUES R49).
// Everything stops short of the junctions,
// where the cross streets' carriageways begin. The lines run on over the flat road bridges, up on
// their decks. The kerbs and pavements are in pavements.ts.

const COLOR = {
  white: new THREE.Color('#e6e6df'),
  yellow: new THREE.Color('#dcae35'),
  /** A lot's bays painted yellow all over (paintMarks kind 5), a little duller than a line's yellow. */
  bay: new THREE.Color('#cfa53c'),
  /** A speed bump's black rubber blocks (paintMarks kind 8). */
  rubber: new THREE.Color('#26262a'),
};
const UP = new THREE.Vector3(0, 1, 0);
/** Height of the painted lines above their road ribbon. */
const PAINT = 0.012;
const LINE = 0.15;
/** Half the length along the street of a parking bay's cross line: a little over band()'s shortest piece (0.3 m), or none
 *  was ever drawn (R56's bays had only their long line until the B3 re-sweep). */
const BAY_TICK = 0.17;
/** Width of a zebra stripe. */
const STRIPE = 0.45;

const a = [0, 0, 0, 0], b = [0, 0, 0, 0], c = [0, 0, 0, 0], d = [0, 0, 0, 0];
/** Height of the tarmac on a flat bridge deck. */
const DECK_TOP = DECK_BASE + DECK_SKIN;
/** Height of paint on a deck at a point: its drawn top there, which slopes to the street at a level deck's ends (修A R93). */
let deckTop: (x: number, y: number) => number = () => DECK_TOP;

/** Where the lines go: the street's, and those up on bridge decks (`onDeck`: set for an edge that crosses one). */
interface Paint {
  lines: MeshBuilder;
  deckLines: MeshBuilder;
  onDeck: ((x: number, y: number) => boolean) | null;
}

/** Which pieces of a line to paint: (x, y) on the line, s the distance along its edge. */
type Keep = (x: number, y: number, s: number) => boolean;

/**
 * A band along edge e (in its a→b direction) between lateral offsets o1 and
 * o2 (right positive), from distance t0 to t1. `keep` can drop pieces (looked at every metre).
 */
/** How far back from a junction a narrow one-way carriageway's kerb strip is a non-motor lane with bicycles painted in it. */
const BIKE_RUN = 18;
/** A bicycle painted in a non-motor lane (非机动车道 symbol), 1.6 m long, its front toward b, at s along the edge, offset o. */
const BIKE: number[][] = (() => {
  const segs: number[][] = [];
  for (const cu of [-0.5, 0.5]) for (let k = 0; k < 8; k++) {
    const a0 = (k * Math.PI) / 4, a1 = ((k + 1) * Math.PI) / 4;
    segs.push([cu + Math.cos(a0) * 0.3, Math.sin(a0) * 0.3, cu + Math.cos(a1) * 0.3, Math.sin(a1) * 0.3]);
  }
  segs.push([-0.5, 0, -0.1, -0.36], [-0.1, -0.36, 0.36, -0.36], [0.36, -0.36, 0.5, 0], [-0.1, -0.36, 0.02, 0], [0.02, 0, -0.5, 0], [-0.1, -0.36, -0.16, -0.48], [-0.28, -0.48, -0.04, -0.48], [0.36, -0.36, 0.3, -0.54], [0.3, -0.54, 0.44, -0.56]);
  return segs;
})();
function bicycle(paint: Paint, graph: RoadGraph, e: GraphEdge, s: number, o: number, y: number, terrain: Terrain): void {
  graph.point({ edge: e, dir: 1 }, s, o, a);
  const [cx, cy, tx, ty] = a, up = terrain.flatDeckAt(cx, cy);
  const builder = up ? paint.deckLines : paint.lines;
  // u along the edge, v to its right; the bicycle's top toward the street's middle (it reads from the kerb).
  const flip = o > 0 ? 1 : -1;
  const P = (u: number, v: number) => {
    const x = cx + tx * u + ty * v * flip, z = cy + ty * u - tx * v * flip;
    return v3(x, z, up ? deckTop(x, z) + PAINT : y);
  };
  for (const [u0, v0, u1, v1] of BIKE) {
    const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, w = 0.07, nu = (-dv / l) * (w / 2), nv = (du / l) * (w / 2);
    builder.quad(P(u0 - nu, v0 - nv), P(u1 - nu, v1 - nv), P(u1 + nu, v1 + nv), P(u0 + nu, v0 + nv), COLOR.white, UP);
  }
}

/**
 * The yellow-on-zebra scan (B3 fifth re-sweep, the user: a yellow centre line runs on across a zebra crossing): while
 * the markings are built, every yellow band is looked at each half metre and the stretches on a zebra crossing (any:
 * a signal's or one painted by itself) counted. Should be 0.
 */
let zebraTest: ((x: number, y: number) => boolean) | null = null;
let yellowOnZebra = 0;
const zt = [0, 0, 0, 0];

function band(
  paint: Paint, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, o1: number, o2: number, y: number, color: THREE.Color,
  keep?: Keep,
): void {
  if (t1 - t0 < 0.3) return;
  const leg: Leg = { edge: e, dir: 1 };
  const st = [t0, t1];
  for (const s of e.line.cum) if (s > t0 + 0.05 && s < t1 - 0.05) st.push(s);
  // (Every quarter metre: by the metre a line ran on up to half a metre over a zebra crossing's edge, B3 fifth re-sweep.)
  if (keep) for (let s = t0 + 0.25; s < t1 - 0.1; s += 0.25) st.push(s);
  // (Close stations where the edge crosses a deck, to find where the line steps up onto it.)
  // (A quarter metre: up there each piece follows the deck's slope to the street at its ends, R93.)
  if (paint.onDeck) for (let s = t0 + 0.25; s < t1 - 0.1; s += 0.25) st.push(s);
  st.sort((p, q) => p - q);
  // Runs of kept pieces within one polyline segment become one quad (the band is straight there).
  const segOf = (t: number) => {
    let i = 0;
    while (i + 2 < e.line.cum.length && e.line.cum[i + 1] <= t + 1e-6) i++;
    return i;
  };
  const emit = (sa: number, sb: number, up: boolean) => {
    const builder = up ? paint.deckLines : paint.lines, h = (p: number[]) => (up ? deckTop(p[0], p[1]) + PAINT : y);
    if (zebraTest && color === COLOR.yellow) for (let s = sa + 0.25; s < sb; s += 0.5) { graph.point(leg, s, (o1 + o2) / 2, zt); if (zebraTest(zt[0], zt[1])) yellowOnZebra++; }
    graph.point(leg, sa, o1, a);
    graph.point(leg, sa, o2, b);
    graph.point(leg, sb, o2, c);
    graph.point(leg, sb, o1, d);
    builder.quad(v3(a[0], a[1], h(a)), v3(b[0], b[1], h(b)), v3(c[0], c[1], h(c)), v3(d[0], d[1], h(d)), color, UP);
  };
  let run = -1, runSeg = -1, runUp = false;
  for (let i = 0; i + 1 < st.length; i++) {
    const sa = st[i], sb = st[i + 1];
    if (sb - sa < 0.05) continue;
    let ok = true, up = false;
    if (keep || paint.onDeck) {
      graph.point(leg, (sa + sb) / 2, (o1 + o2) / 2, a);
      if (keep) ok = keep(a[0], a[1], (sa + sb) / 2);
      if (paint.onDeck) up = paint.onDeck(a[0], a[1]);
    }
    const seg = segOf((sa + sb) / 2);
    // (Up on a deck each piece stands alone, so its corners follow the deck's slope.)
    if (run >= 0 && (!ok || seg !== runSeg || up !== runUp || runUp)) {
      emit(run, sa, runUp);
      run = -1;
    }
    if (ok && run < 0) {
      run = sa;
      runSeg = seg;
      runUp = up;
    }
  }
  if (run >= 0) emit(run, st[st.length - 1], runUp);
}

/** Lane lines: 2 m painted, 4 m gap, as on the old town's roads (百度全景). */
const DASH = 2, GAP = 4;

/** Dashes (`on` metres painted, `off` gap) of a line along an edge. */
function dashes(paint: Paint, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, offset: number, y: number, on: number, off: number, keep?: Keep): void {
  for (let s = t0 + off / 2; s + 0.5 < t1; s += on + off) band(paint, graph, e, s, Math.min(s + on, t1), offset - LINE / 2, offset + LINE / 2, y, COLOR.white, keep);
}

/**
 * Where a one-way carriageway runs into the opposite one of its street (the two close up into
 * one way at a junction), its lines stop at the other's edge rather than cross its lanes: the
 * yellow lines down the middle meet in a point instead of crossing over. Undefined (paint it
 * all) for an edge that never comes that close.
 */
function clearOfOpposite(graph: RoadGraph, e: GraphEdge): Keep | undefined {
  if (!e.oneway || e.name < 0) return undefined;
  const t = [0, 0, 0, 0];
  // The opposite carriageway's edge within `margin` of (x, y), travel on e being (tx, ty).
  const inOpposite = (x: number, y: number, tx: number, ty: number, margin: number) => {
    let inside = false;
    graph.forEachNear(x, y, 8 + margin, (f, fs, dist) => {
      if (inside || f === e || f.oneway === 0 || f.name !== e.name || f.elevated !== e.elevated || dist > f.w / 2 + margin) return;
      sampleAt(f.line, fs, t);
      if ((t[2] * tx + t[3] * ty) * f.oneway < -0.5) inside = true;
    });
    return inside;
  };
  const travel = (s: number) => {
    sampleAt(e.line, s, t);
    return [t[2] * e.oneway, t[3] * e.oneway, t[0], t[1]];
  };
  let near = false;
  for (let s = 0; s <= e.line.length && !near; s += 4) {
    const [tx, ty, x, y] = travel(Math.min(s, e.line.length));
    near = inOpposite(x, y, tx, ty, e.w / 2);
  }
  if (!near) return undefined;
  return (x, y, s) => {
    const [tx, ty] = travel(s);
    return !inOpposite(x, y, tx, ty, -0.1);
  };
}

/**
 * A lane line from t0 to t1 (a→b), dashed, but solid over [s0, s1] (the stretch before a stop line where
 * lanes are kept, when s1 > s0).
 */
function laneLine(paint: Paint, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, offset: number, y: number, s0: number, s1: number, keep?: Keep): void {
  if (s1 - s0 < 1) {
    dashes(paint, graph, e, t0, t1, offset, y, DASH, GAP, keep);
    return;
  }
  s0 = Math.max(s0, t0);
  s1 = Math.min(s1, t1);
  if (s0 - t0 > DASH) dashes(paint, graph, e, t0, s0, offset, y, DASH, GAP, keep);
  band(paint, graph, e, s0, s1, offset - LINE / 2, offset + LINE / 2, y, COLOR.white, keep);
  if (t1 - s1 > DASH) dashes(paint, graph, e, s1, t1, offset, y, DASH, GAP, keep);
}

/** A yellow box's lines: their width, and the gap between the diagonals measured square to them (百度全景, about 1.6 m). */
const BOX_LINE = 0.16, BOX_STEP = 1.6;

/**
 * The yellow box markings (黄色网状线, no stopping: across a junction or before a gate; ISSUES R62), WorldData.yellowBoxes
 * [x, y, angle, length, width] each: a yellow outline and diagonals both ways across it, painted on the ground there,
 * cut into pieces of 2 m or less to follow it. Returns how many.
 */
function yellowBoxes(lines: MeshBuilder, terrain: Terrain, boxes: number[]): number {
  let n = 0;
  for (let i = 0; i + 4 < boxes.length; i += 5, n++) {
    const [x, y, ang, len, wid] = boxes.slice(i, i + 5);
    const ux = Math.cos(ang), uy = Math.sin(ang), hl = len / 2, hw = wid / 2;
    // (Over an asphalt yard drawn as a plaza, on its surface, not under it: a side lane's mouth, B3 桃花坞大街 second road
    // re-sweep.)
    const at = (u: number, w: number) => {
      const px = x + ux * u - uy * w, py = y + uy * u + ux * w;
      return v3(px, py, Math.max(terrain.heightAt(px, py), SURFACE_Y.plaza) + PAINT);
    };
    const strip = (u0: number, w0: number, u1: number, w1: number) => {
      const l = Math.hypot(u1 - u0, w1 - w0);
      if (l < 0.05) return;
      const nu = (-(w1 - w0) / l) * (BOX_LINE / 2), nw = ((u1 - u0) / l) * (BOX_LINE / 2), k = Math.ceil(l / 2);
      for (let j = 0; j < k; j++) {
        const a0 = j / k, a1 = (j + 1) / k;
        const pu = u0 + (u1 - u0) * a0, pw = w0 + (w1 - w0) * a0, qu = u0 + (u1 - u0) * a1, qw = w0 + (w1 - w0) * a1;
        lines.quad(at(pu - nu, pw - nw), at(qu - nu, qw - nw), at(qu + nu, qw + nw), at(pu + nu, pw + nw), COLOR.yellow, UP);
      }
    };
    const e = BOX_LINE / 2;
    strip(-hl, -hw + e, hl, -hw + e);
    strip(-hl, hw - e, hl, hw - e);
    strip(-hl + e, -hw, -hl + e, hw);
    strip(hl - e, -hw, hl - e, hw);
    // The diagonals w = s·u + c, both ways, clipped to the box.
    const dc = BOX_STEP * Math.SQRT2;
    for (const s of [1, -1]) {
      for (let c = -(hl + hw) + dc / 2; c < hl + hw; c += dc) {
        // u where the line meets w = -hw and w = hw, kept within -hl..hl.
        const ua = (-hw - c) / s, ub = (hw - c) / s;
        const u0 = Math.max(-hl, Math.min(ua, ub)), u1 = Math.min(hl, Math.max(ua, ub));
        if (u1 - u0 > 0.1) strip(u0, s * u0 + c, u1, s * u1 + c);
      }
    }
  }
  return n;
}

/**
 * Whether a point is on one of the zebras painted by themselves, away from any signal (WorldData.paintMarks kind 0), 0.3 m
 * past their ends and 0.6 m past their sides. Signals.onCrosswalk knows only the signalled ones (B3 fifth re-sweep; the
 * kerb railings stop at these too, ISSUES R82).
 */
export function paintedZebraTest(marks: number[]): (x: number, y: number) => boolean {
  const zebras: number[][] = [];
  for (let i = 0; i + 5 < marks.length; i += 6) {
    if (marks[i] !== 0) continue;
    const [, x, y, ang, len, wid] = marks.slice(i, i + 6);
    zebras.push([x, y, Math.cos(ang), Math.sin(ang), len / 2 + 0.3, wid / 2 + 0.6]);
  }
  // (Only the zebras whose box the point is in, ISSUES F25: every metre of every yellow line asked this of all of them.)
  const grid = new BoxGrid(40);
  for (const [cx, cy, , , hl, hw] of zebras) grid.add(cx - hl - hw - 0.5, cy - hl - hw - 0.5, cx + hl + hw + 0.5, cy + hl + hw + 0.5);
  return (x, y) => grid.within(x, y, x, y).some((id) => {
    const [cx, cy, ux, uy, hl, hw] = zebras[id];
    const dx = x - cx, dy = y - cy;
    return Math.abs(dx * ux + dy * uy) < hl && Math.abs(-dx * uy + dy * ux) < hw;
  });
}

/**
 * Other road paint (B3 second re-sweep), WorldData.paintMarks [kind, x, y, angle, length, width] each: 0 a zebra crossing
 * with no signal (white bars along the street 0.45 m wide a metre apart, straight across), 1 a yellow box along a kerb
 * where bikes and e-bikes park (its outline and a cross line every 2 m), 2 the yellow zigzag before a bus stop (a line
 * along the kerb and a zigzag out from it); (B3 third re-sweep, 大营弄 全景 2022-09) 3 a dashed yellow centre line down a
 * lane the length given (2 m dashes, 4 m gaps), 4 a white diamond ahead of a crossing (人行横道预告, its outline the
 * length and width given); 8 a speed bump (减速带) across the carriageway, len deep, wid across. Returns how many.
 */
function paintMarks(lines: MeshBuilder, terrain: Terrain, marks: number[], onZebra: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let i = 0; i + 5 < marks.length; i += 6, n++) {
    const [kind, x, y, ang, len, wid] = marks.slice(i, i + 6);
    const ux = Math.cos(ang), uy = Math.sin(ang), hl = len / 2, hw = wid / 2;
    const at = (u: number, w: number) => {
      const px = x + ux * u - uy * w, py = y + uy * u + ux * w;
      return v3(px, py, terrain.heightAt(px, py) + PAINT);
    };
    const strip = (u0: number, w0: number, u1: number, w1: number, width: number, color: THREE.Color) => {
      const l = Math.hypot(u1 - u0, w1 - w0);
      if (l < 0.05) return;
      const nu = (-(w1 - w0) / l) * (width / 2), nw = ((u1 - u0) / l) * (width / 2), k = Math.ceil(l / 2);
      for (let j = 0; j < k; j++) {
        const a0 = j / k, a1 = (j + 1) / k;
        const pu = u0 + (u1 - u0) * a0, pw = w0 + (w1 - w0) * a0, qu = u0 + (u1 - u0) * a1, qw = w0 + (w1 - w0) * a1;
        lines.quad(at(pu - nu, pw - nw), at(qu - nu, qw - nw), at(qu + nu, qw + nw), at(pu + nu, pw + nw), color, UP);
      }
    };
    if (kind === 0) {
      for (let w = -hw + 0.3; w + STRIPE <= hw - 0.2; w += 1.0) strip(-hl, w + STRIPE / 2, hl, w + STRIPE / 2, STRIPE, COLOR.white);
    } else if (kind === 1) {
      const e = BOX_LINE / 2;
      strip(-hl, -hw + e, hl, -hw + e, BOX_LINE, COLOR.yellow);
      strip(-hl, hw - e, hl, hw - e, BOX_LINE, COLOR.yellow);
      for (let u = -hl; u <= hl + 0.01; u += Math.max(1, len / Math.max(1, Math.round(len / 2)))) strip(u, -hw, u, hw, BOX_LINE, COLOR.yellow);
    } else if (kind === 3) {
      // (Broken where it meets a zebra crossing, by half metres: B3 fifth re-sweep.)
      for (let u = -hl; u < hl - 0.3; u += 6) {
        let from: number | null = null;
        const end = Math.min(hl, u + 2);
        for (let v = u; v <= end + 1e-6; v += 0.25) {
          const px = x + ux * Math.min(v, end), py = y + uy * Math.min(v, end), on = v < end && onZebra(px, py);
          if (!on && from === null && v < end) from = v;
          else if ((on || v >= end - 1e-6) && from !== null) { if (Math.min(v, end) - from > 0.2) strip(from, 0, Math.min(v, end), 0, 0.15, COLOR.yellow); from = null; }
        }
      }
    } else if (kind === 5 || kind === 6) {
      // (B3 fifth re-sweep) A parking bay on a lot off the street (桃花坞大街 at 中街路, 全景 2020-03 #4): len wide along
      // its row, wid deep; 5 painted yellow all over with white lines either side and across its back, 6 a yellow outline
      // only (廖家巷's forecourt, 2022-09). On a lot drawn as a plaza the paint sits on its surface, not under it.
      const lift = (u: number, w: number) => { const v = at(u, w); v.y = Math.max(v.y, SURFACE_Y.plaza + PAINT); return v; };
      const fill = (u0: number, w0: number, u1: number, w1: number, color: THREE.Color) => lines.quad(lift(u0, w0), lift(u1, w0), lift(u1, w1), lift(u0, w1), color, UP);
      const e = 0.06, line = kind === 5 ? COLOR.white : COLOR.yellow;
      if (kind === 5) fill(-hl + e, -hw + e, hl - e, hw - e, COLOR.bay);
      fill(-hl - e, -hw, -hl + e, hw, line);
      fill(hl - e, -hw, hl + e, hw, line);
      fill(-hl, hw - 2 * e, hl, hw, line);
    } else if (kind === 7) {
      // (B3 fifth re-sweep) A lane arrow by itself (桃花桥路 at 桃花坞大街, 2022-09 #10): the angle the way of travel, len
      // its length, wid the arrow's moves (turnLanes.ts Move bits); drawn as the junctions' arrows are.
      const glyph = arrowGlyph(wid);
      if (glyph) {
        // u along travel from the tail, v to the right of it (−w here).
        const Q = (u: number, v: number) => at(u - hl, -v);
        for (const [u0, v0, u1, v1, w] of glyph.segs) {
          const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, nu = (-dv / l) * (w / 2), nv = (du / l) * (w / 2);
          lines.quad(Q(u0 - nu, v0 - nv), Q(u1 - nu, v1 - nv), Q(u1 + nu, v1 + nv), Q(u0 + nu, v0 + nv), COLOR.white, UP);
        }
        for (const [u, v, du, dv, l2, w] of glyph.heads) {
          const l = Math.hypot(du, dv), fu = du / l, fv = dv / l;
          lines.tri(Q(u - fv * (w / 2), v + fu * (w / 2)), Q(u + fv * (w / 2), v - fu * (w / 2)), Q(u + fu * l2, v + fv * l2), COLOR.white, UP);
        }
      }
    } else if (kind === 8) {
      // A speed bump (减速带, 路面表 point rows; sweep-plan 第 9 步): a strip of rubber blocks across the carriageway, len
      // deep along the street, wid across, yellow and black by turns half a metre each, standing a few centimetres up.
      const lift = 0.04, blocks = Math.max(2, Math.round(wid / 0.5));
      for (let k = 0; k < blocks; k++) {
        const w0 = -hw + (wid * k) / blocks, w1 = -hw + (wid * (k + 1)) / blocks, color = k % 2 ? COLOR.rubber : COLOR.yellow;
        const up = (u: number, w: number) => { const v = at(u, w); v.y += lift; return v; };
        lines.quad(up(-hl, w0), up(hl, w0), up(hl, w1), up(-hl, w1), color, UP);
      }
    } else if (kind === 4) {
      strip(-hl, 0, 0, hw, 0.15, COLOR.white); strip(0, hw, hl, 0, 0.15, COLOR.white);
      strip(hl, 0, 0, -hw, 0.15, COLOR.white); strip(0, -hw, -hl, 0, 0.15, COLOR.white);
    } else {
      // The kerb is on its left (+w): a line along it, the zigzag out from it.
      const kerb = hw - BOX_LINE / 2;
      strip(-hl, kerb, hl, kerb, BOX_LINE, COLOR.yellow);
      const teeth = Math.max(2, Math.round(len / 2));
      for (let k = 0; k < teeth; k++) {
        const u0 = -hl + (len * k) / teeth, u1 = u0 + len / teeth / 2, u2 = u0 + len / teeth;
        strip(u0, -kerb, u1, kerb, BOX_LINE, COLOR.yellow);
        strip(u1, kerb, u2, -kerb, BOX_LINE, COLOR.yellow);
      }
    }
  }
  return n;
}

/** The default codes of a two-way way's stretch where its 路面表 can't say (-1): markings' own rule. */
const ownCentre = (e: GraphEdge): number => (e.w >= 12 ? 3 : e.w >= 6 ? 2 : 0);
const ownKerb = (e: GraphEdge): number => (paintsBikeLanes(e) ? 1 : e.bays ? 6 : 0);

/**
 * A stretch of a 路面表 (RoadData.sg, sweep-plan 第 9 步) on edge e from t0 to t1: centre 0 none, 1 single yellow dashed
 * (2 m on, 4 off), 2 single yellow solid, 3 double yellow, 4 yellow dashed (left of a→b) beside solid, 5 white dashed
 * (2 m on, 4 off: lanes the same way, or a lane not split by direction, R66); edge 0 none, 1
 * white, 2 single yellow (no waiting); kerb bits 1 a non-motor lane painted off along each kerb, 2 bays right of a→b, 4
 * left. Lane lines between motor lanes only with nothing along the kerbs, as the way's own rule.
 */
function stretch(paint: Paint, graph: RoadGraph, e: GraphEdge, t0: number, t1: number, y: number, centre: number, edge: number, kerb: number, zebra: Keep | undefined, turns: TurnLanes, o0 = t0, o1 = t1): void {
  if (t1 - t0 < 0.3) return;
  const half = e.w / 2, lane = e.s !== null && e.s >= RoadStandard.Lane;
  const yellowDash = (o: number) => {
    for (let s = t0 + 1; s < t1 - 0.3; s += DASH + GAP) band(paint, graph, e, s, Math.min(t1, s + DASH), o - LINE / 2, o + LINE / 2, y, COLOR.yellow, zebra);
  };
  if (e.oneway && !lane) {
    // A one-way half of a dual carriageway (R65): its share of the stretch. The middle line, where the halves are drawn
    // together across one (median 2), painted whole by the half heading east (north on a north–south street) on the edge
    // the two share; a railing's or a belt's middle is the way's own. Its kerb edge line, non-motor lane or bays on its
    // kerb side (right of travel, e.oneway's side); a non-motor lane behind a railing or a belt (-1) the way's own.
    const na = graph.nodes[e.a], nb = graph.nodes[e.b], dx = nb.x - na.x, dy = nb.y - na.y;
    const paints = Math.abs(dx) >= Math.abs(dy) ? dx > 0 : dy > 0;
    if (e.median === 2 && paints && centre > 0) {
      const o = -e.oneway * half;
      if (centre === 1) yellowDash(o);
      else if (centre === 2) band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.yellow, zebra);
      else if (centre === 3) for (const d of [-0.13, 0.13]) band(paint, graph, e, t0, t1, o + d - 0.06, o + d + 0.06, y, COLOR.yellow, zebra);
      else if (centre === 4) { band(paint, graph, e, t0, t1, o + 0.07, o + 0.19, y, COLOR.yellow, zebra); yellowDash(o - 0.13); }
      else if (centre === 5) dashes(paint, graph, e, t0, t1, o, y, DASH, GAP, zebra);
    }
    // (The rest stops at the junctions: o0..o1.)
    t0 = o0; t1 = o1;
    if (t1 - t0 < 0.3) return;
    const side = e.oneway;
    // (Beside a railing or a belt, the yellow line along its middle edge as the way's own rule paints it; lines between
    // its motor lanes; the line before a non-motor lane behind a railing or belt.)
    if (e.median && e.median !== 2 && e.w >= 6) { const o = -side * (half - 0.25); band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.yellow, zebra); }
    if (e.w >= 6) {
      const width = e.w - e.fence - e.belt, n = laneCount(e, width);
      for (let i = 1; i < n; i++) laneLine(paint, graph, e, t0, t1, side * (-half + (i * width) / n), y, 0, 0, zebra);
      if (e.fence && !e.open) { const o = side * (half - e.fence - (e.belt ? e.belt + 0.35 : 0)); band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white, zebra); }
    }
    if (edge === 1) band(paint, graph, e, t0, t1, side * (half - 0.35) - LINE / 2, side * (half - 0.35) + LINE / 2, y, COLOR.white, zebra);
    else if (edge === 2) band(paint, graph, e, t0, t1, side * (half - 0.25) - 0.06, side * (half - 0.25) + 0.06, y, COLOR.yellow, zebra);
    if (kerb < 0) return;
    // (kerb 8: behind its own railing or belt, whose line before the non-motor lane is painted above; only bays here.)
    if ((kerb & (side > 0 ? 2 : 4)) !== 0) {
      const o = side * (half - PARKING_BAY);
      band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white, zebra);
      const [i0, i1] = side > 0 ? [o, side * (half - 0.35)] : [side * (half - 0.35), o];
      for (let s = t0; s <= t1 + 0.01; s += BAY_LENGTH) band(paint, graph, e, Math.max(t0, s - BAY_TICK), Math.min(t1, s + BAY_TICK), i0, i1, y, COLOR.white, zebra);
    } else if (kerb & 1 && !(kerb & 8)) band(paint, graph, e, t0, t1, side * (half - BIKE_LANE) - LINE / 2, side * (half - BIKE_LANE) + LINE / 2, y, COLOR.white, zebra);
    return;
  }
  if (centre < 0) centre = lane ? 0 : ownCentre(e);
  if (kerb < 0) kerb = lane ? 0 : ownKerb(e);
  else if (kerb & 8) kerb = lane ? kerb & 6 : ownKerb(e);
  if (centre === 1) yellowDash(0);
  else if (centre === 2) band(paint, graph, e, t0, t1, -LINE / 2, LINE / 2, y, COLOR.yellow, zebra);
  else if (centre === 3) for (const o of [-0.13, 0.13]) band(paint, graph, e, t0, t1, o - 0.06, o + 0.06, y, COLOR.yellow, zebra);
  else if (centre === 4) { band(paint, graph, e, t0, t1, 0.07, 0.19, y, COLOR.yellow, zebra); yellowDash(-0.13); }
  else if (centre === 5) dashes(paint, graph, e, t0, t1, 0, y, DASH, GAP, zebra);
  t0 = o0; t1 = o1;
  if (t1 - t0 < 0.3) return;
  for (const side of [1, -1]) {
    if (edge === 1) band(paint, graph, e, t0, t1, side * (half - 0.35) - LINE / 2, side * (half - 0.35) + LINE / 2, y, COLOR.white, zebra);
    else if (edge === 2) band(paint, graph, e, t0, t1, side * (half - 0.25) - 0.06, side * (half - 0.25) + 0.06, y, COLOR.yellow, zebra);
    const bays = (kerb & (side > 0 ? 2 : 4)) !== 0;
    if (bays) {
      const o = side * (half - PARKING_BAY);
      band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white, zebra);
      const [i0, i1] = side > 0 ? [o, side * (half - 0.35)] : [side * (half - 0.35), o];
      for (let s = t0; s <= t1 + 0.01; s += BAY_LENGTH) band(paint, graph, e, Math.max(t0, s - BAY_TICK), Math.min(t1, s + BAY_TICK), i0, i1, y, COLOR.white, zebra);
    } else if (kerb & 1) band(paint, graph, e, t0, t1, side * (half - BIKE_LANE) - LINE / 2, side * (half - BIKE_LANE) + LINE / 2, y, COLOR.white, zebra);
  }
  if (!(kerb & ~16) && !lane && !e.oneway) {
    const n = laneCount(e, half), L = e.line.length;
    for (const side of [1, -1] as const) {
      let g0 = 0, g1 = 0;
      const ap = n > 1 ? turns.approach({ edge: e, dir: side }) : null;
      if (ap && ap.painted && ap.guide > 0) [g0, g1] = side > 0 ? [L - ap.stop - ap.guide, L - ap.stop] : [ap.stop, ap.stop + ap.guide];
      for (let i = 1; i < n; i++) laneLine(paint, graph, e, t0, t1, side * ((i * half) / n), y, g0, g1, zebra);
    }
  }
}

export function buildMarkings(graph: RoadGraph, signals: Signals, terrain: Terrain, turns: TurnLanes, anisotropy = 1, boxes: number[] = [], marks: number[] = []): THREE.Group {
  const lines = new MeshBuilder(), deckLines = new MeshBuilder();
  const paint: Paint = { lines, deckLines, onDeck: null };
  // No line runs on across a zebra crossing laid past where the lines stop (two carriageways parting,
  // a slip road crossed with its street: 临顿路 by 状元博物馆, ISSUES R46). Only edges near a crossing look.
  const zebraAt = new Map<string, true>();
  for (const cw of signals.crosswalks) {
    const x = cw.ox + cw.ux * cw.far, y = cw.oy + cw.uy * cw.far;
    for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) zebraAt.set(`${Math.floor(x / 40) + gx},${Math.floor(y / 40) + gy}`, true);
  }
  // (And the zebras painted by themselves, away from any signal (marks of kind 0): the yellow lines stop at them too.
  // B3 fifth re-sweep: 大营弄's centre line and 桃花桥路's ran on across theirs.)
  for (let i = 0; i + 5 < marks.length; i += 6) {
    if (marks[i] !== 0) continue;
    const x = marks[i + 1], y = marks[i + 2];
    for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) zebraAt.set(`${Math.floor(x / 40) + gx},${Math.floor(y / 40) + gy}`, true);
  }
  const onMarkZebra = paintedZebraTest(marks);
  const onZebra = (x: number, y: number) => signals.onCrosswalk(x, y) || onMarkZebra(x, y);
  const offZebra: Keep = (x, y) => !onZebra(x, y);
  // (Any point of the edge, not only its ends: a zebra painted by itself can be in the middle of a long one.)
  const nearZebra = (e: GraphEdge) => {
    for (let i = 0; i < e.line.pts.length; i += 2) if (zebraAt.has(`${Math.floor(e.line.pts[i] / 40)},${Math.floor(e.line.pts[i + 1] / 40)}`)) return true;
    return false;
  };
  zebraTest = onZebra;
  yellowOnZebra = 0;
  const both = (p?: Keep, q?: Keep): Keep | undefined => (p && q ? (x, y, s) => p(x, y, s) && q(x, y, s) : p ?? q);
  const onDeck = (x: number, y: number) => terrain.flatDeckAt(x, y);
  deckTop = (x, y) => terrain.deckTopAt(x, y) ?? DECK_TOP;
  const leg0: Leg = { edge: null as unknown as GraphEdge, dir: 1 };

  for (const e of graph.edges) {
    // (Nor a street shut to the town's traffic behind a gate or a site's hoarding, nt: 阊门西街 under works, 桃花坞大街 2022-09
    // #5 looking 167°, no centre line; B3 road re-sweep.)
    // (A 路面表's stretches, RoadData.sg: painted by their codes, a dual carriageway's halves their share, ISSUES R64, R65.)
    const sgOn = !!e.sg;
    if (e.elevated || e.a === e.b || e.s === null || (e.s > RoadStandard.Street && !e.noParking && !sgOn) || e.gated) continue;
    // (Nor a link inside a junction at a moat bridge's head, between a divided cross street's halves: all crossing, no
    // lines, RoadGraph.insideJunction, 丙1 ISSUES R88.)
    if (graph.insideJunction(e)) continue;
    const L = e.line.length;
    // Does it cross a flat deck anywhere?
    leg0.edge = e;
    paint.onDeck = null;
    for (let s = 0; s <= L && !paint.onDeck; s += 2) {
      graph.point(leg0, Math.min(s, L), 0, a);
      if (terrain.deckAt(a[0], a[1])) paint.onDeck = onDeck;
    }
    const half = e.w / 2;
    // Painted lines stop where the junction's turning curves begin.
    const j0 = graph.isJunction(e.a), j1 = graph.isJunction(e.b);
    const t0 = j0 ? graph.cut(e.a, L) : 0, t1 = L - (j1 ? graph.cut(e.b, L) : 0);
    const y = roadLevel(e.s, e.k) + PAINT;
    /** The way's own rule over t0..t1. */
    const sd = e.s;
    const own = (t0: number, t1: number): void => {
      if (e.noParking === 1 && sd > RoadStandard.Street) {
        // A lane's no-parking lines: a double yellow line just in from each kerb (苏州大学, 百度全景 2017).
        if (t1 - t0 >= 2) for (const side of [1, -1]) for (const o of [half - 0.3, half - 0.55]) band(paint, graph, e, t0, t1, side * o - 0.05, side * o + 0.05, y, COLOR.yellow, nearZebra(e) ? offZebra : undefined);
        return;
      }
      if (e.noParking === 2) {
        // No waiting: a single yellow line along each kerb (吉由巷, 旧学前 2019), in place of a street's white edge line.
        if (t1 - t0 >= 2) for (const side of [1, -1]) band(paint, graph, e, t0, t1, side * (half - 0.25) - 0.06, side * (half - 0.25) + 0.06, y, COLOR.yellow, nearZebra(e) ? offZebra : undefined);
        if (sd > RoadStandard.Street) return;
      }
      // (A narrow carriageway of a divided street still has its half of the yellow line: 白塔西路's south side, R57.)
      if (t1 - t0 >= 2 && e.w < 6 && e.oneway && e.median) {
        // (Drawn together, median 2: one single yellow line on the edge the two share, painted by one of them only; each
        // painting its half 5 cm in made a double yellow line where the panorama has one, 桃花坞大街 2022-09 #13, B3 road
        // re-sweep.)
        const o = -e.oneway * (half - (e.median === 2 ? 0 : 0.25));
        // (Both halves run a→b with their traffic, so the one heading east paints it; a dashed yellow line, 3 m on and 3 off,
        // as 桃花坞大街's, 2022-09 #7, #8. The rest keep their solid half line.)
        if (e.median !== 2) band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.yellow, nearZebra(e) ? offZebra : undefined);
        else if (graph.nodes[e.b].x > graph.nodes[e.a].x) for (let s0 = t0; s0 < t1 - 0.5; s0 += 6) band(paint, graph, e, s0, Math.min(t1, s0 + 3), o - LINE / 2, o + LINE / 2, y, COLOR.yellow, nearZebra(e) ? offZebra : undefined);
        if (e.bays) {
          // Parking bays along its kerb (桃花坞大街 west of 中街路, 全景 2022-09 #13; B3 re-sweep): as a two-way street's.
          const side = e.oneway, zebra = nearZebra(e) ? offZebra : undefined, k = side * (half - PARKING_BAY);
          band(paint, graph, e, t0, t1, k - LINE / 2, k + LINE / 2, y, COLOR.white, zebra);
          const [i0, i1] = side > 0 ? [k, half - 0.35] : [-(half - 0.35), k];
          // The last 18 m before a junction the strip is a non-motor lane, bicycles painted in it, not bays (#10, #11).
          const near0 = j0 ? t0 + BIKE_RUN : t0, near1 = j1 ? t1 - BIKE_RUN : t1;
          for (let s = near0; s <= near1 + 0.01; s += BAY_LENGTH) band(paint, graph, e, Math.max(t0, s - BAY_TICK), Math.min(t1, s + BAY_TICK), i0, i1, y, COLOR.white, zebra);
          const mid = side * (half - PARKING_BAY / 2);
          for (const s of [...(j0 ? [t0 + 5, t0 + 13] : []), ...(j1 ? [t1 - 5, t1 - 13] : [])]) if (s > t0 && s < t1) bicycle(paint, graph, e, s, mid, y, terrain);
        }
        return;
      }
      if (t1 - t0 < 2 || e.w < 6) return;
      const zebra = nearZebra(e) ? offZebra : undefined;
      const keep = both(clearOfOpposite(graph, e), zebra);
      // The solid stretch before a signal's stop line for the lanes going each way (a→b frame).
      const guideOf = (dir: 1 | -1): [number, number] => {
        const ap = turns.approach({ edge: e, dir });
        if (!ap.painted || ap.guide <= 0) return [0, 0];
        return dir > 0 ? [L - ap.stop - ap.guide, L - ap.stop] : [ap.stop, ap.stop + ap.guide];
      };
      // Edge lines. Next to the opposite carriageway (a railing or nothing between) the line is yellow:
      // either side of the railing, or the two halves of a double yellow line.
      for (const side of [1, -1]) {
        const centre = e.median && side === -e.oneway;
        const o = side * (half - (centre ? (e.median === 2 ? 0.05 : 0.25) : 0.35));
        if (!centre && e.noParking === 2) return;
        band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, centre ? COLOR.yellow : COLOR.white, keep);
      }
      if (e.oneway) {
        // Lane lines across the motor lanes; a solid line marks off the non-motor lane behind a
        // railing or painted, or edges the motor lanes along a planted belt.
        // Offsets here are right of a→b, which is right of travel when the traffic runs a→b.
        const width = e.w - e.fence - e.belt, n = laneCount(e, width);
        const [g0, g1] = guideOf(e.oneway);
        for (let i = 1; i < n; i++) laneLine(paint, graph, e, t0, t1, e.oneway * (-half + (i * width) / n), y, g0, g1, keep);
        // (Not where the non-motor lane is open, only as drawn: RoadData.fo, R70.)
        if (e.fence && !e.open) {
          const o = e.oneway * (half - e.fence - (e.belt ? e.belt + 0.35 : 0));
          band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white, zebra);
        }
      } else {
        // Yellow centre line: double on wide roads.
        if (e.w >= 12) for (const o of [-0.13, 0.13]) band(paint, graph, e, t0, t1, o - 0.06, o + 0.06, y, COLOR.yellow, zebra);
        else band(paint, graph, e, t0, t1, -LINE / 2, LINE / 2, y, COLOR.yellow, zebra);
        if (paintsBikeLanes(e)) {
          // One motor lane each way, and a non-motor lane along each kerb behind a solid line.
          for (const side of [1, -1]) band(paint, graph, e, t0, t1, side * (half - BIKE_LANE) - LINE / 2, side * (half - BIKE_LANE) + LINE / 2, y, COLOR.white, zebra);
        } else if (e.bays) {
          // Parking bays along each kerb (ISSUES R56): a line the length of the street, a cross line every bay.
          for (const side of [1, -1]) {
            const o = side * (half - PARKING_BAY);
            band(paint, graph, e, t0, t1, o - LINE / 2, o + LINE / 2, y, COLOR.white, zebra);
            const [i0, i1] = side > 0 ? [o, side * (half - 0.35)] : [side * (half - 0.35), o];
            for (let s = t0; s <= t1 + 0.01; s += BAY_LENGTH) band(paint, graph, e, Math.max(t0, s - BAY_TICK), Math.min(t1, s + BAY_TICK), i0, i1, y, COLOR.white, zebra);
          }
        } else {
          const n = laneCount(e, half);
          for (const side of [1, -1] as const) {
            const [g0, g1] = n > 1 ? guideOf(side) : [0, 0];
            for (let i = 1; i < n; i++) laneLine(paint, graph, e, t0, t1, side * ((i * half) / n), y, g0, g1, zebra);
          }
        }
      }
    };
    if (!sgOn) { own(t0, t1); continue; }
    // The stretches over t0..t1, and the way's own rule between them.
    // (Its middle line runs on across the mouth of a lane or a paved street, where the street itself goes straight on and
    // nothing else meets it there: the panoramas' centre lines don't stop for an alley, 邵磨针巷 2019-04. Edge lines and
    // bays stop as at any junction. R65.)
    const through = (node: number): boolean => {
      const arms = graph.nodes[node].edges;
      return e.name >= 0 && arms.filter((id) => graph.edges[id].name === e.name).length === 2
        && arms.every((id) => graph.edges[id].name === e.name || (graph.edges[id].s ?? RoadStandard.Lane) >= RoadStandard.Lane);
    };
    const c0 = j0 && through(e.a) ? 0 : t0, c1 = j1 && through(e.b) ? L : t1;
    const sg = e.sg!, pieces: [number, number, number][] = [];
    for (let k = 0; k + 4 < sg.length; k += 5) {
      const p0 = Math.max(c0, sg[k]), p1 = Math.min(c1, sg[k + 1]);
      if (p1 - p0 > 0.05) pieces.push([p0, p1, k]);
    }
    pieces.sort((p, q) => p[0] - q[0]);
    let at = c0;
    for (const [p0, p1, k] of pieces) {
      if (Math.min(p0, t1) - Math.max(at, t0) > 0.5 && (sd <= RoadStandard.Street || e.noParking)) own(Math.max(at, t0), Math.min(p0, t1));
      stretch(paint, graph, e, Math.max(p0, at), p1, y, sg[k + 2], sg[k + 3], sg[k + 4], nearZebra(e) ? offZebra : undefined, turns, Math.max(p0, at, t0), Math.min(p1, t1));
      at = Math.max(at, p1);
    }
    at = Math.max(at, t0);
    if (t1 - at > 0.5 && (sd <= RoadStandard.Street || e.noParking)) own(at, t1);
  }

  paint.onDeck = null;
  // Zebra crossings straight across every arm of a signalled crossroads, over
  // both halves of a dual carriageway (the median between is left open).
  const zebras = signals.crosswalks.length;
  for (const cw of signals.crosswalks) {
    const P = (s: number, l: number, y: number) => v3(cw.ox + cw.ux * s - cw.uy * l, cw.oy + cw.uy * s + cw.ux * l, y);
    for (let l = cw.lo + 0.35; l + STRIPE <= cw.hi - 0.25; l += 1.0) {
      const lane = cw.lanes.find((ln) => l >= ln.lo + 0.2 && l + STRIPE <= ln.hi - 0.2);
      if (!lane) continue;
      const y = roadLevel(lane.edge.s, lane.edge.k) + PAINT;
      lines.quad(P(cw.near, l + STRIPE, y), P(cw.near, l, y), P(cw.far, l, y), P(cw.far, l + STRIPE, y), COLOR.white, UP);
    }
  }
  // Stop lines across the lanes coming in, just short of the crossing.
  for (const ix of signals.intersections) {
    for (const ap of ix.approaches) {
      const e = ap.leg.edge;
      // (None on a paved street cars use: 宫巷 at 干将路, R38; nor at a lane's mouth, R46.)
      if (e.elevated || e.k > RoadClass.Minor || isPaved(e.s) || e.s === RoadStandard.Lane) continue;
      const L = e.line.length;
      const n = graph.endNode(ap.leg);
      const back = graph.cut(n, L) + signals.stopBack(ap.leg);
      if (L < back + 0.5) continue;
      // Distances measured from the junction end of the edge, in its a→b frame.
      const at = (s: number) => (e.a === n ? s : L - s);
      const y = roadLevel(e.s, e.k) + PAINT;
      const half = e.w / 2;
      const s0 = at(back - 0.4), s1 = at(back);
      // Right of travel toward the node is right of a→b when inbound is +1.
      const inbound = ap.leg.dir;
      const [l0, l1] = e.oneway ? [-half + 0.3, half - 0.3] : inbound > 0 ? [0.2, half - 0.3] : [-half + 0.3, -0.2];
      band(paint, graph, e, Math.min(s0, s1), Math.max(s0, s1), l0, l1, y, COLOR.white);
    }
  }

  // The arrows in each lane coming in to a signal: just short of the stop line, again 20 m back while the
  // lines are solid, and once more on the dashed stretch before (GB 5768.3: repeated, at least twice).
  let arrows = 0;
  const pt = [0, 0, 0, 0];
  for (const ix of signals.intersections) {
    for (const sap of ix.approaches) {
      const leg = sap.leg, e = leg.edge, ap = turns.approach(leg);
      if (!ap.painted) continue;
      const L = e.line.length, y = roadLevel(e.s, e.k) + PAINT;
      const tips = [ap.stop + 3, ap.stop + 23, ap.stop + 48].filter((d) => d + ARROW + 4 < L);
      ap.offsets.forEach((offset, i) => {
        const glyph = arrowGlyph(ap.masks[i]);
        if (!glyph) return;
        for (const d of tips) {
          // Along travel at distance d from the junction end; the arrow is short enough to lie straight.
          graph.point(leg, L - d - ARROW / 2, offset, pt);
          const cx = pt[0], cy = pt[1], tx = pt[2], ty = pt[3];
          if (signals.onCrosswalk(cx, cy)) continue;
          const up = terrain.flatDeckAt(cx, cy);
          const builder = up ? deckLines : lines;
          // u along travel from the tail, v right of travel: right is (ty, -tx) on the map.
          const P = (u: number, v: number) => {
            const x = cx + tx * (u - ARROW / 2) + ty * v, z = cy + ty * (u - ARROW / 2) - tx * v;
            return v3(x, z, up ? deckTop(x, z) + PAINT : y);
          };
          for (const [u0, v0, u1, v1, w] of glyph.segs) {
            const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, nu = (-dv / l) * (w / 2), nv = (du / l) * (w / 2);
            builder.quad(P(u0 - nu, v0 - nv), P(u1 - nu, v1 - nv), P(u1 + nu, v1 + nv), P(u0 + nu, v0 + nv), COLOR.white, UP);
          }
          for (const [u, v, du, dv, len, w] of glyph.heads) {
            const l = Math.hypot(du, dv), fu = du / l, fv = dv / l;
            builder.tri(P(u - fv * (w / 2), v + fu * (w / 2)), P(u + fv * (w / 2), v - fu * (w / 2)), P(u + fu * len, v + fv * len), COLOR.white, UP);
          }
          arrows++;
        }
      });
    }
  }

  const yellow = yellowBoxes(lines, terrain, boxes);
  const painted = paintMarks(lines, terrain, marks, onZebra);
  const onZebraM = yellowOnZebra / 2;
  zebraTest = null;

  const group = new THREE.Group();
  group.name = 'markings';
  const paintMaterial = () => wornPaint(surface({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }, { roughness: 0.7 }), anisotropy);
  const material = cutByWater(paintMaterial());
  const lineTriangles = lines.triangleCount + deckLines.triangleCount;
  const mesh = new THREE.Mesh(lines.build(), material);
  mesh.name = 'road-lines';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  // Up on the decks, over the water, nothing is cut away.
  if (deckLines.triangleCount) {
    const onDecks = new THREE.Mesh(deckLines.build(), paintMaterial());
    onDecks.name = 'deck-lines';
    onDecks.receiveShadow = true;
    onDecks.matrixAutoUpdate = false;
    group.add(onDecks);
  }
  group.userData.yellowOnZebra = onZebraM;
  console.info(`[markings] ${lineTriangles} line triangles, ${zebras} zebra crossings, ${arrows} lane arrows, ${yellow} yellow boxes, ${painted} other marks, ${onZebraM} m of yellow line on zebras`);
  return group;
}
