import * as T from 'three';

// The graphics driver builds a pipeline per program, target format, sample
// count and vertex layout on the first real draw, and a canvas texture
// uploads on its first bind. compile() does neither. Far landmarks (北局,
// 玄妙观, the scenic-gate boards) first enter the frame when the camera turns
// into a station stair: a 100 ms stall three frames later (ISSUES B257).
// One stand-in per material and vertex layout, drawn once behind the loader,
// covers every mesh in the town at the cost of one draw each.
export function standIns(scene: T.Object3D, skip: T.Object3D[]) {
  const group = new T.Group();
  const seen = new Set<string>();
  const own = T.Object3D.prototype.onBeforeRender;
  const visit = (obj: T.Object3D) => {
    if (skip.includes(obj)) return;
    if (
      obj instanceof T.Mesh &&
      !(obj instanceof T.SkinnedMesh) &&
      !(obj instanceof T.BatchedMesh) &&
      obj.onBeforeRender === own
    ) {
      const instanced = obj instanceof T.InstancedMesh;
      const g = obj.geometry as T.BufferGeometry;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      const layout = Object.keys(g.attributes).sort().join() + (g.index ? 'i' : '') + Object.keys(g.morphAttributes).join();
      const key =
        materials.map((m) => m.uuid).join() +
        layout +
        (instanced ? 'n' + (obj.instanceColor ? 'c' : '') + (obj.morphTexture ? 'm' : '') : '') +
        (obj.castShadow ? 's' : '') +
        (obj.receiveShadow ? 'r' : '');
      if (!seen.has(key)) {
        seen.add(key);
        let copy: T.Mesh;
        if (instanced) {
          const one = new T.InstancedMesh(g, obj.material, 1);
          if (obj.instanceColor) one.instanceColor = new T.InstancedBufferAttribute(new Float32Array(3), 3);
          copy = one;
        } else copy = new T.Mesh(g, obj.material);
        copy.castShadow = obj.castShadow;
        copy.receiveShadow = obj.receiveShadow;
        copy.frustumCulled = false;
        group.add(copy);
      }
    }
    for (const child of obj.children) visit(child);
  };
  visit(scene);
  return group;
}

export function releaseStandIns(group: T.Group) {
  group.removeFromParent();
  for (const copy of group.children) if (copy instanceof T.InstancedMesh) copy.dispose();
  group.clear();
}
