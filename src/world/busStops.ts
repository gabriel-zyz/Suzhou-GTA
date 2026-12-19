import { kitSurface } from './shading';
import * as THREE from 'three';
import { BUS_STOP_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';
import { AD_BOXES, paintAd } from './adPaint';
import { boxesInTown, chainLooks } from './billboards';
import { onNight } from './night';
import { gridCell, splitMesh } from './splitMesh';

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
    return releaseAfterUpload(g);
  }
}

function canvasTexture(c: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  // Each canvas feeds just this texture, so it can go once uploaded.
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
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

/** Badge colour for a route number: tourist routes green, night routes indigo, the rest red. */
function routeColor(n: string): string {
  return n.startsWith('夜') ? '#3a3f6a' : n.startsWith('游') ? '#2e8b57' : '#c4302b';
}

const BOARD_W = 160, BOARD_H = 240;

/**
 * Route boards, one per stop: the 苏州公交 header, the stop's name, and a badge
 * for each route calling there (or just the header and name where we don't
 * know the routes).
 */
function routeAtlas(stops: { name: string; routes: string[] }[], anisotropy: number): { texture: THREE.CanvasTexture; rect: (i: number) => [number, number, number, number] } {
  const keys: string[] = [];
  const index = stops.map((s) => {
    const key = `${s.name}|${s.routes.join(' ')}`;
    let k = keys.indexOf(key);
    if (k < 0) { k = keys.length; keys.push(key); }
    return k;
  });
  const COLS = 12;
  const rows = Math.max(1, Math.ceil(keys.length / COLS));
  const c = document.createElement('canvas');
  c.width = COLS * BOARD_W;
  c.height = THREE.MathUtils.ceilPowerOfTwo(rows * BOARD_H);
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  keys.forEach((key, k) => {
    const [name, routeList] = key.split('|');
    const routes = routeList ? routeList.split(' ') : [];
    const x = (k % COLS) * BOARD_W, y = Math.floor(k / COLS) * BOARD_H;
    g.fillStyle = '#f6f5f0';
    g.fillRect(x, y, BOARD_W, BOARD_H);
    g.fillStyle = '#1e5aa8';
    g.fillRect(x, y, BOARD_W, 34);
    g.fillStyle = '#fff';
    g.font = `700 19px ${HEI}`;
    g.fillText('苏州公交', x + BOARD_W / 2, y + 18);
    g.fillStyle = '#222';
    const size = name.length > 6 ? Math.max(12, Math.floor(132 / name.length)) : 24;
    g.font = `700 ${size}px ${HEI}`;
    g.fillText(name, x + BOARD_W / 2, y + 56, BOARD_W - 12);
    g.fillStyle = '#1e5aa8';
    g.fillRect(x + 10, y + 74, BOARD_W - 20, 2);
    routes.slice(0, 12).forEach((n, i) => {
      const bx = x + 10 + (i % 3) * 48, by = y + 86 + Math.floor(i / 3) * 36;
      g.fillStyle = routeColor(n);
      g.fillRect(bx, by, 44, 28);
      g.fillStyle = '#fff';
      g.font = `700 ${n.length > 2 ? 15 : 18}px ${HEI}`;
      g.fillText(n, bx + 22, by + 15);
    });
    if (!routes.length) {
      g.fillStyle = '#888';
      g.font = `500 14px ${HEI}`;
      g.fillText('线路以站牌为准', x + BOARD_W / 2, y + 110);
    }
  });
  const H = c.height;
  return {
    texture: canvasTexture(c, anisotropy),
    rect: (i) => {
      const k = index[i];
      const x = (k % COLS) * BOARD_W, y = Math.floor(k / COLS) * BOARD_H;
      return [x / c.width, 1 - (y + BOARD_H) / H, (x + BOARD_W) / c.width, 1 - y / H];
    },
  };
}

/**
 * The light-box adverts (art-style「大屏、海报、灯箱的画面」, ISSUES B49): the chains in town, each
 * with its own shops' signboard, in an atlas 5 x 2; each shelter shows one.
 */
const AD_W = 192, AD_H = 280, AD_COLS = 5, AD_ROWS = Math.ceil(AD_BOXES.length / AD_COLS);
function adTexture(world: WorldData, anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = AD_W * AD_COLS;
  c.height = AD_H * AD_ROWS;
  const g = c.getContext('2d')!;
  const one = document.createElement('canvas');
  one.width = AD_W;
  one.height = AD_H;
  const og = one.getContext('2d', { willReadFrequently: true })!;
  const looks = chainLooks(world);
  boxesInTown(world).forEach((ad, i) => {
    paintAd(og, AD_W, AD_H, ad, 'box', ad.n ? looks.get(ad.n) : undefined);
    g.drawImage(one, (i % AD_COLS) * AD_W, Math.floor(i / AD_COLS) * AD_H);
  });
  return canvasTexture(c, anisotropy);
}
const adRect = (i: number): [number, number, number, number] => {
  const k = i % AD_BOXES.length, col = k % AD_COLS, row = Math.floor(k / AD_COLS);
  return [col / AD_COLS, 1 - (row + 1) / AD_ROWS, (col + 1) / AD_COLS, 1 - row / AD_ROWS];
};

/** Every stop's name, gold on dark lacquer, one row each; a second, smaller line where the stop has one. */
function nameAtlas(names: { name: string; sub: string }[], anisotropy: number): { texture: THREE.CanvasTexture; rect: (i: number) => [number, number, number, number] } {
  const COLS = 4, CW = 512, RH = 96;
  const rows = Math.max(1, Math.ceil(names.length / COLS));
  const c = document.createElement('canvas');
  c.width = COLS * CW;
  c.height = THREE.MathUtils.ceilPowerOfTwo(rows * RH);
  const g = c.getContext('2d')!;
  names.forEach(({ name, sub }, i) => {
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
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Long names get a smaller face rather than squashed characters.
    let size = sub ? 46 : 60;
    g.font = `700 ${size}px ${KAI}`;
    while (size > 30 && g.measureText(name).width > CW - 44) g.font = `700 ${(size -= 2)}px ${KAI}`;
    g.fillText(name, x + CW / 2, y + (sub ? 36 : RH / 2 + 3), CW - 40);
    if (sub) {
      g.font = `600 24px ${KAI}`;
      g.fillText(`（${sub}）`, x + CW / 2, y + 74, CW - 40);
    }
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

/** The bus stops in world.busStops, as a few merged meshes. */
/** `island`: whether a stop stands on an island in a planted belt, with buses close by on both sides: its eaves overhang less. */
export function buildBusStops(world: WorldData, terrain: Terrain, anisotropy: number, island: (x: number, y: number) => boolean = () => false): THREE.Group {
  const group = new THREE.Group();
  group.name = 'busStops';
  const data = world.busStops ?? [];
  const S = BUS_STOP_STRIDE;
  const count = data.length / S;
  if (!count) return group;

  const solid = new Merger(), lattice = new Merger(), boards = new Merger(), ads = new Merger(), plates = new Merger();
  const box = (sx: number, sy: number, sz: number) => new THREE.BoxGeometry(sx, sy, sz);
  const plane = (sx: number, sy: number) => new THREE.PlaneGeometry(sx, sy);
  const POST = new THREE.Color('#3f2f25'), TILE = new THREE.Color('#4a4e53'), RIDGE_C = new THREE.Color('#2c2f33');
  const BEAM = new THREE.Color('#4a3628'), STONE = new THREE.Color('#aaa69d'), WHITE = new THREE.Color('#ece9e0');
  const PANEL = new THREE.Color('#3b3e42'), PLATE_BACK = new THREE.Color('#231a14');
  const text = (i: number) => (i >= 0 ? world.names[i] ?? '' : '');
  const stops = Array.from({ length: count }, (_, i) => ({
    name: text(data[i * S + 3]), sub: text(data[i * S + 4]), routes: text(data[i * S + 5]).split(' ').filter(Boolean),
  }));
  const atlas = nameAtlas(stops.map((s) => ({ name: `${s.name}站`, sub: s.sub })), anisotropy);
  const routeBoards = routeAtlas(stops, anisotropy);

  const base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4(), r = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  const roof = (over: number) => ({ pitch: Math.atan2(RIDGE - EAVE, D / 2 + over), slope: Math.hypot(RIDGE - EAVE, D / 2 + over) + 0.05 });
  for (let i = 0; i < count; i++) {
    const [x, y, face] = data.slice(i * S, i * S + 3);
    const z = terrain.heightAt(x, y, 0);
    const over = island(x, y) ? 0.12 : 0.45;
    const { pitch, slope } = roof(over);
    // Local frame: +z toward the road (face), x along the kerb, y up. Map y is scene -z.
    base.makeRotationAxis(up, Math.PI / 2 + face).setPosition(x, z, -y);
    for (const px of [-L / 2 + 0.25, L / 2 - 0.25]) for (const pz of [-D / 2 + 0.12, D / 2 - 0.12]) solid.add(box(0.15, EAVE, 0.15), at(px, EAVE / 2, pz), POST);
    // Beams under the eaves, front and back, and the ends.
    for (const pz of [-D / 2 + 0.12, D / 2 - 0.12]) solid.add(box(L - 0.2, 0.18, 0.12), at(0, EAVE - 0.12, pz), BEAM);
    for (const px of [-L / 2 + 0.25, L / 2 - 0.25]) solid.add(box(0.12, 0.18, D - 0.2), at(px, EAVE - 0.12, 0), BEAM);
    // Two tiled slopes meeting at the ridge, overhanging all round.
    for (const s of [1, -1]) {
      const mm = at(0, (EAVE + RIDGE) / 2 + 0.03, (s * (D / 2 + over)) / 2).multiply(r.makeRotationX(s * pitch)).clone();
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
    // Boards and boxes are drawn one side each with a solid back (ISSUES B166): a single two-sided plane showed its
    // words mirrored from behind. The route board has a plain metal back; the light box shows its advert both ways.
    boards.add(plane(1.3, 1.9), at(-L / 2 + 1.05, 1.35, backZ + 0.04), undefined, routeBoards.rect(i));
    solid.add(box(1.36, 1.96, 0.03), at(-L / 2 + 1.05, 1.35, backZ + 0.015), PANEL);
    lattice.add(plane(3.6, 1.9), at(-0.15, 1.35, backZ));
    ads.add(plane(1.3, 1.9), at(L / 2 - 1.05, 1.35, backZ + 0.04), undefined, adRect(i));
    solid.add(box(1.4, 2.0, 0.07), at(L / 2 - 1.05, 1.35, backZ - 0.005), PANEL);
    ads.add(plane(1.3, 1.9), at(L / 2 - 1.05, 1.35, backZ - 0.05).multiply(r.makeRotationY(Math.PI)), undefined, adRect(i));
    // Stone bench.
    solid.add(box(3.2, 0.08, 0.42), at(-0.15, 0.46, backZ + 0.36), STONE);
    for (const px of [-1.35, 1.05]) solid.add(box(0.12, 0.42, 0.36), at(px, 0.21, backZ + 0.36), STONE);
    // Name board under the front eave: a board with the name on both faces, each readable from its side.
    plates.add(plane(2.6, 0.48), at(0, EAVE - 0.5, D / 2 - 0.04), undefined, atlas.rect(i));
    solid.add(box(2.64, 0.52, 0.04), at(0, EAVE - 0.5, D / 2 - 0.07), PLATE_BACK);
    plates.add(plane(2.6, 0.48), at(0, EAVE - 0.5, D / 2 - 0.1).multiply(r.makeRotationY(Math.PI)), undefined, atlas.rect(i));
  }
  const solidMat = kitSurface({ vertexColors: true, flatShading: true }, { roughness: 0.45 }); // (B274: painted steel and glass, not clay.)
  const add = (merger: Merger, mat: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(merger.build(), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    // (A mesh a 300 m cell, ISSUES F24: as one mesh every shelter in town, 114,000 triangles, was drawn in every frame
    // and again in the sun's shadow pass, wherever the camera looked.)
    splitMesh(mesh, gridCell(300), 200);
  };
  add(solid, solidMat);
  add(lattice, new THREE.MeshLambertMaterial({ map: latticeTexture(anisotropy), alphaTest: 0.5, side: THREE.DoubleSide }));
  add(boards, new THREE.MeshLambertMaterial({ map: routeBoards.texture }), false);
  // Light boxes glow a little.
  const adMap = adTexture(world, anisotropy);
  const adMat = new THREE.MeshLambertMaterial({ map: adMap, emissiveMap: adMap, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35 });
  // Lit up properly after dark (ISSUES B55).
  onNight((n) => { adMat.emissiveIntensity = 0.35 + 0.55 * n; });
  add(ads, adMat, false);
  add(plates, new THREE.MeshLambertMaterial({ map: atlas.texture }), false);
  console.info(`[busStops] ${count} shelters`);
  return group;
}
