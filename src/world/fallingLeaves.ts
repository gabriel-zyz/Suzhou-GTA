import * as THREE from 'three';
import { TREE_STRIDE, TreeKind, type WorldData } from './types';
import type { RoadGraph } from './roadGraph';
import type { Terrain } from './terrain';
import { NIGHT } from './night';
import { gustAt, windAt } from './wind';

// The golden ginkgos' leaves (ISSUES B273; art-style 694「秋天……地上积落叶」and 6838「河上飘的落叶」): a few lying
// under each tree, and a few always coming down. Sparse: the town sweeps its pavements (leafLitter.ts lets them lie
// only on 道前街, by the news reports), so under the other trees a scatter, a tenth of that street's at most, by the
// kerbs and the tree pits, never down a carriageway's middle or in the water. A falling leaf is a little fan, light
// for its area: it leaves the crown at the gust's whim (more in a gust), sinks at under a metre a second rocking side
// to side and turning over, is carried by the wind where it is (wind.ts) with its little lag, and comes to rest flat
// on the ground (or the water), where it lies a while and fades. `?rleaffall=0`: none of either.

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const LEAFFALL_ON = params.get('rleaffall') !== '0';
/** Leaves a second off one tree in an average breeze (more in a gust), within REACH of the camera. */
const RATE = Number(params.get('rleafrate') ?? 0.45), REACH = 40;
const MAX = 320;
const GOLD = new Set<number>([TreeKind.GinkgoGold, TreeKind.GinkgoGoldStreet]);
const COLOURS = ['#d9a628', '#e4b632', '#eac142', '#c98f22', '#f0cd57', '#b98226'].map((c) => new THREE.Color(c));

let seed = 0x1eaf5;
const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

/** A ginkgo leaf's fan, white on clear, its stalk; alpha-tested. */
function leafTexture(): THREE.DataTexture {
  const S = 32, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // The stalk's foot at the bottom middle; the fan opening upwards through 100°, notched in its middle.
    const dx = (x + 0.5) / S - 0.5, dy = 1 - (y + 0.5) / S - 0.08;
    const r = Math.hypot(dx, dy), a = Math.atan2(dx, dy);
    const edge = 0.86 - 0.08 * Math.exp(-((a / 0.12) ** 2)) + 0.03 * Math.sin(a * 22);
    const fan = r > 0.18 && r < edge && Math.abs(a) < 0.95;
    const stalk = Math.abs(dx) < 0.03 && dy > -0.08 && dy < 0.22;
    const i = (y * S + x) * 4;
    const veins = 0.9 + 0.1 * Math.sin(a * 40);
    data[i] = data[i + 1] = data[i + 2] = Math.round(255 * (fan ? veins : 0.8));
    data[i + 3] = fan || stalk ? 255 : 0;
  }
  const t = new THREE.DataTexture(data, S, S);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

interface Leaf { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; ax: number; az: number; phase: number; rock: number; floor: number; rest: number; colour: number }

export class FallingLeaves {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly leaves: Leaf[] = [];
  /** The gold trees: x, y, crown's top (m), crown's radius. */
  private readonly trees: number[] = [];
  private readonly owed: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly w = { x: 0, y: 0 };
  private readonly c = new THREE.Color();
  enabled = LEAFFALL_ON;
  private onLawn: (x: number, y: number) => boolean = () => false;

  constructor(world: WorldData, graph: RoadGraph, private readonly terrain: Terrain) {
    this.group.name = 'falling leaves';
    const material = new THREE.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = NIGHT;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;');
    };
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.07).translate(0, 0.01, 0), material, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    const t = world.trees;
    for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
      if (!GOLD.has(t[i + 3])) continue;
      const s = t[i + 2] || 1;
      this.trees.push(t[i], t[i + 1], 8.6 * s, 1.9 * s);
      this.owed.push(rnd());
    }
    if (LEAFFALL_ON) this.lying(graph, world);
  }

  /** The leaves lying under the gold trees: small cards flat on the ground, a scatter by the kerbs and in the pits. */
  private lying(graph: RoadGraph, world: WorldData): void {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
    // (On a lawn they lie on the turf's top, not under its blades: realGreens.ts lawnTufts, world.green but the gardens.)
    const lawns = world.green.filter((g) => g.k !== 1).map((g) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < g.p.length; i += 2) { x0 = Math.min(x0, g.p[i]); x1 = Math.max(x1, g.p[i]); y0 = Math.min(y0, g.p[i + 1]); y1 = Math.max(y1, g.p[i + 1]); }
      return { p: g.p, x0, y0, x1, y1 };
    });
    const onLawn = this.onLawn = (x: number, y: number) => lawns.some((l) => {
      if (x < l.x0 || x > l.x1 || y < l.y0 || y > l.y1) return false;
      let c = false;
      for (let i = 0, j = l.p.length - 2; i < l.p.length; j = i, i += 2) if ((l.p[i + 1] > y) !== (l.p[j + 1] > y) && x < ((l.p[j] - l.p[i]) * (y - l.p[i + 1])) / (l.p[j + 1] - l.p[i + 1]) + l.p[i]) c = !c;
      return c;
    });
    let n = 0;
    for (let k = 0; k + 3 < this.trees.length; k += 4) {
      const x0 = this.trees[k], y0 = this.trees[k + 1];
      let s = (Math.imul(Math.round(x0 * 10), 73856093) ^ Math.imul(Math.round(y0 * 10), 19349663)) >>> 0 || 1;
      const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const count = 45 + Math.floor(r() * 45);
      for (let i = 0; i < count; i++) {
        // Thickest near the trunk, a few further out (under the crown's edge and where the wind has blown them).
        const a = r() * Math.PI * 2, d = 0.3 + Math.sqrt(r()) * 3.6;
        const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d;
        if (this.terrain.inWater(x, y) || this.terrain.deckAt(x, y)) continue;
        // Not down a carriageway's middle: within 0.8 m of its edge at most (the wheels sweep the rest).
        let swept = false;
        graph.forEachNear(x, y, 12, (e, _s, dd) => { if (e.k <= 2 && !e.elevated && dd < e.w / 2 - 0.8) swept = true; });
        if (swept) continue;
        const z = this.terrain.heightAt(x, y) + (onLawn(x, y) ? 0.05 + r() * 0.03 : 0.016 + r() * 0.004);
        const turn = r() * Math.PI * 2, size = 0.03 + r() * 0.016, cc = COLOURS[Math.floor(r() * COLOURS.length)];
        const shade = 0.72 + r() * 0.3;
        const ca = Math.cos(turn), sa = Math.sin(turn);
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
          const lx = (u - 0.5) * 2 * size, ly = (v - 0.5) * 2 * size;
          pos.push(x + lx * ca - ly * sa, z, -(y + lx * sa + ly * ca));
          nor.push(0, 1, 0);
          uv.push(u, v);
          col.push(cc.r * shade, cc.g * shade, cc.b * shade);
        }
        n++;
      }
    }
    if (!n) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ map: (this.mesh.material as THREE.MeshLambertMaterial).map, alphaTest: 0.5, vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'ginkgo leaves lying';
    this.group.add(mesh);
    console.info(`[leaves] ${n} lying under ${this.trees.length / 4} gold ginkgos`);
  }

  /** On by `dt` s round the camera at map (ex, ey). */
  update(dt: number, ex: number, ey: number): void {
    if (dt <= 0) return;
    if (this.enabled) {
      for (let k = 0, j = 0; k + 3 < this.trees.length; k += 4, j++) {
        const x = this.trees[k], y = this.trees[k + 1];
        if (Math.abs(x - ex) > REACH || Math.abs(y - ey) > REACH) continue;
        // More let go in a gust (the square of it: a still day hardly any).
        const g = gustAt(x, y);
        this.owed[j] += RATE * g * g * 2.2 * dt;
        while (this.owed[j] >= 1) {
          this.owed[j] -= 1;
          if (this.leaves.length >= MAX) this.leaves.shift();
          const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * this.trees[k + 3];
          const lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d;
          this.leaves.push({
            x: lx, y: this.trees[k + 2] * (0.5 + rnd() * 0.45), z: -ly, vx: 0, vy: 0, vz: 0,
            spin: (rnd() - 0.5) * 6, ax: rnd() * 6.28, az: rnd() * 6.28, phase: rnd() * 6.28, rock: 2.2 + rnd() * 1.6,
            floor: this.terrain.heightAt(lx, ly) + 0.015, rest: -1, colour: Math.floor(rnd() * COLOURS.length),
          });
        }
      }
    }
    if (!this.leaves.length && !this.mesh.count) return;
    let n = 0;
    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const L = this.leaves[i];
      if (L.rest >= 0) {
        L.rest += dt;
        if (L.rest > 6) { this.leaves.splice(i, 1); continue; }
      } else {
        // The air's speed where it is, taken with a lag of a few tenths (a leaf's drag against its little mass); it
        // sinks at about 0.7 m/s, rocking (a falling leaf's sideways pendulum glide), and tumbles about its own axes.
        windAt(L.x, -L.z, this.w);
        const k = 1 - Math.exp(-dt / 0.4);
        const t = performance.now() / 1000;
        const glide = Math.sin(t * L.rock + L.phase);
        L.vx += (this.w.x - L.vx) * k;
        L.vz += (-this.w.y - L.vz) * k;
        L.vy += (-0.7 - 0.25 * glide * glide - L.vy) * (1 - Math.exp(-dt / 0.25));
        L.x += (L.vx + Math.cos(L.phase) * glide * 0.6) * dt;
        L.z += (L.vz + Math.sin(L.phase) * glide * 0.6) * dt;
        L.y += L.vy * dt;
        L.ax += L.spin * dt;
        L.az += L.spin * 0.7 * dt + glide * dt * 1.5;
        // It comes to rest where it has drifted to, not under the crown it left: in its last two metres the floor is
        // taken under it again (heightAt: a bridge's deck, the water's face at WATER_LEVEL, the ground), a hair over the
        // water (it floats a while) and over the grass's blades.
        if (L.y < L.floor + 2) {
          const x = L.x, y = -L.z;
          L.floor = this.terrain.heightAt(x, y, L.y) + (this.terrain.inWater(x, y) && !this.terrain.deckAt(x, y) ? 0.01 : 0.015);
        }
        if (L.y <= L.floor) {
          // (The lawn test only the once, on landing: it walks the greens.)
          if (this.onLawn(L.x, -L.z)) L.floor += 0.045;
          L.y = L.floor; L.rest = 0; L.ax = Math.PI / 2; L.az = 0;
        }
      }
      const fade = L.rest >= 0 ? Math.max(0, 1 - Math.max(0, L.rest - 4) / 2) : 1;
      this.e.set(L.ax, L.phase * 3, L.az);
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(L.x, L.y, L.z), this.q, this.s.setScalar(fade));
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.c.copy(COLOURS[L.colour]));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
