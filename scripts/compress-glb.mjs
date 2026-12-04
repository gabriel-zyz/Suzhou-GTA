// Packs a Blender-exported .glb for the browser with meshopt (EXT_meshopt_compression): the step after every
// export of the garden models (scripts/blender/zhuozheng_*.py, shizilin_*.py), in place. Nothing is merged, welded,
// simplified or renamed: src/world/beisiModel.ts reads the triangles back by material name, part for part.
// Positions are kept to 16 bits over each mesh's own box (a garden's largest mesh is about 110 m across: under 2 mm);
// normals to 10 bits; uvs stay floats (metre tiles, well outside 0–1). Prints the triangles per material before
// and after and the largest move of a corner, and refuses to write if a material lost or gained a triangle.
// --no-normals drops the normals, for files beisiModel.ts reads without them (loadModel's preserveNormals false: it
// shades them flat by the facade material); the rocks keep theirs (rounded normals, B213).
// With no files: the garden models in the list below, each with its own normals choice (run it after any of their
// Blender scripts; files already packed are skipped). invariants.mjs reports a garden model left unpacked (ISSUES B222).
//   node scripts/compress-glb.mjs [public/models/x.glb ...] [--dry] [--no-normals]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { statSync } from 'node:fs';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Every triangle corner in world metres, grouped by material name (the way beisiModel.ts reads the file). */
export function corners(doc) {
  const out = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() ?? '';
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
      const list = out.get(name) ?? [];
      const n = idx ? idx.getCount() : pos.getCount();
      const v = [0, 0, 0];
      for (let k = 0; k < n; k++) {
        pos.getElement(idx ? idx.getScalar(k) : k, v);
        list.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
      }
      out.set(name, list);
    }
  }
  return out;
}

/** The largest corner move between two readings and whether each material keeps its triangle count. */
function compare(a, b) {
  let worst = 0, bad = [];
  for (const [name, p] of a) {
    const q = b.get(name);
    if (!q || q.length !== p.length) { bad.push(`${name} ${p.length / 9}→${(q?.length ?? 0) / 9}`); continue; }
    // (Triangles keep their order; meshopt's index codec may start a triangle at another corner: abc as bca or cab.)
    for (let t = 0; t < p.length; t += 9) {
      let best = Infinity;
      for (let r = 0; r < 3; r++) {
        let d = 0;
        for (let c = 0; c < 3; c++) for (let x = 0; x < 3; x++) d = Math.max(d, Math.abs(p[t + c * 3 + x] - q[t + ((c + r) % 3) * 3 + x]));
        best = Math.min(best, d);
      }
      worst = Math.max(worst, best);
    }
  }
  for (const name of b.keys()) if (!a.has(name)) bad.push(`新材质 ${name}`);
  return { worst, bad };
}

/** The packed models and whether the game reads their normals (beisiModel.ts loadModel's preserveNormals, landmarks.ts rocks). */
export const PACKED = [
  { file: 'zhuozheng-garden', normals: false }, { file: 'zhuozheng-gate', normals: false }, { file: 'shizilin-garden', normals: false },
  { file: 'zhuozheng-rocks', normals: true }, { file: 'shizilin-rockery', normals: true },
];
const given = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const dry = process.argv.includes('--dry');
const jobs = given.length ? given.map((file) => ({ file, drop: process.argv.includes('--no-normals') }))
  : PACKED.map(({ file, normals }) => ({ file: `public/models/${file}.glb`, drop: !normals }));
if (import.meta.url === `file://${process.argv[1]}`) for (const { file, drop } of jobs) {
  const before = statSync(file).size;
  const doc = await io.read(file);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression')) { console.log(`${file}：已压过，跳过`); continue; }
  const was = corners(doc);
  if (drop) for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute('NORMAL', null);
  await doc.transform(
    quantize({ pattern: /^(POSITION|NORMAL)$/, quantizePosition: 16, quantizeNormal: 10 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const bytes = await io.writeBinary(doc);
  const now = corners(await io.readBinary(bytes));
  const { worst, bad } = compare(was, now);
  const tris = [...was.values()].reduce((s, p) => s + p.length / 9, 0);
  console.log(`${file}：${(before / 1048576).toFixed(2)} MB → ${(bytes.length / 1048576).toFixed(2)} MB，${tris} 个三角形，角点最多挪 ${(worst * 1000).toFixed(2)} mm`);
  if (bad.length) { console.error(`  三角形数对不上，不写：${bad.slice(0, 5).join('；')}`); process.exitCode = 1; continue; }
  if (worst > 0.005) { console.error('  角点挪了 5 mm 以上，不写'); process.exitCode = 1; continue; }
  if (!dry) await (await import('node:fs/promises')).writeFile(file, bytes);
}
