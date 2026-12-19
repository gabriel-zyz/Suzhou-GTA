import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadClass, RoadStandard, isPaved } from '../world/types';
import type { GraphEdge, Leg, RoadGraph } from '../world/roadGraph';
import type { Terrain } from '../world/terrain';
import { gridCell, splitInstanced } from '../world/splitMesh';
import { BoxGrid } from '../world/boxGrid';

// Traffic lights (红绿灯) where two main roads (primary to tertiary) cross.
// A dual carriageway crossing is several graph nodes a few metres apart, so
// nearby signalled nodes are grouped into one intersection under one
// controller. Its approaches split into two phases by direction: the main
// road's axis, and the road across it. Each phase gets green, then yellow,
// then a moment of all-red. Right turns may go on red, as in China.

export const Light = { None: -1, Green: 0, Yellow: 1, Red: 2 } as const;
export type Light = (typeof Light)[keyof typeof Light];

/** Green time (s) of the main axis and of the road across it. */
const GREEN = [24, 17];
const YELLOW = 3;
const ALL_RED = 2;
const CYCLE = GREEN[0] + GREEN[1] + 2 * (YELLOW + ALL_RED);
/** Depth of the zebra crossing on each arm, between the stop line and the junction. */
export const ZEBRA = 4.5;
/** Signalled nodes joined by an edge shorter than this belong to the same intersection. */
const JOIN = 45;

/**
 * Junctions of two main roads by their class in the map that have no lights in town (百度全景 2017–2022,
 * ISSUES R50): mostly a lane's mouth on a road, some two lanes, a few two roads with give-way signs. A
 * junction is left without when two of these names both meet there. Lanes that do have lights where they
 * meet a road (干将路 at 官太尉桥 and 芮桥, 临顿路 at 悬桥巷 and 狮林寺巷, 人民路 at 范庄前 and 通关坊, 北园路
 * at 百家巷 and 大唐家巷, 干将东路 at 仓街, 干将西路 at 庆元坊) keep theirs.
 */
const UNLIT: [string, string][] = [
  ['书院巷', '金狮河沿'], ['西大街', '新桥巷'], ['吉庆街', '胥门路'], ['相王路', '十全街'], ['王天井巷', '曹家巷'], ['河沿下塘', '曹家巷'], ['百家巷', '平家巷'],
  ['桃花桥路', '韩衙庄'], ['北仓街', '张家巷'], ['叶家弄', '定慧寺巷'], ['凤凰街', '定慧寺巷'], ['十梓街', '公园路'], ['庆元坊', '嘉馀坊'],
  ['西大营门', '大营弄'], ['临顿路', '大儒巷'], ['金门路', '专诸巷'], ['西中市', '专诸巷'], ['景德路', '专诸巷'], ['汤家巷', '宋仙洲巷'],
  ['星桥巷', '庭园路'], ['齐门路', '平家巷'], ['道前街', '金狮河沿'], ['东大街', '新桥巷'], ['十梓街', '盛家带'], ['凤凰街', '鹅颈湾'],
  ['道前街', '西美巷'], ['东中市', '河沿街'], ['皮市街', '谢衙前'], ['吉庆街', '侍其巷'], ['仓街', '大新桥巷'], ['仓街', '胡厢使巷'],
  ['韩衙庄', '大营弄'], ['中街路', '西百花巷'], ['东百花巷', '王天井巷'], ['仓街', '张家巷'], ['临顿路', '史家巷'], ['景德路', '王天井巷'], ['景德路', '河沿下塘'],
  ['中街路', '宋仙洲巷'], ['锦帆路', '通关坊'], ['临顿路', '钮家巷'], ['桃花坞大街', '西大营门'], ['宝城桥街', '石幢弄'], ['汤家巷', '西百花巷'],
];

interface Approach {
  leg: Leg;
  phase: 0 | 1;
}

export interface Intersection {
  nodes: number[];
  approaches: Approach[];
  /** Direction of the main road through it (phase 0's axis). */
  axis: [number, number];
  /** Seconds into the cycle at time 0, so neighbouring junctions aren't in lockstep. */
  offset: number;
  x: number;
  y: number;
}

/**
 * A zebra crossing (斑马线) over one arm of a signalled crossroads: straight
 * across every carriageway of the arm (both halves of a dual carriageway and
 * the median between), a little out from the junction. Positions are in a
 * frame at the junction's centre: `u` points out along the arm, `v` is `u`
 * turned left; the stripes run from `near` to `far` along u.
 */
export interface Crosswalk {
  ix: number;
  /** Phase of the traffic on this arm: people cross while the other phase has green. */
  phase: 0 | 1;
  ox: number;
  oy: number;
  ux: number;
  uy: number;
  near: number;
  far: number;
  /** Across (v): from the outer kerb of one side to the other's. */
  lo: number;
  hi: number;
  /** Each carriageway's span across, with its edge (for the paint height). */
  lanes: { edge: GraphEdge; lo: number; hi: number }[];
  /** Angle of u, to order the arms round the junction. */
  angle: number;
}

/** The pole across a T from its stem (m tall), and the height of the head on it. */
const FAR_POLE = 4.2, FAR_HEAD = 3.6;

/** Depth of the painted crossing, inside the ZEBRA band. */
const STRIPES = ZEBRA - 0.8;

const LAMP = {
  on: [new THREE.Color('#2dff7a'), new THREE.Color('#ffc21a'), new THREE.Color('#ff2a1f')].map((c) => c.multiplyScalar(2.2)),
  off: [new THREE.Color('#10281a'), new THREE.Color('#2e2710'), new THREE.Color('#2e1210')],
};

/** The lamps' colours for their streaks on the wet road, not over-bright. */
const LAMP_HUE = LAMP.on.map((c) => c.clone().multiplyScalar(1 / 2.2));

const DIGIT = { green: new THREE.Color('#2dff7a').multiplyScalar(1.8), yellow: new THREE.Color('#ffc21a').multiplyScalar(1.8), red: new THREE.Color('#ff2a1f').multiplyScalar(1.8) };

/** A 10 x 10 sheet of the numbers 00-99 (cell n at column n % 10, row n / 10 from the top), white LED digits on nothing. */
function digitSheet(): THREE.CanvasTexture {
  const S = 64, R = 48, canvas = document.createElement('canvas');
  canvas.width = S * 10;
  canvas.height = R * 10;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 40px "Helvetica Neue", Helvetica, Arial, sans-serif';
  for (let n = 0; n < 100; n++) g.fillText(String(n).padStart(2, '0'), (n % 10) * S + S / 2, Math.floor(n / 10) * R + R / 2 + 2);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The glyphs on the lamps (ISSUES B101): a left-turn arrow for the arrow heads of the wide main roads, and the
 * standing and walking figures of the pedestrian lights; four 64 px cells in a row (the last blank).
 */
function glyphSheet(): THREE.CanvasTexture {
  const S = 64, canvas = document.createElement('canvas');
  canvas.width = S * 4;
  canvas.height = S;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // A left arrow.
  g.beginPath();
  g.moveTo(6, 32); g.lineTo(28, 10); g.lineTo(28, 24); g.lineTo(58, 24); g.lineTo(58, 40); g.lineTo(28, 40); g.lineTo(28, 54);
  g.closePath();
  g.fill();
  // Standing: head, a straight body, the legs together.
  g.beginPath(); g.arc(S + 32, 11, 6, 0, Math.PI * 2); g.fill();
  g.lineWidth = 9;
  g.beginPath(); g.moveTo(S + 32, 20); g.lineTo(S + 32, 38); g.stroke();
  g.lineWidth = 6;
  g.beginPath(); g.moveTo(S + 29, 38); g.lineTo(S + 29, 58); g.moveTo(S + 35, 38); g.lineTo(S + 35, 58); g.stroke();
  g.beginPath(); g.moveTo(S + 30, 22); g.lineTo(S + 23, 40); g.moveTo(S + 34, 22); g.lineTo(S + 41, 40); g.stroke();
  // Walking: leaning on, the legs striding, the arms swinging.
  g.beginPath(); g.arc(2 * S + 34, 11, 6, 0, Math.PI * 2); g.fill();
  g.lineWidth = 9;
  g.beginPath(); g.moveTo(2 * S + 33, 20); g.lineTo(2 * S + 31, 38); g.stroke();
  g.lineWidth = 6;
  g.beginPath(); g.moveTo(2 * S + 31, 38); g.lineTo(2 * S + 19, 56); g.moveTo(2 * S + 31, 38); g.lineTo(2 * S + 44, 50); g.lineTo(2 * S + 42, 58); g.stroke();
  g.beginPath(); g.moveTo(2 * S + 33, 24); g.lineTo(2 * S + 44, 34); g.moveTo(2 * S + 33, 24); g.lineTo(2 * S + 20, 30); g.stroke();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Glyph cells on the sheet. */
const GLYPH = { arrow: 0, stand: 1, walk: 2 };

const tmp = [0, 0, 0, 0];

export class Signals {
  readonly group = new THREE.Group();
  readonly intersections: Intersection[] = [];
  /** Intersection index of each signalled node. */
  private readonly nodeOf = new Map<number, number>();
  /** Per approach leg (edge id * 2 + (dir > 0 ? 1 : 0)): [intersection, phase]. */
  private readonly approachOf = new Map<number, [number, 0 | 1]>();
  /** Zebra crossings of every intersection, and each intersection's sorted by angle round it. */
  readonly crosswalks: Crosswalk[] = [];
  private crosswalkGrid: BoxGrid | null = null;
  /** Where the signal poles stand: [x, y] each (map), solid to people and vehicles (world/posts.ts). */
  readonly poles: number[] = [];
  private readonly crosswalksOf = new Map<number, Crosswalk[]>();
  /** Per approach leg: how far before the end of its lane (the junction's curves) traffic stops for a red. */
  private readonly stopBacks = new Map<number, number>();
  private time = 0;
  private lamps: THREE.InstancedMesh | null = null;
  /** The countdown displays beside the front heads (ISSUES B96): the mesh, each display's head, and the number each shows. */
  private digits: THREE.InstancedMesh | null = null;
  private digitHeads: number[] = [];
  private digitShown: number[] = [];
  /**
   * The glyph lamps (ISSUES B101): the left-turn arrows beside the heads of the wide main roads (instance i shows
   * head arrowHeads[i]'s light), and the pedestrian lights' standing and walking figures (walkerOf[k]: the
   * intersection and phase of the road the k-th pole's box faces across; instances arrows.length + 2k, + 2k + 1).
   */
  private glyphs: THREE.InstancedMesh | null = null;
  private arrowHeads: number[] = [];
  private walkerOf: [number, 0 | 1][] = [];
  private glyphShown: number[] = [];
  /** Per head: [intersection, phase], and the light it last showed. */
  private heads: [number, 0 | 1][] = [];
  private shown: number[] = [];

  /** `names`: WorldData.names, to leave the junctions in UNLIT without lights. */
  constructor(private readonly graph: RoadGraph, terrain: Terrain, private readonly names: string[] = []) {
    this.group.name = 'signals';
    this.find();
    this.findCrosswalks();
    this.build(terrain);
  }

  private find(): void {
    const { nodes, edges } = this.graph;
    const street = (e: GraphEdge) => !e.elevated && e.k <= RoadClass.Pedestrian;
    const main = (e: GraphEdge) => !e.elevated && e.k <= RoadClass.Medium;
    // Direction of an edge leaving a node.
    const away = (e: GraphEdge, n: number): [number, number] => {
      this.graph.point({ edge: e, dir: e.a === n ? 1 : -1 }, 0, 0, tmp);
      return [tmp[2], tmp[3]];
    };
    const seeds = new Set<number>();
    nodes.forEach((node, n) => {
      const es = node.edges.map((id) => edges[id]).filter((e) => street(e) && e.a !== e.b);
      if (es.length < 3) return;
      // Two main roads crossing (or meeting at a T), not one main road with side streets.
      const dirs = es.filter(main).map((e) => away(e, n));
      for (let i = 0; i < dirs.length; i++) {
        for (let j = i + 1; j < dirs.length; j++) {
          if (Math.abs(dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1]) < 0.8) { seeds.add(n); return; }
        }
      }
    });
    // Group signalled nodes linked by short edges.
    const parent = new Map<number, number>();
    for (const n of seeds) parent.set(n, n);
    const find = (n: number): number => {
      while (parent.get(n) !== n) n = parent.get(n)!;
      return n;
    };
    for (const e of edges) {
      if (seeds.has(e.a) && seeds.has(e.b) && e.a !== e.b && e.line.length < JOIN && street(e)) parent.set(find(e.a), find(e.b));
    }
    const groups = new Map<number, number[]>();
    for (const n of seeds) {
      const r = find(n);
      let g = groups.get(r);
      if (!g) groups.set(r, (g = []));
      g.push(n);
    }
    const unlit = UNLIT.map(([a, b]) => [this.names.indexOf(a), this.names.indexOf(b)]).filter(([a, b]) => a >= 0 && b >= 0);
    for (const group of groups.values()) {
      const met = new Set(group.flatMap((n) => nodes[n].edges.map((id) => edges[id].name)));
      if (unlit.some(([a, b]) => met.has(a) && met.has(b))) continue;
      const inside = new Set(group);
      const approaches: Approach[] = [];
      let axis: { k: number; w: number; tx: number; ty: number } | null = null;
      for (const n of group) {
        for (const id of nodes[n].edges) {
          const e = edges[id];
          if (!street(e) || e.a === e.b) continue;
          const dir: 1 | -1 = e.b === n ? 1 : -1;
          const from = dir > 0 ? e.a : e.b;
          if (inside.has(from) || (e.oneway && e.oneway !== dir)) continue;
          const leg: Leg = { edge: e, dir };
          this.graph.point(leg, e.line.length, 0, tmp);
          approaches.push({ leg, phase: 0 });
          if (!axis || e.k < axis.k || (e.k === axis.k && e.w > axis.w)) axis = { k: e.k, w: e.w, tx: tmp[2], ty: tmp[3] };
        }
      }
      if (!axis) continue;
      for (const ap of approaches) {
        this.graph.point(ap.leg, ap.leg.edge.line.length, 0, tmp);
        ap.phase = Math.abs(tmp[2] * axis.tx + tmp[3] * axis.ty) > Math.SQRT1_2 ? 0 : 1;
      }
      // Everything on one axis: a kink in one road rather than a crossing.
      if (approaches.every((a) => a.phase === 0)) continue;
      const ix = this.intersections.length;
      let x = 0, y = 0;
      for (const n of group) {
        x += nodes[n].x / group.length;
        y += nodes[n].y / group.length;
        this.nodeOf.set(n, ix);
      }
      // The phase is dealt by where the crossing is (its centre to 10 m), not its first node's number: a change that
      // renumbers the nodes (丙1's bridge heads, R88: 88 of 143 crossings changed phase) would otherwise reshuffle the
      // lights all over town.
      const gx = Math.round(x / 10), gy = Math.round(y / 10);
      const offset = ((Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453) % 1 + 1) % 1 * CYCLE;
      this.intersections.push({ nodes: group, approaches, axis: [axis.tx, axis.ty], offset, x, y });
      for (const ap of approaches) this.approachOf.set(ap.leg.edge.id * 2 + (ap.leg.dir > 0 ? 1 : 0), [ix, ap.phase]);
    }
  }

  /** Lays a crossing over each arm of each intersection. */
  private findCrosswalks(): void {
    const { nodes, edges } = this.graph;
    this.intersections.forEach((ix, i) => {
      const inside = new Set(ix.nodes);
      type Member = { e: GraphEdge; n: number; out: Leg; x: number; y: number; ux: number; uy: number; zx: number; zy: number };
      const arms: { ux: number; uy: number; sx: number; sy: number; name: number; list: Member[] }[] = [];
      const members: Member[] = [];
      for (const n of ix.nodes) {
        for (const id of nodes[n].edges) {
          const e = edges[id];
          if (e.elevated || e.k > RoadClass.Minor || e.a === e.b || inside.has(e.a === n ? e.b : e.a)) continue;
          const out: Leg = { edge: e, dir: e.a === n ? 1 : -1 };
          const L = e.line.length, c0 = Math.min(L, this.graph.cut(n, L));
          // Square to the street where it is crossed: along its own line over the crossing's stretch, not
          // from the junction's centre, which is a slant where the junction is several nodes tens of metres
          // apart (干将东路 at 顾亭桥: stripes lying along the road, ISSUES R46).
          this.graph.point(out, c0, 0, tmp);
          const x = tmp[0], y = tmp[1];
          this.graph.point(out, Math.min(L, c0 + ZEBRA + 2), 0, tmp);
          let ux = tmp[0] - x, uy = tmp[1] - y;
          const d = Math.hypot(ux, uy);
          if (d < 0.5) { ux = tmp[2]; uy = tmp[3]; } else { ux /= d; uy /= d; }
          // Where its stripes would lie.
          this.graph.point(out, Math.min(L, c0 + 0.4 + STRIPES / 2), 0, tmp);
          members.push({ e, n, out, x, y, ux, uy, zx: tmp[0], zy: tmp[1] });
        }
      }
      // The widest streets first: each arm is square to its widest carriageway.
      members.sort((p, q) => p.e.k - q.e.k || q.e.w - p.e.w);
      for (const m of members) {
        const { e, x, y, ux, uy } = m;
        // The two halves of a dual carriageway leave in about the same direction (splaying a little
        // where they part round the junction): one arm. Two different streets leaving the same way
        // side by side are two arms, each crossed on its own.
        const beside = (a: (typeof arms)[number]) => a.list.some((o) => Math.abs((o.x - x) * -uy + (o.y - y) * ux) < (o.e.w + e.w) / 2 + 4);
        let arm = arms.find((a) => (a.ux * ux + a.uy * uy > 0.82 && (beside(a) || (e.name >= 0 && a.name === e.name))) || (e.name >= 0 && a.name === e.name && a.ux * ux + a.uy * uy > 0.35));
        if (arm) {
          // (Weighted by width: the direction of the carriageways it crosses.)
          arm.sx += ux * e.w;
          arm.sy += uy * e.w;
          const al = Math.hypot(arm.sx, arm.sy) || 1;
          arm.ux = arm.sx / al;
          arm.uy = arm.sy / al;
        } else {
          // A slip road splaying off beside a wider street (乐桥's): its crossing would lie on top of that
          // street's, so it is crossed with it, square to the wider one.
          arm = arms.find((a) => a.ux * ux + a.uy * uy > 0.65 && a.list.some((o) =>
            Math.abs((m.zx - o.zx) * a.ux + (m.zy - o.zy) * a.uy) < STRIPES && Math.abs((m.zx - o.zx) * -a.uy + (m.zy - o.zy) * a.ux) < (o.e.w + e.w) / 2));
          if (!arm) arms.push((arm = { ux, uy, sx: ux * e.w, sy: uy * e.w, name: e.name, list: [] }));
        }
        arm.list.push(m);
      }
      const list: Crosswalk[] = [];
      for (const arm of arms) {
        const { ux, uy } = arm, vx = -uy, vy = ux;
        const along = (x: number, y: number) => (x - ix.x) * ux + (y - ix.y) * uy;
        const across = (x: number, y: number) => (x - ix.x) * vx + (y - ix.y) * vy;
        // Distance along an edge at which it reaches `s` out along the arm, or -1.
        const reach = (m: { out: Leg }, s: number) => {
          const L = m.out.edge.line.length;
          for (let t = 0; t <= L; t += 0.25) {
            this.graph.point(m.out, t, 0, tmp);
            if (along(tmp[0], tmp[1]) >= s) return t;
          }
          return -1;
        };
        // Just beyond where the junction's turning curves begin, on every carriageway of the arm.
        let near = 0;
        for (const m of arm.list) {
          const L = m.out.edge.line.length;
          this.graph.point(m.out, Math.min(L, this.graph.cut(m.n, L) + 0.4), 0, tmp);
          near = Math.max(near, along(tmp[0], tmp[1]));
        }
        const far = near + STRIPES;
        const lanes: Crosswalk['lanes'] = [];
        for (const m of arm.list) {
          const e = m.out.edge;
          // No paint on a paved street cars use (宫巷 at 干将路): its granite runs on to the junction (R38).
          // Nor across a lane's mouth: lanes have no markings, no stop line (road-standard 小巷, ISSUES R46).
          if (isPaved(e.s) || e.s === RoadStandard.Lane) continue;
          const tf = reach(m, far), tm = reach(m, (near + far) / 2);
          if (tf < 0 || tm < 0 || e.line.length < tf + 0.5) continue;
          this.graph.point(m.out, tm, 0, tmp);
          const l = across(tmp[0], tmp[1]);
          lanes.push({ edge: e, lo: l - e.w / 2, hi: l + e.w / 2 });
          // Traffic coming in on this carriageway stops just short of the stripes; on a slip road crossed
          // at a slant, the whole of its stop line short of them (R46).
          const cos = Math.abs(tmp[2] * ux + tmp[3] * uy), slant = (e.w / 2) * Math.sqrt(Math.max(0, 1 - cos * cos)) / Math.max(cos, 0.3);
          const cut = this.graph.cut(m.n, e.line.length);
          this.stopBacks.set(e.id * 2 + (m.out.dir > 0 ? 0 : 1), tf - cut + 0.5 + slant);
        }
        if (!lanes.length) continue;
        const phase: 0 | 1 = Math.abs(ux * ix.axis[0] + uy * ix.axis[1]) > Math.SQRT1_2 ? 0 : 1;
        const lo = Math.min(...lanes.map((l) => l.lo)), hi = Math.max(...lanes.map((l) => l.hi));
        // Its bearing from the junction's centre, by where it lies (the corners people walk round, crowd.ts).
        const sm = (near + far) / 2, lm = (lo + hi) / 2;
        list.push({ ix: i, phase, ox: ix.x, oy: ix.y, ux, uy, near, far, lo, hi, lanes, angle: Math.atan2(uy * sm + ux * lm, ux * sm - uy * lm) });
      }
      list.sort((a, b) => a.angle - b.angle);
      this.crosswalks.push(...list);
      this.crosswalksOf.set(i, list);
    });
  }

  /** The crossings of an intersection, in order of angle round it. */
  crosswalksAt(ix: number): Crosswalk[] {
    return this.crosswalksOf.get(ix) ?? [];
  }

  /** How far before the end of a leg's lane (where the curve through the junction begins) its stop line is. */
  stopBack(leg: Leg): number {
    return this.stopBacks.get(leg.edge.id * 2 + (leg.dir > 0 ? 1 : 0)) ?? ZEBRA + 0.5;
  }

  /** True on the carriageways and medians a crossing spans (pavements are not). */
  onCrosswalk(x: number, y: number): boolean {
    // (The crossings whose box the point is in, from a grid: ISSUES F25. The markings, pavements and fences ask this
    // for every metre of every street, and every crossing in town was tried each time.)
    let grid = this.crosswalkGrid;
    if (!grid || grid.count !== this.crosswalks.length) {
      grid = this.crosswalkGrid = new BoxGrid(40);
      for (const c of this.crosswalks) { const r = c.far + Math.max(-c.lo, c.hi) + 1.5; grid.add(c.ox - r, c.oy - r, c.ox + r, c.oy + r); }
    }
    const ids = grid.within(x, y, x, y);
    for (let k = 0; k < ids.length; k++) {
      const c = this.crosswalks[ids[k]];
      const dx = x - c.ox, dy = y - c.oy;
      if (Math.abs(dx) > c.far + Math.max(-c.lo, c.hi) + 1 || Math.abs(dy) > c.far + Math.max(-c.lo, c.hi) + 1) continue;
      const s = dx * c.ux + dy * c.uy, l = -dx * c.uy + dy * c.ux;
      if (s > c.near - 0.3 && s < c.far + 0.3 && l > c.lo + 0.1 && l < c.hi - 0.1) return true;
    }
    return false;
  }

  /** Whether people may set off over a crossing now: with the green of the road across it, and not in its last seconds. */
  walkAcross(c: Crosswalk): boolean {
    return this.crossOk(c.ix, c.phase);
  }

  private crossOk(ix: number, phase: 0 | 1): boolean {
    const other = phase === 0 ? 1 : 0;
    const c = (this.time + this.intersections[ix].offset) % CYCLE;
    const start = other === 0 ? 0 : GREEN[0] + YELLOW + ALL_RED;
    const t = (c - start + CYCLE) % CYCLE;
    return t < GREEN[other] - 4;
  }

  /** The light a phase of an intersection shows now. */
  private phaseLight(ix: number, phase: 0 | 1): Light {
    const c = (this.time + this.intersections[ix].offset) % CYCLE;
    const start = phase === 0 ? 0 : GREEN[0] + YELLOW + ALL_RED;
    const t = (c - start + CYCLE) % CYCLE;
    return t < GREEN[phase] ? Light.Green : t < GREEN[phase] + YELLOW ? Light.Yellow : Light.Red;
  }

  /** The light facing traffic at the end of a leg, or None where it enters no signalled intersection. */
  lightFor(leg: Leg): Light {
    const ap = this.approachOf.get(leg.edge.id * 2 + (leg.dir > 0 ? 1 : 0));
    return ap ? this.phaseLight(ap[0], ap[1]) : Light.None;
  }

  /** The intersection a node belongs to, or -1. */
  intersectionAt(node: number): number {
    return this.nodeOf.get(node) ?? -1;
  }

  /**
   * Whether people may cross an approach's road at the intersection now:
   * while that approach has red, and not in the last seconds of it.
   */
  walkFor(leg: Leg): boolean {
    const ap = this.approachOf.get(leg.edge.id * 2 + (leg.dir > 0 ? 1 : 0));
    if (!ap) return true;
    // Walk with the green of the crossing direction, but not its last seconds.
    return this.crossOk(ap[0], ap[1]);
  }

  /**
   * Each lamp lit now within `reach` of (ex, ey) (map): its place (map x, y, height) and colour, for its streak on a
   * wet road (world/lampPools.ts SignStreaks, ISSUES B271 ⑥).
   */
  forEachLit(ex: number, ey: number, reach: number, fn: (x: number, y: number, z: number, color: THREE.Color) => void): void {
    const lamps = this.lamps;
    if (!lamps) return;
    for (let h = 0; h < this.heads.length; h++) {
      const light = this.shown[h];
      if (light === undefined || light < 0 || light > 2) continue;
      lamps.getMatrixAt(h * 3 + light, this.litM);
      const e = this.litM.elements, x = e[12], y = -e[14];
      if (Math.abs(x - ex) > reach || Math.abs(y - ey) > reach) continue;
      fn(x, y, e[13], LAMP_HUE[light]);
    }
  }
  private readonly litM = new THREE.Matrix4();

  update(dt: number): void {
    this.time += dt;
    const lamps = this.lamps;
    if (!lamps) return;
    let changed = false;
    this.heads.forEach(([ix, phase], h) => {
      const light = this.phaseLight(ix, phase);
      if (light === this.shown[h]) return;
      this.shown[h] = light;
      for (let k = 0; k < 3; k++) lamps.setColorAt(h * 3 + k, k === light ? LAMP.on[k] : LAMP.off[k]);
      changed = true;
    });
    if (changed && lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
    // The seconds left of the light showing, on the display beside the head (red counts down to green, green to
    // yellow); the number and its colour written only when they change.
    const digits = this.digits;
    if (!digits) return;
    const cells = digits.geometry.getAttribute('aCell') as THREE.InstancedBufferAttribute;
    let digitsChanged = false;
    this.digitHeads.forEach((h, d) => {
      const [ix, phase] = this.heads[h];
      const c = (this.time + this.intersections[ix].offset) % CYCLE;
      const start = phase === 0 ? 0 : GREEN[0] + YELLOW + ALL_RED;
      const t = (c - start + CYCLE) % CYCLE;
      const left = t < GREEN[phase] ? GREEN[phase] - t : t < GREEN[phase] + YELLOW ? GREEN[phase] + YELLOW - t : CYCLE - t;
      const n = Math.min(99, Math.max(0, Math.ceil(left - 1e-6)));
      const light = this.shown[h];
      const key = n + light * 100;
      if (key === this.digitShown[d]) return;
      this.digitShown[d] = key;
      cells.setX(d, n);
      digits.setColorAt(d, light === Light.Green ? DIGIT.green : light === Light.Yellow ? DIGIT.yellow : DIGIT.red);
      digitsChanged = true;
    });
    if (digitsChanged) {
      cells.needsUpdate = true;
      if (digits.instanceColor) digits.instanceColor.needsUpdate = true;
    }
    // The arrows show their head's light; the pedestrian lights the standing figure in red while the road may not be
    // crossed, the walking one in green while it may (crossOk, as the people go by: crowd.ts).
    const glyphs = this.glyphs;
    if (!glyphs) return;
    let glyphsChanged = false;
    const show = (i: number, key: number, color: THREE.Color) => {
      if (this.glyphShown[i] === key) return;
      this.glyphShown[i] = key;
      glyphs.setColorAt(i, color);
      glyphsChanged = true;
    };
    this.arrowHeads.forEach((h, i) => {
      const light = this.shown[h];
      show(i, light, light === Light.Green ? LAMP.on[0] : light === Light.Yellow ? LAMP.on[1] : LAMP.on[2]);
    });
    const n = this.arrowHeads.length;
    this.walkerOf.forEach(([ix, phase], k) => {
      const walk = this.crossOk(ix, phase);
      show(n + 2 * k, walk ? 0 : 1, walk ? LAMP.off[2] : LAMP.on[2]);
      show(n + 2 * k + 1, walk ? 1 : 0, walk ? LAMP.on[0] : LAMP.off[0]);
    });
    if (glyphsChanged && glyphs.instanceColor) glyphs.instanceColor.needsUpdate = true;
  }

  /**
   * A pole on the kerb at each approach's stop line, with a mast arm reaching over its lanes and a head at its end; and
   * lamps on the back of the head of the traffic coming the other way, which the first car at the stop line sees
   * across the junction (its own head is above and behind its windscreen by then).
   */
  /** Whether (x, y) is on the carriageway of a car road other than `own` (a pole there would stand in the traffic). */
  private onCarriageway(x: number, y: number, own: GraphEdge | null): boolean {
    let on = false;
    this.graph.forEachNear(x, y, 20, (f, _s, dist) => {
      if (!on && f !== own && !f.elevated && f.k <= RoadClass.Minor && dist < f.w / 2) on = true;
    });
    return on;
  }

  private build(terrain: Terrain): void {
    this.poles.length = 0;
    const poles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
    const cams: THREE.Matrix4[] = [], polices: THREE.Matrix4[] = [], walkers: THREE.Matrix4[] = [];
    /** The left-turn arrow heads (a lamp box beside the head's display) and the glyph lamps in them and on the poles. */
    // (The arrows first, then the poles' figures two by two: update() counts the instances that way.)
    const arrowBoxes: THREE.Matrix4[] = [], arrowGlyphs: THREE.Matrix4[] = [], walkerGlyphs: { m: THREE.Matrix4; cell: number }[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    const turn = new THREE.Matrix4().makeRotationY(Math.PI);
    /** Three lamps on a head's front (or its back), red on top, showing the light of `phase`. */
    const displays: THREE.Matrix4[] = [];
    /**
     * Three lamps side by side on a head's front (or its back), red on the viewer's left as Suzhou's horizontal
     * heads have them (干将路, 临顿路, 百度全景 2021; ISSUES B96), showing the light of `phase`; a front head has
     * the countdown display beside its green lamp.
     */
    const addLamps = (head: THREE.Matrix4, i: number, phase: 0 | 1, back: boolean) => {
      for (let k = 0; k < 3; k++) {
        const lamp = head.clone().multiply(new THREE.Matrix4().makeTranslation((1 - k) * 0.45, 5.7, back ? -0.17 : 0.17));
        lamps.push(back ? lamp.multiply(turn) : lamp);
      }
      if (!back) {
        displays.push(head.clone().multiply(new THREE.Matrix4().makeTranslation(1.02, 5.7, 0)));
        this.digitHeads.push(this.heads.length);
      }
      this.heads.push([i, phase]);
    };
    const stands: { i: number; ap: Approach; x: number; y: number; tx: number; ty: number; head: THREE.Matrix4 }[] = [];
    this.intersections.forEach((ix, i) => {
      for (const ap of ix.approaches) {
        const e = ap.leg.edge;
        const L = e.line.length;
        // At the stop line, behind the zebra crossing.
        const back = this.graph.cut(this.graph.endNode(ap.leg), L) + this.stopBack(ap.leg) + 0.1;
        if (L < back + 2) continue;
        this.graph.point(ap.leg, L - back, e.w / 2 + 0.8, tmp);
        const x = tmp[0], y = tmp[1], tx = tmp[2], ty = tmp[3];
        // Not on a carriageway: the short approach off a moat bridge puts its kerb on the deck's lanes or the cross
        // street's (丙1, ISSUES R88). That approach does without a pole of its own; the head across the junction
        // lights its back to it, or a pole on the far kerb faces it.
        if (terrain.deckAt(x, y) || this.onCarriageway(x, y, e)) continue;
        const h = terrain.heightAt(x, y);
        // Facing the oncoming traffic: local +z toward (-tx, -ty) on the map, i.e. (-tx, ty) in the scene.
        q.setFromAxisAngle(up, Math.atan2(-tx, ty));
        poles.push(new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(1, 1, 1)));
        this.poles.push(x, y);
        // The arm reaches left of travel, over the lanes.
        const reach = Math.min(Math.max(e.w * 0.55, 2.5), 7);
        arms.push(new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(reach, 1, 1)));
        // Left of travel on the map is (-ty, tx).
        const hx = x - ty * reach, hy = y + tx * reach;
        const head = new THREE.Matrix4().compose(p.set(hx, h, -hy), q, s.set(1, 1, 1));
        heads.push(head);
        addLamps(head, i, ap.phase, false);
        // The wide main roads (two lanes each way or more: 干将路, 人民路, 临顿路) have a left-turn arrow in a box of
        // its own on the viewer's left of the head, beyond the display (百度全景 临顿路 2019; ISSUES B101). It shows
        // the head's light: the traffic turns with the phase, there being no protected left turn here.
        if (e.s === RoadStandard.Main && (e.oneway ? e.w >= 7 : e.w >= 10)) {
          arrowBoxes.push(head.clone().multiply(new THREE.Matrix4().makeTranslation(1.58, 5.7, 0)));
          arrowGlyphs.push(head.clone().multiply(new THREE.Matrix4().makeTranslation(1.58, 5.7, 0.17)));
          this.arrowHeads.push(this.heads.length - 1);
        }
        stands.push({ i, ap, x, y, tx, ty, head });
        // On the arm (art-style「红绿灯悬臂杆」, ISSUES G14): a dome camera halfway out, the 电子警察 box and its flash
        // lamp beside the signal head; a pedestrian signal box on the pole.
        cams.push(new THREE.Matrix4().compose(p.set(x - ty * reach * 0.5, h, -(y + tx * reach * 0.5)), q, s.set(1, 1, 1)));
        polices.push(new THREE.Matrix4().compose(p.set(x - ty * (reach - 1.1), h, -(y + tx * (reach - 1.1))), q, s.set(1, 1, 1)));
        const walker = new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(1, 1, 1));
        walkers.push(walker);
        // Its two figures on the face toward the road (local -x), read from the far kerb by those crossing this road.
        for (const [dy, cell] of [[0.12, GLYPH.stand], [-0.12, GLYPH.walk]] as const) {
          walkerGlyphs.push({ m: walker.clone().multiply(new THREE.Matrix4().makeTranslation(-0.401, 2.6 + dy, 0)).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)), cell });
        }
        this.walkerOf.push([i, ap.phase]);
      }
    });
    // The far-side lamps (ISSUES V29): on the back of the head of the approach coming the other way across the
    // junction (the nearest one ahead), so they face this approach. A T or a one-way street leaving has none.
    let backs = 0, fars = 0;
    for (const a of stands) {
      let best: (typeof stands)[number] | null = null, bestAhead = Infinity;
      for (const b of stands) {
        if (b.i !== a.i || b === a || a.tx * b.tx + a.ty * b.ty > -0.8) continue;
        const ahead = (b.x - a.x) * a.tx + (b.y - a.y) * a.ty;
        if (ahead > 0 && ahead < bestAhead) { bestAhead = ahead; best = b; }
      }
      if (best) {
        addLamps(best.head, a.i, a.ap.phase, true);
        backs++;
        continue;
      }
      // Nothing coming the other way (the stem of a T, or a one-way street leaving ahead): a pole on the
      // far kerb straight ahead with a head facing this approach, as 带城桥路 at 竹辉路 and 桃花坞大街 at
      // 人民路 have (百度全景 2022, ISSUES R50). Found by going on from the middle of its lanes until off the road.
      const e = a.ap.leg.edge, L = e.line.length;
      const back = this.graph.cut(this.graph.endNode(a.ap.leg), L) + this.stopBack(a.ap.leg);
      if (L < back + 1) continue;
      this.graph.point(a.ap.leg, L - back, e.oneway ? 0 : e.w / 4, tmp);
      const sx = tmp[0], sy = tmp[1];
      let far = -1;
      for (let d = 4, onRoad = false; d < 60 && far < 0; d += 1) {
        const x = sx + a.tx * d, y = sy + a.ty * d;
        let on = false;
        this.graph.forEachNear(x, y, 20, (f, _s, dist) => {
          if (!on && !f.elevated && f.k <= RoadClass.Pedestrian && dist < f.w / 2 + 0.3) on = true;
        });
        if (on) onRoad = true;
        else if (onRoad) far = d + 1.2;
      }
      if (far < 0) continue;
      const x = sx + a.tx * far, y = sy + a.ty * far;
      if (terrain.deckAt(x, y) || this.onCarriageway(x, y, null)) continue;
      const h = terrain.heightAt(x, y);
      q.setFromAxisAngle(up, Math.atan2(-a.tx, a.ty));
      // A shorter pole than the mast arms', the head on it at about 3.6 m.
      poles.push(new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(1, FAR_POLE / 6.4, 1)));
      const head = new THREE.Matrix4().compose(p.set(x, h - (5.7 - FAR_HEAD), -y), q, s.set(1, 1, 1));
      heads.push(head);
      addLamps(head, a.i, a.ap.phase, false);
      this.poles.push(x, y);
      fars++;
    }
    const material = new THREE.MeshLambertMaterial({ color: '#25282a' });
    const pole = new THREE.CylinderGeometry(0.1, 0.13, 6.4, 6, 1, true).translate(0, 3.2, 0);
    // Facing oncoming traffic, the travel direction's left is local -x: the arm reaches that way.
    const arm = new THREE.BoxGeometry(1, 0.12, 0.12).translate(-0.5, 6.3, 0);
    // A horizontal head, 1.35 m across the three 400 mm lamps, each under a sun hood (ISSUES B96; the old one was a
    // 0.42 x 1.2 m upright box).
    const hoods = [-0.45, 0, 0.45].map((x) => new THREE.CylinderGeometry(0.19, 0.19, 0.16, 8, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(x, 5.7, 0.23));
    const head = mergeGeometries([new THREE.BoxGeometry(1.35, 0.42, 0.3).translate(0, 5.7, 0).toNonIndexed(), ...hoods.map((h) => h.toNonIndexed())]);
    const lamp = new THREE.CircleGeometry(0.16, 10);
    const inst = (g: THREE.BufferGeometry, list: THREE.Matrix4[], m: THREE.Material, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(g, m, Math.max(1, list.length));
      list.forEach((mat, i) => mesh.setMatrixAt(i, mat));
      mesh.count = list.length;
      mesh.castShadow = shadow;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      return mesh;
    };
    inst(pole, poles, material, true);
    inst(arm, arms, material, true);
    inst(head, heads, material, true);
    const light = new THREE.MeshLambertMaterial({ color: '#d9dcdc' }), dark = new THREE.MeshLambertMaterial({ color: '#1e2022' });
    // Dome camera hanging under the arm; the 电子警察: a white box camera with a flash lamp beside it, on a short bracket.
    inst(new THREE.SphereGeometry(0.13, 8, 6).translate(0, 6.08, 0), cams, light, false);
    inst(new THREE.BoxGeometry(0.18, 0.18, 0.5).translate(0.15, 6.55, 0.1), polices, light, false);
    inst(new THREE.BoxGeometry(0.22, 0.16, 0.2).translate(-0.25, 6.55, 0.08), polices, dark, false);
    inst(new THREE.BoxGeometry(0.04, 0.2, 0.04).translate(0, 6.43, 0), polices, material, false);
    // A pedestrian light box on the pole's road side (local -x), its figures on the face toward the road, read from the
    // far kerb; on the kerb side the pole itself hid them (ISSUES B101).
    inst(new THREE.BoxGeometry(0.3, 0.55, 0.22).translate(-0.25, 2.6, 0), walkers, material, false);
    this.lamps = inst(lamp, lamps, new THREE.MeshBasicMaterial({ toneMapped: false }), false);
    for (let i = 0; i < lamps.length; i++) this.lamps.setColorAt(i, LAMP.off[i % 3]);
    // The countdown display: a dark box beside the head, the two digits on its face from a 10 x 10 sheet of numbers,
    // each display's number an instanced attribute (aCell) the shader offsets the texture by.
    inst(new THREE.BoxGeometry(0.55, 0.42, 0.26), displays, material, false);
    const face = new THREE.PlaneGeometry(0.46, 0.3).translate(0, 0, 0.135);
    const cells = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, displays.length)), 1);
    cells.setUsage(THREE.DynamicDrawUsage);
    face.setAttribute('aCell', cells);
    const digitMaterial = new THREE.MeshBasicMaterial({ map: digitSheet(), toneMapped: false, transparent: true, depthWrite: false });
    digitMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (vMapUv + vec2(mod(aCell, 10.0), 9.0 - floor(aCell / 10.0))) / 10.0;');
    };
    digitMaterial.customProgramCacheKey = () => 'signal-digits';
    this.digits = inst(face, displays, digitMaterial, false);
    this.digitShown = displays.map(() => -1);
    // The arrow boxes (a hood each, like the head's lamps) and the glyph lamps: one sheet, a cell each (aCell).
    const arrowBox = mergeGeometries([new THREE.BoxGeometry(0.42, 0.42, 0.3).toNonIndexed(),
      new THREE.CylinderGeometry(0.19, 0.19, 0.16, 8, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, 0.23).toNonIndexed()]);
    inst(arrowBox, arrowBoxes, material, false);
    const glyphs = [...arrowGlyphs.map((m) => ({ m, cell: GLYPH.arrow })), ...walkerGlyphs];
    const glyph = new THREE.PlaneGeometry(0.3, 0.3);
    const glyphCells = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, glyphs.length)), 1);
    glyphs.forEach((gl, i) => glyphCells.setX(i, gl.cell));
    glyph.setAttribute('aCell', glyphCells);
    const glyphMaterial = new THREE.MeshBasicMaterial({ map: glyphSheet(), toneMapped: false, transparent: true, depthWrite: false });
    glyphMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((vMapUv.x + aCell) / 4.0, vMapUv.y);');
    };
    glyphMaterial.customProgramCacheKey = () => 'signal-glyphs';
    this.glyphs = inst(glyph, glyphs.map((gl) => gl.m), glyphMaterial, false);
    this.glyphShown = glyphs.map(() => -1);
    this.shown = this.heads.map(() => -1);
    this.update(0);
    // The poles, arms, heads and boxes (the Lambert ones: nothing writes to them again; the lamps, digits and glyphs,
    // which change, stay whole) a mesh a 300 m cell, ISSUES F24: as one mesh each the whole town's 126,000 triangles
    // were drawn in every frame and again in the sun's shadow pass.
    for (const o of [...this.group.children]) {
      const mesh = o as THREE.InstancedMesh;
      if (mesh.isInstancedMesh && (mesh.material as THREE.Material).type === 'MeshLambertMaterial') splitInstanced(mesh, gridCell(300));
    }
    console.info(`[signals] ${this.intersections.length} signalled intersections, ${heads.length} signal heads, ${backs} lit on the back too, ${fars} on poles across a T, ${arrowBoxes.length} left-turn arrows, ${walkers.length} pedestrian lights`);
  }
}
