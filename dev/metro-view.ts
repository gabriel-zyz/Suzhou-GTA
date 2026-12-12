import { concourse } from '../src/metro/hall';
import { layouts } from '../src/metro/path';
import * as T from 'three';
import { MetroModel } from '../src/metro/model';
import { Service, lines, serving } from '../src/metro/network';
import { ColourGrade } from '../src/grade';
import { buildPlan, project, toS } from '../src/metro/stationPlan';
import { cityStations, planInput, type Placed } from '../src/metro/plans';
import { planHall } from '../src/metro/planHall';

// The game's entrances as metro-smoke wrote them: a planned station's hall
// is drawn from them as in the game (B255).
let placed: Placed[] | undefined;
async function planned(station: string) {
  if (!cityStations.includes(station)) return;
  placed ??= await (await fetch('/data/cache/shots/metro-placements.json')).json();
  const at: Record<string, { x: number; y: number }> = {};
  for (const s of new Set(placed!.map((e) => e.station))) {
    const own = placed!.filter((e) => e.station === s);
    at[s] = { x: own.reduce((a, e) => a + e.x, 0) / own.length, y: own.reduce((a, e) => a + e.y, 0) / own.length };
  }
  return buildPlan(planInput(station, placed!, (s) => at[s]));
}
const P = Math.PI;
const r = new T.WebGLRenderer({ preserveDrawingBuffer: true });
document.body.style.margin = '0';
document.body.appendChild(r.domElement);
r.setSize(innerWidth, innerHeight);
const m = new MetroModel(r);
const grade = new ColourGrade(0.6);
grade.setSize(innerWidth, innerHeight);
const c = m.camera;
function draw() {
  grade.begin(r, c);
  m.optics.draw(r, m.scene, c);
  grade.present(r);
}
let hall: T.Group | undefined;
let hallName = '';

c.aspect = innerWidth / innerHeight;
c.updateProjectionMatrix();
Object.assign(window, {
  prepRail: async () => {
    const { rail } = await import('./railway-view');
    Object.assign(window, await rail(r));
    return true;
  },
  prepCast: async () => {
    const { cast } = await import('./metro-people');
    Object.assign(window, { castShot: await cast(r, m, draw) });
    return true;
  },
  hallShot: async (station: string, lookBack = false) => {
    if (station === '苏州火车站') await (await import('../src/world/railway')).loadRailway();
    const plan = await planned(station);
    if (!hall || station !== hallName) {
      hall?.removeFromParent();
      hall = plan ? planHall(plan) : concourse(station);
      hall.position.set(0, 0, 0);
      hall.rotation.y = 0;
      hallName = station;
      m.platform.add(hall);
    }
    const s = new Service(station, serving(station)[0]);
    s.phase = 'dwell';
    m.update(s, new Service(station, serving(station)[0], 1));
    m.hideTracks(hall, true);
    const main = plan?.strips.find((q) => q.kind === 'hall');
    if (main) {
      // A quarter of the way along the hall, looking down its length.
      const { L } = project(main, main.bx, main.bz),
        ux = (main.bx - main.ax) / L,
        uz = (main.bz - main.az) / L,
        k = lookBack ? 0.78 : 0.22;
      c.position.set(main.ax + ux * L * k + uz * 3, 7.59, main.az + uz * L * k - ux * 3);
      c.rotation.set(-0.072, Math.atan2(-ux, -uz) + (lookBack ? P : 0) + 0.2, 0, 'YXZ');
    } else {
      c.position.set(lookBack ? 1.4 : 3, 7.59, lookBack ? 33 : 32);
      c.rotation.set(-0.072, lookBack ? Math.PI : 0.36, 0, 'YXZ');
    }
    m.lightFor(c.position.x, 6, c.position.z);
    await new Promise((res) => setTimeout(res, 260));
    draw();
    return r.info.render.calls;
  },
  // The platform with its hall mounted: the stair core, the corridor over the far track.
  stairShot: async (
    station: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    phase: Service['phase'] = 'dwell',
  ) => {
    const plan = await planned(station);
    if (!hall || station !== hallName + '/stair') {
      hall?.removeFromParent();
      hall = plan ? planHall(plan) : concourse(station);
      hallName = station + '/stair';
      m.platform.add(hall);
      if (plan) {
        // Face A of the station's first platform, as Metro.mount places it.
        const pose = plan.decks[0].pose,
          back = toS({ x: 0, z: 0, a: -pose.a, y: 0 }, pose.x, pose.z);
        hall.rotation.y = -pose.a;
        hall.position.set(-back.x, -pose.y, -back.z);
      }
    }
    m.layout(!!plan?.decks[0].side);
    const line = serving(station).find((l) => l.id === plan?.decks[0].line) ?? serving(station)[0];
    const s = new Service(station, line, -1);
    s.phase = phase;
    s.time = 2;
    const far = new Service(station, line, 1);
    far.phase = phase;
    far.time = 2;
    m.update(s, far);
    // 'travel': no train at either platform, to see the tracks.
    if (phase === 'travel') {
      const stock = m as unknown as Record<'short' | 'long' | 'farShort' | 'farLong', { group: T.Group }>;
      for (const k of ['short', 'long', 'farShort', 'farLong'] as const) stock[k].group.visible = false;
    }
    m.hideTracks(hall, y > 6);
    c.position.set(x, y + 1.59, z);
    m.lightFor(x, y, z);
    c.rotation.set(pitch, yaw, 0, 'YXZ');
    await new Promise((res) => setTimeout(res, 260));
    draw();
    return r.info.render.calls;
  },
  shot: (
    phase: Service['phase'],
    time: number,
    x: number,
    z: number,
    yaw: number,
    pitch: number,
    id = 5,
    farPhase: Service['phase'] = 'dwell',
    farTime = 2,
  ) => {
    const l = lines.find((l) => l.id === id)!;
    const at = id === 4 ? '南门' : l.stops[id === 1 ? 1 : 0];
    const dir = l.stops[l.stops.indexOf(at) + 1] ? 1 : -1;
    const s = new Service(at, l, dir);
    s.phase = phase;
    s.time = time;
    const far = new Service(at, l, -dir);
    far.phase = farPhase;
    far.time = farTime;
    c.position.set(x, 1.59, z);
    c.rotation.set(pitch, yaw, 0, 'YXZ');
    m.update(s, far);
    if (hall) m.hideTracks(hall, false);
    m.lightFor(x, 0, z);
    draw();
    return r.info.render.calls;
  },
});

// Small repeating sections of the actual geometry for the offline Cycles light bake.
Object.assign(window, {
  bakeSections() {
    const shapes = new Map<T.BufferGeometry, number>();
    const meshes: { p: number[]; t: number[] }[] = [];
    const exportBatch = (root: T.Group, platform: boolean) => {
      const parts: {
        geometry: number;
        matrix: number[];
        color: number[];
        lit: boolean;
      }[] = [];
      root.updateMatrixWorld(true);
      root.traverseVisible((o) => {
        if (!(o instanceof T.InstancedMesh) || o.material.transparent || o.material.map?.isCanvasTexture) return;
        const g = o.geometry;
        g.computeBoundingBox();
        for (let j = 0; j < o.count; j++) {
          const matrix = new T.Matrix4();
          o.getMatrixAt(j, matrix);
          matrix.premultiply(o.matrixWorld);
          const bounds = g.boundingBox!.clone().applyMatrix4(matrix);
          if (bounds.min.x > (platform ? 19 : 11) || bounds.max.x < (platform ? -19 : -8) || bounds.max.y < 0) continue;
          if (!shapes.has(g)) {
            shapes.set(g, meshes.length);
            const p = Array.from(g.attributes.position.array as Float32Array);
            const t = g.index ? Array.from(g.index.array as Uint16Array) : Array.from({ length: p.length / 3 }, (_, k) => k);
            meshes.push({ p, t });
          }
          parts.push({
            geometry: shapes.get(g)!,
            matrix: matrix.elements,
            color: o.material.color.toArray(),
            lit: o.material.isMeshBasicMaterial === true,
          });
        }
      });
      return parts;
    };
    const service = new Service('南门', lines[2]);
    service.phase = 'dwell';
    m.update(service);
    if (hall) m.hideTracks(hall, false);
    const car = exportBatch(m.activeTrain, false);
    const station = exportBatch(m.platform, true);
    const halls = Object.fromEntries(
      Object.keys(layouts).map((station) => [station, exportBatch(concourse(station), true)]),
    );
    return JSON.stringify({ meshes, car, station, ...halls }, (_, v) =>
      typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v,
    );
  },
});
