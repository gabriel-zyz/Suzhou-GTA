import * as THREE from 'three';
import type { WorldData } from './types';
import { MeshBuilder, addFlatPolygon, addRibbon, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import {
  ARCH_SPRING, BANK_TOP, DECK_SKIN, SKIRT, WATER_LEVEL, archUnderside, deckHeight, sampleAt, type Arch, type BankRun, type Deck, type Terrain,
} from './terrain';

// Sunken canals: the ground and street surfaces skip every pixel where the
// street plane (y = 0) lies over water, via a stencil mask drawn first. What
// shows through the hole is a water plane 1.5 m down and the stone
// embankment walls (石驳岸) that line each canal. Bridges are built over the
// crossings Terrain found.

/** Stencil value marking pixels where the street plane lies over water. */
export const WATER_STENCIL = 1;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
const PAVING_BAY = FACADE_LAYOUT[Facade.Paving].bay;
/** Keeps facade v coordinates positive below street level. */
const V0 = 3;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

// Near-white tints over the stone atlas tiles.
const TINT = {
  wall: new THREE.Color('#ece8df'),
  damp: new THREE.Color('#a3aa93'), // moss and water marks near the waterline
  coping: new THREE.Color('#f7f4ec'),
  deck: new THREE.Color('#ffffff'),
  parapet: new THREE.Color('#f3f0e8'),
  ring: new THREE.Color('#fffcf4'), // arch ring stones (券石)
  barrel: new THREE.Color('#bdb9ae'), // the shaded vault
};

function stone(u0: number, u1: number, y0: number, y1: number, seed: number): Surface {
  return { kind: Facade.Stone, seed, uv: [[u0, y0 + V0], [u1, y0 + V0], [u1, y1 + V0], [u0, y1 + V0]] };
}

/** Rim of a canal: the wall down to below the water, and coping stones along the top. */
function addBank(b: MeshBuilder, r: BankRun, seed: number, u0: number): void {
  const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
  const u1 = u0 + len / STONE_BAY;
  const facing = v3(r.nx, r.ny);
  const top = r.underDeck ? 0 : BANK_TOP;
  const damp = WATER_LEVEL + 0.45, foot = WATER_LEVEL - 0.35;
  const A = (y: number, o = 0) => v3(r.ax - r.nx * o, r.ay - r.ny * o, y);
  const B = (y: number, o = 0) => v3(r.bx - r.nx * o, r.by - r.ny * o, y);
  b.quad(A(foot), B(foot), B(damp), A(damp), TINT.damp, facing, stone(u0, u1, foot, damp, seed));
  b.quad(A(damp), B(damp), B(top), A(top), TINT.wall, facing, stone(u0, u1, damp, top, seed));
  if (r.underDeck) return;
  // Coping stones, chamfered down to the street on the land side.
  const w = 0.45;
  b.quad(A(top), B(top), B(0.02, w), A(0.02, w), TINT.coping, UP, stone(u0, u1, 0, w, seed + 1));
}

/** Box standing on the deck frame at (cx, cy), with its length along (tx, ty). */
function addBox(
  b: MeshBuilder, cx: number, cy: number, tx: number, ty: number, halfAlong: number, halfAcross: number,
  y0: number, y1: number, color: THREE.Color, seed: number,
): void {
  const nx = -ty, ny = tx;
  const P = (a: number, l: number, y: number) => v3(cx + tx * a + nx * l, cy + ty * a + ny * l, y);
  const a = halfAlong, l = halfAcross;
  const ua = (2 * a) / STONE_BAY, ul = (2 * l) / STONE_BAY;
  b.quad(P(-a, -l, y0), P(a, -l, y0), P(a, -l, y1), P(-a, -l, y1), color, v3(-nx, -ny), stone(0, ua, y0, y1, seed));
  b.quad(P(a, -l, y0), P(a, l, y0), P(a, l, y1), P(a, -l, y1), color, v3(tx, ty), stone(0, ul, y0, y1, seed));
  b.quad(P(a, l, y0), P(-a, l, y0), P(-a, l, y1), P(a, l, y1), color, v3(nx, ny), stone(0, ua, y0, y1, seed));
  b.quad(P(-a, l, y0), P(-a, -l, y0), P(-a, -l, y1), P(-a, l, y1), color, v3(-tx, -ty), stone(0, ul, y0, y1, seed));
  b.quad(P(-a, -l, y1), P(a, -l, y1), P(a, l, y1), P(-a, l, y1), color, UP, stone(0, ua, 0, 2 * l, seed));
}

/** Distances along a deck where geometry needs a vertex. */
function deckStations(d: Deck): number[] {
  const L = d.line.length;
  const st = [0, L, d.s0, d.s1, ...d.line.cum];
  const step = d.arched ? Math.min(1.5, L / 12) : 3;
  for (let s = step; s < L; s += step) st.push(s);
  // Denser near the springings, where the arch curve is steep.
  for (const a of d.arches) {
    const steps = Math.min(Math.max(Math.round(a.half * 1.6), 6), 12);
    for (let k = 0; k <= steps; k++) st.push(a.m - a.half * Math.cos((k / steps) * Math.PI));
  }
  for (const r of d.rails) st.push(...r);
  st.sort((a, b) => a - b);
  const out: number[] = [];
  for (const s of st) {
    const c = Math.min(Math.max(s, 0), L);
    if (!out.length || c - out[out.length - 1] > 0.02) out.push(c);
  }
  return out;
}

/**
 * A bridge over one deck: paving on top, stone side walls with the arch
 * openings cut out, the vaults under them, and parapets with posts (望柱).
 * Flat decks get a slab on piers and low rails instead.
 */
function addDeck(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck, seed: number): void {
  const L = d.line.length;
  const st = deckStations(d);
  const n = st.length;
  const px: number[] = [], py: number[] = [], tx: number[] = [], ty: number[] = [], top: number[] = [];
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  for (const s of st) {
    sampleAt(d.line, s, t0);
    // Average the tangents either side so walls don't crack at polyline bends.
    sampleAt(d.line, Math.max(0, s - 0.05), t1);
    let ax = t0[2] + t1[2], ay = t0[3] + t1[3];
    sampleAt(d.line, Math.min(L, s + 0.05), t1);
    ax += t1[2];
    ay += t1[3];
    const al = Math.hypot(ax, ay) || 1;
    px.push(t0[0]);
    py.push(t0[1]);
    tx.push(ax / al);
    ty.push(ay / al);
    top.push(deckHeight(d, s) + DECK_SKIN);
  }
  // Left normal is (-ty, tx); `lat` > 0 is to the left of the deck direction.
  const P = (i: number, lat: number, y: number) => v3(px[i] - ty[i] * lat, py[i] + tx[i] * lat, y);
  const thick = d.arched ? 0.26 : 0.18;
  const outer = d.hw + thick, inner = d.hw - 0.02;
  const slab = 0.45;
  const inRail = (side: number, s: number) => {
    const r = d.rails[side];
    for (let i = 0; i < r.length; i += 2) if (s > r[i] && s < r[i + 1]) return true;
    return false;
  };
  const archAt = (s: number): Arch | undefined => d.arches.find((a) => Math.abs(s - a.m) < a.half);
  const wet = (s: number) => s > d.s0 && s < d.s1;
  const bottom = (s: number, arch: Arch | undefined, i: number) => {
    if (arch) return archUnderside(arch, st[i]) ?? ARCH_SPRING;
    if (!wet(s)) return -0.3;
    return d.arched ? ARCH_SPRING : top[i] - slab;
  };

  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    // Each piece goes in the chunk it stands in, so long decks don't bloat one chunk's bounds.
    const b = chunkAt((px[i] + px[j]) / 2, (py[i] + py[j]) / 2);
    const sa = st[i], sb = st[j], sm = (sa + sb) / 2;
    const arch = d.arched ? archAt(sm) : undefined;
    const ua = sa / STONE_BAY, ub = sb / STONE_BAY;
    // Paving slabs laid across the deck.
    b.quad(P(i, outer, top[i]), P(i, -outer, top[i]), P(j, -outer, top[j]), P(j, outer, top[j]), TINT.deck, UP, {
      kind: Facade.Paving, seed, uv: [[outer / PAVING_BAY, sa], [-outer / PAVING_BAY, sa], [-outer / PAVING_BAY, sb], [outer / PAVING_BAY, sb]],
    });
    const ya = bottom(sm, arch, i), yb = bottom(sm, arch, j);
    for (const side of [0, 1]) {
      const sg = side === 0 ? 1 : -1;
      const rail = inRail(side, sm) ? d.rail : 0;
      const ta = top[i] + rail, tb = top[j] + rail;
      const out = v3(-ty[i] * sg, tx[i] * sg);
      if (arch) {
        // A band of lighter ring stones around the opening.
        const ra = Math.min(ya + 0.35, top[i]), rb = Math.min(yb + 0.35, top[j]);
        b.quad(P(i, sg * outer, ya), P(j, sg * outer, yb), P(j, sg * outer, rb), P(i, sg * outer, ra), TINT.ring, out, stone(ua, ub, ya, ra, seed + 2));
        b.quad(P(i, sg * outer, ra), P(j, sg * outer, rb), P(j, sg * outer, tb), P(i, sg * outer, ta), TINT.wall, out, stone(ua, ub, ra, ta, seed));
      } else {
        b.quad(P(i, sg * outer, ya), P(j, sg * outer, yb), P(j, sg * outer, tb), P(i, sg * outer, ta), TINT.wall, out, stone(ua, ub, ya, ta, seed));
      }
      if (!rail && d.arched) {
        // Past the parapets, the low ends of the hump slope down to the street at the sides.
        const up = out.clone().add(UP);
        b.quad(P(i, sg * outer, top[i]), P(j, sg * outer, top[j]), P(j, sg * (d.hw + SKIRT), 0.03), P(i, sg * (d.hw + SKIRT), 0.03), TINT.deck, up, {
          kind: Facade.Paving, seed, uv: [[0, sa], [0, sb], [(SKIRT - thick) / PAVING_BAY, sb], [(SKIRT - thick) / PAVING_BAY, sa]],
        });
      }
      if (rail) {
        const inward = out.clone().negate();
        b.quad(P(i, sg * inner, top[i]), P(j, sg * inner, top[j]), P(j, sg * inner, tb), P(i, sg * inner, ta), TINT.parapet, inward, stone(ua, ub, top[i], ta, seed + 3));
        b.quad(P(i, sg * inner, ta), P(j, sg * inner, tb), P(j, sg * outer, tb), P(i, sg * outer, ta), TINT.parapet, UP, stone(ua, ub, 0, thick, seed + 3));
      }
    }
    if (arch) {
      // The vault, facing into the opening.
      const toward = v3(tx[i] * (arch.m - sm), ty[i] * (arch.m - sm), ARCH_SPRING - (ya + yb) / 2);
      b.quad(P(i, outer, ya), P(i, -outer, ya), P(j, -outer, yb), P(j, outer, yb), TINT.barrel, toward, stone(-outer / STONE_BAY, outer / STONE_BAY, sa, sb, seed + 4));
    } else if (!d.arched && wet(sm)) {
      b.quad(P(i, outer, ya), P(i, -outer, ya), P(j, -outer, yb), P(j, outer, yb), TINT.barrel, DOWN);
    }
  }

  // Ends of the deck where it meets the street.
  for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
    const facing = v3(tx[i] * dir, ty[i] * dir);
    chunkAt(px[i], py[i]).quad(P(i, outer, -0.3), P(i, -outer, -0.3), P(i, -outer, top[i]), P(i, outer, top[i]), TINT.wall, facing, stone(0, (2 * outer) / STONE_BAY, -0.3, top[i], seed));
  }

  // Parapet ends and posts.
  const tmp = [0, 0, 0, 0];
  const postTop = d.arched ? 0.26 : 0.12;
  const postHalf = d.arched ? 0.18 : 0.12;
  for (const side of [0, 1]) {
    const sg = side === 0 ? 1 : -1;
    const r = d.rails[side];
    for (let k = 0; k < r.length; k += 2) {
      const ra = r[k], rb = r[k + 1];
      if (rb - ra < 0.4) continue;
      const count = Math.max(2, Math.round((rb - ra) / (d.arched ? 3 : 2.5)) + 1);
      for (let c = 0; c < count; c++) {
        const s = ra + postHalf + ((rb - ra - 2 * postHalf) * c) / (count - 1);
        sampleAt(d.line, s, tmp);
        const lat = (sg * (inner + outer)) / 2;
        const h = deckHeight(d, s) + DECK_SKIN;
        addBox(chunkAt(tmp[0], tmp[1]), tmp[0] - tmp[3] * lat, tmp[1] + tmp[2] * lat, tmp[2], tmp[3], postHalf, (outer - inner) / 2 + 0.03, h - 0.05, h + d.rail + postTop, TINT.parapet, seed + 5);
      }
    }
  }

  // Flat slabs rest on stone piers.
  if (!d.arched && d.s1 - d.s0 > 5) {
    for (let s = d.s0 + 2; s < d.s1 - 1.5; s += 4) {
      sampleAt(d.line, s, tmp);
      addBox(chunkAt(tmp[0], tmp[1]), tmp[0], tmp[1], tmp[2], tmp[3], 0.25, outer - 0.15, ARCH_SPRING, DECK_SKIN + deckHeight(d, s) - slab, TINT.wall, seed + 6);
    }
  }
}

/** Water surface with a gentle animated ripple in its normals. */
function waterMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#436f6c', roughness: 0.16, metalness: 0.08 });
  const time = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWaterXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWaterXZ;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 p = vWaterXZ;
          vec2 slope = vec2(
            cos(p.x * 1.3 + uTime * 1.1) * 0.6 + cos(p.x * 0.47 + p.y * 0.61 + uTime * 0.7) * 0.4,
            cos(p.y * 1.1 - uTime * 0.9) * 0.6 + cos(p.x * 0.53 - p.y * 0.39 + uTime * 0.8) * 0.4);
          normal = normalize(normal + (viewMatrix * vec4(slope.x * 0.05, 0.0, slope.y * 0.05, 0.0)).xyz);
        }`,
      );
  };
  material.userData.time = time;
  return material;
}

/** The water: a stencil mask that cuts the canals out of the ground, and the water surface below. */
export function buildCanals(world: WorldData): THREE.Group {
  const group = new THREE.Group();
  group.name = 'canals';

  // Stencil mask of the water areas at street level; the ground skips these pixels.
  const mask = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  for (const w of world.water.polys) addFlatPolygon(mask, w.p, w.hl, 0, white);
  for (const l of world.water.lines) addRibbon(mask, l.p, l.w, 0, white);
  const maskGeometry = new THREE.BufferGeometry();
  maskGeometry.setAttribute('position', mask.build().getAttribute('position'));
  maskGeometry.computeBoundingSphere();
  const maskMesh = new THREE.Mesh(maskGeometry, new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: WATER_STENCIL,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  }));
  maskMesh.name = 'water-mask';
  // After the sky, before anything that tests the stencil.
  maskMesh.renderOrder = -0.5;
  group.add(maskMesh);

  // One plane under the whole city: it only shows through the holes.
  const { minX, minY, maxX, maxY } = world.bounds;
  const margin = 400;
  const material = waterMaterial();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX + margin, maxY - minY + margin), material);
  water.rotation.x = -Math.PI / 2;
  water.position.set((minX + maxX) / 2, WATER_LEVEL, -(minY + maxY) / 2);
  water.receiveShadow = true;
  water.name = 'water';
  water.onBeforeRender = () => (material.userData.time.value = performance.now() / 1000);
  group.add(water);

  for (const child of group.children) {
    child.updateMatrix();
    child.matrixAutoUpdate = false;
  }
  return group;
}

/** Embankment walls and bridges, written into the building chunks (they share the facade material). */
export function addCanalStone(terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const before = new Map<MeshBuilder, number>();
  const at = (x: number, y: number) => {
    const b = chunkAt(x, y);
    if (!before.has(b)) before.set(b, b.triangleCount);
    return b;
  };
  terrain.banks.forEach((r, i) => {
    // Short pieces, each in its own chunk, keep chunk bounds tight for culling.
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    const pieces = Math.max(1, Math.ceil(len / 20));
    const u0 = ((r.ax + r.ay) % 7) / STONE_BAY;
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces, t1 = (k + 1) / pieces;
      const piece = { ...r, ax: r.ax + (r.bx - r.ax) * t0, ay: r.ay + (r.by - r.ay) * t0, bx: r.ax + (r.bx - r.ax) * t1, by: r.ay + (r.by - r.ay) * t1 };
      addBank(at((piece.ax + piece.bx) / 2, (piece.ay + piece.by) / 2), piece, i % 4093, u0 + (len * t0) / STONE_BAY);
    }
  });
  terrain.decks.forEach((d, i) => addDeck(at, d, (i * 7919) % 4093));
  let triangles = 0;
  for (const [b, n] of before) triangles += b.triangleCount - n;
  const arched = terrain.decks.filter((d) => d.arched).length;
  console.info(`[canals] ${terrain.banks.length} bank runs, ${arched} arch bridges, ${terrain.decks.length - arched} flat decks, ${triangles} triangles`);
}
