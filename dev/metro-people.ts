// Reproducible offscreen checks with the player's actual skin and the in-game passenger batch.
import * as T from 'three';
import { Passengers } from '../src/metro/passengers';
import { loadBodies, loadAvatars } from '../src/people/bodyMesh';
import { loadMocap } from '../src/people/mocap';
import { FigureBatch, HERO_LOOK } from '../src/people/figures';
import { concourse } from '../src/metro/hall';
import { Service, lines } from '../src/metro/network';
import { escalatorTime } from '../src/metro/escalator';
import { height, layouts } from '../src/metro/path';
import type { MetroModel } from '../src/metro/model';

export async function cast(renderer: T.WebGLRenderer, model: MetroModel, draw: () => void) {
  await Promise.all([loadBodies(), loadAvatars(), loadMocap()]);
  const figures = new FigureBatch(180);
  let seed = 21348;
  const crowd = new Passengers(model, figures, () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const s = new Service('南门', lines[1]);
  const hall = concourse('南门');
  model.platform.add(hall);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = T.PCFShadowMap;
  const cam = model.camera;
  return (
    x: number,
    z: number,
    heading: number,
    pace: number,
    ex: number,
    ey: number,
    ez: number,
    time: number,
    aim = 1.12,
    travel = false,
  ) => {
    s.phase = travel ? 'travel' : 'dwell';
    s.time = travel ? 9 : 3;
    model.update(s);
    const ground = height(x, z, layouts[s.station], false);
    const upper = model.aboveTracks(x, ground, z);
    model.hideTracks(hall, upper);
    model.lightFor(x, ground, z);
    cam.position.set(ex, ey, ez);
    cam.lookAt(x, ground + aim, z);
    escalatorTime(time);
    crowd.draw(renderer, s, false, time, 2.45, { x, z, heading, pace, look: HERO_LOOK, landing: upper });
    draw();
    crowd.street();
    return renderer.info.render.calls;
  };
}
