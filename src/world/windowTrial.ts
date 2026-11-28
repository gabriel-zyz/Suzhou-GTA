import * as THREE from 'three';
import { FACADE_KINDS, FACADE_LAYOUT, FACADE_TILE, Facade, NEW_FLAT_WINDOW } from './facadeAtlas';
import { MeshBuilder, v3 } from './meshBuilder';

// A trial on the upper east wall of 富仁坊巷:10. Only this geometry carries the marker.
// The shader resolves it to ResidentialNew without marching a second, virtual recess.
export const RECESSED_FACE = FACADE_KINDS;

export class WindowWallTrial {
  readonly group = new THREE.Group();

  constructor(private readonly material: THREE.Material) {}

  add(ax: number, ay: number, bx: number, by: number, height: number, color: THREE.Color, seed: number, top: number): void {
    const kind = Facade.ResidentialNew;
    const layout = FACADE_LAYOUT[kind];
    const len = Math.hypot(bx - ax, by - ay);
    const bays = Math.max(1, Math.round(len / layout.bay));
    const floors = Math.min(Math.floor((height - layout.ground) / layout.upper), Math.floor(20 / bays));
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const out = v3(uy, -ux), right = v3(ux, uy), up = v3(0, 0, 1);
    const point = (u: number, z: number, depth = 0) => v3(ax + (bx - ax) * u / bays - uy * depth, ay + (by - ay) * u / bays + ux * depth, z);
    const near = new MeshBuilder(), far = new MeshBuilder();
    const face = (b: MeshBuilder, u: number, v: number, z: number, h: number, id: number, depth = 0) => {
      if (h <= z) return;
      b.quad(point(u, z, depth), point(v, z, depth), point(v, h, depth), point(u, h, depth), color, out,
        { kind: id, seed, top, uv: [[u, z], [v, z], [v, h], [u, h]] });
    };
    face(far, 0, bays, 0, height, kind);
    face(near, 0, bays, 0, layout.ground, kind);
    for (let floor = 0; floor < floors; floor++) {
      const base = layout.ground + floor * layout.upper;
      const w = NEW_FLAT_WINDOW;
      // Include the four-texel aluminium surround on the recessed plane.
      const bottom = base + layout.upper * (1 - (w.y + w.height + 4) / FACADE_TILE);
      const upper = base + layout.upper * (1 - (w.y - 4) / FACADE_TILE);
      for (let bay = 0; bay < bays; bay++) {
        const l = bay + (w.x - 4) / FACADE_TILE, r = bay + 1 - (w.x - 4) / FACADE_TILE;
        face(near, bay, bay + 1, base, bottom, RECESSED_FACE);
        face(near, bay, bay + 1, upper, base + layout.upper, RECESSED_FACE);
        face(near, bay, l, bottom, upper, RECESSED_FACE);
        face(near, r, bay + 1, bottom, upper, RECESSED_FACE);
        const d = 0.15;
        face(near, l, r, bottom, upper, RECESSED_FACE, d);
        near.quad(point(l, bottom), point(l, upper), point(l, upper, d), point(l, bottom, d), color, right);
        near.quad(point(r, bottom), point(r, upper), point(r, upper, d), point(r, bottom, d), color, right.clone().negate());
        near.quad(point(l, bottom), point(r, bottom), point(r, bottom, d), point(l, bottom, d), color, up);
        near.quad(point(l, upper), point(r, upper), point(r, upper, d), point(l, upper, d), color, up.clone().negate());
      }
    }
    face(near, 0, bays, layout.ground + floors * layout.upper, height, kind);
    const lod = new THREE.LOD();
    lod.name = '富仁坊巷-试做窗洞';
    lod.position.copy(point(bays / 2, height / 2));
    for (const [builder, distance] of [[near, 0], [far, 22]] as const) {
      const geometry = builder.build();
      geometry.translate(-lod.position.x, -lod.position.y, -lod.position.z);
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.castShadow = mesh.receiveShadow = true;
      // DistanceCull controls mesh visibility. LOD controls its parent independently.
      lod.addLevel(new THREE.Group().add(mesh), distance, 0.08);
    }
    this.group.add(lod);
  }
}
