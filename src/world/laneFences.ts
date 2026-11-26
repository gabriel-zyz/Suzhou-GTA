import * as THREE from 'three';
import { surface } from './shading';
import type { GraphEdge, RoadGraph, Leg } from './roadGraph';
import { sampleAt, type Terrain } from './terrain';
import { BUS_STOP_STRIDE, RoadClass, RoadStandard, type RoadData } from './types';
import { PLANTER_GAP } from './surfaceLevels';
import { REAL_GREENS, hedgeRun, setHedgeGone, type HedgeBlock } from './realGreens';
import { paintedZebraTest } from './markings';
import { VehicleType, isCycle } from '../vehicles/models';
import { LEVEL_GAP } from '../vehicles/fleet';

// The steel railings (机非隔离栏) that split the non-motor lane off the main
// roads' carriageways: white panels with a blue band, standing on concrete
// feet, open at every junction and at the bus stops; the grey railings
// down the centre line of divided roads whose carriageways meet edge to edge
// (人民路's 中央护栏), open at the junctions and crossings; and along 干将路's
// kerbs the black railings with flower boxes between their panels (花箱护栏),
// which also run down the middle of 干将桥 and the other moat bridges that have them.
// They stop a car nosing into them, but anything hitting them at speed knocks
// panels flat (and sometimes the next ones with them; a flower box takes a
// harder knock and slows a car more); fallen panels are put back once the
// player is well away.

const PANEL = 2.5;
/** How near a panel's middle comes to a way's `kx` stretch (m) for the kerb railing to give way there. */
const KX_REACH = 1.5;
const HEIGHT = 1.1;
/** A planter railing's module: a flower box, then a railing panel. */
const BOX = 1.4, PLANTER_PANEL = 2.3, MODULE = BOX + PLANTER_PANEL;
/** How high the flower box's rim and the planter railing's panel reach (m): what's climbed over (ISSUES P43). */
const BOX_TOP = 0.7, PLANTER_TOP = 1.0;
/** Closing speed (m/s) that knocks a panel over: by a car or bus, or by an e-bike (a flower box needs more). */
const KNOCK = { motor: 2.5, ebike: 4.5 };
const KNOCK_PLANTER = { motor: 5, ebike: 8 };
/** Share of speed kept per panel knocked down (per heavy flower box module, KEEP_PLANTER). */
const KEEP: Record<VehicleType, number> = { [VehicleType.Car]: 0.93, [VehicleType.Ebike]: 0.7, [VehicleType.Bus]: 0.985, [VehicleType.Bike]: 0.6 };
const KEEP_PLANTER: Record<VehicleType, number> = { [VehicleType.Car]: 0.82, [VehicleType.Ebike]: 0.45, [VehicleType.Bus]: 0.96, [VehicleType.Bike]: 0.35 };
/** Panels and posts are instanced in chunks this big (m): larger chunks are fewer draws, ISSUES F21. */
const CHUNK = 500;
const CELL = 10;
/** Seconds a panel stays down before it may be put back (out of the player's sight). */
const RESTORE_AFTER = 60;
const RESTORE_DISTANCE = 150;
const Standing = 0, Falling = 1, Down = 2;

interface Chunk {
  panels: THREE.InstancedMesh;
  posts: THREE.InstancedMesh;
  dirty: boolean;
}

/** Railing styles: beside the non-motor lane, down the centre line, and along the kerb with flower boxes. */
const Kind = { Lane: 0, Median: 1, Planter: 2 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

/** White frame and bars, a blue band with a reflective diamond pattern, on a transparent ground. */
function panelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f3f0';
  g.fillRect(0, 0, 256, 10);
  g.fillRect(0, 118, 256, 10);
  for (let x = 6; x < 256; x += 16) g.fillRect(x, 0, 4, 128);
  g.fillStyle = '#1f5fae';
  g.fillRect(0, 16, 256, 20);
  g.fillStyle = '#f2f3f0';
  for (let x = 0; x < 256; x += 20) {
    g.beginPath();
    g.moveTo(x + 10, 18); g.lineTo(x + 18, 26); g.lineTo(x + 10, 34); g.lineTo(x + 2, 26);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The centre-line railing: blue-grey tubes, a top and a bottom rail with close-set uprights between. */
function medianTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9aa7b1';
  g.fillRect(0, 0, 256, 12);
  g.fillRect(0, 100, 256, 10);
  for (let x = 4; x < 256; x += 13) g.fillRect(x, 0, 5, 110);
  g.fillStyle = '#7f8c96';
  g.fillRect(0, 9, 256, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The planter railing's panel: black steel, close-set bars, and a fan (扇面) in a frame at its middle. */
function planterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26282b';
  g.fillRect(0, 0, 256, 12);
  g.fillRect(0, 110, 256, 14);
  g.fillRect(0, 0, 6, 128);
  g.fillRect(250, 0, 6, 128);
  for (let x = 12; x < 250; x += 11) g.fillRect(x, 12, 4, 100);
  // The fan: a solid band between two arcs, framed.
  g.fillStyle = '#2f3236';
  g.fillRect(92, 30, 72, 58);
  g.fillStyle = '#4a4d51';
  g.beginPath();
  g.moveTo(128, 104);
  g.arc(128, 104, 62, Math.PI * 1.22, Math.PI * 1.78);
  g.arc(128, 104, 26, Math.PI * 1.78, Math.PI * 1.22, true);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A planter railing's flower box at the start of its module: a white box with a fan relief, flowers heaped in it. */
function flowerBoxGeometry(): THREE.BufferGeometry {
  const x = -MODULE / 2 + BOX / 2;
  const parts: { g: THREE.BufferGeometry; c: THREE.Color }[] = [
    { g: new THREE.BoxGeometry(BOX - 0.08, 0.5, 0.62).translate(x, 0.4, 0), c: new THREE.Color('#e6e3dc') },
    { g: new THREE.BoxGeometry(BOX - 0.02, 0.08, 0.68).translate(x, 0.66, 0), c: new THREE.Color('#2a2c2f') },
    // Black feet and the frame band the box sits in.
    { g: new THREE.BoxGeometry(BOX - 0.2, 0.15, 0.5).translate(x, 0.075, 0), c: new THREE.Color('#2a2c2f') },
    // Soil just under the rim, then the planting heaped over it.
    { g: new THREE.BoxGeometry(BOX - 0.18, 0.04, 0.56).translate(x, 0.7, 0), c: new THREE.Color('#4a3c2c') },
  ];
  // The planting (ISSUES B167): a low leafy mound of a few soft lumps in the hedges' greens, spilling a little over the
  // rim, and the flowers as many small clusters of petals sunk in it, magenta, purple and pink as on 相门's railings,
  // not a few big faceted heads on a green brick (they read as gems). Matte, as leaves are.
  let s = 0x2b7d1f;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  // (?real=1, world/realGreens.ts: the lumps are what shows between the scanned leaves heaped over them: in their shade.)
  const GREENS = REAL_GREENS ? ['#2c3a1b', '#33421f', '#28351a', '#374622'] : ['#4f7a32', '#5d8a3a', '#46702c', '#68943f'];
  for (let k = 0; k < 4; k++) {
    const u = x - BOX / 2 + 0.24 + (k * (BOX - 0.48)) / 3;
    parts.push({ g: new THREE.IcosahedronGeometry(REAL_GREENS ? 0.24 : 0.3, 1).scale(1.05, REAL_GREENS ? 0.3 : 0.42, 1.0).translate(u, 0.74, (k % 2 ? 0.04 : -0.04)), c: new THREE.Color(GREENS[k]) });
  }
  const FLOWERS = ['#c8327a', '#8a4fb8', '#e07aa8'];
  for (let k = 0; k < 16; k++) {
    const u = x - BOX / 2 + 0.16 + rnd() * (BOX - 0.32), w = (rnd() * 2 - 1) * 0.22;
    // Height on the mound: higher in the middle of each lump.
    // (?real=1: on the scanned leaves' mound, a little higher.)
    const h = 0.74 + 0.11 * Math.sqrt(Math.max(0, 1 - (w / 0.3) ** 2)) + (REAL_GREENS ? 0.05 : 0.01);
    const col = new THREE.Color(FLOWERS[k % FLOWERS.length]);
    for (let j = 0; j < 4; j++) {
      const a = rnd() * Math.PI * 2, r = 0.02 + rnd() * 0.04;
      parts.push({ g: new THREE.OctahedronGeometry(0.03, 0).scale(1, 0.55, 1).translate(u + Math.cos(a) * r, h + rnd() * 0.02, w + Math.sin(a) * r), c: col });
    }
  }
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const { g, c } of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.getAttribute('position'), n = ng.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

function postGeometry(kind: Kind): THREE.BufferGeometry {
  if (kind === Kind.Planter) return flowerBoxGeometry();
  const median = kind === Kind.Median;
  const parts = median ? [
    { g: new THREE.CylinderGeometry(0.045, 0.045, HEIGHT, 8).translate(-PANEL / 2, HEIGHT / 2, 0), c: new THREE.Color('#93a0aa') },
    { g: new THREE.SphereGeometry(0.065, 8, 6).translate(-PANEL / 2, HEIGHT + 0.03, 0), c: new THREE.Color('#93a0aa') },
    { g: new THREE.BoxGeometry(0.34, 0.08, 0.22).translate(-PANEL / 2, 0.04, 0), c: new THREE.Color('#6f7275') },
  ] : [
    { g: new THREE.BoxGeometry(0.07, HEIGHT + 0.04, 0.07).translate(-PANEL / 2, (HEIGHT + 0.04) / 2, 0), c: new THREE.Color('#eef0ec') },
    { g: new THREE.BoxGeometry(0.4, 0.1, 0.26).translate(-PANEL / 2, 0.05, 0), c: new THREE.Color('#77797a') },
    { g: new THREE.BoxGeometry(0.09, 0.05, 0.09).translate(-PANEL / 2, HEIGHT + 0.06, 0), c: new THREE.Color('#d8a72a') },
  ];
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const { g, c } of parts) {
    const ng = g.toNonIndexed();
    const p = ng.getAttribute('position'), n = ng.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export class LaneFences {
  /** Under ?real=1: the scanned leaves heaped in each planter panel's box (world/realGreens.ts), by panel. */
  private readonly plants = new Map<number, HedgeBlock[]>();
  readonly group = new THREE.Group();
  /** Per panel: ends (x0, y0, x1, y1) and ground height. */
  private readonly seg: number[] = [];
  private readonly z: number[] = [];
  private readonly state: number[] = [];
  /** Falling progress 0..1, then seconds down. */
  private readonly t: number[] = [];
  /** Fall side (+1 tips to the right of the panel's direction), slide (map metres) and twist. */
  private readonly fall: number[] = [];
  private readonly run: number[] = [];
  /** Per panel: its railing kind (Kind). */
  private readonly kind: number[] = [];
  private readonly chunkOf: Chunk[] = [];
  private readonly chunks: Chunk[] = [];
  private readonly slot: number[] = [];
  private readonly cells = new Map<string, number[]>();
  private readonly active = new Set<number>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /**
   * `busStops`: WorldData.busStops; the railing opens beside each stop so the bus can pull in.
   * `crossing`: where the zebra crossings run (Signals.onCrosswalk); the centre railings stop short of them.
   * `roads`: WorldData.roads; a kerb railing gives way along a way's `kx` stretches (another railing stands there instead).
   * `marks`: WorldData.paintMarks; every railing also stops at the zebras painted there by themselves (kind 0, no signal).
   */
  constructor(graph: RoadGraph, terrain: Terrain, busStops: number[] = [], crossing: (x: number, y: number) => boolean = () => false, roads: RoadData[] = [], marks: number[] = []) {
    this.group.name = 'laneFences';
    const tmp = [0, 0, 0, 0];
    const onPainted = paintedZebraTest(marks);
    // Where the way's own railing stands instead of the grey kerb one (RoadData.kx: 干将东路's lattice, r13, user 11-16).
    const givesWay = (e: GraphEdge, x: number, y: number): boolean => {
      const kx = roads[e.road]?.kx;
      if (!kx) return false;
      for (let i = 0; i + 3 < kx.length; i += 4) {
        const ax = kx[i], ay = kx[i + 1], dx = kx[i + 2] - ax, dy = kx[i + 3] - ay, L2 = dx * dx + dy * dy;
        const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
        if (Math.hypot(x - ax - u * dx, y - ay - u * dy) < KX_REACH) return true;
      }
      return false;
    };
    // On the carriageway of another road (not a footway, nor a pedestrian or stone street).
    const onOtherCarriageway = (e: GraphEdge, x: number, y: number): boolean => {
      let on = false;
      graph.forEachNear(x, y, 10, (o, _s, dist) => {
        if (!on && o.road !== e.road && !o.elevated && o.k <= RoadClass.Minor && (o.s === null || o.s <= RoadStandard.Lane) && dist < o.w / 2 - 0.1) on = true;
      });
      return on;
    };
    // Bus stops by the fenced leg they stand beside.
    const stopsOn = new Map<number, number[]>();
    for (let i = 0; i + BUS_STOP_STRIDE - 1 < busStops.length; i += BUS_STOP_STRIDE) {
      const x = busStops[i], y = busStops[i + 1], face = busStops[i + 2];
      const tx = Math.sin(face), ty = -Math.cos(face);
      graph.forEachNear(x, y, 14, (edge, s, d) => {
        if (!((edge.fence && !edge.painted && !edge.belt && !edge.open) || edge.planters || edge.kerbRail) || d > edge.w / 2 + 4) return;
        graph.point({ edge, dir: 1 }, s, 0, tmp);
        const dir = tmp[2] * tx + tmp[3] * ty > 0.7 ? 1 : -1;
        // (A two-way street's kerb railings both stop for it: ISSUES B77.)
        if (edge.oneway && dir !== edge.oneway) return;
        if (!stopsOn.has(edge.id)) stopsOn.set(edge.id, []);
        stopsOn.get(edge.id)!.push(dir > 0 || !edge.oneway ? s : edge.line.length - s);
      });
    }
    const pieces: { a: [number, number]; b: [number, number]; z: number; run: number; kind: Kind }[] = [];
    let runId = 0;
    const lines: { e: GraphEdge; off: number; kind: Kind; centre?: boolean; kerb?: boolean }[] = [];
    for (const e of graph.edges) {
      if (e.elevated) continue;
      // A two-way street with steel railings along both kerbs (东中市, 三山街, 百度全景 2020-22; ISSUES B77).
      if (!e.oneway) {
        if (e.kerbRail) for (const sd of [1, -1]) lines.push({ e, off: sd * (e.w / 2 + 0.35), kind: Kind.Median, kerb: true });
        continue;
      }
      // Beside the non-motor lane, unless that is only painted off or has a belt instead.
      // (Not where it is open, only as drawn: RoadData.fo, R70.)
      if (e.fence && !e.painted && !e.belt && !e.open) lines.push({ e, off: e.w / 2 - e.fence, kind: Kind.Lane });
      // Along the kerb, just up on the pavement.
      if (e.planters) lines.push({ e, off: e.w / 2 + 0.35, kind: Kind.Planter, kerb: true });
      // (干将东路's is the plain steel railing of the centre lines.)
      if (e.kerbRail) lines.push({ e, off: e.w / 2 + 0.35, kind: Kind.Median, kerb: true });
      // Down the centre line, a railing or flower boxes (干将桥): put up from one carriageway of the pair (the one heading north or east).
      // Not on a link between the two carriageways of a divided cross street: that is inside the junction (干将东路
      // between 莫邪路's halves at 相门桥, boxes standing loose in the crossing: 丙1, ISSUES R88).
      if ((e.median === 1 || e.median === 3) && graph.insideJunction(e)) continue;
      if (e.median === 1 || e.median === 3) {
        graph.point({ edge: e, dir: e.oneway }, e.line.length / 2, 0, tmp);
        if (tmp[2] * 0.6 + tmp[3] * 0.8 > 0) lines.push({ e, off: -e.w / 2 - 0.15, kind: e.median === 1 ? Kind.Median : Kind.Planter, centre: true });
      }
    }
    for (const { e, off, kind, centre, kerb } of lines) {
      const dir = (e.oneway || 1) as 1 | -1;
      const leg: Leg = { edge: e, dir };
      const L = e.line.length;
      const start = dir > 0 ? e.a : e.b, end = dir > 0 ? e.b : e.a;
      // Open across the junctions, where traffic turns and people cross.
      const g0 = graph.isJunction(start) ? graph.clearance(start, e, off, centre ? 0.42 : 0.2) + (centre ? 1 : 4) : 0;
      const g1 = graph.isJunction(end) ? graph.clearance(end, e, off, centre ? 0.42 : 0.2) + (centre ? 1 : 4) : 0;
      const gaps = !centre ? (stopsOn.get(e.id) ?? []).map((t) => [t - 32, t + 10]) : [];
      {
        // Short of the zebra crossings, the signalled ones and those painted by themselves. Asked on this carriageway's
        // edge, 0.3 m in: a crossing is known over the carriageway only, and a kerb railing's line (w/2 + 0.35) is never
        // on one, so the grey railing used to run on across every zebra's mouth (诊断 3A, ISSUES R82). The lane railing
        // is asked too: it stood across the zebras painted away from a junction.
        const probe = Math.sign(off) * Math.min(Math.abs(off), e.w / 2 - 0.3);
        let from = -1;
        for (let s = g0; s <= L - g1; s += 0.5) {
          graph.point(leg, s, probe, tmp);
          const on = crossing(tmp[0], tmp[1]) || onPainted(tmp[0], tmp[1]);
          if (on && from < 0) from = s;
          if (!on && from >= 0) { gaps.push([from - 1, s + 1]); from = -1; }
        }
        if (from >= 0) gaps.push([from - 1, L]);
      }
      gaps.sort((u, v) => u[0] - v[0]);
      const spans: [number, number][] = [];
      let from = g0;
      for (const [a, b] of gaps) {
        if (a > from) spans.push([from, Math.min(a, L - g1)]);
        from = Math.max(from, b);
      }
      spans.push([from, L - g1]);
      // A centre railing stands halfway across the gap to the opposite carriageway, and only where there is one close by.
      // Flower boxes need the room of a box: where the carriageways close up toward a merge (道前街 at 姑胥桥) they stop.
      const offAt = (t: number): number | null => {
        if (!centre) return off;
        for (let d = 0.05; d <= 3; d += 0.1) {
          graph.point(leg, t, -e.w / 2 - d, tmp);
          let hit = false;
          graph.forEachNear(tmp[0], tmp[1], 12, (o, _s, dist) => { if (o !== e && o.median && o.name === e.name && dist < o.w / 2) hit = true; });
          if (hit) return kind === Kind.Planter && d < PLANTER_GAP * 0.8 ? null : -e.w / 2 - Math.max(0.1, d - 0.05) / 2;
        }
        return null;
      };
      const unit = kind === Kind.Planter ? MODULE : PANEL;
      for (const [s0, s1] of spans) {
        const len = s1 - s0;
        if (len < unit) continue;
        const n = Math.floor(len / unit), step = len / n;
        runId++;
        let last: number | null = null;
        for (let k = 0; k <= n; k++) {
          const o = offAt(s0 + k * step);
          if (k > 0 && o !== null && last !== null) {
            graph.point(leg, s0 + (k - 1) * step, last, tmp);
            const a: [number, number] = [tmp[0], tmp[1]];
            graph.point(leg, s0 + k * step, o, tmp);
            const b: [number, number] = [tmp[0], tmp[1]];
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
            // A kerb railing stops where the kerb is a river bank, or where another carriageway comes
            // up to it (a slip road's corner where it runs into 人民路).
            if (kerb && (terrain.inWater(mx, my) || onOtherCarriageway(e, mx, my) || givesWay(e, mx, my))) { runId++; last = o; continue; }
            pieces.push({ a, b, z: terrain.heightAt(mx, my, 0), run: runId, kind });
          } else if (o === null) runId++;
          last = o;
        }
      }
    }
    // The moat bridges' railings, beside their non-motor lanes and between their carriageways. The
    // bridges lie past the town's edge, outside the road network, so these follow the decks instead.
    for (const d of terrain.decks) {
      if (!d.lanes) continue;
      const along: { off: number; kind: Kind }[] = [];
      const ways: { off: number; half: number }[] = [];
      for (let k = 0; k + 4 < d.lanes.length; k += 5) {
        const [off, w, dir, railed] = d.lanes.slice(k, k + 4);
        ways.push({ off, half: w / 2 });
        if (railed && dir) along.push({ off: off + dir * (w / 2 - railed), kind: Kind.Lane });
      }
      if ((d.median === 1 || d.median === 3) && ways.length === 2) {
        const [a, b] = ways[0].off < ways[1].off ? ways : [ways[1], ways[0]];
        along.push({ off: (a.off + a.half + b.off - b.half) / 2, kind: d.median === 1 ? Kind.Median : Kind.Planter });
      }
      const L = d.line.length;
      // (Offsets right of the deck's direction, as the bridge's data has them.)
      const at = (s: number, off: number): [number, number] => {
        sampleAt(d.line, s, tmp);
        return [tmp[0] + tmp[3] * off, tmp[1] - tmp[2] * off];
      };
      for (const { off, kind } of along) {
        const unit = kind === Kind.Planter ? MODULE : PANEL, n = Math.floor((L - 2) / unit);
        if (n < 1) continue;
        const step = (L - 2) / n;
        runId++;
        for (let k = 0; k < n; k++) {
          const a = at(1 + k * step, off), b = at(1 + (k + 1) * step, off);
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          // Open where a street crosses the bridge's end (the bridge's own roads aren't in the network).
          let crossed = false;
          graph.forEachNear(mx, my, 14, (o, _s, dist) => { if (o.k <= 2 && dist < o.w / 2 + 0.3) crossed = true; });
          if (crossed) { runId++; continue; }
          pieces.push({ a, b, z: terrain.heightAt(mx, my, 0), run: runId, kind });
        }
      }
    }
    // Instanced panels and posts, in chunks so distant ones are culled.
    const counts = new Map<string, number>();
    const key = (x: number, y: number, kind: Kind) => `${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)},${kind}`;
    for (const pc of pieces) {
      const k = key((pc.a[0] + pc.b[0]) / 2, (pc.a[1] + pc.b[1]) / 2, pc.kind);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const panelGeo = new THREE.PlaneGeometry(PANEL - 0.05, HEIGHT - 0.12).translate(0, 0.12 + (HEIGHT - 0.12) / 2, 0);
    // The planter railing's panel follows its flower box, and stands a little lower.
    const planterGeo = new THREE.PlaneGeometry(PLANTER_PANEL - 0.05, 0.88).translate(-MODULE / 2 + BOX + PLANTER_PANEL / 2, 0.12 + 0.44, 0);
    const panelGeos = [panelGeo, panelGeo, planterGeo];
    // (Lambert as the rest of the town, ISSUES B88; a shade darker for the steel's lost sheen.)
    const panelMats = [panelTexture(), medianTexture(), planterTexture()].map((map) => new THREE.MeshLambertMaterial({ map, color: '#dbdbdb', alphaTest: 0.5, side: THREE.DoubleSide }));
    const postGeos = [postGeometry(Kind.Lane), postGeometry(Kind.Median), postGeometry(Kind.Planter)];
    const postMat = surface({ vertexColors: true }, { roughness: 0.45, metalness: 0.5 });
    // The flower box is painted metal under leaves and petals: matte, else the flowers shine like glass (B167).
    const planterMat = surface({ vertexColors: true }, { roughness: 0.9, metalness: 0 });
    const chunks = new Map<string, Chunk>();
    const used = new Map<string, number>();
    for (const [k, n] of counts) {
      const kind = Number(k.split(',')[2]) as Kind;
      const panels = new THREE.InstancedMesh(panelGeos[kind], panelMats[kind], n);
      const posts = new THREE.InstancedMesh(postGeos[kind], kind === Kind.Planter ? planterMat : postMat, n);
      for (const mesh of [panels, posts]) {
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
      const chunk = { panels, posts, dirty: true };
      chunks.set(k, chunk);
      this.chunks.push(chunk);
      used.set(k, 0);
    }
    pieces.forEach((pc, i) => {
      this.seg.push(pc.a[0], pc.a[1], pc.b[0], pc.b[1]);
      this.z.push(pc.z);
      this.state.push(Standing);
      this.t.push(0);
      this.fall.push(1, 0, 0, 0);
      this.run.push(pc.run);
      this.kind.push(pc.kind);
      const k = key((pc.a[0] + pc.b[0]) / 2, (pc.a[1] + pc.b[1]) / 2, pc.kind);
      const chunk = chunks.get(k)!;
      const slot = used.get(k)!;
      used.set(k, slot + 1);
      this.chunkOf.push(chunk);
      this.slot.push(slot);
      this.place(i);
      if (REAL_GREENS && pc.kind === Kind.Planter) {
        // ?real=1: the planting in the box in scanned leaves (world/realGreens.ts), a low mound over the lumps, the
        // petals showing through; where on the map the box's soil is, as flowerBoxGeometry lays it in the module.
        const dx = pc.b[0] - pc.a[0], dy = pc.b[1] - pc.a[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
        const mx = (pc.a[0] + pc.b[0]) / 2, my = (pc.a[1] + pc.b[1]) / 2, c = -MODULE / 2 + BOX / 2, hl = (BOX - 0.18) / 2;
        const at = (u: number, w: number) => [mx + ux * u - uy * w, my + uy * u + ux * w];
        this.plants.set(i, hedgeRun(at(c - hl, -0.28), at(c + hl, -0.28), at(c - hl, 0.28), at(c + hl, 0.28), pc.z + 0.71, pc.z + 0.84, { mound: true, caps: [false, false] }));
      }
      const x0 = Math.min(pc.a[0], pc.b[0]), x1 = Math.max(pc.a[0], pc.b[0]), y0 = Math.min(pc.a[1], pc.b[1]), y1 = Math.max(pc.a[1], pc.b[1]);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
          const ck = `${cx},${cy}`;
          if (!this.cells.has(ck)) this.cells.set(ck, []);
          this.cells.get(ck)!.push(i);
        }
      }
    });
    for (const c of chunks.values()) {
      for (const mesh of [c.panels, c.posts]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
    console.info(`[laneFences] ${pieces.length} railing panels in ${chunks.size} chunks`);
  }

  get count(): number {
    return this.z.length;
  }

  /** Every panel as it stands: ends (x0, y0, x1, y1) and its run (scripts/invariants.mjs 同侧并排两道栏). */
  panels(): { seg: readonly number[]; run: readonly number[] } {
    return { seg: this.seg, run: this.run };
  }

  /** Writes panel i's matrix: standing, or tipping over about its foot toward its fall side. */
  private place(i: number): void {
    const s = this.seg, k = i * 4;
    const dx = s[k + 2] - s[k], dy = s[k + 3] - s[k + 1];
    const ang = Math.atan2(dy, dx);
    let tilt = 0, slide = 0, twist = 0;
    if (this.state[i] !== Standing) {
      const f = this.state[i] === Down ? 1 : this.t[i];
      // Over it goes, with a little bounce as it lands.
      const ease = f < 0.8 ? (f / 0.8) ** 2 : 1 - Math.sin(((f - 0.8) / 0.2) * Math.PI) * 0.06;
      tilt = this.fall[i * 4] * (Math.PI / 2 - 0.06) * ease;
      slide = Math.min(1, f * 1.4);
      twist = this.fall[i * 4 + 3] * slide;
    }
    const mx = (s[k] + s[k + 2]) / 2 + this.fall[i * 4 + 1] * slide, my = (s[k + 1] + s[k + 3]) / 2 + this.fall[i * 4 + 2] * slide;
    this.e.set(tilt, ang + twist, 0, 'YXZ');
    this.m.compose(this.p.set(mx, this.z[i] + (tilt ? 0.05 : 0), -my), this.q.setFromEuler(this.e), this.one);
    const c = this.chunkOf[i];
    c.panels.setMatrixAt(this.slot[i], this.m);
    c.posts.setMatrixAt(this.slot[i], this.m);
    c.dirty = true;
  }

  private forEachNear(x: number, y: number, r: number, fn: (i: number) => void): void {
    const seen = new Set<number>();
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) {
        for (const i of this.cells.get(`${cx},${cy}`) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          fn(i);
        }
      }
    }
  }

  /** Distance from a point to panel i, and the closest point on it. */
  private closest(i: number, x: number, y: number): [number, number, number] {
    const s = this.seg, k = i * 4;
    const ax = s[k], ay = s[k + 1], dx = s[k + 2] - ax, dy = s[k + 3] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1) : 0;
    const cx = ax + dx * t, cy = ay + dy * t;
    return [cx, cy, Math.hypot(x - cx, y - cy)];
  }

  /** Pushes a circle (map space) with its feet at z out of the standing panels. Mutates pos. */
  resolveCircle(pos: { x: number; y: number }, radius: number, z = 0): void {
    this.forEachNear(pos.x, pos.y, radius + 0.1, (i) => {
      if (this.state[i] !== Standing || Math.abs(this.z[i] - z) > LEVEL_GAP || z > this.z[i] + HEIGHT - 0.2) return;
      const [cx, cy, d] = this.closest(i, pos.x, pos.y);
      const r = radius + 0.05;
      if (d >= r || d < 1e-6) return;
      pos.x += ((pos.x - cx) / d) * (r - d);
      pos.y += ((pos.y - cy) / d) * (r - d);
    });
  }

  /** The highest top of the standing panels within `radius` of map point `pos` in the way of feet at z (to climb over: ISSUES P43); -Infinity if none. */
  topAt(pos: { x: number; y: number }, radius: number, z = 0): number {
    let top = -Infinity;
    this.forEachNear(pos.x, pos.y, radius + 0.1, (i) => {
      if (this.state[i] !== Standing || Math.abs(this.z[i] - z) > LEVEL_GAP || z > this.z[i] + HEIGHT - 0.2) return;
      const [cx, cy, d] = this.closest(i, pos.x, pos.y);
      if (d >= radius + 0.05) return;
      // A planter module: its flower box (the rim; the flowers give) first, then the lower railing panel.
      const k = i * 4, along = Math.hypot(cx - this.seg[k], cy - this.seg[k + 1]);
      top = Math.max(top, this.z[i] + (this.kind[i] !== Kind.Planter ? HEIGHT : along < BOX ? BOX_TOP : PLANTER_TOP));
    });
    return top;
  }

  /**
   * A vehicle of `type` moving at (vx, vy) whose body circle touches panels:
   * fast enough and they go over. Returns the share of speed it keeps.
   */
  strike(pos: { x: number; y: number }, radius: number, z: number, vx: number, vy: number, type: VehicleType): number {
    const sp = Math.hypot(vx, vy);
    if (sp < (isCycle(type) ? KNOCK.ebike : KNOCK.motor)) return 1;
    let keep = 1;
    this.forEachNear(pos.x, pos.y, radius + 0.2, (i) => {
      if (this.state[i] !== Standing || Math.abs(this.z[i] - z) > LEVEL_GAP) return;
      if (this.closest(i, pos.x, pos.y)[2] > radius + 0.1) return;
      // A railing module with its flower box is heavy: it needs a harder hit, and takes more out of the car.
      const planter = this.kind[i] === Kind.Planter;
      if (planter && sp < (isCycle(type) ? KNOCK_PLANTER.ebike : KNOCK_PLANTER.motor)) return;
      this.knock(i, vx, vy, sp);
      keep *= (planter ? KEEP_PLANTER : KEEP)[type];
      // Panels are clipped together: a hard hit drags a neighbour down too.
      if (sp > 7) {
        for (const j of [i - 1, i + 1]) {
          if (j >= 0 && j < this.z.length && this.run[j] === this.run[i] && this.state[j] === Standing && Math.random() < 0.55) this.knock(j, vx * 0.6, vy * 0.6, sp * 0.6);
        }
      }
    });
    return keep;
  }

  private knock(i: number, vx: number, vy: number, sp: number): void {
    const s = this.seg, k = i * 4;
    const dx = s[k + 2] - s[k], dy = s[k + 3] - s[k + 1], l = Math.hypot(dx, dy) || 1;
    // Right of the panel's direction is (dy, -dx) on the map.
    const side = Math.sign((vx * dy - vy * dx) / l) || 1;
    const slide = Math.min(1.6, 0.25 + sp * 0.06) / (sp || 1);
    this.state[i] = Falling;
    // (?real=1: the box's leaves go with it; they are not tipped over.)
    for (const k of this.plants.get(i) ?? []) setHedgeGone(k, true);
    this.t[i] = 0;
    this.fall[i * 4] = side;
    this.fall[i * 4 + 1] = vx * slide;
    this.fall[i * 4 + 2] = vy * slide;
    this.fall[i * 4 + 3] = (Math.random() - 0.5) * 0.7;
    this.active.add(i);
  }

  /** Animates falling panels and puts back long-fallen ones away from (x, y). */
  update(dt: number, x: number, y: number): void {
    for (const i of this.active) {
      if (this.state[i] === Falling) {
        this.t[i] = Math.min(1, this.t[i] + dt * 2.6);
        if (this.t[i] >= 1) { this.state[i] = Down; this.t[i] = 0; }
        this.place(i);
      } else if (this.state[i] === Down) {
        this.t[i] += dt;
        const k = i * 4;
        if (this.t[i] > RESTORE_AFTER && Math.hypot(this.seg[k] - x, this.seg[k + 1] - y) > RESTORE_DISTANCE) {
          this.state[i] = Standing;
          for (const b of this.plants.get(i) ?? []) setHedgeGone(b, false);
          this.fall[k + 1] = this.fall[k + 2] = this.fall[k + 3] = 0;
          this.active.delete(i);
          this.place(i);
        }
      }
    }
    for (const c of this.chunks) {
      if (!c.dirty) continue;
      c.panels.instanceMatrix.needsUpdate = true;
      c.posts.instanceMatrix.needsUpdate = true;
      c.dirty = false;
    }
  }

  /** How many panels are down right now. */
  get fallen(): number {
    let n = 0;
    for (const s of this.state) if (s !== Standing) n++;
    return n;
  }
}
