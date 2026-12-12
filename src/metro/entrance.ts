import { threshold, hallFor, entryPoint, layouts, byPassageName, lane, side, passageFor } from './path';
import * as T from 'three';
import type { Rescue } from '../player/rescue';
import { bearing, headstart, porch } from './porch';
import { canopy } from './canopy';
import { Parts } from './model';
import { LiftRide } from './liftRide';
import { moveLift } from './lift';

export interface Entrance {
  station: string;
  number: string;
  x: number;
  y: number;
  z: number;
  estimated: boolean;
  hub?: boolean;
  angle: number;
  curbGap?: number;
  widthScale?: number;
  architecture?: string;
  apron?: number;
  half?: number;
  belts?: number;
}
export function pavement(e: Entrance, u: number, d: number) {
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle);
  u *= e.widthScale ?? 1;
  return { x: e.x + c * u - s * d, y: e.y + s * u + c * d };
}
export function local(e: Entrance, x: number, y: number) {
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle);
  return { u: ((x - e.x) * c + (y - e.y) * s) / (e.widthScale ?? 1), d: -(x - e.x) * s + (y - e.y) * c };
}

const block = (x: number, y: number) => Math.floor(x / 32) * 65536 + Math.floor(y / 32);
export function matchStair(e: Entrance) {
  const link = byPassageName(e.station),
    passage = passageFor(e.station);
  const branch = layouts[e.station]?.find((b) => b.number === e.number);
  const gallery = link?.branches.find((b) => b.number === e.number);
  if (!branch && !gallery) return;
  let limit = 1.875;
  if (branch) {
    if (branch.bay <= 1 || branch.bay >= 6) limit = 1.595;
    if (layouts[e.station].some((b) => Math.abs(b.bay - branch.bay) === 2)) limit = 1.519;
    if (passage && side(branch.bay) === (passage.north === e.station ? 1 : -1) && Math.abs(lane(branch.bay) - 32) < 2.51)
      limit = 1;
  }
  const width = (e.widthScale = Math.min(limit, e.widthScale ?? 1));
  if (gallery) gallery.scale = width;
  if (!branch) return;
  branch.scale = width;
  const style = porch(e.station, e.number);
  branch.belts = e.belts =
    style === 'basin' && width >= 1.42 ? 2 : ['wave', 'skylight', 'basin'].includes(style) && width >= 1.12 ? 1 : 0;
}
export class EntranceFloors {
  private bins = new Map<number, Entrance[]>();
  add(e: Entrance, rescue: Rescue) {
    const scale = e.widthScale ?? 1;
    e.half = Math.min(1.83, Math.max(1.58, ((e.curbGap ?? 3.1) - 0.045) / scale));
    e.apron = 0.32;
    let top = e.z;
    for (const d of [-0.32, -0.89, -1.55, -2.21, -2.87, -3.53]) {
      let clear = true;
      for (const u of [0, -1.435, 1.435]) {
        const p = pavement(e, u, d),
          h = rescue.clear(p.x, p.y);
        if (h == null || Math.abs(h - e.z) > 0.31 || rescue.verge(p.x, p.y) < 0.08) clear = false;
        else top = Math.max(h, top);
      }
      if (!clear) break;
      e.apron = -d;
    }
    for (const u of [-1.38, 0, 1.38])
      for (const d of [0, 1, 2, 3, 4]) {
        const p = pavement(e, u, d),
          h = rescue.clear(p.x, p.y);
        if (h !== null && Math.abs(h - e.z) < 0.31) top = Math.max(h, top);
      }
    // Lawn and plaza graphics can be higher than street collision (SURFACE_Y).
    e.z = Math.max(0.064, top);
    for (const dx of [-7, 7])
      for (const dy of [-7, 7]) {
        const key = block(e.x + dx, e.y + dy),
          group = this.bins.get(key) ?? [];
        if (!group.includes(e)) group.push(e);
        this.bins.set(key, group);
      }
  }
  at(x: number, y: number) {
    const group = this.bins.get(block(x, y));
    if (group)
      for (const e of group) {
        const { u, d } = local(e, x, y);
        if (Math.abs(u) < e.half! && d >= -e.apron! && d <= 4.1) return e.z + (d >= 0 ? 0.033 : 0.014);
      }
    return null;
  }
}
export function site(e: Entrance, rescue: Rescue, inside: (x: number, y: number) => boolean, others: Entrance[]) {
  // Sample the approach as well as the building so an exit always has room to walk out.
  const compact = e.widthScale !== undefined;
  const target = bearing(e.station, e.number);
  const style = porch(e.station, e.number);
  const desired = {
    basin: 1.88,
    cut: 1.37,
    wave: 1.61,
    brick: 1.64,
    court: 1.55,
    bay: 1.36,
    mall: 1.47,
    skylight: 1.88,
    stone: 1.46,
    lift: 1,
  }[style];
  const minimum = 1.64 * (e.widthScale ?? 1);
  let best = -Infinity,
    choice = { ...e };
  for (let r = 0; r <= (compact ? 32 : 23); r += compact ? 0.88 : 1.5) {
    const n = Math.max(1, Math.ceil(r * (compact ? 5 : 3)));
    for (let j = 0; j < n; j++) {
      const a = (j * 2 * Math.PI) / n,
        x = e.x + Math.cos(a) * r,
        y = e.y + Math.sin(a) * r;
      if (!inside(x, y) || rescue.onMedian(x, y) || others.some((o) => Math.hypot(o.x - x, o.y - y) < 6)) continue;
      const gap = rescue.verge(x, y);
      if (gap < minimum) continue;
      const z = rescue.clear(x, y);
      if (z === null) continue;
      for (let i = 0; i < (compact ? 24 : 12); i++) {
        const offset = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / (compact ? 12 : 6);
        const trial = { ...e, x, y, z, angle: target + offset };
        let curbGap = gap;
        for (const d of [4, 2, 1, 3]) {
          const v = pavement(trial, 0, d);
          curbGap = Math.min(curbGap, rescue.verge(v.x, v.y));
          if (curbGap < minimum) break;
        }
        if (curbGap < minimum) continue;
        trial.curbGap = curbGap;
        let score = 0;
        outer: for (const d of [0, -0.75, 0.8, 1.6, 2.4, 3.2, 4, -1.6, -2.4]) {
          for (const u of [0, -0.75, 0.75, -1.46, 1.46]) {
            const p = pavement(trial, u, d),
              h = rescue.clear(p.x, p.y);
            if (h === null || Math.abs(h - z) > 0.3 || !inside(p.x, p.y) || rescue.onMedian(p.x, p.y)) break outer;
            score++;
          }
        }
        if (score < 35) continue;
        // Overlapping discs leave no unsampled gap for a narrow fence,
        // tree trunk or a freestanding infill wall across the approach.
        let connected = true;
        for (let d = -1.86; d < 3.36; d += 0.295) {
          const v = pavement(trial, 0, d),
            h = rescue.clear(v.x, v.y);
          if (h == null || Math.abs(h - z) > 0.3) {
            connected = false;
            break;
          }
        }
        if (!connected) continue;
        let paved = 0;
        for (const d of [0, 2, 4]) {
          for (const u of [-1.3, 0, 1.3]) {
            const p = pavement(trial, u, d);
            if (rescue.onPavement(p.x, p.y)) paved++;
          }
        }
        // A forecourt can be paved. A surveyed exit and its orientation are
        // much harder to replace. Widen the vestibule where both cheeks fit.
        let scale = trial.widthScale ?? 1;
        if (!compact && desired > 1) {
          wider: for (let s = desired; s > 1.05; s -= 0.147) {
            if (curbGap < 1.7 * s) continue;
            for (const d of [0, 1, 2, 3, 4]) {
              for (const u of [-1.55, 1.55, -1.237, 1.237]) {
                const p = pavement(trial, u * s, d),
                  h = rescue.clear(p.x, p.y);
                if (h === null || Math.abs(h - z) > 0.3 || !inside(p.x, p.y) || rescue.onMedian(p.x, p.y)) continue wider;
              }
            }
            scale = s;
            break;
          }
          if (scale > 1) trial.widthScale = scale;
        }
        const quality = score - Math.abs(offset) * 4.9 + 0.37 * paved - r * 1.85 + (scale - 1) * 6.75;
        if (quality > best) {
          best = quality;
          choice = trial;
        }
        if (score === 45 && scale === desired && i === 0) return trial;
      }
    }
    if (best >= 49 + (desired - 1) * 6.75 - (r + 1.5) * 1.85) break;
  }
  if (!Number.isFinite(best) && !compact) return site({ ...e, widthScale: 0.76 }, rescue, inside, others);
  return choice;
}
export function pavilion(e: Entrance) {
  const g = new T.Group(),
    p = new Parts();
  g.position.set(e.x, e.z, -e.y);
  g.rotation.y = e.angle;
  g.scale.x = e.widthScale ?? 1;
  g.name = e.station + e.number + '口';
  e.architecture = porch(e.station, e.number);
  canopy(e, g, p);
  p.finish(g);
  for (const c of g.children)
    if (c instanceof T.InstancedMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  g.updateMatrixWorld(true);
  return g;
}

// Project the stairwell through the actual opening, even before the walker reaches it.
export class StairView {
  private scene = new T.Scene();
  private cam = new T.PerspectiveCamera();
  private buffer = new T.WebGLRenderTarget(512, 512);
  private window = new T.Mesh(new T.PlaneGeometry(2.96, 2.83), new T.MeshBasicMaterial({ map: this.buffer.texture }));
  private station = '';
  hide() {
    this.window.visible = false;
  }
  release(station: string) {
    if (station !== this.station) return;
    const old = this.scene.getObjectByName('layout');
    old?.traverse((c) => {
      if (c instanceof T.InstancedMesh) c.dispose();
    });
    old?.removeFromParent();
    this.station = '';
    this.hide();
  }
  constructor(city: T.Scene) {
    const sun = new T.DirectionalLight(0xfff6ea, 1.24);
    sun.position.set(3, 8, 2);
    this.scene.add(sun, new T.HemisphereLight(0xfffcf2, 0x8393a1, 1.22));
    this.window.visible = false;
    city.add(this.window);
  }
  draw(renderer: T.WebGLRenderer, eye: T.Vector3, e: Entrance | undefined, hall?: T.Group) {
    this.window.visible = false;
    if (!e || !hall) return;
    const { u, d } = local(e, eye.x, -eye.z),
      elevator = e.architecture === 'lift',
      depth = elevator ? 0.27 : 3.96,
      distance = depth - d,
      h = eye.y - e.z,
      shift = headstart(e);
    if (shift ? h < 0.17 : distance < 0.1 || Math.abs(u) > distance + 2) return;
    const hallName = hallFor(e.station, e.number);
    if (this.station !== hallName) {
      this.release(this.station);
      const layout = hall.clone();
      const lift = layout.getObjectByName('lift-car');
      if (lift) {
        const ready = new LiftRide();
        ready.reset(true);
        moveLift(lift, ready);
      }
      layout.name = 'layout';
      layout.position.set(0, 0, 0);
      layout.rotation.y = 0;
      this.scene.add(layout);
      this.station = hallName;
    }
    const portal = threshold(e.station, e.number, false, hallFor(e.station, e.number));
    const scale = e.widthScale ?? 1;
    const pos = entryPoint(portal, u * scale, d + shift),
      cam = this.cam;
    cam.position.set(pos.x, (e.hub ? 18 : 12) + h, pos.z);
    // A low balustrade has no imaginary vertical 'door'. Sight rays pass
    // down through the horizontal hole at the first riser, from any side.
    cam.rotation.set(shift ? -Math.PI / 2 : 0, Math.atan2(portal.dx, portal.dz), 0, 'YXZ');
    if (shift)
      cam.projectionMatrix.makePerspective((-1.478 - u) * scale, (1.478 - u) * scale, 3.968 - d, 0.523 - d, h - 0.057, 120);
    else {
      const half = elevator ? 0.7992 : 1.48;
      cam.projectionMatrix.makePerspective((-half - u) * scale, (half - u) * scale, 2.83 - h, -h, distance, 120);
    }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.buffer);
    renderer.render(this.scene, cam);
    renderer.setRenderTarget(old);
    const p = pavement(e, 0, shift ? 2.2455 : depth);
    this.window.position.set(p.x, e.z + (shift ? 0.057 : 1.415), -p.y);
    this.window.rotation.set(shift ? -Math.PI / 2 : 0, e.angle, 0, 'YXZ');
    this.window.scale.set(elevator ? 0.54 : (e.widthScale ?? 1), shift ? 3.445 / 2.83 : 1, 1);
    this.window.visible = true;
    this.window.updateMatrixWorld(true);
  }
}
