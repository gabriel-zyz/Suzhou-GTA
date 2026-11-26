import * as THREE from 'three';
import { BLOOMS, MeshBuilder, addBloom, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade, HEDGE_GAIN } from './facadeAtlas';
import { REAL_GREENS, REAL_HEDGE, hedgeRun } from './realGreens';
import { VIADUCT_SKIN } from './surfaceLevels';
import { BARRIER, CLEARANCE, CUT_WALL, GIRDER, PIER_SIZE, WATER_LEVEL, sampleAt, viaductHeight, type Pier, type Terrain, type Viaduct } from './terrain';

// Expressway viaducts (高架): a concrete deck with crash barriers on a box
// girder, carried on piers; the ramps down to the street are solid
// embankments between retaining walls. Written into the building chunks like
// the canal stonework, so they cost no extra draw calls.

/** Road surface above the walking height, like the street ribbons. */
const SKIN = VIADUCT_SKIN;
/** Barrier thickness beyond the carriageway edge. */
const BW = 0.45;
/** Deck slab thickness at its cantilevered edges. */
const SLAB = 0.45;
/** Box girder half width, as a share of the deck's half width. */
const WEB = 0.62;

const COLOR = {
  asphalt: new THREE.Color('#5c5e62'),
  barrier: new THREE.Color('#d9d6cd'),
  side: new THREE.Color('#c7c3b9'),
  soffit: new THREE.Color('#8d8a83'),
  pier: new THREE.Color('#bebab1'),
  cap: new THREE.Color('#b3afa6'),
  paint: new THREE.Color('#e4e4dc'),
  /** 东吴桥 (R43, 全景 2017-05): pale green balustrade, a yellow centre line, black lamps, a pale kerb strip. */
  balustrade: new THREE.Color('#a9bfa3'),
  yellow: new THREE.Color('#d8b23a'),
  lamp: new THREE.Color('#26282a'),
  glass: new THREE.Color('#e9e2c6'),
  kerb: new THREE.Color('#a8a49b'),
};
/** 东吴桥's balustrade: posts this far apart, so tall, the balusters between them this far apart; its kerb strip. */
const TOWN = { post: 2.4, height: 1.05, baluster: 0.32, kerb: 0.55, kerbUp: 0.15, lamps: 26 };
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/** Distances along a viaduct that need a vertex: every few metres, bends, and where the ramp clears the ground. */
function stations(v: Viaduct): number[] {
  const L = v.line.length;
  const st = [0, L, ...v.line.cum];
  for (let s = 3; s < L; s += 3) st.push(s);
  // Where the height crosses CLEARANCE, found per segment of the height profile.
  for (let i = 0; i + 1 < v.h.length; i++) {
    const a = v.h[i], b = v.h[i + 1];
    if ((a < CLEARANCE) !== (b < CLEARANCE)) st.push(v.line.cum[i] + ((CLEARANCE - a) / (b - a)) * (v.line.cum[i + 1] - v.line.cum[i]));
  }
  st.sort((a, b) => a - b);
  const out: number[] = [];
  for (const s of st) {
    const c = Math.min(Math.max(s, 0), L);
    if (!out.length || c - out[out.length - 1] > 0.05) out.push(c);
  }
  return out;
}

function addViaduct(chunkAt: (x: number, y: number) => MeshBuilder, terrain: Terrain, v: Viaduct, vi: number): void {
  const st = stations(v);
  const n = st.length;
  const px: number[] = [], py: number[] = [], tx: number[] = [], ty: number[] = [], h: number[] = [];
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  const L = v.line.length;
  for (const s of st) {
    sampleAt(v.line, s, t0);
    // Average the tangents either side so the sides don't crack at bends.
    sampleAt(v.line, Math.max(0, s - 0.05), t1);
    let ax = t0[2] + t1[2], ay = t0[3] + t1[3];
    sampleAt(v.line, Math.min(L, s + 0.05), t1);
    ax += t1[2];
    ay += t1[3];
    const al = Math.hypot(ax, ay) || 1;
    px.push(t0[0]);
    py.push(t0[1]);
    tx.push(ax / al);
    ty.push(ay / al);
    h.push(viaductHeight(v, s));
  }
  // `lat` > 0 is left of the direction of travel.
  const P = (i: number, lat: number, y: number) => v3(px[i] - ty[i] * lat, py[i] + tx[i] * lat, y);
  const hw = v.hw, edge = hw + BW, web = hw * WEB;
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    const b = chunkAt((px[i] + px[j]) / 2, (py[i] + py[j]) / 2);
    const ta = h[i] + SKIN, tb = h[j] + SKIN;
    const hm = (h[i] + h[j]) / 2;
    const solid = hm < CLEARANCE;
    b.quad(P(i, edge, ta), P(i, -edge, ta), P(j, -edge, tb), P(j, edge, tb), COLOR.asphalt, UP);
    for (const sg of [1, -1]) {
      const out = v3(-ty[i] * sg, tx[i] * sg);
      const mx = (px[i] + px[j]) / 2 - ((ty[i] + ty[j]) / 2) * sg * hw, my = (py[i] + py[j]) / 2 + ((tx[i] + tx[j]) / 2) * sg * hw;
      const barrier = Math.max(h[i], h[j]) >= 0.35 && !terrain.barrierOpen(vi, mx, my, hm);
      const ra = ta + (barrier && !v.town ? BARRIER : 0), rb = tb + (barrier && !v.town ? BARRIER : 0);
      if (v.town) {
        // A pale kerb strip along the edge, the balustrade's rails on it (posts and balusters below).
        const k0 = sg * (hw - TOWN.kerb), up = TOWN.kerbUp;
        b.quad(P(i, k0, ta), P(j, k0, tb), P(j, k0, tb + up), P(i, k0, ta + up), COLOR.kerb, out.clone().negate());
        b.quad(P(i, k0, ta + up), P(j, k0, tb + up), P(j, sg * edge, tb + up), P(i, sg * edge, ta + up), COLOR.kerb, UP);
        if (barrier) {
          const lat = sg * (edge - 0.12);
          for (const [y0, y1] of [[TOWN.height - 0.1, TOWN.height], [up + 0.12, up + 0.22]]) {
            b.quad(P(i, lat - sg * 0.08, ta + y0), P(j, lat - sg * 0.08, tb + y0), P(j, lat - sg * 0.08, tb + y1), P(i, lat - sg * 0.08, ta + y1), COLOR.balustrade, out.clone().negate());
            b.quad(P(i, lat + sg * 0.08, ta + y0), P(j, lat + sg * 0.08, tb + y0), P(j, lat + sg * 0.08, tb + y1), P(i, lat + sg * 0.08, ta + y1), COLOR.balustrade, out);
            b.quad(P(i, lat - sg * 0.08, ta + y1), P(j, lat - sg * 0.08, tb + y1), P(j, lat + sg * 0.08, tb + y1), P(i, lat + sg * 0.08, ta + y1), COLOR.balustrade, UP);
          }
        }
      } else if (barrier) {
        // Crash barrier: inner face, top.
        b.quad(P(i, sg * hw, ta), P(j, sg * hw, tb), P(j, sg * hw, rb), P(i, sg * hw, ra), COLOR.barrier, out.clone().negate());
        b.quad(P(i, sg * hw, ra), P(j, sg * hw, rb), P(j, sg * edge, rb), P(i, sg * edge, ra), COLOR.barrier, UP);
      }
      if (solid) {
        // Retaining wall of the ramp's embankment.
        b.quad(P(i, sg * edge, -0.3), P(j, sg * edge, -0.3), P(j, sg * edge, rb), P(i, sg * edge, ra), COLOR.side, out);
      } else {
        // Slab edge, the cantilevered wing's underside, and the box girder's web.
        b.quad(P(i, sg * edge, ta - SLAB), P(j, sg * edge, tb - SLAB), P(j, sg * edge, rb), P(i, sg * edge, ra), COLOR.barrier, out);
        b.quad(P(i, sg * web, ta - SLAB), P(j, sg * web, tb - SLAB), P(j, sg * edge, tb - SLAB), P(i, sg * edge, ta - SLAB), COLOR.soffit, DOWN);
        b.quad(P(i, sg * web, h[i] - GIRDER), P(j, sg * web, h[j] - GIRDER), P(j, sg * web, tb - SLAB), P(i, sg * web, ta - SLAB), COLOR.side, out);
      }
    }
    if (!solid) b.quad(P(i, web, h[i] - GIRDER), P(i, -web, h[i] - GIRDER), P(j, -web, h[j] - GIRDER), P(j, web, h[j] - GIRDER), COLOR.soffit, DOWN);
    // The face of the embankment where the ramp rises clear of the ground.
    if ((h[i] < CLEARANCE) !== (h[j] < CLEARANCE)) {
      const k = h[i] < CLEARANCE ? i : j;
      const toward = v3(tx[k] * (k === i ? 1 : -1), ty[k] * (k === i ? 1 : -1));
      chunkAt(px[k], py[k]).quad(P(k, edge, -0.3), P(k, -edge, -0.3), P(k, -edge, h[k] - GIRDER), P(k, edge, h[k] - GIRDER), COLOR.side, toward);
    }
  }
  // Lane markings: dashed white lane lines and solid edge lines (a town bridge: a dashed yellow centre line).
  const lanes = Math.max(1, Math.floor((2 * hw) / 3.5));
  const paint = (s0: number, s1: number, lat: number, color = COLOR.paint) => {
    sampleAt(v.line, s0, t0);
    sampleAt(v.line, s1, t1);
    const h0 = viaductHeight(v, s0) + SKIN + 0.015, h1 = viaductHeight(v, s1) + SKIN + 0.015;
    const q = (t: number[], l: number, y: number) => v3(t[0] - t[3] * l, t[1] + t[2] * l, y);
    chunkAt(t0[0], t0[1]).quad(q(t0, lat - 0.075, h0), q(t0, lat + 0.075, h0), q(t1, lat + 0.075, h1), q(t1, lat - 0.075, h1), color, UP);
  };
  if (v.town) {
    for (let s = 1; s + 1 < L; s += 6) paint(s, Math.min(s + 2, L), 0, COLOR.yellow);
    addTownRail(chunkAt, terrain, v, vi);
  } else {
    for (let s = 1; s + 1 < L; s += 10) {
      for (let i = 1; i < lanes; i++) paint(s, Math.min(s + 4, L), -hw + (i * 2 * hw) / lanes);
      for (const side of [1, -1]) paint(s, Math.min(s + 10, L - 0.5), side * (hw - 0.35));
    }
  }

  // Ends of the deck (seen where a viaduct stops at the edge of the map, or meets the street).
  for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
    const bottom = h[i] < CLEARANCE ? -0.3 : h[i] - GIRDER;
    chunkAt(px[i], py[i]).quad(P(i, edge, bottom), P(i, -edge, bottom), P(i, -edge, h[i] + SKIN), P(i, edge, h[i] + SKIN), COLOR.side, v3(tx[i] * dir, ty[i] * dir));
  }
}

/**
 * 东吴桥's balustrade posts (a square shaft, a cap and a ball on top), the vase balusters between them (thin square
 * bars at this size), and its black lamps with a pale lantern head every TOWN.lamps metres either side, staggered.
 */
function addTownRail(chunkAt: (x: number, y: number) => MeshBuilder, terrain: Terrain, v: Viaduct, vi: number): void {
  const L = v.line.length, edge = v.hw + BW, t = [0, 0, 0, 0];
  for (const sg of [1, -1]) {
    const lat = sg * (edge - 0.12);
    const at = (s: number) => {
      sampleAt(v.line, s, t);
      const x = t[0] - t[3] * lat, y = t[1] + t[2] * lat;
      const h = viaductHeight(v, s);
      return h >= 0.35 && !terrain.barrierOpen(vi, x, y, h) ? { x, y, tx: t[2], ty: t[3], h: h + SKIN + TOWN.kerbUp } : null;
    };
    for (let s = 0.3; s < L - 0.3; s += TOWN.baluster) {
      const q = at(s);
      if (!q) continue;
      addBox(chunkAt(q.x, q.y), q.x, q.y, q.tx, q.ty, 0.045, 0.045, q.h + 0.2, q.h + TOWN.height - 0.12, COLOR.balustrade);
    }
    for (let s = 0.2; s < L - 0.2; s += TOWN.post) {
      const q = at(s);
      if (!q) continue;
      const b = chunkAt(q.x, q.y);
      addBox(b, q.x, q.y, q.tx, q.ty, 0.13, 0.13, q.h, q.h + TOWN.height + 0.08, COLOR.balustrade);
      addBox(b, q.x, q.y, q.tx, q.ty, 0.09, 0.09, q.h + TOWN.height + 0.08, q.h + TOWN.height + 0.24, COLOR.balustrade);
    }
    for (let s = sg > 0 ? 6 : 6 + TOWN.lamps / 2; s < L - 4; s += TOWN.lamps) {
      const q = at(s);
      if (!q) continue;
      const b = chunkAt(q.x, q.y), lx = q.x + q.ty * sg * 0.25, ly = q.y - q.tx * sg * 0.25;
      addBox(b, lx, ly, q.tx, q.ty, 0.07, 0.07, q.h, q.h + 3.3, COLOR.lamp);
      addBox(b, lx, ly, q.tx, q.ty, 0.2, 0.2, q.h + 3.3, q.h + 3.75, COLOR.glass);
      addBox(b, lx, ly, q.tx, q.ty, 0.26, 0.26, q.h + 3.75, q.h + 3.9, COLOR.lamp);
    }
  }
}

/** Axis-aligned-in-its-own-frame box: centre (x, y), length along (tx, ty). */
function addBox(b: MeshBuilder, x: number, y: number, tx: number, ty: number, along: number, across: number, y0: number, y1: number, color: THREE.Color): void {
  const nx = -ty, ny = tx;
  const C = (a: number, c: number, yy: number) => v3(x + tx * a + nx * c, y + ty * a + ny * c, yy);
  const a = along, c = across;
  b.quad(C(-a, -c, y0), C(a, -c, y0), C(a, -c, y1), C(-a, -c, y1), color, v3(-nx, -ny));
  b.quad(C(a, -c, y0), C(a, c, y0), C(a, c, y1), C(a, -c, y1), color, v3(tx, ty));
  b.quad(C(a, c, y0), C(-a, c, y0), C(-a, c, y1), C(a, c, y1), color, v3(nx, ny));
  b.quad(C(-a, c, y0), C(-a, -c, y0), C(-a, -c, y1), C(-a, c, y1), color, v3(-tx, -ty));
  b.quad(C(-a, -c, y0), C(a, -c, y0), C(a, c, y0), C(-a, c, y0), color, DOWN);
}

function addPier(b: MeshBuilder, q: Pier): void {
  const cap = 1.1;
  addBox(b, q.x, q.y, q.tx, q.ty, PIER_SIZE[0], PIER_SIZE[1], q.wet ? WATER_LEVEL - 0.5 : -0.1, q.top - cap, COLOR.pier);
  // Cap beam under the girder, wider than the column.
  addBox(b, q.x, q.y, q.tx, q.ty, 0.75, q.half, q.top - cap, q.top, COLOR.cap);
}

/** The cutting's granite: courses of the canals' ashlar, light grey. */
const GRANITE = new THREE.Color('#f1eee6');
/** The carriageway down in the cutting: the streets' tarmac (ground.ts), so it runs on unbroken from the ramps. */
const ASPHALT = new THREE.Color('#3d3f43');
/** A cutting floor of poured concrete (RoadData.hb 5): the cement of the town's lanes and steps, a joint every CEMENT_JOINT m. */
const CEMENT = new THREE.Color('#9a978f'), CEMENT_JOINT = 5;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
/** Keeps facade v coordinates positive down in the cutting. */
const V0 = 8;
const granite = (u0: number, u1: number, y0: number, y1: number, seed: number): Surface => ({
  kind: Facade.Stone, seed, uv: [[u0 / STONE_BAY, y0 + V0], [u1 / STONE_BAY, y0 + V0], [u1 / STONE_BAY, y1 + V0], [u0 / STONE_BAY, y1 + V0]],
});
/** The balustrade along the top: post spacing and size, rail heights; the flower boxes behind it. */
const BAL = { step: 2.2, post: 0.13, top: 1.05, rail: 0.1, panelLow: 0.22, panelHigh: 0.8, panel: 0.05 };
const PLANTER = { from: 0.45, to: 2.1, height: 0.8 };
/** The green in the boxes: the clipped hedges' greens (greenBelts.ts); the flowers are the city's BLOOMS. */
// (?real=1: the scanned leaves' olive, world/realGreens.ts, for what trails over the coping.)
const FOLIAGE = REAL_GREENS ? { side: REAL_HEDGE.hedge.clone().multiplyScalar(0.8), top: REAL_HEDGE.hedgeTop.clone() } : { side: new THREE.Color('#355423'), top: new THREE.Color('#47702c') };
const shaded = new THREE.Color();
const hash = (v: number) => {
  const h = Math.sin(v) * 43758.5453;
  return h - Math.floor(h);
};

/** A stone box along the cutting frame at s (centre), lat (centre), heights y0..y1. */
function stoneBox(b: MeshBuilder, P: (s: number, lat: number, y: number) => THREE.Vector3, tx: number, ty: number, s: number, lat: number, ha: number, hl: number, y0: number, y1: number, color: THREE.Color, seed: number): void {
  const out = v3(-ty, tx), along = v3(tx, ty);
  const uvA = granite(0, 2 * ha, y0, y1, seed), uvL = granite(0, 2 * hl, y0, y1, seed);
  b.quad(P(s - ha, lat - hl, y0), P(s + ha, lat - hl, y0), P(s + ha, lat - hl, y1), P(s - ha, lat - hl, y1), color, out.clone().negate(), uvA);
  b.quad(P(s + ha, lat + hl, y0), P(s - ha, lat + hl, y0), P(s - ha, lat + hl, y1), P(s + ha, lat + hl, y1), color, out, uvA);
  b.quad(P(s + ha, lat - hl, y0), P(s + ha, lat + hl, y0), P(s + ha, lat + hl, y1), P(s + ha, lat - hl, y1), color, along, uvL);
  b.quad(P(s - ha, lat + hl, y0), P(s - ha, lat - hl, y0), P(s - ha, lat - hl, y1), P(s - ha, lat + hl, y1), color, along.clone().negate(), uvL);
  b.quad(P(s - ha, lat - hl, y1), P(s + ha, lat - hl, y1), P(s + ha, lat + hl, y1), P(s - ha, lat + hl, y1), color, UP);
}

/**
 * An underpass cutting (乐桥): a carriageway down in a trench between
 * retaining walls of granite courses. Along the top of each wall, at street
 * level, runs a stone balustrade, posts and panels under a rail, with a row
 * of flower boxes behind it, clumps of flowers in clipped green that trails
 * down over the coping (left out under the decks that cross it). The street plane is cut away above it by a
 * stencil mask (see canals.ts).
 */
function addCut(chunkAt: (x: number, y: number) => MeshBuilder, terrain: Terrain, v: Viaduct, vi: number): void {
  const L = v.line.length;
  const st: number[] = [0, L, ...v.line.cum];
  for (let s = 2; s < L; s += 2) st.push(s);
  st.sort((a, b) => a - b);
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  const ss: number[] = [], px: number[] = [], py: number[] = [], tx: number[] = [], ty: number[] = [], h: number[] = [];
  for (const s of st) {
    if (ss.length && s - ss[ss.length - 1] < 0.05) continue;
    sampleAt(v.line, s, t0);
    sampleAt(v.line, Math.max(0, s - 0.05), t1);
    let ax = t0[2] + t1[2], ay = t0[3] + t1[3];
    sampleAt(v.line, Math.min(L, s + 0.05), t1);
    ax += t1[2];
    ay += t1[3];
    const al = Math.hypot(ax, ay) || 1;
    ss.push(s);
    px.push(t0[0]);
    py.push(t0[1]);
    tx.push(ax / al);
    ty.push(ay / al);
    h.push(viaductHeight(v, s));
  }
  const n = px.length;
  const P = (i: number, lat: number, y: number) => v3(px[i] - ty[i] * lat, py[i] + tx[i] * lat, y);
  const hw = v.hw, wall = hw + CUT_WALL;
  const COPE = 0.5, COPE_TOP = 0.15;
  const seed = 17 + vi;
  // Where the balustrade stands: deep enough to fall into, and not under a deck across the cutting.
  const railed = (i: number, j: number, sg: number) => {
    if (Math.min(h[i], h[j]) >= -0.35) return false;
    const mx = (px[i] + px[j]) / 2 - ((ty[i] + ty[j]) / 2) * sg * (wall + 0.2), my = (py[i] + py[j]) / 2 + ((tx[i] + tx[j]) / 2) * sg * (wall + 0.2);
    return !terrain.deckAt(mx, my);
  };
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    const b = chunkAt((px[i] + px[j]) / 2, (py[i] + py[j]) / 2);
    const fa = h[i] + SKIN, fb = h[j] + SKIN;
    const ua = ss[i], ub = ss[j];
    b.quad(P(i, hw, fa), P(i, -hw, fa), P(j, -hw, fb), P(j, hw, fb), v.cement ? CEMENT : ASPHALT, UP);
    for (const sg of [1, -1]) {
      const out = v3(-ty[i] * sg, tx[i] * sg);
      const inward = out.clone().negate();
      // Gutter strip, the granite face of the wall up to street level, and the coping along its top.
      b.quad(P(i, sg * hw, fa), P(j, sg * hw, fb), P(j, sg * wall, fb - 0.04), P(i, sg * wall, fa - 0.04), COLOR.soffit, UP);
      // (Mirrored on the left wall, so the courses run on unbroken from one piece to the next either way.)
      b.quad(P(i, sg * wall, fa - 0.04), P(j, sg * wall, fb - 0.04), P(j, sg * wall, COPE_TOP), P(i, sg * wall, COPE_TOP), GRANITE, inward,
        granite(-sg * ua, -sg * ub, Math.min(fa, fb) - 0.04, COPE_TOP, seed));
      b.quad(P(i, sg * wall, COPE_TOP), P(j, sg * wall, COPE_TOP), P(j, sg * (wall + COPE), COPE_TOP), P(i, sg * (wall + COPE), COPE_TOP), GRANITE, UP,
        granite(ua, ub, 0, COPE, seed + 1));
      // Where the river comes up to the wall (between the two cuttings), its back is the river's embankment.
      const ox = (px[i] + px[j]) / 2 - ((ty[i] + ty[j]) / 2) * sg * (wall + COPE + 0.4), oy = (py[i] + py[j]) / 2 + ((tx[i] + tx[j]) / 2) * sg * (wall + COPE + 0.4);
      if (terrain.inWater(ox, oy)) {
        b.quad(P(i, sg * (wall + COPE), WATER_LEVEL - 0.4), P(j, sg * (wall + COPE), WATER_LEVEL - 0.4), P(j, sg * (wall + COPE), COPE_TOP), P(i, sg * (wall + COPE), COPE_TOP), GRANITE, out,
          granite(sg * ua, sg * ub, WATER_LEVEL - 0.4, COPE_TOP, seed + 5));
      }
      if (!railed(i, j, sg)) continue;
      // Green trailing from the flower boxes down over the coping, the cutting side of the balustrade:
      // a band along the top, ragged below, hanging further here and less there.
      const PL = (f: number, l: number, y: number) => P(i, l, y).lerp(P(j, l, y), f);
      const face = sg * (wall - 0.04), band = COPE_TOP - 0.1;
      b.quad(P(i, face, COPE_TOP + 0.08), P(j, face, COPE_TOP + 0.08), P(j, face, band), P(i, face, band), FOLIAGE.side, inward);
      // Tufts of uneven width, most hanging a little way, now and then one further.
      const len = ub - ua;
      for (let m = 0; m < len - 0.05;) {
        const h1 = hash((ua + m) * 7.13 + sg * 1.9), h2 = hash((ua + m) * 3.71 - sg * 2.3);
        const w = Math.min(0.2 + h1 * 0.45, len - m);
        const f0 = m / len, f1 = (m + w) / len, apex = f0 + (f1 - f0) * (0.25 + h2 * 0.5);
        shaded.copy(FOLIAGE.side).multiplyScalar(0.8 + h1 * 0.32);
        b.tri(PL(f0, face, band), PL(f1, face, band), PL(apex, face, band - 0.05 - h2 * h2 * 0.55), shaded, inward);
        m += w;
      }
      // The balustrade's rail and its panel between the posts, on the coping.
      const lat = sg * (wall + 0.22);
      const rail = (y0: number, y1: number, half: number) => {
        b.quad(P(i, lat - half, y0), P(j, lat - half, y0), P(j, lat - half, y1), P(i, lat - half, y1), GRANITE, v3(ty[i], -tx[i]), granite(ua, ub, y0, y1, seed + 2));
        b.quad(P(j, lat + half, y0), P(i, lat + half, y0), P(i, lat + half, y1), P(j, lat + half, y1), GRANITE, v3(-ty[i], tx[i]), granite(ua, ub, y0, y1, seed + 2));
        b.quad(P(i, lat - half, y1), P(j, lat - half, y1), P(j, lat + half, y1), P(i, lat + half, y1), GRANITE, UP, granite(ua, ub, 0, 2 * half, seed + 2));
      };
      rail(BAL.top - BAL.rail * 1.6, BAL.top, BAL.rail);
      rail(COPE_TOP, BAL.panelLow, BAL.rail);
      rail(BAL.panelLow, BAL.panelHigh, BAL.panel);
      // The flower boxes behind it: a stone trough, foliage heaped in it.
      const p0 = sg * (wall + PLANTER.from), p1 = sg * (wall + PLANTER.to);
      const [lo, hi] = sg > 0 ? [p0, p1] : [p1, p0];
      const top = COPE_TOP + PLANTER.height;
      b.quad(P(i, hi, COPE_TOP), P(j, hi, COPE_TOP), P(j, hi, top), P(i, hi, top), GRANITE, v3(-ty[i], tx[i]), granite(ua, ub, COPE_TOP, top, seed + 3));
      b.quad(P(j, lo, COPE_TOP), P(i, lo, COPE_TOP), P(i, lo, top), P(j, lo, top), GRANITE, v3(ty[i], -tx[i]), granite(ua, ub, COPE_TOP, top, seed + 3));
      // The green heaped in them, in clumps a metre or so long, each a little higher or lower and lighter or darker.
      const clumps = Math.max(1, Math.round((ub - ua) / 1.0));
      const along = v3(tx[i], ty[i]);
      let prev = -1;
      if (REAL_GREENS) {
        // ?real=1 (world/realGreens.ts): the green in the trough round-shouldered and in scanned leaves, as the
        // town's hedges; the blooms are raised to stand out of it (below).
        const M = (n: number, lat: number) => [px[n] - ty[n] * lat, py[n] + tx[n] * lat];
        hedgeRun(M(i, hi), M(j, hi), M(i, lo), M(j, lo), top - 0.05, top + 0.3, { caps: [false, false], thick: 1.3 }, (pts, facing, topness, foot, uv) =>
          b.quad(v3(pts[0][0], pts[0][1], pts[0][2]), v3(pts[1][0], pts[1][1], pts[1][2]), v3(pts[2][0], pts[2][1], pts[2][2]), v3(pts[3][0], pts[3][1], pts[3][2]),
            shaded.copy(REAL_HEDGE.hedge).lerp(REAL_HEDGE.hedgeTop, topness).multiplyScalar(HEDGE_GAIN * (foot ? 0.6 : 1)), v3(facing[0], facing[1], facing[2]).normalize(), { kind: Facade.Hedge, seed: 5, uv }));
      }
      for (let k = 0; k < clumps && !REAL_GREENS; k++) {
        const f0 = k / clumps, f1 = (k + 1) / clumps, hk = hash(ua * 3.17 + k * 12.99 + sg * 5.3);
        const t = top + 0.13 + hk * 0.11;
        const side = shaded.copy(FOLIAGE.side).multiplyScalar(0.88 + hk * 0.22);
        b.quad(PL(f0, hi, top), PL(f1, hi, top), PL(f1, hi, t), PL(f0, hi, t), side, v3(-ty[i], tx[i]));
        b.quad(PL(f1, lo, top), PL(f0, lo, top), PL(f0, lo, t), PL(f1, lo, t), side, v3(ty[i], -tx[i]));
        // The step up or down from the clump before.
        if (prev >= 0) b.quad(PL(f0, lo, Math.min(prev, t)), PL(f0, hi, Math.min(prev, t)), PL(f0, hi, Math.max(prev, t)), PL(f0, lo, Math.max(prev, t)), side, along.clone().multiplyScalar(prev > t ? 1 : -1));
        b.quad(PL(f0, lo, t), PL(f1, lo, t), PL(f1, hi, t), PL(f0, hi, t), shaded.copy(FOLIAGE.top).multiplyScalar(0.88 + hk * 0.22), UP);
        prev = t;
      }
    }
  }
  // Posts of the balustrade, and the blooms in the boxes, at even spacing along the length.
  const tmp = [0, 0, 0, 0];
  for (let s = BAL.step / 2; s < L; s += BAL.step) {
    sampleAt(v.line, s, tmp);
    const hs = viaductHeight(v, s);
    if (hs >= -0.35) continue;
    for (const sg of [1, -1]) {
      const lat = sg * (wall + 0.22);
      const x = tmp[0] - tmp[3] * lat, y = tmp[1] + tmp[2] * lat;
      if (terrain.deckAt(x - tmp[3] * sg * 0.2, y + tmp[2] * sg * 0.2)) continue;
      const b = chunkAt(x, y);
      const Q = (a: number, l: number, yy: number) => v3(x + tmp[2] * a - tmp[3] * l, y + tmp[3] * a + tmp[2] * l, yy);
      stoneBox(b, Q, tmp[2], tmp[3], 0, 0, BAL.post, BAL.post, COPE_TOP, BAL.top + 0.12, GRANITE, seed + 4);
      // Clumps of flowers scattered through the green in the box behind, the size of the planter railings'.
      const mid = sg * (PLANTER.from + PLANTER.to) / 2 - lat + sg * wall, spread = PLANTER.to - PLANTER.from - 0.45;
      const n = Math.floor(s / BAL.step);
      for (let k = 0; k < 5; k++) {
        const h1 = hash(s * 1.73 + k * 9.17 + sg), h2 = hash(s * 2.31 + k * 4.37 - sg);
        const a = -BAL.step / 2 + ((k + 0.2 + h1 * 0.6) * BAL.step) / 5;
        addBloom(b, Q, a, mid + (h2 - 0.5) * spread, COPE_TOP + PLANTER.height + (REAL_GREENS ? 0.3 : 0.12), 0.12 + h2 * 0.06, BLOOMS[(n + k) % BLOOMS.length]);
      }
    }
  }
  // Lane lines down in the cutting.
  const lanes = Math.max(1, Math.floor((2 * hw) / 3.5));
  const strip = (s0: number, s1: number, l0: number, l1: number, color: THREE.Color, lift = 0.015) => {
    sampleAt(v.line, s0, t0);
    sampleAt(v.line, s1, t1);
    const h0 = viaductHeight(v, s0) + SKIN + lift, h1 = viaductHeight(v, s1) + SKIN + lift;
    const q = (t: number[], l: number, y: number) => v3(t[0] - t[3] * l, t[1] + t[2] * l, y);
    chunkAt(t0[0], t0[1]).quad(q(t0, l0, h0), q(t0, l1, h0), q(t1, l1, h1), q(t1, l0, h1), color, UP);
  };
  const paint = (s0: number, s1: number, lat: number, color = COLOR.paint) => strip(s0, s1, lat - 0.075, lat + 0.075, color);
  // (Poured concrete, a 路面表's 水泥 (RoadData.hb 5): a joint across it every few metres, R70.)
  if (v.cement) for (let s = CEMENT_JOINT / 2; s + 0.1 < L; s += CEMENT_JOINT) strip(s - 0.03, s + 0.03, -hw, hw, COLOR.soffit, 0.008);
  // The kerb side's edge line (right of travel) by the 路面表's stretch: 乐桥's yellow line before the wall (R70).
  const kerbSide = -(v.oneway || 1);
  const edgeAt = (s: number): THREE.Color | null => {
    const sg = v.sg;
    if (sg) for (let k = 0; k + 4 < sg.length; k += 5) if (s >= sg[k] && s < sg[k + 1] && sg[k + 3] >= 0) return sg[k + 3] === 0 ? null : sg[k + 3] === 2 ? COLOR.yellow : COLOR.paint;
    return COLOR.paint;
  };
  for (let s = 1; s + 1 < L; s += 10) {
    for (let i = 1; i < lanes; i++) paint(s, Math.min(s + 4, L), -hw + (i * 2 * hw) / lanes);
    for (const side of [1, -1]) {
      const color = side === kerbSide ? edgeAt(s + 5) : COLOR.paint;
      if (color) paint(s, Math.min(s + 10, L - 0.5), side * (hw - 0.35), color);
    }
  }
}

/** Viaduct decks, ramps and piers, and underpass cuttings, written into the building chunks. */
export function addViaducts(terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder): void {
  terrain.cuts.forEach((v, i) => addCut(chunkAt, terrain, v, i));
  if (terrain.cuts.length) console.info(`[viaducts] ${terrain.cuts.length} underpass ways`);
  terrain.viaducts.forEach((v, i) => addViaduct(chunkAt, terrain, v, i));
  for (const q of terrain.piers) addPier(chunkAt(q.x, q.y), q);
  if (terrain.viaducts.length) console.info(`[viaducts] ${terrain.viaducts.length} viaduct ways, ${terrain.piers.length} piers`);
}
