import * as THREE from 'three';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import type { WorldData } from './types';
import { Leaf, cellUv } from './foliageAtlas';
import { leafMaterial } from './props';
import { walkWidth } from './pavements';

// Fallen ginkgo leaves left lying (落叶缓扫): each ginkgo season 道前街 leaves its leaves where they
// fall, and by 饮马桥 they lie thick on the non-motor lane and the pavement under the old trees
// (news reports 2023-25; the street view has no capture from the leaf-fall). Roads flagged lf
// (scripts/lib/streetProfiles.mjs) get them on their kerb side: small cards of the foliage atlas's
// litter cell, flat on the ground a hair above it, turned every which way and overlapping, thickest
// along the kerb and the railing's foot where the wheels don't sweep them, thinner down the middle
// of the lane. A vehicle driving through throws some up (main.ts, LeafSpray).

/** Height above the surface under them. */
const LIFT = 0.018;
/** Half the side of one card (its leaves thin out to nothing toward its edge). */
const HALF = 0.7;
/** Cards per metre of street, on the lane and on the pavement. */
const LANE_DENSITY = 9;
const WALK_DENSITY = 11;
/** Cells of the lookup grid (m). */
const CELL = 2;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export class LeafLitter {
  readonly group = new THREE.Group();
  private readonly cells = new Set<string>();

  constructor(graph: RoadGraph, terrain: Terrain, world: WorldData) {
    this.group.name = 'leaf litter';
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
    const [u0, v0, u1, v1] = cellUv(Leaf.Litter);
    const tmp = [0, 0, 0, 0];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    // Inside a junction the leaves would lie on the other street's surface at the wrong height.
    const inOther = (x: number, y: number, e: GraphEdge) => {
      let hit = false;
      const own = world.roads[e.road]?.n;
      graph.forEachNear(x, y, 12, (o, _s, d) => {
        if (o !== e && world.roads[o.road]?.n !== own && d < o.w / 2 + 0.3) hit = true;
      });
      return hit;
    };
    const card = (x: number, y: number, z: number, turn: number, half: number, shade: number) => {
      const c = Math.cos(turn), s = Math.sin(turn);
      const v = [0, 1, 2, 0, 2, 3];
      for (const k of v) {
        const [a, b] = corners[k];
        const px = x + (a * c - b * s) * half, py = y + (a * s + b * c) * half;
        // Scene space: x east, y up, z south.
        pos.push(px, z, -py);
        nor.push(0, 1, 0);
        uv.push(uvs[k][0], uvs[k][1]);
        col.push(shade, shade * 0.98, shade * 0.94);
      }
    };
    let cards = 0;
    for (const e of graph.edges) {
      const road = world.roads[e.road];
      if (!road?.lf || !e.oneway || e.elevated) continue;
      const leg: Leg = { edge: e, dir: e.oneway as 1 | -1 };
      const L = e.line.length, half = e.w / 2, lane = e.fence || 3, walk = walkWidth(e);
      const r = rng(e.id * 7919 + 17);
      const bands: [number, number, number][] = [[half - lane + 0.2, half - 0.25, LANE_DENSITY]];
      if (walk) bands.push([half + 0.35, half + walk - 0.25, WALK_DENSITY]);
      for (const [lo, hi, density] of bands) {
        const n = Math.floor(L * (hi - lo) / 3.5 * density);
        for (let i = 0; i < n; i++) {
          const t = r() * L;
          // Across the lane the leaves drift to its edges, the wheels having swept the middle.
          let f = r();
          if (density === LANE_DENSITY && r() < 0.6) f = f < 0.5 ? f * f * 0.5 : 1 - (1 - f) * (1 - f) * 0.5;
          const off = lo + (hi - lo) * f;
          graph.point(leg, t, off, tmp);
          const x = tmp[0], y = tmp[1];
          if (terrain.inWater(x, y) || inOther(x, y, e)) continue;
          const z = terrain.heightAt(x, y);
          if (z > 0.6) continue;
          // Smaller cards near the band's edges, so no leaves hang over the kerb.
          const room = Math.min(off - lo, hi - off) + 0.2;
          card(x, y, z + LIFT + r() * 0.004, r() * Math.PI * 2, Math.min(HALF, Math.max(0.25, room)) * (0.8 + r() * 0.4), 0.82 + r() * 0.24);
          this.cells.add(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
          cards++;
        }
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, leafMaterial());
    mesh.receiveShadow = true;
    mesh.name = 'fallen ginkgo leaves';
    this.group.add(mesh);
    console.info(`[litter] ${cards} cards of fallen leaves`);
  }

  /** Whether fallen leaves lie at (x, y) (to within a couple of metres). */
  at(x: number, y: number): boolean {
    return this.cells.has(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
  }
}
