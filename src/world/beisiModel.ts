import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// 北寺塔 and 瑞光塔 modelled in Blender (scripts/blender/beisi_pagoda.py -> public/models/beisi.glb, ISSUES B191;
// ruiguang_pagoda.py -> ruiguang.glb, B196; 双塔 shuangta_pagoda.py -> shuangta.glb, B199; 方塔 fangta_pagoda.py ->
// fangta.glb, B200); 三清殿 sanqing_hall.py -> sanqing.glb, B201; 苏州博物馆 suzhou_museum.py -> museum.glb, B202. Each model is
// read before the town is built (main.ts) and its triangles go into the buildings' own chunk, through MeshBuilder,
// with the facade material: the same light, fog, grade, rain and shadows as every house round it, and no draw call of
// its own. Read nothing (?pagoda=old, or the file missing) and buildings.ts draws the old generated pagoda.

/** One material's triangles in the model's own metres: x east, y up, z south (three's axes), and its tile uvs (m). */
export interface ModelPart {
  name: string;
  color: THREE.Color;
  pos: Float32Array;
  uv: Float32Array | null;
  normals?: Float32Array;
}

const models = new Map<string, ModelPart[]>();

/** A glTF loader that also reads the files scripts/compress-glb.mjs packed (EXT_meshopt_compression, quantised
 * positions and normals: three reads them back through the attributes' `normalized`). */
export function gltfLoader(): GLTFLoader {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

/** Quantised attributes (normalised integers) turned back into floats, so the geometry can be moved into metres in place
 * (applyMatrix4 on a normalised Int16 position would clamp it to ±1). */
export function floatAttributes(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const [name, a] of Object.entries(geometry.attributes)) {
    if (a.array instanceof Float32Array || !(a instanceof THREE.BufferAttribute)) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < a.itemSize; c++) out[k * a.itemSize + c] = a.getComponent(k, c);
    geometry.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return geometry;
}

/** 北寺塔's model, once loaded (null: draw the old pagoda). */
export function beisiModel(): ModelPart[] | null {
  return models.get('beisi') ?? null;
}

/** 瑞光塔's model (scripts/blender/ruiguang_pagoda.py -> public/models/ruiguang.glb; ISSUES B196), the same way. */
export function ruiguangModel(): ModelPart[] | null {
  return models.get('ruiguang') ?? null;
}

/** 双塔's model (scripts/blender/shuangta_pagoda.py -> public/models/shuangta.glb; ISSUES B199): one model, laid twice. */
export function shuangtaModel(): ModelPart[] | null {
  return models.get('shuangta') ?? null;
}

/** 方塔's model (scripts/blender/fangta_pagoda.py -> public/models/fangta.glb; ISSUES B200). */
export function fangtaModel(): ModelPart[] | null {
  return models.get('fangta') ?? null;
}

/** 三清殿's model (scripts/blender/sanqing_hall.py -> public/models/sanqing.glb; ISSUES B201): ?hall=old draws the old hall. */
export function sanqingModel(): ModelPart[] | null {
  return models.get('sanqing') ?? null;
}

/** 苏州博物馆's model, all 38 buildings in one (scripts/blender/suzhou_museum.py -> public/models/museum.glb; ISSUES B202):
 * ?museum=old draws the old generated museum. */
export function museumModel(): ModelPart[] | null {
  return models.get('museum') ?? null;
}

/** 盘门's tower, laid on its base by landmarkGates.ts (scripts/blender/panmen.py -> public/models/panmen.glb; ISSUES B204):
 * ?panmen=old draws the old generated tower. */
export function panmenModel(): ModelPart[] | null {
  return models.get('panmen') ?? null;
}

/** 拙政园's street gate (scripts/blender/zhuozheng_gate.py); the original drawing is the fallback. */
export function zhuozhengGateModel(): ModelPart[] | null {
  return models.get('zhuozheng-gate') ?? null;
}

export function loadZhuozhengGate(): Promise<void> {
  return loadModel('zhuozheng-gate', '拙政园', 'zhuozheng');
}

export function zhuozhengGardenModel(): ModelPart[] | null {
  return models.get('zhuozheng-garden') ?? null;
}

export function loadZhuozhengGarden(): Promise<void> {
  return loadModel('zhuozheng-garden', '拙政园院内', 'zhuozheng');
}

export function shizilinRockeryModel(): ModelPart[] | null {
  return models.get('shizilin-rockery') ?? null;
}

export function loadShizilinRockery(): Promise<void> {
  return loadModel('shizilin-rockery', '狮子林假山', 'shizilin', true);
}

export function shizilinGardenModel(): ModelPart[] | null {
  return models.get('shizilin-garden') ?? null;
}

export function loadShizilinGarden(): Promise<void> {
  return loadModel('shizilin-garden', '狮子林建筑', 'shizilin');
}

/** Reads 盘门's model; never throws (a missing or broken file leaves the old generated tower). */
export function loadPanmen(): Promise<void> {
  return loadModel('panmen', '盘门', 'panmen');
}

/** Reads 北寺塔's model; never throws (a missing or broken file leaves the old pagoda). */
export function loadBeisi(): Promise<void> {
  return loadModel('beisi', '北寺塔');
}

/** Reads 瑞光塔's model; never throws. */
export function loadRuiguang(): Promise<void> {
  return loadModel('ruiguang', '瑞光塔');
}

/** Reads 双塔's model; never throws. */
export function loadShuangta(): Promise<void> {
  return loadModel('shuangta', '双塔');
}

/** Reads 方塔's model; never throws. */
export function loadFangta(): Promise<void> {
  return loadModel('fangta', '方塔');
}

/** Reads 三清殿's model; never throws (a missing or broken file leaves the old generated hall). */
export function loadSanqing(): Promise<void> {
  return loadModel('sanqing', '三清殿', 'hall');
}

/** Reads 苏州博物馆's model; never throws (a missing or broken file leaves the old generated museum). */
export function loadMuseum(): Promise<void> {
  return loadModel('museum', '苏州博物馆', 'museum');
}

/** `off`: the address switch that keeps the old drawing (?pagoda=old for the four pagodas, ?hall=old for 三清殿, ?museum=old for 苏州博物馆, ?panmen=old for 盘门). */
async function loadModel(file: string, label: string, off = 'pagoda', preserveNormals = false): Promise<void> {
  if (new URLSearchParams(location.search).get(off) === 'old') return;
  try {
    const gltf = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`);
    const byName = new Map<string, { color: THREE.Color; pos: number[]; uv: number[] | null; normals?: number[] }>();
    gltf.scene.updateMatrixWorld(true);
    const v = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const material = m.material as THREE.MeshStandardMaterial;
      let part = byName.get(material.name);
      const g = m.geometry, p = g.getAttribute('position'), t = g.getAttribute('uv');
      if (preserveNormals && !g.hasAttribute('normal')) g.computeVertexNormals();
      const n = preserveNormals ? g.getAttribute('normal') : null;
      if (n) normalMatrix.getNormalMatrix(m.matrixWorld);
      if (!part) byName.set(material.name, (part = { color: material.color.clone(), pos: [], uv: t ? [] : null, normals: n ? [] : undefined }));
      // (Each copy keeps its own place: the eight faces are one mesh turned eight ways, B187's lesson.)
      const index = g.index ? Array.from(g.index.array) : Array.from({ length: p.count }, (_, k) => k);
      for (const k of index) {
        v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld);
        part.pos.push(v.x, v.y, v.z);
        // (glTF's v runs down the picture: Blender's v is 1 - it.)
        if (part.uv) part.uv.push(t ? t.getX(k) : 0, t ? 1 - t.getY(k) : 0);
        if (n && part.normals) {
          v.fromBufferAttribute(n, k).applyNormalMatrix(normalMatrix);
          part.normals.push(v.x, v.y, v.z);
        }
      }
      g.dispose();
    });
    models.set(file, [...byName].map(([name, p]) => ({ name, color: p.color, pos: new Float32Array(p.pos), uv: p.uv && new Float32Array(p.uv),
      normals: p.normals && new Float32Array(p.normals) })));
  } catch (e) {
    console.warn(`${label} model not loaded, drawing the old one`, e);
  }
}
