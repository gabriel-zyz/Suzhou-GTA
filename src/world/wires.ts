import * as THREE from 'three';
import { BuildingStyle, RoadStandard, type WorldData } from './types';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { v3 } from './meshBuilder';

// The wires strung any old how along the lanes (乱拉的电线, docs/art-style.html「街头和破旧」, ISSUES B50), as the
// panoramas have them (长春巷 2017, 体育场路 2019): bundles of black cable slung across the lane from house to house
// under the eaves, sagging; along the walls a few cables hooked up every few metres, drooping between the hooks;
// here and there one dropping down the wall to a meter box, or a spare length coiled on a nail.
//
// The cables are lines as thick as a real cable (1.8 cm, three.js's fat lines in world units), in tiles of 100 m
// so the far ones are culled; the meter boxes are a small mesh. Nothing collides: the lowest cable hangs 2.5 m up and more.

const TILE = 100;
/** How far from a lane's centre line to look for a wall to hang from, past its half width (over a yard wall to the house behind). */
const REACH = 8;
/** The chance a stop along the lane has cables across it, by kind of lane (the renovated old lanes have fewer). */
const SPAN_CHANCE = { [RoadStandard.Lane]: 0.55, [RoadStandard.OldLane]: 0.25 } as Record<number, number>;
const CABLE = new THREE.Color('#161616');
const BOXES = ['#d9d6c8', '#a3a5a1', '#c9c2ad'].map((c) => new THREE.Color(c));

interface Edge { ax: number; ay: number; bx: number; by: number; h: number }
interface Hit { x: number; y: number; e: Edge; t: number; nx: number; ny: number }

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildWires(world: WorldData): THREE.Group | null {
  // House walls to hang from, by 10 m cell: walls of houses at least a storey high (not gardens, temples, museums, pagodas).
  const cells = new Map<string, Edge[]>();
  const key = (cx: number, cy: number) => `${cx},${cy}`;
  const skip: number[] = [BuildingStyle.Temple, BuildingStyle.Garden, BuildingStyle.Museum, BuildingStyle.Pagoda, BuildingStyle.Pavilion, BuildingStyle.Civic];
  for (const b of world.buildings) {
    if (skip.includes(b.s) || b.h < 3.4) continue;
    const n = b.p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const e = { ax: b.p[i * 2], ay: b.p[i * 2 + 1], bx: b.p[j * 2], by: b.p[j * 2 + 1], h: b.h };
      for (let cx = Math.floor(Math.min(e.ax, e.bx) / 10); cx <= Math.floor(Math.max(e.ax, e.bx) / 10); cx++) {
        for (let cy = Math.floor(Math.min(e.ay, e.by) / 10); cy <= Math.floor(Math.max(e.ay, e.by) / 10); cy++) {
          const k = key(cx, cy);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k)!.push(e);
        }
      }
    }
  }
  /** The first house wall a ray from (x, y) along (dx, dy) meets within `max` metres. */
  const cast = (x: number, y: number, dx: number, dy: number, max: number): Hit | null => {
    let best: Hit | null = null, bd = max;
    const seen = new Set<Edge>();
    for (let s = 0; s <= max + 5; s += 5) {
      const k = key(Math.floor((x + dx * s) / 10), Math.floor((y + dy * s) / 10));
      for (const e of cells.get(k) ?? []) {
        if (seen.has(e)) continue;
        seen.add(e);
        const ex = e.bx - e.ax, ey = e.by - e.ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-6) continue;
        const d = ((e.ax - x) * ey - (e.ay - y) * ex) / den, t = ((e.ax - x) * dy - (e.ay - y) * dx) / den;
        if (d <= 0.2 || d >= bd || t < 0 || t > 1) continue;
        bd = d;
        const len = Math.hypot(ex, ey) || 1;
        // The face toward the lane: the edge's normal pointing back along the ray.
        let nx = ey / len, ny = -ex / len;
        if (nx * dx + ny * dy > 0) { nx = -nx; ny = -ny; }
        best = { x: x + dx * d, y: y + dy * d, e, t: t * len, nx, ny };
      }
    }
    return best;
  };

  const tiles = new Map<string, number[]>();
  const line = (pts: THREE.Vector3[]) => {
    const k = `${Math.floor(pts[0].x / TILE)},${Math.floor(pts[0].z / TILE)}`;
    if (!tiles.has(k)) tiles.set(k, []);
    const arr = tiles.get(k)!;
    for (let i = 0; i + 1 < pts.length; i++) arr.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  };
  /** A cable from a to b (map x, y, height), hanging `sag` metres at the middle. */
  const hang = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, steps = 10) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push(v3(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t - 4 * sag * t * (1 - t)));
    }
    line(pts);
  };
  const boxPos: number[] = [], boxNor: number[] = [], boxCol: number[] = [], boxIdx: number[] = [];
  /** A meter box on the wall: w wide, h tall, d deep, its back on the wall at (x, y), facing (nx, ny). */
  const box = (x: number, y: number, z: number, nx: number, ny: number, w: number, h: number, d: number, c: THREE.Color) => {
    const ux = -ny, uy = nx;
    const corner = (s: number, f: number, k: number) => v3(x + ux * s * w / 2 + nx * f * d, y + uy * s * w / 2 + ny * f * d, z + k * h);
    const faces: [THREE.Vector3[], THREE.Vector3][] = [
      [[corner(-1, 1, 0), corner(1, 1, 0), corner(1, 1, 1), corner(-1, 1, 1)], v3(nx, ny)],
      [[corner(1, 0, 0), corner(1, 1, 0), corner(1, 1, 1), corner(1, 0, 1)], v3(ux, uy)],
      [[corner(-1, 1, 0), corner(-1, 0, 0), corner(-1, 0, 1), corner(-1, 1, 1)], v3(-ux, -uy)],
      [[corner(-1, 0, 1), corner(-1, 1, 1), corner(1, 1, 1), corner(1, 0, 1)], new THREE.Vector3(0, 1, 0)],
      [[corner(-1, 1, 0), corner(-1, 0, 0), corner(1, 0, 0), corner(1, 1, 0)], new THREE.Vector3(0, -1, 0)],
    ];
    for (const [q, n] of faces) {
      const base = boxPos.length / 3;
      for (const p of q) { boxPos.push(p.x, p.y, p.z); boxNor.push(n.x, n.y, n.z); boxCol.push(c.r, c.g, c.b); }
      boxIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };

  const rnd = mulberry(5150);
  let spans = 0, runs = 0, drops = 0, coils = 0;
  /** Cables along a wall from where a span lands: hooked every 2.5-4 m, drooping between; maybe a drop to a meter box. */
  const alongWall = (hit: Hit, z: number, count: number) => {
    const e = hit.e, len = Math.hypot(e.bx - e.ax, e.by - e.ay), ux = (e.bx - e.ax) / len, uy = (e.by - e.ay) / len;
    const t0 = Math.max(0.3, hit.t - 2 - rnd() * 7), t1 = Math.min(len - 0.3, hit.t + 2 + rnd() * 7);
    if (t1 - t0 < 1.5) return;
    const off = 0.05;
    const P = (t: number) => [e.ax + ux * t + hit.nx * off, e.ay + uy * t + hit.ny * off] as const;
    for (let k = 0; k < count; k++) {
      const zk = z - k * 0.035 - rnd() * 0.02;
      let t = t0;
      while (t < t1 - 0.2) {
        const next = Math.min(t1, t + 2.5 + rnd() * 1.5);
        const [ax, ay] = P(t), [bx, by] = P(next);
        hang(ax, ay, zk, bx, by, zk + (rnd() - 0.5) * 0.04, 0.06 + rnd() * 0.2, 6);
        t = next;
      }
    }
    runs++;
    // A drop down the wall to a meter box.
    if (rnd() < 0.3) {
      const t = t0 + rnd() * (t1 - t0), [x, y] = P(t), zb = 1.9 + rnd() * 0.4;
      line([v3(x, y, z), v3(x, y, zb + 0.42)]);
      box(x - hit.nx * off, y - hit.ny * off, zb, hit.nx, hit.ny, 0.3, 0.42, 0.12, BOXES[Math.floor(rnd() * BOXES.length)]);
      drops++;
    }
    // A spare length coiled on a nail (体育场路 2019).
    if (rnd() < 0.08) {
      const t = rnd() < 0.5 ? t0 : t1, [x, y] = P(t), r = 0.18 + rnd() * 0.12, cx = x + hit.nx * 0.03, cy = y + hit.ny * 0.03;
      const ux2 = -hit.ny, uy2 = hit.nx;
      for (let turn = 0; turn < 3; turn++) {
        const pts: THREE.Vector3[] = [];
        const rr = r + turn * 0.015;
        for (let i = 0; i <= 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          pts.push(v3(cx + ux2 * Math.sin(a) * rr * 0.9, cy + uy2 * Math.sin(a) * rr * 0.9, z - rr + Math.cos(a) * rr));
        }
        line(pts);
      }
      coils++;
    }
  };

  for (const r of world.roads) {
    const chance = r.s != null ? SPAN_CHANCE[r.s] : undefined;
    if (!chance || r.b) continue;
    const half = r.w / 2;
    // Walk the lane, stopping every 6-13 m.
    let next = 3 + rnd() * 6;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux;
      for (; next < L; next += 6 + rnd() * 7) {
        const t = next, x = ax + ux * t, y = ay + uy * t;
        const left = cast(x, y, nx, ny, half + REACH), right = cast(x, y, -nx, -ny, half + REACH);
        if (!left || !right || rnd() >= chance) continue;
        // Under the eaves of the lower house, 2.9-4.3 m up; never lower than 2.7 m.
        const top = Math.min(left.e.h, right.e.h) - 0.35;
        const za = Math.max(2.7, Math.min(top, 2.9 + rnd() * 1.4)), zb = Math.max(2.7, Math.min(top, za + (rnd() - 0.5) * 0.8));
        const n = 1 + Math.floor(rnd() * rnd() * 6);
        const span = Math.hypot(left.x - right.x, left.y - right.y);
        for (let k = 0; k < n; k++) {
          const s = (k - (n - 1) / 2) * 0.06 + (rnd() - 0.5) * 0.08;
          const sag = Math.min(za, zb) - 2.5 > 0 ? Math.min(Math.min(za, zb) - 2.5, 0.12 + rnd() * 0.35 + 0.03 * span) : 0;
          hang(left.x + ux * s + left.nx * 0.05, left.y + uy * s + left.ny * 0.05, za + (rnd() - 0.5) * 0.1,
            right.x + ux * s + right.nx * 0.05, right.y + uy * s + right.ny * 0.05, zb + (rnd() - 0.5) * 0.1, sag);
        }
        spans++;
        // Where the span lands, some of it runs on along the wall.
        if (rnd() < 0.5) alongWall(left, za, 1 + Math.floor(rnd() * 4));
        if (rnd() < 0.5) alongWall(right, zb, 1 + Math.floor(rnd() * 4));
      }
      next -= L;
    }
  }
  if (!tiles.size) return null;

  const group = new THREE.Group();
  group.name = 'wires';
  const material = new LineMaterial({ color: CABLE, linewidth: 0.018, worldUnits: true });
  const resize = () => material.resolution.set(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  for (const arr of tiles.values()) {
    const g = new LineSegmentsGeometry().setPositions(arr);
    g.computeBoundingSphere();
    group.add(new LineSegments2(g, material));
  }
  if (boxIdx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(boxPos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(boxNor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(boxCol, 3));
    g.setIndex(boxIdx);
    g.computeBoundingSphere();
    group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }
  group.userData.counts = { spans, runs, drops, coils };
  console.info(`[wires] ${spans} spans across the lanes, ${runs} runs along the walls, ${drops} meter boxes, ${coils} coils`);
  return group;
}
