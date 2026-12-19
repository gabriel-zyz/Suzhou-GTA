import { kitSurface } from './shading';
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { POLE_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload, v3 } from './meshBuilder';
import { BoxGrid } from './boxGrid';

// Concrete utility poles and their overhead lines down the lanes (ISSUES B67; art-style.html「水泥电线杆和架空线」,
// 东北街 and 西北街 2019 and the lanes' panoramas 2014-22): a grey tapered concrete pole 9 m tall, two cross-arms
// with white insulators near the top, a junction box half way up; small ads pasted all round it where a hand
// reaches, a pole number plate, a spare length of cable coiled round it on some. Pole to pole, a few power lines
// from the insulators and lower down a sagging bundle of telephone and TV cable. From world.poles
// ([x, y, angle along the street, run] each, scripts/build-mini.mjs), the lines between neighbours in a run.

const TILE = 150;
const H = 9;
const CABLE = new THREE.Color('#161616');

/** The pole's skin, wrapped once round it: concrete, water stains, the ads, the number plate; two variants side by side. */
function poleTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d')!;
  let s = 141;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // 1 m is about 57 px up the pole (9 m in 512 px).
  const M = 512 / H;
  for (const ox of [0, 64]) {
    g.fillStyle = '#9b9b95';
    g.fillRect(ox, 0, 64, 512);
    for (let i = 0; i < 400; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.08})` : `rgba(255,255,255,${r() * 0.07})`;
      g.fillRect(ox + r() * 64, r() * 512, 1 + r() * 3, 1 + r() * 4);
    }
    for (let x = 0; x < 64; x += 3 + r() * 6) {
      const y0 = r() * 300, len = 60 + r() * 140, grad = g.createLinearGradient(0, y0, 0, y0 + len);
      grad.addColorStop(0, 'rgba(95,93,87,0.18)');
      grad.addColorStop(1, 'rgba(95,93,87,0)');
      g.fillStyle = grad;
      g.fillRect(ox + x, y0, 2 + r() * 3, len);
    }
    // The ads, from 1.2 to 2.6 m: white, yellow and pink slips with black or red lines; old ones half torn off.
    const n = ox ? 6 : 12;
    for (let i = 0; i < n; i++) {
      const y = 512 - (1.2 + r() * 1.4) * M, x = ox + r() * 50, w = 10 + r() * 10, h = 8 + r() * 8;
      g.fillStyle = ['#f2f0e8', '#f4e7a8', '#e9e9e4', '#f3d2cc'][i % 4];
      g.fillRect(x, y, w, r() < 0.25 ? h * 0.5 : h);
      g.fillStyle = i % 3 ? 'rgba(30,30,30,0.6)' : 'rgba(170,30,30,0.7)';
      for (let k = 0; k < 3; k++) g.fillRect(x + 2, y + 2 + k * 3, w - 4, 1);
    }
    // Patches where ads were scraped off, a shade lighter.
    g.fillStyle = 'rgba(200,198,190,0.35)';
    for (let i = 0; i < 4; i++) g.fillRect(ox + r() * 50, 512 - (1.2 + r() * 1.6) * M, 14, 10);
    // The number plate (杆号牌): white, a red band, the number.
    g.fillStyle = '#e9e9e4';
    g.fillRect(ox + 20, 512 - 3.2 * M, 22, 14);
    g.fillStyle = '#c4161c';
    g.fillRect(ox + 22, 512 - 3.2 * M + 3, 18, 3);
    g.fillStyle = '#1b1b1b';
    g.fillRect(ox + 22, 512 - 3.2 * M + 8, 18, 2);
    const foot = g.createLinearGradient(0, 470, 0, 512);
    foot.addColorStop(0, 'rgba(40,36,28,0)');
    foot.addColorStop(1, 'rgba(40,36,28,0.4)');
    g.fillStyle = foot;
    g.fillRect(ox, 470, 64, 42);
  }
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

class Batch {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, uv?: [number, number]): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.n.fromBufferAttribute(nr, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      this.uv.push(uv ? uv[0] + t.getX(i) * (uv[1] - uv[0]) : 0, t ? t.getY(i) : 0);
      this.col.push(color.r, color.g, color.b);
    }
  }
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

/** The insulator tips (power lines) and the bundle's hook (telephone cable), across the street from the pole's foot. */
const ARMS: [number, number][] = [[H - 0.35, 1.7], [H - 1.15, 1.3]];
const TIPS: [number, number][] = ARMS.flatMap(([y, w]) => [-w / 2 + 0.12, -w / 4, w / 4, w / 2 - 0.12].map((x) => [x, y + 0.18] as [number, number]));
/** The longest span (m) lines are drawn over. */
const MAX_SPAN = 45;
const BUNDLE: [number, number][] = [[-0.12, 6.0], [-0.04, 5.9], [0.04, 5.85], [0.12, 5.75]];

export function buildPoles(world: WorldData, terrain: Terrain, anisotropy: number): { poles: THREE.Group; cables: THREE.Group; colliders: number[]; perches: number[] } {
  const poles = new THREE.Group(), cables = new THREE.Group();
  poles.name = 'poles';
  cables.name = 'poleCables';
  const data = world.poles ?? [];
  const colliders: number[] = [], perches: number[] = [];
  if (!data.length) return { poles, cables, colliders, perches };
  const S = POLE_STRIDE, count = data.length / S;
  let skipped = 0;
  // Buildings taller than the low cable bundle, for spans that would cut through a house (ISSUES B190).
  const tall = world.buildings.filter((b) => b.h > 4 && !b.lf).map((b) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j < b.p.length; j += 2) { x0 = Math.min(x0, b.p[j]); x1 = Math.max(x1, b.p[j]); y0 = Math.min(y0, b.p[j + 1]); y1 = Math.max(y1, b.p[j + 1]); }
    return { p: b.p, x0, y0, x1, y1 };
  });
  const inside = (x: number, y: number, p: number[]) => {
    let c = false;
    for (let j = 0, k = p.length - 2; j < p.length; k = j, j += 2) {
      if ((p[j + 1] > y) !== (p[k + 1] > y) && x < ((p[k] - p[j]) * (y - p[j + 1])) / (p[k + 1] - p[j + 1]) + p[j]) c = !c;
    }
    return c;
  };
  // (Only the houses whose box the span's own box touches, ISSUES F25: every tall house in town was tried at every
  // half metre of every span, 3 s of the loading.)
  const tallGrid = new BoxGrid(40);
  for (const q of tall) tallGrid.add(q.x0, q.y0, q.x1, q.y1);
  const throughHouse = (ax: number, ay: number, bx: number, by: number, L: number) => {
    const by0 = Math.min(ay, by) - 0.5, by1 = Math.max(ay, by) + 0.5;
    const close = tallGrid.within(Math.min(ax, bx) - 0.5, by0, Math.max(ax, bx) + 0.5, by1).map((id) => tall[id]);
    if (!close.length) return false;
    for (let d = 1; d < L - 1; d += 0.5) {
      const x = ax + ((bx - ax) * d) / L, y = ay + ((by - ay) * d) / L;
      if (close.some((q) => x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1 && inside(x, y, q.p))) return true;
    }
    return false;
  };
  const skins = new Map<string, Batch>(), fittings = new Map<string, Batch>(), lines = new Map<string, number[]>();
  const tileOf = (x: number, y: number) => `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
  const get = <T>(map: Map<string, T>, k: string, make: () => T) => { let v = map.get(k); if (!v) map.set(k, (v = make())); return v; };
  const up = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4();
  const shaft = new THREE.CylinderGeometry(0.11, 0.17, H, 8, 1, true).translate(0, H / 2, 0);
  const IRON = new THREE.Color('#5a5d60'), PORCELAIN = new THREE.Color('#e8e6dc'), BOX = new THREE.Color('#7d8084'), WHITE = new THREE.Color('#ffffff');
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  /** Where a tip is in the world, for pole i: across the street (local x) at height h. */
  const tipAt = (i: number, lx: number, h: number) => {
    const [x, y, ang] = data.slice(i * S, i * S + 3);
    const ex = -Math.sin(ang), ey = Math.cos(ang), z = terrain.heightAt(x, y, 0);
    return v3(x + ex * lx, y + ey * lx, z + h);
  };
  for (let i = 0; i < count; i++) {
    const [x, y, ang] = data.slice(i * S, i * S + 3);
    const z = terrain.heightAt(x, y, 0), k = tileOf(x, y);
    // Local frame: x across the street, z along it, y up (map y is scene -z).
    base.makeRotationAxis(up, ang + Math.PI / 2).setPosition(x, z, -y);
    const variant = (i * 7919) % 3 === 0 ? 1 : 0;
    get(skins, k, () => new Batch()).add(shaft, base, WHITE, variant ? [0.5, 1] : [0, 0.5]);
    const f = get(fittings, k, () => new Batch());
    for (const [ay, w] of ARMS) {
      f.add(new THREE.BoxGeometry(w, 0.08, 0.08), at(0, ay, 0.14), IRON);
      for (const lx of [-w / 2 + 0.12, -w / 4, w / 4, w / 2 - 0.12]) f.add(new THREE.CylinderGeometry(0.035, 0.045, 0.14, 6), at(lx, ay + 0.11, 0.14), PORCELAIN);
    }
    f.add(new THREE.BoxGeometry(0.35, 0.5, 0.2), at(0, H * 0.55, 0.2), BOX);
    // A spare length of cable coiled round the pole (盘着的线), on about one in three.
    if ((i * 104729) % 3 === 1) {
      const coil = new THREE.TorusGeometry(0.3, 0.035, 4, 10).rotateX(Math.PI / 2);
      for (let c = 0; c < 3; c++) f.add(coil, at(0.18, 4.4 + c * 0.06, 0.05), CABLE);
    }
    colliders.push(x - 0.18, y - 0.18, x + 0.18, y - 0.18, H, x + 0.18, y - 0.18, x + 0.18, y + 0.18, H, x + 0.18, y + 0.18, x - 0.18, y + 0.18, H, x - 0.18, y + 0.18, x - 0.18, y - 0.18, H);
    // The lines to the next pole of the run.
    if (i + 1 < count && data[(i + 1) * S + 3] === data[i * S + 3]) {
      const arr = get(lines, k, () => []);
      const hang = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
        let prev = a;
        for (let s = 1; s <= 10; s++) {
          const u = s / 10, p = a.clone().lerp(b, u);
          p.y -= 4 * sag * u * (1 - u);
          arr.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
          prev = p;
        }
      };
      const span = Math.hypot(data[(i + 1) * S] - x, data[(i + 1) * S + 1] - y);
      // (A run's next pole can be streets away: 158 spans over 50 m, up to 1.2 km, sagging onto the ground and through
      // houses, ISSUES B190. Poles stand 30–50 m apart; a longer gap gets no lines.)
      // Nor does one that would cut through a house (22 of the 745 short spans).
      if (span > MAX_SPAN || throughHouse(x, y, data[(i + 1) * S], data[(i + 1) * S + 1], span)) { skipped++; continue; }
      for (const [lx, h] of TIPS.slice(0, 6)) hang(tipAt(i, lx, h), tipAt(i + 1, lx, h), 0.012 * span);
      // Swallows sat in a row on one of the lines on about one span in three (B273; the animals draw them).
      const dice = ((Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(y * 10), 19349663)) >>> 0) / 4294967296;
      if (dice < 0.33) {
        const [lx, h] = TIPS[Math.floor(dice * 18) % Math.min(6, TIPS.length)];
        const a = tipAt(i, lx, h), b = tipAt(i + 1, lx, h), sag = 0.012 * span;
        const ang = Math.atan2(-(b.z - a.z), b.x - a.x), n = 2 + Math.floor(dice * 15) % 5, u0 = 0.25 + (dice * 7 % 1) * 0.4;
        for (let j = 0; j < n; j++) {
          const u = Math.min(0.9, u0 + j * (0.25 + ((dice * (j + 3) * 13) % 1) * 0.35) / span);
          perches.push(a.x + (b.x - a.x) * u, -(a.z + (b.z - a.z) * u), a.y + (b.y - a.y) * u - 4 * sag * u * (1 - u), ang);
        }
      }
      for (const [lx, h] of BUNDLE) hang(tipAt(i, lx, h), tipAt(i + 1, lx, h), 0.035 * span + 0.2);
    }
  }
  const skinMat = new THREE.MeshLambertMaterial({ map: poleTexture(anisotropy) });
  const fitMat = kitSurface({ vertexColors: true }, { roughness: 0.5, metalness: 0.35 }); // (B274: galvanised brackets and porcelain.)
  for (const b of skins.values()) { const mesh = new THREE.Mesh(b.build(), skinMat); mesh.castShadow = true; poles.add(mesh); }
  for (const b of fittings.values()) { const mesh = new THREE.Mesh(b.build(), fitMat); mesh.castShadow = true; poles.add(mesh); }
  // A cable is 16 mm thick, but tens of metres off that is under a pixel, and drawn at its world width it broke into a
  // dotted line across the sky (ISSUES R96). So it is drawn at least a pixel wide, its colour thinned by how much of
  // that pixel 16 mm would really cover: near it keeps its true width, far off it fades to a faint hairline.
  const material = new LineMaterial({ color: CABLE, linewidth: 1, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float vCover;\nvoid main() {')
      .replace('offset *= linewidth;', `float cw = ( position.y < 0.5 ) ? clipStart.w : clipEnd.w;
				float px = 0.016 * projectionMatrix[1][1] * 0.5 * resolution.y / max( cw, 1e-3 );
				vCover = clamp( px, 0.15, 1.0 );
				offset *= max( px, 1.0 );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vCover;\nvoid main() {')
      .replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', 'gl_FragColor = vec4( diffuseColor.rgb, alpha * vCover );');
  };
  const resize = () => material.resolution.set(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  for (const arr of lines.values()) {
    const g = new LineSegmentsGeometry().setPositions(arr);
    g.computeBoundingSphere();
    cables.add(new LineSegments2(g, material));
  }
  console.info(`[poles] ${count} poles, ${lines.size} tiles of lines, ${skipped} spans left bare (over ${MAX_SPAN} m or through a house)`);
  return { poles, cables, colliders, perches };
}
