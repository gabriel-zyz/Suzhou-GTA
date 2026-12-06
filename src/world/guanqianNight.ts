import * as THREE from 'three';
import type { WorldData } from './types';
import { LAMPS } from './night';

// 观前街's outline lights (ISSUES B225): the 2020 renovation lit the street's buildings with line lights tracing their
// outlines (新闻 2020-06: 景观照明, twelve buildings first). No photograph of them after dark was found, so the look is
// the common one: a warm white line along the top of the street front and down its two corners, on about a dozen of the
// buildings facing the street, chosen by where each stands. Dark by day; lit with the street lamps.

/** At most this many buildings lit; a building's front this long at least (m). */
const MAX_LIT = 12, MIN_FRONT = 6;
/** The line's thickness (m), how far proud of the wall it stands. */
const T = 0.14, PROUD = 0.12;

export function buildGuanqianOutlines(world: WorldData, heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'guanqianOutlines';
  const gq = world.names.indexOf('观前街');
  const roads = world.roads.filter((r) => r.n === gq && gq >= 0);
  if (!roads.length) return group;
  /** Distance from (x, y) to the street's line, and the line's direction there. */
  const along = (x: number, y: number) => {
    let best = { d: Infinity, tx: 1, ty: 0, w: 0, qx: x, qy: y };
    for (const r of roads) {
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
        const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
        if (d < best.d) best = { d, tx: dx / Math.sqrt(l2), ty: dy / Math.sqrt(l2), w: r.w, qx: ax + dx * t, qy: ay + dy * t };
      }
    }
    return best;
  };
  const hash = (x: number, y: number) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
  const fronts: { ax: number; ay: number; bx: number; by: number; h: number; nx: number; ny: number; key: number }[] = [];
  for (const b of world.buildings) {
    // (Not the two whose fronts are drawn over, daoxiang.ts and guanqianTileShop.ts: the line ran through their eaves.)
    if (b.g13 || (b.tr === '观前街:21' && b.tc === 'E5')) continue;
    const p = b.p, n = p.length / 2;
    let front: (typeof fronts)[number] | null = null;
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i], ay = p[2 * i + 1], bx = p[(2 * i + 2) % p.length], by = p[(2 * i + 3) % p.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < MIN_FRONT) continue;
      const s = along((ax + bx) / 2, (ay + by) / 2);
      if (s.d > s.w / 2 + 3 || Math.abs(((bx - ax) * s.tx + (by - ay) * s.ty) / len) < 0.9) continue;
      // Out from the wall: the side of the edge the street is on.
      const mx = (ax + bx) / 2, my = (ay + by) / 2, side = Math.sign((by - ay) * (s.qx - mx) - (bx - ax) * (s.qy - my)) || 1;
      const nx = (side * (by - ay)) / len, ny = (-side * (bx - ax)) / len;
      if (!front || len > Math.hypot(front.bx - front.ax, front.by - front.ay)) front = { ax, ay, bx, by, h: b.h, nx, ny, key: hash((ax + bx) / 2, (ay + by) / 2) };
    }
    if (front) fronts.push(front);
  }
  // Every third front or so, by where it stands, up to the dozen.
  const lit = fronts.filter((f) => f.key < 0.35).sort((a, b) => a.key - b.key).slice(0, MAX_LIT);
  if (!lit.length) return group;
  const parts: THREE.BufferGeometry[] = [];
  const bar = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const g = new THREE.BoxGeometry(T, len, T);
    // Along +y, turned onto the segment (scene: x east, y up, z = -north).
    const from = new THREE.Vector3(x0, z0, -y0), to = new THREE.Vector3(x1, z1, -y1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    g.translate((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
    parts.push(g);
  };
  for (const f of lit) {
    const ox = f.nx * PROUD, oy = f.ny * PROUD;
    const za = heightAt(f.ax, f.ay), zb = heightAt(f.bx, f.by), top = Math.max(za, zb) + f.h - 0.1;
    bar(f.ax + ox, f.ay + oy, top, f.bx + ox, f.by + oy, top);
    bar(f.ax + ox, f.ay + oy, za + 3.2, f.ax + ox, f.ay + oy, top);
    bar(f.bx + ox, f.by + oy, zb + 3.2, f.bx + ox, f.by + oy, top);
  }
  const geo = mergeAll(parts);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0') });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLamps = LAMPS;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLamps;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uLamps < 0.05) discard;\n  gl_FragColor.rgb *= 3.0 * uLamps;');
  };
  mat.customProgramCacheKey = () => 'guanqian-outline';
  group.add(new THREE.Mesh(geo, mat));
  console.info(`[guanqian] outline lights on ${lit.length} of ${fronts.length} fronts`);
  return group;
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.computeBoundingSphere();
  return out;
}
