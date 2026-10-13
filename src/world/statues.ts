import * as THREE from 'three';
import { releaseCanvasAfterUpload } from './meshBuilder';
import { PLINTH, STATUES, type StationFrame } from './stationLayout';

// The eight bronzes on 苏州站南广场 (吴为山, 2013; ISSUES B74): 范仲淹 in the middle, 7.2 m on a black granite plinth
// carved 先天下之忧而忧，后天下之乐而乐, facing the station; along the west walkway 泰伯, 言偃, 白居易, 顾炎武, along the
// east 伍子胥, 孙武, 祖冲之, 3.5-4 m each on a low plinth, a black stone tablet with the name in gold in front.
// 吴为山's way: the robes in great blocks and sweeps, the faces small and rough; 泰伯 a mountain with a head, 伍子胥 an
// arch thrown back, 顾炎武's cloak flung out in a loop (photos 2021, ISSUES B74). Low-poly lofts of oval sections,
// the folds and the weathering of the bronze painted on (docs/art-style.html: Lambert, the light painted in).

/** One section of a loft: centre (x, y, z), half widths across (rx) and through (rz), folds round it. */
interface Section { x: number; y: number; z: number; rx: number; rz: number; folds?: number; amp?: number; phase?: number; tilt?: number }

const SIDES = 16;

/** Accumulates the statues' triangles, with uv for the bronze (u round, v up in metres). */
class Sculpt {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];

  private ring(s: Section, n: number): number {
    const base = this.pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const f = 1 + (s.amp ?? 0) * Math.sin((s.folds ?? 0) * a + (s.phase ?? 0));
      const c = Math.cos(a) * s.rx * f, d = Math.sin(a) * s.rz * f;
      // A section can lean (tilt about z): a sleeve or cloak hanging off the vertical.
      const t = s.tilt ?? 0;
      this.pos.push(s.x + c * Math.cos(t), s.y + c * Math.sin(t), s.z + d);
      this.uv.push((i / n) * 3, s.y * 0.6);
    }
    return base;
  }

  /** Skin through the sections, capped at the ends. */
  loft(sections: Section[], n = SIDES, caps = true): void {
    const rings = sections.map((s) => this.ring(s, n));
    for (let k = 0; k + 1 < rings.length; k++) {
      const a = rings[k], b = rings[k + 1];
      for (let i = 0; i < n; i++) this.idx.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1);
    }
    if (!caps) return;
    for (const [k, up] of [[0, false], [rings.length - 1, true]] as const) {
      const s = sections[k], c = this.pos.length / 3;
      this.pos.push(s.x, s.y, s.z);
      this.uv.push(0.5, s.y * 0.6);
      for (let i = 0; i < n; i++) up ? this.idx.push(rings[k] + i, c, rings[k] + i + 1) : this.idx.push(rings[k] + i + 1, c, rings[k] + i);
    }
  }

  /** An ellipsoid (a head, a topknot). */
  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, n = 10): void {
    const rows: Section[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = -Math.PI / 2 + (k / 6) * Math.PI;
      rows.push({ x, y: y + Math.sin(a) * ry, z, rx: Math.max(0.001, Math.cos(a) * rx), rz: Math.max(0.001, Math.cos(a) * rz) });
    }
    this.loft(rows, n, false);
  }

  /**
   * A drape along a path (a cloak, a sleeve, the arch of a body thrown back): flat sections square to the path,
   * `w` wide and `t` thick at each point.
   */
  ribbon(path: [number, number, number][], w: number[], t: number[], n = 10): void {
    const secs: Section[] = [];
    const rings: number[] = [];
    for (let k = 0; k < path.length; k++) {
      const p = path[k], q = path[Math.min(k + 1, path.length - 1)], o = path[Math.max(k - 1, 0)];
      const dx = q[0] - o[0], dy = q[1] - o[1];
      const L = Math.hypot(dx, dy) || 1;
      // Across the path in its plane (x, y), and through it (z).
      const nx = -dy / L, ny = dx / L;
      const base = this.pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const c = Math.cos(a) * t[k], d = Math.sin(a) * w[k];
        this.pos.push(p[0] + nx * c, p[1] + ny * c, p[2] + d);
        this.uv.push((i / n) * 3, k * 0.4);
      }
      rings.push(base);
      secs.push({ x: p[0], y: p[1], z: p[2], rx: 0, rz: 0 });
    }
    for (let k = 0; k + 1 < rings.length; k++) {
      const a = rings[k], b = rings[k + 1];
      for (let i = 0; i < n; i++) this.idx.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1);
    }
    void secs;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** A robe from the hem up: [y, rx, rz, x shift, z shift] at each level, folds down it. */
function robe(s: Sculpt, levels: [number, number, number, number?, number?][], folds = 7, amp = 0.07): void {
  s.loft(levels.map(([y, rx, rz, x = 0, z = 0], k) => ({ x, y, z, rx, rz, folds, amp: amp * (1 - k / (levels.length + 2)), phase: k * 0.35 })));
}

/** A scholar's head: bare with a topknot (or capped), a beard down to `beard` below the chin. */
function head(s: Sculpt, x: number, y: number, z: number, r: number, opts: { cap?: boolean; beard?: number; knot?: boolean } = {}): void {
  s.blob(x, y, z, r * 0.85, r * 1.15, r * 0.95);
  if (opts.cap) {
    s.loft([{ x, y: y + r * 0.55, z: z - 0.02, rx: r * 0.95, rz: r }, { x, y: y + r * 1.45, z: z - 0.04, rx: r * 0.9, rz: r * 0.95 }, { x, y: y + r * 1.5, z: z - 0.04, rx: r * 0.5, rz: r * 0.6 }], 10);
  } else if (opts.knot !== false) {
    s.blob(x, y + r * 1.2, z - r * 0.15, r * 0.4, r * 0.38, r * 0.4, 8);
  }
  if (opts.beard) {
    s.loft([{ x, y: y - r * 0.55, z: z + r * 0.55, rx: r * 0.55, rz: r * 0.35 }, { x, y: y - r * 0.55 - opts.beard * 0.6, z: z + r * 0.6, rx: r * 0.35, rz: r * 0.25 }, { x, y: y - r * 0.55 - opts.beard, z: z + r * 0.5, rx: 0.02, rz: 0.02 }], 8);
  }
}

/** Two sleeves hanging from the shoulders (half-span `w` at height `y`) down to `to`, flaring `flare` wide. */
function sleeves(s: Sculpt, w: number, y: number, to: number, flare: number, z = 0.1): void {
  for (const sd of [-1, 1]) {
    s.loft([
      { x: sd * w, y, z, rx: 0.16, rz: 0.17 },
      { x: sd * (w + 0.08), y: y - (y - to) * 0.45, z: z + 0.04, rx: flare * 0.6, rz: 0.22, folds: 3, amp: 0.1 },
      { x: sd * (w + 0.1), y: to, z: z + 0.06, rx: flare, rz: 0.28, folds: 4, amp: 0.12 },
      { x: sd * (w + 0.05), y: to - 0.08, z: z + 0.06, rx: flare * 0.6, rz: 0.12 },
    ], 10);
  }
}

/** Each figure, built about its feet facing +z. */
const FIGURES: Record<string, (s: Sculpt) => void> = {
  // 7.2 m: a column of robe in deep vertical folds, the cloak swept off the right shoulder to the ground, capped, bowed a little.
  范仲淹(s) {
    robe(s, [[0, 1.25, 0.95, 0.1], [1.4, 1.15, 0.86, 0.06], [2.9, 1.04, 0.76], [4.4, 0.95, 0.66], [5.5, 0.9, 0.58], [5.95, 0.98, 0.5], [6.18, 0.42, 0.34, 0, 0.04]], 9, 0.06);
    s.ribbon([[0.75, 6.0, -0.15], [1.25, 5.0, -0.25], [1.6, 3.4, -0.3], [1.85, 1.6, -0.3], [1.95, 0.05, -0.25]], [0.35, 0.45, 0.55, 0.6, 0.62], [0.14, 0.18, 0.2, 0.2, 0.22]);
    head(s, 0, 6.52, 0.1, 0.3, { cap: true, beard: 0.45 });
  },
  // A mountain with a head on it: a broad stepped pyramid of robe, split down the front, a long beard.
  泰伯(s) {
    robe(s, [[0, 1.5, 1.0], [0.5, 1.42, 0.95], [1.4, 1.08, 0.78], [2.3, 0.7, 0.52], [2.85, 0.44, 0.36], [3.08, 0.2, 0.18]], 2, 0.05);
    head(s, 0, 3.3, 0.04, 0.21, { beard: 0.55 });
  },
  // Upright, the long beard, wide sleeves hanging to the knees, hands together in front.
  言偃(s) {
    robe(s, [[0, 0.78, 0.62], [1.2, 0.62, 0.48], [2.4, 0.52, 0.4], [3.05, 0.6, 0.36], [3.3, 0.18, 0.16]], 6, 0.07);
    sleeves(s, 0.55, 3.0, 1.15, 0.42);
    s.blob(0, 2.0, 0.42, 0.26, 0.2, 0.18, 8);
    head(s, 0, 3.52, 0.05, 0.2, { beard: 0.6 });
  },
  // The robe swept aside by the wind, a long sleeve flying out to the right.
  白居易(s) {
    robe(s, [[0, 0.88, 0.5, 0.38], [0.9, 0.7, 0.44, 0.24], [1.9, 0.54, 0.4, 0.08], [2.95, 0.56, 0.36], [3.22, 0.18, 0.16]], 6, 0.09);
    s.ribbon([[0.5, 2.95, 0.05], [0.9, 2.3, 0.1], [1.2, 1.6, 0.0], [1.35, 0.9, -0.1]], [0.18, 0.3, 0.38, 0.42], [0.12, 0.14, 0.14, 0.12]);
    head(s, 0, 3.45, 0.04, 0.2, { beard: 0.3 });
  },
  // Thrown forward, his cloak flung back from the shoulders in a great loop down to the ground.
  顾炎武(s) {
    robe(s, [[0, 0.95, 0.6, 0, -0.1], [1.0, 0.7, 0.48, 0, 0.0], [2.0, 0.52, 0.4, 0, 0.14], [2.8, 0.56, 0.36, 0, 0.26], [3.05, 0.18, 0.16, 0, 0.3]], 6, 0.1);
    s.ribbon([[0.4, 2.9, 0.1], [1.0, 3.35, -0.1], [1.7, 3.0, -0.3], [2.1, 2.0, -0.4], [2.05, 0.9, -0.4], [1.75, 0.05, -0.3]], [0.3, 0.42, 0.5, 0.55, 0.6, 0.62], [0.12, 0.14, 0.15, 0.15, 0.16, 0.18]);
    s.ribbon([[-0.4, 2.8, 0.1], [-0.9, 2.2, -0.1], [-1.2, 1.2, -0.2], [-1.25, 0.1, -0.2]], [0.25, 0.35, 0.42, 0.45], [0.1, 0.12, 0.13, 0.14]);
    head(s, 0, 3.28, 0.36, 0.2, { cap: true, beard: 0.2 });
  },
  // An arch: from the ground on the one side, up and over to the head on the other, the body coming down from it.
  伍子胥(s) {
    s.ribbon([[-1.95, 0.05, 0], [-1.75, 1.0, 0], [-1.25, 2.0, 0], [-0.45, 2.7, 0], [0.4, 2.98, 0], [1.0, 2.92, 0]], [0.55, 0.5, 0.45, 0.42, 0.4, 0.38], [0.2, 0.22, 0.22, 0.22, 0.24, 0.28]);
    robe(s, [[0, 0.62, 0.42, 1.38], [1.0, 0.45, 0.34, 1.3], [2.0, 0.36, 0.3, 1.18], [2.75, 0.4, 0.28, 1.08], [2.95, 0.14, 0.14, 1.04]], 5, 0.12);
    head(s, 1.0, 3.18, 0.05, 0.19, { beard: 0.25 });
  },
  // A broad robe flaring to the left, the head on one side, a long beard.
  孙武(s) {
    robe(s, [[0, 1.05, 0.62, -0.42], [0.9, 0.82, 0.52, -0.26], [1.9, 0.6, 0.44, -0.1], [2.85, 0.58, 0.38], [3.12, 0.18, 0.16]], 7, 0.09);
    s.ribbon([[-0.5, 2.85, 0.05], [-0.95, 2.0, 0.0], [-1.25, 1.0, -0.05], [-1.4, 0.05, -0.05]], [0.2, 0.3, 0.38, 0.4], [0.12, 0.13, 0.14, 0.15]);
    head(s, 0.05, 3.36, 0.04, 0.2, { beard: 0.5 });
  },
  // Tall and slender in a long robe, the hands at the waist.
  祖冲之(s) {
    robe(s, [[0, 0.62, 0.5], [1.0, 0.5, 0.42], [2.0, 0.45, 0.38], [2.95, 0.43, 0.34], [3.2, 0.56, 0.33], [3.42, 0.17, 0.15]], 6, 0.06);
    sleeves(s, 0.5, 3.15, 1.7, 0.26, 0.05);
    head(s, 0, 3.64, 0.04, 0.2, { beard: 0.35 });
  },
};

/** The tablets' and the plinth's lettering. */
const TABLET: Record<string, [string, string]> = {
  泰伯: ['吴文化始祖', '泰伯'],
  言偃: ['孔子唯一的南方弟子', '言偃（前506—前443）'],
  白居易: ['唐代诗人　苏州刺史', '白居易（772—846）'],
  顾炎武: ['明末清初思想家', '顾炎武（1613—1682）'],
  伍子胥: ['春秋吴国大夫　阖闾大城的营造者', '伍子胥（？—前484）'],
  孙武: ['中国古代杰出的军事家', '孙武'],
  祖冲之: ['南北朝杰出的数学家天文学家', '祖冲之（429—500）'],
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Weathered bronze (the photos, 2021): near black-brown, the raised folds rubbed to a warm brown, a grey-green bloom of
 * patina in the hollows and runs of it down from the shoulders; blotchy, not striped.
 */
function bronzeTexture(anisotropy: number): THREE.CanvasTexture {
  const W = 256, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const r = rng(77);
  g.fillStyle = '#3b332b';
  g.fillRect(0, 0, W, H);
  // Blotches of warm rubbed bronze and cold patina.
  for (let k = 0; k < 260; k++) {
    const x = r() * W, y = r() * H, rad = 8 + r() * 34, warm = r() < 0.55;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, warm ? 'rgba(122,94,62,0.32)' : 'rgba(92,108,92,0.3)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Runs of patina, uneven.
  for (let k = 0; k < 90; k++) {
    const x = r() * W, y = r() * H, len = 20 + r() * 110;
    const grd = g.createLinearGradient(x, y, x, y + len);
    grd.addColorStop(0, 'rgba(104,124,106,0.3)');
    grd.addColorStop(1, 'rgba(104,124,106,0)');
    g.fillStyle = grd;
    g.fillRect(x, y, 1 + r() * 4, len);
  }
  // The sculptor's knife: short dark strokes.
  for (let k = 0; k < 400; k++) {
    g.strokeStyle = `rgba(20,16,12,${0.15 + r() * 0.2})`;
    g.lineWidth = 1 + r() * 2;
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 1.2 + Math.PI / 2, l = 4 + r() * 16;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const img = g.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", serif';
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

/** The tablets in a row (one 256 × 128 cell each), and 范仲淹's plinth face. */
function letteringTexture(anisotropy: number): { texture: THREE.CanvasTexture; cell: (i: number) => [number, number, number, number] } {
  const names = Object.keys(TABLET);
  const W = 256, H = 128, c = document.createElement('canvas');
  c.width = W * 4; c.height = H * 4;
  const g = c.getContext('2d')!;
  g.fillStyle = '#17181a';
  g.fillRect(0, 0, c.width, c.height);
  const gold = '#d6b25e';
  names.forEach((n, i) => {
    const x = (i % 4) * W, y = Math.floor(i / 4) * H;
    g.fillStyle = gold;
    g.textAlign = 'center';
    g.font = `500 17px ${HEI}`;
    g.fillText(TABLET[n][0], x + W / 2, y + 48);
    g.font = `600 26px ${HEI}`;
    g.fillText(TABLET[n][1], x + W / 2, y + 88);
  });
  // 范仲淹's plinth: two columns of his words (cell 8, two cells wide).
  {
    const x = 0, y = 2 * H, w = W * 2;
    g.fillStyle = '#121314';
    g.fillRect(x, y, w, H * 2);
    g.fillStyle = gold;
    g.textAlign = 'center';
    g.font = `48px ${KAI}`;
    g.fillText('先天下之忧而忧', x + w / 2, y + 92);
    g.fillText('后天下之乐而乐', x + w / 2, y + 160);
    g.font = `22px ${KAI}`;
    g.fillText('范仲淹（989—1052）', x + w / 2, y + 220);
  }
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return {
    texture: t,
    cell: (i) => (i < 8 ? [((i % 4) * W) / c.width, 1 - ((Math.floor(i / 4) + 1) * H) / c.height, W / c.width, H / c.height] : [0, 0, 0.5, 0.5]),
  };
}

/**
 * The statues on the square at plinth-top height `base` (the square's paving): meshes, and their plinths and tablets
 * as walls ([x0, y0, x1, y1, top] each).
 */
export function buildStatues(f: StationFrame, base: number, anisotropy: number): { group: THREE.Group; colliders: number[] } {
  const group = new THREE.Group();
  group.name = 'statues';
  const bronze = new THREE.MeshLambertMaterial({ map: bronzeTexture(anisotropy), color: '#ffffff' });
  const granite = new THREE.MeshLambertMaterial({ color: '#2a2b2e' });
  const letters = letteringTexture(anisotropy);
  const lettered = new THREE.MeshLambertMaterial({ map: letters.texture });
  const colliders: number[] = [];
  const rect = (cx: number, cy: number, ang: number, hl: number, hw: number, top: number) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    const pts = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => [cx + a * c - b * s, cy + a * s + b * c]);
    for (let k = 0; k < 4; k++) colliders.push(...pts[k], ...pts[(k + 1) % 4], top);
  };
  const boxes: { cx: number; cy: number; ang: number; w: number; d: number; y0: number; h: number; letter?: number }[] = [];
  const names = Object.keys(TABLET);
  for (const st of STATUES) {
    const main = st.who === '范仲淹';
    const pl = main ? PLINTH.main : PLINTH.side;
    const [x, y] = f.at(st.u, st.v);
    // The frame's angle of the way the statue faces, as a map angle.
    const face = Math.atan2(f.uy, f.ux) + st.facing;
    boxes.push({ cx: x, cy: y, ang: face, w: pl.half * 2, d: pl.half * 2, y0: base, h: pl.h, letter: main ? 8 : undefined });
    rect(x, y, face, pl.half, pl.half, base + pl.h + (main ? 7 : 3.5));
    const s = new Sculpt();
    FIGURES[st.who](s);
    const mesh = new THREE.Mesh(s.geometry(), bronze);
    // Local +z (the way it faces) to the map angle `face`: scene (sin θ, cos θ) is map (cos face, sin face) with y flipped.
    mesh.position.set(x, base + pl.h, -y);
    mesh.rotation.y = face + Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = st.who;
    group.add(mesh);
    if (!main) {
      // The tablet 2.6 m in front, a little turned up.
      const tx = x + Math.cos(face) * (pl.half + 1.6), ty = y + Math.sin(face) * (pl.half + 1.6);
      boxes.push({ cx: tx, cy: ty, ang: face, w: 0.42, d: 0.75, y0: base, h: 0.42, letter: names.indexOf(st.who) });
      rect(tx, ty, face, 0.21, 0.38, base + 0.42);
    }
  }
  // Plinths and tablets: boxes, the lettered face toward where the statue looks (the tablet's top too).
  const plain = new THREE.BufferGeometry(), inked: number[] = [], inkedUv: number[] = [], solid: number[] = [];
  for (const b of boxes) {
    const c = Math.cos(b.ang), s = Math.sin(b.ang);
    // a: along the facing direction (front +a), w: across.
    const P = (a: number, w: number, h: number): [number, number, number] => [b.cx + a * c - w * s, b.y0 + h, -(b.cy + a * s + w * c)];
    const hd = b.d / 2, hw = b.w / 2;
    const quad = (out: number[], p: [number, number, number][]) => out.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]);
    const front = [P(hd, -hw, 0), P(hd, hw, 0), P(hd, hw, b.h), P(hd, -hw, b.h)];
    if (b.letter !== undefined && b.letter < 8) {
      // A tablet: the name on its sloping top.
      quad(inked, [P(-hd, -hw, b.h * 0.85), P(-hd, hw, b.h * 0.85), P(hd, hw, b.h), P(hd, -hw, b.h)].reverse() as [number, number, number][]);
      const [u0, v0, du, dv] = letters.cell(b.letter);
      inkedUv.push(u0 + du, v0 + dv, u0 + du, v0, u0, v0, u0 + du, v0 + dv, u0, v0, u0, v0 + dv);
      quad(solid, front);
    } else if (b.letter === 8) {
      quad(inked, front);
      inkedUv.push(0.5, 0, 0, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0.5);
      quad(solid, [P(-hd, -hw, b.h), P(-hd, hw, b.h), P(hd, hw, b.h), P(hd, -hw, b.h)]);
    } else {
      quad(solid, front);
      quad(solid, [P(-hd, -hw, b.h), P(-hd, hw, b.h), P(hd, hw, b.h), P(hd, -hw, b.h)]);
    }
    const top = b.letter !== undefined && b.letter < 8 ? b.h * 0.85 : b.h;
    quad(solid, [P(-hd, hw, 0), P(-hd, -hw, 0), P(-hd, -hw, top), P(-hd, hw, top)]);
    quad(solid, [P(-hd, -hw, 0), P(hd, -hw, 0), P(hd, -hw, b.h), P(-hd, -hw, top)]);
    quad(solid, [P(hd, hw, 0), P(-hd, hw, 0), P(-hd, hw, top), P(hd, hw, b.h)]);
  }
  void plain;
  const solidG = new THREE.BufferGeometry();
  solidG.setAttribute('position', new THREE.Float32BufferAttribute(solid, 3));
  solidG.computeVertexNormals();
  const inkG = new THREE.BufferGeometry();
  inkG.setAttribute('position', new THREE.Float32BufferAttribute(inked, 3));
  inkG.setAttribute('uv', new THREE.Float32BufferAttribute(inkedUv, 2));
  inkG.computeVertexNormals();
  const plinths = new THREE.Mesh(solidG, granite);
  const lettering = new THREE.Mesh(inkG, lettered);
  for (const m of [plinths, lettering]) { m.castShadow = m.receiveShadow = true; m.material.side = THREE.DoubleSide; group.add(m); }
  return { group, colliders };
}
