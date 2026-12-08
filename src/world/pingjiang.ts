import * as THREE from 'three';
import type { WorldData } from './types';
import { BuildingStyle, TREE_STRIDE, TreeKind } from './types';
import type { Shops } from './shops';
import { BANK_TOP, WATER_LEVEL, deckHeight, sampleAt, type Terrain } from './terrain';
import { lampLit } from './frontKit';
import { pjDice } from './shopfronts';

// 平江路 (一级地标; ISSUES B234, landmarks.md「一级清单：平江路」): what is drawn for it alone.
// - The floor over its timber shopfronts (第 9 项; pj_commons_05 _26 _28 _07, pj_pano_北段): timber lattice windows in a
//   light to mid brown across the first floor, or a timber gallery with a balustrade on a slab out over the shop, or a
//   white wall with two small lattice windows; a tiled pent eave over the shop where the house has none of its own.
//   Each shop's own, by its place (pjDice, B236): not one front all the way along. The shops themselves: shopfronts.ts ('plank'), the
//   looks scripts/lib/streetscape.mjs「平江路的门面」.
// - A warm strip of light under the copings of both banks after dark (第 17 项; pj_commons_11 2019, _45).
// - 寿安桥 (钮家巷)'s two old granite posts at its west head (pj_pano_钮家巷口).


const PJ_WHITE = ['#efece4', '#e6e2d8', '#f3f1ea'];
const WOOD = '#a07a54', WOOD_DARK = '#80603f', PJ_DARKS = ['#80603f', '#7a5236', '#94704a', '#a5805a'], TILE = '#3b3d3e', TILE_UNDER = '#5a4636', STONE = '#9a958a';

/**
 * The outline lights along the timber houses' eaves and posts (勾轮廓灯, 第 17 项; pj_commons_45 _46 2016, 2023 照明工程):
 * a thin batten in the wood's dark brown by day, a warm line after dark.
 */
const outlineLight = (): THREE.MeshLambertMaterial =>
  lampLit(new THREE.MeshLambertMaterial({ color: new THREE.Color('#5c4430'), emissive: new THREE.Color('#ffc46a'), emissiveIntensity: 1.9 }), 'pj-outline');

/** 平江路's line segments, and the distance from them. */
function pingjiangLine(world: WorldData): { segs: number[][]; dist: (x: number, y: number) => number } {
  const id = world.names.indexOf('平江路');
  const segs: number[][] = [];
  for (const r of world.roads) if (id >= 0 && r.n === id) for (let k = 0; k + 3 < r.p.length; k += 2) segs.push(r.p.slice(k, k + 4));
  const dist = (x: number, y: number) => {
    let best = Infinity;
    for (const [ax, ay, bx, by] of segs) {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return best;
  };
  return { segs, dist };
}

/**
 * 平江路's riverside trees grown into one shade (一级清单第 5 项; pj_commons_23 _24, pj_pano_南段_2017a: the crowns meet over
 * the street and the river; 判官 12-07 两位都扣 0.5「树冠一棵棵分开、街和河大片露天」, B239). Along 平江路 only, the row on
 * its river side: each a third bigger, and one more where two stand over SHADE.gap apart, on the same line, clear of the
 * water, the bridges' ends, the lamps and the other trees. Its trees stand by the water, never on the slabs down the
 * middle or before a door (the shops are across the street). The town's other trees as they were. Before the trees
 * are drawn and their trunks made things to hit (main.ts).
 */
const SHADE = { grow: 1.32, most: 1.5, gap: 9, step: 7, near: 1.8, far: 4.4, scale: 1.3 };
export function pingjiangShadeTrees(world: WorldData, terrain: Terrain): { grown: number; added: number } {
  const { segs, dist } = pingjiangLine(world);
  const T = world.trees;
  if (!segs.length || !T) return { grown: 0, added: 0 };
  // Nearest point on the street's line, and whether a point lies between it and the water (the river side).
  const foot = (x: number, y: number): [number, number] => {
    let best = Infinity, fx = x, fy = y;
    for (const [ax, ay, bx, by] of segs) {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < best) { best = d; fx = ax + dx * t; fy = ay + dy * t; }
    }
    return [fx, fy];
  };
  const riverSide = (x: number, y: number) => {
    const [fx, fy] = foot(x, y), d = Math.hypot(x - fx, y - fy) || 1, ux = (x - fx) / d, uy = (y - fy) / d;
    return [3, 4.5, 6].some((k) => terrain.inWater(x + ux * k, y + uy * k));
  };
  const SHADY = new Set<number>([TreeKind.Camphor, TreeKind.Plane, TreeKind.Willow, TreeKind.PlaneStreet, TreeKind.CamphorStreet]);
  const row: number[] = [];
  for (let i = 0; i + TREE_STRIDE - 1 < T.length; i += TREE_STRIDE) {
    const x = T[i], y = T[i + 1];
    if (y < -38 || y > 875 || !SHADY.has(T[i + 3])) continue;
    const d = dist(x, y);
    if (d < SHADE.near || d > SHADE.far || !riverSide(x, y)) continue;
    row.push(i);
  }
  for (const i of row) T[i + 2] = Math.min(T[i + 2] * SHADE.grow, SHADE.most);
  // In a gap, one every SHADE.step or so, on the line between the two.
  const lamps = [...(world.lamps ?? []), ...(world.lanterns ?? [])];
  const lampNear = (x: number, y: number) => { for (let k = 0; k + 2 < lamps.length; k += 3) if (Math.hypot(lamps[k] - x, lamps[k + 1] - y) < 2.2) return true; return false; };
  const treeNear = (x: number, y: number) => { for (let k = 0; k + 3 < T.length; k += TREE_STRIDE) if (Math.abs(T[k + 1] - y) < 3 && Math.hypot(T[k] - x, T[k + 1] - y) < 3) return true; return false; };
  const clear = (x: number, y: number) => [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]].every(([dx, dy]) => !terrain.inWater(x + dx, y + dy))
    && [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => !terrain.deckAt(x + dx, y + dy))
    && !lampNear(x, y) && !treeNear(x, y) && dist(x, y) >= SHADE.near && dist(x, y) <= SHADE.far && riverSide(x, y);
  row.sort((a, b) => T[a + 1] - T[b + 1]);
  let added = 0;
  for (let k = 0; k + 1 < row.length; k++) {
    const a = row[k], b = row[k + 1], g = Math.hypot(T[b] - T[a], T[b + 1] - T[a + 1]);
    if (g <= SHADE.gap || g > 40) continue;
    const m = Math.round(g / SHADE.step) - 1;
    const kind = T[a + 3] === TreeKind.Willow && T[b + 3] === TreeKind.Willow ? TreeKind.Willow : TreeKind.CamphorStreet;
    for (let j = 1; j <= m; j++) {
      const f = j / (m + 1), x = T[a] + (T[b] - T[a]) * f, y = T[a + 1] + (T[b + 1] - T[a + 1]) * f;
      if (!clear(x, y)) continue;
      T.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, SHADE.scale * (0.92 + 0.16 * Math.abs(Math.sin(x * 12.9898 + y * 78.233))), kind);
      added++;
    }
  }
  return { grown: row.length, added };
}

/** A lattice window (步步锦): a mid-brown frame, light lattice over dark glass; its glow map lights the glass only. */
function latticeTextures(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const S = 256;
  const make = (glow: boolean) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d')!;
    g.fillStyle = glow ? '#000' : WOOD_DARK; g.fillRect(0, 0, S, S);
    g.fillStyle = glow ? '#ffc98a' : '#4c433b'; g.fillRect(18, 18, S - 36, S - 36);
    g.fillStyle = glow ? '#000' : '#b88e62';
    const bar = 7, x0 = 18, x1 = S - 18, y0 = 18, y1 = S - 18;
    // 步步锦: long bars across and up, short ones stepping in between.
    for (let k = 1; k < 4; k++) g.fillRect(x0 + ((x1 - x0) * k) / 4 - bar / 2, y0, bar, y1 - y0);
    for (let k = 1; k < 6; k++) g.fillRect(x0, y0 + ((y1 - y0) * k) / 6 - bar / 2, x1 - x0, bar);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
      const cx = x0 + ((x1 - x0) * (i + 0.5)) / 4, cy = y0 + ((y1 - y0) * (j + 0.5)) / 6;
      if ((i + j) % 2) g.fillRect(cx - 14, cy - bar / 2, 28, bar); else g.fillRect(cx - bar / 2, cy - 10, bar, 20);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: make(false), glow: make(true) };
}

/** A timber balustrade: rails top and foot, square balusters, clear between. */
function balustradeTexture(): THREE.CanvasTexture {
  const W = 256, H = 128, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = WOOD;
  g.fillRect(0, 0, W, 16); g.fillRect(0, H - 14, W, 14); g.fillRect(0, 58, W, 8);
  for (let x = 6; x < W; x += 21) g.fillRect(x, 16, 8, H - 30);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Boxes and textured quads in map space, by colour or material, made into meshes at the end. */
export class Batch {
  private readonly flat = new Map<string, number[]>();
  private readonly tex = new Map<THREE.Material, { pos: number[]; uv: number[] }>();
  quad(c: string, a: number[], b: number[], cc: number[], d: number[]): void {
    let out = this.flat.get(c);
    if (!out) this.flat.set(c, (out = []));
    for (const p of [a, b, cc, a, cc, d]) out.push(p[0], p[2], -p[1]);
  }
  /** Points (x, y, z) of a box's eight corners from a frame: P(u, v, z). */
  box(c: string, P: (u: number, v: number, z: number) => number[], u0: number, u1: number, v0: number, v1: number, z0: number, z1: number): void {
    this.quad(c, P(u0, v1, z0), P(u1, v1, z0), P(u1, v1, z1), P(u0, v1, z1));
    this.quad(c, P(u0, v0, z1), P(u0, v1, z1), P(u1, v1, z1), P(u1, v0, z1));
    this.quad(c, P(u0, v0, z0), P(u1, v0, z0), P(u1, v1, z0), P(u0, v1, z0));
    this.quad(c, P(u0, v0, z0), P(u0, v1, z0), P(u0, v1, z1), P(u0, v0, z1));
    this.quad(c, P(u1, v1, z0), P(u1, v0, z0), P(u1, v0, z1), P(u1, v1, z1));
    this.quad(c, P(u1, v0, z0), P(u0, v0, z0), P(u0, v0, z1), P(u1, v0, z1));
  }
  /** A box in one material (the outline lights). */
  boxM(m: THREE.Material, P: (u: number, v: number, z: number) => number[], u0: number, u1: number, v0: number, v1: number, z0: number, z1: number): void {
    this.panel(m, P(u0, v1, z0), P(u1, v1, z0), P(u1, v1, z1), P(u0, v1, z1));
    this.panel(m, P(u0, v0, z1), P(u0, v1, z1), P(u1, v1, z1), P(u1, v0, z1));
    this.panel(m, P(u0, v0, z0), P(u0, v1, z0), P(u0, v1, z1), P(u0, v0, z1));
    this.panel(m, P(u1, v1, z0), P(u1, v0, z0), P(u1, v0, z1), P(u1, v1, z1));
    this.panel(m, P(u1, v0, z0), P(u0, v0, z0), P(u0, v0, z1), P(u1, v0, z1));
  }
  panel(m: THREE.Material, a: number[], b: number[], cc: number[], d: number[], uv: [number, number, number, number] = [0, 0, 1, 1]): void {
    let out = this.tex.get(m);
    if (!out) this.tex.set(m, (out = { pos: [], uv: [] }));
    for (const p of [a, b, cc, a, cc, d]) out.pos.push(p[0], p[2], -p[1]);
    const [u0, v0, u1, v1] = uv;
    out.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  }
  meshes(group: THREE.Group, shadows = true): void {
    for (const [c, pos] of this.flat) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color(c), side: THREE.DoubleSide }));
      mesh.castShadow = mesh.receiveShadow = shadows;
      group.add(mesh);
    }
    for (const [m, { pos, uv }] of this.tex) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

/** The floors over 平江路's timber shopfronts (第 9 项). */
export function buildPingjiangFronts(world: WorldData, shops: Shops, heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangFronts';
  const { map, glow } = latticeTextures();
  const win = lampLit(new THREE.MeshLambertMaterial({ map, emissive: new THREE.Color('#ffffff'), emissiveMap: glow, emissiveIntensity: 0.55, side: THREE.DoubleSide }), 'pj-lattice');
  const rail = new THREE.MeshLambertMaterial({ map: balustradeTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const outline = outlineLight();
  const batch = new Batch();
  let n = 0;
  for (const s of shops.list) {
    if (!s.look?.pj || s.closed) continue;
    const b = world.buildings[s.building];
    if (!b) continue;
    const g = heightAt(s.cx + s.nx * 0.5, s.cy + s.ny * 0.5);
    const P = (u: number, v: number, z: number) => [s.cx + s.ux * u + s.nx * v, s.cy + s.uy * u + s.ny * v, g + z];
    const lo = Math.max(s.board?.top ?? 0, s.openTop) + 0.25, hi = b.h - 0.45;
    if (hi - lo < 0.5) continue;
    const u0 = -s.half + 0.12, u1 = s.half - 0.12, W = u1 - u0;
    if (W < 1.2) continue;
    // (A low floor over a tall board: a strip of short lattice windows (短窗) across it, not the house's own big
    // glazing; B235.)
    const pick = hi - lo < 1.1 ? -1 : pjDice(s, 4);
    // (The floor's timber in one of three browns, by place as the shop's frame: B236.)
    const dark = PJ_DARKS[Math.floor(pjDice(s, 5) * PJ_DARKS.length)];
    const windows = (v: number, a: number, c: number, z0: number, z1: number) => {
      // Lattice leaves about 0.6 m each, posts between.
      const leaves = Math.max(2, Math.round((c - a) / 0.62)), lw = (c - a) / leaves;
      for (let k = 0; k < leaves; k++) {
        const x0 = a + k * lw + 0.03, x1 = a + (k + 1) * lw - 0.03;
        batch.panel(win, P(x0, v, z0), P(x1, v, z0), P(x1, v, z1), P(x0, v, z1));
      }
      for (let k = 0; k <= leaves; k++) batch.box(dark, P, a + k * lw - 0.04, a + k * lw + 0.04, v - 0.02, v + 0.05, z0 - 0.05, z1 + 0.05);
      batch.box(dark, P, a - 0.04, c + 0.04, v - 0.02, v + 0.06, z1 + 0.05, z1 + 0.13);
      batch.box(dark, P, a - 0.04, c + 0.04, v - 0.02, v + 0.07, z0 - 0.12, z0 - 0.04);
    };
    if (pick < 0) {
      windows(0.05, u0, u1, lo + 0.02, hi - 0.02);
    } else if (pick < 0.34) {
      // 长窗 across the floor: a timber skirt below, lattice leaves above.
      batch.box(WOOD, P, u0, u1, 0, 0.04, lo, lo + 0.45);
      windows(0.05, u0, u1, lo + 0.55, hi - 0.1);
    } else if (pick < 0.6) {
      // A timber gallery (木栏外廊) out over the shop: slab, balustrade, posts up to the eave; lattice windows behind.
      const out = 0.62;
      batch.box(dark, P, u0 - 0.05, u1 + 0.05, 0, out, lo - 0.12, lo);
      batch.panel(rail, P(u0, out - 0.04, lo), P(u1, out - 0.04, lo), P(u1, out - 0.04, lo + 0.9), P(u0, out - 0.04, lo + 0.9), [0, 0, W / 1.6, 1]);
      batch.box(WOOD, P, u0, u1, out - 0.08, out + 0.02, lo + 0.9, lo + 0.98);
      for (const u of [u0, u1]) batch.box(dark, P, u - 0.06, u + 0.06, out - 0.1, out + 0.02, lo, hi + 0.1);
      batch.box(dark, P, u0 - 0.06, u1 + 0.06, 0, out + 0.04, hi + 0.1, hi + 0.22);
      windows(0.04, u0 + 0.15, u1 - 0.15, lo + 0.1, hi - 0.15);
    } else {
      // A white wall with small lattice windows (B240: the commonest upper floor on the east side, pj_commons_05 _26
      // _28; 判官 12-07 第 9 项「东侧一律深色方格门、竖栅」): plastered white over the house's own wall, the windows two or
      // three, square or tall, by place; on some a grey brick band along its foot.
      batch.box(PJ_WHITE[Math.floor(pjDice(s, 6) * PJ_WHITE.length)], P, u0 - 0.06, u1 + 0.06, 0, 0.03, lo - 0.1, hi + 0.05);
      if (pjDice(s, 7) < 0.4) batch.box('#7d7f80', P, u0 - 0.06, u1 + 0.06, 0, 0.045, lo - 0.1, lo + 0.18);
      const three = W > 3.6 && pjDice(s, 8) < 0.5, tall = pjDice(s, 9) < 0.45;
      const m = (u0 + u1) / 2, ww = Math.min(tall ? 0.7 : 0.9, W / (three ? 4.5 : 3)), z1 = Math.min(hi - 0.2, lo + (tall ? 1.75 : 1.4));
      for (const c of three ? [m - W / 3, m, m + W / 3] : [m - W / 4, m + W / 4]) windows(0.05, c - ww / 2, c + ww / 2, tall ? lo + 0.3 : lo + 0.45, z1);
    }
    // The outline lights: along the top of the floor and down its two ends (timber fronts, not the white wall).
    if (pick < 0.6) {
      batch.boxM(outline, P, u0 - 0.05, u1 + 0.05, 0.08, 0.13, hi + 0.08, hi + 0.13);
      for (const u of [u0 - 0.05, u1 + 0.05]) batch.boxM(outline, P, u - 0.025, u + 0.025, 0.08, 0.13, lo, hi + 0.08);
    }
    // A tiled pent eave over the shop, where the house has none of its own (the old houses draw theirs) or the gallery
    // doesn't make one.
    if (b.s !== BuildingStyle.Traditional && (pick >= 0.6 || (pick >= 0 && pick < 0.34))) {
      const z = lo - 0.15, out = 0.75;
      batch.quad(TILE, P(u0 - 0.1, 0, z + 0.32), P(u1 + 0.1, 0, z + 0.32), P(u1 + 0.1, out, z), P(u0 - 0.1, out, z));
      batch.quad(TILE_UNDER, P(u0 - 0.1, out, z - 0.04), P(u1 + 0.1, out, z - 0.04), P(u1 + 0.1, 0, z + 0.26), P(u0 - 0.1, 0, z + 0.26));
      batch.box(TILE, P, u0 - 0.1, u1 + 0.1, out - 0.04, out + 0.04, z - 0.06, z + 0.02);
    }
    n++;
  }
  // A corner shop's other face (its second board on the side street or on 平江路 itself: 「拍得嗲照相」 at (443,506),
  // B235): a strip of lattice windows over that board too, so the house's own big glazing doesn't show over it.
  const inside = (ring: number[], x: number, y: number) => {
    let c = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const sg = world.signs ?? [], looks = world.signLooks ?? [];
  const pjShops = shops.list.filter((s) => s.look?.pj && !s.closed);
  let extra = 0;
  for (let k = 0; k + 7 < sg.length; k += 8) {
    const look = looks[sg[k + 6]] as { pj?: number; blade?: number; up?: number } | undefined;
    if (!look?.pj || look.blade || look.up) continue;
    const ax = sg[k], ay = sg[k + 1], bx = sg[k + 2], by = sg[k + 3], mx = (ax + bx) / 2, my = (ay + by) / 2, len = Math.hypot(bx - ax, by - ay);
    if (len < 1.2) continue;
    let owner: (typeof pjShops)[number] | undefined, od = Infinity;
    for (const s of pjShops) { const d = Math.hypot(s.cx - mx, s.cy - my); if (d < od) { od = d; owner = s; } }
    if (!owner || od < 1.5 || od > 10) continue;
    const b = world.buildings[owner.building];
    if (!b?.p) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let nx = -uy, ny = ux;
    if (inside(b.p, mx + nx * 0.8, my + ny * 0.8)) { nx = -nx; ny = -ny; }
    const g = heightAt(mx + nx * 0.5, my + ny * 0.5);
    const lo = sg[k + 4] + sg[k + 5] + 0.25, hi = b.h - 0.45;
    if (hi - lo < 0.5) continue;
    // (The board stands 0.12 m out from the wall.)
    const P = (u: number, v: number, z: number) => [mx - nx * 0.12 + ux * u + nx * v, my - ny * 0.12 + uy * u + ny * v, g + z];
    const half = len / 2 + 0.2, leaves = Math.max(2, Math.round((2 * half) / 0.62)), lw = (2 * half) / leaves, z0 = lo + 0.02, z1 = Math.min(hi - 0.02, lo + 1.6);
    for (let q = 0; q < leaves; q++) batch.panel(win, P(-half + q * lw + 0.03, 0.05, z0), P(-half + (q + 1) * lw - 0.03, 0.05, z0), P(-half + (q + 1) * lw - 0.03, 0.05, z1), P(-half + q * lw + 0.03, 0.05, z1));
    for (let q = 0; q <= leaves; q++) batch.box(WOOD_DARK, P, -half + q * lw - 0.04, -half + q * lw + 0.04, 0.03, 0.1, z0 - 0.05, z1 + 0.05);
    batch.box(WOOD_DARK, P, -half - 0.04, half + 0.04, 0.03, 0.11, z1 + 0.05, z1 + 0.13);
    batch.box(WOOD_DARK, P, -half - 0.04, half + 0.04, 0.03, 0.12, z0 - 0.12, z0 - 0.04);
    extra++;
  }
  batch.meshes(group);
  console.info(`[pingjiang] ${n} shop fronts' upper floors, ${extra} second faces`);
  return group;
}

/** After dark, a warm strip of light under the copings of both of 平江河's banks along 平江路 (第 17 项). */
export function buildPingjiangNight(world: WorldData, terrain: Terrain): THREE.Group {
  const { dist } = pingjiangLine(world);
  const pos: number[] = [], wash: number[] = [], wuv: number[] = [];
  // (B238: the strip was a 0.31 m band just under the coping at emissive 2.6, which the bloom smeared into a blurred bar
  // floating half way up the revetment (b237 pjn-*). In pj_commons_11 and _45 it is a thin bright line at the revetment's
  // foot, just over the water, washing the stones above it with a fading glow.)
  const LINE0 = WATER_LEVEL + 0.06, LINE1 = WATER_LEVEL + 0.12;
  const quad = (out: number[], A: number[], B: number[], z0: number, z1: number) => {
    for (const [p, z] of [[A, z0], [B, z0], [B, z1], [A, z0], [B, z1], [A, z1]] as [number[], number][]) out.push(p[0], z, -p[1]);
  };
  for (const r of terrain.banks) {
    if (r.underDeck || r.passable) continue;
    const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
    if (dist(mx, my) > 16) continue;
    const at = (o: number) => [[r.ax + r.nx * o, r.ay + r.ny * o], [r.bx + r.nx * o, r.by + r.ny * o]];
    const [A, B] = at(0.03), [WA, WB] = at(0.02);
    quad(pos, A, B, LINE0, LINE1);
    quad(wash, WA, WB, LINE1, BANK_TOP - 0.12);
    for (let k = 0; k < 6; k++) wuv.push(...[[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]][k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = lampLit(new THREE.MeshLambertMaterial({ color: new THREE.Color('#6a5c48'), emissive: new THREE.Color('#ffbf6a'), emissiveIntensity: 1.5, side: THREE.DoubleSide }), 'pj-bankglow');
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'pingjiangBankGlow';
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wash, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
  wg.computeVertexNormals();
  const wm = lampLit(new THREE.MeshLambertMaterial({
    color: new THREE.Color('#000000'), emissive: new THREE.Color('#ffb060'), emissiveMap: riseTexture(), emissiveIntensity: 0.9,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
  }), 'pj-bankwash');
  const wmesh = new THREE.Mesh(wg, wm);
  wmesh.name = 'pingjiangBankWash';
  wmesh.renderOrder = 2;
  const group = new THREE.Group();
  group.name = 'pingjiangNight';
  group.add(mesh, wmesh, pingjiangWallWash(world, terrain, dist));
  console.info(`[pingjiang] bank light line ${pos.length / 18} pieces`);
  return group;
}

/** A glow fading upward from the bottom edge (the bank line's light on the stones above it). */
function riseTexture(): THREE.CanvasTexture {
  const H = 64, cv = document.createElement('canvas');
  cv.width = 4; cv.height = H;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(4, H);
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H, a = Math.round(255 * Math.max(0, 1 - v) ** 3);
    for (let x = 0; x < 4; x++) { const k = (y * 4 + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = a; img.data[k + 3] = 255; }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Where the far bank's galleries stand (x, y, half length), for buildPingjiangBackWalls to keep clear of. */
const galleryAt: number[][] = [];

/** A pool of light washing up a wall from its foot: bright low in the middle, fading up and to the sides. */
function washTexture(): THREE.CanvasTexture {
  const W = 64, H = 128, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W * 2 - 1, v = 1 - (y + 0.5) / H;
    const a = Math.max(0, 1 - u * u) ** 1.2 * Math.max(0, 1 - v) ** 2.4;
    const k = (y * W + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(255 * a);
    img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The street walls as straight runs: the data has them in 2 m pieces, each shorter than a wash pool or a back door's
 * slot, so none of 平江河's far-bank street walls got either (B237, b236/b237 pj-gallery's long bare wall).
 */
/** Half a yard or street wall's thickness and a little (gardenWalls.ts THICK 0.32). */
const WALL_HALF = 0.18;

function streetWallRuns(world: WorldData): { ax: number; ay: number; bx: number; by: number }[] {
  const sw = world.streetWalls ?? [], runs: { ax: number; ay: number; bx: number; by: number }[] = [];
  for (let i = 0; i + 4 < sw.length; i += 5) {
    const ax = sw[i], ay = sw[i + 1], bx = sw[i + 2], by = sw[i + 3], last = runs[runs.length - 1];
    if (last && Math.hypot(last.bx - ax, last.by - ay) < 0.05) {
      // (Straight only, and at most 24 m: a gently curving wall merged whole had its middle somewhere else, and failed
      // the facing test there.)
      const l0 = Math.hypot(last.bx - last.ax, last.by - last.ay) || 1, ux = (last.bx - last.ax) / l0, uy = (last.by - last.ay) / l0;
      const off = Math.abs((bx - last.ax) * -uy + (by - last.ay) * ux), along = (bx - last.ax) * ux + (by - last.ay) * uy;
      if (off < 0.3 && along > l0 && along < 24) { last.bx = bx; last.by = by; continue; }
    }
    runs.push({ ax, ay, bx, by });
  }
  return runs;
}

/**
 * The far bank's white walls lit from their foot after dark (洗墙灯, 第 17 项; pj_commons_11 2019, _45): the house walls,
 * yard walls and street walls across 平江河 from 平江路, facing it over the water, a pool of warm light every few metres.
 * Additive and black by day (nothing shows); no fog on it, or the fog colour would be added in the distance.
 */
function pingjiangWallWash(world: WorldData, terrain: Terrain, dist: (x: number, y: number) => number): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [];
  const faces: { ax: number; ay: number; bx: number; by: number; h: number; off?: number }[] = [];
  const centre = (p: number[]) => { let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [(2 * x) / p.length, (2 * y) / p.length]; };
  for (const b of world.buildings) {
    if (!b.p) continue;
    const [cx, cy] = centre(b.p);
    if (cy < -40 || cy > 600 || dist(cx, cy) > 32) continue;
    for (let i = 0; i < b.p.length; i += 2) {
      const j = (i + 2) % b.p.length;
      faces.push({ ax: b.p[i], ay: b.p[i + 1], bx: b.p[j], by: b.p[j + 1], h: b.h ?? 6 });
    }
  }
  const yw = world.yardWalls ?? [];
  // (Yard and street walls are drawn about their line, 0.32 m thick (gardenWalls.ts THICK): their face is half that out.
  // At the line itself the wash and the back doors stood inside the wall, unseen: B237.)
  for (let i = 0; i + 3 < yw.length; i += 4) faces.push({ ax: yw[i], ay: yw[i + 1], bx: yw[i + 2], by: yw[i + 3], h: 2.5, off: WALL_HALF });
  for (const r of streetWallRuns(world)) faces.push({ ...r, h: 3.8, off: WALL_HALF });
  let n = 0;
  for (const f of faces) {
    const L = Math.hypot(f.bx - f.ax, f.by - f.ay);
    if (L < 2.5) continue;
    const mx = (f.ax + f.bx) / 2, my = (f.ay + f.by) / 2, d = dist(mx, my);
    if (my < -30 || my > 590 || d < 6 || d > 28) continue;
    const tx = (f.bx - f.ax) / L, ty = (f.by - f.ay) / L;
    // Facing the water toward 平江路: water within 8 m out from the wall that way, and nearer the street out there.
    let nx = -ty, ny = tx;
    if (dist(mx + nx * 3, my + ny * 3) > d) { nx = -nx; ny = -ny; }
    if (dist(mx + nx * 3, my + ny * 3) > d - 2) continue;
    let wet = false;
    for (let k = 1; k <= 8 && !wet; k++) wet = terrain.inWater(mx + nx * k, my + ny * k);
    if (!wet) continue;
    // (B237: lit from the foot and dark by 3 m, not the whole wall evenly; 主线 b236 pjn-far.)
    const top = Math.min(f.h, 3.2), pools = Math.max(1, Math.round(L / 3.4)), step = L / pools;
    for (let q = 0; q < pools; q++) {
      const c = (q + 0.5) * step, half = Math.min(1.5, step / 2 + 0.2);
      const o = 0.06 + (f.off ?? 0), x = f.ax + tx * c + nx * o, y = f.ay + ty * c + ny * o, g = terrain.heightAt(x + nx * 0.4, y + ny * 0.4);
      const A = [x - tx * half, y - ty * half], B = [x + tx * half, y + ty * half];
      for (const [p, z, u, v] of [[A, g, 0, 0], [B, g, 1, 0], [B, g + top, 1, 1], [A, g, 0, 0], [B, g + top, 1, 1], [A, g + top, 0, 1]] as [number[], number, number, number][]) {
        pos.push(p[0], z, -p[1]);
        uv.push(u, v);
      }
      n++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const m = lampLit(new THREE.MeshLambertMaterial({
    color: new THREE.Color('#000000'), emissive: new THREE.Color('#ffb866'), emissiveMap: washTexture(), emissiveIntensity: 3.2,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
  }), 'pj-wallwash');
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'pingjiangWallWash';
  mesh.renderOrder = 2;
  console.info(`[pingjiang] wall wash pools ${n}`);
  return mesh;
}

/** 寿安桥 (钮家巷)'s two old granite posts at its west head (pj_pano_钮家巷口), and their colliders. */
export function buildPingjiangPosts(terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangPosts';
  const colliders: number[] = [];
  group.userData.colliders = colliders;
  const SHOUAN = [521, 88.3];
  const t = [0, 0, 0, 0];
  const deck = terrain.decks.find((d) => {
    for (let s = 0; s <= d.line.length; s += 0.5) { sampleAt(d.line, s, t); if (Math.hypot(t[0] - SHOUAN[0], t[1] - SHOUAN[1]) < 2) return true; }
    return false;
  });
  if (!deck) { console.warn('[pingjiang] 寿安桥 not found'); return group; }
  const L = deck.line.length, a = sampleAt(deck.line, 0, [0, 0, 0, 0]), b = sampleAt(deck.line, L, [0, 0, 0, 0]);
  // The west end (away from 平江路), and the foot of its flight there.
  const west = a[0] < b[0] ? 0 : L, dir = west === 0 ? 1 : -1;
  let s = west;
  while (Math.abs(s - west) < L / 2 && deckHeight(deck, s) < 0.12) s += dir * 0.05;
  s -= dir * 0.45;
  sampleAt(deck.line, s, t);
  const batch = new Batch();
  for (const side of [-1, 1]) {
    const lat = side * (deck.hw + 0.32), cx = t[0] - t[3] * lat, cy = t[1] + t[2] * lat, g = terrain.heightAt(cx, cy);
    const P = (u: number, v: number, z: number) => [cx + t[2] * u - t[3] * v, cy + t[3] * u + t[2] * v, g + z];
    batch.box(STONE, P, -0.17, 0.17, -0.17, 0.17, -0.05, 2.45);
    batch.box(STONE, P, -0.2, 0.2, -0.2, 0.2, -0.05, 0.18);
    const c = [P(-0.17, -0.17, 0), P(0.17, -0.17, 0), P(0.17, 0.17, 0), P(-0.17, 0.17, 0)];
    for (let k = 0; k < 4; k++) colliders.push(c[k][0], c[k][1], c[(k + 1) % 4][0], c[(k + 1) % 4][1], 2.45);
  }
  batch.meshes(group);
  return group;
}

/**
 * 平江路's tour boats through the stone arches (苏军桥, 潘家桥; ISSUES B235): the route, drawn down the river's middle
 * line, can cross a bridge off the arch's centre, where the opening's half-ellipse has come down near the water and the
 * hull and awning went into the masonry (盲看 b234 img28: three heads at the street's height, no boat). Within a few
 * metres of each arch, the route's points are drawn across to the opening's middle third, so the awning (top about
 * 1.4 m over the water) passes under the crown.
 */
export function pingjiangArchRoute(pts: number[], terrain: Terrain): number[] {
  // Every metre, so the shift eases in and out.
  const dense: number[] = [];
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let k = 0; k < n; k++) dense.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  dense.push(pts[pts.length - 2], pts[pts.length - 1]);
  // (B237, 盲看 b236 pj-sujun-boat: the hull's side in the bank's coping by 苏军桥.) Down the middle of the water where it
  // is narrow: each point moved across to halfway between the banks, found within 7 m either side; then eased.
  const n = dense.length / 2, shift = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    const tx0 = dense[b * 2] - dense[a * 2], ty0 = dense[b * 2 + 1] - dense[a * 2 + 1], tl = Math.hypot(tx0, ty0) || 1;
    const nx = -ty0 / tl, ny = tx0 / tl, x = dense[i * 2], y = dense[i * 2 + 1];
    if (!terrain.inWater(x, y)) continue;
    const reach = (sg: number) => { for (let w = 0.2; w <= 7; w += 0.2) if (!terrain.inWater(x + nx * w * sg, y + ny * w * sg)) return w; return Infinity; };
    const l = reach(1), r = reach(-1);
    if (!Number.isFinite(l) || !Number.isFinite(r)) continue;
    const m = (l - r) / 2;
    shift[i * 2] = nx * m; shift[i * 2 + 1] = ny * m;
  }
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0, c = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) { sx += shift[k * 2]; sy += shift[k * 2 + 1]; c++; }
    dense[i * 2] += sx / c; dense[i * 2 + 1] += sy / c;
  }
  const tmp = [0, 0, 0, 0];
  for (const d of terrain.decks) for (const a of d.arches) {
    sampleAt(d.line, a.m, tmp);
    const [cx, cy, tx, ty] = tmp, nx = -ty, ny = tx, keep = a.half * 0.15;
    for (let i = 0; i < dense.length; i += 2) {
      const dx = dense[i] - cx, dy = dense[i + 1] - cy, o = dx * tx + dy * ty, across = Math.abs(dx * nx + dy * ny);
      if (Math.abs(o) > a.half + 4 || across > d.hw + 8) continue;
      const w = across < d.hw + 1.5 ? 1 : 1 - (across - d.hw - 1.5) / 6.5;
      const to = Math.min(Math.max(o, -keep), keep);
      dense[i] += tx * (to - o) * w;
      dense[i + 1] += ty * (to - o) * w;
    }
  }
  return dense;
}

/** The nearest point of 平江路 to (x, y). */
function nearestOnLine(segs: number[][], x: number, y: number): [number, number] {
  let best = Infinity, q: [number, number] = [x, y];
  for (const [ax, ay, bx, by] of segs) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
    const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
    if (d < best) { best = d; q = [px, py]; }
  }
  return q;
}

/**
 * The far bank's timber galleries and tea rooms over the water (第 6 项; pj_commons_20 _12 _31 _32 _04; ISSUES B235):
 * where a house on 平江河's west bank (across the water from 平江路) stands on the bank wall, at a few places 30 m or
 * more apart, a timber gallery on brackets 1 m out over the water, a balustrade, posts up to a tiled pent eave, lattice
 * windows on the house's wall behind; beside some of them river steps (河埠) down to the water. Not a white wall all the
 * way along.
 */
export function buildPingjiangGalleries(world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangGalleries';
  const { segs, dist } = pingjiangLine(world);
  const { map, glow } = latticeTextures();
  const win = lampLit(new THREE.MeshLambertMaterial({ map, emissive: new THREE.Color('#ffffff'), emissiveMap: glow, emissiveIntensity: 0.55, side: THREE.DoubleSide }), 'pj-gallery');
  const rail = new THREE.MeshLambertMaterial({ map: balustradeTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const outline = outlineLight();
  const batch = new Batch();
  type Spot = { ox: number; oy: number; tx: number; ty: number; nx: number; ny: number; half: number; gap: number; h: number; y: number };
  const spots: Spot[] = [];
  for (const r of terrain.banks) {
    if (r.underDeck || r.passable) continue;
    const bl = Math.hypot(r.bx - r.ax, r.by - r.ay);
    if (bl < 1) continue;
    const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2, d = dist(mx, my);
    if (d < 5 || d > 24 || my < -30 || my > 590) continue;
    // The far bank: its water lies toward 平江路.
    const [qx, qy] = nearestOnLine(segs, mx, my);
    if (r.nx * (qx - mx) + r.ny * (qy - my) <= 0) continue;
    const tx = (r.bx - r.ax) / bl, ty = (r.by - r.ay) / bl;
    // The houses' own river backs only (B236, 盲看 b235: galleries against yard walls read as sheds on a wall); the
    // floor runs back to the house's wall across the strip of bank in front of it.
    for (const b of world.buildings) {
      if (!b.p || Math.abs(b.p[0] - mx) > 40 || Math.abs(b.p[1] - my) > 40) continue;
      const p = b.p;
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length, ex = p[j] - p[i], ey = p[j + 1] - p[i + 1], el = Math.hypot(ex, ey);
        if (el < 4.5 || Math.abs((ex * ty - ey * tx) / el) > 0.25) continue;
        const cx = (p[i] + p[j]) / 2, cy = (p[i + 1] + p[j + 1]) / 2;
        // Behind the bank (on land), within 4 m of its line, and along it.
        const back = -((cx - r.ax) * r.nx + (cy - r.ay) * r.ny), along = (cx - r.ax) * tx + (cy - r.ay) * ty;
        // (The bank's runs are short pieces: the edge's middle need only face this one.)
        if (back < -0.2 || back > 4 || along < -0.5 || along > bl + 0.5) continue;
        const half = Math.min(el, 7) / 2 - 0.4;
        if (half < 1.8) continue;
        spots.push({ ox: r.ax + tx * along, oy: r.ay + ty * along, tx, ty, nx: r.nx, ny: r.ny, half, gap: Math.max(0, back), h: b.h ?? 6, y: my });
      }
    }
  }
  spots.sort((a, b) => a.y - b.y);
  const chosen: Spot[] = [];
  // Over water all along its front, clear of the bridges.
  // (Tall enough for a floor, posts and an eave: not against a yard wall's 2.5 m.)
  const clear = (s: Spot) => s.h - 0.4 - (BANK_TOP + 0.35) >= 2.2 && [-s.half - 0.5, 0, s.half + 0.5].every((u) => {
    const x = s.ox + s.tx * u + s.nx * 0.7, y = s.oy + s.ty * u + s.ny * 0.7;
    return terrain.inWater(x, y) && !terrain.deckAt(x, y) && !terrain.deckAt(x + s.tx * 2.5, y + s.ty * 2.5) && !terrain.deckAt(x - s.tx * 2.5, y - s.ty * 2.5);
  });
  for (const s of spots) if (chosen.length < 14 && clear(s) && chosen.every((c) => Math.hypot(c.ox - s.ox, c.oy - s.oy) > 18)) chosen.push(s);
  const g = BANK_TOP;
  chosen.forEach((s, k) => {
    const P = (u: number, v: number, z: number) => [s.ox + s.tx * u + s.nx * v, s.oy + s.ty * u + s.ny * v, z];
    const u0 = -s.half, u1 = s.half, out = 1.0, floor = g + 0.35, eave = Math.min(g + 3.1, s.h - 0.4);
    if (eave - floor < 2.2) return;
    // The floor, from the house's wall out over the water, on brackets.
    batch.box(WOOD_DARK, P, u0, u1, -s.gap, out, floor - 0.14, floor);
    for (let u = u0 + 0.15; u <= u1 - 0.1; u += Math.max(1.2, (u1 - u0 - 0.3) / Math.round((u1 - u0) / 1.6))) {
      batch.box(WOOD_DARK, P, u - 0.06, u + 0.06, 0, out - 0.1, floor - 0.32, floor - 0.14);
      batch.box(WOOD_DARK, P, u - 0.05, u + 0.05, 0.02, 0.14, g - 0.9, floor - 0.14);
    }
    // Balustrade along the front and the ends, its top rail; posts up to the eave.
    batch.panel(rail, P(u0, out - 0.05, floor), P(u1, out - 0.05, floor), P(u1, out - 0.05, floor + 0.85), P(u0, out - 0.05, floor + 0.85), [0, 0, (u1 - u0) / 1.6, 1]);
    for (const u of [u0 + 0.05, u1 - 0.05]) batch.panel(rail, P(u, -s.gap, floor), P(u, out - 0.05, floor), P(u, out - 0.05, floor + 0.85), P(u, -s.gap, floor + 0.85), [0, 0, (out + s.gap) / 1.6, 1]);
    batch.box(WOOD, P, u0, u1, out - 0.1, out + 0.02, floor + 0.85, floor + 0.93);
    const bays = Math.max(2, Math.round((u1 - u0) / 2.2));
    for (let q = 0; q <= bays; q++) { const u = u0 + ((u1 - u0) * q) / bays; batch.box(WOOD_DARK, P, u - 0.07, u + 0.07, out - 0.12, out + 0.02, floor, eave); }
    batch.box(WOOD_DARK, P, u0 - 0.05, u1 + 0.05, out - 0.14, out + 0.04, eave - 0.18, eave);
    // The pent eave, tiled, from the wall out past the posts.
    const wall = -s.gap - 0.02, lip = out + 0.55;
    batch.quad(TILE, P(u0 - 0.3, wall, eave + 0.55), P(u1 + 0.3, wall, eave + 0.55), P(u1 + 0.3, lip, eave), P(u0 - 0.3, lip, eave));
    batch.quad(TILE_UNDER, P(u0 - 0.3, lip, eave - 0.05), P(u1 + 0.3, lip, eave - 0.05), P(u1 + 0.3, wall, eave + 0.48), P(u0 - 0.3, wall, eave + 0.48));
    batch.box(TILE, P, u0 - 0.3, u1 + 0.3, lip - 0.05, lip + 0.04, eave - 0.07, eave + 0.02);
    // Its outline lights: under the eave's lip and along the balustrade's top rail.
    batch.boxM(outline, P, u0 - 0.3, u1 + 0.3, lip - 0.03, lip + 0.02, eave - 0.12, eave - 0.07);
    batch.boxM(outline, P, u0, u1, out + 0.02, out + 0.06, floor + 0.86, floor + 0.92);
    // Lattice windows on the wall behind (a tea room's), leaves about 0.6 m, posts between.
    const a = u0 + 0.3, c = u1 - 0.3, leaves = Math.max(2, Math.round((c - a) / 0.62)), lw = (c - a) / leaves, z0 = floor + 0.15, z1 = eave - 0.3, v = -s.gap + 0.04;
    for (let q = 0; q < leaves; q++) batch.panel(win, P(a + q * lw + 0.03, v, z0), P(a + (q + 1) * lw - 0.03, v, z0), P(a + (q + 1) * lw - 0.03, v, z1), P(a + q * lw + 0.03, v, z1));
    for (let q = 0; q <= leaves; q++) batch.box(WOOD_DARK, P, a + q * lw - 0.04, a + q * lw + 0.04, v - 0.02, v + 0.05, z0 - 0.05, z1 + 0.05);
    // River steps (河埠) down the bank face beside every other one, along the wall, a metre wide.
    if (k % 2 === 0) {
      const sd = 6, rise = (g - (-1.45)) / sd;
      for (let q = 0; q < sd; q++) {
        const ua = u1 + 0.4 + q * 0.32;
        batch.box(STONE, P, ua, ua + 0.32 + (sd - q) * 0.0, 0, 1.0, -1.6, g - rise * (q + 1));
      }
    }
  });
  batch.meshes(group);
  group.userData.count = chosen.length;
  for (const s of chosen) galleryAt.push([s.ox, s.oy, s.half]);
  console.info(`[pingjiang] far bank galleries ${chosen.length} (of ${spots.length} places)`);
  return group;
}


/**
 * 平江路's shop signs, one kind to a shop (一级清单第 10 项「木匾横招、竖招」, B237; pj_commons_05 _21 _26 _28): by the
 * shop's place, its board over the door (about half), or instead an upright board hung out from the wall at the end of
 * its front (竖招), or a cloth banner on a pole (布幌子). Never two: the user's rule (11-27, 11-28) is that a shop with a
 * board over its door hangs no second, upright sign, so the board goes where one of the others takes its place.
 * Run after the shop fronts and before the signs are drawn (main.ts): it edits world.signs. Returns the banners to draw.
 */
export function pingjiangSigns(world: WorldData, shops: Shops): Banner[] {
  const sg = world.signs, looks = world.signLooks ?? (world.signLooks = []), texts = world.signTexts;
  const banners: Banner[] = [];
  const hiddenLook = new Map<number, number>();
  const hide = (k: number) => {
    const l = sg[k + 6];
    let h = hiddenLook.get(l);
    if (h === undefined) { h = looks.length; looks.push({ ...(looks[l] ?? { bg: 'wood', ink: 'gold' }), blade: 1 } as never); hiddenLook.set(l, h); }
    sg[k + 6] = h;
  };
  const lookOf = (bg: string, ink: string) => { looks.push({ bg, ink, font: 'kai', lay: 'vertical' } as never); return looks.length - 1; };
  const darkLook = lookOf('#3a2a1c', '#f3d98b'), woodLook = lookOf('#7a5636', '#f6ead0');
  let upright = 0, cloth = 0;
  for (const s of shops.list) {
    if (!s.look?.pj || s.closed || s.half < 1.2) continue;
    const d = pjDice(s, 6);
    if (d < 0.5) continue;
    // The shop's own boards on this front.
    const mine: number[] = [];
    for (let k = 0; k + 7 < sg.length; k += 8) {
      const mx = (sg[k] + sg[k + 2]) / 2 - s.cx, my = (sg[k + 1] + sg[k + 3]) / 2 - s.cy;
      if (Math.abs(mx * s.ux + my * s.uy) < s.half + 0.3 && Math.abs(mx * s.nx + my * s.ny) < 0.6 && (looks[sg[k + 6]] as { pj?: number })?.pj) mine.push(k);
    }
    if (!mine.length) continue;
    const name = texts[sg[mine[0] + 7]] ?? '';
    const chars = [...name].filter((ch) => /[⺀-鿿]/.test(ch));
    const trade = ((s.look.trade as string | undefined) ?? '').split(/[·、\s]/).find((t) => /^[⺀-鿿]{1,4}$/.test(t)) ?? '';
    const u = s.half - 0.28, P = (v: number) => [s.cx + s.ux * u + s.nx * v, s.cy + s.uy * u + s.ny * v];
    if (d < 0.8 && chars.length >= 2 && chars.length <= 6) {
      // 竖招: an upright board hung out from the wall, the name down both faces.
      for (const k of mine) hide(k);
      let t = texts.indexOf(chars.join(''));
      if (t < 0) { t = texts.length; texts.push(chars.join('')); }
      const L = 0.5, vc = 0.36, bottom = 2.05, height = Math.min(1.25, 0.2 + chars.length * 0.2);
      const r = (v: number) => Math.round(v * 100) / 100;
      for (const side of [1, -1]) {
        const off = side * 0.05;
        const a = [s.cx + s.ux * (u + off) + s.nx * (vc + (side > 0 ? L / 2 : -L / 2)), s.cy + s.uy * (u + off) + s.ny * (vc + (side > 0 ? L / 2 : -L / 2))];
        const b = [s.cx + s.ux * (u + off) + s.nx * (vc + (side > 0 ? -L / 2 : L / 2)), s.cy + s.uy * (u + off) + s.ny * (vc + (side > 0 ? -L / 2 : L / 2))];
        sg.push(r(a[0]), r(a[1]), r(b[0]), r(b[1]), r(bottom), r(height), pjDice(s, 7) < 0.5 ? darkLook : woodLook, t);
      }
      banners.push({ kind: 'bracket', x: P(0)[0], y: P(0)[1], ox: s.nx, oy: s.ny, top: bottom + height, ch: '', blue: false });
      upright++;
    } else {
      // 布幌子: a cloth on a pole out from the wall, the trade's first character on it.
      const ch = (trade || chars.join(''))[0];
      if (!ch) continue;
      for (const k of mine) hide(k);
      banners.push({ kind: 'cloth', x: P(0)[0], y: P(0)[1], ox: s.nx, oy: s.ny, top: 2.95, ch, blue: pjDice(s, 8) < 0.45 });
      cloth++;
    }
  }
  console.info(`[pingjiang] shop signs: ${upright} upright boards, ${cloth} cloth banners instead of boards`);
  return banners;
}

export interface Banner { kind: 'bracket' | 'cloth'; x: number; y: number; ox: number; oy: number; top: number; ch: string; blue: boolean }

/** The upright boards' iron brackets and the banners' poles and cloths. */
export function buildPingjiangBanners(banners: readonly Banner[], heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangBanners';
  const batch = new Batch();
  const mats = new Map<string, THREE.Material>();
  const clothOf = (ch: string, blue: boolean) => {
    const key = ch + (blue ? 'b' : 'w');
    let m = mats.get(key);
    if (!m) {
      const cv = document.createElement('canvas');
      cv.width = 64; cv.height = 160;
      const g = cv.getContext('2d')!;
      g.fillStyle = blue ? '#2f4a6e' : '#e8dfc8'; g.fillRect(0, 0, 64, 160);
      g.fillStyle = blue ? '#f2ede0' : '#3a2a1c';
      g.fillRect(0, 0, 64, 10); g.fillRect(0, 150, 64, 10);
      g.font = 'bold 50px "Kaiti SC", "STKaiti", KaiTi, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(ch, 32, 72);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      m = new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide });
      mats.set(key, m);
    }
    return m;
  };
  for (const b of banners) {
    const g = heightAt(b.x + b.ox * 0.3, b.y + b.oy * 0.3), tx = -b.oy, ty = b.ox;
    const P = (u: number, v: number, z: number) => [b.x + tx * u + b.ox * v, b.y + ty * u + b.oy * v, g + z];
    if (b.kind === 'bracket') {
      // An iron arm out over the board's top, a short stay down to the wall.
      batch.box('#2a2622', P, -0.02, 0.02, 0, 0.64, b.top + 0.02, b.top + 0.06);
      batch.box('#2a2622', P, -0.015, 0.015, 0, 0.03, b.top - 0.35, b.top + 0.06);
    } else {
      // A pole out from the wall, the cloth hung from it, a little way out from the wall.
      batch.box('#5c4430', P, -0.025, 0.025, 0, 0.95, b.top - 0.03, b.top + 0.03);
      batch.panel(clothOf(b.ch, b.blue), P(0, 0.85, b.top - 1.3), P(0, 0.35, b.top - 1.3), P(0, 0.35, b.top - 0.03), P(0, 0.85, b.top - 0.03));
    }
  }
  batch.meshes(group);
  return group;
}


/**
 * The far bank's long white walls on the water (第 6 项, B237; pj_commons_20 _12 _31 _32, 主线 b236 pj-gallery: big
 * stretches of bare white wall): about every 7 m along a house's or yard's wall standing at the water, by place, a small
 * lattice window, a back door (水墙门) with steps down to the water, or a bamboo pole out over the water with washing on it;
 * not within 3 m of a gallery.
 */
export function buildPingjiangBackWalls(world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangBackWalls';
  const { dist } = pingjiangLine(world);
  const { map, glow } = latticeTextures();
  const win = lampLit(new THREE.MeshLambertMaterial({ map, emissive: new THREE.Color('#ffffff'), emissiveMap: glow, emissiveIntensity: 0.45, side: THREE.DoubleSide }), 'pj-backwin');
  const batch = new Batch();
  const dice = (x: number, y: number, k: number) => { const h = Math.sin(Math.round(x * 2) * 12.9898 + Math.round(y * 2) * 78.233 + k * 37.719) * 43758.5453; return h - Math.floor(h); };
  const faces: { ax: number; ay: number; bx: number; by: number; h: number; off?: number }[] = [];
  for (const b of world.buildings) {
    if (!b.p) continue;
    for (let i = 0; i < b.p.length; i += 2) { const j = (i + 2) % b.p.length; faces.push({ ax: b.p[i], ay: b.p[i + 1], bx: b.p[j], by: b.p[j + 1], h: b.h ?? 6 }); }
  }
  const yw = world.yardWalls ?? [];
  // (Yard and street walls are drawn about their line, 0.32 m thick (gardenWalls.ts THICK): their face is half that out.
  // At the line itself the wash and the back doors stood inside the wall, unseen: B237.)
  for (let i = 0; i + 3 < yw.length; i += 4) faces.push({ ax: yw[i], ay: yw[i + 1], bx: yw[i + 2], by: yw[i + 3], h: 2.5, off: WALL_HALF });
  for (const r of streetWallRuns(world)) faces.push({ ...r, h: 3.8, off: WALL_HALF });
  const CLOTH = ['#c8d4e0', '#e9e4d6', '#b85b4c', '#5d7aa0', '#efe9dc', '#7f8f6a'];
  let n = 0;
  for (const f of faces) {
    const L = Math.hypot(f.bx - f.ax, f.by - f.ay);
    if (L < 4) continue;
    const mx = (f.ax + f.bx) / 2, my = (f.ay + f.by) / 2, d = dist(mx, my);
    if (my < -30 || my > 590 || d < 6 || d > 28) continue;
    const tx = (f.bx - f.ax) / L, ty = (f.by - f.ay) / L;
    let nx = -ty, ny = tx;
    if (dist(mx + nx * 3, my + ny * 3) > d) { nx = -nx; ny = -ny; }
    if (dist(mx + nx * 3, my + ny * 3) > d - 2) continue;
    // Standing at the water: water within 2.5 m out.
    let wet = 0;
    for (let k = 0.5; k <= 2.5 && !wet; k += 0.5) if (terrain.inWater(mx + nx * k, my + ny * k)) wet = k;
    if (!wet) continue;
    // (A house's back wall 5–8 m long gets one too, in its middle: B237.)
    const slots = Math.max(L >= 5 ? 1 : 0, Math.floor((L - 1) / 7));
    for (let q = 0; q < slots; q++) {
      const c = (L - (slots - 1) * 7) / 2 + q * 7, x = f.ax + tx * c + nx * (f.off ?? 0), y = f.ay + ty * c + ny * (f.off ?? 0);
      if (galleryAt.some(([gx, gy, gh]) => Math.hypot(gx - x, gy - y) < gh + 3)) continue;
      let w = 0;
      for (let k = 0.3; k <= 3 && !w; k += 0.3) if (terrain.inWater(x + nx * k, y + ny * k)) w = k;
      if (!w) continue;
      const g = terrain.heightAt(x + nx * Math.max(0.2, w - 0.4), y + ny * Math.max(0.2, w - 0.4));
      const P = (u: number, v: number, z: number) => [x + tx * u + nx * v, y + ty * u + ny * v, g + z];
      const pick = dice(x, y, 1);
      if (pick < 0.45 && f.h >= 3) {
        // A small lattice window, a timber frame round it.
        const z0 = Math.min(1.5, f.h - 1.5), z1 = z0 + 0.8;
        batch.panel(win, P(-0.35, 0.04, z0), P(0.35, 0.04, z0), P(0.35, 0.04, z1), P(-0.35, 0.04, z1));
        batch.box('#5c4231', P, -0.42, 0.42, 0.01, 0.07, z0 - 0.08, z0);
        batch.box('#5c4231', P, -0.42, 0.42, 0.01, 0.07, z1, z1 + 0.08);
        for (const u of [-0.42, 0.34]) batch.box('#5c4231', P, u, u + 0.08, 0.01, 0.07, z0, z1);
      } else if (pick < 0.75) {
        // A back door onto the water (水墙门), granite jambs, steps down the bank face beside it.
        batch.box('#4a3426', P, -0.45, 0.45, 0.01, 0.06, 0, 1.9);
        batch.box(STONE, P, -0.58, -0.45, 0.0, 0.1, 0, 2.0);
        batch.box(STONE, P, 0.45, 0.58, 0.0, 0.1, 0, 2.0);
        batch.box(STONE, P, -0.58, 0.58, 0.0, 0.12, 1.9, 2.05);
        const sd = 6, rise = (g + 1.45) / sd;
        for (let k = 0; k < sd; k++) batch.box(STONE, P, -0.5, 0.5, w + k * 0.3, w + (k + 1) * 0.3, -1.6 - g, -rise * (k + 1));
      } else {
        // A bamboo pole out over the water from the wall, washing on it.
        const z = Math.min(2.6, f.h - 0.5);
        batch.box('#a89a6a', P, -0.025, 0.025, 0, w + 1.4, z - 0.025, z + 0.025);
        for (let k = 0; k < 3; k++) {
          const v0 = w - 0.2 + k * 0.5, c = CLOTH[Math.floor(dice(x, y, 2 + k) * CLOTH.length)], hh = 0.5 + dice(x, y, 5 + k) * 0.35;
          batch.box(c, P, -0.25, 0.25, v0, v0 + 0.02, z - hh, z - 0.02);
        }
      }
      n++;
    }
  }
  batch.meshes(group);
  console.info(`[pingjiang] far bank back-wall things ${n}`);
  group.userData.count = n;
  return group;
}

// ----- 平江路's north gate (潘儒巷口, 第 14 项; pj_commons_39 _40, pj_pano_北段) -----

/** Where it stands: on 平江路 a few metres north of 东潘儒巷's mouth (400, 789). */
const GATE_AT = [399.1, 801];
/** Opening half width, springing, the pointed arch's rise; the wall's top, half thickness. */
const GATE = { hw: 1.55, spring: 2.45, rise: 1.0, top: 5.0, half: 0.26 };
const PLASTER = '#cfccc3', PLASTER_DARK = '#a9a69d', COPE = '#3d4041', COPE_UNDER = '#55575a';

/** The stone tablet over the opening: 平江路 read right to left in three panels, cut into grey granite. */
function gateTabletTexture(): THREE.CanvasTexture {
  const W = 768, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#8f8c83';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#6f6c65'; g.lineWidth = 14;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = '#9b988f';
  g.fillRect(28, 28, W - 56, H - 56);
  g.strokeStyle = '#77746c'; g.lineWidth = 4;
  for (const x of [W / 3, (2 * W) / 3]) { g.beginPath(); g.moveTo(x, 28); g.lineTo(x, H - 28); g.stroke(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${H * 0.56}px "STKaiti", "KaiTi", "Kaiti SC", serif`;
  ['路', '江', '平'].forEach((ch, k) => {
    g.fillStyle = '#c7c3b8'; g.fillText(ch, (W / 3) * (k + 0.5) + 3, H / 2 + 5);
    g.fillStyle = '#3c3a36'; g.fillText(ch, (W / 3) * (k + 0.5), H / 2 + 2);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A white square with a black key-fret spiral: the coping's turned-up ends (pj_commons_39 _40). */
function gateCurlTexture(): THREE.CanvasTexture {
  const S = 64, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#e4e2dc'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#26282a'; g.lineWidth = 6;
  g.beginPath();
  g.moveTo(14, 50); g.lineTo(50, 50); g.lineTo(50, 14); g.lineTo(14, 14); g.lineTo(14, 38); g.lineTo(38, 38); g.lineTo(38, 26); g.lineTo(26, 26);
  g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The white plastered wall across 平江路's north end at 潘儒巷 with a slightly pointed brick arch through it, a stone
 * tablet over it cut with 平江路 (read right to left), and a tiled coping on top: a row of drip tiles along each eave,
 * the two ends turned up in white squares with a black spiral (pj_commons_39 2015, _40 2017; 第 14 项, ISSUES B238).
 * It runs from the houses' fronts on the east to the river's coping on the west, as the real one runs house to house.
 */
export function buildPingjiangGate(world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'pingjiangGate';
  const colliders: number[] = [];
  group.userData.colliders = colliders;
  // The street's line there, from the road data.
  let best: { d: number; x: number; y: number; tx: number; ty: number } | null = null;
  world.roads.forEach((r) => {
    if (world.names[r.n] !== '平江路') return;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], ay = r.p[i + 1], bx = r.p[i + 2], by = r.p[i + 3], L = Math.hypot(bx - ax, by - ay);
      if (L < 0.5) continue;
      const tx = (bx - ax) / L, ty = (by - ay) / L, s = Math.max(0, Math.min(L, (GATE_AT[0] - ax) * tx + (GATE_AT[1] - ay) * ty));
      const x = ax + tx * s, y = ay + ty * s, d = Math.hypot(x - GATE_AT[0], y - GATE_AT[1]);
      if (!best || d < best.d) best = { d, x, y, tx, ty };
    }
  });
  if (!best || (best as { d: number }).d > 3) { console.warn('[pingjiang] gate: 平江路 not found'); return group; }
  const { x: ox, y: oy } = best as { x: number; y: number };
  let { tx, ty } = best as { tx: number; ty: number };
  if (ty < 0) { tx = -tx; ty = -ty; }
  // u across the street (east +), w along it (north +).
  const ux = ty, uy = -tx;
  const inHouse = (x: number, y: number) => world.buildings.some((b) => {
    const p = b.p;
    if (!p || Math.abs(p[0] - x) > 40 || Math.abs(p[1] - y) > 40) return false;
    let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
    }
    return c;
  });
  const blocked = (u: number) => [-GATE.half, GATE.half].some((w) => {
    const x = ox + ux * u + tx * w, y = oy + uy * u + ty * w;
    return terrain.inWater(x, y) || inHouse(x, y);
  });
  let uE = GATE.hw + 0.6, uW = -(GATE.hw + 0.6);
  while (uE < 7 && !blocked(uE + 0.1)) uE += 0.1;
  while (uW > -7 && !blocked(uW - 0.1)) uW -= 0.1;
  // (On the river side, the wall stops on the coping, a step short of the water.)
  if (terrain.inWater(ox + ux * (uW - 0.1), oy + uy * (uW - 0.1))) uW += 0.15;
  else uW -= 0.1;
  uE += 0.1;
  const g0 = terrain.heightAt(ox, oy);
  const P = (u: number, w: number, z: number) => [ox + ux * u + tx * w, oy + uy * u + ty * w, g0 + z];
  const batch = new Batch();
  const { hw, spring, rise, top, half } = GATE;
  const arch = (u: number) => spring + rise * Math.pow(Math.max(0, 1 - Math.abs(u) / hw), 0.62);
  // The wall in strips across: solid outside the opening, above the arch inside it.
  const cuts = new Set<number>([uW, uE, -hw, hw]);
  for (let k = 1; k < 16; k++) cuts.add(-hw + (2 * hw * k) / 16);
  for (let u = Math.ceil(uW); u < uE; u += 1) cuts.add(u);
  const us = [...cuts].filter((u) => u >= uW && u <= uE).sort((a, b) => a - b);
  const BASE = -0.3;
  for (let i = 0; i + 1 < us.length; i++) {
    const a = us[i], b = us[i + 1], mid = (a + b) / 2, open = Math.abs(mid) < hw;
    const za = open ? arch(a) : BASE, zb = open ? arch(b) : BASE;
    for (const w of [-half, half]) {
      batch.quad(PLASTER, P(a, w, za), P(b, w, zb), P(b, w, top), P(a, w, top));
      // A dark band of damp at the foot, as both photos show.
      if (!open) batch.quad(PLASTER_DARK, P(a, w * 1.004, BASE), P(b, w * 1.004, BASE), P(b, w * 1.004, 0.45), P(a, w * 1.004, 0.45));
    }
    if (open) batch.quad(PLASTER_DARK, P(a, -half, za), P(b, -half, zb), P(b, half, zb), P(a, half, za));
  }
  // The jambs, the two ends, and a thin brick ring round the arch's face.
  for (const s of [-1, 1]) batch.quad(PLASTER_DARK, P(s * hw, -half, BASE), P(s * hw, half, BASE), P(s * hw, half, spring), P(s * hw, -half, spring));
  for (const u of [uW, uE]) batch.quad(PLASTER, P(u, -half, BASE), P(u, half, BASE), P(u, half, top), P(u, -half, top));
  for (let k = 0; k < 16; k++) {
    const a = -hw + (2 * hw * k) / 16, b = a + (2 * hw) / 16;
    for (const w of [-half - 0.01, half + 0.01]) batch.quad('#8d8980', P(a, w, arch(a)), P(b, w, arch(b)), P(b, w, arch(b) + 0.09), P(a, w, arch(a) + 0.09));
  }
  // The coping: a grey tiled ridge over a band, drip tiles hanging off both eaves, the ends turned up.
  const over = 0.3;
  batch.box(COPE_UNDER, P, uW - 0.08, uE + 0.08, -half - over, half + over, top, top + 0.12);
  batch.box(COPE, P, uW - 0.06, uE + 0.06, -half - over * 0.6, half + over * 0.6, top + 0.12, top + 0.34);
  batch.box(COPE, P, uW, uE, -0.12, 0.12, top + 0.34, top + 0.5);
  for (let u = uW + 0.12; u < uE - 0.1; u += 0.26) {
    for (const s of [-1, 1]) {
      const w = s * (half + over);
      batch.quad('#2f3233', P(u - 0.1, w, top - 0.06), P(u + 0.1, w, top - 0.06), P(u + 0.12, w, top + 0.12), P(u - 0.12, w, top + 0.12));
    }
  }
  const curl = new THREE.MeshLambertMaterial({ map: gateCurlTexture(), side: THREE.DoubleSide });
  for (const [u0, u1] of [[uW - 0.1, uW + 0.3], [uE - 0.3, uE + 0.1]]) {
    for (const w of [-0.13, 0.13]) batch.panel(curl, P(u0, w, top + 0.34), P(u1, w, top + 0.34), P(u1, w, top + 0.74), P(u0, w, top + 0.74));
    batch.box(COPE, P, u0, u1, -0.12, 0.12, top + 0.5, top + 0.74);
  }
  // The tablet, set in a moulded frame on both faces (both photos are from the north; the south face the same).
  const tab = new THREE.MeshLambertMaterial({ map: gateTabletTexture() });
  const tw = 1.35, t0 = arch(0) + 0.32, t1 = t0 + 0.9;
  for (const s of [-1, 1]) {
    const w = s * (half + 0.05);
    batch.box('#77746c', P, -tw - 0.08, tw + 0.08, s < 0 ? -half - 0.05 : half, s < 0 ? -half : half + 0.05, t0 - 0.08, t1 + 0.08);
    // Seen from its own side the characters read 平江路 right to left: u runs east, so the north face (+w) runs u east
    // to west as the picture's left to right.
    if (s > 0) batch.panel(tab, P(tw, w + 0.002, t0), P(-tw, w + 0.002, t0), P(-tw, w + 0.002, t1), P(tw, w + 0.002, t1));
    else batch.panel(tab, P(-tw, w - 0.002, t0), P(tw, w - 0.002, t0), P(tw, w - 0.002, t1), P(-tw, w - 0.002, t1));
  }
  batch.meshes(group);
  // Colliders: the two piers (the opening walkable).
  for (const [a, b] of [[uW, -hw], [hw, uE]]) {
    const c = [P(a, -half, 0), P(b, -half, 0), P(b, half, 0), P(a, half, 0)];
    for (let k = 0; k < 4; k++) colliders.push(c[k][0], c[k][1], c[(k + 1) % 4][0], c[(k + 1) % 4][1], top);
  }
  console.info(`[pingjiang] north gate ${(uE - uW).toFixed(1)} m across at (${ox.toFixed(1)}, ${oy.toFixed(1)})`);
  return group;
}
