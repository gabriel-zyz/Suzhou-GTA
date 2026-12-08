import * as THREE from 'three';
import type { WorldData } from './types';
import { TREE_STRIDE, TreeKind } from './types';
import type { Terrain } from './terrain';
import { Batch } from './pingjiang';
import { hedgeRun } from './realGreens';

// 玄妙观 (一级地标; ISSUES B243, landmarks.md「一级清单：玄妙观」): what stands in the court between 山门 and 三清殿, drawn
// for it alone. All in 山门's frame (world.templeHalls, angle 0.132): u along 观前街 eastward, v north into the court;
// 三清殿 sits on the same line (u ≈ −1.6), its terrace's front at v ≈ 61.7. Photos: Commons 2013–2017 (sq_commons_03 _08
// _10 _14–_17). The court's trees and paving: scripts/gen/guanqian.mjs and pavedStreets.ts (XUANMIAO_COURT).
// - 第 5 项: a small hexagonal pavilion with double eaves on the axis before the terrace, dark grey tiles, red-brown posts,
//   glazed below, a bronze burner inside (_14 _15 _16).
// - 第 6 项: a stone lantern either side of it, an iron burner before the terrace (_15 _16 _05).
// - 第 7 项: the 文保 stele on its plinth south-east of the terrace, an info board beside it (_16 _17).
// - 第 8 项: a low hedge along the terrace's foot (_14 _15 _16).
// - 第 9 项: two dark timber kiosks at the court's edges, pitched roofs, one window (_03 _14).
// - 第 4 项: low stone rings round the big trees' feet, to sit on (_03 _08); the sitters: guanqianSitters.ts addSeats.

/** 山门's centre and angle, if the data has no temple hall there. */
const GATE: [number, number, number] = [85.6, 113, 0.132];
const AXIS = -1.6, TERRACE = 61.7;
const TILE = '#3b3d3e', TILE_UNDER = '#5a4636', POST = '#6b2c22', STONE = '#a29d92', STONE_DARK = '#87827a', BRONZE = '#4a3a2a', IRON = '#2f2c29';
const WALL_Y = '#d6a64e', TIMBER = '#3a2b20', TIMBER_DARK = '#2b2018', SKIRT = '#d9a441', GILT = '#b08d3c', FRAME = '#7a3424', HEDGE = '#34492a', HEDGE_TOP = '#4b6a30', HEDGE_FOOT = '#26341e';
/** The ring seat round a big tree: its radius, height and width. */
const RING = { r: 1.55, top: 0.45, w: 0.32 };

export interface XuanmiaoCourt {
  group: THREE.Group;
  /** Where a sitter can sit on the tree rings: map point, facing away from the tree, the seat's map height, its length. */
  seats: { x: number; y: number; face: number; z: number; len: number }[];
}

export function buildXuanmiaoCourt(world: WorldData, terrain: Terrain): XuanmiaoCourt {
  const group = new THREE.Group();
  group.name = 'xuanmiaoCourt';
  const colliders: number[] = [];
  group.userData.colliders = colliders;
  const seats: XuanmiaoCourt['seats'] = [];
  const g = world.templeHalls ?? [];
  let [ox, oy, a] = GATE;
  for (let i = 0; i + 5 < g.length; i += 6) if (Math.hypot(g[i] - GATE[0], g[i + 1] - GATE[1]) < 3) [ox, oy, a] = [g[i], g[i + 1], g[i + 2]];
  const ux = Math.cos(a), uy = Math.sin(a);
  const M = (u: number, v: number): [number, number] => [ox + ux * u - uy * v, oy + uy * u + ux * v];
  const batch = new Batch();
  // Each piece stands on the ground at its own middle.
  const at = (u0: number, v0: number) => {
    const [x0, y0] = M(u0, v0), g0 = terrain.heightAt(x0, y0);
    return (u: number, v: number, z: number) => { const [x, y] = M(u0 + u, v0 + v); return [x, y, g0 + z]; };
  };
  const solid = (u0: number, v0: number, pts: [number, number][], top: number, open: number[] = []) => {
    for (let k = 0; k < pts.length; k++) {
      if (open.includes(k)) continue;
      const [p, q] = [pts[k], pts[(k + 1) % pts.length]], [x0, y0] = M(u0 + p[0], v0 + p[1]), [x1, y1] = M(u0 + q[0], v0 + q[1]);
      colliders.push(x0, y0, x1, y1, top);
    }
  };
  const Pa0 = at(0, 0);
  const court = (x: number, y: number) => { const dx = x - ox, dy = y - oy, u = dx * ux + dy * uy, v = -dx * uy + dy * ux; return [u, v]; };
  const ring = (r: number, n: number, rot = 0) => Array.from({ length: n }, (_, k): [number, number] => [Math.cos(rot + (k / n) * Math.PI * 2) * r, Math.sin(rot + (k / n) * Math.PI * 2) * r]);
  /** A prism on a polygon (plan points round), from z0 to z1, sides and top. */
  const prism = (c: string, P: (u: number, v: number, z: number) => number[], pts: [number, number][], z0: number, z1: number, top = true) => {
    for (let k = 0; k < pts.length; k++) {
      const [p, q] = [pts[k], pts[(k + 1) % pts.length]];
      batch.quad(c, P(p[0], p[1], z0), P(q[0], q[1], z0), P(q[0], q[1], z1), P(p[0], p[1], z1));
    }
    if (top) for (let k = 1; k + 1 < pts.length; k++) batch.quad(c, P(pts[0][0], pts[0][1], z1), P(pts[k][0], pts[k][1], z1), P(pts[k + 1][0], pts[k + 1][1], z1), P(pts[k + 1][0], pts[k + 1][1], z1));
  };
  /** A sloped roof ring from an outer polygon at z0 to an inner one at z1, tiles above, timber under. */
  const roof = (P: (u: number, v: number, z: number) => number[], outer: [number, number][], inner: [number, number][], z0: number, z1: number, curl = 0) => {
    for (let k = 0; k < outer.length; k++) {
      const j = (k + 1) % outer.length;
      batch.quad(TILE, P(outer[k][0], outer[k][1], z0), P(outer[j][0], outer[j][1], z0), P(inner[j][0], inner[j][1], z1), P(inner[k][0], inner[k][1], z1));
      batch.quad(TILE_UNDER, P(outer[k][0], outer[k][1], z0 - 0.08), P(inner[k][0], inner[k][1], z1 - 0.08), P(inner[j][0], inner[j][1], z1 - 0.08), P(outer[j][0], outer[j][1], z0 - 0.08));
      // (The eave's edge, and the corner turned up a little at each hip, as a Suzhou pavilion's are.)
      batch.quad(TILE, P(outer[k][0], outer[k][1], z0 - 0.08), P(outer[j][0], outer[j][1], z0 - 0.08), P(outer[j][0], outer[j][1], z0), P(outer[k][0], outer[k][1], z0));
      const [cx, cy] = outer[k], l = Math.hypot(cx, cy);
      batch.quad(TILE, P(cx * 0.94, cy * 0.94, z0 + 0.02), P(cx * 1.06, cy * 1.06, z0 + 0.22), P(cx * 1.06 - cy / l * 0.08, cy * 1.06 + cx / l * 0.08, z0 + 0.22), P(cx * 0.94 - cy / l * 0.08, cy * 0.94 + cx / l * 0.08, z0 + 0.02));
      // (A Suzhou hip's 戗角: the ridge sweeps up and out past the eave at each corner, a slim horn: _15 _16; B243 judge C.)
      if (curl > 0) {
        const ox = cx / l, oy = cy / l, sx = -oy * 0.07, sy = ox * 0.07, r0 = l * 0.78, r1 = l + curl * 0.9;
        const pts = [[r0, z0 + (z1 - z0) * 0.25], [l, z0 + 0.12], [r1, z0 + curl]];
        for (let k = 0; k + 1 < pts.length; k++) {
          const [ra, za] = pts[k], [rb, zb] = pts[k + 1];
          batch.quad(TILE, P(ox * ra - sx, oy * ra - sy, za), P(ox * rb - sx, oy * rb - sy, zb), P(ox * rb + sx, oy * rb + sy, zb), P(ox * ra + sx, oy * ra + sy, za));
          batch.quad(TILE, P(ox * ra, oy * ra, za + 0.1), P(ox * rb, oy * rb, zb + 0.1), P(ox * rb + sx, oy * rb + sy, zb), P(ox * ra + sx, oy * ra + sy, za));
          batch.quad(TILE, P(ox * ra - sx, oy * ra - sy, za), P(ox * rb - sx, oy * rb - sy, zb), P(ox * rb, oy * rb, zb + 0.1), P(ox * ra, oy * ra, za + 0.1));
        }
      }
    }
  };
  const glass = new THREE.MeshLambertMaterial({ color: new THREE.Color('#6f8486'), transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });

  // 第 5 项: the burner pavilion, on the axis some 8 m short of the terrace (_14 _15 _16).
  {
    const pu = AXIS, pv = TERRACE - 7.5, P = at(pu, pv), R = 2.3, rot = 0;
    prism(STONE, P, ring(R + 0.45, 6, rot), -0.2, 0.12);
    const posts = ring(R, 6, rot);
    for (const [cu, cv] of posts) prism(POST, P, ring(0.14, 4, Math.PI / 4).map(([x, y]) => [cu + x, cv + y] as [number, number]), 0.12, 2.75);
    // Glazed below between the posts, a timber sill and head rail; the south face left open, the door.
    for (let k = 0; k < 6; k++) {
      const [p, q] = [posts[k], posts[(k + 1) % 6]], mid = Math.atan2((p[1] + q[1]) / 2, (p[0] + q[0]) / 2);
      if (Math.abs(mid + Math.PI / 2) < 0.3) continue;
      // (A yellow skirt panel below, glass above: _16; B243 judges.)
      batch.quad(SKIRT, P(p[0], p[1], 0.12), P(q[0], q[1], 0.12), P(q[0], q[1], 0.85), P(p[0], p[1], 0.85));
      batch.quad(POST, P(p[0], p[1], 0.85), P(q[0], q[1], 0.85), P(q[0], q[1], 0.93), P(p[0], p[1], 0.93));
      batch.panel(glass, P(p[0], p[1], 0.93), P(q[0], q[1], 0.93), P(q[0], q[1], 1.9), P(p[0], p[1], 1.9));
      batch.quad(POST, P(p[0], p[1], 1.9), P(q[0], q[1], 1.9), P(q[0], q[1], 2.02), P(p[0], p[1], 2.02));
    }
    for (let k = 0; k < 6; k++) {
      const [p, q] = [posts[k], posts[(k + 1) % 6]];
      batch.quad(POST, P(p[0], p[1], 2.5), P(q[0], q[1], 2.5), P(q[0], q[1], 2.75), P(p[0], p[1], 2.75));
    }
    roof(P, ring(R + 1.05, 6, rot), ring(R * 0.62, 6, rot), 2.75, 3.45, 0.55);
    prism(POST, P, ring(R * 0.62, 6, rot), 3.3, 3.95, false);
    roof(P, ring(R + 0.55, 6, rot), ring(0.12, 6, rot), 3.95, 5.15, 0.5);
    // (A tall pointed 宝顶: a drum, a gourd, a spike; _16. B243 judge C: the old short cap read as a kiosk's.)
    prism(TILE, P, ring(0.2, 6), 5.05, 5.3);
    prism(BRONZE, P, ring(0.13, 8), 5.3, 5.5);
    prism(BRONZE, P, ring(0.22, 8), 5.5, 5.78);
    prism(BRONZE, P, ring(0.14, 8), 5.78, 5.95);
    prism(BRONZE, P, ring(0.17, 8), 5.95, 6.15);
    prism(BRONZE, P, ring(0.04, 6), 6.15, 6.6);
    // The burner inside: a round bronze body on three feet, a lid, its handles.
    prism(BRONZE, P, ring(0.62, 10), 0.55, 1.15);
    prism(BRONZE, P, ring(0.5, 10), 1.15, 1.32);
    prism(BRONZE, P, ring(0.3, 8), 1.32, 1.7);
    for (const [fu, fv] of ring(0.45, 3)) prism(BRONZE, P, ring(0.07, 4).map(([x, y]) => [fu + x, fv + y] as [number, number]), 0.12, 0.6);
    for (const s of [-1, 1]) prism(BRONZE, P, [[s * 0.6, -0.05], [s * 0.78, -0.05], [s * 0.78, 0.05], [s * 0.6, 0.05]], 1.05, 1.4);
    // (Walls on five faces; the south one, k = 4, is the way in.)
    solid(pu, pv, ring(R + 0.2, 6, rot), 2.75, [4]);
    solid(pu, pv, ring(0.7, 8), 1.7);
  }

  // 第 6 项: a stone lantern (石灯幢) either side, tiered plinths and a small cap with a knob; an iron burner before the terrace.
  for (const s of [-1, 1]) {
    const lu = AXIS + s * 5.2, lv = TERRACE - 7.5, P = at(lu, lv);
    prism(STONE_DARK, P, ring(0.55, 8, Math.PI / 8), 0, 0.3);
    prism(STONE, P, ring(0.42, 8, Math.PI / 8), 0.3, 0.6);
    prism(STONE, P, ring(0.17, 8, Math.PI / 8), 0.6, 1.5);
    prism(STONE_DARK, P, ring(0.36, 8, Math.PI / 8), 1.5, 1.62);
    prism(STONE, P, ring(0.28, 6, Math.PI / 6), 1.62, 2.1);
    batch.quad('#2a2622', P(-0.16, -0.29, 1.7), P(0.16, -0.29, 1.7), P(0.16, -0.29, 2.0), P(-0.16, -0.29, 2.0));
    prism(STONE_DARK, P, ring(0.48, 6, Math.PI / 6), 2.1, 2.22);
    roof(P, ring(0.48, 6, Math.PI / 6), ring(0.06, 6, Math.PI / 6), 2.22, 2.55);
    prism(STONE, P, ring(0.08, 6), 2.5, 2.75);
    solid(lu, lv, ring(0.55, 8, Math.PI / 8), 2.6);
  }
  {
    const bu = AXIS, bv = TERRACE - 2.3, P = at(bu, bv);
    // (A tall black 鼎 with gilt bands, as tall as a man and more: _15 _16; B243 judge B, the old one was a small pot.)
    prism(STONE_DARK, P, ring(0.95, 4, Math.PI / 4), 0, 0.25);
    for (const [fu, fv] of ring(0.5, 3)) prism(IRON, P, ring(0.09, 6).map(([x, y]) => [fu + x, fv + y] as [number, number]), 0.25, 0.75);
    prism(IRON, P, ring(0.7, 12), 0.7, 1.35);
    prism(GILT, P, ring(0.73, 12), 1.35, 1.43);
    prism(IRON, P, ring(0.55, 12), 1.43, 1.6);
    prism(IRON, P, ring(0.42, 8), 1.6, 2.0);
    roof(P, ring(0.62, 6), ring(0.1, 6), 2.0, 2.4);
    prism(GILT, P, ring(0.08, 6), 2.35, 2.65);
    for (const s of [-1, 1]) prism(GILT, P, [[s * 0.7, -0.05], [s * 0.9, -0.05], [s * 0.9, 0.05], [s * 0.7, 0.05]], 1.15, 1.6);
    solid(bu, bv, ring(0.95, 4, Math.PI / 4), 2.0);
  }

  // 第 7 项: the 文保 stele on a plinth south-east of the terrace, an info board beside it.
  {
    const su = AXIS + 6.5, sv = TERRACE - 3.2, P = at(su, sv);
    // (Wide, not tall: a slab some 1.4 m across and 0.95 m high on a low plinth, the words cut in rows: _17; B243 judge B.)
    prism(STONE_DARK, P, [[-0.85, -0.32], [0.85, -0.32], [0.85, 0.32], [-0.85, 0.32]], 0, 0.5);
    prism('#a8a397', P, [[-0.7, -0.12], [0.7, -0.12], [0.7, 0.12], [-0.7, 0.12]], 0.5, 1.45);
    const glyph = (u: number, z: number, sz: number) => batch.quad('#4a4640', P(u - sz * 0.42, -0.125, z), P(u + sz * 0.42, -0.125, z), P(u + sz * 0.42, -0.125, z + sz * 0.85), P(u - sz * 0.42, -0.125, z + sz * 0.85));
    for (let k = 0; k < 8; k++) glyph(-0.38 + k * 0.11, 1.3, 0.08);
    for (let k = 0; k < 5; k++) glyph(-0.5 + k * 0.25, 1.02, 0.17);
    for (let k = 0; k < 9; k++) glyph(-0.38 + k * 0.095, 0.82, 0.07);
    for (let k = 0; k < 11; k++) glyph(-0.45 + k * 0.09, 0.68, 0.06);
    solid(su, sv, [[-0.85, -0.32], [0.85, -0.32], [0.85, 0.32], [-0.85, 0.32]], 1.45);
    const bu = su + 2.6, Q = at(bu, sv); // (West of the young ginkgo at u ≈ 11.7.)
    // The board: white, close-printed, in a red-brown timber frame on two posts under a little tiled roof (_16).
    for (const s of [-1, 1]) prism(FRAME, Q, ring(0.06, 4, Math.PI / 4).map(([x, y]) => [s * 0.85 + x, y] as [number, number]), 0, 2.15);
    prism(FRAME, Q, [[-0.85, -0.05], [0.85, -0.05], [0.85, 0.05], [-0.85, 0.05]], 0.95, 2.0);
    batch.quad('#e6e3d6', Q(-0.78, -0.06, 1.02), Q(0.78, -0.06, 1.02), Q(0.78, -0.06, 1.93), Q(-0.78, -0.06, 1.93));
    for (let k = 0; k < 9; k++) batch.quad('#7d8a8a', Q(-0.7, -0.065, 1.72 - k * 0.075), Q(k === 8 ? 0.2 : 0.7, -0.065, 1.72 - k * 0.075), Q(k === 8 ? 0.2 : 0.7, -0.065, 1.745 - k * 0.075), Q(-0.7, -0.065, 1.745 - k * 0.075));
    batch.quad('#b23a2a', Q(-0.5, -0.066, 1.8), Q(0.5, -0.066, 1.8), Q(0.5, -0.066, 1.87), Q(-0.5, -0.066, 1.87));
    for (const sd of [-1, 1]) batch.quad(TILE, Q(-1.0, sd * 0.32, 2.12), Q(1.0, sd * 0.32, 2.12), Q(1.0, 0, 2.32), Q(-1.0, 0, 2.32));
    solid(bu, sv, [[-0.9, -0.08], [0.9, -0.08], [0.9, 0.08], [-0.9, 0.08]], 2.0);
  }

  // 第 8 项: a low clipped hedge along the terrace's foot, either side of the steps (_14 _15 _16).
  // (Round-shouldered, swelling a little, as the town's clipped hedges: realGreens.ts hedgeRun. Along the front and both
  // sides of the moon terrace (sanqing_hall.py MOON, half-width 11.3, 4.9 m deep), with taller shrubs in clumps at the
  // corners: B243 judges, a single thin strip in front and bare stone at the sides.)
  const hedge = (u0: number, u1: number, v0: number, v1: number, top: number) => {
    const P = at((u0 + u1) / 2, (v0 + v1) / 2), hu = Math.abs(u1 - u0) / 2, hv = Math.abs(v1 - v0) / 2;
    const m = (u: number, v: number) => P(u, v, 0).slice(0, 2), z0 = P(0, 0, 0)[2];
    const [a0, a1, c0, c1] = hu >= hv ? [m(-hu, -hv), m(hu, -hv), m(-hu, hv), m(hu, hv)] : [m(-hu, -hv), m(-hu, hv), m(hu, -hv), m(hu, hv)];
    hedgeRun(a0, a1, c0, c1, z0, z0 + top, {}, (pts, _f, t, foot) => batch.quad(foot ? HEDGE_FOOT : t > 0.5 ? HEDGE_TOP : HEDGE, pts[0], pts[1], pts[2], pts[3]));
    solid((u0 + u1) / 2, (v0 + v1) / 2, [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]], top);
  };
  for (const s of [-1, 1]) {
    const lo = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
    hedge(...lo(AXIS + s * 3.2, AXIS + s * 12.2), TERRACE - 1.25, TERRACE - 0.35, 0.62);
    hedge(...lo(AXIS + s * 11.6, AXIS + s * 12.5), TERRACE - 0.35, TERRACE + 4.4, 0.62);
    // Shrubs, taller and rounder, at the corner and halfway along the front.
    for (const [cu, cv, r, top] of [[12.0, -0.8, 0.75, 1.3], [7.6, -0.8, 0.6, 1.0], [12.1, 2.6, 0.65, 1.15], [16.2, 4.1, 0.7, 1.25]]) hedge(...lo(AXIS + s * (cu - r), AXIS + s * (cu + r)), TERRACE + cv - r, TERRACE + cv + r, top);
    // Along the hall platform's front either side of the moon terrace (sanqing_hall.py LIM_X 20.5; its front 4.9 m behind
    // the terrace's): B243 judges, bare stone there.
    hedge(...lo(AXIS + s * 12.5, AXIS + s * 19.8), TERRACE + 4.0, TERRACE + 4.8, 0.62);
  }

  // 第 10 项: a covered gallery (廊) along each side of the court, against the temple's yellow wall: a yellow back wall a
  // little over the low wall, red-brown posts, a grey tiled two-slope roof, the long slope down into the court and a short
  // one down to the lane (卫星图 xmg_sat_z19: buildings along both sides; B243 judges, from inside the court the low wall
  // showed the lane's shops and their signs over it; B243 blind look, a back wall up to the ridge read from the lane as a
  // second wall stacked on the first).
  {
    // The court's paved edges by the lanes (scripts/gen/guanqian.mjs court), in this frame, and the wall 0.6 m in from them.
    const edge = (s: number, v: number) => (s < 0 ? -23.3 + (-1.3 * (v - 5.3)) / 60.7 : 25.9 + (-0.2 * (v - 5.3)) / 60.7);
    const DEEP = 1.7, BACK = 1.0, HIGH = 4.5, EAVE = 3.15, WB = 2.9, RIDGE = 0.55;
    const trees: number[][] = [];
    const T = world.trees;
    for (let i = 0; i + TREE_STRIDE - 1 < T.length; i += TREE_STRIDE) trees.push(court(T[i], T[i + 1]));
    for (const s of [-1, 1]) {
      const v0 = 6, v1 = 65.6, n = Math.round((v1 - v0) / 3);
      for (let k = 0; k < n; k++) {
        const va = v0 + ((v1 - v0) * k) / n, vb = v0 + ((v1 - v0) * (k + 1)) / n;
        const ba = edge(s, va) - s * BACK, bb = edge(s, vb) - s * BACK, fa = ba - s * DEEP, fb = bb - s * DEEP;
        const Pa = at(0, 0);
        // Back wall, yellow, up to the back eave; its plinth.
        batch.quad(WALL_Y, Pa(ba, va, 0), Pa(bb, vb, 0), Pa(bb, vb, WB), Pa(ba, va, WB));
        batch.quad('#8a6a3a', Pa(ba, va, 0), Pa(bb, vb, 0), Pa(bb, vb, 0.35), Pa(ba, va, 0.35));
        // The roof: tiles over, timber under, an eave board along the front.
        const o = s * 0.45, ra = ba - s * RIDGE, rb = bb - s * RIDGE;
        batch.quad(TILE, Pa(ra, va, HIGH + 0.15), Pa(rb, vb, HIGH + 0.15), Pa(fb - o, vb, EAVE - 0.1), Pa(fa - o, va, EAVE - 0.1));
        batch.quad(TILE, Pa(ba + s * 0.38, va, WB - 0.05), Pa(bb + s * 0.38, vb, WB - 0.05), Pa(rb, vb, HIGH + 0.15), Pa(ra, va, HIGH + 0.15));
        batch.quad(TILE_UNDER, Pa(ba, va, WB - 0.1), Pa(bb, vb, WB - 0.1), Pa(fb - o, vb, EAVE - 0.22), Pa(fa - o, va, EAVE - 0.22));
        batch.quad(TILE, Pa(fa - o, va, EAVE - 0.22), Pa(fb - o, vb, EAVE - 0.22), Pa(fb - o, vb, EAVE - 0.1), Pa(fa - o, va, EAVE - 0.1));
        batch.quad(POST, Pa(fa, va, EAVE - 0.45), Pa(fb, vb, EAVE - 0.45), Pa(fb, vb, EAVE - 0.22), Pa(fa, va, EAVE - 0.22));
        // A post at each bay's start, unless a tree's ring is there (then the beam spans on).
        const [pu, pv] = [fa, va];
        if (!trees.some(([tu, tv]) => Math.hypot(tu - pu, tv - pv) < RING.r + 0.35) && k > 0) {
          prism(POST, Pa, ring(0.11, 4, Math.PI / 4).map(([x, y]) => [pu + x, pv + y] as [number, number]), 0, EAVE - 0.3);
          prism(STONE, Pa, ring(0.17, 4, Math.PI / 4).map(([x, y]) => [pu + x, pv + y] as [number, number]), 0, 0.12);
          solid(pu, pv, ring(0.15, 4, Math.PI / 4), EAVE - 0.3);
        }
        solid(0, 0, [[ba, va], [bb, vb]], HIGH);
      }
      // The two ends closed with the yellow wall.
      for (const v of [v0, v1]) {
        const b = edge(s, v) - s * BACK;
        batch.quad(WALL_Y, Pa0(b, v, 0), Pa0(b - s * DEEP * 0.4, v, 0), Pa0(b - s * DEEP * 0.4, v, HIGH - 0.1), Pa0(b, v, WB));
      }
    }
  }

  // 第 9 项: two dark timber kiosks at the court's edges, by its west and east sides, a pitched roof, a window toward the axis.
  for (const [ku, kv, s] of [[AXIS - 16.9, 24, 1], [AXIS + 21.2, 24, -1]] as const) {
    const P = at(ku, kv), w = 1.3, d = 1.0, h = 2.4;
    prism(TIMBER, P, [[-d, -w], [d, -w], [d, w], [-d, w]], 0, h, false);
    // Board lines, and the window on the side facing the axis.
    // (Board lines on all four faces; B243 blind look: a blank face read as a placeholder box.)
    for (let z = 0.3; z < h; z += 0.3) {
      for (const su of [-1, 1]) batch.quad(TIMBER_DARK, P(su * (d + 0.005), -w, z), P(su * (d + 0.005), w, z), P(su * (d + 0.005), w, z + 0.03), P(su * (d + 0.005), -w, z + 0.03));
      for (const sw of [-1, 1]) batch.quad(TIMBER_DARK, P(-d, sw * (w + 0.005), z), P(d, sw * (w + 0.005), z), P(d, sw * (w + 0.005), z + 0.03), P(-d, sw * (w + 0.005), z + 0.03));
    }
    // The sale window on the south end, toward the gate and the people coming in: lit inside, incense bundles on a shelf,
    // a counter board under it (_03 _14; B243 judges, a door alone read as a tool shed). A plank door on the far side.
    batch.quad('#c9a46a', P(-0.75, -w - 0.01, 1.0), P(0.75, -w - 0.01, 1.0), P(0.75, -w - 0.01, 1.85), P(-0.75, -w - 0.01, 1.85));
    for (let k = 0; k < 5; k++) batch.quad('#b8432e', P(-0.6 + k * 0.28, -w - 0.015, 1.08), P(-0.5 + k * 0.28, -w - 0.015, 1.08), P(-0.5 + k * 0.28, -w - 0.015, 1.4), P(-0.6 + k * 0.28, -w - 0.015, 1.4));
    batch.quad(TIMBER_DARK, P(-0.85, -w - 0.02, 0.94), P(0.85, -w - 0.02, 0.94), P(0.85, -w - 0.3, 0.98), P(-0.85, -w - 0.3, 0.98));
    batch.quad('#c8b98a', P(-0.6, -w - 0.015, 1.95), P(0.6, -w - 0.015, 1.95), P(0.6, -w - 0.015, 2.2), P(-0.6, -w - 0.015, 2.2));
    batch.quad('#2a221a', P(-s * (d + 0.015), -0.4, 0.05), P(-s * (d + 0.015), 0.4, 0.05), P(-s * (d + 0.015), 0.4, 1.9), P(-s * (d + 0.015), -0.4, 1.9));
    batch.quad('#6d6a60', P(s * (d + 0.01), -0.4, 1.5), P(s * (d + 0.01), 0.4, 1.5), P(s * (d + 0.01), 0.4, 1.95), P(s * (d + 0.01), -0.4, 1.95));
    const o = 0.35, ridge = h + 0.8;
    for (const sd of [-1, 1]) {
      batch.quad(TILE, P(sd * (d + o), -w - o, h - 0.1), P(sd * (d + o), w + o, h - 0.1), P(0, w + o, ridge), P(0, -w - o, ridge));
      // (The eave's corners turned up, as a Suzhou roof's; not a shed's flat board.)
      for (const sw of [-1, 1]) batch.quad(TILE, P(sd * (d + o), sw * (w + o), h - 0.1), P(sd * (d + o) * 0.7, sw * (w + o), h + 0.12), P(sd * (d + o) * 0.72, sw * (w + o + 0.18), h + 0.3), P(sd * (d + o + 0.12), sw * (w + o + 0.18), h + 0.05));
      batch.quad(TIMBER, P(sd * d, -w, h), P(sd * d, w, h), P(0, w, ridge - 0.08), P(0, -w, ridge - 0.08));
    }
    for (const sw of [-1, 1]) batch.quad(TIMBER, P(-d, sw * w, h), P(d, sw * w, h), P(0, sw * w, ridge - 0.08), P(0, sw * w, ridge - 0.08));
    solid(ku, kv, [[-d - 0.1, -w - 0.1], [d + 0.1, -w - 0.1], [d + 0.1, w + 0.1], [-d - 0.1, w + 0.1]], h);
  }

  // 第 4 项: a low ring of granite round each big tree's foot, wide enough to sit on (_03 _08).
  const t = world.trees;
  for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
    const kind = t[i + 3];
    if (kind !== TreeKind.CamphorStreet && kind !== TreeKind.Ginkgo) continue;
    const [u, v] = court(t[i], t[i + 1]);
    if (v < 6 || v > TERRACE - 2 || Math.abs(u - AXIS) > 30) continue;
    if (kind === TreeKind.Ginkgo) {
      // The young ginkgos before the terrace: a low square granite kerb round a bed of soil (B243 blind look: bare in the slabs).
      const P = at(u, v), o = 0.75, n = 0.6;
      for (const [a0, a1, c0, c1] of [[-o, o, -o, -n], [-o, o, n, o], [-o, -n, -n, n], [n, o, -n, n]]) prism(STONE, P, [[a0, c0], [a1, c0], [a1, c1], [a0, c1]], 0, 0.15);
      batch.quad('#5b4a3a', P(-n, -n, 0.1), P(n, -n, 0.1), P(n, n, 0.1), P(-n, n, 0.1));
      continue;
    }
    const P = at(u, v), n = 14, outer = ring(RING.r, n), inner = ring(RING.r - RING.w, n);
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      batch.quad(STONE, P(outer[k][0], outer[k][1], 0), P(outer[j][0], outer[j][1], 0), P(outer[j][0], outer[j][1], RING.top), P(outer[k][0], outer[k][1], RING.top));
      batch.quad(STONE_DARK, P(inner[j][0], inner[j][1], 0), P(inner[k][0], inner[k][1], 0), P(inner[k][0], inner[k][1], RING.top), P(inner[j][0], inner[j][1], RING.top));
      batch.quad(STONE, P(outer[k][0], outer[k][1], RING.top), P(outer[j][0], outer[j][1], RING.top), P(inner[j][0], inner[j][1], RING.top), P(inner[k][0], inner[k][1], RING.top));
      batch.quad('#5b4a3a', P(inner[k][0], inner[k][1], RING.top - 0.12), P(inner[j][0], inner[j][1], RING.top - 0.12), P(0, 0, RING.top - 0.12), P(0, 0, RING.top - 0.12));
    }
    solid(u, v, outer, RING.top);
    // Four places to sit round it, a quarter turn apart, by the tree's place.
    const [x, y] = M(u, v), g0 = terrain.heightAt(x, y), turn = ((Math.abs(t[i] * 7.3 + t[i + 1] * 3.1) % 1) * Math.PI) / 2;
    for (let k = 0; k < 4; k++) {
      const ang = turn + (k * Math.PI) / 2, r = RING.r - RING.w / 2, su = u + Math.cos(ang) * r, sv = v + Math.sin(ang) * r, [sx, sy] = M(su, sv);
      // face: toward the tree (the sitter's back to it is face + π, as on 平江路's benches).
      const fx = x - sx, fy = y - sy;
      seats.push({ x: sx, y: sy, face: Math.atan2(fy, fx), z: g0 + RING.top, len: 1.2 });
    }
  }
  batch.meshes(group);
  return { group, seats };
}

/**
 * 玄妙观's court trees grown into a shade (第 3 项; B243 judges: one by one, evenly spaced, crowns not meeting; the
 * photos _03 _08 and the satellite have them in a few big clumps, crowns joined). Before the trees are built: the old
 * camphors in the court a little bigger (not more: the lime is drawn to a share of the tree's height, B243 judge D saw
 * it at 3 m), and four more close beside them (3.6–4.3 m), so the court has five or six clumps with open stone between,
 * as the satellite has them (B243 judges: a grid, or two solid masses), in the gate's frame (u, v). The rings round their feet follow (buildXuanmiaoCourt reads world.trees).
 */
export function xuanmiaoShadeTrees(world: WorldData): { grown: number; added: number } {
  const T = world.trees;
  if (!T) return { grown: 0, added: 0 };
  const g = world.templeHalls ?? [];
  let [ox, oy, a] = GATE;
  for (let i = 0; i + 5 < g.length; i += 6) if (Math.hypot(g[i] - GATE[0], g[i + 1] - GATE[1]) < 3) [ox, oy, a] = [g[i], g[i + 1], g[i + 2]];
  const ux = Math.cos(a), uy = Math.sin(a);
  const toUV = (x: number, y: number) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux];
  let grown = 0, added = 0;
  const court: number[][] = [];
  for (let i = 0; i + TREE_STRIDE - 1 < T.length; i += TREE_STRIDE) {
    if (T[i + 3] !== TreeKind.CamphorStreet) continue;
    const [u, v] = toUV(T[i], T[i + 1]);
    if (v < 6 || v > TERRACE - 2 || Math.abs(u - AXIS) > 30) continue;
    T[i + 2] = Math.min(T[i + 2] * 1.12, 2.1);
    court.push([u, v]);
    grown++;
  }
  if (!grown) return { grown, added };
  for (const [u, v] of [[-14.6, 35.4], [-9.3, 22.0], [15.5, 36.0], [9.6, 16.8]]) {
    if (court.some(([cu, cv]) => Math.hypot(cu - u, cv - v) < 3.6) || Math.abs(u - AXIS) < 5) continue;
    const x = ox + ux * u - uy * v, y = oy + uy * u + ux * v;
    T.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, 1.45 + 0.3 * Math.abs(Math.sin(x * 12.9898 + y * 78.233)), TreeKind.CamphorStreet);
    added++;
  }
  return { grown, added };
}

/**
 * Where people stand to burn incense and bow (第 11 项; B243 judges: no one before the pavilion or the burner): before the
 * pavilion's door and either side of the great burner, facing the hall. Map points, the way they face, how many at most.
 */
export function xuanmiaoWorship(world: WorldData, terrain: Terrain): { x: number; y: number; z: number; face: number; n: number }[] {
  const g = world.templeHalls ?? [];
  let [ox, oy, a] = GATE;
  for (let i = 0; i + 5 < g.length; i += 6) if (Math.hypot(g[i] - GATE[0], g[i + 1] - GATE[1]) < 3) [ox, oy, a] = [g[i], g[i + 1], g[i + 2]];
  const ux = Math.cos(a), uy = Math.sin(a), face = a + Math.PI / 2;
  return [[AXIS, TERRACE - 11.6, 3], [AXIS - 2.1, TERRACE - 3.4, 2], [AXIS + 2.1, TERRACE - 3.4, 2]].map(([u, v, n]) => {
    const x = ox + ux * u - uy * v, y = oy + uy * u + ux * v;
    return { x, y, z: terrain.heightAt(x, y), face, n };
  });
}
