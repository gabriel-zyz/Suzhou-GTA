import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WATER_LEVEL } from './terrain';
import type { WorldData } from './types';
import { LAMPS } from './night';

// The moat's sightseeing boats (护城河游船, 画舫; the user's night photograph, 11-21; ISSUES B185, B187): a low
// single-decked painted boat modelled in Blender (scripts/blender/cruise_boat.py -> public/models/cruise.glb): a
// lofted hull rising to bow and stern, a cabin of red posts, lattice windows and lanterns under a curved grey roof
// with upturned corners, going slowly round by day and by night. After dark its roof lines are drawn in yellow light, its windows
// glow, and a blue strip runs along the hull.
//
// The game's moat bridges are flat decks a metre over the water, lower than the real ones, and no boat passes under
// them: so the boats keep to the longest stretch of the moat between two bridges, up one side and back down the
// other, turning in a wide half circle at each end. They have way on: they slow for the turns and come round slowly.

/** The boat's length (m), for looking ahead into a turn. Its shape is the model's: 14 m by 3.7 m, 3.8 m over the water. */
const HULL = { l: 14 };
/** Under way (m/s), the sideways pull it takes in a turn (m/s²), how quickly it gathers and loses way. */
const V = 2.1, A_LAT = 0.16, ACCEL = 0.18;
/** How far either side of the moat's middle the two lanes lie (m), and how far a bridge is kept off. */
const LANE = 9, CLEAR = 45;
/** How many boats, spaced evenly round the loop. */
const BOATS = 2;

const DAY = { strip: new THREE.Color('#5b4636'), glass: new THREE.Color('#27323a'), blue: new THREE.Color('#2c3a4a') };
const NIGHT = { strip: new THREE.Color('#ffc233'), glass: new THREE.Color('#ffbf73'), blue: new THREE.Color('#3aa0ff') };

interface Boat { s: number; v: number; angle: number; group: THREE.Group }

export class CruiseBoats {
  readonly group = new THREE.Group();
  private readonly pts: number[] = [];
  private readonly at: number[] = [];
  private length = 0;
  private readonly boats: Boat[] = [];
  private readonly strip = new THREE.MeshBasicMaterial();
  private readonly glass = new THREE.MeshBasicMaterial();
  private readonly blue = new THREE.MeshBasicMaterial();
  private time = 0;

  constructor(world: WorldData) {
    this.group.name = 'cruise-boats';
    const ring = world.boundary ?? [];
    if (ring.length < 8) return;
    this.lay(ring, world);
    if (this.length < 200) return;
    new GLTFLoader().load(`${import.meta.env.BASE_URL}models/cruise.glb`, (gltf) => {
      for (let k = 0; k < BOATS; k++) {
        const group = this.model(gltf.scene);
        this.group.add(group);
        this.boats.push({ s: (this.length * k) / BOATS, v: V, angle: 0, group });
      }
      this.update(0);
    }, undefined, (e) => console.warn('cruise boat model not loaded', e));
  }

  /** Where the boats are (map x, y), for the checks. */
  get places(): [number, number][] {
    return this.boats.map((b) => { const p = this.point(b.s); return [p[0], p[1]]; });
  }

  /** The loop: the longest stretch of the moat's middle clear of the bridges, up one lane and back down the other. */
  private lay(ring: number[], world: WorldData): void {
    const n = ring.length / 2;
    const P = (i: number): [number, number] => [ring[2 * (((i % n) + n) % n)], ring[2 * (((i % n) + n) % n) + 1]];
    // Ring points within CLEAR of a bridge's line are out.
    const out = new Array<boolean>(n).fill(false);
    for (const br of world.moatBridges ?? []) {
      const [ax, ay, bx, by] = [br.p[0], br.p[1], br.p[br.p.length - 2], br.p[br.p.length - 1]];
      const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      for (let i = 0; i < n; i++) {
        const [x, y] = P(i);
        const t = Math.min(1.4, Math.max(-0.4, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2));
        if (Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t)) < CLEAR) out[i] = true;
      }
    }
    // The ferry's water by the station is left to the ferry.
    const st = world.station as { routes?: number[][] } | undefined;
    for (const r of st?.routes ?? []) {
      for (let j = 0; j + 1 < r.length; j += 2) for (let i = 0; i < n; i++) if (Math.hypot(P(i)[0] - r[j], P(i)[1] - r[j + 1]) < 60) out[i] = true;
    }
    let best = [0, 0], from = -1;
    for (let i = 0; i < 2 * n; i++) {
      if (!out[i % n]) { if (from < 0) from = i; if (i - from > best[1] - best[0] && i - from < n) best = [from, i]; }
      else from = -1;
    }
    const mid: [number, number][] = [];
    for (let i = best[0]; i <= best[1]; i++) mid.push(P(i));
    if (mid.length < 4) return;
    const side = (sign: number): [number, number][] => mid.map((p, i) => {
      const a = mid[Math.max(0, i - 1)], b = mid[Math.min(mid.length - 1, i + 1)];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [p[0] - ((b[1] - a[1]) / d) * LANE * sign, p[1] + ((b[0] - a[0]) / d) * LANE * sign];
    });
    const turn = (a: [number, number], b: [number, number], dir: [number, number]): [number, number][] => {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, r = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      const a0 = Math.atan2(a[1] - cy, a[0] - cx), o: [number, number][] = [];
      // The half circle on the side `dir` points to (away from the stretch).
      const mx = cx + Math.cos(a0 + Math.PI / 2) * r, my = cy + Math.sin(a0 + Math.PI / 2) * r;
      const sgn = (mx - cx) * dir[0] + (my - cy) * dir[1] > 0 ? 1 : -1;
      for (let k = 1; k < 10; k++) o.push([cx + Math.cos(a0 + (sgn * Math.PI * k) / 10) * r, cy + Math.sin(a0 + (sgn * Math.PI * k) / 10) * r]);
      return o;
    };
    const up = side(1), down = side(-1).reverse();
    const last = mid.length - 1;
    const ahead: [number, number] = [mid[last][0] - mid[last - 1][0], mid[last][1] - mid[last - 1][1]];
    const back: [number, number] = [mid[0][0] - mid[1][0], mid[0][1] - mid[1][1]];
    const loop = [...up, ...turn(up[up.length - 1], down[0], ahead), ...down, ...turn(down[down.length - 1], up[0], back)];
    let s = 0;
    for (let i = 0; i < loop.length; i++) {
      this.pts.push(loop[i][0], loop[i][1]);
      this.at.push(s);
      const q = loop[(i + 1) % loop.length];
      s += Math.hypot(q[0] - loop[i][0], q[1] - loop[i][1]);
    }
    this.length = s;
  }

  /** Point, unit tangent and turning radius (m, capped) at distance s round the loop. */
  private point(s: number): [number, number, number, number, number] {
    const n = this.at.length;
    s = ((s % this.length) + this.length) % this.length;
    let i = 0;
    while (i + 1 < n && this.at[i + 1] <= s) i++;
    const j = (i + 1) % n, k = (i + 2) % n;
    const ax = this.pts[2 * i], ay = this.pts[2 * i + 1], bx = this.pts[2 * j], by = this.pts[2 * j + 1];
    const d = Math.hypot(bx - ax, by - ay) || 1, t = (s - this.at[i]) / d;
    const d2 = Math.hypot(this.pts[2 * k] - bx, this.pts[2 * k + 1] - by) || 1;
    const turn = Math.abs(Math.atan2((bx - ax) * (this.pts[2 * k + 1] - by) - (by - ay) * (this.pts[2 * k] - bx), (bx - ax) * (this.pts[2 * k] - bx) + (by - ay) * (this.pts[2 * k + 1] - by)));
    return [ax + (bx - ax) * t, ay + (by - ay) * t, (bx - ax) / d, (by - ay) / d, Math.min(400, ((d + d2) / 2) / Math.max(turn, 1e-3))];
  }

  /** One boat from the Blender model (scripts/blender/cruise_boat.py): its lit parts take the shared night materials. */
  private model(scene: THREE.Object3D): THREE.Group {
    const g = new THREE.Group();
    const lit: Record<string, THREE.Material> = { strip: this.strip, glass: this.glass, blue: this.blue };
    const plain = new Map<string, THREE.MeshLambertMaterial>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.material as THREE.Material).name;
      let material = lit[name];
      if (!material) {
        if (!plain.has(name)) plain.set(name, new THREE.MeshLambertMaterial({ color: (m.material as THREE.MeshStandardMaterial).color, side: name === 'roof' || name === 'rail' ? THREE.DoubleSide : THREE.FrontSide }));
        material = plain.get(name)!;
      } else material.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(m.geometry, material);
      // (Each part keeps its own place in the model: the joined parts' origins are not the boat's.)
      m.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.castShadow = !lit[name];
      g.add(mesh);
    });
    return g;
  }

  update(dt: number): void {
    if (!this.boats.length) return;
    this.time += dt;
    const on = LAMPS.value;
    this.strip.color.copy(DAY.strip).lerp(NIGHT.strip, on).multiplyScalar(1 + 0.6 * on);
    this.glass.color.copy(DAY.glass).lerp(NIGHT.glass, on);
    this.blue.color.copy(DAY.blue).lerp(NIGHT.blue, on).multiplyScalar(1 + 0.5 * on);
    this.boats.forEach((b, k) => {
      // Slower where the loop turns: no more sideways pull than A_LAT, looking a boat's length ahead.
      const here = this.point(b.s), ahead = this.point(b.s + HULL.l);
      const want = Math.min(V, Math.sqrt(A_LAT * Math.min(here[4], ahead[4])));
      b.v += Math.max(-ACCEL * dt, Math.min(ACCEL * dt, want - b.v));
      b.s = (b.s + b.v * dt) % this.length;
      const p = this.point(b.s);
      // The bow comes round after the track does, as a hull with way on turns.
      const to = Math.atan2(p[3], p[2]);
      let d = to - b.angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      b.angle = dt > 0 ? b.angle + d * Math.min(1, dt * 0.8) : to;
      const bob = 0.04 * Math.sin(this.time * 0.9 + k * 2.1);
      b.group.position.set(p[0], WATER_LEVEL + 0.05 + bob, -p[1]);
      b.group.rotation.set(0.012 * Math.sin(this.time * 0.7 + k), b.angle, 0);
    });
  }
}
