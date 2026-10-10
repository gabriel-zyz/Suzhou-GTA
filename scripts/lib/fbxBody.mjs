// Reads a Rocketbox avatar (FBX, binary) in node: the skinned mesh in its bind pose, in metres,
// y up, +z forward, welded by position; its bones with their bind-pose positions; each vertex's
// four bone weights, by bone name. Used by scripts/bake-body.mjs.
import { readFileSync } from 'node:fs';

// FBXLoader only touches the DOM to load the textures, which these bodies don't need.
globalThis.document ??= { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} }), createElement: () => ({ style: {}, getContext: () => null }) };
globalThis.self ??= globalThis;
globalThis.window ??= globalThis;
const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');

/**
 * @returns {{ pos: Float32Array, nor: Float32Array, index: Uint32Array, group: Uint8Array,
 *   bones: { name: string, parent: string | null, at: number[] }[], skin: { b: number[], w: number[] }[], materials: string[] }}
 */
export function readBody(file) {
  const buf = readFileSync(file);
  const warn = console.warn;
  console.warn = () => {};
  const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  console.warn = warn;
  root.updateMatrixWorld(true);
  let mesh;
  root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const g = mesh.geometry;
  const n = g.getAttribute('position').count;
  const skinIndex = g.getAttribute('skinIndex'), skinWeight = g.getAttribute('skinWeight');
  const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m.name);
  const groupOf = new Uint8Array(n);
  for (const gr of g.groups) groupOf.fill(gr.materialIndex, gr.start, gr.start + gr.count);
  // Bind pose, in world space (cm to m).
  const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const raw = new Float32Array(n * 3), rawN = new Float32Array(n * 3);
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < n; i++) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld).multiplyScalar(0.01);
    raw.set([v.x, v.y, v.z], i * 3);
    // The bind pose is the rest pose: normals only need the mesh's own turn (z up to y up).
    v.fromBufferAttribute(nrm, i).applyMatrix3(new THREE.Matrix3().copy(nm).multiply(new THREE.Matrix3().setFromMatrix4(mesh.bindMatrix))).normalize();
    rawN.set([v.x, v.y, v.z], i * 3);
  }
  // Weld vertices at the same place (the FBX gives three per triangle).
  const key = (i) => `${Math.round(raw[i * 3] * 1e4)},${Math.round(raw[i * 3 + 1] * 1e4)},${Math.round(raw[i * 3 + 2] * 1e4)}`;
  const map = new Map(), first = [];
  const index = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = key(i);
    let j = map.get(k);
    if (j === undefined) { j = first.length; map.set(k, j); first.push(i); }
    index[i] = j;
  }
  const m = first.length;
  const pos = new Float32Array(m * 3), nor = new Float32Array(m * 3), group = new Uint8Array(m);
  const skin = [];
  first.forEach((i, j) => {
    pos.set(raw.subarray(i * 3, i * 3 + 3), j * 3);
    group[j] = groupOf[i];
    skin.push({ b: [0, 1, 2, 3].map((k) => mesh.skeleton.bones[skinIndex.getComponent(i, k)].name), w: [0, 1, 2, 3].map((k) => skinWeight.getComponent(i, k)) });
  });
  // Smooth normals over the welded vertices (the FBX's split ones at UV seams averaged).
  for (let i = 0; i < n; i++) { const j = index[i]; nor[j * 3] += rawN[i * 3]; nor[j * 3 + 1] += rawN[i * 3 + 1]; nor[j * 3 + 2] += rawN[i * 3 + 2]; }
  for (let j = 0; j < m; j++) { const l = Math.hypot(nor[j * 3], nor[j * 3 + 1], nor[j * 3 + 2]) || 1; nor[j * 3] /= l; nor[j * 3 + 1] /= l; nor[j * 3 + 2] /= l; }
  const bones = mesh.skeleton.bones.map((b) => { b.getWorldPosition(v); return { name: b.name, parent: b.parent?.isBone ? b.parent.name : null, at: [v.x * 0.01, v.y * 0.01, v.z * 0.01] }; });
  return { pos, nor, index, group, bones, skin, materials };
}
