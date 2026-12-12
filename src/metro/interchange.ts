import * as T from 'three';
import { Parts, placard, scan } from './model';
import { arrivalsHall } from '../world/railway';
import { railDoors } from './path';
import { hubLine } from './network';

// B2 shares its level with the east-west island. Both tracks lead outside
// the playable district. Access to the rail doors remains physically closed.
export function railwayInterchange(g: T.Group, stairs: () => T.Group) {
  g.add(arrivalsHall());
  const p = new Parts(),
    pi = Math.PI;
  const dark = new T.MeshStandardMaterial({ color: 0x232a30, metalness: 0.42 });
  const steel = new T.MeshStandardMaterial({ color: 0xb3b7ba, metalness: 0.72, roughness: 0.255 });
  const cladding = new T.MeshStandardMaterial({ color: 0xe9e7e3, roughness: 0.32 });
  const stationRed = new T.MeshStandardMaterial({ color: hubLine.color, roughness: 0.29 });
  const track = new T.MeshStandardMaterial({ color: 0x080a0e });
  const glazing = new T.MeshStandardMaterial({
    color: 0x587482,
    metalness: 0.52,
    roughness: 0.138,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const paint = new T.MeshBasicMaterial({ color: 0xffb923 });
  const lamp = new T.MeshBasicMaterial({ color: new T.Color(2.71, 2.69, 2.57) });
  const stone = scan('granite_tile_03', 0.105, 0.46, 0.79);
  const label = (t: string, color: string, x: number, y: number, z: number, a: number, w = 4, h = 0.49) => {
    const m = placard(t, color, w, h);
    m.position.set(x, y, z);
    m.rotation.y = a;
    m.material.side = T.FrontSide;
    g.add(m);
  };
  for (const { side: k, z, number } of railDoors) {
    const flight = stairs();
    flight.rotation.y = (k * pi) / 2;
    flight.position.set(66 * k, 12, z);
    g.add(flight);
    label('↓  地铁 2 / 4 号线    ' + number + ' 口', '#10b08e', k * 78.12, 20.44, z, (k * pi) / 2, 2.86);
    label('↑  ' + (k > 0 ? '南广场  游船码头' : '北站房  铁路进站'), '#f7bd23', k * 77.93, 20.44, z, (-k * pi) / 2, 2.86);
    p.add(dark, k * 78, 20.44, z, 0.12, 0.51, 3);
  }
  // Neck between the 4 concourse and the island. Its axis is x=-2.
  p.add(stone, -2, 5.92, 44, 3, 0.155, 4);
  p.add(cladding, -2, 9.67, 44, 3, 0.19, 4);
  for (const k of [-1, 1]) {
    p.add(cladding, -2 + 1.5 * k, 7.85, 44, 0.13, 3.8, 4);
    p.add(lamp, -2 + k, 9.54, 44, 0.18, 0.06, 4);
    const width = 26.5 + 2 * k;
    p.add(cladding, -2 + k * (1.5 + width / 2), 8, 42, width, 4, 0.15);
    p.add(dark, -2 + k * (1.5 + width / 2), 8, 46, width, 4, 0.2);
    if (k < 0) p.add(cladding, -28, 8, 50.5, 0.26, 4, 9);
    else p.add(cladding, 28, 8, 50.5, 0.26, 4, 9);
  }
  label('↑  2 号线  站台  Platform', hubLine.color, -2, 8.78, 41.87, pi, 2.94);
  label('↑  4 号线   /   铁路换乘', '#0088bd', -2, 8.78, 46.14, 0, 2.94);
  for (const x of [-8.2, 8.2])
    label('↑  2 号线     骑河  /  桑田岛     ·     乘车未开放', hubLine.color, x, 7.86, 41.89, pi, 7.25, 0.83);
  p.add(dark, 0, 5.81, 50.5, 56, 0.28, 9);
  for (let x = -27.5; x < 28; x++) for (let z = 46.5; z < 55; z++) p.add(stone, x, 5.947, z, 0.998, 0.101, 0.998);
  p.add(dark, 0, 9.95, 50.5, 56, 0.097, 9);
  for (let j = 0; j < 53; j++) p.add(cladding, 0, 9.818, 46.09 + j * 0.17, 56, 0.143, 0.086);
  for (let x = -25.5; x <= 27; x += 7) {
    p.add(cladding, x, 7.9, 50.5, 0.98, 3.82, 0.98);
    p.add(steel, x, 6.15, 50.5, 1.01, 0.3, 1.01);
    p.add(stationRed, x, 8.75, 50.5, 1.005, 0.114, 1.005);
    for (const k of [-1, 1]) {
      label('苏州火车站', hubLine.color, x, 7.87, 50.5 + k * 0.51, k === 1 ? 0 : pi, 0.96, 0.32);
      label(
        '2   苏州火车站   ·   ' + (k > 0 ? '往 骑河' : '往 桑田岛'),
        hubLine.color,
        x,
        8.95,
        50.5 + k * 3.28,
        k > 0 ? pi : 0,
        4.57,
      );
    }
  }
  for (const k of [-1, 1]) {
    const z = 50.5 + k * 4.5;
    const gap = k < 0;
    p.add(stationRed, 0, 9.384, z, 56, 0.128, 0.37);
    for (let j = 0; j < 28; j++) {
      const x = 2 * j - 27;
      p.add(lamp, x, 9.614, 50.5 + k * 2.04, 1.956, 0.048, 0.37);
      if (gap && Math.abs(x + 2) < 2.34) continue;
      p.add(steel, x, 6.19, z, 1.996, 0.38, 0.14);
      p.add(steel, x, 9.02, z, 2, 0.575, 0.14);
      p.add(dark, x, 7.55, z, 1.998, 2.38, 0.14);
      p.add(glazing, x, 7.52, z - 0.09 * k, 1.88, 2.19, 0.037);
      p.add(steel, x + 0.982, 7.6, z - 0.13 * k, 0.06, 2.71, 0.093);
      p.add(stationRed, x, 7.32, z - 0.13 * k, 1.98, 0.095, 0.022);
      p.add(paint, x, 6.004, z - 0.378 * k, 1.99, 0.008, 0.163);
      if (j % 4 === 0) label('2 号线    乘车未开放', hubLine.color, x, 7.65, z - 0.183 * k, k === 1 ? pi : 0, 1.78, 0.275);
    }
    p.add(track, 0, 6.98, z + 1.9 * k, 56, 5, 0.11);
    const wash = new T.PointLight(0xfff8e8, 57, 18);
    wash.position.set(k * 9, 9.32, 50.5);
    g.add(wash);
  }
  p.finish(g);
}
