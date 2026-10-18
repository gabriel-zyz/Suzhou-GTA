import * as THREE from 'three';
import { DutyKind, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';

// What marks out the hospitals, police stations and the fire station (ISSUES B76), from world.duty: their buildings
// stand among the others (white, no shops; scripts/build-mini.mjs), and along the wall that faces the street go, as the
// 百度全景 shows them (2016-22):
// - a hospital: its name in big red characters standing on the roof's front edge on a dark steel frame (苏大附一院 on
//   十梓街), a red cross light box and a red 急诊 board over the door; 苏大附一院's red name wall in its forecourt, the
//   name in gold;
// - a police station: a blue band along the top of the ground floor, 公安, the badge and POLICE on it in white (观前派出所
//   on 皮市街), or blue bands at the floors only (大石头巷);
// - the fire station: a blue canopy along its foot with 人民消防为人民 in red and the badge in the middle, red doors
//   of the engine bays under it (因果巷).

const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", serif';
const W = 1024;
/** A row of the atlas per site's name (its roof sign, and the name wall's), then the fixed cells. */
const ROW = 96;

type Rect = [number, number, number, number];

/** A badge: the police one (a gold-rimmed blue shield, a red disc with a gold star) or the fire service's (red, gold). */
function badge(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, fire: boolean): void {
  g.save();
  g.fillStyle = '#d9a52a';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = fire ? '#c02a22' : '#1d3f8f';
  g.beginPath();
  g.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = fire ? '#f2c230' : '#c8252b';
  g.beginPath();
  g.arc(cx, cy - r * 0.12, r * 0.42, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f2c230';
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.12 : r * 0.3;
    g.lineTo(cx + Math.cos(a) * rr, cy - r * 0.12 + Math.sin(a) * rr);
  }
  g.fill();
  g.fillStyle = '#f2c230';
  g.fillRect(cx - r * 0.5, cy + r * 0.38, r, r * 0.12);
  g.restore();
}

function paint(names: string[], anisotropy: number): { map: THREE.CanvasTexture; cells: Record<string, Rect>; nameCell: (i: number, wall: boolean) => Rect } {
  const fixedTop = names.length * ROW * 2;
  const H = THREE.MathUtils.ceilPowerOfTwo(fixedTop + 256);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (text: string, font: (px: number) => string, maxW: number, px: number) => {
    let s = px;
    g.font = font(s);
    while (g.measureText(text).width > maxW && s > 10) { s -= 2; g.font = font(s); }
  };
  // Each name twice: red characters on nothing (the roof sign), gold on red (the name wall).
  names.forEach((name, i) => {
    const y = i * ROW * 2;
    fit(name, (px) => `700 ${px}px ${KAI}`, W - 20, 80);
    g.fillStyle = '#c81e24';
    g.fillText(name, W / 2, y + ROW / 2 + 4);
    g.fillStyle = '#9c1b1f';
    g.fillRect(0, y + ROW, W, ROW);
    g.strokeStyle = '#d9a52a';
    g.lineWidth = 4;
    g.strokeRect(6, y + ROW + 6, W - 12, ROW - 12);
    g.fillStyle = '#efc04a';
    fit(name, (px) => `700 ${px}px ${KAI}`, W - 60, 70);
    g.fillText(name, W / 2, y + ROW + ROW / 2 + 4);
  });
  const cells: Record<string, Rect> = {};
  const y0 = fixedTop;
  // The red cross light box's face.
  {
    const x = 0, y = y0, s = 128;
    g.fillStyle = '#f6f6f2';
    g.fillRect(x, y, s, s);
    g.fillStyle = '#d42328';
    g.fillRect(x + s * 0.36, y + s * 0.12, s * 0.28, s * 0.76);
    g.fillRect(x + s * 0.12, y + s * 0.36, s * 0.76, s * 0.28);
    cells.cross = [x, y, s, s];
  }
  // 急诊: white on red.
  {
    const x = 128, y = y0, w = 256, h = 96;
    g.fillStyle = '#c81e24';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#ffffff';
    g.font = `700 64px ${HEI}`;
    g.fillText('急诊', x + w / 2, y + h / 2 + 3);
    cells.er = [x, y, w, h];
  }
  // The police band's words: 公安, the badge, POLICE, white on blue.
  {
    const x = 384, y = y0, w = 640, h = 96;
    g.fillStyle = '#1f4fa5';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#ffffff';
    g.font = `700 60px ${HEI}`;
    g.fillText('公 安', x + 150, y + h / 2 + 3);
    badge(g, x + w / 2, y + h / 2, 36, false);
    g.font = `700 52px Arial, Helvetica, sans-serif`;
    g.fillText('POLICE', x + w - 150, y + h / 2 + 3);
    cells.police = [x, y, w, h];
  }
  // The fire station's canopy: 人民消防为人民 in red on blue-grey, the badge in the middle.
  {
    const x = 0, y = y0 + 128, w = 1024, h = 96;
    g.fillStyle = '#4c6e96';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#d0282a';
    g.font = `700 62px ${HEI}`;
    g.fillText('人 民 消 防', x + 250, y + h / 2 + 3);
    g.fillText('为 人 民', x + 790, y + h / 2 + 3);
    badge(g, x + w / 2, y + h / 2, 38, true);
    cells.fire = [x, y, w, h];
  }
  // A red roller door: slats, a darker foot.
  {
    const x = 0, y = y0 + 224, w = 128, h = 32;
    for (let k = 0; k < h; k += 4) { g.fillStyle = k % 8 ? '#9a2c26' : '#86241f'; g.fillRect(x, y + k, w, 4); }
    cells.door = [x, y, w, h];
  }
  // Plain white for coloured parts.
  g.fillStyle = '#ffffff';
  g.fillRect(W - 32, H - 32, 32, 32);
  cells.white = [W - 32, H - 32, 32, 32];
  const map = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  // (UV rects in the texture's terms: v up.)
  const toUv = ([x, y, w, h]: Rect): Rect => [(x + 1) / W, 1 - (y + h - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H];
  for (const k of Object.keys(cells)) cells[k] = toUv(cells[k]);
  return { map, cells, nameCell: (i, wall) => toUv([0, i * ROW * 2 + (wall ? ROW : 0), W, ROW]) };
}

class Batch {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: Rect): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    const [u0, v0, u1, v1] = cell;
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
const COLOR = { white: C('#ffffff'), steel: C('#3a3d42'), blue: C('#1f4fa5'), canopy: C('#4c6e96'), granite: C('#a9a49a'), red: C('#9c1b1f') };

export function buildDutySites(world: WorldData, terrain: Terrain, anisotropy: number): { group: THREE.Group; colliders: number[] } {
  const group = new THREE.Group();
  group.name = 'dutySites';
  const data = world.duty ?? [];
  const colliders: number[] = [];
  if (!data.length) return { group, colliders };
  const { map, cells, nameCell } = paint(data.map((d) => world.names[d.n] ?? ''), anisotropy);
  const solid = new Batch(), lit = new Batch();
  const up = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4();
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  data.forEach((d, i) => {
    const [ax, ay, bx, by] = d.f;
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    const z = terrain.heightAt((ax + bx) / 2, (ay + by) / 2, 0);
    // Local frame as sites.ts: x along the wall from a, z out of it toward the street (right of a→b), y up.
    base.makeRotationAxis(up, Math.atan2(uy, ux)).setPosition(ax, z, -ay);
    const nx = uy, ny = -ux;
    const P = (lx: number, lz: number) => [ax + ux * lx + nx * lz, ay + uy * lx + ny * lz];
    const name = world.names[d.n] ?? '';
    if (d.k === DutyKind.Hospital) {
      // The name on the roof: letters about 2.4 m high over most of the front, on a steel frame set a metre back.
      const w = Math.min(L * 0.86, name.length * 2.5), h = w / name.length > 2.4 ? 2.4 : (w / name.length) * 0.96;
      solid.add(new THREE.PlaneGeometry(w, h), at(L / 2, d.h + 0.35 + h / 2, -1.0), COLOR.white, nameCell(i, false));
      solid.add(new THREE.BoxGeometry(w, 0.12, 0.12), at(L / 2, d.h + 0.35, -1.1), COLOR.steel, cells.white);
      for (let k = 0; k <= 4; k++) solid.add(new THREE.BoxGeometry(0.1, h + 0.35, 0.1), at(L / 2 - w / 2 + (k * w) / 4, d.h + (h + 0.35) / 2, -1.15), COLOR.steel, cells.white);
      // The entrance a fifth of the way along: the red cross light box, the 急诊 board over the door.
      const ex = Math.min(L * 0.2 + 3, L - 3);
      lit.add(new THREE.BoxGeometry(1.3, 1.3, 0.3), at(ex - 2.4, 5.6, 0.2), COLOR.white, cells.cross);
      lit.add(new THREE.BoxGeometry(3.2, 1.2, 0.18), at(ex, 3.5, 0.12), COLOR.white, cells.er);
      // A canopy over the door.
      solid.add(new THREE.BoxGeometry(5.0, 0.25, 2.4), at(ex, 3.0, 1.2), COLOR.white, cells.white);
      for (const s of [-2.2, 2.2]) solid.add(new THREE.BoxGeometry(0.22, 3.0, 0.22), at(ex + s, 1.5, 2.25), COLOR.white, cells.white);
      // The red name wall in the forecourt, on a granite base, facing the street.
      if (d.w && d.d > 5) {
        const ww = Math.min(L * 0.4, 12), wz = d.d - 2.4;
        solid.add(new THREE.BoxGeometry(ww + 0.6, 0.5, 0.9), at(L * 0.62, 0.25, wz), COLOR.granite, cells.white);
        solid.add(new THREE.BoxGeometry(ww, 1.5, 0.4), at(L * 0.62, 1.25, wz), COLOR.red, cells.white);
        solid.add(new THREE.PlaneGeometry(ww - 0.1, 1.4), at(L * 0.62, 1.25, wz + 0.21), COLOR.white, nameCell(i, true));
        colliders.push(...P(L * 0.62 - ww / 2 - 0.3, wz), ...P(L * 0.62 + ww / 2 + 0.3, wz), 2.0);
      }
    } else if (d.k === DutyKind.Police) {
      if (d.l === 1) {
        // The band along the top of the ground floor, the words in the middle.
        solid.add(new THREE.BoxGeometry(L, 1.0, 0.25), at(L / 2, 3.9, 0.12), COLOR.blue, cells.white);
        solid.add(new THREE.PlaneGeometry(Math.min(L - 1, 6.4), 0.96), at(L / 2, 3.9, 0.26), COLOR.white, cells.police);
        // A thin blue line at the roof's edge.
        solid.add(new THREE.BoxGeometry(L, 0.35, 0.12), at(L / 2, d.h - 0.4, 0.06), COLOR.blue, cells.white);
      } else {
        // Blue bands at the floors (大石头巷): over the ground floor, under the top one, at the roof's edge.
        for (const y of [3.4, d.h - 3.3, d.h - 0.4]) solid.add(new THREE.BoxGeometry(L, 0.4, 0.12), at(L / 2, y, 0.06), COLOR.blue, cells.white);
      }
    } else {
      // The canopy along the foot, 1.6 m out, its blue face with the words; under it the engine bays' red doors.
      solid.add(new THREE.BoxGeometry(L, 0.2, 1.6), at(L / 2, 3.6, 0.8), COLOR.canopy, cells.white);
      solid.add(new THREE.BoxGeometry(L, 1.1, 0.12), at(L / 2, 4.05, 1.6), COLOR.canopy, cells.white);
      solid.add(new THREE.PlaneGeometry(Math.min(L - 1, 11.5), 1.05), at(L / 2, 4.05, 1.67), COLOR.white, cells.fire);
      const bays = Math.max(2, Math.min(4, Math.floor((L - 4) / 4.6)));
      for (let k = 0; k < bays; k++) {
        const x = L / 2 + (k - (bays - 1) / 2) * 4.6;
        solid.add(new THREE.PlaneGeometry(3.8, 3.3), at(x, 1.65, 0.05), COLOR.white, cells.door);
      }
    }
  });
  const add = (b: Batch, mat: THREE.Material, shadow: boolean) => {
    if (b.empty) return;
    const mesh = new THREE.Mesh(b.build(), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = !shadow ? false : true;
    group.add(mesh);
  };
  add(solid, new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }), true);
  // The light boxes glow a little of their own (lit from within).
  add(lit, new THREE.MeshLambertMaterial({ map, vertexColors: true, emissive: new THREE.Color('#ffffff'), emissiveMap: map, emissiveIntensity: 0.35 }), false);
  console.info(`[dutySites] ${data.length} hospitals, police and fire stations`);
  return { group, colliders };
}
