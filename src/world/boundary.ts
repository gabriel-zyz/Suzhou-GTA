import * as THREE from 'three';
import type { WorldData } from './types';
import type { Terrain } from './terrain';
import { SegmentGrid } from './segmentGrid';

/**
 * The edge of the playable town: the moat's centre line. The canal banks
 * already keep people out of the water, so the only ways across are the
 * bridges, which are closed off with barriers where they cross the line.
 */
export class Boundary {
  private readonly grid = new SegmentGrid(32);

  constructor(readonly ring: number[]) {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.grid.add(ring[i * 2], ring[i * 2 + 1], ring[j * 2], ring[j * 2 + 1], 0);
    }
  }

  contains(x: number, y: number): boolean {
    const r = this.ring;
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const yi = r[i + 1], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside;
    }
    return inside;
  }

  /** Where the segment crosses the ring (fraction along it), or -1. */
  crossing(ax: number, ay: number, bx: number, by: number): number {
    let best = -1;
    const rx = bx - ax, ry = by - ay;
    this.grid.forEachNear(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), (i, s) => {
      const sx = s[i + 2] - s[i], sy = s[i + 3] - s[i + 1];
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < 1e-9) return;
      const qx = s[i] - ax, qy = s[i + 1] - ay;
      const t = (qx * sy - qy * sx) / denom, u = (qx * ry - qy * rx) / denom;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (best < 0 || t < best)) best = t;
    });
    return best;
  }

  /** True if the polyline crosses the ring anywhere. */
  crossesLine(pts: number[]): boolean {
    for (let i = 0; i + 3 < pts.length; i += 2) if (this.crossing(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) >= 0) return true;
    return false;
  }

  /** Every place a street (not a viaduct) crosses the ring: point, road direction and width. */
  roadCrossings(world: WorldData, elevated: ReadonlySet<number>): { x: number; y: number; dx: number; dy: number; w: number }[] {
    const out: { x: number; y: number; dx: number; dy: number; w: number }[] = [];
    world.roads.forEach((r, ri) => {
      if (elevated.has(ri)) return;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
        const t = this.crossing(ax, ay, bx, by);
        if (t < 0) continue;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, dx: (bx - ax) / len, dy: (by - ay) / len, w: r.w });
      }
    });
    return out;
  }
}

/** A "road closed" panel for the barriers. */
function closedSignTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f1e8';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#c0231f';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 118);
  g.fillStyle = '#c0231f';
  g.font = '700 58px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('道路封闭', 128, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Red and white water-filled barriers across each road at the edge of town, with a sign in the middle. */
export function buildBarricades(boundary: Boundary, world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'barricades';
  const crossings = boundary.roadCrossings(world, terrain.elevated);
  const BLOCK = 1.25;
  const blocks: { x: number; y: number; z: number; ang: number; red: boolean }[] = [];
  const signs: { x: number; y: number; z: number; ang: number }[] = [];
  for (const c of crossings) {
    const z = terrain.heightAt(c.x, c.y, 2);
    // Across the road: along its normal, from kerb to kerb.
    const nx = -c.dy, ny = c.dx;
    const count = Math.max(2, Math.ceil((c.w + 1.5) / BLOCK));
    const ang = Math.atan2(ny, nx);
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * BLOCK;
      blocks.push({ x: c.x + nx * off, y: c.y + ny * off, z, ang, red: k % 2 === 0 });
    }
    // The sign stands just on the town side, facing inward.
    const inward = boundary.contains(c.x - c.dx * 3, c.y - c.dy * 3) ? -1 : 1;
    signs.push({ x: c.x + c.dx * inward * 1.2, y: c.y + c.dy * inward * 1.2, z, ang: Math.atan2(c.dy * inward, c.dx * inward) });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  if (blocks.length) {
    const geo = new THREE.BoxGeometry(BLOCK - 0.08, 0.85, 0.5).translate(0, 0.425, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), blocks.length);
    const red = new THREE.Color('#c62a22'), white = new THREE.Color('#f2f0ea');
    blocks.forEach((b, i) => {
      // Box length runs along local x; the scene's z is map -y.
      m.compose(p.set(b.x, b.z, -b.y), q.setFromAxisAngle(up, b.ang), s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, b.red ? red : white);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (signs.length) {
    const panel = new THREE.PlaneGeometry(1.8, 0.9).translate(0, 1.55, 0);
    const legs = new THREE.BoxGeometry(0.06, 1.1, 0.06);
    const legL = legs.clone().translate(-0.7, 0.55, -0.02), legR = legs.clone().translate(0.7, 0.55, -0.02);
    const signMesh = new THREE.InstancedMesh(panel, new THREE.MeshStandardMaterial({ map: closedSignTexture(), roughness: 0.8, side: THREE.DoubleSide }), signs.length);
    const legMesh = new THREE.InstancedMesh(mergeTwo(legL, legR), new THREE.MeshStandardMaterial({ color: '#555a5e', roughness: 0.6 }), signs.length);
    signs.forEach((g, i) => {
      // The panel's front (+z local) faces along the road toward the town.
      m.compose(p.set(g.x, g.z, -g.y), q.setFromAxisAngle(up, Math.PI / 2 + g.ang), s);
      signMesh.setMatrixAt(i, m);
      legMesh.setMatrixAt(i, m);
    });
    group.add(signMesh, legMesh);
  }
  console.info(`[boundary] ${crossings.length} road crossings closed`);
  return group;
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.getAttribute('position').array as Float32Array, pb = b.getAttribute('position').array as Float32Array;
  const na = a.getAttribute('normal').array as Float32Array, nb = b.getAttribute('normal').array as Float32Array;
  const ia = a.getIndex()!.array, ib = b.getIndex()!.array;
  const out = new THREE.BufferGeometry();
  const pos = new Float32Array(pa.length + pb.length);
  pos.set(pa);
  pos.set(pb, pa.length);
  const nor = new Float32Array(na.length + nb.length);
  nor.set(na);
  nor.set(nb, na.length);
  const idx: number[] = Array.from(ia);
  for (const v of ib) idx.push(v + pa.length / 3);
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
