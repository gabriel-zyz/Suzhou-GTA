import * as THREE from 'three';
import type { GraphEdge, Leg, RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import { RoadClass, RoadStandard, type WorldData } from './types';
import { walkWidth } from './pavements';
import type { Signals } from '../vehicles/signals';

// Manhole covers and gully grates on the streets (ISSUES B100; art-style.html「路面上的小东西」): round cast-iron
// covers down the lanes of the main roads and the streets, every 35 m or so, one lane or another; a grate in the
// gutter by the kerb every 30 m; square covers on the pavements every 25 m; covers down the middle of the
// pedestrian streets. Placed by rule, not from the panoramas (the user agreed, B100): clear of the junctions,
// the zebra crossings and the water. Flat cards a hair over the surface, one mesh per 150 m cell, drawn out
// to 150 m (a 0.7 m cover is a pixel there).

const CELL = 150;
/** Over the road paint (markings.ts PAINT, 0.012 m): a grate sits in the gutter where the edge line runs. */
const LIFT = 0.02;

/** The covers' pictures: four round covers (雨, 污, 电, 通), a gutter grate, a square pavement cover; 64 px a cell. */
function atlas(): THREE.CanvasTexture {
  const S = 64, canvas = document.createElement('canvas');
  canvas.width = S * 6;
  canvas.height = S;
  const g = canvas.getContext('2d')!;
  const iron = '#4a4b49', dark = '#2e2f2d', light = '#6a6b68';
  const round = (i: number, word: string) => {
    const cx = i * S + S / 2, cy = S / 2, r = S / 2 - 2;
    g.fillStyle = iron;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = dark; g.lineWidth = 2.5;
    g.beginPath(); g.arc(cx, cy, r - 1.5, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = light; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, r - 6, 0, Math.PI * 2); g.stroke();
    // The cast pattern: a grid of raised squares, and the word in the middle.
    g.fillStyle = light;
    for (let y = -r + 8; y < r - 8; y += 6) for (let x = -r + 8; x < r - 8; x += 6) if (x * x + y * y < (r - 9) * (r - 9) && (Math.abs(x) > 12 || Math.abs(y) > 9)) g.fillRect(cx + x - 1, cy + y - 1, 3, 3);
    g.fillStyle = '#9a9b97';
    g.font = '700 18px "PingFang SC", "Hiragino Sans GB", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(word, cx, cy + 1);
  };
  ['雨', '污', '电', '通'].forEach((word, i) => round(i, word));
  // The grate: a frame with slots across it.
  {
    const x0 = 4 * S + 2, y0 = 14, w = S - 4, h = S - 28;
    g.fillStyle = iron; g.fillRect(x0, y0, w, h);
    g.fillStyle = dark;
    for (let k = 0; k < 7; k++) g.fillRect(x0 + 5 + k * 8, y0 + 4, 4, h - 8);
    g.strokeStyle = light; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
  }
  // The square pavement cover: a frame, a diagonal split, two lifting holes.
  {
    const x0 = 5 * S + 4, y0 = 4, w = S - 8;
    g.fillStyle = iron; g.fillRect(x0, y0, w, w);
    g.strokeStyle = dark; g.lineWidth = 2; g.strokeRect(x0 + 1, y0 + 1, w - 2, w - 2);
    g.strokeStyle = light; g.lineWidth = 1; g.strokeRect(x0 + 5, y0 + 5, w - 10, w - 10);
    g.fillStyle = dark; g.fillRect(x0 + 12, y0 + w / 2 - 2, 8, 4); g.fillRect(x0 + w - 20, y0 + w / 2 - 2, 8, 4);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class GroundBits {
  readonly group = new THREE.Group();

  constructor(graph: RoadGraph, terrain: Terrain, world: WorldData, signals: Signals) {
    this.group.name = 'ground bits';
    const cells = new Map<string, { pos: number[]; uv: number[] }>();
    const tmp = [0, 0, 0, 0];
    const own = (e: GraphEdge) => world.roads[e.road]?.n;
    // Inside a junction the card would lie on the other street's surface.
    const inOther = (x: number, y: number, e: GraphEdge) => {
      let hit = false;
      graph.forEachNear(x, y, 12, (o, _s, d) => { if (o !== e && own(o) !== own(e) && d < o.w / 2 + 0.6) hit = true; });
      return hit;
    };
    const hash = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    let n = 0;
    const put = (x: number, y: number, e: GraphEdge, cell: number, w: number, h: number, turn: number) => {
      if (terrain.inWater(x, y) || signals.onCrosswalk(x, y) || inOther(x, y, e)) return;
      const z = terrain.heightAt(x, y) + LIFT;
      const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { pos: [], uv: [] }));
      const cs = Math.cos(turn), sn = Math.sin(turn);
      const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
      const u0 = cell / 6, u1 = (cell + 1) / 6;
      const uvs = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [a, b] = corners[k];
        c.pos.push(x + a * cs - b * sn, z, -(y + a * sn + b * cs));
        c.uv.push(uvs[k][0], uvs[k][1]);
      }
      n++;
    };
    for (const e of graph.edges) {
      const road = world.roads[e.road];
      if (!road || e.elevated || e.a === e.b) continue;
      const s = road.s ?? null;
      const street = e.k <= RoadClass.Medium && (s === RoadStandard.Main || s === RoadStandard.Street);
      const paved = e.k === RoadClass.Pedestrian && s === RoadStandard.Pedestrian && e.w >= 6;
      if (!street && !paved) continue;
      const leg: Leg = { edge: e, dir: 1 };
      const L = e.line.length;
      const from = graph.cut(e.a, L) + 4, to = L - graph.cut(e.b, L) - 4;
      if (to - from < 10) continue;
      const seed = e.id * 7919;
      const angleAt = () => Math.atan2(tmp[3], tmp[2]);
      if (paved) {
        for (let t = from + 8 + hash(seed) * 14; t < to; t += 30) {
          graph.point(leg, t, (hash(seed + t) - 0.5) * 2, tmp);
          put(tmp[0], tmp[1], e, Math.floor(hash(seed + t + 1) * 4), 0.7, 0.7, angleAt());
        }
        continue;
      }
      const half = e.w / 2, lanes = Math.max(1, Math.round(e.w / 3.5));
      // Round covers down one lane or another, every 35 m.
      for (let t = from + hash(seed) * 20; t < to; t += 35) {
        const lane = Math.floor(hash(seed + t) * lanes);
        const off = -half + (lane + 0.5) * (e.w / lanes);
        graph.point(leg, t, off, tmp);
        put(tmp[0], tmp[1], e, Math.floor(hash(seed + t + 2) * 4), 0.7, 0.7, angleAt());
      }
      // Grates in the gutter, every 30 m, the sides in turn; square covers on the pavements every 25 m.
      let side = hash(seed + 3) < 0.5 ? 1 : -1;
      for (let t = from + 10 + hash(seed + 5) * 15; t < to; t += 30) {
        graph.point(leg, t, side * (half - 0.35), tmp);
        put(tmp[0], tmp[1], e, 4, 0.75, 0.45, angleAt());
        side = -side;
      }
      // (Not on a divided road's carriageways: their 'pavement' offset lands in the median or the other half.)
      const walk = walkWidth(e);
      if (walk >= 2 && !e.oneway) {
        for (let t = from + 5 + hash(seed + 7) * 20; t < to; t += 25) {
          const sd = hash(seed + t + 9) < 0.5 ? 1 : -1;
          graph.point(leg, t, sd * (half + 1.0), tmp);
          put(tmp[0], tmp[1], e, 5, 0.6, 0.6, angleAt());
        }
      }
    }
    const material = new THREE.MeshLambertMaterial({ map: atlas(), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 });
    for (const c of cells.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(c.uv, 2));
      const nor = new Float32Array(c.pos.length);
      for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    console.info(`[ground bits] ${n} covers and grates in ${cells.size} cells`);
  }
}
