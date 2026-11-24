import * as THREE from 'three';
import type { WorldData } from './types';
import { MeshBuilder } from './meshBuilder';
import { Facade } from './facadeAtlas';
import { P, box, dir, type Frame } from './landmarkGates';
import { SURFACE_Y } from './surfaceLevels';

// The landmarks' own pieces that aren't buildings (ISSUES B60; their buildings are buildings.ts addCivic):
//
// 苏州市体育场 (satellite, 百度全景 环体路 and 五卅路 2019-22): a red running track round a striped football
// pitch, a small pitch in the north end and a blue court in the south one, lattice floodlight towers at the
// corners. The same, smaller, for a school's sports ground.
// 苏州公园 (百度全景 公园路 2019-22): black iron railings on a low granite plinth along 公园路, the gate between
// rough granite piers, a long granite wall beside it with the park's name.
// Granite steps up to a front door (苏州图书馆).

const UP = new THREE.Vector3(0, 1, 0);
const COLOR = {
  track: new THREE.Color('#b0533d'),
  /** 十中's track (satellite): blue-green. */
  trackBlue: new THREE.Color('#3d7d86'),
  trackLine: new THREE.Color('#ece6da'),
  apron: new THREE.Color('#b4afa5'),
  pitch: new THREE.Color('#5d8a41'),
  pitchDark: new THREE.Color('#53803a'),
  line: new THREE.Color('#eeede6'),
  smallPitch: new THREE.Color('#4f8a3f'),
  court: new THREE.Color('#3d6a9c'),
  courtEdge: new THREE.Color('#3f7a52'),
  steel: new THREE.Color('#5b5f64'),
  lamp: new THREE.Color('#e9ecee'),
  iron: new THREE.Color('#25272a'),
  granite: new THREE.Color('#ffffff'),
  plinth: new THREE.Color('#a39a8d'),
  plaque: new THREE.Color('#2c2b2a'),
  step: new THREE.Color('#c9c5bc'),
};
/** Stadium records, 7 numbers each: [cx, cy, angle of the long axis, half length, half width, track band, colour (0 red, 1 blue)]. */
export const STADIUM_STRIDE = 7;
/** Courts: [cx, cy, angle, half length, half width, kind (0 a blue hard court)]. */
export const COURT_STRIDE = 6;
/** Park gates: [x, y, angle along the street, half width of the opening, nameIndex]. */
export const GATE_STRIDE = 5;
/** Steps: [x, y, angle pointing down the flight (away from the door), half width, depth, height]. */
export const STEPS_STRIDE = 6;
/** Floodlight towers: height, and the half size of the lattice at the foot and at the top. */
const TOWER = { h: 24, foot: 1.1, top: 0.45 };
/** Railings: the granite plinth and the iron above it. */
const RAIL = { plinth: 0.45, top: 1.9 };

const frameOf = (x: number, y: number, ang: number): Frame => ({ ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) });
/** A floodlight tower's place: off the track's corner, in from the ends of the long axis (clear of the stands on the straights). */
// (12 m in from the track's ends, beside its straights: 5 m in, where the oval bends away, 环体路 hugging it ran
// under the west two, invisible walls in the road: invariants.mjs, T34.)
const towerAt = (cx: number, cy: number, ang: number, hl: number, hw: number, su: number, sw: number): [number, number] =>
  [cx + Math.cos(ang) * su * (hl - 12) - Math.sin(ang) * sw * (hw + 0.8), cy + Math.sin(ang) * su * (hl - 12) + Math.cos(ang) * sw * (hw + 0.8)];

/**
 * The outline of a running track (straights of half length s joined by half circles of radius r, about the
 * frame's origin, the straights along u): points counter-clockwise, `n` on each half circle.
 */
function oval(s: number, r: number, n = 16): [number, number][] {
  const pts: [number, number][] = [];
  for (let k = 0; k <= n; k++) { const a = -Math.PI / 2 + (k / n) * Math.PI; pts.push([s + Math.cos(a) * r, Math.sin(a) * r]); }
  for (let k = 0; k <= n; k++) { const a = Math.PI / 2 + (k / n) * Math.PI; pts.push([-s + Math.cos(a) * r, Math.sin(a) * r]); }
  return pts;
}

/** A flat strip between two outlines with the same number of points (closed). */
function ring(b: MeshBuilder, f: Frame, outer: [number, number][], inner: [number, number][], y: number, color: THREE.Color): void {
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    b.quad(P(f, inner[i][0], inner[i][1], y), P(f, inner[j][0], inner[j][1], y), P(f, outer[j][0], outer[j][1], y), P(f, outer[i][0], outer[i][1], y), color, UP);
  }
}

/** A flat rectangle u0..u1 × w0..w1 at height y. */
function flat(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, y: number, color: THREE.Color): void {
  b.quad(P(f, u0, w0, y), P(f, u1, w0, y), P(f, u1, w1, y), P(f, u0, w1, y), color, UP);
}

/** A painted line from (u0, w0) to (u1, w1), `w` wide. */
function line(b: MeshBuilder, f: Frame, u0: number, w0: number, u1: number, w1: number, y: number, w = 0.1, color = COLOR.line): void {
  const L = Math.hypot(u1 - u0, w1 - w0) || 1, nu = (-(w1 - w0) / L) * (w / 2), nw = ((u1 - u0) / L) * (w / 2);
  b.quad(P(f, u0 + nu, w0 + nw, y), P(f, u0 - nu, w0 - nw, y), P(f, u1 - nu, w1 - nw, y), P(f, u1 + nu, w1 + nw, y), color, UP);
}

/** A painted circle (or arc from a0 to a1) of radius r about (u, w). */
function circle(b: MeshBuilder, f: Frame, u: number, w: number, r: number, y: number, a0 = 0, a1 = Math.PI * 2, color = COLOR.line): void {
  const n = Math.max(8, Math.round(((a1 - a0) * r) / 0.8));
  for (let k = 0; k < n; k++) {
    const p = a0 + ((a1 - a0) * k) / n, q = a0 + ((a1 - a0) * (k + 1)) / n;
    line(b, f, u + Math.cos(p) * r, w + Math.sin(p) * r, u + Math.cos(q) * r, w + Math.sin(q) * r, y, 0.1, color);
  }
}

/** A football pitch's markings on a pitch hl × hw (half sizes), with mowing stripes. */
function pitch(b: MeshBuilder, f: Frame, hl: number, hw: number, y: number, color: THREE.Color, dark: THREE.Color): void {
  const stripes = Math.max(4, Math.round((2 * hl) / 5));
  for (let k = 0; k < stripes; k++) flat(b, f, -hl + (2 * hl * k) / stripes, -hl + (2 * hl * (k + 1)) / stripes, -hw, hw, y, k % 2 ? dark : color);
  const ly = y + 0.004;
  for (const [u0, w0, u1, w1] of [[-hl, -hw, hl, -hw], [-hl, hw, hl, hw], [-hl, -hw, -hl, hw], [hl, -hw, hl, hw], [0, -hw, 0, hw]]) line(b, f, u0, w0, u1, w1, ly);
  const r = Math.min(9.15, hw * 0.3);
  circle(b, f, 0, 0, r, ly);
  // The penalty areas and goal areas, scaled with the pitch.
  const box16 = Math.min(16.5, hl * 0.3), half16 = Math.min(20.2, hw * 0.6), box6 = box16 * 0.33, half6 = half16 * 0.45;
  for (const su of [1, -1]) {
    const e = su * hl;
    for (const [d, h] of [[box16, half16], [box6, half6]]) {
      line(b, f, e, -h, e - su * d, -h, ly);
      line(b, f, e - su * d, -h, e - su * d, h, ly);
      line(b, f, e - su * d, h, e, h, ly);
    }
    // The goal: two posts and a crossbar.
    const gw = Math.min(3.66, half6 * 0.5);
    for (const sw of [-1, 1]) box(b, f, e - 0.06, e + 0.06, sw * gw - 0.06, sw * gw + 0.06, 0, 2.44, COLOR.line, 0, 0, true);
    box(b, f, e - 0.06, e + 0.06, -gw, gw, 2.38, 2.5, COLOR.line);
  }
}

/** A lattice floodlight tower: four legs leaning in, braced, a bank of lamps on top facing `face` (frame w). */
function floodlight(b: MeshBuilder, f: Frame): void {
  const { h, foot, top } = TOWER;
  const half = (y: number) => foot + ((top - foot) * y) / h;
  for (const [su, sw] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    // Each leg a thin square post from its foot corner to its top corner.
    const a = [su * foot, sw * foot], c = [su * top, sw * top], t = 0.07;
    b.quad(P(f, a[0] - t, a[1], 0), P(f, a[0] + t, a[1], 0), P(f, c[0] + t, c[1], h), P(f, c[0] - t, c[1], h), COLOR.steel, dir(f, 0, sw));
    b.quad(P(f, a[0], a[1] - t, 0), P(f, a[0], a[1] + t, 0), P(f, c[0], c[1] + t, h), P(f, c[0], c[1] - t, h), COLOR.steel, dir(f, su, 0));
  }
  // Cross bracing on each face every 3 m.
  for (let y = 0; y < h - 1; y += 3) {
    const r0 = half(y), r1 = half(y + 3), t = 0.04;
    for (const [nu, nw] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const sg of [1, -1]) {
        const p0 = nu ? [nu * r0, -sg * r0] : [-sg * r0, nw * r0], p1 = nu ? [nu * r1, sg * r1] : [sg * r1, nw * r1];
        b.quad(P(f, p0[0], p0[1] - t, y), P(f, p0[0], p0[1] + t, y), P(f, p1[0], p1[1] + t, y + 3), P(f, p1[0], p1[1] - t, y + 3), COLOR.steel, dir(f, nu, nw));
      }
    }
  }
  // The lamps: a frame 3.6 m wide on top, tilted toward the field (+w), white faces.
  const y0 = h - 0.4, y1 = h + 2.2;
  box(b, f, -1.8, 1.8, -0.2, 0.25, y0, y1, COLOR.steel);
  for (let k = 0; k < 3; k++) for (let m = 0; m < 2; m++) {
    const u = -1.4 + k * 1.1, yy = y0 + 0.3 + m * 1.2;
    b.quad(P(f, u, 0.27, yy), P(f, u + 0.8, 0.27, yy), P(f, u + 0.8, 0.27, yy + 0.9), P(f, u, 0.27, yy + 0.9), COLOR.lamp, dir(f, 0, 1));
  }
}

/** The landmarks' own pieces (see the header), into the buildings' chunks. */
export function addCivic(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const c = world.civic;
  if (!c) return;
  const y0 = SURFACE_Y.plaza + 0.004;
  const st = c.stadium ?? [];
  for (let i = 0; i + STADIUM_STRIDE - 1 < st.length; i += STADIUM_STRIDE) {
    const [cx, cy, ang, hl, hw, band, blue] = st.slice(i, i + STADIUM_STRIDE);
    const f = frameOf(cx, cy, ang), b = chunkAt(cx, cy), s = hl - hw;
    // Paved apron out to the corners, the red track, its lane lines, the infield.
    flat(b, f, -hl - 1.5, hl + 1.5, -hw - 1.5, hw + 1.5, y0 - 0.002, COLOR.apron);
    const outer = oval(s, hw), inner = oval(s, hw - band);
    ring(b, f, outer, inner, y0, blue ? COLOR.trackBlue : COLOR.track);
    const lanes = Math.max(2, Math.round(band / 1.22));
    for (let k = 1; k < lanes; k++) {
      const pts = oval(s, hw - (band * k) / lanes);
      for (let m = 0; m < pts.length; m++) { const p = pts[m], q = pts[(m + 1) % pts.length]; line(b, f, p[0], p[1], q[0], q[1], y0 + 0.003, 0.05, COLOR.trackLine); }
    }
    const r = hw - band, fan = oval(s, r);
    for (let m = 0; m < fan.length; m++) {
      const p = fan[m], q = fan[(m + 1) % fan.length];
      b.tri(P(f, 0, 0, y0), P(f, p[0], p[1], y0), P(f, q[0], q[1], y0), COLOR.pitchDark, UP);
    }
    // The football pitch on the straights; in the ends a small pitch (north) and a blue court (south).
    const pw = r * 0.86, pl = Math.max(4, Math.min(s + Math.sqrt(Math.max(0, r * r - pw * pw)) - 0.5, (pw * 2) * 1.55));
    pitch(b, f, pl, pw, y0 + 0.003, COLOR.pitch, COLOR.pitchDark);
    const endDepth = r - Math.max(0, pl - s) - 0.8;
    if (endDepth > 3) {
      const north = Math.sin(ang) >= 0 ? 1 : -1;
      for (const su of [1, -1]) {
        const e0 = su * (pl + 0.8), e1 = su * (pl + 0.8 + endDepth), hwC = Math.min(r * 0.55, endDepth * 1.1);
        const [u0, u1] = su > 0 ? [e0, e1] : [e1, e0];
        if (su === north) {
          flat(b, f, u0, u1, -hwC, hwC, y0 + 0.003, COLOR.smallPitch);
          for (const [a0, b0, a1, b1] of [[u0, -hwC, u1, -hwC], [u0, hwC, u1, hwC], [u0, -hwC, u0, hwC], [u1, -hwC, u1, hwC]]) line(b, f, a0, b0, a1, b1, y0 + 0.006);
        } else {
          flat(b, f, u0, u1, -hwC, hwC, y0 + 0.003, COLOR.courtEdge);
          flat(b, f, u0 + 0.8, u1 - 0.8, -hwC + 0.8, hwC - 0.8, y0 + 0.005, COLOR.court);
          line(b, f, (u0 + u1) / 2, -hwC + 0.8, (u0 + u1) / 2, hwC - 0.8, y0 + 0.007);
        }
      }
    }
    // Floodlight towers at the four corners, their lamps toward the middle.
    if (hl > 30) {
      for (const [su, sw] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
        const [tx, ty] = towerAt(cx, cy, ang, hl, hw, su, sw);
        floodlight(chunkAt(tx, ty), frameOf(tx, ty, Math.atan2(cy - ty, cx - tx) - Math.PI / 2));
      }
    }
  }
  // Hard courts: a green surround, the blue court, its lines.
  const co = c.courts ?? [];
  for (let i = 0; i + COURT_STRIDE - 1 < co.length; i += COURT_STRIDE) {
    const [cx, cy, ang, hl, hw, kind] = co.slice(i, i + COURT_STRIDE);
    const f = frameOf(cx, cy, ang), b = chunkAt(cx, cy);
    const m = Math.min(1.5, hw * 0.12);
    // Kind 1, a football pitch (丁3, ISSUES B189): turf with its lines inside a paved edge.
    if (kind === 1) {
      flat(b, f, -hl, hl, -hw, hw, y0, COLOR.apron);
      pitch(b, f, hl - m, hw - m, y0 + 0.002, COLOR.pitch, COLOR.pitchDark);
      continue;
    }
    flat(b, f, -hl, hl, -hw, hw, y0, COLOR.courtEdge);
    flat(b, f, -hl + m, hl - m, -hw + m, hw - m, y0 + 0.002, COLOR.court);
    for (const [u0, w0, u1, w1] of [[-hl + m, -hw + m, hl - m, -hw + m], [-hl + m, hw - m, hl - m, hw - m], [-hl + m, -hw + m, -hl + m, hw - m], [hl - m, -hw + m, hl - m, hw - m], [0, -hw + m, 0, hw - m]]) line(b, f, u0, w0, u1, w1, y0 + 0.004);
    circle(b, f, 0, 0, Math.min(1.8, hw * 0.2), y0 + 0.004);
  }
  // Iron railings on a granite plinth.
  const fe = c.fences ?? [];
  for (let i = 0; i + 3 < fe.length; i += 4) {
    const [x0, y0f, x1, y1] = fe.slice(i, i + 4), L = Math.hypot(x1 - x0, y1 - y0f);
    if (L < 0.3) continue;
    const f = frameOf(x0, y0f, Math.atan2(y1 - y0f, x1 - x0)), b = chunkAt((x0 + x1) / 2, (y0f + y1) / 2);
    box(b, f, 0, L, -0.2, 0.2, 0, RAIL.plinth, COLOR.plinth, Facade.Stone, 7);
    for (const v of [RAIL.plinth + 0.15, RAIL.top - 0.2]) box(b, f, 0, L, -0.03, 0.03, v, v + 0.05, COLOR.iron);
    for (let u = 0.08; u < L; u += 0.16) {
      box(b, f, u - 0.012, u + 0.012, -0.012, 0.012, RAIL.plinth, RAIL.top, COLOR.iron, 0, 0, false);
      // A spear head on each bar.
      b.tri(P(f, u - 0.04, 0, RAIL.top), P(f, u + 0.04, 0, RAIL.top), P(f, u, 0, RAIL.top + 0.12), COLOR.iron, dir(f, 0, 1));
    }
    for (let u = 0; u <= L; u += Math.max(2, L / Math.ceil(L / 3))) box(b, f, u - 0.1, u + 0.1, -0.1, 0.1, RAIL.plinth, RAIL.top + 0.15, COLOR.iron);
  }
  // Park gates: granite piers either side, a long granite wall with the name beside them, iron gates folded back.
  const ga = c.gates ?? [];
  for (let i = 0; i + GATE_STRIDE - 1 < ga.length; i += GATE_STRIDE) {
    const [x, y, ang, hw] = ga.slice(i, i + 4);
    const f = frameOf(x, y, ang), b = chunkAt(x, y);
    for (const su of [1, -1]) {
      const u0 = su * hw, u1 = su * (hw + 1.4);
      box(b, f, Math.min(u0, u1), Math.max(u0, u1), -0.6, 0.6, 0, 3.2, COLOR.granite, Facade.Ashlar, 31);
      box(b, f, Math.min(u0, u1) - 0.1, Math.max(u0, u1) + 0.1, -0.7, 0.7, 3.2, 3.45, COLOR.plinth);
      // The gate leaf folded back against the pier, inside.
      box(b, f, su > 0 ? hw - 2.4 : -hw, su > 0 ? hw : -hw + 2.4, 0.7, 0.76, 0.1, 2.2, COLOR.iron);
    }
    // The wall with the name, beyond the right-hand pier.
    const w0 = hw + 1.4, w1 = hw + 10;
    box(b, f, w0, w1, -0.4, 0.4, 0, 2.3, COLOR.granite, Facade.Ashlar, 33);
    box(b, f, w0 - 0.05, w1 + 0.05, -0.5, 0.5, 2.3, 2.5, COLOR.plinth);
    box(b, f, w0 + 1.5, w1 - 1.5, -0.46, -0.4, 1.0, 1.9, COLOR.plaque);
  }
  // Granite steps up to a door.
  const sp = c.steps ?? [];
  for (let i = 0; i + STEPS_STRIDE - 1 < sp.length; i += STEPS_STRIDE) {
    const [x, y, ang, hw, depth, h] = sp.slice(i, i + STEPS_STRIDE);
    const f = frameOf(x, y, ang), b = chunkAt(x, y), n = Math.max(2, Math.round(h / 0.15));
    for (let k = 0; k < n; k++) box(b, f, 0, depth * (1 - k / n), -hw, hw, (h * k) / n, (h * (k + 1)) / n, COLOR.step, Facade.Stone, 5 + k);
  }
}

/** What stops people and vehicles: the towers' feet, the railings, the gate piers and walls, the steps: [x0, y0, x1, y1, top] each. */
export function civicColliders(world: WorldData): number[] {
  const c = world.civic, out: number[] = [];
  if (!c) return out;
  const rect = (f: Frame, u0: number, u1: number, w0: number, w1: number, top: number) => {
    const pts = [[u0, w0], [u1, w0], [u1, w1], [u0, w1]].map(([u, w]) => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w]);
    for (let k = 0; k < 4; k++) out.push(...pts[k], ...pts[(k + 1) % 4], top);
  };
  const fe = c.fences ?? [];
  for (let i = 0; i + 3 < fe.length; i += 4) out.push(fe[i], fe[i + 1], fe[i + 2], fe[i + 3], RAIL.top);
  const ga = c.gates ?? [];
  for (let i = 0; i + GATE_STRIDE - 1 < ga.length; i += GATE_STRIDE) {
    const [x, y, ang, hw] = ga.slice(i, i + 4), f = frameOf(x, y, ang);
    rect(f, hw, hw + 1.4, -0.6, 0.6, 3.2);
    rect(f, -hw - 1.4, -hw, -0.6, 0.6, 3.2);
    rect(f, hw + 1.4, hw + 10, -0.4, 0.4, 2.3);
  }
  const sp = c.steps ?? [];
  for (let i = 0; i + STEPS_STRIDE - 1 < sp.length; i += STEPS_STRIDE) {
    const [x, y, ang, hw, depth, h] = sp.slice(i, i + STEPS_STRIDE);
    rect(frameOf(x, y, ang), 0, depth, -hw, hw, h);
  }
  const st = c.stadium ?? [];
  for (let i = 0; i + STADIUM_STRIDE - 1 < st.length; i += STADIUM_STRIDE) {
    const [cx, cy, ang, hl, hw] = st.slice(i, i + 5);
    if (hl <= 30) continue;
    for (const [su, sw] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      const [tx, ty] = towerAt(cx, cy, ang, hl, hw, su, sw);
      rect(frameOf(tx, ty, 0), -TOWER.foot, TOWER.foot, -TOWER.foot, TOWER.foot, TOWER.h);
    }
  }
  return out;
}

