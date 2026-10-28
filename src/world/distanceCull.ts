import * as THREE from 'three';

/**
 * Hides chunked meshes (building tiles, tree tiles, parked-car batches) that
 * lie wholly beyond a distance from the camera: past the city fog they'd be
 * drawn in the horizon colour anyway, now that the far plane reaches the
 * skyline many kilometres out.
 */
export class DistanceCull {
  private readonly items: { mesh: THREE.Mesh; center: THREE.Vector3; radius: number; min: number; max: number }[] = [];
  private timer = 0;
  /** Every distance times this (the picture tier's view, quality.ts). */
  scale = 1;

  /**
   * Registers every mesh under `root` (static, positioned by their geometry) to hide beyond `max`
   * metres, and nearer than `min` (for the far stand-ins of a level-of-detail pair).
   */
  add(root: THREE.Object3D, max: number, min = 0): void {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const sphere = (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as unknown as THREE.BatchedMesh).isBatchedMesh ? (mesh as THREE.InstancedMesh).boundingSphere : mesh.geometry.boundingSphere;
      if (!sphere) return;
      const s = sphere.clone().applyMatrix4(mesh.matrixWorld);
      this.items.push({ mesh, center: s.center, radius: s.radius, min, max });
    });
  }

  update(dt: number, camera: THREE.Camera): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    const p = camera.position;
    for (const it of this.items) {
      const d = it.center.distanceTo(p) - it.radius;
      // Inside the bounding sphere d is negative: near things are always shown.
      it.mesh.visible = d < it.max * this.scale && (it.min <= 0 || d >= it.min * this.scale);
    }
  }
}
