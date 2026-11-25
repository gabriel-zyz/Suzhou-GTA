import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// 北寺塔 modelled in Blender (scripts/blender/beisi_pagoda.py -> public/models/beisi.glb; ISSUES B191). The model is
// read before the town is built (main.ts) and its triangles go into the buildings' own chunk, through MeshBuilder,
// with the facade material: the same light, fog, grade, rain and shadows as every house round it, and no draw call of
// its own. Read nothing (?pagoda=old, or the file missing) and buildings.ts draws the old generated pagoda.

/** One material's triangles in the model's own metres: x east, y up, z south (three's axes), and its tile uvs (m). */
export interface ModelPart {
  name: string;
  color: THREE.Color;
  pos: Float32Array;
  uv: Float32Array | null;
}

let model: ModelPart[] | null = null;

/** The model, once loaded (null: draw the old pagoda). */
export function beisiModel(): ModelPart[] | null {
  return model;
}

/** Reads the model; never throws (a missing or broken file leaves the old pagoda). */
export async function loadBeisi(): Promise<void> {
  if (new URLSearchParams(location.search).get('pagoda') === 'old') return;
  try {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/beisi.glb`);
    const byName = new Map<string, { color: THREE.Color; pos: number[]; uv: number[] | null }>();
    gltf.scene.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const material = m.material as THREE.MeshStandardMaterial;
      let part = byName.get(material.name);
      const g = m.geometry, p = g.getAttribute('position'), t = g.getAttribute('uv');
      if (!part) byName.set(material.name, (part = { color: material.color.clone(), pos: [], uv: t ? [] : null }));
      // (Each copy keeps its own place: the eight faces are one mesh turned eight ways, B187's lesson.)
      const index = g.index ? Array.from(g.index.array) : Array.from({ length: p.count }, (_, k) => k);
      for (const k of index) {
        v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld);
        part.pos.push(v.x, v.y, v.z);
        // (glTF's v runs down the picture: Blender's v is 1 - it.)
        if (part.uv) part.uv.push(t ? t.getX(k) : 0, t ? 1 - t.getY(k) : 0);
      }
      g.dispose();
    });
    model = [...byName].map(([name, p]) => ({ name, color: p.color, pos: new Float32Array(p.pos), uv: p.uv && new Float32Array(p.uv) }));
  } catch (e) {
    console.warn('北寺塔 model not loaded, drawing the old pagoda', e);
  }
}
