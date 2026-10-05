import * as THREE from 'three';
import type { WorldData } from './types';

// Beyond the old town: the towers of Suzhou Industrial Park round Jinji Lake
// (金鸡湖) with the Gate to the East (东方之门) and Suzhou IFS (苏州国际金融
// 中心), Tiger Hill (虎丘) and its leaning pagoda to the north-west, and a
// band of high-rise estates all round, as the skyline seen from the streets.
// The landmarks stand at their real coordinates; the estates are generated,
// like the infill houses, since the map data stops at the moat. All of it
// is far past the city fog, so it fades with its own, lighter haze.

/**
 * Local metres (x east, y north) of a lat/lon, projected as scripts/build-world.mjs
 * does. On a shrunken map the surroundings shrink with it.
 */
function projector(world: WorldData): (lat: number, lon: number) => [number, number] {
  const { lat: lat0, lon: lon0 } = world.meta.origin;
  const phi = (lat0 * Math.PI) / 180;
  const k = world.meta.scale ?? 1;
  const mLat = (111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi)) * k;
  const mLon = (111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi)) * k;
  return (lat, lon) => [(lon - lon0) * mLon, (lat - lat0) * mLat];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lakes (centre lat, lon and half extents in degrees) where no tower stands. */
const LAKES = [
  { lat: 31.305, lon: 120.695, dLat: 0.02, dLon: 0.017 }, // 金鸡湖
  { lat: 31.268, lon: 120.737, dLat: 0.012, dLon: 0.012 }, // 独墅湖
];

/** Adds distance haze (and, for the generic towers, a grid of windows in box-local metres) to a standard material. */
function skylineMaterial(haze: THREE.Color, windows: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: !windows, roughness: 0.75, metalness: 0.05, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHaze = { value: haze };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSkyWorld;
        ${windows ? 'attribute vec3 aSize;\nvarying vec3 vLocal;\nvarying vec3 vLocalN;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 skyWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          skyWorld = instanceMatrix * skyWorld;
        #endif
        vSkyWorld = (modelMatrix * skyWorld).xyz;
        ${windows ? 'vLocal = (position + vec3(0.0, 0.5, 0.0)) * aSize;\nvLocalN = normal;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uHaze;
        varying vec3 vSkyWorld;
        ${windows ? 'varying vec3 vLocal;\nvarying vec3 vLocalN;' : ''}`,
      )
      .replace(
        '#include <color_fragment>',
        windows
          ? `#include <color_fragment>
        if (abs(vLocalN.y) < 0.5) {
          // Storeys every 3 m, bays every 3.4 m; the top storey and the ground floor stay plain.
          float u = abs(vLocalN.x) > 0.5 ? vLocal.z : vLocal.x;
          vec2 cell = fract(vec2(u / 3.4, vLocal.y / 3.0));
          float glass = step(0.2, cell.x) * step(cell.x, 0.8) * step(0.3, cell.y) * step(cell.y, 0.85);
          glass *= step(4.0, vLocal.y) * step(vLocal.y, vSkyTop() - 3.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.26, 0.31), glass * 0.75);
        } else {
          diffuseColor.rgb *= 0.8;
        }`
          : '#include <color_fragment>',
      )
      .replace(
        '#include <opaque_fragment>',
        `float skyDist = length(vSkyWorld - cameraPosition);
        // Distance haze, thickened near the ground so the bases melt into the fogged plain.
        float skyHaze = max(1.0 - exp(-skyDist / 6500.0), 0.9 * (1.0 - smoothstep(0.0, 50.0, vSkyWorld.y)) * smoothstep(1500.0, 3500.0, skyDist));
        outgoingLight = mix(outgoingLight, uHaze, skyHaze);
        #include <opaque_fragment>`,
      );
    if (windows) {
      shader.vertexShader = shader.vertexShader.replace('varying vec3 vLocalN;', 'varying vec3 vLocalN;\nvarying float vTop;').replace('vLocalN = normal;', 'vLocalN = normal;\nvTop = aSize.y;');
      shader.fragmentShader = shader.fragmentShader.replace('varying vec3 vLocalN;', 'varying vec3 vLocalN;\nvarying float vTop;\nfloat vSkyTop() { return vTop; }');
    }
  };
  return material;
}

/** Paints a geometry one colour (as vertex colours). */
function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const geometry = g.index ? g.toNonIndexed() : g;
  geometry.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * The Gate to the East (东方之门, 301.8 m), as 百度全景 shows it (2016–2022, from 苏州大道西 down
 * its axis and from 星港街 side-on; docs/ISSUES.md B6): two towers joined from about 236 m up over
 * a tall arch. Face-on it is a flat-topped block 160 m wide with straight, upright sides, the arch
 * 64 m wide at the ground and rounding to a point; side-on it is a slab about 55 m thick that
 * narrows from some 120 m up to a rounded tip, like a pen nib. The arch runs through it some 10°
 * north of east (its footprint on OpenStreetMap), down the axis of the lakeside business district.
 * Glass all over, the arch's soffit darker; storey bands every 12 m as a shade in the colour.
 */
function gateToTheEast(): THREE.BufferGeometry {
  const H = 301.8, W = 80, APEX = 236, ARCH = 32, T = 27.5, TAPER = 120;
  // Half-width of the arch at height h (0 above its apex), and half the thickness.
  const arch = (h: number) => (h >= APEX ? 0 : ARCH * Math.sqrt(1 - (h / APEX) ** 1.6));
  const thick = (h: number) => (h <= TAPER ? T : Math.max(3, T * Math.sqrt(1 - ((h - TAPER) / (H - TAPER + 6)) ** 2)));
  // Heights of the rows: closer together where the arch closes and where the slab rounds off.
  const rows: number[] = [];
  for (let h = 0; h < APEX - 30; h += 12) rows.push(h);
  for (let h = APEX - 30; h < APEX; h += 4) rows.push(h);
  for (let h = APEX; h < H; h += 6) rows.push(h);
  rows.push(H);
  const glass = new THREE.Color('#b9c6cf'), soffit = new THREE.Color('#7d8c98'), band = new THREE.Color('#a9b7c1');
  const pos: number[] = [], col: number[] = [];
  // Local frame: x through the arch (east), y up, z = −north (scene axes); v is the map north offset.
  const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color, out: number[]) => {
    // Wind each quad to face `out`.
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), new THREE.Vector3(...c).sub(new THREE.Vector3(...a)));
    const tri = n.dot(new THREE.Vector3(...out)) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of tri) { pos.push(...p); col.push(color.r, color.g, color.b); }
  };
  const P = (u: number, h: number, v: number) => [u, h, -v];
  for (let i = 0; i + 1 < rows.length; i++) {
    const h0 = rows[i], h1 = rows[i + 1];
    const t0 = thick(h0), t1 = thick(h1), a0 = arch(h0), a1 = arch(h1);
    // Every other storey band a shade darker, so the face reads as stacked glass.
    const face = Math.floor(h0 / 12) % 2 ? band : glass;
    for (const side of [1, -1]) {
      // East and west faces of this leg (or of the bridge above the arch), in four columns.
      for (let k = 0; k < 4; k++) {
        const v00 = side * (a0 + ((W - a0) * k) / 4), v01 = side * (a0 + ((W - a0) * (k + 1)) / 4);
        const v10 = side * (a1 + ((W - a1) * k) / 4), v11 = side * (a1 + ((W - a1) * (k + 1)) / 4);
        for (const u of [1, -1]) quad(P(u * t0, h0, v00), P(u * t0, h0, v01), P(u * t1, h1, v11), P(u * t1, h1, v10), face, [u, 0, 0]);
      }
      // The outer side wall.
      quad(P(-t0, h0, side * W), P(t0, h0, side * W), P(t1, h1, side * W), P(-t1, h1, side * W), face, [0, 0, -side]);
      // The arch's inner face (its soffit near the top).
      if (h0 < APEX) quad(P(-t0, h0, side * a0), P(t0, h0, side * a0), P(t1, h1, side * a1), P(-t1, h1, side * a1), soffit, [0, a0 - a1 > 4 * (h1 - h0) ? -1 : 0, side]);
    }
  }
  // The thin ridge along the top.
  const tt = thick(H);
  quad(P(-tt, H, -W), P(tt, H, -W), P(tt, H, W), P(-tt, H, W), glass, [0, 1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Turned so the arch runs 10° north of east.
  g.rotateY(0.17);
  return g;
}

/** Suzhou IFS (苏州国际金融中心, 450 m): a tapering tower with a stepped crown. */
function suzhouIfs(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(21, 41, 420, 4, 1).rotateY(Math.PI / 4).translate(0, 210, 0);
  const crown = new THREE.CylinderGeometry(12, 21, 30, 4, 1).rotateY(Math.PI / 4).translate(0, 435, 0);
  return merge([paint(body, '#9fb3c2'), paint(crown, '#c9d4db')]);
}

/** Tiger Hill (虎丘): a wooded hill with the leaning brick Yunyan Pagoda (云岩寺塔, 47 m) on top. */
function tigerHill(): THREE.BufferGeometry {
  const hill = new THREE.SphereGeometry(170, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.2, 0.85);
  const parts = [paint(hill, '#55704a')];
  const tiers = 7, base = 31, height = 47, r0 = 7.5;
  for (let i = 0; i < tiers; i++) {
    const r = r0 * (1 - (0.3 * i) / tiers);
    const h = height / tiers;
    parts.push(paint(new THREE.CylinderGeometry(r * 0.94, r, h * 0.78, 8).translate(0, base + i * h + h * 0.39, 0), '#8c6d4f'));
    parts.push(paint(new THREE.CylinderGeometry(r * 0.9, r * 1.18, h * 0.22, 8).translate(0, base + i * h + h * 0.89, 0), '#5d4a39'));
  }
  // It leans some 3° (the top is over 2 m off true).
  const pagoda = merge(parts.slice(1));
  pagoda.translate(0, -base, 0).rotateZ(-0.05).rotateX(0.02).translate(0, base, 0);
  return merge([parts[0], pagoda]);
}

export function buildSkyline(world: WorldData, haze: THREE.Color): THREE.Group {
  const group = new THREE.Group();
  group.name = 'skyline';
  const project = projector(world);
  const { minX, minY, maxX, maxY } = world.bounds;
  const k = world.meta.scale ?? 1;
  const outside = (x: number, y: number, margin: number) => x < minX - margin || x > maxX + margin || y < minY - margin || y > maxY + margin;
  const lat0 = world.meta.origin.lat, lon0 = world.meta.origin.lon;
  const [kx] = project(lat0, lon0 + 1), [, ky] = project(lat0 + 1, lon0);
  const inLake = (x: number, y: number, pad: number) =>
    LAKES.some((l) => {
      const [cx, cy] = project(l.lat, l.lon);
      return ((x - cx) / (l.dLon * kx + pad)) ** 2 + ((y - cy) / (l.dLat * ky + pad)) ** 2 < 1;
    });

  // ----- landmarks at their real coordinates -----
  const landmarks = skylineMaterial(haze, false);
  const place = (geometry: THREE.BufferGeometry, lat: number, lon: number, name: string) => {
    const [x, y] = project(lat, lon);
    const mesh = new THREE.Mesh(geometry, landmarks);
    mesh.position.set(x, 0, -y);
    mesh.name = name;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return [x, y];
  };
  const gate = place(gateToTheEast(), 31.31889, 120.67472, '东方之门');
  const ifs = place(suzhouIfs(), 31.3241, 120.7128, '苏州国际金融中心');
  place(tigerHill(), 31.3381, 120.576, '虎丘');

  // ----- generated towers -----
  const rand = mulberry32(20240917);
  const towers: { x: number; y: number; w: number; d: number; h: number; ang: number; color: THREE.Color }[] = [];
  const palette = ['#e9e4d8', '#dcd8cf', '#f1ede4', '#c9ccd0', '#d8cdbd', '#b7c4cf', '#e2d6c4'].map((c) => new THREE.Color(c));
  // Keep the view from the old town to the Gate's arch open: no towers in a wedge west of it.
  const gateView = (x: number, y: number) => {
    const dx = x - gate[0], dy = y - gate[1];
    const toTown = Math.atan2(-gate[1], -gate[0]);
    const off = Math.atan2(Math.sin(Math.atan2(dy, dx) - toTown), Math.cos(Math.atan2(dy, dx) - toTown));
    return Math.abs(off) < 0.3 && Math.hypot(dx, dy) < 3500 * k;
  };
  const free = (x: number, y: number, r: number) =>
    outside(x, y, 250 + r) && !inLake(x, y, r + 40) && !gateView(x, y) && towers.every((t) => Math.hypot(t.x - x, t.y - y) > r + Math.max(t.w, t.d) / 2 + 6);
  const add = (x: number, y: number, w: number, d: number, h: number, ang: number) => {
    if (!free(x, y, Math.max(w, d) / 2)) return;
    towers.push({ x, y, w, d, h, ang, color: palette[Math.floor(rand() * palette.length)] });
  };
  // The business districts on both shores of Jinji Lake.
  for (const [cx, cy, n, lo, hi, spread] of [[gate[0] - 350 * k, gate[1] - 150 * k, 34, 90, 230, 650 * k], [ifs[0] + 250 * k, ifs[1] - 400 * k, 26, 80, 210, 700 * k]] as const) {
    for (let i = 0; i < n * 3 && i < 400; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread;
      const h = lo + (hi - lo) * rand() ** 1.6;
      const w = 28 + rand() * 22;
      add(cx + Math.cos(a) * r, cy + Math.sin(a) * r, w, w * (0.6 + rand() * 0.5), h, Math.round(rand() * 2) * 0.1);
    }
  }
  // Residential estates (小区) of 18–33 storey slabs all round the old town.
  const reach = 8500 * k;
  for (let e = 0; e < 190; e++) {
    const a = rand() * Math.PI * 2;
    const r = 3000 * k + rand() ** 1.4 * (reach - 3000 * k);
    const cx = Math.cos(a) * r, cy = Math.sin(a) * r;
    if (!outside(cx, cy, 350)) continue;
    const cols = 2 + Math.floor(rand() * 4), rows = 2 + Math.floor(rand() * 3);
    const ang = (rand() - 0.5) * 0.5;
    const h = 55 + rand() * 45;
    const w = 32 + rand() * 20, d = 14 + rand() * 6;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const u = (i - (cols - 1) / 2) * (w + 22), v = (j - (rows - 1) / 2) * (d + 38);
        add(cx + u * Math.cos(ang) - v * Math.sin(ang), cy + u * Math.sin(ang) + v * Math.cos(ang), w, d, h * (0.85 + rand() * 0.3), ang);
      }
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(box, skylineMaterial(haze, true), towers.length);
  const size = new Float32Array(towers.length * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  towers.forEach((t, i) => {
    m.compose(p.set(t.x, t.h / 2, -t.y), q.setFromAxisAngle(up, t.ang), s.set(t.w, t.h, t.d));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, t.color);
    size.set([t.w, t.h, t.d], i * 3);
  });
  box.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
  mesh.computeBoundingSphere();
  mesh.name = 'skyline-towers';
  group.add(mesh);
  console.info(`[skyline] ${towers.length} distant towers, 3 landmarks`);
  return group;
}
