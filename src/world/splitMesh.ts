import * as THREE from 'three';
import { releaseAfterUpload, releasesAfterUpload } from './meshBuilder';

/** `?nosplit` leaves every mesh whole, to measure what the cutting saves (ISSUES F24). */
const WHOLE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nosplit');

/**
 * A town-wide merged mesh cut into one mesh a cell (ISSUES F24): three.js culls by the whole mesh's bounds, so a mesh
 * spanning the town (every bus stop, the skyline all round) was sent to the card whole whichever way the camera
 * faced, a million triangles of the skyline behind the player among them. The same triangles, attributes and
 * material, each cell with its own bounds: what is out of view is left out, the picture the same.
 *
 * `cellOf` gives a triangle's cell from its centre (world coordinates); cells of under `least` triangles are folded
 * into one remainder mesh. For static meshes with one material and no groups whose attributes nothing reaches into
 * later; any other mesh is handed back as it is. The parts take the mesh's place under its parent.
 */
export function splitMesh(mesh: THREE.Mesh, cellOf: (x: number, y: number, z: number) => number, least = 600): THREE.Mesh[] {
  if (WHOLE) return [mesh];
  const g = mesh.geometry;
  const position = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  const names = Object.keys(g.attributes);
  if (!position || Array.isArray(mesh.material) || g.groups.length || Object.keys(g.morphAttributes).length || (mesh as THREE.InstancedMesh).isInstancedMesh
    || names.some((n) => !(g.attributes[n] as THREE.BufferAttribute).isBufferAttribute || !(g.attributes[n] as THREE.BufferAttribute).array)
    || (g.index && !g.index.array) || (g.drawRange.count !== Infinity && g.drawRange.start + g.drawRange.count < (g.index ? g.index.count : position.count))) return [mesh];
  mesh.updateWorldMatrix(true, false);
  const e = mesh.matrixWorld.elements, p = position.array as ArrayLike<number>, index = g.index?.array as ArrayLike<number> | undefined;
  const tris = (index ? index.length : position.count) / 3 | 0;
  const cells = new Map<number, number[]>();
  const corner = (t: number, k: number) => (index ? index[t * 3 + k] : t * 3 + k);
  for (let t = 0; t < tris; t++) {
    const a = corner(t, 0) * 3, b = corner(t, 1) * 3, c = corner(t, 2) * 3;
    const x = (p[a] + p[b] + p[c]) / 3, y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    const key = cellOf(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(t);
  }
  // The small cells together (a few stray triangles are not worth a draw call each).
  const lists: number[][] = [], rest: number[] = [];
  for (const list of cells.values()) {
    if (list.length >= least) lists.push(list);
    else for (const t of list) rest.push(t);
  }
  if (rest.length) lists.push(rest);
  if (lists.length < 2) return [mesh];
  const release = releasesAfterUpload(g);
  const remap = new Int32Array(position.count).fill(-1);
  const parts: THREE.Mesh[] = [];
  for (const list of lists) {
    const old: number[] = [], idx = new Uint32Array(list.length * 3);
    list.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const v = corner(t, k);
        if (remap[v] < 0) { remap[v] = old.length; old.push(v); }
        idx[i * 3 + k] = remap[v];
      }
    });
    const geometry = new THREE.BufferGeometry();
    for (const n of names) {
      const src = g.attributes[n] as THREE.BufferAttribute, size = src.itemSize, from = src.array as unknown as { [i: number]: number };
      const to = new (src.array.constructor as new (n: number) => THREE.TypedArray)(old.length * size);
      for (let i = 0; i < old.length; i++) for (let k = 0; k < size; k++) to[i * size + k] = from[old[i] * size + k];
      const attribute = new THREE.BufferAttribute(to, size, src.normalized);
      attribute.gpuType = src.gpuType;
      geometry.setAttribute(n, attribute);
    }
    if (index) geometry.setIndex(new THREE.BufferAttribute(old.length > 65535 ? idx : new Uint16Array(idx), 1));
    for (const v of old) remap[v] = -1;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    geometry.userData = { ...g.userData };
    if (release) releaseAfterUpload(geometry);
    const part = new THREE.Mesh(geometry, mesh.material);
    part.name = mesh.name;
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    part.renderOrder = mesh.renderOrder;
    part.frustumCulled = mesh.frustumCulled;
    part.visible = mesh.visible;
    part.layers.mask = mesh.layers.mask;
    part.userData = { ...mesh.userData };
    part.customDepthMaterial = mesh.customDepthMaterial;
    part.customDistanceMaterial = mesh.customDistanceMaterial;
    if (Object.prototype.hasOwnProperty.call(mesh, 'onBeforeRender')) part.onBeforeRender = mesh.onBeforeRender;
    if (Object.prototype.hasOwnProperty.call(mesh, 'onAfterRender')) part.onAfterRender = mesh.onAfterRender;
    part.matrix.copy(mesh.matrix);
    part.matrix.decompose(part.position, part.quaternion, part.scale);
    part.matrixWorld.copy(mesh.matrixWorld);
    part.matrixAutoUpdate = mesh.matrixAutoUpdate;
    part.matrixWorldAutoUpdate = mesh.matrixWorldAutoUpdate;
    parts.push(part);
  }
  const parent = mesh.parent;
  if (parent) {
    const at = parent.children.indexOf(mesh);
    parent.remove(mesh);
    for (const part of parts) parent.add(part);
    // (In the mesh's own place among its siblings: three.js draws equal things in the order they were added.)
    parent.children.splice(at, 0, ...parent.children.splice(parent.children.length - parts.length, parts.length));
  }
  g.dispose();
  return parts;
}

/** Cells of `size` metres on the ground. */
export const gridCell = (size: number) => (x: number, _y: number, z: number): number => Math.floor(x / size) * 65536 + Math.floor(z / size);

/**
 * Cells for what stands outside the town (the skyline): `sectors` wedges round the middle, each cut at the `rings`
 * distances (m), so a cell is never much wider than it is far.
 */
export const polarCell = (sectors: number, rings: number[]) => (x: number, _y: number, z: number): number => {
  const d = Math.hypot(x, z);
  let ring = 0;
  while (ring < rings.length && d > rings[ring]) ring++;
  return ring * 1024 + Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * sectors) % sectors;
};

/**
 * The same for a static InstancedMesh whose instances stand all over the town (the lanterns' glow, the signal poles):
 * one InstancedMesh a cell, the instances' matrices, colours and any other per-instance attributes of the geometry
 * shared out by where each stands. The geometry's per-vertex attributes and the material are shared, not copied.
 * Only for meshes nothing writes to afterwards (their instance numbers change).
 */
export function splitInstanced(mesh: THREE.InstancedMesh, cellOf: (x: number, y: number, z: number) => number, least = 8): THREE.InstancedMesh[] {
  if (WHOLE) return [mesh];
  if (!mesh.isInstancedMesh || mesh.count < least * 2 || Array.isArray(mesh.material)) return [mesh];
  mesh.updateWorldMatrix(true, false);
  const m = new THREE.Matrix4(), cells = new Map<number, number[]>();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    m.premultiply(mesh.matrixWorld);
    const key = cellOf(m.elements[12], m.elements[13], m.elements[14]);
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(i);
  }
  const lists: number[][] = [], rest: number[] = [];
  for (const list of cells.values()) {
    if (list.length >= least) lists.push(list);
    else rest.push(...list);
  }
  if (rest.length) lists.push(rest);
  if (lists.length < 2) return [mesh];
  const g = mesh.geometry;
  const perInstance = Object.keys(g.attributes).filter((n) => (g.attributes[n] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute);
  if (perInstance.some((n) => (g.attributes[n] as THREE.InstancedBufferAttribute).meshPerAttribute !== 1 || !(g.attributes[n] as THREE.BufferAttribute).array)) return [mesh];
  const parts: THREE.InstancedMesh[] = [];
  for (const list of lists) {
    // (Per-instance attributes live on the geometry: a geometry a cell, the per-vertex ones shared by reference.)
    let geometry = g;
    if (perInstance.length) {
      geometry = new THREE.BufferGeometry();
      geometry.index = g.index;
      for (const n of Object.keys(g.attributes)) {
        const src = g.attributes[n] as THREE.InstancedBufferAttribute;
        if (!src.isInstancedBufferAttribute) { geometry.setAttribute(n, src); continue; }
        const size = src.itemSize, to = new (src.array.constructor as new (n: number) => THREE.TypedArray)(list.length * size);
        list.forEach((i, k) => { for (let c = 0; c < size; c++) to[k * size + c] = (src.array as unknown as number[])[i * size + c]; });
        geometry.setAttribute(n, new THREE.InstancedBufferAttribute(to, size, src.normalized));
      }
      geometry.boundingSphere = g.boundingSphere; geometry.boundingBox = g.boundingBox;
      geometry.groups = g.groups; geometry.drawRange = g.drawRange;
    }
    const part = new THREE.InstancedMesh(geometry, mesh.material, list.length);
    const color = new THREE.Color();
    list.forEach((i, k) => {
      mesh.getMatrixAt(i, m);
      part.setMatrixAt(k, m);
      if (mesh.instanceColor) { mesh.getColorAt(i, color); part.setColorAt(k, color); }
    });
    part.instanceMatrix.needsUpdate = true;
    if (part.instanceColor) part.instanceColor.needsUpdate = true;
    part.name = mesh.name;
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    part.renderOrder = mesh.renderOrder;
    part.frustumCulled = mesh.frustumCulled;
    part.visible = mesh.visible;
    part.layers.mask = mesh.layers.mask;
    part.userData = { ...mesh.userData };
    part.customDepthMaterial = mesh.customDepthMaterial;
    part.customDistanceMaterial = mesh.customDistanceMaterial;
    part.matrix.copy(mesh.matrix);
    part.matrix.decompose(part.position, part.quaternion, part.scale);
    part.matrixWorld.copy(mesh.matrixWorld);
    part.matrixAutoUpdate = mesh.matrixAutoUpdate;
    part.computeBoundingSphere();
    part.computeBoundingBox();
    parts.push(part);
  }
  const parent = mesh.parent;
  if (parent) {
    const at = parent.children.indexOf(mesh);
    parent.remove(mesh);
    for (const part of parts) parent.add(part);
    parent.children.splice(at, 0, ...parent.children.splice(parent.children.length - parts.length, parts.length));
  }
  // (The geometry is still in use by the parts, or its per-vertex buffers are; only the old instance buffers go.)
  mesh.dispose();
  return parts;
}
