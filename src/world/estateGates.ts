import * as THREE from 'three';
import type { WorldData } from './types';
import { MeshBuilder, v3, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';

// The gates of the old estates (老新村) on the streets (ISSUES B114; 政园小区 on 北园路, 百度全景 2019-04): two square
// piers of grey cement render under flat concrete caps either side of the drive, a curved sheet-metal canopy over
// the pedestrian door beside the left pier, a motorised folding gate (伸缩门) of aluminium lattice drawn part way
// across from the right pier, a guard booth (门卫室) just inside, a round no-entry sign on a post by the drive, a blue
// notice board on the left pier's wall run, and the estate's name down a white board on the left pier. Records in
// WorldData.estateGates, ESTATE_GATE_STRIDE numbers each: x, y (the drive's middle at the back of the pavement), the
// angle along the street, the drive's width, the name index, and how far the folding gate is drawn (0..1).

export const ESTATE_GATE_STRIDE = 6;
/** Pier: side (m), height; the pedestrian door's width; the folding gate's height; the booth's size and height. */
export const ESTATE_GATE = { pier: 0.6, pierH: 2.5, door: 1.3, fold: 1.55, booth: 2.0, boothH: 2.6 };

const RENDER = new THREE.Color('#bdb9b0');
const CAP = new THREE.Color('#9a968d');
const ALU = new THREE.Color('#c9ccd0');
const CANOPY = new THREE.Color('#d8dbd8');
const BOOTH = new THREE.Color('#e9e7e0');
const GLASS = new THREE.Color('#58656e');
const NOTICE = new THREE.Color('#2f5aa8');
const SIGN_RED = new THREE.Color('#c8261e');
const POLE = new THREE.Color('#8b8e91');
const UP = new THREE.Vector3(0, 1, 0);
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
const CEMENT_BAY = FACADE_LAYOUT[Facade.WallCement].bay;

/** A local frame: origin, unit vector along the street (u) and its left normal (w, into the estate); heights v. */
interface Frame { ox: number; oy: number; ux: number; uy: number }
const P = (f: Frame, u: number, w: number, v: number) => v3(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w, v);
const normal = (f: Frame, du: number, dw: number) => v3(f.ux * du - f.uy * dw, f.uy * du + f.ux * dw).normalize();
const cement = (u0: number, u1: number, v0: number, v1: number): Surface => ({
  kind: Facade.WallCement, seed: 17, uv: [[u0 / CEMENT_BAY, v0], [u1 / CEMENT_BAY, v0], [u1 / CEMENT_BAY, v1], [u0 / CEMENT_BAY, v1]],
});

function box(b: MeshBuilder, f: Frame, u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, color: THREE.Color, surface?: typeof cement): void {
  const c = (u: number, w: number, v: number) => P(f, u, w, v);
  b.quad(c(u0, w1, v0), c(u1, w1, v0), c(u1, w1, v1), c(u0, w1, v1), color, normal(f, 0, 1), surface?.(u0, u1, v0, v1));
  b.quad(c(u0, w0, v0), c(u1, w0, v0), c(u1, w0, v1), c(u0, w0, v1), color, normal(f, 0, -1), surface?.(u0, u1, v0, v1));
  b.quad(c(u0, w0, v0), c(u0, w1, v0), c(u0, w1, v1), c(u0, w0, v1), color, normal(f, -1, 0), surface?.(w0, w1, v0, v1));
  b.quad(c(u1, w0, v0), c(u1, w1, v0), c(u1, w1, v1), c(u1, w0, v1), color, normal(f, 1, 0), surface?.(w0, w1, v0, v1));
  b.quad(c(u0, w0, v1), c(u1, w0, v1), c(u1, w1, v1), c(u0, w1, v1), color, UP);
}

export interface EstateGate { f: Frame; width: number; name: string; drawn: number }

export function estateGatesOf(world: WorldData): EstateGate[] {
  const g = world.estateGates ?? [];
  const out: EstateGate[] = [];
  for (let i = 0; i + ESTATE_GATE_STRIDE - 1 < g.length; i += ESTATE_GATE_STRIDE) {
    const [x, y, ang, width, n, drawn] = g.slice(i, i + ESTATE_GATE_STRIDE);
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, width, name: world.names[n] ?? '', drawn });
  }
  return out;
}

/** Where the solid parts stand, in the gate's frame: [u0, u1, w0, w1, top] each (piers, door post, booth, folded gate). */
export function estateGateParts(g: EstateGate): [number, number, number, number, number][] {
  const { pier, pierH, door, fold, booth, boothH } = ESTATE_GATE, half = g.width / 2;
  const reach = -half + g.width * g.drawn;
  return [
    [-half - pier, -half, -pier / 2, pier / 2, pierH],
    [half, half + pier, -pier / 2, pier / 2, pierH],
    // The door's outer post, beyond the left pier.
    [-half - pier - door - 0.25, -half - pier - door, -0.15, 0.15, pierH - 0.3],
    // The booth inside, behind the right pier.
    [half + 0.2, half + 0.2 + booth, 1.0, 1.0 + booth, boothH],
    // The folding gate as drawn: from the right pier back toward the left.
    [Math.min(reach, half), half, -0.2, 0.2, fold],
  ];
}

export function addEstateGates(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  const { pier, pierH, door, fold, booth, boothH } = ESTATE_GATE;
  for (const g of estateGatesOf(world)) {
    const f = g.f, b = chunkAt(f.ox, f.oy), half = g.width / 2;
    // Piers, cement render with a darker flat cap.
    for (const [u0, u1] of [[-half - pier, -half], [half, half + pier]]) {
      box(b, f, u0, u1, -pier / 2, pier / 2, -0.05, pierH, RENDER, cement);
      box(b, f, u0 - 0.06, u1 + 0.06, -pier / 2 - 0.06, pier / 2 + 0.06, pierH, pierH + 0.12, CAP);
    }
    // The pedestrian door beside the left pier: an outer post, and over it a curved canopy on two brackets.
    const d0 = -half - pier - door, d1 = -half - pier;
    box(b, f, d0 - 0.25, d0, -0.15, 0.15, -0.05, pierH - 0.3, RENDER, cement);
    const ch = pierH - 0.15, rise = 0.35, steps = 6;
    for (let k = 0; k < steps; k++) {
      const a0 = (k / steps) * Math.PI, a1 = ((k + 1) / steps) * Math.PI;
      const w0 = -Math.cos(a0) * 0.75, w1 = -Math.cos(a1) * 0.75, v0 = ch + Math.sin(a0) * rise, v1 = ch + Math.sin(a1) * rise;
      b.quad(P(f, d0 - 0.3, w0, v0), P(f, d1 + 0.1, w0, v0), P(f, d1 + 0.1, w1, v1), P(f, d0 - 0.3, w1, v1), CANOPY, normal(f, 0, -(w0 + w1)).add(UP).normalize());
    }
    // The folding gate (伸缩门): a zigzag of aluminium bars on little wheels, its motor head at the leading end.
    const reach = -half + g.width * g.drawn, len = half - reach;
    if (len > 0.3) {
      for (const v of [0.18, fold - 0.08]) box(b, f, reach, half, -0.04, 0.04, v, v + 0.06, ALU);
      const n = Math.max(2, Math.round(len / 0.35));
      for (let k = 0; k < n; k++) {
        const u = reach + (len * k) / n, u1 = reach + (len * (k + 1)) / n;
        // One X of the lattice per bay.
        for (const [a, c] of [[0.24, fold - 0.08], [fold - 0.08, 0.24]]) {
          const dx = u1 - u, dv = c - a, l = Math.hypot(dx, dv), nx = (-dv / l) * 0.025, nv = (dx / l) * 0.025;
          b.quad(P(f, u - nx, 0, a - nv), P(f, u1 - nx, 0, c - nv), P(f, u1 + nx, 0, c + nv), P(f, u + nx, 0, a + nv), ALU, normal(f, 0, -1));
          b.quad(P(f, u + nx, 0, a + nv), P(f, u1 + nx, 0, c + nv), P(f, u1 - nx, 0, c - nv), P(f, u - nx, 0, a - nv), ALU, normal(f, 0, 1));
        }
      }
      box(b, f, reach - 0.35, reach, -0.25, 0.25, 0.05, fold + 0.1, ALU);
    }
    // The guard booth inside behind the right pier: white walls, a band of window toward the drive and the street.
    const b0 = half + 0.2, b1 = b0 + booth, bw0 = 1.0, bw1 = bw0 + booth;
    box(b, f, b0, b1, bw0, bw1, -0.05, boothH, BOOTH, cement);
    box(b, f, b0 - 0.15, b1 + 0.15, bw0 - 0.15, bw1 + 0.15, boothH, boothH + 0.15, CAP);
    b.quad(P(f, b0 + 0.2, bw0 - 0.01, 1.0), P(f, b1 - 0.2, bw0 - 0.01, 1.0), P(f, b1 - 0.2, bw0 - 0.01, 2.1), P(f, b0 + 0.2, bw0 - 0.01, 2.1), GLASS, normal(f, 0, -1));
    b.quad(P(f, b0 - 0.01, bw0 + 0.2, 1.0), P(f, b0 - 0.01, bw1 - 0.2, 1.0), P(f, b0 - 0.01, bw1 - 0.2, 2.1), P(f, b0 - 0.01, bw0 + 0.2, 2.1), GLASS, normal(f, -1, 0));
    // A round no-entry sign on a post at the right pier's street corner.
    const su = half + pier + 0.5;
    box(b, f, su - 0.04, su + 0.04, -0.6, -0.52, 0, 2.2, POLE);
    const r = 0.3, cv = 2.05;
    for (let k = 0; k < 12; k++) {
      const a0 = (k / 12) * Math.PI * 2, a1 = ((k + 1) / 12) * Math.PI * 2;
      b.tri(P(f, su, -0.62, cv), P(f, su + Math.cos(a0) * r, -0.62, cv + Math.sin(a0) * r), P(f, su + Math.cos(a1) * r, -0.62, cv + Math.sin(a1) * r), SIGN_RED, normal(f, 0, -1));
    }
    // The blue notice board on the left pier's inner face.
    box(b, f, -half - pier + 0.05, -half - 0.05, pier / 2, pier / 2 + 0.04, 1.2, 1.9, NOTICE);
  }
}

/** The estates' names, down a white board on the street face of each left pier. */
export function buildEstateGatePlaques(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'estate-gate-plaques';
  const gates = estateGatesOf(world).filter((g) => g.name);
  if (!gates.length) return group;
  const CW = 128, CH = 512;
  const c = document.createElement('canvas');
  c.width = THREE.MathUtils.ceilPowerOfTwo(CW * gates.length);
  c.height = CH;
  const ctx = c.getContext('2d')!;
  gates.forEach((g, i) => {
    const x = i * CW;
    ctx.fillStyle = '#f4f2ec';
    ctx.fillRect(x, 0, CW, CH);
    ctx.strokeStyle = '#b8b2a4';
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 4, 4, CW - 8, CH - 8);
    const chars = [...g.name];
    const step = (CH - 40) / chars.length, size = Math.min(CW * 0.7, step * 0.88);
    ctx.fillStyle = '#b3201a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size}px ${KAI}`;
    chars.forEach((ch, k) => ctx.fillText(ch, x + CW / 2, 20 + step * (k + 0.5)));
  });
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const { pier, pierH } = ESTATE_GATE;
  gates.forEach((g, i) => {
    const f = g.f, u = -g.width / 2 - pier / 2, w = -pier / 2 - 0.02, v0 = 0.7, v1 = pierH - 0.3;
    const [a, b, cc, d] = [P(f, u - 0.22, w, v0), P(f, u + 0.22, w, v0), P(f, u + 0.22, w, v1), P(f, u - 0.22, w, v1)];
    const u0 = (i * CW) / c.width, u1 = ((i + 1) * CW) / c.width;
    const n = normal(f, 0, -1);
    for (const [p, t] of [[a, [u0, 0]], [b, [u1, 0]], [cc, [u1, 1]], [a, [u0, 0]], [cc, [u1, 1]], [d, [u0, 1]]] as const) {
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(t[0], t[1]);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: t })));
  return group;
}
