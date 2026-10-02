import * as THREE from 'three';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import type { Terrain } from './terrain';
import type { WorldData } from './types';

// The covered walkways (廊) along 人民桥, on footways marked `cv`: oxblood
// pillars on stone bases, beams along and across, a double-pitched roof of
// small grey tiles under a dark ridge, a 美人靠 bench along the outer side,
// and every few bays a pavilion standing taller over the walkway, its hipped
// roof's corners swept up.

const COLUMN = new THREE.Color('#8b2f24');
const BEAM = new THREE.Color('#6b2620');
const CEILING = new THREE.Color('#4f2a20');
const BENCH = new THREE.Color('#7a3424');
const STONE = new THREE.Color('#a7a297');
const TILE = new THREE.Color('#ffffff');
const RIDGE = new THREE.Color('#2e3135');
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ROOF_BAY = FACADE_LAYOUT[Facade.Roof].bay;

/** Pillar spacing along the walkway, pillars' inset from its edges, eave height and roof rise (m). */
const BAY = 3.2;
const INSET = 0.3;
const EAVE = 2.75;
const RISE = 0.95;
const OVERHANG = 0.55;
/** A pavilion every so many bays, two bays long. */
const PAVILION_EVERY = 6;
/** Walkway kept clear of roof this far from each end of the footway (it reaches onto the banks). */
const END_MARGIN = 2.5;

/** A station along the walkway: centre, unit tangent, floor height. */
interface Station { x: number; y: number; tx: number; ty: number; h: number }

/** Map point at `along` the tangent, `lat` to its left, height v above the station's floor. */
const at = (s: Station, along: number, lat: number, v: number) => v3(s.x + s.tx * along - s.ty * lat, s.y + s.ty * along + s.tx * lat, s.h + v);

/** A box between two stations (or about one), `lat0..lat1` across, `v0..v1` up: four sides and the top. */
function bar(b: MeshBuilder, a: Station, c: Station, lat0: number, lat1: number, v0: number, v1: number, color: THREE.Color, da = 0, dc = 0): void {
  const p = (s: Station, d: number, l: number, v: number) => at(s, d, l, v);
  const left = v3(-a.ty, a.tx), right = v3(a.ty, -a.tx);
  b.quad(p(a, da, lat1, v0), p(c, dc, lat1, v0), p(c, dc, lat1, v1), p(a, da, lat1, v1), color, left);
  b.quad(p(a, da, lat0, v0), p(c, dc, lat0, v0), p(c, dc, lat0, v1), p(a, da, lat0, v1), color, right);
  b.quad(p(a, da, lat0, v1), p(c, dc, lat0, v1), p(c, dc, lat1, v1), p(a, da, lat1, v1), color, UP);
  b.quad(p(a, da, lat0, v0), p(c, dc, lat0, v0), p(c, dc, lat1, v0), p(a, da, lat1, v0), color, DOWN);
  const back = v3(-a.tx, -a.ty), front = v3(c.tx, c.ty);
  b.quad(p(a, da, lat0, v0), p(a, da, lat1, v0), p(a, da, lat1, v1), p(a, da, lat0, v1), color, back);
  b.quad(p(c, dc, lat0, v0), p(c, dc, lat1, v0), p(c, dc, lat1, v1), p(c, dc, lat0, v1), color, front);
}

/** A square post centred on the station, `lat` to the left, `half` its half size, v0..v1 high. */
function post(b: MeshBuilder, s: Station, lat: number, half: number, v0: number, v1: number, color: THREE.Color): void {
  bar(b, s, s, lat - half, lat + half, v0, v1, color, -half, half);
}

const roofSurface = (u0: number, u1: number, slant: number, seed: number): Surface => ({
  kind: Facade.Roof, seed, uv: [[u0 / ROOF_BAY, 0], [u1 / ROOF_BAY, 0], [u1 / ROOF_BAY, slant], [u0 / ROOF_BAY, slant]],
});

/** The walkway roof from station a to c: two tiled slopes, the dark boarded ceiling under them, the ridge. */
function roofBay(b: MeshBuilder, a: Station, c: Station, half: number, u: number, len: number, seed: number): void {
  const out = half + OVERHANG, eave = EAVE - 0.08, ridge = EAVE + RISE;
  const slant = Math.hypot(out, RISE);
  for (const s of [1, -1]) {
    const facing = v3(-a.ty * s, a.tx * s).add(UP);
    b.quad(at(a, 0, s * out, eave), at(c, 0, s * out, eave), at(c, 0, 0, ridge), at(a, 0, 0, ridge), TILE, facing, roofSurface(u, u + len, slant, seed));
    b.quad(at(a, 0, s * out, eave - 0.06), at(c, 0, s * out, eave - 0.06), at(c, 0, 0, ridge - 0.12), at(a, 0, 0, ridge - 0.12), CEILING, DOWN);
  }
  bar(b, a, c, -0.1, 0.1, ridge - 0.04, ridge + 0.16, RIDGE);
}

/** A hipped pavilion roof over [a, c], swept up at the corners: half depth across, eave height and rise. */
function pavilionRoof(b: MeshBuilder, a: Station, c: Station, len: number, hd: number, eave: number, rise: number): void {
  const mid: Station = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, tx: a.tx, ty: a.ty, h: Math.max(a.h, c.h) };
  const hl = len / 2 + 0.9, top = eave + rise, r = Math.max(0.3, hl - hd * 0.75);
  const slant = Math.hypot(hd, rise);
  for (const s of [1, -1]) {
    // Long slopes, and the hipped ends.
    b.quad(at(mid, -hl, s * hd, eave), at(mid, hl, s * hd, eave), at(mid, r, 0, top), at(mid, -r, 0, top), TILE, v3(-mid.ty * s, mid.tx * s).add(UP),
      roofSurface(-hl, hl, slant, 6));
    b.tri(at(mid, s * hl, -hd, eave), at(mid, s * hl, hd, eave), at(mid, s * r, 0, top), TILE, v3(mid.tx * s, mid.ty * s).add(UP),
      { kind: Facade.Roof, seed: 6, uv: [[-hd / ROOF_BAY, 0], [hd / ROOF_BAY, 0], [0, slant]] });
    b.quad(at(mid, -hl, s * hd, eave - 0.07), at(mid, hl, s * hd, eave - 0.07), at(mid, r, 0, top - 0.15), at(mid, -r, 0, top - 0.15), CEILING, DOWN);
    // Swept-up corners (飞檐) and the hip ridges' ends.
    for (const t of [1, -1]) b.tri(at(mid, s * hl, t * hd, eave), at(mid, s * (hl + 0.55), t * (hd + 0.45), eave + 0.55), at(mid, s * (hl - 0.7), t * hd, eave + 0.04), RIDGE, UP);
  }
  bar(b, { ...mid }, { ...mid }, -0.11, 0.11, top - 0.05, top + 0.2, RIDGE, -r - 0.1, r + 0.1);
  for (const s of [1, -1]) b.tri(at(mid, s * r, 0, top + 0.1), at(mid, s * (r + 0.3), 0, top + 0.5), at(mid, s * (r - 0.3), 0, top + 0.2), RIDGE, v3(-mid.ty, mid.tx));
}

/** Builds the covered walkways into the chunk meshes; their floors follow the terrain (the bridge slabs). */
export function addCorridors(world: WorldData, terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder): number {
  let count = 0;
  for (const r of world.roads) {
    if (!r.cv || r.p.length < 4) continue;
    const pts: number[][] = [];
    for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const station = (s: number): Station => {
      let i = 0;
      while (i < pts.length - 2 && cum[i + 1] < s) i++;
      const l = cum[i + 1] - cum[i] || 1, f = (s - cum[i]) / l;
      const tx = (pts[i + 1][0] - pts[i][0]) / l, ty = (pts[i + 1][1] - pts[i][1]) / l;
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
      return { x, y, tx, ty, h: terrain.heightAt(x, y, 1) };
    };
    const length = total - 2 * END_MARGIN;
    const bays = Math.max(1, Math.round(length / BAY));
    const step = length / bays;
    const st = Array.from({ length: bays + 1 }, (_, k) => station(END_MARGIN + k * step));
    const half = r.w / 2 - INSET;
    const pavilion = (k: number) => bays >= PAVILION_EVERY && k % PAVILION_EVERY === Math.floor(PAVILION_EVERY / 2) && k + 2 <= bays;
    for (let k = 0; k <= bays; k++) {
      const s = st[k], b = chunkAt(s.x, s.y);
      // Pillars on stone bases, and the beam across them.
      for (const lat of [half, -half]) {
        post(b, s, lat, 0.2, -0.05, 0.16, STONE);
        post(b, s, lat, 0.13, 0.16, EAVE, COLUMN);
      }
      bar(b, s, s, -half - 0.1, half + 0.1, EAVE - 0.3, EAVE - 0.06, BEAM, -0.09, 0.09);
      if (k === bays) break;
      const c = st[k + 1];
      // Beams along both sides, and the bench with its leaning back (美人靠) on the outer (right) side.
      for (const lat of [half, -half]) bar(b, s, c, lat - 0.09, lat + 0.09, EAVE - 0.3, EAVE - 0.06, BEAM, 0.13, -0.13);
      bar(b, s, c, -half, -half + 0.42, 0.42, 0.5, BENCH, 0.13, -0.13);
      bar(b, s, c, -half - 0.05, -half + 0.05, 0.5, 0.95, BENCH, 0.13, -0.13);
      bar(b, s, c, -half, -half + 0.06, 0.05, 0.42, BENCH, 0.13, -0.13);
      // The roof, but where a pavilion stands taller.
      const inPavilion = (pavilion(k) || (k > 0 && pavilion(k - 1)));
      if (!inPavilion) roofBay(b, s, c, half, k * step, step, 4 + (count % 3));
    }
    for (let k = 0; k + 2 <= bays; k++) {
      if (!pavilion(k)) continue;
      const a = st[k], c = st[k + 2], b = chunkAt(a.x, a.y);
      // Pillars carried up, a band of beams, and the hipped roof over it all.
      const top = EAVE + 0.75;
      for (const s of [a, st[k + 1], c]) for (const lat of [half, -half]) post(b, s, lat, 0.14, EAVE - 0.1, top, COLUMN);
      for (const lat of [half, -half]) bar(b, a, c, lat - 0.1, lat + 0.1, top - 0.32, top - 0.05, BEAM);
      for (const s of [a, c]) bar(b, s, s, -half - 0.1, half + 0.1, top - 0.32, top - 0.05, BEAM, -0.1, 0.1);
      pavilionRoof(b, a, c, 2 * step, half + 0.95, top, 1.5);
    }
    count++;
  }
  return count;
}
