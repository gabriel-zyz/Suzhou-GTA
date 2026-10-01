import * as THREE from 'three';
import { MeshBuilder, v3 } from './meshBuilder';
import { BARRIER, CLEARANCE, CUT_WALL, GIRDER, PIER_SIZE, WATER_LEVEL, sampleAt, viaductHeight, type Pier, type Terrain, type Viaduct } from './terrain';

// Expressway viaducts (高架): a concrete deck with crash barriers on a box
// girder, carried on piers; the ramps down to the street are solid
// embankments between retaining walls. Written into the building chunks like
// the canal stonework, so they cost no extra draw calls.

/** Road surface above the walking height, like the street ribbons. */
const SKIN = 0.12;
/** Barrier thickness beyond the carriageway edge. */
const BW = 0.45;
/** Deck slab thickness at its cantilevered edges. */
const SLAB = 0.45;
/** Box girder half width, as a share of the deck's half width. */
const WEB = 0.62;

const COLOR = {
  asphalt: new THREE.Color('#4b4d51'),
  barrier: new THREE.Color('#d9d6cd'),
  side: new THREE.Color('#c7c3b9'),
  soffit: new THREE.Color('#8d8a83'),
  pier: new THREE.Color('#bebab1'),
  cap: new THREE.Color('#b3afa6'),
  paint: new THREE.Color('#e4e4dc'),
};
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
      const ra = ta + (barrier ? BARRIER : 0), rb = tb + (barrier ? BARRIER : 0);
      if (barrier) {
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
  // Lane markings: dashed white lane lines and solid edge lines.
  const lanes = Math.max(1, Math.floor((2 * hw) / 3.5));
  const paint = (s0: number, s1: number, lat: number) => {
    sampleAt(v.line, s0, t0);
    sampleAt(v.line, s1, t1);
    const h0 = viaductHeight(v, s0) + SKIN + 0.015, h1 = viaductHeight(v, s1) + SKIN + 0.015;
    const q = (t: number[], l: number, y: number) => v3(t[0] - t[3] * l, t[1] + t[2] * l, y);
    chunkAt(t0[0], t0[1]).quad(q(t0, lat - 0.075, h0), q(t0, lat + 0.075, h0), q(t1, lat + 0.075, h1), q(t1, lat - 0.075, h1), COLOR.paint, UP);
  };
  for (let s = 1; s + 1 < L; s += 10) {
    for (let i = 1; i < lanes; i++) paint(s, Math.min(s + 4, L), -hw + (i * 2 * hw) / lanes);
    for (const side of [1, -1]) paint(s, Math.min(s + 10, L - 0.5), side * (hw - 0.35));
  }

  // Ends of the deck (seen where a viaduct stops at the edge of the map, or meets the street).
  for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
    const bottom = h[i] < CLEARANCE ? -0.3 : h[i] - GIRDER;
    chunkAt(px[i], py[i]).quad(P(i, edge, bottom), P(i, -edge, bottom), P(i, -edge, h[i] + SKIN), P(i, edge, h[i] + SKIN), COLOR.side, v3(tx[i] * dir, ty[i] * dir));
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

/**
 * An underpass cutting: the carriageway down in a trench between concrete
 * retaining walls, with a parapet along the top at street level (left out
 * under the decks that cross it). The street plane is cut away above it by a
 * stencil mask (see canals.ts).
 */
function addCut(chunkAt: (x: number, y: number) => MeshBuilder, terrain: Terrain, v: Viaduct): void {
  const L = v.line.length;
  const st: number[] = [0, L, ...v.line.cum];
  for (let s = 2; s < L; s += 2) st.push(s);
  st.sort((a, b) => a - b);
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  const px: number[] = [], py: number[] = [], tx: number[] = [], ty: number[] = [], h: number[] = [];
  for (const s of st) {
    if (px.length && s - st[px.length - 1] < 0.05) continue;
    sampleAt(v.line, s, t0);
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
  const n = px.length;
  const P = (i: number, lat: number, y: number) => v3(px[i] - ty[i] * lat, py[i] + tx[i] * lat, y);
  const hw = v.hw, wall = hw + CUT_WALL;
  const PARAPET = 0.95, COPE = 0.45;
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    const b = chunkAt((px[i] + px[j]) / 2, (py[i] + py[j]) / 2);
    const fa = h[i] + SKIN, fb = h[j] + SKIN;
    b.quad(P(i, hw, fa), P(i, -hw, fa), P(j, -hw, fb), P(j, hw, fb), COLOR.asphalt, UP);
    const deep = Math.min(h[i], h[j]) < -0.35;
    for (const sg of [1, -1]) {
      const out = v3(-ty[i] * sg, tx[i] * sg);
      const inward = out.clone().negate();
      // Gutter strip, the retaining wall's face, its coping, and the parapet above the street.
      b.quad(P(i, sg * hw, fa), P(j, sg * hw, fb), P(j, sg * wall, fb - 0.04), P(i, sg * wall, fa - 0.04), COLOR.soffit, UP);
      b.quad(P(i, sg * wall, fa - 0.04), P(j, sg * wall, fb - 0.04), P(j, sg * wall, 0.12), P(i, sg * wall, 0.12), COLOR.side, inward);
      const mx = (px[i] + px[j]) / 2 - ((ty[i] + ty[j]) / 2) * sg * (wall + 0.2), my = (py[i] + py[j]) / 2 + ((tx[i] + tx[j]) / 2) * sg * (wall + 0.2);
      if (deep && !terrain.deckAt(mx, my)) {
        b.quad(P(i, sg * wall, 0.12), P(j, sg * wall, 0.12), P(j, sg * wall, PARAPET), P(i, sg * wall, PARAPET), COLOR.barrier, inward);
        b.quad(P(i, sg * wall, PARAPET), P(j, sg * wall, PARAPET), P(j, sg * (wall + COPE), PARAPET), P(i, sg * (wall + COPE), PARAPET), COLOR.barrier, UP);
        b.quad(P(i, sg * (wall + COPE), -0.05), P(j, sg * (wall + COPE), -0.05), P(j, sg * (wall + COPE), PARAPET), P(i, sg * (wall + COPE), PARAPET), COLOR.side, out);
      } else {
        b.quad(P(i, sg * wall, 0.12), P(j, sg * wall, 0.12), P(j, sg * (wall + COPE), 0.12), P(i, sg * (wall + COPE), 0.12), COLOR.barrier, UP);
      }
    }
  }
  // Lane lines down in the cutting.
  const lanes = Math.max(1, Math.floor((2 * hw) / 3.5));
  const paint = (s0: number, s1: number, lat: number) => {
    sampleAt(v.line, s0, t0);
    sampleAt(v.line, s1, t1);
    const h0 = viaductHeight(v, s0) + SKIN + 0.015, h1 = viaductHeight(v, s1) + SKIN + 0.015;
    const q = (t: number[], l: number, y: number) => v3(t[0] - t[3] * l, t[1] + t[2] * l, y);
    chunkAt(t0[0], t0[1]).quad(q(t0, lat - 0.075, h0), q(t0, lat + 0.075, h0), q(t1, lat + 0.075, h1), q(t1, lat - 0.075, h1), COLOR.paint, UP);
  };
  for (let s = 1; s + 1 < L; s += 10) {
    for (let i = 1; i < lanes; i++) paint(s, Math.min(s + 4, L), -hw + (i * 2 * hw) / lanes);
    for (const side of [1, -1]) paint(s, Math.min(s + 10, L - 0.5), side * (hw - 0.35));
  }
}

/** Viaduct decks, ramps and piers, and underpass cuttings, written into the building chunks. */
export function addViaducts(terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder): void {
  terrain.cuts.forEach((v) => addCut(chunkAt, terrain, v));
  if (terrain.cuts.length) console.info(`[viaducts] ${terrain.cuts.length} underpass ways`);
  terrain.viaducts.forEach((v, i) => addViaduct(chunkAt, terrain, v, i));
  for (const q of terrain.piers) addPier(chunkAt(q.x, q.y), q);
  if (terrain.viaducts.length) console.info(`[viaducts] ${terrain.viaducts.length} viaduct ways, ${terrain.piers.length} piers`);
}
