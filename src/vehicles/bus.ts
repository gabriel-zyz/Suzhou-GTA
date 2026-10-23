import * as THREE from 'three';
import { AMBER, BODY, CHROME, DARK, DRL, GLASS, KIND, LIGHT, PLATE, PLATE_EDGE, RUBBER, TAIL, TRIM, beam, box, indexed, merge, part, plateFace } from './parts';
import { PLATE_STYLE, plateCode } from './plates';
import { Mesh } from './shell';

// The city bus (ISSUES V27), after the 10.5 m battery buses that run through the old town (Wikimedia
// Commons, Suzhou Bus Group's Higer buses at 乐桥北 and 竹辉路 2026, 1-3470 front and back), at 90% of
// the old 12 m model's size (the user's call, 10-11): a box with every edge rounded, a silver lower
// body and roof, one long gloss-black band round the windows, the black front with its "smile"
// dipping between the headlamps, edged in teal, the teal lines along the band, the big black rear
// window with the route on an LED in it. Each bus its own (its traits, traits.ts): the plain livery
// (the black dip with a teal arrow along the lower side) or one of four adverts wrapped round the
// lower sides, its route on the LEDs, front, side and back, its own plates, how worn it is. Doors on
// the right that swing out and slide open at a stop. Through the glass: the driver at the wheel with
// the fare box by the door, blue seats (orange ones at the front for the old and the pregnant), the
// raised floor at the back, yellow poles and rails with straps, the light strips along the ceiling,
// and passengers sat and standing (traffic.ts).

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Its numbers (m; nose along +z, the driver's side, the left, +x; the doors on the right, -x). */
export const BUS = {
  hw: 1.125, hl: 5.4,
  /** Top of the roof, and of the pods on it. */
  roof: 2.66, top: 2.92,
  wheel: 0.45, track: 0.93, axles: [2.88, -2.47] as const,
  /** The middle of the front and the middle door, along it. */
  frontDoor: 4.15, middleDoor: -1.15,
  /** The low floor's height, one step up from the road. */
  floor: 0.34,
};

const HW = BUS.hw, HL = BUS.hl, H = BUS.roof, R = 0.2, XF = HW - R, ZF = HL - R;
/** Bands up the body: rubbing strip, silver, teal line, the black band with the windows, teal line, silver. */
const Y0 = 0.24, RUB = 0.31, TEAL_LO = 0.975, BAND_LO = 1.0, WIN_LO = 1.07, WIN_HI = 2.24, BAND_HI = 2.3, TEAL_HI = 2.325, TOP = H - R;
const WY = BUS.wheel, AR = 0.52;
const DOOR_TOP = 2.2;
const DOORS: [number, number][] = [[3.55, 4.75], [-1.75, -0.55]];
const FLOOR = BUS.floor, REAR_FLOOR = 0.62, STEP = -1.95;
/** How far in the lining is from the skin. */
const LINE = 0.035;
const TEAL = '#16a39b';
const INNER = '#a9aeb3', CEIL = '#d5d8da', FRAME_IN = '#34373b', FLOOR_C = '#55595d';
const SEAT = '#2e4f8a', PRIORITY = '#c65226', POLE = '#e0b228';
const GLOSS = KIND.chrome, CAB = KIND.litCabin;
/** The advert panels on the lower sides (z), and the LED's proportions (all three the same). */
const AD = { z0: -1.88, z1: 2.3, y0: 0.33, y1: TEAL_LO, right: -0.55 };

/** Bus words on the vehicles' plates (vehicleMaterial: drawn from busAtlas, not the plate atlas). */
export const BUS_CODE = { ad: plateCode(7, 0), adShort: plateCode(7, 1), route: plateCode(7, 2) } as const;
export const BUS_CODE_NUMBER = { ad: 112, adShort: 113, route: 114 } as const;

/** The windows on side s (z ranges): the driver's and seven down the left; round the doors on the right. */
function windowsOf(s: number): [number, number][] {
  const out: [number, number][] = [];
  const run = (z0: number, z1: number, n: number) => {
    const w = (z1 - z0) / n;
    for (let k = 0; k < n; k++) out.push([z0 + k * w + 0.035, z0 + (k + 1) * w - 0.035]);
  };
  if (s > 0) {
    run(-5.06, 3.52, 7);
    out.push([3.6, 5.1]);
  } else {
    run(-5.06, -1.82, 3);
    run(-0.48, 3.48, 3);
    out.push([4.83, 5.1]);
  }
  return out;
}

/** A flat face: u across it, y up; its outward normal. */
interface Face { put: (u: number, y: number, off?: number) => V3; n: V3; u: [number, number] }
const sideFace = (s: number): Face => ({ put: (u, y, off = 0) => V(s * (HW + off), y, u), n: V(s, 0, 0), u: [-ZF, ZF] });
const frontFace: Face = { put: (u, y, off = 0) => V(u, y, HL + off), n: V(0, 0, 1), u: [-XF, XF] };
const rearFace: Face = { put: (u, y, off = 0) => V(u, y, -HL - off), n: V(0, 0, -1), u: [-XF, XF] };

/** A hole through a band (a window, a door, a wheel arch): from u0 to u1, y between lo(u) and hi(u). */
interface Notch { u0: number; u1: number; lo: (u: number) => number; hi: (u: number) => number; samples: number }

const archNotch = (c: number): Notch => ({ u0: c - AR, u1: c + AR, lo: () => -9, hi: (z) => WY + Math.sqrt(Math.max(0, AR * AR - (z - c) ** 2)), samples: 16 });

function sideNotches(s: number): Notch[] {
  return [
    ...BUS.axles.map(archNotch),
    ...(s < 0 ? DOORS.map(([d0, d1]) => ({ u0: d0, u1: d1, lo: () => -9, hi: () => DOOR_TOP, samples: 1 })) : []),
    ...windowsOf(s).map(([z0, z1]) => ({ u0: z0, u1: z1, lo: () => WIN_LO, hi: () => WIN_HI, samples: 1 })),
  ];
}

/** A quad of the skin (corners counter-clockwise or not: Mesh sets the winding), with what the lining behind it is. */
interface Quad { p: V3[]; n: V3[]; color: string; kind: number; inner: string }

/** The meshes by colour and kind. */
class Parts {
  private readonly meshes = new Map<string, Mesh>();
  readonly extra: THREE.BufferGeometry[] = [];
  mesh(color: string, kind: number): Mesh {
    const k = `${color}|${kind}`;
    let m = this.meshes.get(k);
    if (!m) this.meshes.set(k, (m = new Mesh(color, kind)));
    return m;
  }
  quad(color: string, kind: number, p: V3[], n: V3 | V3[]): void {
    const ns = Array.isArray(n) ? n : [n, n, n, n];
    const m = this.mesh(color, kind);
    m.tri(p[0], p[1], p[2], ns[0], ns[1], ns[2]);
    m.tri(p[0], p[2], p[3], ns[0], ns[2], ns[3]);
  }
  geometries(): THREE.BufferGeometry[] {
    return [...[...this.meshes.values()].map((m) => m.geometry()).filter((g): g is THREE.BufferGeometry => !!g), ...this.extra];
  }
}

/**
 * A band [ya, yb] across a face, less its notches: rectangles where there are none, and over and
 * under each notch the band's parts that are left (following an arch's curve).
 */
function band(out: Quad[], f: Face, ya: number, yb: number, notches: Notch[], color: string, kind: number, inner: string): void {
  const cuts = new Set<number>(f.u);
  for (const n of notches) for (let k = 0; k <= n.samples; k++) cuts.add(n.u0 + ((n.u1 - n.u0) * k) / n.samples);
  const us = [...cuts].filter((u) => u >= f.u[0] - 1e-6 && u <= f.u[1] + 1e-6).sort((a, b) => a - b);
  const clampY = (y: number) => Math.min(yb, Math.max(ya, y));
  const add = (ua: number, ub: number, a0: number, b0: number, a1: number, b1: number) => {
    if (a1 - a0 < 1e-4 && b1 - b0 < 1e-4) return;
    out.push({ p: [f.put(ua, a0), f.put(ub, b0), f.put(ub, b1), f.put(ua, a1)], n: [f.n, f.n, f.n, f.n], color, kind, inner });
  };
  for (let i = 0; i + 1 < us.length; i++) {
    const ua = us[i], ub = us[i + 1], mid = (ua + ub) / 2;
    if (ub - ua < 1e-5) continue;
    const n = notches.find((o) => mid > o.u0 && mid < o.u1);
    if (!n) { add(ua, ub, ya, ya, yb, yb); continue; }
    const loA = clampY(n.lo(ua)), loB = clampY(n.lo(ub)), hiA = clampY(n.hi(ua)), hiB = clampY(n.hi(ub));
    add(ua, ub, ya, ya, loA, loB);
    add(ua, ub, hiA, hiB, yb, yb);
  }
}

/** A vertical corner (sx, sz the side and end it joins) from y0 to y1: θ from facing the side to facing the end. */
function corner(out: Quad[], sx: number, sz: number, y0: number, y1: number, color: string, kind: number, inner: string, steps = 6): void {
  for (let k = 0; k < steps; k++) {
    const a = (k / steps) * Math.PI / 2, b = ((k + 1) / steps) * Math.PI / 2;
    const na = V(sx * Math.cos(a), 0, sz * Math.sin(a)), nb = V(sx * Math.cos(b), 0, sz * Math.sin(b));
    const pa = (y: number) => V(sx * XF + na.x * R, y, sz * ZF + na.z * R), pb = (y: number) => V(sx * XF + nb.x * R, y, sz * ZF + nb.z * R);
    out.push({ p: [pa(y0), pb(y0), pb(y1), pa(y1)], n: [na, nb, nb, na], color, kind, inner });
  }
}

/** The rounded edges and corners along the roof, and the roof. */
function roof(out: Quad[]): void {
  const steps = 5;
  const arc = (k: number) => (k / steps) * Math.PI / 2;
  for (let k = 0; k < steps; k++) {
    const a = arc(k), b = arc(k + 1);
    // Along the sides (silver), over the front (black) and the back (silver).
    for (const sx of [1, -1]) {
      const na = V(sx * Math.cos(a), Math.sin(a), 0), nb = V(sx * Math.cos(b), Math.sin(b), 0);
      const p = (n: V3, z: number) => V(sx * XF + n.x * R, TOP + n.y * R, z);
      out.push({ p: [p(na, -ZF), p(na, ZF), p(nb, ZF), p(nb, -ZF)], n: [na, na, nb, nb], color: BODY, kind: KIND.paint, inner: CEIL });
    }
    for (const sz of [1, -1]) {
      const na = V(0, Math.sin(a), sz * Math.cos(a)), nb = V(0, Math.sin(b), sz * Math.cos(b));
      const p = (n: V3, x: number) => V(x, TOP + n.y * R, sz * ZF + n.z * R);
      const [color, kind] = sz > 0 ? [DARK, GLOSS] : [BODY, KIND.paint];
      out.push({ p: [p(na, -XF), p(na, XF), p(nb, XF), p(nb, -XF)], n: [na, na, nb, nb], color, kind, inner: CEIL });
    }
    // The four corners, a part of a sphere each.
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const [color, kind] = sz > 0 ? [DARK, GLOSS] : [BODY, KIND.paint];
        for (let j = 0; j < 6; j++) {
          const t0 = (j / 6) * Math.PI / 2, t1 = ((j + 1) / 6) * Math.PI / 2;
          const n = (phi: number, th: number) => V(sx * Math.cos(phi) * Math.cos(th), Math.sin(phi), sz * Math.cos(phi) * Math.sin(th));
          const p = (v: V3) => V(sx * XF + v.x * R, TOP + v.y * R, sz * ZF + v.z * R);
          const ns = [n(a, t0), n(a, t1), n(b, t1), n(b, t0)];
          out.push({ p: ns.map(p), n: ns, color, kind, inner: CEIL });
        }
      }
    }
  }
  const up = V(0, 1, 0);
  out.push({ p: [V(-XF, H, -ZF), V(XF, H, -ZF), V(XF, H, ZF), V(-XF, H, ZF)], n: [up, up, up, up], color: BODY, kind: KIND.paint, inner: CEIL });
}

/** The skin, band by band (with what's behind it inside). */
function skin(): Quad[] {
  const out: Quad[] = [];
  for (const s of [1, -1]) {
    const f = sideFace(s), notches = sideNotches(s);
    band(out, f, Y0, RUB, notches, TRIM, KIND.trim, INNER);
    band(out, f, RUB, TEAL_LO, notches, BODY, KIND.paint, INNER);
    band(out, f, TEAL_LO, BAND_LO, notches, TEAL, KIND.trim, INNER);
    band(out, f, BAND_LO, BAND_HI, notches, DARK, GLOSS, FRAME_IN);
    band(out, f, BAND_HI, TEAL_HI, notches, TEAL, KIND.trim, CEIL);
    band(out, f, TEAL_HI, TOP, notches, BODY, KIND.paint, CEIL);
  }
  // The front: the bottom lip, silver (the black mask and lamps go on over it), black round the windscreen and above.
  const screen: Notch = { u0: -XF + 0.03, u1: XF - 0.03, lo: () => 1.03, hi: () => 2.12, samples: 1 };
  band(out, frontFace, Y0, RUB, [], TRIM, KIND.trim, INNER);
  band(out, frontFace, RUB, BAND_LO, [], BODY, KIND.paint, INNER);
  band(out, frontFace, BAND_LO, TOP, [screen], DARK, GLOSS, FRAME_IN);
  // The back: the bumper, silver, the teal lines round the black band and its window.
  const back: Notch = { u0: -XF + 0.06, u1: XF - 0.06, lo: () => 1.1, hi: () => 2.22, samples: 1 };
  band(out, rearFace, Y0, 0.4, [], TRIM, KIND.trim, INNER);
  band(out, rearFace, 0.4, TEAL_LO, [], BODY, KIND.paint, INNER);
  band(out, rearFace, TEAL_LO, BAND_LO, [], TEAL, KIND.trim, INNER);
  band(out, rearFace, BAND_LO, BAND_HI, [back], DARK, GLOSS, FRAME_IN);
  band(out, rearFace, BAND_HI, TEAL_HI, [], TEAL, KIND.trim, CEIL);
  band(out, rearFace, TEAL_HI, TOP, [], BODY, KIND.paint, CEIL);
  for (const sx of [1, -1]) {
    corner(out, sx, 1, Y0, RUB, TRIM, KIND.trim, INNER);
    corner(out, sx, 1, RUB, TEAL_LO, BODY, KIND.paint, INNER);
    corner(out, sx, 1, TEAL_LO, BAND_LO, TEAL, KIND.trim, INNER);
    corner(out, sx, 1, BAND_LO, TOP, DARK, GLOSS, FRAME_IN);
    corner(out, sx, -1, Y0, 0.4, TRIM, KIND.trim, INNER);
    corner(out, sx, -1, 0.4, TEAL_LO, BODY, KIND.paint, INNER);
    corner(out, sx, -1, TEAL_LO, BAND_LO, TEAL, KIND.trim, INNER);
    corner(out, sx, -1, BAND_LO, BAND_HI, DARK, GLOSS, FRAME_IN);
    corner(out, sx, -1, BAND_HI, TEAL_HI, TEAL, KIND.trim, CEIL);
    corner(out, sx, -1, TEAL_HI, TOP, BODY, KIND.paint, CEIL);
  }
  roof(out);
  return out;
}

// ---------- things laid on the skin ----------

/** A strip on side s from z0 to z1 between bottom(z) and top(z), `off` proud; not across the doors. */
function sideStrip(P: Parts, s: number, z0: number, z1: number, bottom: (z: number) => number, top: (z: number) => number, off: number, color: string, kind: number, n = 1): void {
  const f = sideFace(s);
  for (let k = 0; k < n; k++) {
    const za = z0 + ((z1 - z0) * k) / n, zb = z0 + ((z1 - z0) * (k + 1)) / n, mid = (za + zb) / 2;
    if (s < 0 && DOORS.some(([d0, d1]) => mid > d0 && mid < d1)) continue;
    P.quad(color, kind, [f.put(za, bottom(za), off), f.put(zb, bottom(zb), off), f.put(zb, top(zb), off), f.put(za, top(za), off)], f.n);
  }
}

/** A strip on the front or back (face f) from u0 to u1 between bottom(u) and top(u). */
function faceStrip(P: Parts, f: Face, u0: number, u1: number, bottom: (u: number) => number, top: (u: number) => number, off: number, color: string, kind: number, n = 1): void {
  for (let k = 0; k < n; k++) {
    const ua = u0 + ((u1 - u0) * k) / n, ub = u0 + ((u1 - u0) * (k + 1)) / n;
    P.quad(color, kind, [f.put(ua, bottom(ua), off), f.put(ub, bottom(ub), off), f.put(ub, top(ub), off), f.put(ua, top(ua), off)], f.n);
  }
}

const rectOn = (P: Parts, f: Face, u0: number, u1: number, y0: number, y1: number, off: number, color: string, kind: number) => faceStrip(P, f, u0, u1, () => y0, () => y1, off, color, kind);
const rectOnSide = (P: Parts, s: number, z0: number, z1: number, y0: number, y1: number, off: number, color: string, kind: number) => sideStrip(P, s, z0, z1, () => y0, () => y1, off, color, kind);

/** A disc on a face, at (u, y), `off` proud. */
function discOn(P: Parts, f: Face, u: number, y: number, r: number, off: number, color: string, kind: number, n = 12): void {
  const m = P.mesh(color, kind), c = f.put(u, y, off);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
    m.tri(c, f.put(u + Math.cos(a) * r, y + Math.sin(a) * r, off), f.put(u + Math.cos(b) * r, y + Math.sin(b) * r, off), f.n);
  }
}

/** A strip round a vertical corner, from angle a0 to a1 (0 facing the side, π/2 the end), y0 to y1. */
function cornerStrip(P: Parts, sx: number, sz: number, a0: number, a1: number, y0: number, y1: number, off: number, color: string, kind: number, n = 3): void {
  for (let k = 0; k < n; k++) {
    const a = a0 + ((a1 - a0) * k) / n, b = a0 + ((a1 - a0) * (k + 1)) / n;
    const na = V(sx * Math.cos(a), 0, sz * Math.sin(a)), nb = V(sx * Math.cos(b), 0, sz * Math.sin(b));
    const p = (nn: V3, y: number) => V(sx * XF + nn.x * (R + off), y, sz * ZF + nn.z * (R + off));
    P.quad(color, kind, [p(na, y0), p(nb, y0), p(nb, y1), p(na, y1)], [na, nb, nb, na]);
  }
}

/**
 * A lettered panel (plates.ts plateFace's way: its colour holds where on it each corner is, r
 * across and g up, and in b what it shows): corners bottom-left, bottom-right, top-right, top-left
 * as someone looking at it sees them, `u` across it at the left and right edges.
 */
function coded(corners: V3[], n: V3, code: number, u: [number, number] = [0, 1]): THREE.BufferGeometry {
  const uv = [[u[0], 0], [u[1], 0], [u[1], 1], [u[0], 1]];
  const e = new THREE.Vector3().subVectors(corners[1], corners[0]).cross(new THREE.Vector3().subVectors(corners[2], corners[0]));
  const order = e.dot(n) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  const pos: number[] = [], nor: number[] = [];
  for (const i of order) { pos.push(corners[i].x, corners[i].y, corners[i].z); nor.push(n.x, n.y, n.z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const p = part(g, PLATE, 0, 0, 0, KIND.plate);
  const col = p.getAttribute('color');
  order.forEach((i, k) => col.setXYZ(k, uv[i][0], uv[i][1], code));
  return p;
}

/** The route on an LED, on face f between (u0, y0) and (u1, y1), `off` proud. */
function routeSign(f: Face, u0: number, u1: number, y0: number, y1: number, off: number): THREE.BufferGeometry {
  return coded([f.put(u0, y0, off), f.put(u1, y0, off), f.put(u1, y1, off), f.put(u0, y1, off)], f.n, BUS_CODE.route);
}

/** The adverts on the lower sides (gone on a bus in the plain livery): a long one on the left, a shorter one on the right, ahead of the middle door. */
function adverts(off: number): THREE.BufferGeometry[] {
  const x = HW + off;
  return [
    // Seen from the left the front is on the left: across from the nose back.
    coded([V(x, AD.y0, AD.z1), V(x, AD.y0, AD.z0), V(x, AD.y1, AD.z0), V(x, AD.y1, AD.z1)], V(1, 0, 0), BUS_CODE.ad),
    coded([V(-x, AD.y0, AD.right), V(-x, AD.y0, AD.z1), V(-x, AD.y1, AD.z1), V(-x, AD.y1, AD.right)], V(-1, 0, 0), BUS_CODE.adShort),
  ];
}

/** The plain livery's black dip under the windows, between the wheels: its lower edge (y) along z. */
function dipY(z: number, s: number): number {
  const front = THREE.MathUtils.smoothstep(z, 1.7, 2.32);
  const back = s > 0 ? 1 - THREE.MathUtils.smoothstep(z, -1.94, -1.25) : 0;
  return 0.6 + 0.04 * THREE.MathUtils.smoothstep(z, -1.2, 1.5) + (TEAL_LO - 0.62) * Math.max(front, back);
}

/** The black mask's lower edge across the front (the "smile"), over the silver between the lamps. */
const maskY = (x: number) => 0.6 + (BAND_LO - 0.6) * THREE.MathUtils.smoothstep(Math.abs(x) / XF, 0.32, 0.98);

function exterior(P: Parts): void {
  const front = frontFace, back = rearFace;
  // ----- the sides -----
  for (const s of [1, -1]) {
    const f = sideFace(s);
    // The plain livery: the black dip, its teal edge, a teal arrow along it pointing forward.
    const z0 = s > 0 ? -1.94 : AD.right;
    sideStrip(P, s, z0, 2.32, (z) => dipY(z, s), () => BAND_LO, 0.003, DARK, GLOSS, 24);
    sideStrip(P, s, z0, 2.32, (z) => dipY(z, s) - 0.026, (z) => dipY(z, s), 0.003, TEAL, KIND.trim, 24);
    const ax0 = s > 0 ? -1.05 : -0.3, ax1 = 1.45;
    sideStrip(P, s, ax0, ax1 - 0.18, () => 0.745, () => 0.79, 0.004, TEAL, KIND.trim);
    P.mesh(TEAL, KIND.trim).tri(f.put(ax1 - 0.18, 0.745, 0.004), f.put(ax1 - 0.18, 0.79, 0.004), f.put(ax1, 0.79, 0.004), f.n);
    // The black lip round each wheel arch, down its sides.
    for (const c of BUS.axles) {
      const m = P.mesh('#1e2022', KIND.trim);
      const n = 14;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI, b = ((k + 1) / n) * Math.PI;
        const p = (t: number, r: number) => f.put(c + Math.cos(t) * r, WY + Math.sin(t) * r, 0.004);
        m.tri(p(a, AR), p(b, AR), p(b, AR + 0.05), f.n);
        m.tri(p(a, AR), p(b, AR + 0.05), p(a, AR + 0.05), f.n);
      }
      for (const e of [-1, 1]) rectOnSide(P, s, c + e * AR - (e < 0 ? 0.05 : 0), c + e * AR + (e > 0 ? 0.05 : 0), Y0, WY, 0.004, '#1e2022', KIND.trim);
    }
    // Amber markers along the skirt (lit with the lamps), the indicator repeater by the front.
    const markers = s > 0 ? [5.0, 1.85, -0.3, -3.4, -5.0] : [5.0, 1.85, -0.3, -3.4, -5.0];
    for (const z of markers) rectOnSide(P, s, z - 0.045, z + 0.045, 0.4, 0.44, 0.005, AMBER, KIND.lamp);
    rectOnSide(P, s, 5.0, 5.12, 0.84, 0.875, 0.005, AMBER, KIND.indicator);
    // The charging flap's shut lines, back by the rear wheel.
    for (const [za, zb, ya, yb] of [[-4.5, -3.9, 0.45, 0.458], [-4.5, -3.9, 0.872, 0.88], [-4.5, -4.492, 0.45, 0.88], [-3.908, -3.9, 0.45, 0.88]] as const) rectOnSide(P, s, za, zb, ya, yb, 0.003, '#2a2c2f', KIND.trim);
    // The windows' sliding lights at the top: a rail across and a frame up the middle.
    for (const [z0w, z1w] of windowsOf(s)) {
      if (z1w - z0w < 0.6) continue;
      rectOnSide(P, s, z0w, z1w, 1.84, 1.87, -0.008, DARK, GLOSS);
      const zm = (z0w + z1w) / 2;
      rectOnSide(P, s, zm - 0.015, zm + 0.015, 1.87, WIN_HI, -0.008, DARK, GLOSS);
    }
    // Mud flaps behind the wheels.
    for (const c of BUS.axles) P.extra.push(box(0.012, 0.34, 0.32, RUBBER, s * (HW - 0.17), 0.29, c - AR - 0.05));
  }
  // The right side's route LED, inside the window behind the front door.
  P.extra.push(routeSign({ put: (u, y, off = 0) => V(-(HW - 0.05 - off), y, u), n: V(-1, 0, 0), u: [0, 0] }, 2.36, 3.4, 2.0, 2.16, 0));
  // ----- the doors (the right side): two leaves each, glazed top and bottom, in black frames -----
  for (const [d0, d1] of DOORS) {
    const mid = (d0 + d1) / 2, x = -(HW - 0.025);
    for (const [a, b] of [[d0 + 0.012, mid - 0.004], [mid + 0.004, d1 - 0.012]]) {
      const frame = (za: number, zb: number, ya: number, yb: number, color = DARK) => P.extra.push(box(0.04, yb - ya, zb - za, color, x, (ya + yb) / 2, (za + zb) / 2, color === DARK ? GLOSS : KIND.trim));
      frame(a, a + 0.05, 0.3, 2.17);
      frame(b - 0.05, b, 0.3, 2.17);
      frame(a, b, 0.3, 0.36);
      frame(a, b, 2.12, 2.17);
      frame(a, b, 1.0, 1.05);
      // The rubber where the leaves meet.
      if (a > mid) frame(a, a + 0.02, 0.3, 2.17, RUBBER);
      else frame(b - 0.02, b, 0.3, 2.17, RUBBER);
    }
    // Inside the doorway: its sides and top, dark, and the floor's edge with its yellow nosing.
    const j = P.mesh('#1c1d1f', KIND.trim);
    for (const z of [d0, d1]) j.tri(V(-HW, Y0, z), V(-(HW - LINE), Y0, z), V(-(HW - LINE), DOOR_TOP, z), V(0, 0, z === d0 ? 1 : -1)), j.tri(V(-HW, Y0, z), V(-(HW - LINE), DOOR_TOP, z), V(-HW, DOOR_TOP, z), V(0, 0, z === d0 ? 1 : -1));
    P.quad('#1c1d1f', KIND.trim, [V(-HW, DOOR_TOP, d0), V(-HW, DOOR_TOP, d1), V(-(HW - LINE), DOOR_TOP, d1), V(-(HW - LINE), DOOR_TOP, d0)], V(0, -1, 0));
    P.extra.push(box(0.012, FLOOR - 0.2, d1 - d0, FLOOR_C, -(HW - 0.085), (FLOOR + 0.2) / 2, mid, CAB));
    P.extra.push(box(0.05, 0.012, d1 - d0, POLE, -(HW - 0.1), FLOOR + 0.004, mid, CAB));
  }
  // The windows' and windscreen's reveals, between the skin and the lining.
  const reveal = P.mesh('#202224', KIND.trim);
  for (const s of [1, -1]) {
    for (const [z0, z1] of windowsOf(s)) {
      const o = s * HW, i = s * (HW - LINE);
      reveal.tri(V(o, WIN_LO, z0), V(i, WIN_LO, z0), V(i, WIN_LO, z1), V(0, 1, 0)); reveal.tri(V(o, WIN_LO, z0), V(i, WIN_LO, z1), V(o, WIN_LO, z1), V(0, 1, 0));
      reveal.tri(V(o, WIN_HI, z0), V(i, WIN_HI, z0), V(i, WIN_HI, z1), V(0, -1, 0)); reveal.tri(V(o, WIN_HI, z0), V(i, WIN_HI, z1), V(o, WIN_HI, z1), V(0, -1, 0));
      for (const [z, nz] of [[z0, 1], [z1, -1]] as const) { reveal.tri(V(o, WIN_LO, z), V(i, WIN_LO, z), V(i, WIN_HI, z), V(0, 0, nz)); reveal.tri(V(o, WIN_LO, z), V(i, WIN_HI, z), V(o, WIN_HI, z), V(0, 0, nz)); }
    }
  }
  for (const [zf, nz, x0, x1, y0, y1] of [[HL, -1, -XF + 0.03, XF - 0.03, 1.03, 2.12], [-HL, 1, -XF + 0.06, XF - 0.06, 1.1, 2.22]] as const) {
    const zi = zf - Math.sign(zf) * LINE;
    reveal.tri(V(x0, y0, zf), V(x1, y0, zf), V(x1, y0, zi), V(0, 1, 0)); reveal.tri(V(x0, y0, zf), V(x1, y0, zi), V(x0, y0, zi), V(0, 1, 0));
    reveal.tri(V(x0, y1, zf), V(x1, y1, zf), V(x1, y1, zi), V(0, -1, 0)); reveal.tri(V(x0, y1, zf), V(x1, y1, zi), V(x0, y1, zi), V(0, -1, 0));
    for (const [x, nx] of [[x0, 1], [x1, -1]] as const) { reveal.tri(V(x, y0, zf), V(x, y0, zi), V(x, y1, zi), V(nx, 0, 0)); reveal.tri(V(x, y0, zf), V(x, y1, zi), V(x, y1, zf), V(nx, 0, 0)); }
    void nz;
  }
  // ----- the front -----
  // The black mask with its smile, edged in teal; the chrome bar across it where a badge would be.
  faceStrip(P, front, -XF, XF, maskY, () => BAND_LO, 0.003, DARK, GLOSS, 28);
  faceStrip(P, front, -XF, XF, (x) => maskY(x) - 0.026, maskY, 0.003, TEAL, KIND.trim, 28);
  rectOn(P, front, -0.42, 0.42, 0.8, 0.835, 0.006, CHROME, KIND.chrome);
  for (const s of [1, -1]) {
    // The headlamp: a black housing with two round lamps and the indicator along its top; the
    // light bar under it, round the corner; a fog lamp low down.
    const u = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    rectOn(P, front, ...u(0.58, XF), 0.6, 0.765, 0.004, '#141518', GLOSS);
    for (const x of [0.67, 0.8]) {
      discOn(P, front, s * x, 0.68, 0.058, 0.006, CHROME, KIND.chrome);
      discOn(P, front, s * x, 0.68, 0.046, 0.008, LIGHT, KIND.lamp);
    }
    rectOn(P, front, ...u(0.6, XF), 0.735, 0.755, 0.008, AMBER, KIND.indicator);
    rectOn(P, front, ...u(0.62, XF), 0.46, 0.49, 0.004, DRL, KIND.drl);
    cornerStrip(P, s, 1, Math.PI / 2, Math.PI / 4, 0.46, 0.49, 0.004, DRL, KIND.drl, 2);
    discOn(P, front, s * 0.76, 0.37, 0.042, 0.004, '#141518', GLOSS);
    discOn(P, front, s * 0.76, 0.37, 0.03, 0.006, '#d8d4c8', KIND.trim);
    // The rabbit-ear mirror: an arm forward from the top corner, the mirror hanging off it, its glass to the back.
    P.extra.push(beam([s * (XF + 0.1), 2.38, HL - 0.05], [s * (HW + 0.22), 2.32, HL + 0.36], 0.035, 0.035, DARK));
    P.extra.push(beam([s * (HW + 0.22), 2.32, HL + 0.36], [s * (HW + 0.25), 2.16, HL + 0.42], 0.03, 0.03, DARK));
    P.extra.push(box(0.2, 0.36, 0.09, DARK, s * (HW + 0.26), 1.98, HL + 0.43, GLOSS));
    P.extra.push(box(0.17, 0.32, 0.01, '#7c8790', s * (HW + 0.26), 1.98, HL + 0.383, KIND.chrome));
    // A wiper on each side of the middle, parked along the foot of the windscreen.
    P.extra.push(beam([s * 0.06, 1.075, HL + 0.025], [s * 0.86, 1.06, HL + 0.025], 0.022, 0.018, DARK));
    P.extra.push(beam([s * 0.42, 1.01, HL + 0.02], [s * 0.3, 1.07, HL + 0.025], 0.03, 0.02, DARK));
  }
  // The plate (a big new-energy vehicle's yellow and green) and the fleet number beside it.
  P.extra.push(box(0.48, 0.16, 0.02, PLATE_EDGE, 0, 0.42, HL + 0.01));
  P.extra.push(plateFace(0.44, 0.13, 0.02, plateCode(PLATE_STYLE.big), 0, 0.42, HL + 0.016));
  rectOn(P, front, 0.3, 0.46, 0.4, 0.45, 0.004, '#f2f2ef', KIND.trim);
  P.extra.push(routeSign(front, -0.78, 0.78, 2.17, 2.41, 0.004));
  // ----- the back -----
  for (const s of [1, -1]) {
    // Tail lamps up the corners: red, the indicator, the reversing lamp, in a black housing; the red round the corner.
    const u = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    rectOn(P, back, ...u(0.75, XF), 0.5, 0.965, 0.003, '#141518', GLOSS);
    rectOn(P, back, ...u(0.77, XF), 0.7, 0.95, 0.005, TAIL, KIND.tail);
    rectOn(P, back, ...u(0.77, XF), 0.61, 0.685, 0.005, AMBER, KIND.indicator);
    rectOn(P, back, ...u(0.77, XF), 0.52, 0.595, 0.005, '#ece9e0', KIND.reverse);
    cornerStrip(P, s, -1, Math.PI / 2, Math.PI / 4, 0.5, 0.965, 0.003, '#141518', GLOSS, 2);
    cornerStrip(P, s, -1, Math.PI / 2, Math.PI / 4 + 0.08, 0.7, 0.95, 0.005, TAIL, KIND.tail, 2);
    // Red reflectors on the bumper.
    rectOn(P, back, ...u(0.7, 0.86), 0.3, 0.34, 0.004, '#8e1117', KIND.trim);
  }
  // The motor's hatch: its shut lines and louvres.
  for (const [x0, x1, y0, y1] of [[-0.55, 0.55, 0.44, 0.448], [-0.55, 0.55, 0.912, 0.92], [-0.55, -0.542, 0.44, 0.92], [0.542, 0.55, 0.44, 0.92]]) rectOn(P, back, x0, x1, y0, y1, 0.003, '#2a2c2f', KIND.trim);
  for (let k = 0; k < 4; k++) rectOn(P, back, -0.38, 0.38, 0.66 + k * 0.055, 0.68 + k * 0.055, 0.003, '#232527', KIND.trim);
  // The high brake lamp.
  rectOn(P, back, -0.32, 0.32, 2.36, 2.39, 0.004, TAIL, KIND.tail);
  P.extra.push(box(0.48, 0.16, 0.02, PLATE_EDGE, 0, 0.53, -HL - 0.01));
  P.extra.push(plateFace(0.44, 0.13, 0.02, plateCode(PLATE_STYLE.big)).rotateY(Math.PI).translate(0, 0.53, -HL - 0.016));
  // The route in the rear window (from outside, the left is +x's other side).
  P.extra.push(box(0.92, 0.2, 0.02, '#0b0c0e', 0, 2.065, -HL + 0.06, KIND.trim));
  P.extra.push(routeSign({ put: (u, y, off = 0) => V(-u, y, -HL + 0.048 - off), n: V(0, 0, -1), u: [0, 0] }, -0.42, 0.42, 2.0, 2.13, 0));
  // ----- the wheel wells -----
  for (const s of [1, -1]) {
    for (const c of BUS.axles) {
      const m = P.mesh('#121212', KIND.trim), x0 = s * HW, x1 = s * (HW - 0.42), n = 12;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI, b = ((k + 1) / n) * Math.PI;
        const pa = (x: number) => V(x, WY + Math.sin(a) * AR, c + Math.cos(a) * AR), pb = (x: number) => V(x, WY + Math.sin(b) * AR, c + Math.cos(b) * AR);
        m.tri(pa(x0), pb(x0), pb(x1), V(0, -Math.sin(a), -Math.cos(a)));
        m.tri(pa(x0), pb(x1), pa(x1), V(0, -Math.sin(a), -Math.cos(a)));
        // The well's inner wall.
        m.tri(V(x1, WY, c), pa(x1), pb(x1), V(s, 0, 0));
      }
      for (const e of [-1, 1]) {
        const z = c + e * AR;
        m.tri(V(x0, Y0, z), V(x1, Y0, z), V(x1, WY, z), V(0, 0, -e));
        m.tri(V(x0, Y0, z), V(x1, WY, z), V(x0, WY, z), V(0, 0, -e));
      }
      m.tri(V(x1, Y0, c - AR), V(x1, Y0, c + AR), V(x1, WY, c + AR), V(s, 0, 0));
      m.tri(V(x1, Y0, c - AR), V(x1, WY, c + AR), V(x1, WY, c - AR), V(s, 0, 0));
    }
  }
  // Underneath, dark.
  P.extra.push(box(2 * HW - 0.1, 0.06, 2 * HL - 0.25, '#1a1b1c', 0, Y0 - 0.025, 0, KIND.trim));
  // ----- the roof: the battery and air-conditioning pods, faired in at the front, the fans on top -----
  const pod = new THREE.Shape();
  const pw = 0.86, ph = 0.26, pr = 0.1;
  pod.moveTo(-pw, 0);
  pod.lineTo(pw, 0);
  pod.lineTo(pw, ph - pr);
  pod.quadraticCurveTo(pw, ph, pw - pr, ph);
  pod.lineTo(-pw + pr, ph);
  pod.quadraticCurveTo(-pw, ph, -pw, ph - pr);
  pod.closePath();
  P.extra.push(part(new THREE.ExtrudeGeometry(pod, { depth: 7.7, bevelEnabled: false, curveSegments: 3 }), BODY, 0, H - 0.005, -4.45, KIND.paint));
  P.extra.push(part(fairing(pw, ph - 0.02, 0.55), BODY, 0, H - 0.005, 3.25, KIND.paint));
  for (const z of [2.45, 1.75]) {
    P.extra.push(part(new THREE.CylinderGeometry(0.24, 0.24, 0.014, 14), '#2b2d30', 0, H + ph, z, KIND.trim));
    P.extra.push(part(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 8), '#55595d', 0, H + ph + 0.006, z, KIND.trim));
  }
  for (const s of [1, -1]) for (let k = 0; k < 4; k++) P.extra.push(box(0.006, 0.014, 1.7, '#55595d', s * (pw + 0.002), H + 0.07 + k * 0.035, 2.1, KIND.trim));
}

/** The slope at the front of the roof pods: a wedge `w` either side, `h` tall, `len` long, its foot at z = 0 going forward. */
function fairing(w: number, h: number, len: number): THREE.BufferGeometry {
  const m = new Mesh(BODY, KIND.paint);
  const slope = V(0, len, h).normalize();
  m.tri(V(-w, h, 0), V(w, h, 0), V(w, 0, len), slope);
  m.tri(V(-w, h, 0), V(w, 0, len), V(-w, 0, len), slope);
  for (const s of [1, -1]) m.tri(V(s * w, 0, 0), V(s * w, h, 0), V(s * w, 0, len), V(s, 0, 0));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  return g;
}

// ---------- inside ----------

/** Seats: where each sits (x, the floor under it, z), and so where a passenger's hips go (traffic.ts). */
interface SeatSpot { x: number; floor: number; z: number; priority: boolean }

const SEATS: SeatSpot[] = (() => {
  const out: SeatSpot[] = [];
  const pair = (side: number, z: number, floor: number, priority = false) => { out.push({ x: side * 0.8, floor, z, priority }, { x: side * 0.4, floor, z, priority }); };
  // The left: over the front wheel, then down the low floor.
  pair(1, 3.0, REAR_FLOOR, true);
  for (const z of [2.15, 1.35, 0.55, -0.25, -1.05]) pair(1, z, FLOOR, z > 2);
  // The right: singles, up to the space for a wheelchair opposite... and the middle door.
  out.push({ x: -0.8, floor: REAR_FLOOR, z: 3.0, priority: true });
  for (const z of [2.15, 1.35]) out.push({ x: -0.8, floor: FLOOR, z, priority: z > 2 });
  // Up the step at the back: pairs either side, the back row of five.
  for (const z of [-2.2, -2.95, -3.7, -4.45]) { pair(1, z, REAR_FLOOR); pair(-1, z, REAR_FLOOR); }
  for (let k = 0; k < 5; k++) out.push({ x: -0.84 + k * 0.42, floor: REAR_FLOOR, z: -5.0, priority: false });
  return out;
})();

/** A passenger's hips in each seat (bus frame), and where people stand (feet, facing). */
export const BUS_SEATS = SEATS.map((s) => new THREE.Vector3(s.x, s.floor + 0.47, s.z - 0.03));
export const BUS_STANDS: { at: THREE.Vector3; face: number }[] = [
  { at: V(-0.25, FLOOR, 3.35), face: 0 },
  { at: V(0.02, FLOOR, 1.8), face: 0 },
  { at: V(-0.3, FLOOR, 0.35), face: Math.PI / 2 },
  { at: V(-0.6, FLOOR, -1.0), face: -Math.PI / 2 },
  { at: V(0.05, FLOOR, -0.75), face: Math.PI },
];
/** The driver's hips. */
export const BUS_DRIVER = V(0.62, FLOOR + 0.5, 4.5);

/** A floor at height y from z0 to z1, its corners rounded where it meets the bus's. */
function floorAt(P: Parts, y: number, z0: number, z1: number): void {
  const up = V(0, 1, 0), w = HW - LINE, r = R - LINE;
  const zb = Math.max(z0, -ZF), zt = Math.min(z1, ZF);
  P.quad(FLOOR_C, CAB, [V(-w, y, zb), V(w, y, zb), V(w, y, zt), V(-w, y, zt)], up);
  for (const [zEnd, sz] of [[z1, 1], [z0, -1]] as const) {
    if (Math.abs(zEnd) < ZF) continue;
    const zc = sz * ZF;
    P.quad(FLOOR_C, CAB, [V(-XF, y, zc), V(XF, y, zc), V(XF, y, zEnd), V(-XF, y, zEnd)], up);
    for (const sx of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI / 2, b = ((k + 1) / 4) * Math.PI / 2;
        P.mesh(FLOOR_C, CAB).tri(V(sx * XF, y, zc), V(sx * (XF + Math.cos(a) * r), y, zc + sz * Math.sin(a) * r), V(sx * (XF + Math.cos(b) * r), y, zc + sz * Math.sin(b) * r), up);
      }
    }
  }
}

/** The hump over a wheel inside, on side s over the axle at z = c: its top round the well, its sides, its end facing the aisle. */
function housing(P: Parts, s: number, c: number): void {
  const m = P.mesh(INNER, CAB), r = AR + 0.04, xo = s * (HW - LINE), xi = s * (HW - 0.42), n = 10;
  const at = (t: number, x: number) => V(x, WY + Math.sin(t) * r, c + Math.cos(t) * r);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI, b = ((k + 1) / n) * Math.PI;
    const na = V(0, Math.sin(a), Math.cos(a)), nb = V(0, Math.sin(b), Math.cos(b));
    m.tri(at(a, xo), at(b, xo), at(b, xi), na, nb, nb);
    m.tri(at(a, xo), at(b, xi), at(a, xi), na, nb, na);
    m.tri(V(xi, WY, c), at(a, xi), at(b, xi), V(-s, 0, 0));
  }
  for (const e of [-1, 1]) {
    const z = c + e * r;
    m.tri(V(xo, FLOOR, z), V(xi, FLOOR, z), V(xi, WY, z), V(0, 0, e));
    m.tri(V(xo, FLOOR, z), V(xi, WY, z), V(xo, WY, z), V(0, 0, e));
  }
  m.tri(V(xi, FLOOR, c - r), V(xi, FLOOR, c + r), V(xi, WY, c + r), V(-s, 0, 0));
  m.tri(V(xi, FLOOR, c - r), V(xi, WY, c + r), V(xi, WY, c - r), V(-s, 0, 0));
}

function interior(P: Parts): void {
  const cab = (g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0) => P.extra.push(part(g, color, x, y, z, CAB));
  const bx = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) => P.extra.push(box(w, h, d, color, x, y, z, CAB));
  // Floors: the low floor at the front, the step up to the raised one at the back, its yellow nosing.
  floorAt(P, FLOOR, STEP, HL - LINE);
  floorAt(P, REAR_FLOOR, -HL + LINE, STEP);
  P.quad('#4a4e52', CAB, [V(-HW + LINE, FLOOR, STEP), V(HW - LINE, FLOOR, STEP), V(HW - LINE, REAR_FLOOR, STEP), V(-HW + LINE, REAR_FLOOR, STEP)], V(0, 0, 1));
  bx(2 * HW - 2 * LINE, 0.015, 0.04, POLE, 0, REAR_FLOOR + 0.002, STEP - 0.02);
  // The wheels' housings, inside: the wells' backs, a hump over each wheel (open to the outside,
  // where the well is).
  for (const s of [1, -1]) for (const c of BUS.axles) housing(P, s, c);
  // The ceiling's light strips, lit.
  for (const s of [1, -1]) P.quad('#f4f2e8', KIND.sign, [V(s * 0.5, H - LINE - 0.004, -4.9), V(s * 0.62, H - LINE - 0.004, -4.9), V(s * 0.62, H - LINE - 0.004, 3.9), V(s * 0.5, H - LINE - 0.004, 3.9)], V(0, -1, 0));
  // The seats: a shell on a leg, the aisle ones with a grab handle on the back.
  for (const s of SEATS) {
    const color = s.priority ? PRIORITY : SEAT;
    bx(0.39, 0.05, 0.4, color, s.x, s.floor + 0.42, s.z);
    cab(new THREE.BoxGeometry(0.39, 0.5, 0.045).rotateX(-0.12), color, s.x, s.floor + 0.7, s.z - 0.2);
    bx(0.05, 0.4, 0.05, '#2a2c2f', s.x, s.floor + 0.2, s.z);
    if (Math.abs(s.x) < 0.5 && s.z > -4.9) bx(0.2, 0.035, 0.035, POLE, s.x, s.floor + 0.97, s.z - 0.24);
  }
  // Poles, floor to ceiling, with stop buttons; the rails along the ceiling with their straps.
  const pole = (x: number, z: number, y0: number) => {
    cab(new THREE.CylinderGeometry(0.018, 0.018, H - LINE - y0, 6, 1, true), POLE, x, (H - LINE + y0) / 2, z);
    bx(0.05, 0.07, 0.05, '#c3161d', x, 1.35, z);
  };
  for (const [x, z] of [[-0.62, 4.25], [-0.62, 3.45], [0.1, 2.55], [-0.52, 1.75], [0.1, 0.95], [-0.52, 0.15], [0.1, -0.65], [-0.7, -0.5], [-0.7, -1.8]]) pole(x, z, FLOOR);
  for (const [x, z] of [[0.1, -2.6], [-0.1, -3.8]]) pole(x, z, REAR_FLOOR);
  for (const s of [1, -1]) {
    const x = s * 0.45, z0 = -4.6, z1 = 3.9;
    cab(new THREE.CylinderGeometry(0.016, 0.016, z1 - z0, 6, 1, true).rotateX(Math.PI / 2), POLE, x, 1.98, (z0 + z1) / 2);
    for (let z = z0 + 0.4; z < z1; z += 1.6) cab(new THREE.CylinderGeometry(0.012, 0.012, H - LINE - 1.98, 4, 1, true), '#9aa0a6', x, (H - LINE + 1.98) / 2, z);
    for (let z = -1.6; z < 3.7; z += 0.44) {
      bx(0.012, 0.2, 0.025, '#2a2c2f', x, 1.87, z);
      cab(new THREE.TorusGeometry(0.048, 0.009, 3, 8).rotateY(Math.PI / 2), POLE, x, 1.73, z);
    }
  }
  // The driver's place: the seat, the wheel, the dash right across, the instruments with their
  // screen, the partition behind with a rail on it; the fare box and card reader by the door.
  bx(0.48, 0.08, 0.46, '#1e2023', BUS_DRIVER.x, FLOOR + 0.44, BUS_DRIVER.z + 0.02);
  cab(new THREE.BoxGeometry(0.48, 0.7, 0.08).rotateX(-0.15), '#1e2023', BUS_DRIVER.x, FLOOR + 0.84, BUS_DRIVER.z - 0.24);
  bx(0.08, 0.42, 0.08, '#2a2c2f', BUS_DRIVER.x, FLOOR + 0.2, BUS_DRIVER.z);
  const wheel = new THREE.TorusGeometry(0.21, 0.02, 4, 16).rotateX(-(Math.PI / 2 - 0.62));
  cab(wheel, '#151618', BUS_DRIVER.x, 1.13, 4.98);
  P.extra.push(beam([BUS_DRIVER.x, 1.12, 4.99], [BUS_DRIVER.x, 0.72, 5.2], 0.06, 0.06, '#151618', CAB));
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) P.extra.push(beam([BUS_DRIVER.x, 1.13, 4.98], [BUS_DRIVER.x + Math.cos(a) * 0.2, 1.13 + Math.sin(a) * 0.2 * 0.58, 4.98 + Math.sin(a) * 0.2 * 0.81], 0.025, 0.012, '#151618', CAB));
  bx(2 * (HW - LINE) - 0.02, 0.62, 0.2, '#2a2c30', 0, FLOOR + 0.31, 5.03);
  bx(2 * XF + 0.04, 0.62, 0.22, '#2a2c30', 0, FLOOR + 0.31, 5.24);
  bx(0.52, 0.16, 0.26, '#1e2023', BUS_DRIVER.x, 1.02, 5.02);
  P.extra.push(box(0.36, 0.1, 0.01, '#0d0f12', BUS_DRIVER.x, 1.05, 4.885, KIND.screen));
  bx(0.92, 0.9, 0.03, INNER, 0.62, FLOOR + 0.45, 4.12);
  P.extra.push(beam([0.17, FLOOR + 0.92, 4.12], [HW - LINE, FLOOR + 0.92, 4.12], 0.03, 0.03, POLE, CAB));
  bx(0.26, 0.92, 0.3, '#8d9399', 0.02, FLOOR + 0.46, 4.62);
  bx(0.27, 0.05, 0.31, '#2a2c30', 0.02, FLOOR + 0.94, 4.62);
  bx(0.03, 0.15, 0.11, '#e3b21f', -0.125, FLOOR + 0.78, 4.62);
  P.extra.push(box(0.01, 0.07, 0.07, '#0d0f12', -0.142, FLOOR + 0.8, 4.62, KIND.screen));
  // A screen with the stops on it, hung from the ceiling behind the driver.
  P.extra.push(box(0.62, 0.3, 0.04, '#121417', 0, 2.36, 3.95, CAB));
  P.extra.push(box(0.56, 0.24, 0.01, '#0d0f12', 0, 2.36, 3.928, KIND.screen));
}

// ---------- assembled ----------

export interface BusGeometry {
  /** The bus without its wheels, its cabin inside; its windows to see through; a plain one for afar (wheels and all). */
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

let built: BusGeometry | null = null;

export function busGeometry(): BusGeometry {
  if (built) return built;
  const P = new Parts();
  // The skin, and behind it the lining (the inside of the walls, the frames, the ceiling): the same
  // quads a little in, facing in.
  for (const q of skin()) {
    P.quad(q.color, q.kind, q.p, q.n);
    const ps = q.p.map((p, i) => p.clone().addScaledVector(q.n[i], -LINE)), ns = q.n.map((n) => n.clone().negate());
    P.quad(q.inner, CAB, ps, ns);
  }
  exterior(P);
  interior(P);
  const body = indexed(merge([...P.geometries(), ...adverts(0.006)]));
  // The glass: the side windows, the door leaves' panes, the windscreen and the rear window.
  const glass: THREE.BufferGeometry[] = [];
  const pane = (p: V3[], n: V3) => {
    const m = new Mesh(GLASS, KIND.glass);
    m.tri(p[0], p[1], p[2], n);
    m.tri(p[0], p[2], p[3], n);
    glass.push(m.geometry()!);
  };
  for (const s of [1, -1]) {
    const x = s * (HW - 0.012);
    for (const [z0, z1] of windowsOf(s)) pane([V(x, WIN_LO, z0), V(x, WIN_LO, z1), V(x, WIN_HI, z1), V(x, WIN_HI, z0)], V(s, 0, 0));
  }
  for (const [d0, d1] of DOORS) {
    const mid = (d0 + d1) / 2, x = -(HW - 0.025);
    for (const [a, b] of [[d0 + 0.06, mid - 0.05], [mid + 0.05, d1 - 0.06]]) {
      pane([V(x, 0.36, a), V(x, 0.36, b), V(x, 1.0, b), V(x, 1.0, a)], V(-1, 0, 0));
      pane([V(x, 1.05, a), V(x, 1.05, b), V(x, 2.12, b), V(x, 2.12, a)], V(-1, 0, 0));
    }
  }
  pane([V(-XF + 0.03, 1.03, HL - 0.012), V(XF - 0.03, 1.03, HL - 0.012), V(XF - 0.03, 2.12, HL - 0.012), V(-XF + 0.03, 2.12, HL - 0.012)], V(0, 0, 1));
  pane([V(-XF + 0.06, 1.1, -HL + 0.012), V(XF - 0.06, 1.1, -HL + 0.012), V(XF - 0.06, 2.22, -HL + 0.012), V(-XF + 0.06, 2.22, -HL + 0.012)], V(0, 0, -1));
  built = { body, glass: indexed(merge(glass)), far: busFar() };
  return built;
}

/** For a long way off: boxes in the livery, the windows, lamps, route and adverts, the wheels. */
function busFar(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    box(2 * HW, BAND_LO - 0.5, 2 * HL, BODY, 0, (0.5 + BAND_LO) / 2, 0, KIND.paint),
    box(2 * HW - 0.6, 0.5 - Y0, 2 * HL - 0.4, TRIM, 0, (Y0 + 0.5) / 2, 0),
    box(2 * HW + 0.004, BAND_HI - BAND_LO, 2 * HL - 0.3, DARK, 0, (BAND_LO + BAND_HI) / 2, -0.15, GLOSS),
    box(2 * HW, H - BAND_HI, 2 * HL - 0.4, BODY, 0, (BAND_HI + H) / 2, -0.2, KIND.paint),
    box(2 * HW, H - BAND_LO, 0.4, DARK, 0, (BAND_LO + H) / 2, HL - 0.2, GLOSS),
    box(1.72, 0.26, 7.7, BODY, 0, H + 0.13, -0.6, KIND.paint),
    box(1.7, 1.09, 0.01, GLASS, 0, 1.575, HL + 0.004),
    box(1.6, 1.1, 0.01, GLASS, 0, 1.66, -HL - 0.004),
    routeSign(frontFace, -0.78, 0.78, 2.17, 2.41, 0.008),
    ...adverts(0.004),
  ];
  for (const s of [1, -1]) {
    parts.push(box(0.26, 0.11, 0.02, LIGHT, s * 0.74, 0.68, HL + 0.01), box(0.3, 0.03, 0.02, DRL, s * 0.77, 0.475, HL + 0.01));
    parts.push(box(0.26, 0.24, 0.02, TAIL, s * 0.79, 0.85, -HL - 0.01, KIND.tail));
  }
  for (const c of BUS.axles) {
    for (const s of [1, -1]) {
      parts.push(part(new THREE.CylinderGeometry(WY, WY, 0.27, 10).rotateZ(Math.PI / 2), RUBBER, s * BUS.track, WY, c));
      parts.push(part(new THREE.CylinderGeometry(0.26, 0.26, 0.28, 8).rotateZ(Math.PI / 2), '#a9aeb3', s * BUS.track, WY, c, KIND.rim));
    }
  }
  return indexed(merge(parts));
}

let wheel: THREE.BufferGeometry | null = null;

/**
 * A bus wheel, the axle along x: a fat tyre with rounded shoulders on a polished disc with eight
 * hand holes, the hub and its ten nuts, the same on both faces. Some 500 triangles.
 */
export function busWheel(): THREE.BufferGeometry {
  if (wheel) return wheel;
  const Rw = BUS.wheel, W = 0.27, Rr = 0.27, half = W / 2;
  const parts: THREE.BufferGeometry[] = [];
  const prof = [[Rr * 0.98, -half * 0.85], [Rr + (Rw - Rr) * 0.5, -half], [Rw, -half * 0.72], [Rw, half * 0.72], [Rr + (Rw - Rr) * 0.5, half], [Rr * 0.98, half * 0.85]];
  parts.push(part(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateZ(-Math.PI / 2), RUBBER));
  parts.push(part(new THREE.CylinderGeometry(Rr * 0.95, Rr * 0.95, W * 0.7, 12, 1, true).rotateZ(Math.PI / 2), '#1a1b1d'));
  for (const s of [-1, 1]) {
    const x = s * half * 0.8;
    parts.push(part(new THREE.CylinderGeometry(Rr, Rr, 0.012, 18).rotateZ(Math.PI / 2), '#b9bec3', x, 0, 0, KIND.rim));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      parts.push(part(new THREE.BoxGeometry(0.016, 0.05, 0.07).translate(0, 0, Rr * 0.66).rotateX(-a), '#1d1f22', x + s * 0.002, 0, 0, KIND.trim));
    }
    parts.push(part(new THREE.CylinderGeometry(Rr * 0.4, Rr * 0.42, 0.04, 12).rotateZ(Math.PI / 2), '#8f959b', x + s * 0.02, 0, 0, KIND.rim));
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      parts.push(part(new THREE.BoxGeometry(0.03, 0.022, 0.022).translate(0, 0, Rr * 0.3).rotateX(-a), '#d2d5d8', x + s * 0.045, 0, 0, KIND.chrome));
    }
    parts.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8).rotateZ(Math.PI / 2), '#2a2c30', x + s * 0.055, 0, 0, KIND.trim));
  }
  const g = merge(parts);
  // Low on the vehicle, for the road dirt (vehicleMaterial): not the wheel's own height.
  (g.getAttribute('aHy').array as Float32Array).fill(0.12);
  return (wheel = indexed(g));
}

// ---------- the adverts and the route signs ----------

/** The atlas the bus words come from: four adverts long (the left side) and short (the right), the route LEDs. */
const ATLAS = 1024;
const AD_ROW = 158, SHORT_W = 512, SHORT_H = 116, SHORT_TOP = 632, LED_W = 256, LED_H = 40, LED_TOP = 864;
export const BUS_ADS = 4;
/** The routes the LEDs can show, in order (traffic.ts ROUTES): sixteen at most. */
let routes: string[] = [];
let atlas: THREE.CanvasTexture | null = null;
let canvas: HTMLCanvasElement | null = null;

const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

/** One route's LED: orange dots on black. */
function paintLed(g: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  g.fillStyle = '#0a0b0c';
  g.fillRect(x, y, LED_W, LED_H);
  g.save();
  g.beginPath();
  g.rect(x, y, LED_W, LED_H);
  g.clip();
  g.fillStyle = '#ff9a1a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${LED_H * 0.78}px ${FONT}`;
  // Drawn at the LED's own proportions (6.5 : 1), so squeeze the glyphs as the cell is.
  g.translate(x + LED_W / 2, y + LED_H / 2 + 1);
  g.scale((LED_W / LED_H) / 6.5, 1);
  g.fillText(`${text} 路`, 0, 0);
  g.restore();
  // The grid between the dots.
  g.fillStyle = 'rgba(10,11,12,0.55)';
  for (let k = x; k < x + LED_W; k += 3) g.fillRect(k, y, 1, LED_H);
  for (let k = y; k < y + LED_H; k += 3) g.fillRect(x, k, LED_W, 1);
}

/** The atlas (drawn once; the adverts go in when the town is known: paintBusAds). */
export function busAtlas(): THREE.Texture {
  if (atlas) return atlas;
  canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c8ccd0';
  g.fillRect(0, 0, ATLAS, LED_TOP);
  routes.forEach((r, i) => paintLed(g, (i % 4) * LED_W, LED_TOP + Math.floor(i / 4) * LED_H, r));
  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  return atlas;
}

/** The routes for the LEDs (traffic.ts ROUTES), before anything is drawn. */
export function setBusRoutes(list: string[]): void {
  routes = list.slice(0, 16);
  if (canvas) {
    const g = canvas.getContext('2d')!;
    routes.forEach((r, i) => paintLed(g, (i % 4) * LED_W, LED_TOP + Math.floor(i / 4) * LED_H, r));
    atlas!.needsUpdate = true;
  }
}

/**
 * The adverts: `paint` draws advert i (0..3) on a canvas w × h (long for the left side, short for
 * the right); each is drawn on its own canvas and copied in.
 */
export function paintBusAds(paint: (g: CanvasRenderingContext2D, i: number, w: number, h: number) => void): void {
  busAtlas();
  const g = canvas!.getContext('2d')!;
  const one = document.createElement('canvas'), og = one.getContext('2d')!;
  for (let i = 0; i < BUS_ADS; i++) {
    for (const [w, h, x, y] of [[ATLAS, AD_ROW, 0, i * AD_ROW], [SHORT_W, SHORT_H, (i % 2) * SHORT_W, SHORT_TOP + Math.floor(i / 2) * SHORT_H]]) {
      one.width = w;
      one.height = h;
      og.clearRect(0, 0, w, h);
      paint(og, i, w, h);
      g.drawImage(one, x, y);
    }
  }
  atlas!.needsUpdate = true;
}

/** Where a bus word's colour comes from in the atlas: sub 0 the long advert, 1 the short, 2 the route LED. */
export const BUS_GLSL = `
  vec2 busUv(vec2 uv, float sub, float ad, float route) {
    uv = clamp(uv, vec2(0.004, 0.015), vec2(0.996, 0.985));
    vec2 px;
    if (sub < 0.5) px = vec2(uv.x * ${ATLAS}.0, (ad - 1.0) * ${AD_ROW}.0 + (1.0 - uv.y) * ${AD_ROW}.0);
    else if (sub < 1.5) { float k = ad - 1.0; px = vec2((mod(k, 2.0) + uv.x) * ${SHORT_W}.0, ${SHORT_TOP}.0 + floor(k / 2.0) * ${SHORT_H}.0 + (1.0 - uv.y) * ${SHORT_H}.0); }
    else px = vec2((mod(route, 4.0) + uv.x) * ${LED_W}.0, ${LED_TOP}.0 + floor(route / 4.0) * ${LED_H}.0 + (1.0 - uv.y) * ${LED_H}.0);
    return vec2(px.x / ${ATLAS}.0, 1.0 - px.y / ${ATLAS}.0);
  }
  // The doors on the right swing out and slide open along the side (traits' door, 0 shut .. 1 open).
  vec3 busDoor(vec3 p, float open) {
    if (open <= 0.0 || p.x > ${(-(HW - 0.06)).toFixed(3)} || p.y < 0.26 || p.y > ${(DOOR_TOP - 0.01).toFixed(3)}) return vec3(0.0);
    ${DOORS.map(([d0, d1]) => `if (p.z > ${(d0 + 0.008).toFixed(3)} && p.z < ${(d1 - 0.008).toFixed(3)}) return vec3(-0.085 * smoothstep(0.0, 0.25, open), 0.0, (p.z > ${((d0 + d1) / 2).toFixed(3)} ? 1.0 : -1.0) * ${(((d1 - d0) / 2) * 0.96).toFixed(3)} * smoothstep(0.12, 1.0, open));`).join('\n    ')}
    return vec3(0.0);
  }
`;

/**
 * The windows that break one at a time (ISSUES V35), each its own toughened pane as on the real bus:
 * down the left (0–7, back to front), down the right (8–14), and the leaves of the front door (15)
 * and the middle one (16). z ranges, and which side (+1 left).
 */
export const BUS_PANES: { side: number; z0: number; z1: number }[] = [
  ...windowsOf(1).map(([z0, z1]) => ({ side: 1, z0, z1 })),
  ...windowsOf(-1).map(([z0, z1]) => ({ side: -1, z0, z1 })),
  ...DOORS.map(([z0, z1]) => ({ side: -1, z0, z1 })),
];
/** The doors' panes (BUS_PANES), front then middle, and their places (z ranges) along the right. */
export const BUS_DOOR_PANES = [BUS_PANES.length - 2, BUS_PANES.length - 1];
export const BUS_DOORS = DOORS;
/** The window band (m up), where the side windows are. */
export const BUS_WINDOWS = { lo: WIN_LO, hi: WIN_HI, doorTop: DOOR_TOP };

/** The pane of BUS_PANES a point on a bus's side (its own frame) is in: the nearest along that side. */
export function busPaneAt(x: number, z: number): number {
  let best = -1, bestD = Infinity;
  BUS_PANES.forEach((p, i) => {
    if (p.side !== Math.sign(x || 1)) return;
    const d = Math.max(0, p.z0 - z, z - p.z1);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

/**
 * The same in the shaders (ISSUES V35): which pane of BUS_PANES a point on the side glass is in,
 * split halfway between neighbours; and whether a point of the body is on a door knocked off (look
 * bit 1 the front door, 2 the middle one).
 */
export const BUS_PANE_GLSL = (() => {
  const split = (side: number) => {
    const list = BUS_PANES.map((p, i) => ({ ...p, i })).filter((p) => p.side === side).sort((a, b) => a.z0 - b.z0);
    return list.map((p, k) => (k < list.length - 1 ? `if (p.z < ${((p.z1 + list[k + 1].z0) / 2).toFixed(3)}) return ${p.i}.0;` : `return ${p.i}.0;`)).join('\n      ');
  };
  return `
  float busPaneOf(vec3 p) {
    if (p.x > 0.0) {
      ${split(1)}
    }
    ${split(-1)}
  }
  bool busDoorGone(vec3 p, float lost) {
    if (lost < 0.5 || p.x > ${(-(HW - 0.06)).toFixed(3)} || p.y < 0.28 || p.y > ${(DOOR_TOP - 0.02).toFixed(3)}) return false;
    ${DOORS.map(([d0, d1], k) => `if (p.z > ${(d0 + 0.01).toFixed(3)} && p.z < ${(d1 - 0.01).toFixed(3)} && mod(floor(lost / ${k === 0 ? '1.0' : '2.0'}), 2.0) > 0.5) return true;`).join('\n    ')}
    return false;
  }
`;
})();

/**
 * A door knocked off (ISSUES V35): its two leaves, frames and the rubber where they meet, in the
 * bus's own frame where they hang, the glass gone (it bursts as the door goes).
 */
export function busDoorGeometry(k: number): THREE.BufferGeometry {
  const [d0, d1] = DOORS[k], mid = (d0 + d1) / 2, x = -(HW - 0.025);
  const parts: THREE.BufferGeometry[] = [];
  for (const [a, b] of [[d0 + 0.012, mid - 0.004], [mid + 0.004, d1 - 0.012]]) {
    const frame = (za: number, zb: number, ya: number, yb: number, color = DARK) => parts.push(box(0.04, yb - ya, zb - za, color, x, (ya + yb) / 2, (za + zb) / 2, color === DARK ? GLOSS : KIND.trim));
    frame(a, a + 0.05, 0.3, 2.17);
    frame(b - 0.05, b, 0.3, 2.17);
    frame(a, b, 0.3, 0.36);
    frame(a, b, 2.12, 2.17);
    frame(a, b, 1.0, 1.05);
    if (a > mid) frame(a, a + 0.02, 0.3, 2.17, RUBBER);
    else frame(b - 0.02, b, 0.3, 2.17, RUBBER);
  }
  return merge(parts);
}
