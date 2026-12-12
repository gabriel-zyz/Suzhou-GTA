import * as T from 'three';
import type { Parts } from './model';
import { theme } from './signage';

const bronze = new T.MeshStandardMaterial({ color: 0xaf8855, metalness: 0.71, roughness: 0.32 });
const ink = new T.MeshStandardMaterial({ color: 0x34373b, metalness: 0.34, roughness: 0.26 });
const porcelain = new T.MeshStandardMaterial({ color: 0xe4e2d9, roughness: 0.28 });
const brick = new T.MeshStandardMaterial({ color: 0x8e4b3e, roughness: 0.82 });
const sandstone = new T.MeshStandardMaterial({ color: 0xc5af91, roughness: 0.48 });
const cove = new T.MeshBasicMaterial({ color: new T.Color(2.4, 2.13, 1.66) });
const arc = new T.TorusGeometry(1, 0.063, 8, 44, Math.PI);
const ring = new T.TorusGeometry(1, 0.054, 8, 52);
const disc = new T.CircleGeometry(1, 48);
const petal = new T.TorusGeometry(0.28, 0.028, 6, 16);
const shaft = new T.CylinderGeometry(0.5, 0.5, 1, 32);
const wedge = new T.BoxGeometry().rotateZ(Math.PI * 0.25);

// Distinct architectural studies. Dimensions are fitted to the walkable game hall.
/** `pillars`: the four trimmed columns of the square hall. A planned hall
 * (B255) leaves them out: its openings lie where they stood. */
export function dressHall(station: string, p: Parts, pillars = true) {
  const trim = new T.MeshStandardMaterial({ color: theme(station)[0], metalness: 0.31, roughness: 0.27 });
  for (const x of pillars ? [-8, 8] : [])
    for (const z of [27, 37]) {
      for (const k of [-1, 1]) {
        p.add(trim, x + k * 0.548, 7.74, z, 0.04, 2.93, 0.19);
        p.add(trim, x, 7.74, z + k * 0.548, 0.19, 2.93, 0.04);
        for (const l of [-1, 1]) p.add(ink, x + k * 0.53, 7.84, z + l * 0.53, 0.047, 3.28, 0.047);
      }
      if (['养育巷', '乐桥', '相门'].includes(station)) {
        for (let r = 0; r < 33; r++)
          for (const k of [-1, 1])
            for (let j = 0; j < 10; j++)
              p.add(
                (r * 7 + j * 13 + r * j) % 17 < 6 ? ink : porcelain,
                x + (j - 4.5) * 0.102,
                6.31 + r * 0.091,
                z + k * 0.557,
                0.097,
                0.087,
                0.024,
              );
      }
      if (['北寺塔', '察院场', '三元坊', '南门'].includes(station)) {
        for (let j = 0; j < 4; j++)
          p.add(j === 1 ? bronze : trim, x, 9.15 + j * 0.127, z, 1.14 + j * 0.23, 0.119, 1.14 + j * 0.23);
      }
    }
  for (const z of [22.12, 41.88]) {
    for (let x = -13.5; x < 14; x += 1.5)
      if (Math.abs(x - (z < 32 ? 2 : -2)) > 1.56) {
        p.add(ink, x, 7.84, z, 0.013, 3.65, 0.018);
      }
  }
  switch (station) {
    case '望星桥苏大': {
      // Brickwork, stone springers and tracery under the glazed rose windows.
      for (const x of [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5]) {
        for (let j = 0; j < 18; j++)
          for (let b = 0; b < 9; b++) {
            const dx = (b - 4) * 0.452 + (j % 2) * 0.114;
            p.add((b + 3 * j) % 5 === 1 ? trim : brick, x + dx, 6.11 + j * 0.197, 41.85, 0.444, 0.187, 0.13);
          }
        for (const k of [-1, 1]) {
          p.add(sandstone, x + k * 1.54, 6.9, 41.7, 0.23, 1.8, 0.3);
          p.add(sandstone, x + k * 1.54, 7.76, 41.62, 0.38, 0.13, 0.37);
        }
        p.add(sandstone, x, 7.76, 41.67, 1.54, 1.54, 1.6, 0, arc);
        p.add(ink, x, 7.82, 41.61, 1.09, 1.09, 1, 0, disc);
        p.add(cove, x, 7.82, 41.57, 0.92, 0.92, 0.84, 0, disc);
        p.add(bronze, x, 7.82, 41.51, 0.98, 0.98, 1, 0, ring);
        for (let j = 0; j < 10; j++)
          p.add(
            ink,
            x + 0.58 * Math.cos((j * Math.PI) / 5),
            7.82 + 0.58 * Math.sin((j * Math.PI) / 5),
            41.48,
            1.16,
            1.16,
            1,
            0,
            petal,
          );
        p.add(bronze, x, 7.82, 41.48, 0.25, 0.25, 0.8, 0, ring);
      }
      break;
    }
    case '拙政园苏博':
      for (let x = -12; x <= 12; x += 4)
        for (let z = 24; z <= 40; z += 4) {
          for (const k of [-1, 1]) {
            p.add(ink, x, 9.45, z + 1.93 * k, 3.94, 0.13, 0.08);
            p.add(ink, x + 1.93 * k, 9.45, z, 0.08, 0.13, 3.94);
            p.add(ink, x, 9.43, z, 1, 1, 1, 0, k === 1 ? diagonal : cross);
          }
          p.add(porcelain, x, 9.58, z, 3.74, 0.08, 3.74);
          p.add(cove, x, 9.51, z, 1.52, 0.07, 1.52, 0, square);
        }
      break;
    case '悬桥巷':
      for (let j = 0; j < 29; j++) {
        const x = j - 14;
        p.add(bronze, x, 9.32 + 0.15 * Math.cos(j * 0.8), 32, 0.095, 0.18, 19.8);
      }
      break;
    case '三元坊':
    case '北寺塔':
    case '察院场':
    case '南园北路':
    case '相门': {
      const tower = station === '北寺塔',
        silk = station === '察院场';
      for (let j = 0; j < 3; j++) {
        const x = (j - 1) * 8.55;
        p.add(ink, x, 7.83, 41.83, 8.24, 2.99, 0.16);
        p.add(trim, x, 7.83, 41.735, 8.04, 2.77, 0.05);
        for (const k of [-1, 1]) p.add(cove, x, 7.83 + k * 1.39, 41.69, 8.11, 0.022, 0.04);
        if (tower) {
          for (let layer = 0; layer < 9; layer++) {
            const w = 1.67 - layer * 0.107;
            p.add(sandstone, x, 6.67 + layer * 0.269, 41.62, w, 0.21, 0.21);
            p.add(bronze, x, 6.8 + layer * 0.269, 41.51, w + 0.5, 0.066, 0.32);
            for (let n = -2; n <= 2; n++) p.add(ink, x + n * w * 0.18, 6.66 + layer * 0.269, 41.49, 0.064, 0.145, 0.048);
          }
        }
        for (let i = -33; i <= 33; i++) {
          const dx = i * 0.119;
          if (tower && Math.abs(dx) < 1.2) continue;
          const h = 0.36 + 0.63 * (1 + Math.cos(dx * 1.8 + j)) + 0.37 * Math.sin(i * 0.6);
          if (silk) p.add(i % 3 === 0 ? bronze : porcelain, x + dx, 7.83, 41.61, 0.049, 0.68 + h, 0.09, 0, wedge);
          else p.add(i % 4 ? bronze : sandstone, x + dx, 6.58 + h * 0.5, 41.61, 0.091, h, 0.14);
        }
      }
      break;
    }
    default:
      for (let z = 23; z < 42; z += 2)
        for (const x of [-10, -6, -2, 2, 6, 10]) {
          p.add(ink, x, 9.55, z, 0.19, 0.06, 0.19, 0, shaft);
          p.add(cove, x, 9.509, z, 0.139, 0.04, 0.139, 0, shaft);
        }
  }
}
const diagonal = new T.BoxGeometry(0.07, 0.09, 5.45).rotateY(0.785398);
const cross = new T.BoxGeometry(0.07, 0.09, 5.45).rotateY(-0.785398);
const square = new T.BoxGeometry().rotateY(0.785398);
