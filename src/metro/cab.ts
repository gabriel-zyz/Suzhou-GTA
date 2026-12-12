import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Continuous curved shell. Windshield, seals and livery use the same surface, offset in metres.
function surface(n: number, m: number, at: (u: number, v: number) => number[]) {
  const positions: number[] = [],
    indices: number[] = [];
  for (let y = 0; y <= m; y++)
    for (let x = 0; x <= n; x++) {
      positions.push(...at(x / n, y / m));
      if (x < n && y < m) {
        const a = y * (n + 1) + x;
        indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
const rubber = new T.MeshStandardMaterial({ color: 0x101214, roughness: 0.59, side: T.DoubleSide });
const windshield = new T.MeshPhysicalMaterial({
  color: 0x142330,
  roughness: 0.13,
  metalness: 0.5,
  clearcoat: 0.95,
  side: T.DoubleSide,
});
const rim = new T.MeshStandardMaterial({ color: 0x92999f, metalness: 0.82, roughness: 0.22 });
const lamp = new T.MeshBasicMaterial({ color: new T.Color(8.1, 8.4, 8.75) });
const marker = new T.MeshBasicMaterial({ color: new T.Color(3.5, 0.024, 0.01) });
const bevel = new RoundedBoxGeometry(1, 1, 1, 3, 0.2);
const lens = new T.SphereGeometry(1, 18, 12);

export function cab(accent: T.Material, white: T.Material, head: boolean, line: number) {
  const group = new T.Group();
  function part(geo: T.BufferGeometry, mat: T.Material) {
    const item = new T.Mesh(geo, mat);
    group.add(item);
    return item;
  }
  const rounded = line === 5;
  const widthPower = line === 1 ? 0.58 : line === 4 ? 0.52 : line === 6 ? 0.45 : 1;
  const shape = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), widthPower);
  const point = (a: number, y: number, offset = 0) => {
    const crown = Math.max(0, y - 1.55),
      roof = Math.max(0, y - 2.09);
    const radius =
      1.44 -
      (rounded ? 0.107 : 0.061) * crown * crown -
      0.73 * roof * roof -
      (line === 1 ? 0.053 * Math.max(0, y - 0.4) : 0);
    return [
      (2.46 -
        (rounded ? 0.117 : 0.067) * (y - 0.68) ** 2 -
        (line === 6 ? 0.14 : 0) * Math.max(0, y - 0.34) -
        0.52 * roof * roof +
        offset) *
        shape(Math.cos(a)),
      y,
      (radius + offset) * shape(Math.sin(a)),
    ];
  };
  part(
    surface(64, 35, (u, v) => point((u - 0.5) * Math.PI, 2.97 * v - 0.445)),
    white,
  );
  for (const [outer, mat] of [
    [true, rubber],
    [false, windshield],
  ] as const) {
    part(
      surface(44, 22, (u, v) => {
        const a = (u - 0.5) * (rounded ? 1.93 : 1.81),
          h = Math.abs(a);
        const y = rounded
          ? 0.831 + 0.18 * h * h + 0.14 * h ** 14 + v * (1.568 - 0.21 * h * h - 0.31 * h ** 14)
          : 0.31 + 0.21 * h * h + v * (2.08 - 0.28 * h * h);
        return point(a * (outer ? 1 : 0.968), y + (outer ? 0 : 0.051 * (1 - 2 * v)), outer ? 0.014 : 0.025);
      }),
      mat,
    );
  }
  if (!rounded) {
    for (const k of [-1, 1]) {
      part(
        surface(14, 30, (u, v) => point(k * (0.92 + u * 0.59), 0.35 + v * 2.04, 0.018)),
        line === 6 ? rubber : accent,
      );
      for (let j = 0; j < 3; j++) {
        const louvre = part(bevel, rubber);
        louvre.position.set(...(point(k * 0.365, 0.06 + j * 0.051, 0.05) as [number, number, number]));
        louvre.rotation.y = -k * 0.27;
        louvre.scale.set(0.048, 0.027, 0.36);
      }
    }
    if (line !== 6) {
      part(
        surface(6, 12, (u, v) => point((u - 0.5) * 0.005, 0.83 + v * 1.4, 0.05)),
        rubber,
      );
    }
    part(
      surface(40, 5, (u, v) => point((u - 0.5) * 1.64, 0.34 + v * 0.48, 0.053)),
      rubber,
    );
  }
  for (const [mat, thickness, off] of [
    [rubber, 0.144, 0.018],
    [accent, 0.071, 0.028],
  ] as const) {
    part(
      surface(84, 3, (u, v) => {
        const a = (u - 0.5) * Math.PI;
        const y = rounded ? 0.071 + 0.203 * a * a + 0.281 * a ** 4 : 0.24 + 0.18 * a * a;
        return point(a, y + (v - 0.5) * thickness * (line === 4 ? 1.93 : 1), off + 0.027);
      }),
      mat,
    );
  }
  for (const k of [-1, 1]) {
    const lightAngle = k * (rounded ? 0.906 : 0.61);
    if (!rounded) {
      const box = part(bevel, rim);
      box.position.set(...(point(lightAngle, 0.53, 0.097) as [number, number, number]));
      box.scale.set(0.117, 0.177, 0.363);
      box.rotation.y = -k * 0.65;
      const strip = part(bevel, head ? lamp : marker);
      strip.position.set(...(point(lightAngle, 0.53, 0.161) as [number, number, number]));
      strip.scale.set(0.067, 0.078, 0.302);
      strip.rotation.y = -k * 0.65;
    } else {
      const frame = part(lens, rubber);
      frame.position.set(...(point(lightAngle, 0.813, 0.025) as [number, number, number]));
      frame.scale.set(0.079, 0.376, 0.163);
      frame.rotation.set(k * 0.43, -k * 1.13, 0, 'YXZ');
      for (const y of [0.734, 0.899]) {
        const center = point(lightAngle + (y - 0.8) * 0.29 * k, y, 0.142);
        for (const [mat, size] of [
          [rim, 0.085],
          [head ? lamp : marker, 0.062],
        ] as const) {
          const bulb = part(lens, mat);
          bulb.position.set(center[0] + (0.09 - size), y, center[2]);
          bulb.scale.set(0.049, size, size);
          bulb.rotation.y = -k * 1.06;
        }
      }
    }
    for (const [ax, bx, az, bz, dy] of [
      [0.82, 1.6, 0.47, 0.65, 0],
      [1.07, 2.07, 0.55, 0.69, 0.019],
    ]) {
      const path = new T.LineCurve3(
        new T.Vector3(...(point(az * k, ax, 0.055 + dy) as [number, number, number])),
        new T.Vector3(...(point(bz * k, bx, 0.055 + dy) as [number, number, number])),
      );
      part(new T.TubeGeometry(path, 2, 0.014, 7), rubber);
    }
  }
  // A destination matrix follows the rake of the windshield.
  const screen = document.createElement('canvas');
  screen.width = 512;
  screen.height = 80;
  const paint = screen.getContext('2d')!;
  const pixels = new T.CanvasTexture(screen);
  pixels.colorSpace = T.SRGBColorSpace;
  const led = part(
    new T.PlaneGeometry(1.12, 0.179),
    new T.MeshBasicMaterial({ map: pixels, color: new T.Color(2.8, 2.4, 2.1) }),
  );
  led.position.set(...(point(0, 2.196, 0.084) as [number, number, number]));
  led.rotation.set(0, Math.PI / 2, 0);
  led.rotateX(-0.34);
  let last = '';
  function destination(name: string) {
    if (name === last) return;
    last = name;
    paint.fillStyle = '#0c0f11';
    paint.fillRect(0, 0, 512, 80);
    paint.fillStyle = '#ff3a1e';
    paint.font = 'bold 61px sans-serif';
    paint.textAlign = 'center';
    paint.fillText('开往 ' + name, 256, 61, 488);
    paint.fillStyle = 'rgba(0,0,0,.54)';
    for (let x = 0; x < 512; x += 4) paint.fillRect(x, 0, 1, 80);
    for (let y = 0; y < 80; y += 4) paint.fillRect(0, y, 512, 1);
    pixels.needsUpdate = true;
  }
  const roof = part(bevel, white);
  roof.position.set(0.76, 2.47, 0);
  roof.scale.set(1.82, 0.23, 2.39);
  const coupler = part(bevel, rubber);
  coupler.scale.set(0.61, 0.216, 0.38);
  coupler.position.set(2.41, -0.31, 0);
  const panel = part(bevel, rubber);
  panel.position.set(0.01, 1.1, 0);
  panel.scale.set(0.07, 2.65, 2.84);
  return { group, line, destination };
}
