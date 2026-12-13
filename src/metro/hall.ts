import { uncovered, porch } from './porch';
import { cabin } from './lift';
import { escalator } from './escalator';
import { dressHall } from './architecture';
import * as T from 'three';
import { gallery } from './gallery';
import { lane, layouts, passageFor, MID, RAMP, guideLines, guideTiles } from './path';
import { exhibition } from './lightboxes';
let displays: ReturnType<typeof exhibition> | undefined;
import { Parts, placard, scan } from './model';
import { railwayInterchange } from './interchange';
import { serving, railHub, hubLine } from './network';
import { coat, finishMaps, irradiance } from './finish';

export const stone = scan('granite_tile_03', 0.17, 0.64, 1.82);
// Use metre-space UVs so adjacent slabs sample different portions of the scan.
export function slab(station: string) {
  const m = stone.clone();
  m.normalScale.setScalar(0.082);
  m.roughness = 0.41;
  m.color.setScalar(2.4);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `
 #include <uv_vertex>
 vec3 slabLocal=(instanceMatrix*vec4(position,1.)).xyz;
 vMapUv=vRoughnessMapUv=vNormalMapUv=slabLocal.xz*.334;
 `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
 vec3 col=texture2D(map,vMapUv).rgb;
 diffuseColor.rgb*=mix(col,vec3(dot(col,vec3(.3,.59,.11))),.78);
 `,
    );
  };
  irradiance(m, `hall-${station}`);
  return m;
}
export const wall = new T.MeshStandardMaterial({ color: 0xeae7df, roughness: 0.29 });
export const metal = new T.MeshStandardMaterial({
  color: 0xa2acb1,
  metalness: 0.81,
  roughness: 0.24,
});
export const black = new T.MeshStandardMaterial({ color: 0x232c34 });
export const strip = new T.MeshBasicMaterial({ color: new T.Color(2.5, 2.45, 2.25) });
export const green = new T.MeshBasicMaterial({ color: 0x30ff96 });
export const amber = new T.MeshStandardMaterial({ color: 0xe5ac38 });
// Tempered glass of the paid-area barriers and the gates' flap leaves (B256).
export const pane = new T.MeshStandardMaterial({
  color: 0xb7cbd0,
  transparent: true,
  opacity: 0.24,
  depthWrite: false,
  roughness: 0.06,
  metalness: 0.1,
});
// A gate's flap leaf (B256): hinged at the cabinet's face, shut across its
// half of the lane, folding into the cabinet as someone comes near (metro.ts
// `swingFlaps` scales it along x). Named so the hall's leaves can be found.
const flapGlass = new T.MeshStandardMaterial({ color: 0x9db7c0, transparent: true, opacity: 0.55, roughness: 0.1 });
const flapShape = new T.BoxGeometry(1, 0.5, 0.025).translate(0.5, 0, 0);
export function flap(g: T.Group, x: number, y: number, z: number, yaw: number, width: number) {
  const leaf = new T.Mesh(flapShape, flapGlass);
  leaf.name = 'flap';
  leaf.position.set(x, y, z);
  leaf.rotation.y = yaw;
  leaf.scale.x = width;
  leaf.userData.width = width;
  g.add(leaf);
}
const tube = new T.CylinderGeometry(0.036, 0.036, 1, 12);
const slope = -Math.atan(0.5);
const P = Math.PI;

/** `bare`: no roof, cheek walls or posts over the flight, for a flight that
 * rises through an opening in the hall floor (B255). */
export function stairs(street: boolean, open = false, belts = street ? 0 : 1, bare = false) {
  const g = new T.Group(),
    p = new Parts();
  if (belts === 1) escalator(g, p);
  if (belts === 2)
    for (const k of [-1, 1]) {
      const rail = new T.Group(),
        parts = new Parts();
      escalator(rail, parts, k < 0);
      parts.finish(rail);
      rail.scale.x = 0.65 * k;
      rail.position.x = 0.485 * k;
      g.add(rail);
    }
  const center = belts === 1 ? -0.624 : 0,
    width = belts === 1 ? 1.76 : belts === 2 ? 1.36 : 3;
  for (let i = 0; i < 36; i++) {
    const h = (i + 1) / 6,
      d = (i + 0.5) / 3;
    p.add(stone, center, h - 0.101, d, width, 0.2, 0.333);
    for (const off of [0.042, 0.08])
      p.add(i % 18 === 0 || i === 35 ? amber : black, center, h + 0.001, d - 0.166 + off, width - 0.04, 0.005, 0.018);
  }
  const length = open ? 5.45 : 12;
  const span = length * Math.sqrt(1.25);
  if (!bare) p.add(wall, 0, 3.25 + length * 0.25, length / 2, 3, 0.16, span, slope);
  for (const k of [-1, 1]) {
    if (!bare) p.add(wall, k * 1.5, 1.5 + length * 0.25, length / 2, 0.1, 4.5, span, slope);
    if (open) p.add(wall, 1.5 * k, 4.24, 8.725, 0.136, 3.55, 6.55);
    p.add(black, k * 1.44, 3.15, 6, 0.025, 0.26, Math.sqrt(180), slope);
    const railing = !belts || (belts === 1 && k < 0);
    if (railing) p.add(metal, k * 1.315, 3.95, 6, 1, Math.sqrt(180), 1, Math.PI / 2 + slope, tube);
    if (!bare) p.add(strip, k * 1.15, 3.13 + length * 0.25, length / 2, 0.077, 0.04, span, slope);
    for (let j = 0; j < 12; j++) {
      if (!bare && (!open || j < 6)) p.add(metal, k * 1.445, j * 0.5 + 1.5, j, 0.02, 3.05, 0.017);
      if (railing) p.add(metal, k * 1.38, j * 0.5 + 0.91, j, 0.17, 0.064, 0.047);
    }
  }
  if (open) {
    p.add(stone, 0, 5.92, 14, 3, 0.158, 4);
    // Sloping soffit from the rear header to the first ceiling light.
    // It keeps 2.38 m clear above the highest tread under the header.
    p.add(wall, 0, 6.343, 7.02, 3.01, 0.131, 3.26, -Math.atan(0.22));
    for (const k of [-1, 1]) {
      p.add(wall, 1.5 * k, 6.256, 7.05, 0.123, 0.73, 3.193);
      p.add(strip, k * 1.154, 6.249, 7.01, 0.079, 0.028, 3.162, -Math.atan(0.22));
    }
  } else if (street) {
    p.add(stone, 0, 5.92, 14, 3, 0.158, 4);
    p.add(black, 0, 8.88, 14, 3, 0.14, 4);
    for (const k of [-1, 1]) {
      p.add(wall, k * 1.5, 7.45, 14, 0.11, 2.9, 4);
      p.add(metal, k * 1.32, 6.95, 14, 0.065, 0.065, 4);
      p.add(strip, k, 8.79, 14, 0.09, 0.04, 4);
    }
  } else {
    p.add(stone, 0, -0.08, -0.2, 3, 0.15, 0.4);
    for (const k of [-1, 1]) p.add(wall, k * 1.5, 1.85, -0.2, 0.11, 3.8, 0.4);
  }
  p.finish(g);
  return g;
}
export function board(g: T.Group, text: string, color: string, x: number, y: number, z: number, a: number, w = 2.96) {
  const b = placard(text, color, w, 0.5);
  b.material.side = T.FrontSide;
  b.position.set(x, y, z);
  b.rotation.y = a;
  g.add(b);
}
export function concourse(station: string) {
  const g = new T.Group(),
    p = new Parts(),
    lines = serving(station);
  if (!wall.roughnessMap) {
    const detail = finishMaps();

    coat(wall, detail, 1);
  }
  const hub = station === railHub;
  if (hub) railwayInterchange(g, () => stairs(true));
  const link = passageFor(station);
  const connectionSide = link ? (station === link.north ? 1 : -1) : 0;
  if (link) {
    const walk = gallery(link, (num) => stairs(true, uncovered(porch(link.name, num))));
    walk.position.set(connectionSide === 1 ? 14 : -14 - link.length, 6, 32);
    g.add(walk);
    p.add(black, 14 * connectionSide, 9.63, 32, 0.14, 0.8, 2.04);
    board(
      g,
      '↑ ' + link.name,
      link.name === '悬临通道' ? '#c79871' : '#18acca',
      13.884 * connectionSide,
      8.64,
      32,
      (-connectionSide * P) / 2,
      1.98,
    );
  }
  dressHall(station, p);
  const floor = slab(station);
  p.add(black, 0, 5.88, 32, 28, 0.18, 20);
  for (let x = -13.5; x < 14; x++) for (let z = 22.5; z < 42; z++) p.add(floor, x, 5.95, z, 0.995, 0.098, 0.995);
  p.add(black, 0, 10, 32, 28, 0.1, 20);
  for (let x = -13.9; x < 14; x += 0.2) p.add(wall, x, 9.84, 32, 0.105, 0.21, 20);
  for (let x = -12; x <= 12; x += 4) {
    p.add(metal, x, 9.63, 32, 0.56, 0.07, 20);
    for (let z = 23; z < 42; z += 2) p.add(strip, x, 9.585, z, 0.44, 0.05, 1.936);
  }
  for (const k of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const i = j * 2 + (k < 0 ? 1 : 0),
        z = lane(i),
        e = layouts[station].find((b) => b.bay === i);
      const cut = k === connectionSide && Math.abs(z - 32) === 2.5 ? Math.sign(32 - z) : 0;
      if (!e) {
        p.add(wall, k * 14, 8, z - cut * 0.5, 0.14, 4, 5 - Math.abs(cut));
        continue;
      }
      const scale = e.scale ?? 1,
        w = 3 * scale;
      for (const d of [-1, 1])
        if (d !== cut && w < 5) p.add(wall, k * 14, 8, z + d * (w + 5) * 0.25, 0.14, 4, (5 - w) * 0.5);
      p.add(black, k * 14, 9.52, z, 0.16, 1, w);
      const a = (k * P) / 2,
        open = uncovered(porch(station, e.number)),
        flight = e.lift ? cabin() : stairs(true, open, e.belts ?? 0);
      flight.scale.x = scale;
      // Level access passage between the ticket hall and the foot of the stairs.
      for (let j = 0; j < e.run + (e.lift ? 12 : 0); j++) {
        const u = (14.5 + j) * k;
        p.add(stone, u, 5.95, z, 0.999, 0.098, w);
        p.add(wall, u, 9.24, z, 1, 0.16, w);
        p.add(amber, u, 6.004, z, 1, 0.009, 0.22);
        for (const d of [-1, 1]) {
          p.add(wall, u, 7.58, z + d * w * 0.5, 1, 3.2, 0.12);
          p.add(black, u, 6.11, z + d * (w * 0.5 - 0.074), 1, 0.22, 0.032);
          p.add(metal, u, 7.6, z + d * (w * 0.5 - 0.065), 0.013, 3.17, 0.014);
          p.add(strip, u, 9.14, z + d * 1.07 * scale, 0.96, 0.03, 0.088);
        }
      }
      flight.position.set(((e.lift ? 28 : 14) + e.run) * k, e.lift ? 12 : 6, z);
      flight.rotation.y = a;
      g.add(flight);
      const way = hub
        ? e.number === '3'
          ? '3  仅供铁路旅客进站'
          : e.number === '4'
            ? '↑ 4 南广场 · 铁路换乘'
            : '↑ ' + e.number + ' 北站房'
        : '↑  ' + e.number + '  出口  Exit';
      board(g, way, hub && e.number === '3' ? '#d34139' : '#f4be42', 13.9 * k, 8.78, z, -a);
      if (e.lift) {
        p.add(black, (26 + e.run) * k, 8.9, z, 0.16, 1, 3);
        board(g, '↑ 无障碍电梯   ' + e.number + ' 号口', '#ffbf30', (25.902 + e.run) * k, 8.628, z, -a);
      } else if (!open) {
        board(g, station + '   ↓  站厅', '#54ad9a', (26.05 + e.run) * k, 14.44, z, a);
        board(g, way, '#e2b33b', (25.95 + e.run) * k, 14.44, z, -a);
        p.add(black, k * (26 + e.run), 14.44, z, 0.09, 0.51, w);
      } else {
        const marker = (19.12 + e.run) * k;
        p.add(black, marker, 11.32, z, 0.13, 0.48, w);
        board(g, station + '  ↓ 站厅', '#43a6b5', marker + k * 0.08, 11.32, z, a);
        board(g, way, '#ebae31', marker - k * 0.08, 11.32, z, -a);
      }
      p.add(amber, k * 11, 6.003, z, 6, 0.008, 0.22);
    }
  }
  for (let i = 0; i < 2; i++) {
    const sign = i ? -1 : 1,
      z = i ? 42 : 22,
      x = 2 * sign,
      line = lines[i];
    if (hub && i === 1) continue;
    if (!line) {
      p.add(wall, 0, 8, z, 28, 4, 0.16);
      board(g, station + '   SUZHOU RAIL TRANSIT', lines[0].color, 0, 9.24, z - 0.54, P, 7);
      continue;
    }
    for (const k of [-1, 1]) {
      const w = 12.5 - k * x;
      p.add(wall, x + k * (1.5 + w / 2), 8, z, w, 4, 0.16);
      p.add(black, x + k * (1.5 + w / 2), 6.13, z, w, 0.26, 0.2);
      p.add(metal, x + k * (1.5 + w / 2), 8.3, z, w, 0.03, 0.2);
    }
    // Face A coordinates of this line. The second line is the same plan
    // turned about the middle of the hall.
    const at = (u: number, v: number) => (i ? ([-u, 64 - v] as const) : ([u, v] as const));
    const box = (m: T.Material, u: number, y: number, v: number, w: number, h: number, d: number) =>
      p.add(m, at(u, v)[0], y, at(u, v)[1], w, h, d);
    // The flight climbs along the island. From its head a level corridor
    // crosses above the far track into the paid area.
    const flight = stairs(false);
    flight.position.set(at(RAMP, MID)[0], 0, at(RAMP, MID)[1]);
    flight.rotation.y = P / 2 + i * P;
    g.add(flight);
    const south = MID - 1.5,
      run = 22 - south;
    // Cheeks under the flight, flush with each tread.
    for (let j = 0; j < 36; j++) {
      const top = Math.min(3.9, (j + 1) / 6);
      for (const k of [-1, 1]) box(wall, RAMP + (j + 0.5) / 3, top / 2, MID + k * 1.45, 1 / 3, top, 0.1);
    }
    // The sloping walls of the flight end square to the slope: close the
    // wedge they leave under the corridor ceiling.
    for (const k of [-1, 1]) box(wall, -0.5, 7.65, MID + k * 1.45, 2, 3.3, 0.1);
    box(wall, -0.5, 9.31, MID, 2, 0.12, 3);
    for (const k of [-1, 1]) box(wall, 2, 1.95, MID + k * 1.45, 3, 3.9, 0.1);
    box(wall, 3.5, 1.95, MID, 0.1, 3.9, 3);
    box(black, 3.56, 0.11, MID, 0.03, 0.22, 3);
    box(stone, 2, 5.95, south + run / 2, 3, 0.1, run);
    for (const [x0, z0, x1, z1] of guideLines) {
      const w = Math.abs(x1 - x0) + 0.22,
        d = Math.abs(z1 - z0) + 0.22;
      box(amber, (x0 + x1) / 2, 6.004, (z0 + z1) / 2, w, 0.009, d);
    }
    for (const t of guideTiles) {
      box(amber, t.x, t.y + 0.005, t.z, t.dx, 0.01, t.dz);
      for (let a = -t.dx / 2 + 0.05; a < t.dx / 2; a += 0.1)
        for (let b = -t.dz / 2 + 0.05; b < t.dz / 2; b += 0.1) box(amber, t.x + a, t.y + 0.012, t.z + b, 0.04, 0.008, 0.04);
    }
    box(wall, 2, 9.31, south + run / 2, 3, 0.12, run);
    box(wall, 3.5, 7.65, south + run / 2, 0.12, 3.3, run);
    box(wall, 0.5, 7.65, (MID + 1.5 + 22) / 2, 0.12, 3.3, 22 - MID - 1.5);
    box(wall, 2, 7.65, south, 3, 3.3, 0.12);
    for (const k of [-1, 1]) {
      box(strip, 2 + k * 1.1, 9.23, south + run / 2, 0.08, 0.03, run - 0.4);
      box(metal, 2 + k * 1.38, 6.95, (MID + 1.5 + 22) / 2, 0.06, 0.06, 22 - MID - 1.5);
    }
    p.add(wall, x, 9.5, z, 3, 1, 0.15);
    board(g, '↓  ' + line.id + ' 号线   站台  Platform', line.color, x, 8.78, z + 0.12 * sign, i * P);
    board(g, '↑  站厅   出口  Exit', '#f5b335', at(RAMP - 0.3, MID)[0], 3.3, at(RAMP - 0.3, MID)[1], -P / 2 + i * P);
    p.add(amber, x, 6.004, z + sign * 4, 0.22, 0.009, 8);
    // Open lanes staggered around the stair axis.
    for (let j = -3; j <= 2; j++) {
      const u = x + 2 * j + 1,
        v = z + 4 * sign;
      p.add(metal, u, 6.475, v, 0.34, 0.94, 1.56);
      p.add(black, u, 6.97, v, 0.35, 0.066, 1.58);
      // Flap leaves shut across both neighbouring lanes, none on the row's outer faces (B256).
      for (const k of [-1, 1]) if (j + k >= -3 && j + k <= 2) flap(g, u + k * 0.17, 6.85, v, k > 0 ? 0 : P, 0.81);
      for (const k of [-1, 1]) {
        p.add(green, u, 6.75, v + k * 0.785, 0.135, 0.055, 0.016);
        p.add(black, u, 7.05, v + k * 0.53, 0.26, 0.11, 0.32);
        p.add(green, u, 7.112, v + k * 0.53, 0.16, 0.01, 0.1);
      }
    }
    // Glass barriers from each end of the gate line back to the hall wall: the paid area is the pen
    // in front of the platform corridor; tickets, exhibits and exits stay outside (B256).
    for (const k of [-1, 1]) {
      const bx = x + k * 5.2,
        z0 = z + 4 * sign;
      p.add(metal, bx, 7.1, (z0 + z) / 2, 0.05, 0.05, 4);
      p.add(pane, bx, 6.6, (z0 + z) / 2, 0.02, 0.92, 4);
      for (let t = 0; t <= 4; t += 1) p.add(metal, bx, 6.55, z + sign * t, 0.05, 1.1, 0.05);
    }
    // Backlit city exhibits on the wall opposite the ticket machines.
    displays ??= exhibition();
    const panel = new T.Mesh(new T.PlaneGeometry(6.92, 1.73), displays[(line.id + station.length) % 3]);
    panel.position.set(-8.2 * sign, 7.75, z + 0.19 * sign);
    panel.rotation.y = i * P;
    g.add(panel);
    p.add(black, -8.2 * sign, 7.75, z + 0.13 * sign, 7.04, 1.86, 0.095);
    for (const h of [6.81, 8.69]) p.add(metal, -8.2 * sign, h, z + 0.18 * sign, 7.08, 0.038, 0.04);
    // Ticket machines along the hall wall
    for (let j = 0; j < 3; j++) {
      const u = (8 + j * 1.28) * sign;
      p.add(metal, u, 7.05, z + sign * 0.53, 1.25, 2.1, 0.9);
      p.add(black, u, 7.42, z + sign * 0.99, 1.1, 1.13, 0.06);
      p.add(wall, u, 7.51, z + sign * 1.03, 0.69, 0.48, 0.015);
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 4; col++)
          p.add(
            row === 0 ? green : metal,
            u + col * 0.144 - 0.217,
            7.38 + row * 0.122,
            z + sign * 1.042,
            0.126,
            0.091,
            0.01,
          );
      p.add(metal, u + 0.32, 7.074, z + sign * 1.035, 0.224, 0.084, 0.028);
      p.add(green, u - 0.25, 7.084, z + sign * 1.03, 0.268, 0.016, 0.016);
      p.add(black, u, 6.71, z + sign * 0.99, 0.72, 0.21, 0.04);
    }
    board(g, '自动售票   Tickets', line.color, 9.28 * sign, 8.39, z + sign * 1.01, i * P, 3.81);
  }
  for (const x of [-8, 8]) {
    p.add(amber, x, 6.004, 32, 0.22, 0.009, 15);
    for (const z of [27, 37]) {
      p.add(wall, x, 7.94, z, 1.08, 3.88, 1.08);
      for (const h of [6.12, 8.24, 9.45]) p.add(metal, x, h, z, 1.11, h === 6.12 ? 0.24 : 0.04, 1.11);
    }
    const light = new T.PointLight(0xfff7ed, 42, 13);
    light.position.set(x, 9.36, 32);
    g.add(light);
  }
  for (const k of [-1, 1]) {
    const line = lines[k === 1 ? 0 : 1] ?? (hub ? hubLine : undefined);
    board(
      g,
      line ? '↑  ' + line.id + ' 号线    ' + line.ends.join(' / ') : station,
      line?.color ?? '#d49b25',
      0,
      8.89,
      32 + k * 0.07,
      k === 1 ? 0 : P,
      5.6,
    );
  }
  p.add(black, 0, 8.89, 32, 5.62, 0.52, 0.12);
  for (const x of [-2, 2]) p.add(metal, x, 9.5, 32, 0.043, 0.77, 0.043);
  p.finish(g);
  return g;
}
