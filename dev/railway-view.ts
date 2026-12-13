// Inspect the railway model and the game's actual crowd and renderer.
// Isolated from tiles for fast material checks. The hub walk uses the city.
import * as T from 'three';
import { loadBodies, loadAvatars } from '../src/people/bodyMesh';
import { loadMocap } from '../src/people/mocap';
import { FigureBatch, uploadSkinRows } from '../src/people/figures';
import { setNight } from '../src/world/night';
import { StationLayout } from '../src/world/stationLayout';
import { pavingTexture } from '../src/world/station';
import { RailwayCrowd } from '../src/world/railwayCrowd';
import { loadRailway, mountRailway, moveRailway, arrivalsHall } from '../src/world/railway';
import { railReflection, reflectInRail } from '../src/world/railwayLight';
import { railMinute } from '../src/world/railwaySigns';

export async function rail(renderer: T.WebGLRenderer) {
  await Promise.all([loadBodies(), loadAvatars(), loadMocap(), loadRailway()]);
  const scene = new T.Scene(),
    root = new T.Group(),
    basement = arrivalsHall();
  const cam = new T.PerspectiveCamera(57, innerWidth / innerHeight, 0.084, 1750);
  const station = new StationLayout({ o: [0, 0], a: 0, quay: -38, platform: [9, 8], docks: [], routes: [[], []] });
  mountRailway(station, root, []);
  const crowd = new RailwayCrowd(station, scene),
    figures = new FigureBatch(368);
  const sun = new T.DirectionalLight(0xfff0d6, 3.6),
    sky = new T.HemisphereLight(0xc9d6e2, 0x8a826f, 1.5);
  const paving = () => {
    const t = pavingTexture(8);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(450 / 4, 460 / 4);
    return t;
  };
  const ground = new T.Mesh(
    new T.PlaneGeometry(450, 460).rotateX(-Math.PI / 2),
    // The square's own granite slabs (station.ts), not a flat stand-in (B256).
    new T.MeshStandardMaterial({ map: paving(), roughness: 0.9 }),
  );
  ground.position.set(0, 0.999, -90);
  ground.receiveShadow = true;
  sun.position.set(20, 80, 15);
  scene.add(root, sky, sun, figures.group, ground);
  reflectInRail(figures.group);
  sun.target.position.set(0, 0, -130);
  scene.add(sun.target);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -136, right: 136, top: 134, bottom: -134, near: 0.2, far: 399 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.044;
  sun.shadow.bias = -0.00029;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const focus = new T.Vector3();
  return {
    railShot(u: number, v: number, h: number, x: number, y: number, z: number, night = false, t = 423.35) {
      setNight(night ? 1 : 0);
      sun.intensity = night ? 0.1 : 3.98;
      sky.intensity = night ? 0.32 : 1.4;
      scene.background = new T.Color(night ? 0x1b2534 : 0xc7d3e2);
      cam.position.set(u, h, -v);
      cam.lookAt(x, z, -y);
      cam.updateMatrixWorld();
      focus.set(u, h - 1.64, -v);
      moveRailway(station, 0.01, u, v, night ? 1301 : 638);
      figures.begin(cam.position, t);
      crowd.begin(focus, undefined, false);
      crowd.update(figures, focus, 0, t, false, cam);
      figures.end();
      uploadSkinRows(renderer);
      railReflection(renderer, scene, cam, station, false);
      renderer.render(scene, cam);
      return [renderer.info.render.calls, renderer.info.render.triangles];
    },
    // Reuse the live sign canvases, including bilingual labels and the clock,
    // for the packed Blender project. No duplicate lettering definitions.
    railSigns() {
      railMinute(638);
      const unique = new Map<T.Texture, number>(),
        images: string[] = [],
        index: number[] = [];
      for (const group of [root, basement])
        group.traverse((m) => {
          if (!(m instanceof T.Mesh) || !m.name.startsWith('Railway ')) return;
          const texture = m.material.map as T.Texture;
          if (!unique.has(texture)) {
            unique.set(texture, images.length);
            images.push((texture.image as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
          }
          index[m.userData.faceIndex] = unique.get(texture)!;
        });
      const floor = basement.children
        .filter((o) => o.name.endsWith('地面导向'))
        .map((o) => (o as T.Mesh).material as T.MeshStandardMaterial)
        .map((m) => (m.map!.image as HTMLCanvasElement).toDataURL('image/png').split(',')[1]);
      return { images, index, floor };
    },
  };
}
