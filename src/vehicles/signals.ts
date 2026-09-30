import * as THREE from 'three';
import { RoadClass } from '../world/types';
import type { GraphEdge, Leg, RoadGraph } from '../world/roadGraph';
import type { Terrain } from '../world/terrain';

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

interface Approach {
  leg: Leg;
  phase: 0 | 1;
}

export interface Intersection {
  nodes: number[];
  approaches: Approach[];
  /** Seconds into the cycle at time 0, so neighbouring junctions aren't in lockstep. */
  offset: number;
  x: number;
  y: number;
}

const LAMP = {
  on: [new THREE.Color('#2dff7a'), new THREE.Color('#ffc21a'), new THREE.Color('#ff2a1f')].map((c) => c.multiplyScalar(2.2)),
  off: [new THREE.Color('#10281a'), new THREE.Color('#2e2710'), new THREE.Color('#2e1210')],
};

const tmp = [0, 0, 0, 0];

export class Signals {
  readonly group = new THREE.Group();
  readonly intersections: Intersection[] = [];
  /** Intersection index of each signalled node. */
  private readonly nodeOf = new Map<number, number>();
  /** Per approach leg (edge id * 2 + (dir > 0 ? 1 : 0)): [intersection, phase]. */
  private readonly approachOf = new Map<number, [number, 0 | 1]>();
  private time = 0;
  private lamps: THREE.InstancedMesh | null = null;
  /** Per head: [intersection, phase], and the light it last showed. */
  private heads: [number, 0 | 1][] = [];
  private shown: number[] = [];

  constructor(private readonly graph: RoadGraph, terrain: Terrain) {
    this.group.name = 'signals';
    this.find();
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
    for (const group of groups.values()) {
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
      const offset = ((Math.sin(group[0] * 12.9898) * 43758.5453) % 1 + 1) % 1 * CYCLE;
      this.intersections.push({ nodes: group, approaches, offset, x, y });
      for (const ap of approaches) this.approachOf.set(ap.leg.edge.id * 2 + (ap.leg.dir > 0 ? 1 : 0), [ix, ap.phase]);
    }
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
    const [ix, phase] = ap;
    const other = phase === 0 ? 1 : 0;
    // Walk with the green of the crossing direction, but not its last seconds.
    const c = (this.time + this.intersections[ix].offset) % CYCLE;
    const start = other === 0 ? 0 : GREEN[0] + YELLOW + ALL_RED;
    const t = (c - start + CYCLE) % CYCLE;
    return t < GREEN[other] - 4;
  }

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
  }

  /** A pole on the kerb at each approach's stop line, with a mast arm reaching over its lanes. */
  private build(terrain: Terrain): void {
    const poles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    this.intersections.forEach((ix, i) => {
      for (const ap of ix.approaches) {
        const e = ap.leg.edge;
        const L = e.line.length;
        // At the stop line, behind the zebra crossing.
        const back = this.graph.cut(this.graph.endNode(ap.leg), L) + ZEBRA + 0.6;
        if (L < back + 2) continue;
        this.graph.point(ap.leg, L - back, e.w / 2 + 0.8, tmp);
        const x = tmp[0], y = tmp[1], tx = tmp[2], ty = tmp[3];
        const h = terrain.heightAt(x, y);
        // Facing the oncoming traffic: local +z toward (-tx, -ty) on the map, i.e. (-tx, ty) in the scene.
        q.setFromAxisAngle(up, Math.atan2(-tx, ty));
        poles.push(new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(1, 1, 1)));
        // The arm reaches left of travel, over the lanes.
        const reach = Math.min(Math.max(e.w * 0.55, 2.5), 7);
        arms.push(new THREE.Matrix4().compose(p.set(x, h, -y), q, s.set(reach, 1, 1)));
        // Left of travel on the map is (-ty, tx).
        const hx = x - ty * reach, hy = y + tx * reach;
        const head = new THREE.Matrix4().compose(p.set(hx, h, -hy), q, s.set(1, 1, 1));
        heads.push(head);
        for (let k = 0; k < 3; k++) lamps.push(head.clone().multiply(new THREE.Matrix4().makeTranslation(0, 5.7 - (k - 1) * 0.36, 0.17)));
        this.heads.push([i, ap.phase]);
      }
    });
    const material = new THREE.MeshStandardMaterial({ color: '#2f3336', roughness: 0.6, metalness: 0.4 });
    const pole = new THREE.CylinderGeometry(0.1, 0.13, 6.4, 6, 1, true).translate(0, 3.2, 0);
    // Facing oncoming traffic, the travel direction's left is local -x: the arm reaches that way.
    const arm = new THREE.BoxGeometry(1, 0.12, 0.12).translate(-0.5, 6.3, 0);
    const head = new THREE.BoxGeometry(0.42, 1.2, 0.3).translate(0, 5.7, 0);
    const lamp = new THREE.CircleGeometry(0.13, 8);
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
    this.lamps = inst(lamp, lamps, new THREE.MeshBasicMaterial({ toneMapped: false }), false);
    for (let i = 0; i < lamps.length; i++) this.lamps.setColorAt(i, LAMP.off[i % 3]);
    this.shown = this.heads.map(() => -1);
    this.update(0);
    console.info(`[signals] ${this.intersections.length} signalled intersections, ${this.heads.length} signal heads`);
  }
}
