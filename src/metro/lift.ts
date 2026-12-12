import * as T from 'three';
import { Parts, placard } from './model';
import { coat, finishMaps } from './finish';
import { LiftRide } from './liftRide';
const steel = new T.MeshStandardMaterial({ color: 0xa3a7ac, metalness: 0.73, roughness: 0.28 });
const rubber = new T.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.66 });
const glass = new T.MeshStandardMaterial({
  color: 0x6e8c8e,
  metalness: 0.44,
  roughness: 0.21,
  transparent: true,
  opacity: 0.62,
  depthWrite: false,
});
const lamp = new T.MeshBasicMaterial({ color: new T.Color(1.86, 1.86, 1.72) });
const blue = new T.MeshBasicMaterial({ color: 0x6adaff });
const button = new T.CylinderGeometry(0.038, 0.038, 0.023, 14).rotateZ(Math.PI / 2);
const runner = new T.CylinderGeometry(0.033, 0.033, 1, 18).rotateX(Math.PI / 2);
coat(steel, finishMaps(), 0.88);
export function cabin() {
  const g = new T.Group(),
    p = new Parts();
  g.name = 'lift-car';
  g.position.y = 12;
  p.add(rubber, 0, -0.045, 0, 2.89, 0.091, 4.06);
  p.add(steel, 0, 2.725, 0, 2.936, 0.164, 4.14);
  p.add(lamp, 0, 2.63, 0, 2.12, 0.036, 3.23);
  for (let j = -3; j <= 3; j++) p.add(steel, 0, 2.61, 0.47 * j, 2.15, 0.033, 0.038);
  for (const k of [-1, 1]) {
    p.add(steel, k * 1.402, 1.298, 0, 0.179, 2.6, 3.998);
    p.add(rubber, k * 1.311, 0.09, 0, 0.033, 0.18, 3.999);
    p.add(glass, k * 1.291, 1.617, 0, 0.022, 1.485, 3.66);
    for (let j = -2; j <= 2; j++) p.add(steel, k * 1.264, 1.62, j * 0.85, 0.062, 1.56, 0.043);
    p.add(steel, k * 1.184, 0.853, 0, 1, 1, 3.68, 0, runner);
    p.add(rubber, k * 1.245, 1.532, 0, 0.096, 1.49, 0.31);
    for (let j = 0; j < 5; j++) p.add(j % 2 ? steel : blue, k * 1.189, 1.048 + j * 0.168, 0, 1, 1, 1, 0, button);
    for (const d of [-1, 1]) {
      p.add(steel, k * 1.14, 1.33, d * 1.995, 0.62, 2.69, 0.114);
      p.add(rubber, k * 0.859, 1.154, d * 1.94, 0.037, 2.31, 0.071);
      const leaf = new T.Mesh(new T.BoxGeometry(0.851, 2.375, 0.068), steel);
      leaf.name = leafId(k, d);
      leaf.position.set(k * (d === 1 ? 1.26 : 0.425), 1.194, d * 1.935);
      const insert = new T.Mesh(new T.BoxGeometry(0.063, 2.36, 0.081), rubber);
      insert.position.x = -k * 0.396;
      leaf.add(insert);
      g.add(leaf);
    }
    p.add(steel, 0, 2.5, k * 1.996, 2.01, 0.29, 0.164);
    const b = placard(k === 1 ? '↑  地面  Street' : '↓  站厅  Concourse', '#16c6bf', 1.63, 0.207);
    b.rotation.y = k === 1 ? Math.PI : 0;
    b.position.set(0, 2.483, k * 1.89);
    g.add(b);
  }
  p.finish(g);
  return g;
}
const leafId = (side: number, end: number) => 'lift-' + side + '-' + end;
export function moveLift(g: T.Object3D, state: LiftRide) {
  g.position.y = state.y;
  for (const d of [-1, 1])
    for (const k of [-1, 1]) {
      const o = g.getObjectByName(leafId(k, d))!;
      o.position.x = k * (0.425 + 0.876 * state.opening(d === 1));
    }
}
