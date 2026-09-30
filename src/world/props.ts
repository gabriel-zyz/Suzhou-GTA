import * as THREE from 'three';
import type { WorldData } from './types';

const CHUNK_SIZE = 200;

/** Concatenates non-indexed geometries that share position/normal/color attributes. */
function mergeGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) { out.set(a, offset); offset += a.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  return merged;
}

function colored(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Low-poly street tree (香樟-like): trunk plus three canopy blobs. */
function treeGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 2.8, 6).translate(0, 1.4, 0);
  const blobs = [
    new THREE.IcosahedronGeometry(1.9, 0).scale(1.1, 0.85, 1.1).translate(0, 4.2, 0),
    new THREE.IcosahedronGeometry(1.4, 0).translate(0.9, 3.6, 0.4),
    new THREE.IcosahedronGeometry(1.3, 0).translate(-0.8, 3.7, -0.5),
  ];
  return mergeGeometries([colored(trunk, '#5b4a37'), ...blobs.map((b, i) => colored(b, ['#4f6d38', '#5a7a3f', '#46632f'][i]))]);
}

/** Weeping willow (垂柳) for the canal banks: a leaning trunk under curtains of hanging branches. */
function willowGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.1, 0.19, 3.4, 6).translate(0, 1.7, 0).rotateZ(0.12);
  const crown = new THREE.IcosahedronGeometry(1.5, 0).scale(1.3, 0.7, 1.3).translate(0.35, 4.3, 0);
  // Open cones hanging from the crown read as drooping strands.
  const curtains = [
    new THREE.ConeGeometry(2.3, 3.6, 7, 1, true).translate(0.35, 2.9, 0),
    new THREE.ConeGeometry(1.5, 2.8, 5, 1, true).translate(1.3, 2.9, 0.6),
    new THREE.ConeGeometry(1.4, 2.6, 5, 1, true).translate(-0.6, 3.0, -0.8),
  ];
  return mergeGeometries([colored(trunk, '#5a4a3a'), colored(crown, '#5b7a33'), ...curtains.map((c, i) => colored(c, ['#65843a', '#6e8d40', '#5d7c36'][i]))]);
}

/** Street lamp with its arm along local +x. */
function lampGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.1, 7, 6).translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.7, 0.08, 0.08).translate(0.8, 6.9, 0);
  const head = new THREE.BoxGeometry(0.55, 0.14, 0.26).translate(1.55, 6.82, 0);
  return mergeGeometries([colored(pole, '#3d4145'), colored(arm, '#3d4145'), colored(head, '#d9dcd6')]);
}

/**
 * Builds chunked InstancedMeshes: one per 200 m tile, so frustum culling and
 * the shadow pass skip distant ones.
 */
function instanced(
  items: number[], stride: number, geometry: THREE.BufferGeometry, material: THREE.Material,
  place: (i: number, m: THREE.Matrix4, c: THREE.Color) => void, keep: (x: number, y: number) => boolean, tile = CHUNK_SIZE,
): THREE.Group {
  const group = new THREE.Group();
  const chunks = new Map<string, number[]>();
  for (let i = 0; i + stride - 1 < items.length; i += stride) {
    if (!keep(items[i], items[i + 1])) continue;
    const key = `${Math.floor(items[i] / tile)},${Math.floor(items[i + 1] / tile)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key)!.push(i);
  }
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const indices of chunks.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, indices.length);
    indices.forEach((i, k) => {
      c.setRGB(1, 1, 1);
      place(i, m, c);
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/**
 * `keep` filters out props that would stand where they can't (in a canal);
 * trees for which `waterside` holds are willows.
 */
export function buildProps(world: WorldData, keep: (x: number, y: number) => boolean = () => true, waterside: (x: number, y: number) => boolean = () => false): THREE.Group {
  const group = new THREE.Group();
  group.name = 'props';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  // The willows' hanging curtains are open cones, seen from inside and out.
  const curtains = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, side: THREE.DoubleSide });
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  const trees = world.trees ?? [];
  const placeTree = (i: number, m: THREE.Matrix4, c: THREE.Color) => {
    const [x, y, s] = trees.slice(i, i + 3);
    const r = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
    q.setFromAxisAngle(up, r * Math.PI * 2);
    m.compose(pos.set(x, 0, -y), q, scale.set(s, s * (0.9 + r * 0.25), s));
    // Brightness/hue jitter; multiplies the baked trunk and canopy colours.
    c.setRGB(0.82 + r * 0.3, 0.88 + r * 0.22, 0.78 + (1 - r) * 0.2);
  };
  group.add(
    instanced(trees, 3, treeGeometry(), material, placeTree, (x, y) => keep(x, y) && !waterside(x, y)),
    // Willows are fewer: bigger tiles, fewer draw calls.
    instanced(trees, 3, willowGeometry(), curtains, placeTree, (x, y) => keep(x, y) && waterside(x, y), CHUNK_SIZE * 2),
  );

  const lamps = world.lamps ?? [];
  group.add(
    instanced(lamps, 3, lampGeometry(), material, (i, m) => {
      const [x, y, angle] = lamps.slice(i, i + 3);
      q.setFromAxisAngle(up, angle);
      m.compose(pos.set(x, 0, -y), q, scale.set(1, 1, 1));
    }, keep),
  );
  console.info(`[props] ${trees.length / 3} trees, ${lamps.length / 3} lamps`);
  return group;
}
