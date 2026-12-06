import * as THREE from 'three';
import type { WorldData } from './types';
import { LAMPS } from './night';

// 美罗商城's corner on 人民路 and 观前街 (ISSUES B226; 百度全景 2022-09 0900290012220908124934067AP h80, …35114AP h120;
// 照片 gq_commons_14 2018). The house itself is the generator's (fillGaps.mjs: a glass house, `gw`, its corner rounded into a
// drum, `mr`); here what stands out of it: green glass fins up the drum, a white band over the ground floor with the
// mall's name (a pun on it) in dark letters along the drum, and a white crown round the top.

/** The white band over the shops: from, to (m above the pavement), how far out. */
const BAND = { z0: 4.1, z1: 4.9, out: 0.9 };
/** The crown: this far below the roof to this far above it, how far out. */
const CROWN = { down: 1.1, up: 0.35, out: 0.35 };
/** A fin: thickness across, depth out from the glass, from the band's top to under the crown. */
const FIN = { t: 0.09, out: 0.42 };
/** Not the store's own name (用户 12-05「商户不要用原名」): a pun, as the chains' (shopfronts.mjs). */
const NAME = 'MAYLO 美箩';

export function buildMeiluo(world: WorldData, heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'meiluo';
  const b = world.buildings.find((q) => q.mr);
  if (!b || b.p.length < 24) return group;
  const n = b.p.length / 2, raw = (i: number) => [b.p[2 * (((i % n) + n) % n)], b.p[2 * (((i % n) + n) % n) + 1]] as const;
  // The drum: eight edges in a row the same length (later steps of the build may have turned where the ring begins).
  const len = (i: number) => { const [ax, ay] = raw(i), [bx, by] = raw(i + 1); return Math.hypot(bx - ax, by - ay); };
  let s0 = -1;
  for (let i = 0; i < n && s0 < 0; i++) {
    const l0 = len(i);
    if (l0 < 3 && Array.from({ length: 8 }, (_, k) => len(i + k)).every((l) => Math.abs(l - l0) < 0.08 * l0)) s0 = i;
  }
  if (s0 < 0) { console.warn('[meiluo] no drum found in the ring'); return group; }
  /** Point i of the street side: 0 the straight before the drum, 1–9 the drum, 10 the straight after. */
  const pt = (i: number) => raw(s0 - 1 + i);
  // Outward: the ring's turning way decides which side of each edge is outside.
  let area = 0;
  for (let i = 0; i < n; i++) { const [ax, ay] = pt(i), [bx, by] = pt(i + 1); area += ax * by - bx * ay; }
  const sgn = area > 0 ? 1 : -1;
  /** Outward unit normal at point i (the mean of its two edges' along the street side). */
  const edgeN = (i: number) => { const [ax, ay] = pt(i), [bx, by] = pt(i + 1), L = Math.hypot(bx - ax, by - ay) || 1; return [(sgn * (by - ay)) / L, (-sgn * (bx - ax)) / L] as const; };
  const nAt = (i: number) => {
    const a = i > 0 ? edgeN(i - 1) : edgeN(i), c = i < 10 ? edgeN(i) : edgeN(i - 1), x = a[0] + c[0], y = a[1] + c[1], L = Math.hypot(x, y) || 1;
    return [x / L, y / L] as const;
  };
  const ground = Math.min(...Array.from({ length: 11 }, (_, i) => heightAt(...pt(i))));
  const top = ground + b.h;
  const white: number[] = [], green: number[] = [];
  /** A strip along the street side (points 0–10) between heights z0, z1, standing `out` proud: face, top, underside, ends. */
  const strip = (z0: number, z1: number, out: number) => {
    for (let i = 0; i < 10; i++) {
      const [ax, ay] = pt(i), [bx, by] = pt(i + 1), na = nAt(i), nb = nAt(i + 1);
      const A = [ax + na[0] * out, ay + na[1] * out], B = [bx + nb[0] * out, by + nb[1] * out];
      quad(white, [ax, ay, z0], [bx, by, z0], [B[0], B[1], z0], [A[0], A[1], z0]);
      quad(white, [A[0], A[1], z0], [B[0], B[1], z0], [B[0], B[1], z1], [A[0], A[1], z1]);
      quad(white, [A[0], A[1], z1], [B[0], B[1], z1], [bx, by, z1], [ax, ay, z1]);
    }
    for (const i of [0, 10]) {
      const [ax, ay] = pt(i), nn = nAt(i), A = [ax + nn[0] * out, ay + nn[1] * out];
      quad(white, [ax, ay, z0], [A[0], A[1], z0], [A[0], A[1], z1], [ax, ay, z1]);
    }
  };
  strip(ground + BAND.z0, ground + BAND.z1, BAND.out);
  strip(top - CROWN.down, top + CROWN.up, CROWN.out);
  // Fins: at each of the drum's points and halfway between, from the band to the crown.
  for (let i = 1; i <= 9; i++) {
    for (const f of i < 9 ? [0, 0.5] : [0]) {
      const [ax, ay] = pt(i), [bx, by] = pt(i + 1), x = ax + (bx - ax) * f, y = ay + (by - ay) * f;
      const nn = nAt(i), tx = -nn[1], ty = nn[0];
      const h = FIN.t / 2, z0 = ground + BAND.z1, z1 = top - CROWN.down;
      const P = (u: number, v: number) => [x + tx * u + nn[0] * v, y + ty * u + nn[1] * v];
      for (const s of [-1, 1]) { const p0 = P(s * h, 0), p1 = P(s * h, FIN.out); quad(green, [p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1]); }
      const a = P(-h, FIN.out), d = P(h, FIN.out);
      quad(green, [a[0], a[1], z0], [d[0], d[1], z0], [d[0], d[1], z1], [a[0], a[1], z1]);
    }
  }
  const mesh = (pos: number[], color: string) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide }));
  };
  // The drum's own glass, dark blue (全景 2022-09, 照片 _14), a skin just proud of the house's glass between the band and the
  // crown: the town's glass walls are pale grey-blue. At night lit from inside, warm, with the street lamps.
  const skin: number[] = [];
  for (let i = 0; i < 10; i++) {
    const [ax, ay] = pt(i), [bx, by] = pt(i + 1), na = nAt(i), nb = nAt(i + 1), o = 0.03;
    quad(skin, [ax + na[0] * o, ay + na[1] * o, ground + BAND.z1], [bx + nb[0] * o, by + nb[1] * o, ground + BAND.z1], [bx + nb[0] * o, by + nb[1] * o, top - CROWN.down], [ax + na[0] * o, ay + na[1] * o, top - CROWN.down]);
  }
  const glass = mesh(skin, '#2b4364');
  const gm = glass.material as THREE.MeshLambertMaterial;
  gm.emissive = new THREE.Color('#2e2618');
  gm.onBeforeCompile = (shader) => {
    shader.uniforms.uLamps = LAMPS;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLamps;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
  };
  gm.customProgramCacheKey = () => 'meiluo-glass';
  group.add(mesh(white, '#e8e5de'), mesh(green, '#4f8a76'), glass);
  // The name: one glyph to a small panel on the band's face, round the drum from its middle.
  const chars = [...NAME];
  const mid = 5, [mx, my] = pt(mid), [ox, oy] = pt(4), [px, py] = pt(6);
  // The drum's centre and radius from three of its points.
  const cen = circle([ox, oy], [mx, my], [px, py]);
  if (cen) {
    const R = cen.r + BAND.out + 0.02, a0 = Math.atan2(my - cen.y, mx - cen.x), gw = 0.62, gh = 0.62;
    const tex = glyphAtlas(chars);
    const pos: number[] = [], uv: number[] = [];
    const turn = sgn; // which way round the ring runs, seen from above: left to right as one faces the drum
    chars.forEach((ch, k) => {
      if (ch === ' ') return;
      const a = a0 + (turn * ((k - (chars.length - 1) / 2) * gw)) / R, da = (turn * gw * 0.46) / R;
      const q = (aa: number) => [cen.x + Math.cos(aa) * R, cen.y + Math.sin(aa) * R];
      const L = q(a - da), Rt = q(a + da), z0 = ground + (BAND.z0 + BAND.z1) / 2 - gh / 2, z1 = z0 + gh;
      quad(pos, [L[0], L[1], z0], [Rt[0], Rt[1], z0], [Rt[0], Rt[1], z1], [L[0], L[1], z1]);
      const u0 = k / chars.length, u1 = (k + 1) / chars.length;
      uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
  }
  return group;
}

/** Two triangles a b c, a c d, in map metres (x east, y north, z up) to the scene's (x, height, -north). */
function quad(out: number[], a: number[], b: number[], c: number[], d: number[]): void {
  for (const p of [a, b, c, a, c, d]) out.push(p[0], p[2], -p[1]);
}

function circle(a: number[], b: number[], c: number[]): { x: number; y: number; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-6) return null;
  const s = (p: number[]) => p[0] * p[0] + p[1] * p[1];
  const x = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d;
  const y = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}

/** The glyphs side by side, dark grey on clear. */
function glyphAtlas(chars: string[]): THREE.CanvasTexture {
  const cell = 128, cv = document.createElement('canvas');
  cv.width = cell * chars.length; cv.height = cell;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#2a2c30';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  chars.forEach((ch, k) => {
    g.font = /[A-Z]/.test(ch) ? `600 ${cell * 0.82}px "Helvetica Neue", Arial, sans-serif` : `600 ${cell * 0.8}px "PingFang SC", "Hiragino Sans GB", sans-serif`;
    g.fillText(ch, cell * (k + 0.5), cell * 0.54);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
