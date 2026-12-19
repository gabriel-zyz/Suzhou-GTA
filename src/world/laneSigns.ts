import { kitSurface } from './shading';
import * as THREE from 'three';
import { RoadStandard } from './types';
import { MeshBuilder, releaseCanvasAfterUpload, v3 } from './meshBuilder';
import { arrowGlyph, type TurnLanes } from './turnLanes';
import type { RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import type { Signals } from '../vehicles/signals';

// 车道行驶方向标志 over the 大马路 coming in to a signalled crossroads (ISSUES R49): a grey pole on the kerb
// where the solid lane lines begin, an arm out over the lanes, and a blue board above them with a white
// arrow over each lane for where it goes, the same arrows as on the road (turnLanes.ts). 人民路 has them
// on cantilevers by the kerb (百度全景 2022); 凤凰街 and the 小马路 have none.

const BLUE = '#1f4f8f';
/** Bottom of the board above the road (m), its height, and the arm's height. */
const CLEAR = 5.2, BOARD = 1.5, ARM = CLEAR + BOARD + 0.15;
/** Atlas rows: one per board layout (the moves of its lanes), each ROW px high. */
const ROW = 128, ATLAS_W = 1024;

export interface LaneSigns {
  group: THREE.Group;
  /** Where each stands and the way its traffic goes: [x, y, tx, ty] each (map). */
  spots: number[];
}

/** The boards' faces: per layout a row, its arrows drawn lane by lane at the board's own proportions. */
function paintBoards(layouts: number[][], widths: number[]): { texture: THREE.CanvasTexture; uv: (i: number) => [number, number, number, number] } {
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = Math.max(1, THREE.MathUtils.ceilPowerOfTwo(layouts.length * ROW));
  const g = c.getContext('2d')!;
  const px: number[] = [];
  layouts.forEach((masks, r) => {
    const y = r * ROW, w = Math.min(ATLAS_W, Math.round((ROW * widths[r]) / BOARD));
    px.push(w);
    g.fillStyle = BLUE;
    g.fillRect(0, y, w, ROW);
    // White border, and a white line between lanes.
    g.strokeStyle = '#f2f4f2';
    g.lineWidth = 5;
    g.strokeRect(6, y + 6, w - 12, ROW - 12);
    const lane = w / masks.length;
    g.lineWidth = 4;
    for (let i = 1; i < masks.length; i++) {
      g.beginPath();
      g.moveTo(i * lane, y + 14);
      g.lineTo(i * lane, y + ROW - 14);
      g.stroke();
    }
    // The arrows standing up, tip at the top: u up the board, v to the right.
    g.fillStyle = '#ffffff';
    masks.forEach((m, i) => {
      const glyph = arrowGlyph(m);
      if (!glyph) return;
      const s = (ROW - 34) / 4.5, cx = (i + 0.5) * lane + 0.3 * s, base = y + ROW - 17;
      const P = (u: number, v: number): [number, number] => [cx + v * s, base - u * s];
      for (const [u0, v0, u1, v1] of glyph.segs) {
        const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, w2 = 0.28, nu = (-dv / l) * w2, nv = (du / l) * w2;
        g.beginPath();
        g.moveTo(...P(u0 - nu, v0 - nv));
        g.lineTo(...P(u1 - nu, v1 - nv));
        g.lineTo(...P(u1 + nu, v1 + nv));
        g.lineTo(...P(u0 + nu, v0 + nv));
        g.fill();
      }
      for (const [u, v, du, dv, len, w] of glyph.heads) {
        const l = Math.hypot(du, dv), fu = du / l, fv = dv / l, hw = w * 0.7;
        g.beginPath();
        g.moveTo(...P(u - fv * hw, v + fu * hw));
        g.lineTo(...P(u + fv * hw, v - fu * hw));
        g.lineTo(...P(u + fu * len, v + fv * len));
        g.fill();
      }
    });
    // A little road dirt on the face.
    g.fillStyle = 'rgba(40,40,30,0.08)';
    for (let k = 0; k < 12; k++) g.fillRect(((k * 97) % w), y + ROW - 10 - ((k * 31) % 30), 30 + ((k * 53) % 60), 6);
  });
  const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, uv: (i) => [0, 1 - ((i + 1) * ROW) / c.height, px[i] / ATLAS_W, 1 - (i * ROW) / c.height] };
}

export function buildLaneSigns(graph: RoadGraph, signals: Signals, turns: TurnLanes, terrain: Terrain, anisotropy: number): LaneSigns {
  const group = new THREE.Group();
  group.name = 'lane-signs';
  type Sign = { x: number; y: number; h: number; tx: number; ty: number; lo: number; hi: number; layout: number };
  const signs: Sign[] = [];
  const layouts: number[][] = [], widths: number[] = [], index = new Map<string, number>();
  const pt = [0, 0, 0, 0];
  for (const ix of signals.intersections) {
    for (const sap of ix.approaches) {
      const leg = sap.leg, e = leg.edge, ap = turns.approach(leg);
      if (!ap.painted || e.s !== RoadStandard.Main || ap.offsets.length < 2) continue;
      const L = e.line.length, d = ap.stop + Math.max(ap.guide, 12) + 4;
      if (d + 4 > L) continue;
      // On the kerb, right of travel.
      graph.point(leg, L - d, e.w / 2 + 0.6, pt);
      const x = pt[0], y = pt[1];
      // Not where a sign already stands (the two halves of a junction's approach come in close).
      if (signs.some((s) => Math.hypot(s.x - x, s.y - y) < 6)) continue;
      const lane = ap.offsets.length > 1 ? ap.offsets[1] - ap.offsets[0] : 3.2;
      // Across the board from the pole (m, left of it): from over the kerb lane's right edge to the left lane's left edge.
      const kerb = e.w / 2 + 0.6, lo = kerb - (ap.offsets[ap.offsets.length - 1] + lane / 2), hi = kerb - (ap.offsets[0] - lane / 2);
      // (Boards drawn alike share a row: only straight, left and right are shown.)
      const key = ap.masks.map((m) => m & 7).join(',');
      let layout = index.get(key);
      if (layout === undefined) {
        index.set(key, (layout = layouts.length));
        layouts.push(ap.masks);
        widths.push(hi - lo);
      }
      signs.push({ x, y, h: terrain.heightAt(x, y), tx: pt[2], ty: pt[3], lo, hi, layout });
      signals.poles.push(x, y);
    }
  }
  const spots = signs.flatMap((s) => [s.x, s.y, s.tx, s.ty]);
  if (!signs.length) return { group, spots };
  const faces = paintBoards(layouts, widths);
  faces.texture.anisotropy = anisotropy;

  const steel = new MeshBuilder(), board = new MeshBuilder();
  const grey = new THREE.Color('#7f8589'), back = new THREE.Color('#c9ccce');
  const uvs: number[] = [];
  for (const s of signs) {
    // Local frame: a along the arm (left of travel, out over the lanes), facing the traffic coming (-travel).
    const ax = -s.ty, ay = s.tx, fx = -s.tx, fy = -s.ty;
    const P = (a: number, up: number, f: number) => v3(s.x + ax * a + fx * f, s.y + ay * a + fy * f, s.h + up);
    const boxAt = (a0: number, a1: number, z0: number, z1: number, f0: number, f1: number, color: THREE.Color) => {
      const c = [P(a0, z0, f0), P(a1, z0, f0), P(a1, z0, f1), P(a0, z0, f1), P(a0, z1, f0), P(a1, z1, f0), P(a1, z1, f1), P(a0, z1, f1)];
      const faces4 = [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      const mid = P((a0 + a1) / 2, (z0 + z1) / 2, (f0 + f1) / 2);
      for (const [i, j, k, l] of faces4) {
        const n = new THREE.Vector3().addVectors(c[i], c[k]).multiplyScalar(0.5).sub(mid).normalize();
        steel.quad(c[i], c[j], c[k], c[l], color, n);
      }
    };
    // The pole (square enough at this size), the arm, a brace, and the board's grey back.
    boxAt(-0.14, 0.14, 0, ARM + 0.3, -0.14, 0.14, grey);
    boxAt(0, s.hi + 0.2, ARM - 0.09, ARM + 0.09, -0.09, 0.09, grey);
    boxAt(0, 2.2, ARM - 0.7, ARM - 0.6, -0.05, 0.05, grey);
    boxAt(s.lo, s.hi, CLEAR, CLEAR + BOARD, -0.18, -0.1, back);
    // The face, toward the traffic.
    const f = 0.1;
    board.quad(P(s.hi, CLEAR, f), P(s.lo, CLEAR, f), P(s.lo, CLEAR + BOARD, f), P(s.hi, CLEAR + BOARD, f), new THREE.Color(1, 1, 1), new THREE.Vector3(fx, 0, -fy));
    const [u0, v0, u1, v1] = faces.uv(s.layout);
    // (Two triangles: bottom-left, bottom-right, top-right; bottom-left, top-right, top-left, as quad() splits.)
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  const steelMesh = new THREE.Mesh(steel.build(), kitSurface({ vertexColors: true }, { roughness: 0.45, metalness: 0.5 })); // (B274: galvanised steel.)
  steelMesh.castShadow = true;
  steelMesh.name = 'lane-sign-poles';
  const geo = board.build();
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const boardMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: faces.texture }));
  boardMesh.castShadow = true;
  boardMesh.name = 'lane-sign-boards';
  for (const m of [steelMesh, boardMesh]) {
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  console.info(`[lane-signs] ${signs.length} lane signs, ${layouts.length} layouts`);
  return { group, spots };
}
