import * as THREE from 'three';
import { BuildingStyle, type WorldData } from './types';
import type { Terrain } from './terrain';

// Details that make the landmarks read as themselves: Taihu rocks (太湖石)
// heaped round the garden ponds, densest in 狮子林, famous for its rockery;
// and at Suzhou Museum the rock-slice landscape (片石假山) standing against a
// white wall across the courtyard pond, like ink mountains on paper, with a
// small glass-roofed pavilion by the water.

const ROCK_VARIANTS = 4;

/** A lumpy, holed-looking rock about 1 m across, its base at y = 0. */
function rockGeometry(seed: number): THREE.BufferGeometry {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  // Push vertices in and out, stretched upward like the tall Taihu stones.
  const bumps = Array.from({ length: 6 }, () => [new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), 0.15 + rnd() * 0.3] as const);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const dir = v.clone().normalize();
    let k = 1;
    for (const [b, a] of bumps) k -= Math.max(0, dir.dot(b)) ** 6 * a;
    v.multiplyScalar(k);
    v.y = (v.y + 0.5) * (1.1 + rnd() * 0.15);
    v.x *= 0.85;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    // Pale grey stone, darker in the hollows.
    const shade = 0.62 + rnd() * 0.25;
    for (let k = 0; k < 3; k++) colors.set([shade, shade * 1.01, shade * 1.03], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const centroidOf = (p: number[]): [number, number] => {
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
  return [(x * 2) / p.length, (y * 2) / p.length];
};

function inRing(x: number, y: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function buildLandmarks(world: WorldData, terrain: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const nameOf = (n?: number) => (n != null && n >= 0 ? world.names[n] ?? '' : '');
  // Buildings by coarse cell, to keep rocks out of halls.
  const cells = new Map<string, number[][]>();
  for (const b of world.buildings) {
    const [cx, cy] = centroidOf(b.p);
    const k = `${Math.floor(cx / 50)},${Math.floor(cy / 50)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(b.p);
  }
  const inBuilding = (x: number, y: number, pad: number) => {
    for (let cx = Math.floor((x - 30) / 50); cx <= Math.floor((x + 30) / 50); cx++) {
      for (let cy = Math.floor((y - 30) / 50); cy <= Math.floor((y + 30) / 50); cy++) {
        for (const p of cells.get(`${cx},${cy}`) ?? []) {
          if (inRing(x, y, p) || inRing(x + pad, y, p) || inRing(x - pad, y, p) || inRing(x, y + pad, p) || inRing(x, y - pad, p)) return true;
        }
      }
    }
    return false;
  };

  // ----- Taihu rocks round the garden ponds -----
  const gardens = world.green.filter((g) => g.k === 1 && g.n != null);
  const rocks: { x: number; y: number; s: number; h: number; r: number; v: number }[] = [];
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const g of gardens) {
    const lion = nameOf(g.n) === '狮子林';
    for (const w of world.water.polys) {
      const [wx, wy] = centroidOf(w.p);
      if (!inRing(wx, wy, g.p)) continue;
      const p = w.p, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        const step = lion ? 1.6 : 3.2;
        for (let t = rnd() * step; t < len; t += step) {
          if (rnd() > (lion ? 0.9 : 0.55)) continue;
          // Just outside the water's edge: outward is right of a CCW ring's edge.
          const ux = (bx - ax) / len, uy = (by - ay) / len;
          const off = 0.6 + rnd() * (lion ? 3.5 : 1.4);
          let x = ax + ux * t + uy * off, y = ay + uy * t - ux * off;
          if (terrain.inWater(x, y)) { x = ax + ux * t - uy * off; y = ay + uy * t + ux * off; }
          if (terrain.inWater(x, y) || !inRing(x, y, g.p) || inBuilding(x, y, 0.8)) continue;
          const big = rnd();
          const s = lion ? 1.1 + big * 1.6 : 0.6 + big * 1.1;
          rocks.push({ x, y, s, h: s * (lion ? 0.9 + rnd() * 0.8 : 0.7 + rnd() * 0.5), r: rnd() * Math.PI * 2, v: Math.floor(rnd() * ROCK_VARIANTS) });
        }
      }
    }
  }
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, color: '#d4d2cb' });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let v = 0; v < ROCK_VARIANTS; v++) {
    const list = rocks.filter((r) => r.v === v);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(rockGeometry(v + 3), rockMat, list.length);
    list.forEach((r, i) => {
      m.compose(pos.set(r.x, terrain.heightAt(r.x, r.y, 0) - 0.1, -r.y), q.setFromAxisAngle(up, r.r), sc.set(r.s, r.h, r.s * (0.7 + (i % 5) * 0.1)));
      mesh.setMatrixAt(i, m);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // ----- Suzhou Museum: the rock-slice landscape across the courtyard pond -----
  const museum = world.buildings.filter((b) => b.s === BuildingStyle.Museum);
  if (museum.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of museum) for (let i = 0; i < b.p.length; i += 2) {
      x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]);
    }
    // The biggest pool inside the compound.
    let pond: number[] | null = null, area = 0;
    for (const w of world.water.polys) {
      const [cx, cy] = centroidOf(w.p);
      if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue;
      let a = 0;
      for (let i = 0, j = w.p.length - 2; i < w.p.length; j = i, i += 2) a += w.p[j] * w.p[i + 1] - w.p[i] * w.p[j + 1];
      if (Math.abs(a / 2) > area) { area = Math.abs(a / 2); pond = w.p; }
    }
    if (pond) group.add(rockSlices(pond, terrain));
  }
  console.info(`[landmarks] ${rocks.length} garden rocks${museum.length ? ', museum rock-slice landscape' : ''}`);
  return group;
}

/**
 * 片石假山: layers of flat grey stone slices cut to mountain silhouettes,
 * darker toward the front, in front of a long white wall along the pond's
 * north shore; and a small square pavilion with a glass roof on the west.
 */
function rockSlices(pond: number[], terrain: Terrain): THREE.Group {
  const g = new THREE.Group();
  let x0 = Infinity, x1 = -Infinity, yTop = -Infinity, yBot = Infinity;
  for (let i = 0; i < pond.length; i += 2) {
    x0 = Math.min(x0, pond[i]); x1 = Math.max(x1, pond[i]);
    yTop = Math.max(yTop, pond[i + 1]); yBot = Math.min(yBot, pond[i + 1]);
  }
  const width = x1 - x0;
  const back = yTop + 2.2;
  const z0 = terrain.heightAt((x0 + x1) / 2, back, 0);
  const shape = (w: number, h: number, seed: number) => {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts: THREE.Vector2[] = [new THREE.Vector2(-w / 2, 0)];
    const n = 9;
    for (let i = 1; i < n; i++) {
      const t = i / n, x = -w / 2 + w * t;
      // Two or three peaks, steep like brushwork mountains.
      const ridge = Math.sin(t * Math.PI) ** 0.7 * (0.55 + 0.45 * Math.abs(Math.sin(t * 7 + seed)));
      pts.push(new THREE.Vector2(x, h * ridge * (0.75 + rnd() * 0.25)));
    }
    pts.push(new THREE.Vector2(w / 2, 0));
    return new THREE.Shape(pts);
  };
  const layers = [
    { off: 0.0, color: '#8a8d90', scale: 1.0 },
    { off: 0.8, color: '#5f6266', scale: 0.8 },
    { off: 1.5, color: '#3a3d41', scale: 0.6 },
  ];
  const span = Math.max(8, width * 0.85);
  layers.forEach((L, li) => {
    const count = 3 + li;
    for (let k = 0; k < count; k++) {
      const w = (span / count) * (1.2 + (k % 2) * 0.3);
      const h = (2.6 + ((k * 37 + li * 11) % 7) * 0.35) * L.scale + 0.6;
      const geo = new THREE.ExtrudeGeometry(shape(w, h, 17 + k * 31 + li * 7), { depth: 0.22, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: L.color, roughness: 0.9 }));
      const x = (x0 + x1) / 2 - span / 2 + ((k + 0.5) * span) / count + (li % 2 ? span / count / 3 : 0);
      mesh.position.set(x, z0, -(back - L.off));
      mesh.castShadow = true;
      g.add(mesh);
    }
  });
  // The white wall behind, with a dark coping.
  const wallLen = span + 6;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 4.6, 0.35), new THREE.MeshStandardMaterial({ color: '#f2f1ec', roughness: 0.95 }));
  wall.position.set((x0 + x1) / 2, z0 + 2.3, -(back + 0.6));
  wall.castShadow = wall.receiveShadow = true;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(wallLen + 0.2, 0.3, 0.6), new THREE.MeshStandardMaterial({ color: '#4a4e54', roughness: 0.8 }));
  cap.position.set((x0 + x1) / 2, z0 + 4.7, -(back + 0.6));
  g.add(wall, cap);
  // A square pavilion at the west end of the pond: dark frame, glass pyramid.
  const px = x0 - 1.5, py = (yTop + yBot) / 2;
  if (!terrain.inWater(px, py)) {
    const frame = new THREE.MeshStandardMaterial({ color: '#4a4e54', roughness: 0.6 });
    for (const [dx, dy] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3, 0.18), frame);
      col.position.set(px + dx, z0 + 1.5, -(py + dy));
      g.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.7, 1.6, 4, 1), new THREE.MeshStandardMaterial({ color: '#a6bcc7', roughness: 0.2, metalness: 0.3 }));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(px, z0 + 3.8, -py);
    const eave = new THREE.Mesh(new THREE.BoxGeometry(4, 0.25, 4), frame);
    eave.position.set(px, z0 + 3.05, -py);
    g.add(roof, eave);
  }
  return g;
}
