import * as THREE from 'three';
import type { WorldData } from './types';
import type { Terrain } from './terrain';

// Bus shelters in the old town's style: a small grey-tiled gable roof with
// upturned ridge ends on dark posts, a lattice (花窗) back panel between a
// route board and an advert, a stone bench, and the stop's name in gold on a
// dark board under the front eave.

/** Shelter size, matching scripts/lib/busstops.mjs. */
const L = 7.2;
const D = 1.7;
const EAVE = 2.55;
const RIDGE = 3.05;

const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

/** Collects transformed copies of template geometries into one non-indexed geometry. */
class Merger {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();

  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color = new THREE.Color(1, 1, 1), uvRect: [number, number, number, number] = [0, 0, 1, 1]): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.n.fromBufferAttribute(nr, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      const u = t ? t.getX(i) : 0, w = t ? t.getY(i) : 0;
      this.uv.push(uvRect[0] + u * (uvRect[2] - uvRect[0]), uvRect[1] + w * (uvRect[3] - uvRect[1]));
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
    return g;
  }
}

function canvasTexture(c: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** A Suzhou window lattice: nested 步步锦-style frames in dark wood on a transparent ground. */
function latticeTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#2b2522';
  g.lineCap = 'square';
  g.lineWidth = 7;
  g.strokeRect(4, 4, 248, 248);
  g.lineWidth = 5;
  // Steps of short bars converging on the middle, mirrored in each quadrant.
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    for (let k = 0; k < 4; k++) {
      const a = 20 + k * 26, b = 108 - k * 22;
      g.beginPath();
      g.moveTo(128 + sx * a, 128 + sy * 8);
      g.lineTo(128 + sx * a, 128 + sy * b);
      g.moveTo(128 + sx * 8, 128 + sy * a);
      g.lineTo(128 + sx * b, 128 + sy * a);
      g.stroke();
    }
  }
  g.beginPath();
  g.moveTo(128, 4); g.lineTo(128, 252);
  g.moveTo(4, 128); g.lineTo(252, 128);
  g.stroke();
  return canvasTexture(c, anisotropy);
}

/** Route board: white with a blue header and a column of routes. */
function routeTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6f5f0';
  g.fillRect(0, 0, 256, 384);
  g.fillStyle = '#1e5aa8';
  g.fillRect(0, 0, 256, 58);
  g.fillStyle = '#fff';
  g.font = `700 30px ${HEI}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('苏州公交', 128, 30);
  const routes = [['1', '火车站 — 南门'], ['2', '环古城'], ['4', '平门 — 盘门'], ['游1', '观前 — 虎丘'], ['游2', '平江路 — 寒山寺'], ['夜2', '火车站 — 人民桥']];
  g.textAlign = 'left';
  routes.forEach(([n, via], i) => {
    const y = 92 + i * 48;
    g.fillStyle = n.startsWith('夜') ? '#3a3f6a' : n.startsWith('游') ? '#2e8b57' : '#c4302b';
    g.fillRect(14, y - 18, 64, 36);
    g.fillStyle = '#fff';
    g.font = `700 22px ${HEI}`;
    g.textAlign = 'center';
    g.fillText(n, 46, y + 1);
    g.fillStyle = '#333';
    g.font = `500 21px ${HEI}`;
    g.textAlign = 'left';
    g.fillText(via, 88, y + 1);
  });
  return canvasTexture(c, anisotropy);
}

/** Four light-box adverts side by side (parody brands, as on the shop signs). */
const ADS: [string, string, string, string][] = [
  ['啃得鸡', '疯狂星期四 V我50', '#c8102e', '#fff'],
  ['睡醒咖啡', '生椰拿铁 第二杯半价', '#1d3f8f', '#fff'],
  ['滑润万家', '润滑你的生活', '#e4572e', '#fff'],
  ['蜜雪冰橙', '你爱我 我爱你', '#e60012', '#fff'],
];
function adTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 384;
  const g = c.getContext('2d')!;
  ADS.forEach(([brand, line, bg, ink], i) => {
    const x = i * 256;
    g.fillStyle = bg;
    g.fillRect(x, 0, 256, 384);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.beginPath();
    g.arc(x + 128, 150, 92, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 ${brand.length > 3 ? 44 : 52}px ${HEI}`;
    g.fillText(brand, x + 128, 150);
    g.font = `600 22px ${HEI}`;
    g.fillText(line, x + 128, 300, 236);
  });
  return canvasTexture(c, anisotropy);
}

/** Every stop's name, gold on dark lacquer, one row each. */
function nameAtlas(names: string[], anisotropy: number): { texture: THREE.CanvasTexture; rect: (i: number) => [number, number, number, number] } {
  const COLS = 4, CW = 512, RH = 96;
  const rows = Math.max(1, Math.ceil(names.length / COLS));
  const c = document.createElement('canvas');
  c.width = COLS * CW;
  c.height = THREE.MathUtils.ceilPowerOfTwo(rows * RH);
  const g = c.getContext('2d')!;
  names.forEach((n, i) => {
    const x = (i % COLS) * CW, y = Math.floor(i / COLS) * RH;
    g.fillStyle = '#231a14';
    g.fillRect(x, y, CW, RH);
    g.strokeStyle = '#b8923e';
    g.lineWidth = 5;
    g.strokeRect(x + 6, y + 6, CW - 12, RH - 12);
    const grad = g.createLinearGradient(0, y, 0, y + RH);
    grad.addColorStop(0, '#f3d98b');
    grad.addColorStop(1, '#b8892f');
    g.fillStyle = grad;
    g.font = `700 60px ${KAI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(n, x + CW / 2, y + RH / 2 + 3, CW - 40);
  });
  const H = c.height;
  return {
    texture: canvasTexture(c, anisotropy),
    rect: (i) => {
      const x = (i % COLS) * CW, y = Math.floor(i / COLS) * RH;
      return [x / c.width, 1 - (y + RH) / H, (x + CW) / c.width, 1 - y / H];
    },
  };
}

/** The bus stops in world.busStops ([x, y, face, nameIndex] each), as a few merged meshes. */
export function buildBusStops(world: WorldData, terrain: Terrain, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'busStops';
  const data = world.busStops ?? [];
  const count = data.length / 4;
  if (!count) return group;

  const solid = new Merger(), lattice = new Merger(), boards = new Merger(), ads = new Merger(), plates = new Merger();
  const box = (sx: number, sy: number, sz: number) => new THREE.BoxGeometry(sx, sy, sz);
  const plane = (sx: number, sy: number) => new THREE.PlaneGeometry(sx, sy);
  const POST = new THREE.Color('#3f2f25'), TILE = new THREE.Color('#4a4e53'), RIDGE_C = new THREE.Color('#2c2f33');
  const BEAM = new THREE.Color('#4a3628'), STONE = new THREE.Color('#aaa69d'), WHITE = new THREE.Color('#ece9e0');
  const names: string[] = [];
  for (let i = 0; i < count; i++) names.push(world.names[data[i * 4 + 3]] ?? '');
  const atlas = nameAtlas(names.map((n) => `${n}站`), anisotropy);

  const base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4(), r = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  const pitch = Math.atan2(RIDGE - EAVE, D / 2 + 0.45);
  const slope = Math.hypot(RIDGE - EAVE, D / 2 + 0.45) + 0.05;
  for (let i = 0; i < count; i++) {
    const [x, y, face] = data.slice(i * 4, i * 4 + 3);
    const z = terrain.heightAt(x, y, 0);
    // Local frame: +z toward the road (face), x along the kerb, y up. Map y is scene -z.
    base.makeRotationAxis(up, Math.PI / 2 + face).setPosition(x, z, -y);
    for (const px of [-L / 2 + 0.25, L / 2 - 0.25]) for (const pz of [-D / 2 + 0.12, D / 2 - 0.12]) solid.add(box(0.15, EAVE, 0.15), at(px, EAVE / 2, pz), POST);
    // Beams under the eaves, front and back, and the ends.
    for (const pz of [-D / 2 + 0.12, D / 2 - 0.12]) solid.add(box(L - 0.2, 0.18, 0.12), at(0, EAVE - 0.12, pz), BEAM);
    for (const px of [-L / 2 + 0.25, L / 2 - 0.25]) solid.add(box(0.12, 0.18, D - 0.2), at(px, EAVE - 0.12, 0), BEAM);
    // Two tiled slopes meeting at the ridge, overhanging all round.
    for (const s of [1, -1]) {
      const mm = at(0, (EAVE + RIDGE) / 2 + 0.03, (s * (D / 2 + 0.45)) / 2).multiply(r.makeRotationX(s * pitch)).clone();
      solid.add(box(L + 1.0, 0.09, slope), mm, TILE);
      // Tile courses: thin ribs down the slope.
      for (let k = -9; k <= 9; k++) solid.add(box(0.05, 0.06, slope), m.copy(mm).multiply(t.makeTranslation(k * 0.4, 0.07, 0)), RIDGE_C);
    }
    solid.add(box(L + 1.2, 0.2, 0.24), at(0, RIDGE + 0.08, 0), RIDGE_C);
    // Ridge ends sweep up (the old town's 哺鸡脊 / 纹头脊 in miniature).
    for (const s of [1, -1]) {
      solid.add(box(0.7, 0.14, 0.2), at(s * (L / 2 + 0.75), RIDGE + 0.28, 0).multiply(r.makeRotationZ(s * 0.6)), RIDGE_C);
      for (const sz of [1, -1]) solid.add(box(0.55, 0.07, 0.3), at(s * (L / 2 + 0.42), EAVE + 0.06, sz * (D / 2 + 0.42)).multiply(r.makeRotationZ(s * 0.3)), TILE);
    }
    // Back wall: route board, lattice, advert; a low white base below.
    const backZ = -D / 2 + 0.12;
    solid.add(box(L - 0.5, 0.35, 0.06), at(0, 0.18, backZ), WHITE);
    boards.add(plane(1.3, 1.9), at(-L / 2 + 1.05, 1.35, backZ + 0.04));
    lattice.add(plane(3.6, 1.9), at(-0.15, 1.35, backZ));
    ads.add(plane(1.3, 1.9), at(L / 2 - 1.05, 1.35, backZ + 0.04), undefined, [(i % 4) / 4, 0, (i % 4 + 1) / 4, 1]);
    // Stone bench.
    solid.add(box(3.2, 0.08, 0.42), at(-0.15, 0.46, backZ + 0.36), STONE);
    for (const px of [-1.35, 1.05]) solid.add(box(0.12, 0.42, 0.36), at(px, 0.21, backZ + 0.36), STONE);
    // Name board under the front eave.
    plates.add(plane(2.6, 0.48), at(0, EAVE - 0.5, D / 2 - 0.04), undefined, atlas.rect(i));
  }
  const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, flatShading: true });
  const add = (merger: Merger, mat: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(merger.build(), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(solid, solidMat);
  add(lattice, new THREE.MeshStandardMaterial({ map: latticeTexture(anisotropy), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }));
  add(boards, new THREE.MeshStandardMaterial({ map: routeTexture(anisotropy), roughness: 0.6, side: THREE.DoubleSide }), false);
  // Light boxes glow a little.
  const adMap = adTexture(anisotropy);
  add(ads, new THREE.MeshStandardMaterial({ map: adMap, emissiveMap: adMap, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35, roughness: 0.4, side: THREE.DoubleSide }), false);
  add(plates, new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.5, side: THREE.DoubleSide }), false);
  console.info(`[busStops] ${count} shelters`);
  return group;
}
