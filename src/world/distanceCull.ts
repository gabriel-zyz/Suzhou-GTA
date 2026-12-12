import * as THREE from 'three';

/**
 * Hides chunked meshes (building tiles, tree tiles, parked-car batches) that
 * lie wholly beyond a distance from the camera: past the city fog they'd be
 * drawn in the horizon colour anyway, now that the far plane reaches the
 * skyline many kilometres out.
 */
export class DistanceCull {
  /** A mesh, or one instance of a BatchedMesh (`instance` set), with its bounds in the world. */
  private readonly items: { mesh: THREE.Mesh; instance: number; center: THREE.Vector3; radius: number; min: number; max: number }[] = [];
  private timer = 0;
  /** Every distance times this (the picture tier's view, quality.ts). */
  scale = 1;

  /**
   * Registers every mesh under `root` (static, positioned by their geometry) to hide beyond `max`
   * metres, and nearer than `min` (for the far stand-ins of a level-of-detail pair). A BatchedMesh
   * (ISSUES F21) is registered instance by instance, each shown or hidden on its own.
   */
  add(root: THREE.Object3D, max: number, min = 0): void {
    root.updateMatrixWorld(true);
    const sphere = new THREE.Sphere(), m = new THREE.Matrix4();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const batched = mesh as unknown as THREE.BatchedMesh;
      if (batched.isBatchedMesh) {
        for (let i = 0; i < batched.instanceCount; i++) {
          batched.getBoundingSphereAt(batched.getGeometryIdAt(i), sphere)!.applyMatrix4(batched.getMatrixAt(i, m)).applyMatrix4(mesh.matrixWorld);
          this.items.push({ mesh, instance: i, center: sphere.center.clone(), radius: sphere.radius, min, max });
        }
        return;
      }
      const bounds = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).boundingSphere : mesh.geometry.boundingSphere;
      if (!bounds) return;
      const s = bounds.clone().applyMatrix4(mesh.matrixWorld);
      this.items.push({ mesh, instance: -1, center: s.center, radius: s.radius, min, max });
    });
  }

  update(dt: number, camera: THREE.Camera): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    this.apply(camera.position);
  }

  /** Apply the same draw distances during loading, before a camera has followed the player. */
  apply(p: THREE.Vector3): void {
    for (const it of this.items) {
      const d = it.center.distanceTo(p) - it.radius;
      // Inside the bounding sphere d is negative: near things are always shown.
      const shown = d < it.max * this.scale && (it.min <= 0 || d >= it.min * this.scale);
      if (it.instance >= 0) (it.mesh as unknown as THREE.BatchedMesh).setVisibleAt(it.instance, shown);
      else it.mesh.visible = shown;
    }
  }
}
