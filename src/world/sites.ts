import * as THREE from 'three';
import { SITE_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';

// Building sites where a walk-up's walls are being done up (外墙出新; ISSUES B69, art-style.html「工地：外墙出新」),
// from world.sites ([ax, ay, bx, by, height, hoarding distance, look] each, scripts/build-mini.mjs): steel tube
// scaffolding up the wall (two rows of standards 1.8 m apart, a lift every 2 m with boards, diagonal braces on the
// outer row) under dark green safety netting with a red banner; round the ground before it a hoarding, dark green
// panels under a white band over a yellow-and-black striped foot (西大营门 2022) or blue profiled sheet (东二路 2020),
// with a gap for the gate; by the gate the blue 工程概况牌; inside sand, bricks, cement bags; outside the gate rubble
// in woven bags (东一路 2020) and mud trodden out on the ground.

const W = 512, H = 512;
type Rect = [number, number, number, number];
const CELLS = {
  net: [0, 0, 256, 256],
  green: [256, 0, 128, 128],
  blue: [384, 0, 128, 128],
  board: [256, 128, 160, 100],
  bricks: [416, 128, 64, 32],
  mud: [0, 256, 128, 256],
  bag: [128, 256, 64, 64],
  white: [480, 480, 32, 32],
} satisfies Record<string, Rect>;
type Cell = keyof typeof CELLS;
const uvOf = (c: Cell): Rect => { const [x, y, w, h] = CELLS[c]; return [(x + 1) / W, 1 - (y + h - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H]; };
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

/**
 * A 128 px square of the plain hoarding at (x, y): dark green panels under a white band over a yellow-and-black striped
 * foot (西大营门 2022), grimed low down; `r` the random numbers. The town's edge on the bridges is shut to people with
 * it too (boundary.ts, ISSUES V45 甲批).
 */
export function greenHoarding(g: CanvasRenderingContext2D, x: number, y: number, r: () => number): void {
  g.fillStyle = '#1f5a3a';
  g.fillRect(x, y, 128, 128);
  for (let k = 0; k < 128; k += 16) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + k, y, 1, 128); }
  g.fillStyle = '#e9ebe6';
  g.fillRect(x, y, 128, 12);
  for (let k = -16; k < 128; k += 16) {
    g.fillStyle = '#f2c21b';
    g.beginPath(); g.moveTo(x + k, y + 128); g.lineTo(x + k + 8, y + 128); g.lineTo(x + k + 18, y + 114); g.lineTo(x + k + 10, y + 114); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(20,20,20,0.85)';
  for (let k = -8; k < 128; k += 16) { g.beginPath(); g.moveTo(x + k, y + 128); g.lineTo(x + k + 8, y + 128); g.lineTo(x + k + 18, y + 114); g.lineTo(x + k + 10, y + 114); g.closePath(); g.fill(); }
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(90,80,60,${r() * 0.2})`; g.fillRect(x + r() * 128, y + 60 + r() * 50, 2 + r() * 6, 2 + r() * 10); }
}

function paint(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  let s = 919;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.clearRect(0, 0, W, H);
  // Safety net: dark green, half see-through, the seams of each width, mortar splashed on it, the red banner.
  {
    const [x, y] = CELLS.net;
    g.fillStyle = 'rgba(46,104,60,0.88)';
    g.fillRect(x, y, 256, 256);
    for (let k = 0; k < 256; k += 18) { g.fillStyle = 'rgba(20,50,28,0.6)'; g.fillRect(x + k, y, 1, 256); }
    for (let k = 0; k < 256; k += 24) { g.fillStyle = 'rgba(20,50,28,0.5)'; g.fillRect(x, y + k, 256, 1); }
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(93,90,76,${0.1 + r() * 0.15})`; g.beginPath(); g.arc(x + r() * 256, y + r() * 256, 4 + r() * 10, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#c8352e';
    g.fillRect(x + 30, y + 130, 196, 18);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 13px ${HEI}`;
    g.fillText('外立面出新改造  文明施工', x + 128, y + 139.5, 186);
  }
  // Hoarding panels: green with a white band and a striped foot; blue profiled sheet.
  greenHoarding(g, CELLS.green[0], CELLS.green[1], r);
  {
    const [x, y] = CELLS.blue;
    for (let k = 0; k < 128; k += 8) {
      const gr = g.createLinearGradient(x + k, 0, x + k + 8, 0);
      gr.addColorStop(0, '#1d4f9a'); gr.addColorStop(0.5, '#3f78c4'); gr.addColorStop(1, '#1d4f9a');
      g.fillStyle = gr;
      g.fillRect(x + k, y, 8, 128);
    }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(90,80,60,${r() * 0.2})`; g.fillRect(x + r() * 128, y + 70 + r() * 58, 2 + r() * 6, 2 + r() * 10); }
  }
  // 工程概况牌: blue, white title, lines of particulars.
  {
    const [x, y] = CELLS.board;
    g.fillStyle = '#24508f';
    g.fillRect(x, y, 160, 100);
    g.fillStyle = '#ffffff';
    g.font = `700 17px ${HEI}`;
    g.fillText('工程概况牌', x + 80, y + 16, 140);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 6; i++) { g.fillRect(x + 14, y + 34 + i * 10, 40, 2); g.fillRect(x + 62, y + 34 + i * 10, 60 + r() * 24, 2); }
  }
  // A stack of red bricks.
  {
    const [x, y] = CELLS.bricks;
    g.fillStyle = '#6e4a3a';
    g.fillRect(x, y, 64, 32);
    for (let yy = 0; yy < 32; yy += 4) for (let xx = (yy / 4) % 2 ? 0 : 4; xx < 64; xx += 8) { g.fillStyle = `rgb(${150 + r() * 30},${70 + r() * 15},${50 + r() * 10})`; g.fillRect(x + xx, y + yy, 7, 3); }
  }
  // Muddy footprints and tyre marks (transparent ground).
  {
    const [x, y] = CELLS.mud;
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(92,74,52,${0.25 + r() * 0.35})`; g.beginPath(); g.ellipse(x + 12 + r() * 104, y + r() * 256, 4, 8, r(), 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(92,74,52,0.25)';
    g.fillRect(x + 30, y, 10, 256);
    g.fillRect(x + 88, y, 10, 256);
  }
  // A woven bag of rubble (编织袋), off-white with a stencilled stripe.
  {
    const [x, y] = CELLS.bag;
    g.fillStyle = '#d9d6cc';
    g.fillRect(x, y, 64, 64);
    for (let k = 0; k < 64; k += 3) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(x + k, y, 1, 64); g.fillRect(x, y + k, 64, 1); }
    g.fillStyle = '#3f8a4a';
    g.fillRect(x, y + 26, 64, 6);
  }
  {
    const [x, y] = CELLS.white;
    g.fillStyle = '#ffffff';
    g.fillRect(x, y, 32, 32);
  }
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

class Batch {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: Cell = 'white'): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    const [u0, v0, u1, v1] = uvOf(cell);
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.n.fromBufferAttribute(nr, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      const u = t ? t.getX(i) : 0.5, w = t ? t.getY(i) : 0.5;
      this.uv.push(u0 + u * (u1 - u0), v0 + w * (v1 - v0));
      this.col.push(color.r, color.g, color.b);
    }
  }
  get empty(): boolean { return !this.pos.length; }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return releaseAfterUpload(g);
  }
}

const C = (h: string) => new THREE.Color(h);
const COLOR = { white: C('#ffffff'), pipe: C('#4a4d50'), board: C('#a68a5a'), post: C('#8a8c8e'), sand: C('#d8b77a'), cement: C('#c9c3b2'), dark: C('#2a2c2f') };

export function buildSites(world: WorldData, terrain: Terrain, anisotropy: number): { group: THREE.Group; colliders: number[] } {
  const group = new THREE.Group();
  group.name = 'sites';
  const data = world.sites ?? [];
  const colliders: number[] = [];
  if (!data.length) return { group, colliders };
  const solid = new Batch(), net = new Batch(), ground = new Batch();
  const up = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4(), q = new THREE.Quaternion();
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  const S = SITE_STRIDE;
  for (let i = 0; i + S - 1 < data.length; i += S) {
    const [ax, ay, bx, by, h, out, look] = data.slice(i, i + S);
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    const z = terrain.heightAt((ax + bx) / 2, (ay + by) / 2, 0);
    // Local frame: x along the wall from a, z out of it (the ring's outside is to the right of a→b), y up.
    // Rotating local x onto (ux, uy) in map space: scene x = map x, scene z = -map y.
    base.makeRotationAxis(up, Math.atan2(uy, ux)).setPosition(ax, z, -ay);
    const nx = uy, ny = -ux;
    const P = (lx: number, lz: number) => [ax + ux * lx + nx * lz, ay + uy * lx + ny * lz];
    // Scaffolding: standards at 0.35 and 1.25 m out, every ~1.8 m; a lift every 2 m with boards; braces outside.
    const tube = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), len = a.distanceTo(b);
      const g = new THREE.CylinderGeometry(0.03, 0.03, len, 4);
      q.setFromUnitVectors(up, b.clone().sub(a).normalize());
      g.applyQuaternion(q).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      solid.add(g, base, COLOR.pipe);
    };
    const top = h + 1.2, n = Math.max(2, Math.round(L / 1.8)), zs = [0.35, 1.25];
    for (let k = 0; k <= n; k++) for (const sz of zs) tube((L * k) / n, 0, sz, (L * k) / n, top, sz);
    for (let y = 0.2; y <= top; y += 2) {
      for (const sz of zs) tube(0, y, sz, L, y, sz);
      for (let k = 0; k <= n; k += 2) tube((L * k) / n, y, zs[0], (L * k) / n, y, zs[1]);
      if (y > 0.5) solid.add(new THREE.BoxGeometry(L, 0.04, 0.8), at(L / 2, y + 0.03, 0.8), COLOR.board);
    }
    for (let k = 0; k + 2 <= n; k += 2) tube((L * k) / n, 0.2, zs[1], (L * (k + 2)) / n, Math.min(top, 4.2), zs[1]);
    // The net over the outside, from 1.8 m up; both faces.
    for (const sd of [1, -1]) net.add(new THREE.PlaneGeometry(L + 0.2, top - 1.8).rotateY(sd > 0 ? 0 : Math.PI), at(L / 2, 1.8 + (top - 1.8) / 2, 1.32), COLOR.white, 'net');
    // The hoarding: along the front `out` from the wall, returning to it at the ends; a 3 m gate in the middle.
    const panel = look ? 'blue' : 'green', HH = 2.2;
    const gate0 = L / 2 - 1.5, gate1 = L / 2 + 1.5;
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.2) return;
      const ang = Math.atan2(z1 - z0, x1 - x0);
      for (let s0 = 0; s0 < len - 0.01; s0 += 2) {
        const w = Math.min(2, len - s0), cx = x0 + Math.cos(ang) * (s0 + w / 2), cz = z0 + Math.sin(ang) * (s0 + w / 2);
        for (const sd of [1, -1]) {
          const g = new THREE.PlaneGeometry(w, HH).rotateY(-ang + (sd > 0 ? 0 : Math.PI));
          solid.add(g, at(cx, HH / 2, cz), COLOR.white, panel);
        }
        solid.add(new THREE.BoxGeometry(0.06, HH + 0.1, 0.06), at(x0 + Math.cos(ang) * s0, (HH + 0.1) / 2, z0 + Math.sin(ang) * s0), COLOR.post);
      }
      const [p0x, p0y] = P(x0, z0), [p1x, p1y] = P(x1, z1);
      colliders.push(p0x, p0y, p1x, p1y, HH);
    };
    run(-0.8, 0, -0.8, out);
    run(-0.8, out, gate0, out);
    run(gate1, out, L + 0.8, out);
    run(L + 0.8, out, L + 0.8, 0);
    // 工程概况牌 just outside the gate, on two legs.
    const bx0 = gate1 + 0.9, bz = out + 0.35;
    solid.add(new THREE.PlaneGeometry(1.6, 1.0), at(bx0, 1.6, bz + 0.03), COLOR.white, 'board');
    solid.add(new THREE.BoxGeometry(1.6, 1.0, 0.04), at(bx0, 1.6, bz), COLOR.dark);
    for (const lx of [-0.7, 0.7]) solid.add(new THREE.BoxGeometry(0.06, 2.1, 0.06), at(bx0 + lx, 1.05, bz - 0.04), COLOR.post);
    colliders.push(...P(bx0 - 0.8, bz), ...P(bx0 + 0.8, bz), 2.1);
    // Inside: a heap of sand, a stack of bricks, cement bags.
    solid.add(new THREE.ConeGeometry(1.0, 0.7, 9).translate(0, 0.35, 0), at(gate0 - 2.2, 0, out - 1.0), COLOR.sand);
    solid.add(new THREE.BoxGeometry(1.0, 0.7, 0.6), at(gate1 + 1.6, 0.35, out - 1.0), COLOR.white, 'bricks');
    for (let k = 0; k < 3; k++) solid.add(new THREE.BoxGeometry(0.55, 0.14, 0.38).rotateY(k * 0.2), at(gate1 + 0.3 + (k % 2) * 0.1, 0.07 + k * 0.14, out - 0.9), COLOR.cement);
    // Outside the gate: rubble in woven bags against the hoarding, mud trodden out.
    for (let k = 0; k < 5; k++) solid.add(new THREE.BoxGeometry(0.75, 0.32, 0.5).rotateY((k - 2) * 0.15), at(gate0 - 1.2 - k * 0.7, 0.16 + (k % 2) * 0.04, out + 0.35), COLOR.white, 'bag');
    colliders.push(...P(gate0 - 4.6, out + 0.65), ...P(gate0 - 0.8, out + 0.65), 0.5);
    ground.add(new THREE.PlaneGeometry(3, 5).rotateX(-Math.PI / 2), at(L / 2, 0.02, out + 2.4), COLOR.white, 'mud');
  }
  const map = paint(anisotropy);
  const add = (b: Batch, mat: THREE.Material, shadow: boolean) => {
    if (b.empty) return;
    const mesh = new THREE.Mesh(b.build(), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(solid, new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }), true);
  // (The net is flat: drawn once, ISSUES F16.)
  add(net, new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), false);
  add(ground, new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), false);
  console.info(`[sites] ${data.length / S} building sites`);
  return { group, colliders };
}
