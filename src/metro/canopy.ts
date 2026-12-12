import * as T from 'three';
import { Parts, scan } from './model';
import { serving } from './network';
import { porch, uncovered } from './porch';
import { names } from './markings';
import { byPassageName } from './path';
import type { Entrance } from './entrance';
import { coat, finishMaps } from './finish';

const grey = (color: number, metalness = 0, roughness = 0.48) => new T.MeshStandardMaterial({ color, metalness, roughness });
const granite = scan('granite_tile', 0.28, 0.69, 1.91);
const white = scan('granite_tile_03', 0.09, 0.38, 2.73);
const basalt = scan('granite_tile', 0.15, 0.54, 0.37);
const plaster = grey(0xe9e8e3, 0.013, 0.76),
  brick = grey(0x555958, 0.06, 0.7);
const steel = grey(0xbfc5c7, 0.81, 0.24),
  frame = grey(0x40444a, 0.49, 0.26);
const dark = grey(0x182029, 0.38, 0.26),
  lead = grey(0x7e858a, 0.53, 0.36);
const lamp = new T.MeshBasicMaterial({ color: new T.Color(2.2, 2.13, 1.93) });
const gold = grey(0xd9ac54, 0.16, 0.58);
const glass = new T.MeshStandardMaterial({
  color: 0x5b8691,
  metalness: 0.48,
  roughness: 0.15,
  transparent: true,
  opacity: 0.37,
  depthWrite: false,
});
const pipe = new T.CylinderGeometry(0.5, 0.5, 1, 16);
const downlight = new T.CylinderGeometry(0.5, 0.5, 1, 18);
const convex = new T.SphereGeometry(0.5, 16, 10);
const cross = new T.BoxGeometry(1, 1, 1).rotateX(Math.PI / 4);
const tile = new T.CylinderGeometry(0.5, 0.5, 1, 10, 1, true);
const stud = new T.CylinderGeometry(0.47, 0.5, 1, 10);
const detail = finishMaps();
const running = new T.MeshBasicMaterial({ color: 0x58ee9a });
const prohibited = new T.MeshBasicMaterial({ color: 0xff5537 });
const hub = new T.CylinderGeometry(0.233, 0.233, 0.082, 28).rotateZ(Math.PI / 2);
const endCap = new T.TorusGeometry(0.239, 0.039, 8, 24, Math.PI).rotateZ(-Math.PI / 2).rotateY(-Math.PI / 2);
for (const m of [steel, frame, dark, lead, brick, plaster]) coat(m, detail, 0.91);

function plane(canvas: HTMLCanvasElement, w: number, h: number) {
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }));
}
function services(s: string) {
  const line = byPassageName(s);
  return line ? serving(line.north) : serving(s);
}

export function fascia(e: Entrance, w = 3.16, h = 0.49) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 168;
  const g = c.getContext('2d')!;
  g.fillStyle = '#202025';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = services(e.station);
  const text = (t: string, x: number, y: number, n: number, width: number) => {
    g.font = '600 ' + n + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    g.fillStyle = '#fff';
    g.fillText(t, x, y, width);
  };
  for (let i = 0; i < lines.length; i++) {
    const x = 21 + 106 * i;
    g.fillStyle = lines[i].color;
    g.fillRect(x, 34, 99, 99);
    text(String(lines[i].id), x + 49.5, 84, 74, 90);
  }
  const a = 32 + 106 * lines.length;
  text('号线', a + 47, 66, 41, 88);
  text(lines.length > 1 ? 'Lines' : 'Line', a + 47, 112, 21, 94);
  const start = a + 105,
    w1 = 752 - start;
  text(e.station, start + w1 / 2, 61, 67, w1);
  text(names[e.station] ?? (e.station === '察乐通道' ? 'Chale Passage' : 'Xuanlin Passage'), start + w1 / 2, 118, 28, w1);
  text(e.number, 839, 82, 96, 125);
  text('号口', 954, 62, 43, 104);
  text('Entrance', 956, 111, 20, 109);
  g.fillStyle = '#a9b1b2';
  g.fillRect(17, 155, 990, 1.5);
  return plane(c, w, h);
}

function pylon(g: T.Group, p: Parts, e: Entrance, x: number, z: number, h: number) {
  const c = document.createElement('canvas');
  c.width = 300;
  c.height = 530;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fffdf0';
  ctx.fillRect(0, 0, c.width, c.height);
  // Two sweeping rails and the blue S mark on a white enamel lightbox.
  const stroke = (color: string, d: string, w: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke(new Path2D(d));
  };
  stroke('#b32239', 'M22,79 Q85,30 180,33', 13);
  stroke('#0e5684', 'M254,44 C140,13 66,69 140,85 S151,154 46,126', 32);
  stroke('#b32239', 'M116,147 Q215,151 272,93', 13);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = (s: string, y: number, size: number, max: number) => {
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.fillStyle = '#1b2127';
    ctx.fillText(s, 150, y, max);
  };
  label(e.station, 218, 53, 282);
  label(names[e.station] ?? 'Pedestrian Link', 269, 25, 283);
  const lines = services(e.station);
  lines.forEach((l, i) => {
    const X = 150 + (i - (lines.length - 1) / 2) * 84;
    ctx.fillStyle = l.color;
    ctx.fillRect(X - 40, 300, 80, 80);
    ctx.font = 'bold 60px sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(String(l.id), X, 342);
  });
  label(e.number + ' 号口', 440, 69, 274);
  label('Entrance', 500, 27, 276);
  const m = plane(c, 0.522, 0.922);
  const depth = 0.284;
  for (const k of [-1, 1]) {
    const board = k === 1 ? m : m.clone();
    board.position.set(x, h, z + k * (depth / 2 + 0.007));
    board.rotation.y = k === 1 ? 0 : Math.PI;
    g.add(board);
  }
  p.add(dark, x, h, z, 0.55, 0.963, depth);
  p.add(steel, x, (h - 0.44) / 2, z, 0.108, h - 0.44, 0.108, 0, pipe);
  p.add(dark, x, 0.254, z, 0.174, 0.509, 0.174, 0, pipe);
  p.add(steel, x, 0.059, z, 0.314, 0.11, 0.314, 0, pipe);
  for (const k of [-1, 1]) p.add(lamp, x + k * 0.278, h, z, 0.009, 0.901, 0.247);
}
function edgeLight(p: Parts, x: number, y: number, z: number) {
  p.add(frame, x, y, z, 0.192, 0.055, 0.192, 0, downlight);
  p.add(lamp, x, y - 0.032, z, 0.132, 0.023, 0.132, 0, downlight);
}

function tiling(p: Parts, x: number, z: number, w: number, y: number) {
  p.add(plaster, x, y, z, w, 0.276, 4.93);
  for (let i = 0; i <= Math.floor(w / 0.151); i++) {
    const a = x - w * 0.5 + i * 0.151;
    p.add(i % 5 ? frame : brick, a, y + 0.177, z, 0.138, 4.93, 0.138, Math.PI / 2, tile);
    p.add(frame, a, y + 0.12, z + 2.462, 0.142, 0.142, 0.057, Math.PI / 2, downlight);
  }
  p.add(brick, x, y - 0.079, z + 2.453, w, 0.143, 0.047);
}

// Top of the retaining wall, cap stones, brackets and guard rails around
// the opening. The projected image of the real staircase is horizontal here.
function cut(g: T.Group, p: Parts, e: Entrance, wide: boolean) {
  const h = wide ? 0.45 : 0.65;
  for (const k of [-1, 1]) {
    p.add(granite, k * 1.526, h * 0.5, -2.256, 0.237, h, 3.54);
    p.add(white, k * 1.526, h, -2.256, 0.284, 0.071, 3.57);
    p.add(steel, k * 1.528, 1.075, -2.256, 0.07, 3.57, 0.07, Math.PI / 2, pipe);
    p.add(steel, k * 1.528, 0.865, -2.256, 0.045, 3.57, 0.045, Math.PI / 2, pipe);
    for (let j = 0; j < 5; j++) p.add(steel, 1.53 * k, 0.748, -0.523 - j * 0.866, 0.064, 0.649, 0.064, 0, pipe);
    if (wide && !e.belts) {
      p.add(glass, k * 1.415, 0.683, -2.23, 0.045, 0.75, 3.38);
      p.add(dark, k * 1.41, 1.048, -2.23, 0.106, 0.085, 3.48);
      p.add(steel, k * 1.41, 0.58, -0.55, 0.108, 0.965, 0.102);
    }
  }
  const backWall = new T.Group(),
    rear = new Parts();
  backWall.name = 'cut-rear';
  rear.add(granite, 0, h / 2, -4.012, 3.25, h, 0.166);
  rear.add(white, 0, h, -4.012, 3.29, 0.07, 0.221);
  for (const x of [-1.37, -0.49, 0.49, 1.37]) rear.add(steel, x, 0.76, -4, 0.058, 0.65, 0.058, 0, pipe);
  for (const y of [0.864, 1.074]) rear.add(steel, 0, y, -4, 3.1, 0.055, 0.055);
  for (let j = 0; j < 3; j++) {
    p.add(granite, 0, 0.017, -0.081 - j * 0.171, 3.22, 0.046, 0.168);
    p.add(basalt, 0, 0.043, -0.022 - j * 0.171, 3.07, 0.007, 0.026);
  }
  p.add(gold, 0, 0.049, -0.364, 2.72, 0.018, 0.155);
  const lip = new Parts(),
    outside = new T.Group();
  outside.name = 'surface-only';
  // From a rooftop or a distant street the live stair camera is off.
  // Cap the terrain with a foreshortened flight just under the projection
  // at +57 mm. Nothing in this group is carried into the underground view.
  const pitch = 3.445 / 12;
  lip.add(dark, 0, 0.009, -2.2455, 2.96, 0.018, 3.48);
  for (let i = 0; i < 12; i++) {
    const d = 0.523 + pitch * i,
      y = 0.04 - i * 0.0013;
    lip.add(i < 3 ? lead : i < 7 ? frame : dark, 0, y, -d - pitch / 2, 2.89, 0.01, pitch - 0.02);
    lip.add(i < 4 ? steel : i < 8 ? lead : frame, 0, y + 0.006, -d - 0.039, 2.86, 0.004, 0.035);
  }
  if (e.belts) {
    const twin = e.belts === 2;
    // Beyond the comb plate the balustrade projects above the pavement.
    // Its submerged half is visible through the aperture.
    for (const k of twin ? [-1, 1] : [1]) {
      const x = k * (twin ? 1.041 : 0.854),
        gap = twin ? 0.355 : 0.546;
      p.add(steel, x, 0.057, -0.241, 2 * gap, 0.017, 0.601);
      for (let j = -12; j <= 12; j++) p.add(frame, x + j * gap * 0.073, 0.066, -0.245, 0.01, 0.008, 0.572);
      p.add(gold, x, 0.066, -0.515, gap * 1.92, 0.008, 0.053);
      for (const side of [-1, 1]) {
        const a = x + side * gap;
        p.add(steel, a, 0.278, -0.469, 0.112, 0.422, 0.611);
        p.add(steel, a, 0.728, -0.249, 1, 1, 1, 0, hub);
        p.add(dark, a, 0.728, -0.249, 1, 1, 1, 0, endCap);
        p.add(glass, a, 0.712, -0.425, 0.051, 0.49, 0.35);
        p.add(dark, a, 0.983, -0.403, 0.102, 0.08, 0.329);
        p.add(dark, a, 0.301, -0.156, 0.086, 0.108, 0.019);
        p.add(k < 0 ? running : prohibited, a, 0.301, -0.144, 0.059, 0.023, 0.012);
        if (k < 0) p.add(running, a, 0.301, -0.144, 0.018, 0.073, 0.012);
        const tilt = -Math.atan(0.5);
        lip.add(glass, a, 0.58, -1.229, 0.05, 0.858, 1.52, tilt);
        lip.add(dark, a, 0.507, -1.559, 0.094, 0.089, 2.26, tilt);
        lip.add(steel, a, 0.425, -1.559, 0.049, 0.046, 2.26, tilt);
      }
    }
  }
  lip.finish(outside);
  g.add(outside);
  pylon(g, p, e, -1.466, -0.45, 3.51);
  const id = fascia(e, 2.44, 0.393);
  id.position.set(0, h + 0.268, -3.906);
  backWall.add(id);
  const back = id.clone();
  back.rotation.y = Math.PI;
  back.position.z = -4.124;
  backWall.add(back);
  rear.add(dark, 0, h + 0.27, -4, 2.51, 0.42, 0.15);
  rear.finish(backWall);
  g.add(backWall);
}

function forecourt(e: Entrance, p: Parts) {
  const h = e.half ?? 1.68,
    d = e.apron ?? 1.7;
  const scale = e.widthScale ?? 1;
  const nx = Math.max(4, Math.round((2 * h * scale) / 0.753)),
    nz = Math.max(1, Math.round(d / 0.61));
  const tw = (2 * h) / nx,
    td = d / nz;
  p.add(granite, 0, -0.181, d * 0.5, 2 * h, 0.331, d);
  // A second stone course at raised street kerbs.
  if (e.z > 0.16) {
    p.add(white, 0, -0.194, d + 0.125, 2 * h + 0.45, 0.122, 0.274);
    for (const k of [-1, 1]) p.add(white, k * (h + 0.112), -0.194, (d - 4.12) / 2, 0.224, 0.122, d + 4.119);
  }
  for (const k of [-1, 1]) p.add(basalt, k * (h + 1.456) * 0.5, -0.17, -2.06, h - 1.456, 0.333, 4.12);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      p.add(granite, (i + 0.5) * tw - h, -0.007, (j + 0.5) * td, tw - 0.005, 0.043, td - 0.006);
    }
  for (const k of [-1, 1]) p.add(white, k * (h - 0.057), 0.004, -2.04, 0.116, 0.027, 4.1);
  if (d > 0.65) {
    // Slotted steel drain ahead of the sill and rows of raised warning dots.
    p.add(dark, 0, 0.017, 0.086, 2 * h - 0.12, 0.012, 0.154);
    for (let j = -44; j <= 44; j++) p.add(lead, (j * (h - 0.076)) / 45, 0.024, 0.086, 0.01, 0.009, 0.169);
    const gleam = porch(e.station, e.number) === 'lift' ? 0.62 : 1.207;
    const count = Math.round((gleam * scale) / 0.061);
    for (let j = -count; j <= count; j++)
      for (let i = 0; i < 4; i++) {
        p.add(gold, (j * gleam) / count, 0.017, 0.361 + i * 0.069, 0.038 / scale, 0.016, 0.038, 0, stud);
      }
  }
}

export function canopy(e: Entrance, g: T.Group, p: Parts) {
  forecourt(e, p);
  const kind = porch(e.station, e.number);
  if (uncovered(kind)) {
    cut(g, p, e, kind === 'basin');
    return;
  }
  const curved = kind === 'wave';
  const screen = kind === 'brick' || kind === 'court';
  const louver = kind === 'skylight';
  const lift = kind === 'lift';
  const storefront = ['bay', 'mall', 'stone', 'lift'].includes(kind);
  const glaze = curved || louver;
  const height = glaze ? 3.37 : screen ? 4.46 : kind === 'mall' || kind === 'lift' ? 4.8 : 3.84;
  const surround = kind === 'mall' ? frame : kind === 'stone' ? granite : screen ? plaster : white;
  // The vestibule stays level with the actual pavement. All skirting,
  // knuckles, nosing and panels clear the usable passage between rails.
  p.add(basalt, 0, 0.001, -2, 3.25, 0.045, 4.03);
  for (let i = 0; i < 6; i++) p.add(granite, 0, 0.015, -0.333 - i * 0.664, 3.23, 0.037, 0.66);
  p.add(gold, 0, 0.036, -3.52, 2.53, 0.015, 0.28);
  p.add(frame, 0, 1.443, -4.068, 3.22, 2.92, 0.119);
  for (const k of [-1, 1]) {
    const a = k * 1.55;
    p.add(granite, a, 0.434, -2, 0.238, 0.934, 4.03);
    p.add(basalt, a, 0.148, -2, 0.247, 0.374, 4.045);
    p.add(steel, 1.32 * k, 0.949, -2, 0.065, 4.024, 0.065, Math.PI / 2, pipe);
    for (let i = 0; i < 5; i++) {
      const z = -0.162 - i * 0.91;
      p.add(steel, k * 1.38, 0.89, z, 0.188, 0.045, 0.047);
      p.add(steel, k * 1.32, 0.925, z, 0.044, 0.086, 0.043);
    }
    p.add(white, a, 0.909, -2, 0.249, 0.049, 4.01);
    if (glaze) {
      for (let j = 0; j < 4; j++) {
        p.add(glass, a, 1.975, -0.5 - j, 0.034, 2.104, 0.951);
        p.add(steel, a, 1.08, -0.5 - j, 0.072, 0.122, 0.964);
      }
      for (let j = 0; j <= 4; j++) p.add(frame, a, 1.947, -j, 0.113, 2.23, 0.124);
      if (curved) {
        p.add(plaster, a, 1.998, -0.71, 0.244, 2.089, 1.4);
        p.add(dark, k * 1.68, 2.041, -0.71, 0.035, 0.796, 0.796, 0, cross);
        p.add(glass, k * 1.71, 2.041, -0.71, 0.035, 0.676, 0.676, 0, cross);
        for (let j = -1; j <= 1; j++)
          p.add(steel, k * 1.734, 2.04, -0.71 + j * 0.21, 0.028, 1.02 - 0.4 * Math.abs(j), 0.023);
        p.add(frame, k * 1.68, 1.09, -0.71, 0.055, 0.067, 1.4);
      }
    } else {
      p.add(surround, a, height / 2, -2, 0.284, height, 4.01);
      p.add(basalt, k * 1.39, 0.183, -2, 0.048, 0.36, 4.01);
      p.add(steel, k * 1.395, 1.19, -2, 0.035, 0.055, 4.01);
      for (let j = 0; j < 6; j++) {
        const z = -0.326 - j * 0.67;
        p.add(white, k * 1.403, 1.583, z, 0.076, 2.466, 0.661);
        p.add(steel, k * 1.41, 1.577, z + 0.328, 0.063, 2.499, 0.017);
      }
      if (screen) {
        for (let j = 0; j < 8; j++) {
          p.add(brick, k * 1.688, 0.293 + j * 0.567, -2, 0.051, 0.529, 4.116);
        }
        p.add(plaster, k * 1.714, 2.78, -2, 0.064, 2.92, 2.97);
        p.add(frame, k * 1.751, 2.65, -2, 0.082, 1.986, 1.963);
        for (let j = -4; j <= 4; j++) p.add(lead, k * 1.804, 2.65, -2 + 0.209 * j, 0.021, 1.946, 0.032);
      }
    }
    p.add(frame, k * 1.568, 1.511, 0, 0.24, 3.036, 0.226);
    p.add(steel, k * 1.568, 0.388, 0.011, 0.263, 0.775, 0.257);
  }
  p.add(dark, 0, 2.859, -2, 3.13, 0.099, 4.02);
  for (const x of [-0.938, 0.935]) {
    p.add(lamp, x, 2.788, -2, 0.083, 0.044, 3.95);
    for (let i = 0; i < 4; i++) edgeLight(p, x, 2.79, -0.56 - i * 0.97);
  }
  // Canopy with the shallow rising nose used on the older street entrances.
  if (curved) {
    for (let i = 0; i < 16; i++) {
      const H = (t: number) => 3.46 - 0.517 * t ** 1.64;
      const u = i / 16,
        v = (i + 1) / 16,
        y = (H(u) + H(v)) / 2,
        z = 0.771 - (u + v) * 2.545;
      const slope = Math.atan2(H(v) - H(u), 5.09 / 16),
        length = Math.hypot(5.09 / 16, H(u) - H(v));
      p.add(lead, 0, y, z, 3.89, 0.125, length + 0.005, slope);
      p.add(frame, 0, y - 0.128, z, 3.92, 0.149, length + 0.008, slope);
      for (const k of [-1, 1]) p.add(steel, k * 1.967, y - 0.06, z, 0.045, 0.26, length + 0.006, slope);
    }
    p.add(steel, 0, 3.412, 0.773, 3.94, 0.167, 0.07);
    for (const x of [-1.31, 0, 1.31]) edgeLight(p, x, 3.267, 0.449);
    pylon(g, p, e, -1.575, -0.21, 2.127);
  } else if (louver) {
    for (const k of [-1, 1]) p.add(granite, k * 1.684, 3.53, -1.88, 0.225, 0.26, 5.53);
    for (let j = 0; j < 15; j++) {
      p.add(frame, 0, 3.48, 0.733 - j * 0.366, 3.41, 0.186, 0.151, 0.16);
      p.add(steel, 0, 3.574, 0.733 - j * 0.366, 3.4, 0.029, 0.164, 0.16);
    }
    p.add(glass, 0, 3.37, -1.88, 3.29, 0.031, 5.47);
    for (const k of [-1, 1]) p.add(steel, 1.581 * k, 3.204, -0.065, 0.116, 0.527, 0.116);
    pylon(g, p, e, -1.523, -0.575, 2.214);
  } else {
    p.add(surround, 0, (height + 2.91) / 2, -2.03, 3.36, height - 2.91, 4.18);
    p.add(lead, 0, height + 0.07, -1.93, 3.63, 0.137, 4.74);
    if (screen) {
      tiling(p, 0, -1.99, 3.875, height + 0.088);
      p.add(brick, 0, 3.729, 0.084, 3.027, 0.938, 0.075);
      for (let j = -9; j <= 9; j++) {
        for (const h of [3.52, 3.835]) p.add(white, j * 0.154, h, 0.151, 0.138, 0.138, 0.056, 0, cross);
        p.add(frame, j * 0.154, 3.737, 0.163, 0.018, 0.898, 0.017);
      }
      for (const k of [-1, 1]) p.add(steel, 1.488 * k, 3.735, 0.121, 0.075, 1.047, 0.107);
      p.add(granite, 0, 3.161, 0.091, 3.44, 0.122, 0.327);
    } else if (storefront) {
      for (let j = 0; j < 6; j++) {
        const x = -1.414 + j * 0.566;
        p.add(surround, x, (height + 3.074) / 2, 0.089, 0.557, height - 3.074, 0.047);
      }
      for (let j = 0; j < 4; j++) p.add(steel, 0, 3.121 + j * 0.467, 0.112, 3.39, 0.017, 0.025);
      p.add(steel, 0, 3.074, 0.211, 3.47, 0.091, 0.487);
      if (kind === 'bay' || kind === 'mall') {
        p.add(glass, 0, 3.18, 0.536, 3.655, 0.053, 0.985);
        for (let j = -2; j <= 2; j++) p.add(steel, j * 0.839, 3.159, 0.53, 0.081, 0.093, 0.976);
      }
      if (lift) {
        for (const k of [-1, 1]) {
          p.add(steel, k * 1.19, 1.379, 0.069, 0.59, 2.72, 0.235);
          p.add(frame, k * 0.868, 1.353, 0.087, 0.063, 2.7, 0.146);
        }
        p.add(dark, 1.046, 1.351, 0.2, 0.162, 0.386, 0.038);
        for (const h of [1.264, 1.443]) p.add(lamp, 1.044, h, 0.221, 0.073, 0.07, 0.03, 0, convex);
      }
    }
  }
  const front = fascia(e);
  front.position.set(0, 2.71, 0.27);
  g.add(front);
  const rear = front.clone();
  rear.rotation.y = Math.PI;
  rear.position.z = -4.17;
  g.add(rear);
  p.add(frame, 0, 2.721, 0.094, 3.275, 0.563, 0.33);
  p.add(frame, 0, 2.71, -4.064, 3.27, 0.561, 0.18);
  p.add(steel, 0, 2.439, 0.103, 3.245, 0.031, 0.336);
  p.add(steel, 1.12, 2.672, -0.557, 0.206, 0.169, 0.218, 0, downlight);
  p.add(dark, 1.12, 2.56, -0.557, 0.185, 0.164, 0.187, 0, convex);
}
