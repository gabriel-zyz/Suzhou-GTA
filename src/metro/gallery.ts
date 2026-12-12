import * as T from 'three';
import { uncovered, porch } from './porch';
import { Parts, placard, scan } from './model';
import type { Connection } from './path';
import { exhibition } from './lightboxes';

const paint = (color: number, metalness = 0, roughness = 0.48) =>
  new T.MeshStandardMaterial({ color, metalness, roughness });
const steel = paint(0xc0bfbc, 0.74, 0.26);
const timber = paint(0xac754c, 0.06, 0.55),
  dark = paint(0x382b29, 0.12, 0.53),
  black = paint(0x181e21, 0.41);
const ceramic = paint(0xe5e2da, 0.07, 0.25),
  white = paint(0xf2f0e8, 0.04, 0.32);
const blue = paint(0x0588ac, 0.38, 0.36),
  bronze = paint(0x946348, 0.6, 0.4);
const pipes = [0x96403a, 0x1f5873, 0xbd9032].map((c) => paint(c, 0.21));
const lamp = new T.MeshBasicMaterial({ color: new T.Color(4.83, 4.8, 4.6) });
const aqua = new T.MeshBasicMaterial({ color: new T.Color(0.085, 1.45, 1.65) });
const stone = scan('granite_tile_03', 0.1, 0.44, 2.68);
const barrel = new T.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2);
const panel = new T.PlaneGeometry();
let pictures: ReturnType<typeof exhibition> | undefined;

function bamboo() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f3f0e9';
  c.fillRect(0, 0, 768, 768);
  c.translate(384, 384);
  for (const k of [-1, 1]) {
    c.save();
    c.translate(-125 * k, 0);
    c.rotate(k * 0.42);
    for (let j = 0; j < 8; j++) {
      c.save();
      c.translate(j * 1.65, 425 - j * 125);
      c.fillStyle = j % 2 ? '#272722' : '#47473e';
      c.fillRect(-5, 0, 9, 122);
      c.fillRect(-7, -2, 13, 4);
      c.rotate((j % 2 ? 1 : -1) * 0.68);
      c.fillRect(0, -128, 3, 128);
      for (let i = 0; i < 6; i++) {
        c.save();
        c.translate(0, -48 - i * 15);
        c.rotate((i % 2 ? 1 : -1) * (0.65 + 0.14 * i));
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(-12, -30, 8, -74);
        c.quadraticCurveTo(12, -26, 0, 0);
        c.fill();
        c.restore();
      }
      c.restore();
    }
    c.restore();
  }
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map: t, roughness: 0.66, side: T.DoubleSide });
}
const ink = bamboo();
const artDisc = new T.CircleGeometry(0.88, 64);
function moonFrame() {
  // Swept white garden walls. The floor and the clear opening stay continuous.
  const shap = new T.Shape();
  shap.moveTo(-2.39, 0);
  shap.lineTo(-1.67, 0);
  shap.lineTo(-1.67, 0.24);
  shap.bezierCurveTo(-2.41, 1.08, -2.2, 2.35, -1.38, 2.81);
  shap.lineTo(-1.38, 3.06);
  shap.bezierCurveTo(-1.82, 2.74, -2.13, 2.74, -2.39, 2.74);
  shap.closePath();
  const geom = new T.ExtrudeGeometry(shap, {
    depth: 0.188,
    bevelThickness: 0.015,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 32,
  });
  return geom.translate(0, 0, -0.094).rotateY(-Math.PI / 2);
}
const garden = moonFrame();
const reversed = garden.clone().rotateY(Math.PI);
const signCache = new Map<string, T.Mesh>();
function sign(parent: T.Group, text: string, x: number, y: number, z: number, angle: number, w: number, color: string) {
  const key = text + w + color;
  if (!signCache.has(key)) signCache.set(key, placard(text, color, w, 0.42));
  const b = signCache.get(key)!.clone();
  b.userData.roomSign = false;
  b.position.set(x, y, z);
  b.rotation.y = angle;
  parent.add(b);
}
export function gallery(c: Connection, flight?: (number: string) => T.Group) {
  const group = new T.Group(),
    p = new Parts(),
    old = c.name === '悬临通道',
    len = c.length;
  const accent = old ? bronze : blue;
  pictures ??= exhibition();
  const color = old ? '#c79871' : '#21abc1';
  const quarter = Math.PI / 2;
  const entrySigns = new Set([2, len - 2]);
  group.name = c.name;
  for (let i = 0; i < len; i++) {
    const x = i + 0.5,
      neck = i < 26 || i >= len - 26,
      w = neck ? 1 : 2.4;
    p.add(stone, x, -0.052, 0, 0.997, 0.1, w * 2);
    p.add(dark, x, -0.12, 0, 1, 0.08, w * 2);
    for (const z of [-1, 1]) {
      if (!neck) p.add(steel, x, 0.001, z * 1.25, 1, 0.006, 0.016);
      const opening = c.branches.find((e) => e.side === z && Math.abs(e.along - x) < 1.5 * (e.scale ?? 1) + 0.497);
      if (!opening) {
        p.add(old && !neck ? dark : ceramic, x, 1.75, z * (w + 0.045), 0.998, 3.5, 0.094);
        p.add(black, x, 0.082, z * (w - 0.02), 1, 0.17, 0.066);
        p.add(steel, x, 0.177, z * (w - 0.021), 1, 0.02, 0.07);
        if (old && !neck) {
          for (let j = 0; j < 8; j++) {
            const dx = j * 0.125 - 0.4375;
            p.add(timber, x + dx, 1.66, z * (w - 0.035), 0.089, 2.98, 0.105);
          }
          if (i % 12 === 0) {
            p.add(ink, x, 1.65, z * (w - 0.135), 1, 1, 1, 0, artDisc);
          }
        } else {
          p.add(accent, x, 2.74, z * (w - 0.018), 0.999, 0.077, 0.05);
          if (!neck && i % 10 === 2 && !c.branches.some((e) => e.side === z && Math.abs(e.along - x) < 5)) {
            const frame = new T.Mesh(panel, pictures[Math.floor(i / 10) % 3]);
            frame.position.set(x, 1.49, z * (w - 0.102));
            frame.rotation.y = z > 0 ? Math.PI : 0;
            frame.scale.set(4.48, 1.12, 1);
            group.add(frame);
            p.add(black, x, 1.49, z * (w - 0.051), 4.54, 1.19, 0.092);
          }
        }
      } else {
        const extra = Math.abs(opening.along - x) + 0.5 - 1.5 * (opening.scale ?? 1);
        if (extra > 0.001) {
          const u = x + Math.sign(x - opening.along) * (0.5 - 0.5 * extra);
          p.add(old ? dark : ceramic, u, 1.75, z * (w + 0.045), extra, 3.5, 0.094);
          p.add(black, u, 0.082, z * (w - 0.02), extra, 0.17, 0.066);
        }
        p.add(accent, x, 3.06, z * w, 1, 0.76, 0.18);
      }
      p.add(old ? lamp : aqua, x, 2.97, z * (w - 0.19), 0.988, 0.043, 0.04);
      if (!neck && i % 2 === 1) p.add(accent, x, 3.07, z * (w - 0.094), 0.105, 0.135, 0.205);
    }
    p.add(old ? black : white, x, 3.44, 0, 1, 0.15, 2 * w);
    if (i % 2 === 0) {
      p.add(accent, x, 3.1, 0, 0.075, 0.107, 2 * w);
      p.add(lamp, x, 3.031, 0, 0.046, 0.04, 2 * w - 0.22);
    }
    if (old) {
      for (const k of [-1, 1]) {
        p.add(timber, x, 3.093, k * w * 0.56, 1, 0.13, 0.075);
        for (let j = 0; j < 3; j++) p.add(pipes[j], x, 3.28, k * (0.32 + j * 0.148), 1, 0.089, 0.089, 0, barrel);
      }
      if (!neck && i % 25 === 12 && !c.branches.some((b) => Math.abs(b.along - x) < 3.5)) {
        for (const [g, off] of [
          [garden, 0.002],
          [reversed, -0.002],
        ] as const) {
          p.add(white, x, 0, off, 1, 1, 1, 0, g);
          p.add(black, x, 0, off, 0.79, 1.016, 1.014, 0, g);
        }
      }
    } else {
      p.add(lamp, x, 3.289, 0, 0.982, 0.075, 0.75);
      for (const k of [-1, 1]) p.add(blue, x, 3.26, k * 0.52, 1, 0.086, 0.072);
    }
    if (i % 32 === 15 && !neck) entrySigns.add(i);
  }
  for (const x of [26, len - 26]) {
    for (const k of [-1, 1]) {
      p.add(white, x, 1.65, k * 1.7, 0.08, 3.32, 1.4);
      p.add(accent, x, 1.65, k * 1.019, 0.123, 3.32, 0.058);
    }
  }
  for (const x of entrySigns) {
    const narrow = x < 26 || x > len - 26;
    const width = narrow ? 1.885 : 3.6;
    p.add(black, x, 2.64, 0, 0.107, 0.44, width + 0.013);
    sign(group, '↑ ' + (narrow ? '' : c.name + '    ') + c.north + '站', x + 0.055, 2.64, 0, quarter, width, color);
    sign(group, '↑ ' + (narrow ? '' : c.name + '    ') + c.south + '站', x - 0.055, 2.64, 0, -quarter, width, color);
    for (const k of [-1, 1]) p.add(steel, x, 3.08, k * width * 0.37, 0.034, 0.47, 0.034);
  }
  for (const e of c.branches) {
    sign(
      group,
      '↑ ' + e.number + ' 号口    ' + e.landmark,
      e.along,
      2.87,
      e.side * 2.27,
      e.side > 0 ? Math.PI : 0,
      2.88,
      '#ffc042',
    );
    if (!flight) continue;
    const stairs = flight(e.number);
    stairs.scale.x = e.scale ?? 1;
    stairs.position.set(e.along, 0, e.side * 2.4);
    stairs.rotation.y = e.side > 0 ? 0 : Math.PI;
    group.add(stairs);
    const a = e.side > 0 ? Math.PI : 0;
    const open = uncovered(porch(c.name, e.number));
    const h = open ? 5.32 : 8.49,
      edge = open ? 7.42 : 14.48;
    p.add(black, e.along, h, e.side * edge, 3 * stairs.scale.x, 0.47, 0.082);
    sign(group, '↓ ' + c.name + '    ' + e.number + ' 号口', e.along, h, e.side * (edge + 0.05), Math.PI - a, 2.97, color);
    sign(group, '↑ ' + e.landmark + '    ' + e.number + ' 号口', e.along, h, e.side * (edge - 0.05), a, 2.97, '#ffc042');
    for (const k of [-1, 1]) {
      p.add(bronze, e.along + 1.515 * stairs.scale.x * k, 1.4, e.side * 2.363, 0.081, 2.8, 0.115);
      const offset = k === 1 ? -0.06 : 0.06;
      const arrow = e.side === k ? '←' : '→';
      sign(group, arrow + '   ' + e.number + '   ' + e.landmark, e.along + offset, 2.68, 0, -k * quarter, 2.48, '#ffbd33');
    }
    p.add(black, e.along, 2.68, 0, 0.113, 0.44, 2.49);
  }
  p.finish(group);
  return group;
}
