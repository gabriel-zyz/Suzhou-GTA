import * as T from 'three';

// Car body sections are described in metres on the positive Z side of the car.
function sweep(points: number[][], width: number) {
  const profile = new T.Shape(points.map(([z, y]) => new T.Vector2(-z, y)));
  const mesh = new T.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2)
    .rotateY(Math.PI / 2);
  // Average normals along a formed metal bend without softening the square edges.
  const p = mesh.attributes.position,
    n = mesh.attributes.normal;
  const shared = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].join(',');
    if (!shared.has(key)) shared.set(key, []);
    shared.get(key)!.push(i);
  }
  for (const ids of shared.values()) {
    const normals = ids.map((i) => new T.Vector3().fromBufferAttribute(n, i));
    ids.forEach((idx, i) => {
      const average = new T.Vector3();
      for (const v of normals) if (v.dot(normals[i]) > 0.56) average.add(v);
      average.normalize();
      n.setXYZ(idx, average.x, average.y, average.z);
    });
  }
  return mesh;
}

function pipe(points: number[][], r: number, steps = 12) {
  const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)));
  return new T.TubeGeometry(curve, steps, r, 7, false);
}

function pair(g: T.BufferGeometry) {
  return [g.clone().rotateY(Math.PI), g];
}

function frame(width: number, height: number, r: number, thick: number) {
  const path = (a: T.Path, pad: number) => {
    const x = width / 2 - pad,
      y = height / 2 - pad,
      d = r - pad;
    a.moveTo(-x + d, -y);
    a.lineTo(x - d, -y);
    a.quadraticCurveTo(x, -y, x, -y + d);
    a.lineTo(x, y - d);
    a.quadraticCurveTo(x, y, x - d, y);
    a.lineTo(-x + d, y);
    a.quadraticCurveTo(-x, y, -x, y - d);
    a.lineTo(-x, -y + d);
    a.quadraticCurveTo(-x, -y, -x + d, -y);
  };
  const shape = new T.Shape(),
    hole = new T.Path();
  path(shape, 0);
  path(hole, thick);
  shape.holes.push(hole);
  return new T.ExtrudeGeometry(shape, {
    depth: 0.027,
    // A 4 mm bevel and centimetre corners read the same with few segments (B256).
    curveSegments: 3,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 1,
  }).translate(0, 0, -0.0135);
}

export const section = {
  seat: pair(
    sweep(
      [
        [0.845, 0.39],
        [0.837, 0.41],
        [0.844, 0.433],
        [0.87, 0.45],
        [0.96, 0.454],
        [1.12, 0.433],
        [1.18, 0.434],
        [1.21, 0.447],
        [1.23, 0.473],
        [1.25, 0.52],
        [1.26, 0.645],
        [1.29, 0.717],
        [1.36, 0.717],
        [1.36, 0.36],
        [0.88, 0.36],
      ],
      3.09,
    ),
  ),
  insert: pair(
    sweep(
      [
        [1.29, 0.718],
        [1.305, 0.795],
        [1.317, 0.818],
        [1.345, 0.823],
        [1.36, 0.816],
        [1.36, 0.718],
      ],
      3.09,
    ),
  ),
  cove: pair(
    sweep(
      [
        [0.74, 2.38],
        [0.94, 2.32],
        [1.16, 2.224],
        [1.22, 2.15],
        [1.255, 2.07],
        [1.38, 2.02],
        [1.45, 2.43],
        [0.75, 2.51],
      ],
      4.995,
    ),
  ),
  rail: pair(
    pipe(
      [
        [0, 0.04, 0.823],
        [0, 0.7, 0.823],
        [0, 1.13, 0.821],
        [0, 1.51, 0.8],
        [0, 1.77, 0.739],
        [0, 1.976, 0.589],
        [0, 2.19, 0.407],
        [0, 2.34, 0.37],
      ],
      0.017,
    ),
  ),
  guard: pair(
    pipe(
      [
        [0, 0.733, 1.356],
        [0, 0.744, 1.12],
        [0, 0.679, 0.914],
        [0, 0.596, 0.83],
      ],
      0.018,
    ),
  ),
  grab: pipe(
    [
      [-0.04, 1.936, 0],
      [-0.086, 1.888, 0],
      [-0.097, 1.794, 0],
      [-0.076, 1.758, 0],
      [0, 1.75, 0],
      [0.076, 1.758, 0],
      [0.097, 1.794, 0],
      [0.086, 1.888, 0],
      [0.04, 1.936, 0],
    ],
    0.012,
  ),
  side: frame(2.35, 1.026, 0.146, 0.055),
  door: frame(0.553, 0.856, 0.095, 0.035),
  longitudinal: new T.CylinderGeometry(0.017, 0.017, 5, 16).rotateZ(Math.PI / 2),
  cross: new T.CylinderGeometry(0.015, 0.015, 1.18, 16).rotateX(Math.PI / 2),
};
