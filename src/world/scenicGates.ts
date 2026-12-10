import * as THREE from 'three';
import { AMENITY_STRIDE, POLE_STRIDE, TREE_STRIDE, type WorldData } from './types';
import { MeshBuilder, type Surface } from './meshBuilder';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { PAVEMENT_TOP as G_YY, SURFACE_Y } from './surfaceLevels';
import { YY, tiledCoping, yiyuanPlan } from './yiyuan';
import { P, dir, type Frame } from './landmarkGates';
import { shizilinGardenModel, zhuozhengGardenModel, zhuozhengGateModel } from './beisiModel';
import lionGarden from './shizilinGarden.json';
import westGarden from './zhuozhengWest.json';

// The scenic spots' main gates, where the T-key tour lands (ISSUES B126), each as 百度全景 shows it:
//
//   拙政园 (东北街, 2017-05): a gatehouse faced in grey square tiles laid on the diagonal (砖细), 拙政園 in gold on a
//     dark board, black doors in a stone frame, a little roof with swept corners; to its east a long white wall with
//     the garden's picture board, then the two-storey dark timber 西售票处; to its west a white wall with a moon gate.
//   苏州博物馆 (东北街, 2017-05): 贝聿铭's gate, an opening between dark grey stone piers under a steel truss canopy
//     with a timber ceiling, white walls edged top and bottom in grey stone, the name on a white panel framed in grey
//     to the east; a grey canvas awning on X-braced legs along the west wall over the queue (people/crowd.ts queues).
//   狮子林 (园林路, 2019-04): a round-headed opening in a high white wall under a dark tiled coping, black iron gates
//     folded back, the board 師子林 over it, a poster in a frame beside, a notice stand.
//   北寺塔 (人民路 at 西北街, 2022-09): a gate of three bays on dark red posts under three sweeping roofs, the middle
//     one higher, a red plaque, on a granite plinth at the head of the forecourt.
//   双塔 (定慧寺巷, 2017-05, 2019-04): a three-bay gate hall open behind red timber railings, a lattice frieze, red
//     lanterns, a white gable wall stepping up on its west, a stone lion at its east corner.
//   沧浪亭 (沧浪亭街, 2019-04): across the slab bridge, a door in the white wall under a little tiled hood, the gate
//     hall's roof behind.
//   网师园 (阔家头巷, 2014-08): a gate house with a black door between grey stone piers and drum stones, a lattice
//     frieze over it, red lanterns, the heritage plates on the wall to its west.
//   怡园 (人民路, 2022-11): a white gate block a little higher than the wall beside it, a stone-framed door under the
//     board 怡園, a big blue-framed picture of the garden.
//   苏州文庙 (人民路, 2022-01): a plain opening in the long red wall under its tiled coping, one dark red leaf open,
//     black plates either side, the blue number plate.
//   盘门景区 (东大街, 2022-01): across a big car park a memorial gate of three bays on granite posts with drum stones,
//     red-lacquered beams and the red plaque 瑞光照晴, the middle roof high, the white ticket hall behind it.
//
// Records in WorldData.scenicGates (scripts/build-mini.mjs), SCENIC_STRIDE numbers each: x, y (the middle of the
// gate's front), the angle along its front (the place on the left, +w; the street on -w), the kind, the place's name,
// and the landing spot in front. In each gate's frame u runs to the right as seen from the street, w into the place.

/**
 * Mirrors SCENIC in scripts/build-mini.mjs. SPOT: a landing spot with no gate (观前街, 平江路, 阊门). ARCH: not a scenic
 * spot but an estate's round-headed gate in its white wall (狮林苑, B128), built with the same kit; no tour stop.
 * TING: 平江路's stele pavilion at its south mouth (B129), beside the 平江路 landing; no tour stop of its own.
 * PIER: the ticket booth and board at 平江河's tourist boats' landing by 白塔东路 (B129).
 */
export const SCENIC = { SPOT: 0, ZHUOZHENG: 1, MUSEUM: 2, SHIZILIN: 3, BEISITA: 4, SHUANGTA: 5, CANGLANG: 6, WANGSHI: 7, YIYUAN: 8, WENMIAO: 9, PANMEN: 10, ARCH: 11, TING: 12, PIER: 13 } as const;
export const SCENIC_STRIDE = 7;

export interface ScenicGate { f: Frame; kind: number; name: string; spot: { x: number; y: number } }

export function scenicGatesOf(world: WorldData): ScenicGate[] {
  const g = world.scenicGates ?? [];
  const out: ScenicGate[] = [];
  for (let i = 0; i + SCENIC_STRIDE - 1 < g.length; i += SCENIC_STRIDE) {
    const [x, y, ang, kind, n, sx, sy] = g.slice(i, i + SCENIC_STRIDE);
    out.push({ f: { ox: x, oy: y, ux: Math.cos(ang), uy: Math.sin(ang) }, kind, name: world.names[n] ?? '', spot: { x: sx, y: sy } });
  }
  return out;
}

/** Where the tour lands for a place, facing its gate (scene heading, as Player.teleport takes it); null if it has none. */
export function scenicLanding(world: WorldData, name: string): { x: number; y: number; heading: number } | null {
  const g = scenicGatesOf(world).find((s) => s.name === name);
  if (!g) return null;
  const dx = g.f.ox - g.spot.x, dy = g.f.oy - g.spot.y;
  return { x: g.spot.x, y: g.spot.y, heading: Math.atan2(dx, -dy) };
}

// ---------- colours ----------

const WHITE = new THREE.Color('#ffffff');
const REVEAL = new THREE.Color('#d9d6cd');
const TILE = new THREE.Color('#ffffff');
const RIDGE = new THREE.Color('#2e3135');
const EAVE_UNDER = new THREE.Color('#5a524a');
const STONE = new THREE.Color('#a29d93');
const STONE_WARM = new THREE.Color('#c4bcae');
const PLINTH = new THREE.Color('#6d6a64');
const DOOR = new THREE.Color('#1d1a18');
const TIMBER = new THREE.Color('#3f2720');
const LACQUER = new THREE.Color('#7a2b1e');
const FENCE_RED = new THREE.Color('#8c2c20');
const LANTERN = new THREE.Color('#d0302a');
const GOLD = new THREE.Color('#c9a24a');
const IRON = new THREE.Color('#25272a');
const GREY_STONE = new THREE.Color('#5d5f61');
const STEEL = new THREE.Color('#3b3e42');
const CANVAS = new THREE.Color('#8f9397');
const OCHRE = new THREE.Color('#c27a5a');
const TILED = new THREE.Color('#8e8b85');
const WOOD = new THREE.Color('#6b4a2e');
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

const bayOf = (kind: number) => FACADE_LAYOUT[kind]?.bay ?? 3.6;
/** A facade surface's uv at (u, v) metres (stone courses are laid from a metre under the ground, as landmarkGates.surf). */
const uvOf = (kind: number, u: number, v: number): [number, number] => [u / bayOf(kind), v + (kind === Facade.Stone ? 1 : 0)];
const rect = (kind: number, seed: number, u0: number, u1: number, v0: number, v1: number): Surface =>
  ({ kind, seed, uv: [uvOf(kind, u0, v0), uvOf(kind, u1, v0), uvOf(kind, u1, v1), uvOf(kind, u0, v1)] });

/** A board on a gate: its middle (u, w), its foot v, its size, which way it faces (+1 along +w, -1 toward the street). */
interface Board { u: number; w: number; v: number; width: number; height: number; facing: number; draw: (g: CanvasRenderingContext2D, W: number, H: number) => void; flat?: boolean }

/**
 * Draws one gate into a mesh builder (or none: then it only gathers its solid parts and boards), in its frame:
 * boxes, walls with openings cut, roofs, beams, all in the gate's own coordinates.
 */
export class Kit {
  /** Solid boxes [u0, u1, w0, w1, top] people and vehicles stop at. */
  readonly solids: number[][] = [];
  /** Lines [u0, u1, w] across openings: people pass, vehicles stop. */
  readonly stops: number[][] = [];
  readonly boards: Board[] = [];
  /** See-through glass quads ([u, w, v] corners), drawn apart in one transparent mesh (buildScenicBoards). */
  readonly glass: number[][][] = [];
  constructor(readonly b: MeshBuilder | null, readonly f: Frame, readonly seed: number) {}
  L(u: number, w: number, v: number): THREE.Vector3 { return P(this.f, u, w, v); }
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, facing?: THREE.Vector3, s?: Surface): void {
    this.b?.quad(this.L(a[0], a[1], a[2]), this.L(b[0], b[1], b[2]), this.L(c[0], c[1], c[2]), this.L(d[0], d[1], d[2]), color, facing, s);
  }
  tri(a: number[], b: number[], c: number[], color: THREE.Color, facing?: THREE.Vector3, s?: Surface): void {
    this.b?.tri(this.L(a[0], a[1], a[2]), this.L(b[0], b[1], b[2]), this.L(c[0], c[1], c[2]), color, facing, s);
  }
  /** An upright box; sides in facade `kind` (or plain), a top unless `top` is false; `solid` adds it to the colliders. */
  box(u0: number, u1: number, w0: number, w1: number, v0: number, v1: number, color: THREE.Color, kind = 0, solid = false, top = true): void {
    if (solid) this.solids.push([u0, u1, w0, w1, v1]);
    if (!this.b) return;
    const f = this.f, s = (a0: number, a1: number) => (kind ? rect(kind, this.seed, a0, a1, v0, v1) : undefined);
    this.quad([u0, w0, v0], [u1, w0, v0], [u1, w0, v1], [u0, w0, v1], color, dir(f, 0, -1), s(u0, u1));
    this.quad([u1, w1, v0], [u0, w1, v0], [u0, w1, v1], [u1, w1, v1], color, dir(f, 0, 1), s(-u1, -u0));
    this.quad([u1, w0, v0], [u1, w1, v0], [u1, w1, v1], [u1, w0, v1], color, dir(f, 1, 0), s(w0, w1));
    this.quad([u0, w1, v0], [u0, w0, v0], [u0, w0, v1], [u0, w1, v1], color, dir(f, -1, 0), s(-w1, -w0));
    if (top) this.quad([u0, w0, v1], [u1, w0, v1], [u1, w1, v1], [u0, w1, v1], color, UP);
  }
  /** A square-section beam of thickness t from a to c ([u, w, v] each). */
  beam(a: number[], c: number[], t: number, color: THREE.Color): void {
    if (!this.b) return;
    const A = this.L(a[0], a[1], a[2]), C = this.L(c[0], c[1], c[2]);
    const d = C.clone().sub(A);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    const ref = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP;
    const s1 = new THREE.Vector3().crossVectors(d, ref).normalize(), s2 = new THREE.Vector3().crossVectors(d, s1).normalize();
    const h = t / 2;
    const corner = (p: THREE.Vector3, i: number, j: number) => p.clone().addScaledVector(s1, i * h).addScaledVector(s2, j * h);
    for (const [i0, j0, i1, j1, n] of [[1, 1, 1, -1, s1], [-1, -1, -1, 1, s1.clone().negate()], [1, 1, -1, 1, s2], [1, -1, -1, -1, s2.clone().negate()]] as [number, number, number, number, THREE.Vector3][]) {
      this.b.quad(corner(A, i0, j0), corner(A, i1, j1), corner(C, i1, j1), corner(C, i0, j0), color, n);
    }
  }
  /**
   * A wall in the plane between w0 and w1 with the outline given ([u, v], round; an opening is a notch in it from the
   * foot), its faces in facade `kind`, the opening's reveals in `reveal`. `solid` adds the wall either side of each
   * notch to the colliders, from the outline's foot.
   */
  slab(outline: [number, number][], w0: number, w1: number, color: THREE.Color, kind: number, reveal = REVEAL): void {
    if (!this.b) return;
    const tris = THREE.ShapeUtils.triangulateShape(outline.map(([u, v]) => new THREE.Vector2(u, v)), []);
    for (const [w, sg] of [[w0, -1], [w1, 1]] as const) {
      for (const [i, j, k] of tris) {
        const pts = [outline[i], outline[j], outline[k]];
        const s: Surface | undefined = kind ? { kind, seed: this.seed, uv: pts.map(([u, v]) => uvOf(kind, sg * u, v)) } : undefined;
        this.tri([pts[0][0], w, pts[0][1]], [pts[1][0], w, pts[1][1]], [pts[2][0], w, pts[2][1]], color, dir(this.f, 0, sg), s);
      }
    }
    for (let i = 0; i < outline.length; i++) {
      const [ua, va] = outline[i], [ub, vb] = outline[(i + 1) % outline.length];
      if (va <= 0.001 && vb <= 0.001) continue;
      // Across the thickness, facing out of the outline (it runs round counter-clockwise in u, v).
      const nu = vb - va, nv = -(ub - ua);
      const n = dir(this.f, 1, 0).multiplyScalar(nu).add(UP.clone().multiplyScalar(nv));
      const top = Math.abs(va - vb) < 0.001 && va >= Math.max(...outline.map((p) => p[1])) - 0.001;
      this.quad([ua, w0, va], [ub, w0, vb], [ub, w1, vb], [ua, w1, va], top ? color : reveal, n);
    }
  }
  /** A wall u0..u1 between w0 and w1 up to h, with round-headed or square openings ([middle u, half width, height to the springing or top, round]). */
  wall(u0: number, u1: number, w0: number, w1: number, h: number, color: THREE.Color, kind: number, openings: [number, number, number, boolean][] = [], solid = true): void {
    const out: [number, number][] = [[u0, 0]];
    for (const [cu, half, spring, round] of [...openings].sort((a, b) => a[0] - b[0])) {
      out.push([cu - half, 0], [cu - half, spring]);
      if (round) for (let k = 1; k < 12; k++) { const a = Math.PI - (k / 12) * Math.PI; out.push([cu + Math.cos(a) * half, spring + Math.sin(a) * half]); }
      out.push([cu + half, spring], [cu + half, 0]);
      if (solid) this.stops.push([cu - half, cu + half, (w0 + w1) / 2]);
    }
    out.push([u1, 0], [u1, h], [u0, h]);
    this.slab(out, w0, w1, color, kind);
    if (!solid) return;
    let a = u0;
    for (const [cu, half] of [...openings].sort((p, q) => p[0] - q[0])) { if (cu - half - a > 0.05) this.solids.push([a, cu - half, w0, w1, h]); a = cu + half; }
    if (u1 - a > 0.05) this.solids.push([a, u1, w0, w1, h]);
  }
  /** A wall's tiled coping along u0..u1 over a wall centred at wc, half as wide as `half`, from `top`. */
  coping(u0: number, u1: number, wc: number, half: number, top: number, rise = 0.32, caps = true): void {
    const out = half + 0.2, eave = top - 0.04, ridge = top + rise, slant = Math.hypot(out, rise);
    const roof = (s: number): Surface => ({ kind: Facade.Roof, seed: 3, uv: [[(s * u0) / 2, 0], [(s * u1) / 2, 0], [(s * u1) / 2, slant], [(s * u0) / 2, slant]] });
    for (const s of [1, -1]) {
      this.quad([u0, wc + s * out, eave], [u1, wc + s * out, eave], [u1, wc, ridge], [u0, wc, ridge], TILE, dir(this.f, 0, s).add(UP), roof(s));
      this.quad([u0, wc + s * out, eave], [u1, wc + s * out, eave], [u1, wc + s * half, eave], [u0, wc + s * half, eave], EAVE_UNDER, DOWN);
    }
    this.box(u0 - 0.02, u1 + 0.02, wc - 0.09, wc + 0.09, ridge - 0.02, ridge + 0.12, RIDGE);
    if (caps) for (const [u, s] of [[u0, -1], [u1, 1]] as const) this.tri([u, wc + out, eave], [u, wc - out, eave], [u, wc, ridge + 0.12], RIDGE, dir(this.f, s, 0));
  }
  /**
   * A hipped roof over u0..u1 × w0..w1 (its eaves' outline) from `eave`, rising `rise` to a ridge along u, its corners
   * swept up (飞檐) by `sweep` and the ridge's ends curled; `hipped` false makes the ends gables (硬山) with walls under.
   */
  roof(u0: number, u1: number, w0: number, w1: number, eave: number, rise: number, sweep = 0.5, hipped = true, curl = 1): void {
    const cu = (u0 + u1) / 2, cw = (w0 + w1) / 2, hl = (u1 - u0) / 2, hd = (w1 - w0) / 2;
    const r = hipped ? Math.max(0.1, hl - hd * 0.9) : hl, ridge = eave + rise;
    const slant = Math.hypot(hd, rise);
    const S = (a: number, c: number, sl: number): Surface => ({ kind: Facade.Roof, seed: 5, uv: [[a / 2, 0], [c / 2, 0], [c / 2, sl], [a / 2, sl]] });
    for (const s of [1, -1]) {
      const w = s > 0 ? w1 : w0;
      this.quad([u0, w, eave], [u1, w, eave], [cu + r, cw, ridge], [cu - r, cw, ridge], TILE, dir(this.f, 0, s).add(UP), S(s * u0, s * u1, slant));
    }
    for (const s of [1, -1]) {
      const u = s > 0 ? u1 : u0;
      if (hipped) this.tri([u, w0, eave], [u, w1, eave], [cu + s * r, cw, ridge], TILE, dir(this.f, s, 0).add(UP), { kind: Facade.Roof, seed: 5, uv: [[w0 / 2, 0], [w1 / 2, 0], [cw / 2, Math.hypot(hl - r, rise)]] });
      else this.tri([u, w0, eave], [u, w1, eave], [u, cw, ridge], WHITE, dir(this.f, s, 0), { kind: Facade.WallPlain, seed: this.seed, uv: [uvOf(Facade.WallPlain, s * w0, eave), uvOf(Facade.WallPlain, s * w1, eave), uvOf(Facade.WallPlain, s * cw, ridge)] });
    }
    this.quad([u0, w0, eave], [u1, w0, eave], [u1, w1, eave], [u0, w1, eave], EAVE_UNDER, DOWN);
    // The ridge, its curled ends (哺鸡脊 / 纹头), the hips, the swept-up corners.
    this.box(cu - r - 0.12, cu + r + 0.12, cw - 0.13, cw + 0.13, ridge - 0.06, ridge + 0.22, RIDGE);
    // (curl: the curled ends' size; a pier's little cap takes a quarter, its full-size ends crossed over it like black
    // shears, day-szl-south 第五轮; ISSUES B221.)
    if (curl > 0) for (const sw of [1, -1]) for (const s of [1, -1]) this.tri([cu + s * r, cw, ridge + 0.2 * curl], [cu + s * (r + 0.55 * curl), cw, ridge + 0.75 * curl], [cu + s * (r - 0.35 * curl), cw, ridge + 0.2 * curl], RIDGE, dir(this.f, 0, sw));
    if (!hipped) return;
    for (const su of [1, -1]) for (const sw of [1, -1]) {
      const cu0 = su > 0 ? u1 : u0, cw0 = sw > 0 ? w1 : w0;
      this.beam([cu0, cw0, eave + 0.05], [cu + su * r, cw, ridge + 0.05], 0.12, RIDGE);
      if (sweep > 0) {
        const tip = [cu0 + su * sweep * 0.7, cw0 + sw * sweep * 0.7, eave + sweep * 0.9];
        this.tri([cu0, cw0, eave], tip, [cu0 - su * sweep * 1.4, cw0, eave + 0.04], RIDGE, UP);
        this.tri([cu0, cw0, eave], tip, [cu0, cw0 - sw * sweep * 1.4, eave + 0.04], RIDGE, UP);
      }
    }
  }
  /** A red lantern hanging with its middle at (u, w, v). */
  lantern(u: number, w: number, v: number, r = 0.22): void {
    for (const [a, c] of [[r * 0.75, r], [r, r * 0.75]]) this.box(u - a, u + a, w - c, w + c, v - r * 1.1, v + r * 1.1, LANTERN);
    this.box(u - r * 0.5, u + r * 0.5, w - r * 0.5, w + r * 0.5, v + r * 1.1, v + r * 1.3, GOLD);
    this.box(u - r * 0.45, u + r * 0.45, w - r * 0.45, w + r * 0.45, v - r * 1.3, v - r * 1.1, GOLD);
    this.beam([u, w, v + r * 1.3], [u, w, v + r * 1.3 + 0.35], 0.03, IRON);
  }
  /** A drum stone (抱鼓石) beside a door at u, its drum's faces along u: a block, the drum on it. */
  drum(u: number, w: number, r = 0.34, solid = true): void {
    this.box(u - 0.14, u + 0.14, w - 0.4, w + 0.4, 0, 0.42, STONE, Facade.Granite, solid);
    const n = 10, cv = 0.42 + r;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const p0 = [w + Math.cos(a0) * r, cv + Math.sin(a0) * r], p1 = [w + Math.cos(a1) * r, cv + Math.sin(a1) * r];
      this.quad([u - 0.13, p0[0], p0[1]], [u + 0.13, p0[0], p0[1]], [u + 0.13, p1[0], p1[1]], [u - 0.13, p1[0], p1[1]], STONE, dir(this.f, 0, Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)));
      for (const s of [1, -1]) this.tri([u + s * 0.13, w, cv], [u + s * 0.13, p0[0], p0[1]], [u + s * 0.13, p1[0], p1[1]], STONE, dir(this.f, s, 0));
    }
  }
  /** A stone lion sitting on its plinth at (u, w), looking toward -w (the street). */
  lion(u: number, w: number): void {
    const C = new THREE.Color('#a39b8e');
    this.box(u - 0.45, u + 0.45, w - 0.55, w + 0.55, 0, 0.45, STONE, Facade.Granite, true);
    this.box(u - 0.3, u + 0.3, w - 0.15, w + 0.45, 0.45, 0.95, C);
    this.box(u - 0.26, u + 0.26, w - 0.35, w + 0.05, 0.45, 1.3, C);
    this.box(u - 0.3, u + 0.3, w - 0.48, w - 0.05, 1.2, 1.62, C);
    this.box(u - 0.18, u + 0.18, w - 0.58, w - 0.4, 1.25, 1.45, C);
    for (const s of [1, -1]) this.box(u + s * 0.12 - 0.07, u + s * 0.12 + 0.07, w - 0.42, w - 0.28, 0.45, 1.05, C);
  }
  board(bd: Board): void { this.boards.push(bd); }
}

// ---------- the boards' paintings ----------

const rnd = (n: number): number => { const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

/** A carved name board: `text` in gold (or `fg`) on dark lacquer framed in gold; `rtl` writes it right to left as old boards do. */
export function plaque(text: string, { bg = '#2a2420', fg = '#d6b25a', frame = '#b08a3e', rtl = true, font = KAI } = {}) {
  return (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    c.strokeStyle = frame;
    c.lineWidth = H * 0.06;
    c.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H * 0.9);
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const chars = [...text];
    const step = (W - H * 0.4) / chars.length, size = Math.min(H * 0.62, step * 0.9);
    c.font = `700 ${size}px ${font}`;
    chars.forEach((ch, i) => c.fillText(ch, rtl ? W - H * 0.2 - step * (i + 0.5) : H * 0.2 + step * (i + 0.5), H / 2));
  };
}

/** Writing in upright columns read right to left: a carved stele (light on dark stone) or a written screen. */
function columns(text: string, perColumn: number, { bg = '#2c2c2a', fg = '#bdb6a2', title = '' } = {}) {
  return (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const top = title ? H * 0.16 : H * 0.05;
    if (title) {
      c.font = `700 ${Math.min(H * 0.08, W / (title.length + 1))}px ${KAI}`;
      [...title].forEach((ch, i) => c.fillText(ch, W - W / (title.length + 1) * (i + 1), H * 0.08));
    }
    const chars = [...text], cols = Math.ceil(chars.length / perColumn);
    const step = (H - top - H * 0.04) / perColumn, colW = (W * 0.92) / cols;
    c.font = `600 ${Math.min(step * 0.86, colW * 0.86)}px ${KAI}`;
    chars.forEach((ch, i) => {
      const col = Math.floor(i / perColumn), row = i % perColumn;
      c.fillText(ch, W * 0.96 - colW * (col + 0.5), top + step * (row + 0.5));
    });
  };
}

// Text for the 狮子林 stelae and the 燕誉堂 screen, written for the game in the old style (no quoted source).
const STELE_TEXT = '園林之勝在乎山石池水之間曲徑通幽洞壑相連石不能言而最可人吳中舊有此林其石玲瓏若獅子之狀故名';
const SCREEN_TEXT = '堂成於舊園之北庭有古木枝葉扶疏春秋佳日賓朋燕集臨池觀魚倚石聽泉主人樂之因以燕譽名其堂並記其始末云爾';

/** Grey square tiles laid on the diagonal with pale joints (砖细), as 拙政园's gatehouse is faced; `tile` px a side. */
function brickTiles(c: CanvasRenderingContext2D, W: number, H: number): void {
  // Pale lime joints, the tiles a warm mid grey with the odd darker one, weathered darker toward the foot.
  c.fillStyle = '#c9c3b6';
  c.fillRect(0, 0, W, H);
  const side = Math.min(W, H) / 4.2;
  c.save();
  c.translate(W / 2, H / 2);
  c.rotate(Math.PI / 4);
  const n = Math.ceil(Math.hypot(W, H) / side / 2) + 1;
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
    const k = rnd(i * 31 + j * 7);
    const g = 112 + k * 18 - (k > 0.92 ? 22 : 0);
    c.fillStyle = `rgb(${g + 6},${g + 2},${g - 6})`;
    c.fillRect(i * side + 2, j * side + 2, side - 4, side - 4);
  }
  c.restore();
  const dirt = c.createLinearGradient(0, H, 0, H * 0.55);
  dirt.addColorStop(0, 'rgba(40,36,30,0.35)');
  dirt.addColorStop(1, 'rgba(40,36,30,0)');
  c.fillStyle = dirt;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(40,36,30,0.25)';
  c.lineWidth = 2;
  c.strokeRect(1, 1, W - 2, H - 2);
}

/** A painted garden: a pond, rocks, willows, a pavilion with swept eaves, as on the boards by 拙政园's and 怡园's gates. */
function gardenPicture(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number): void {
  const sky = c.createLinearGradient(0, y, 0, y + h * 0.55);
  sky.addColorStop(0, '#cfe0e8');
  sky.addColorStop(1, '#eef2ea');
  c.fillStyle = sky;
  c.fillRect(x, y, w, h);
  c.fillStyle = '#5f7f5a';
  for (let i = 0; i < 9; i++) { const cx = x + rnd(seed + i) * w, r = h * (0.12 + rnd(seed + i * 3) * 0.15); c.beginPath(); c.arc(cx, y + h * 0.45, r, 0, Math.PI * 2); c.fill(); }
  // The pavilion.
  const px = x + w * (0.45 + rnd(seed) * 0.2), py = y + h * 0.5;
  c.fillStyle = '#efe9dc';
  c.fillRect(px - w * 0.08, py - h * 0.1, w * 0.16, h * 0.12);
  c.fillStyle = '#3a3b3d';
  c.beginPath();
  c.moveTo(px - w * 0.13, py - h * 0.08);
  c.quadraticCurveTo(px, py - h * 0.12, px + w * 0.13, py - h * 0.08);
  c.lineTo(px + w * 0.07, py - h * 0.2);
  c.lineTo(px - w * 0.07, py - h * 0.2);
  c.closePath();
  c.fill();
  c.fillStyle = '#7f4a3a';
  for (const s of [-1, 0, 1]) c.fillRect(px + s * w * 0.06 - 2, py - h * 0.08, 4, h * 0.1);
  // The water and its reflections, the rocks.
  const water = c.createLinearGradient(0, py + h * 0.02, 0, y + h);
  water.addColorStop(0, '#6f8f88');
  water.addColorStop(1, '#3f5f5c');
  c.fillStyle = water;
  c.fillRect(x, py + h * 0.02, w, y + h - py - h * 0.02);
  c.fillStyle = 'rgba(239,233,220,0.35)';
  c.fillRect(px - w * 0.08, py + h * 0.05, w * 0.16, h * 0.08);
  c.fillStyle = '#9c968a';
  for (let i = 0; i < 6; i++) { const rx = x + rnd(seed + 40 + i) * w; c.beginPath(); c.ellipse(rx, py + h * 0.04, w * 0.04, h * 0.05, 0, 0, Math.PI * 2); c.fill(); }
  c.strokeStyle = '#4e6b3f';
  c.lineWidth = 2;
  for (let i = 0; i < 14; i++) { const lx = x + w * 0.05 + rnd(seed + 60 + i) * w * 0.2; c.beginPath(); c.moveTo(lx, y + h * 0.1); c.quadraticCurveTo(lx + 6, y + h * 0.3, lx - 4, py); c.stroke(); }
}

/** Lines of small grey print, as on notices and the long boards' text. */
export function printLines(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour = '#555', seed = 1): void {
  c.fillStyle = colour;
  const lh = Math.max(4, h / 24);
  for (let yy = y; yy < y + h - lh; yy += lh * 1.6) c.fillRect(x, yy, w * (0.6 + rnd(seed + yy) * 0.4), lh * 0.55);
}

/** Lattice (回纹) in dark timber on a pale ground, for friezes and windows. */
function lattice(dark: string, light: string, cell = 22) {
  return (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = light;
    c.fillRect(0, 0, W, H);
    c.strokeStyle = dark;
    c.lineWidth = Math.max(3, cell * 0.18);
    for (let x = 0; x < W; x += cell) for (let y = 0; y < H; y += cell) {
      c.strokeRect(x + cell * 0.18, y + cell * 0.18, cell * 0.64, cell * 0.64);
      if (((x + y) / cell) % 2 === 0) { c.beginPath(); c.moveTo(x + cell * 0.5, y + cell * 0.18); c.lineTo(x + cell * 0.5, y + cell * 0.6); c.stroke(); }
    }
    c.strokeStyle = dark;
    c.lineWidth = cell * 0.3;
    c.strokeRect(0, 0, W, H);
  };
}

/** Red paper with brush strokes down it (a couplet, read from the street only as strokes). */
function couplet(seed: number) {
  return (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = '#b8241c';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#1d1512';
    const n = 7, step = H / (n + 1);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const cx = W * (0.3 + rnd(seed + i * 9 + k) * 0.4), cy = step * (i + 0.6) + rnd(seed + i * 5 + k * 3) * step * 0.7;
      c.fillRect(cx - W * 0.15, cy, W * (0.12 + rnd(seed + k + i) * 0.22), Math.max(2, step * 0.09));
    }
  };
}

// ---------- the gates ----------

/** 拙政园's east street wall in the gate's frame: u from the ticket office to the east gatehouse (ISSUES B218). */
export const EAST_WALL = [27, 76.5];
/** 忠王府's gatehouse on 东北街, west of 拙政园's gate, in the gate's frame: [u0, u1, depth into the yard] (ISSUES B218). */
export const ZHONGWANG_GATE = [-35, -26, 4.6];

/**
 * 忠王府门屋 (strip 东北街 388–403, landmarks.md 拙政园 7; ISSUES B218): set into the white street wall west of 拙政园's gate,
 * a three-bay hall under a gabled (硬山) tiled roof, the gable ends white, its front dark timber: the middle bay the
 * door, shut, the side bays boarded with lattice over, a dark name board over the door (not legible in the strip);
 * a low stone step along the front, drum stones by the door.
 */
function zhongwangGate(k: Kit): void {
  const [g0, g1, gd] = ZHONGWANG_GATE, gc = (g0 + g1) / 2, eave = 4.1, wf = 0.1, bay = (g1 - g0 - 0.9) / 3;
  // White gable piers at both ends, the hall's back wall in the yard.
  for (const [a, c] of [[g0, g0 + 0.45], [g1 - 0.45, g1]]) k.box(a, c, wf - 0.1, gd, -0.05, eave, WHITE, Facade.WallPlain, true);
  k.box(g0 + 0.45, g1 - 0.45, gd - 0.3, gd, -0.05, eave, WHITE, Facade.WallPlain, true);
  k.box(g0 - 0.05, g1 + 0.05, wf - 0.14, gd + 0.05, -0.05, 0.4, PLINTH);
  // The timber front: posts between the bays, a lintel beam, boards and lattice in the side bays, the door in the middle.
  const f0 = g0 + 0.45;
  for (let i = 0; i <= 3; i++) k.box(f0 + i * bay - 0.12, f0 + i * bay + 0.12, wf + 0.05, wf + 0.3, 0.3, eave, TIMBER);
  k.box(g0 + 0.45, g1 - 0.45, wf + 0.05, wf + 0.3, eave - 0.55, eave - 0.3, TIMBER);
  for (const i of [0, 2]) {
    const a = f0 + i * bay + 0.12, c = f0 + (i + 1) * bay - 0.12;
    k.box(a, c, wf + 0.25, wf + 0.4, 0.3, eave - 0.55, TIMBER, 0, true);
    k.board({ u: (a + c) / 2, w: wf + 0.24, v: 2.05, width: c - a - 0.3, height: 1.2, facing: -1, draw: lattice('#4a3428', '#22180f') });
  }
  const d0 = f0 + bay + 0.12, d1 = f0 + 2 * bay - 0.12;
  k.box(d0, d1, wf + 0.28, wf + 0.36, 0.3, 3.0, DOOR, 0, true);
  k.box(d0, d1, wf + 0.05, wf + 0.4, 3.0, eave - 0.55, TIMBER);
  k.box(d0 - 0.05, d1 + 0.05, wf - 0.02, wf + 0.36, 0.3, 0.42, STONE, Facade.Granite);
  for (const s of [-1, 1]) k.drum(gc + s * (bay / 2 + 0.05), wf - 0.35, 0.3, true);
  k.board({ u: gc, w: wf + 0.04, v: 3.15, width: 1.8, height: 0.48, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#2e2620';
    c.fillRect(0, 0, W, H2);
    c.strokeStyle = '#7d6a4c';
    c.lineWidth = H2 * 0.07;
    c.strokeRect(H2 * 0.06, H2 * 0.06, W - H2 * 0.12, H2 * 0.88);
    // The name in gilt characters (judge B read the old blocks as yellow squares; ISSUES B220).
    c.fillStyle = '#c9a964';
    c.font = `700 ${H2 * 0.56}px ${KAI}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('忠王府', W / 2, H2 * 0.53);
  } });
  k.box(g0 - 0.1, g1 + 0.1, wf - 0.35, gd + 0.15, eave - 0.25, eave, new THREE.Color('#4f4b45'));
  k.roof(g0, g1, wf - 0.95, gd + 0.6, eave, 1.55, 0, false);
}

/**
 * 东段沿街墙 (strip 东北街 478–559, landmarks.md 拙政园 5; ISSUES B218): from the ticket office on, one long white wall in
 * two heights, black plinth, tiled coping, small square lattice windows in stone frames and two small doors, shut; at its
 * east end a gatehouse faced in diagonal grey tiles (砖细) under a hipped roof, its name board over the door, lattice
 * windows either side. The houses the map filled in along here are taken off in zhuozhengVisit.ts.
 */
function zhuozhengEastFront(k: Kit): void {
  const [e0, e1] = EAST_WALL, step = 52, doors = [39, 64];
  for (const [a, c, h] of [[e0, step, 3.9], [step, e1, 4.4]]) {
    k.wall(a, c, 0.1, 0.5, h, WHITE, Facade.WallPlain, doors.filter((d) => d > a && d < c).map((d): [number, number, number, boolean] => [d, 0.62, 2.25, false]));
    k.box(a, c, 0.02, 0.58, -0.05, 0.45, PLINTH);
    k.coping(a, c, 0.3, 0.2, h);
  }
  for (const d of doors) {
    for (const s of [-1, 1]) k.box(d + s * 0.62 - (s > 0 ? 0 : 0.16), d + s * 0.62 + (s > 0 ? 0.16 : 0), -0.04, 0.14, 0, 2.4, STONE, Facade.Granite);
    k.box(d - 0.78, d + 0.78, -0.04, 0.14, 2.25, 2.45, STONE, Facade.Granite);
    k.box(d - 0.62, d + 0.62, 0.26, 0.34, 0, 2.25, DOOR, 0, true);
    k.box(d - 0.78, d + 0.78, -0.2, 0.1, -0.05, 0.12, STONE, Facade.Granite);
  }
  for (let u = e0 + 3.5; u < e1 - 2; u += 4.6) {
    if (doors.some((d) => Math.abs(u - d) < 1.6) || Math.abs(u - step) < 0.8) continue;
    const v = u < step ? 1.9 : 2.2;
    k.box(u - 0.46, u + 0.46, -0.03, 0.12, v - 0.08, v + 0.8, STONE, Facade.Granite);
    k.board({ u, w: -0.04, v, width: 0.72, height: 0.72, facing: -1, draw: lattice('#5f5b53', '#2b2925') });
  }
  // The east gatehouse.
  const g0 = e1, g1 = e1 + 6, gc = (g0 + g1) / 2, gh = 4.9, gd = 2.3;
  k.wall(g0, g1, -0.3, 0.15, gh, TILED, 0, [[gc, 0.85, 2.7, false]]);
  k.wall(g0, g1, gd - 0.35, gd, gh, TILED, 0, [[gc, 0.85, 2.7, false]]);
  k.box(g0, g0 + 0.35, 0.15, gd - 0.35, -0.05, gh, TILED, 0, true);
  k.box(g1 - 0.35, g1, 0.15, gd - 0.35, -0.05, gh, TILED, 0, true);
  k.box(gc - 0.85, gc + 0.85, -0.3, gd, 2.7, gh, TILED);
  k.box(gc - 0.85, gc + 0.85, 0.2, 0.3, 0, 2.7, DOOR, 0, true);
  k.box(g0 - 0.05, g1 + 0.05, -0.38, gd + 0.05, -0.05, 0.42, PLINTH);
  for (const s of [-1, 1]) k.box(gc + s * 0.85 - (s > 0 ? 0 : 0.22), gc + s * 0.85 + (s > 0 ? 0.22 : 0), -0.4, -0.28, 0, 2.95, STONE, Facade.Granite);
  k.box(gc - 1.07, gc + 1.07, -0.4, -0.28, 2.7, 2.95, STONE, Facade.Granite);
  k.box(g0 - 0.15, g1 + 0.15, -0.55, gd + 0.2, gh - 0.3, gh, new THREE.Color('#4f4b45'));
  k.roof(g0 - 0.6, g1 + 0.6, -0.95, gd + 0.6, gh, 1.15, 0.4);
  for (const [u0, u1, v0, v1] of [[g0, gc - 1.07, 0.42, gh - 0.32], [gc + 1.07, g1, 0.42, gh - 0.32], [gc - 1.07, gc + 1.07, 2.95, gh - 0.32]]) {
    k.board({ u: (u0 + u1) / 2, w: -0.312, v: v0, width: u1 - u0, height: v1 - v0, facing: -1, draw: brickTiles });
  }
  for (const s of [-1, 1]) k.board({ u: gc + s * 2.1, w: -0.33, v: 1.7, width: 0.8, height: 0.8, facing: -1, draw: lattice('#5f5b53', '#2b2925') });
  // Its board: dark with pale strokes, not read from the street (the panorama's is not legible).
  k.board({ u: gc, w: -0.33, v: 3.2, width: 1.5, height: 0.55, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#2f2a24';
    c.fillRect(0, 0, W, H2);
    c.strokeStyle = '#8a8170';
    c.lineWidth = H2 * 0.06;
    c.strokeRect(H2 * 0.06, H2 * 0.06, W - H2 * 0.12, H2 * 0.88);
    c.fillStyle = '#d9d2bf';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) c.fillRect(W * (0.18 + i * 0.18) + rnd(i * 7 + j) * W * 0.04, H2 * (0.25 + j * 0.18), W * 0.08, H2 * 0.07);
  } });
}

function zhuozheng(k: Kit): void {
  // The gatehouse: tiled front, the door through it, doors open, a stone frame round the door.
  const H = 5.4, D = 2.6, du = 1.1, dh = 3.0;
  const model = zhuozhengGateModel();
  k.solids.push([-3, -du + 0.1, 0, D, H], [du - 0.1, 3, 0, D, H]);
  k.stops.push([-du, du, 0]);
  if (model) {
    if (k.b) for (const part of model) {
      const p = part.pos;
      for (let i = 0; i + 8 < p.length; i += 9) {
        const a = k.L(p[i], -p[i + 2], p[i + 1]);
        const b = k.L(p[i + 3], -p[i + 5], p[i + 4]);
        const c = k.L(p[i + 6], -p[i + 8], p[i + 7]);
        k.b.tri(a, b, c, part.color);
      }
    }
  } else {
    drawOldZhuozhengGate(k, H, D, du, dh);
  }
  k.board({ u: 0, w: -0.11, v: 3.75, width: 2.3, height: 0.78, facing: -1, draw: plaque('拙政園') });
  // East: the wall and its long picture board, then the ticket office.
  k.wall(3, 17, 0.1, 0.5, 3.8, WHITE, Facade.WallPlain);
  k.box(3, 17, 0.02, 0.58, -0.05, 0.45, PLINTH);
  k.coping(3, 17, 0.3, 0.2, 3.8);
  k.box(4.2, 15.8, -0.06, 0.1, 0.55, 3.25, new THREE.Color('#5a4630'));
  k.board({
    u: 10, w: -0.075, v: 0.65, width: 11.4, height: 2.5, facing: -1,
    draw: (c, W, H2) => {
      c.fillStyle = '#e8e2cf';
      c.fillRect(0, 0, W, H2);
      c.fillStyle = '#2f5a3a';
      c.fillRect(0, 0, W, H2 * 0.04);
      c.fillRect(0, H2 * 0.96, W, H2 * 0.04);
      // The name down the left, the picture, the history to its right.
      c.fillStyle = '#1e3a24';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `700 ${H2 * 0.15}px ${KAI}`;
      [...'拙政园'].forEach((ch, i) => c.fillText(ch, W * 0.06, H2 * (0.3 + i * 0.17)));
      c.font = `600 ${H2 * 0.045}px "Times New Roman", serif`;
      c.fillText('THE HUMBLE ADMINISTRATOR’S GARDEN', W * 0.06, H2 * 0.86);
      gardenPicture(c, W * 0.13, H2 * 0.1, W * 0.45, H2 * 0.8, 11);
      printLines(c, W * 0.62, H2 * 0.14, W * 0.34, H2 * 0.72, '#4a4436', 5);
    },
  });
  // 西售票处: dark timber below under a pent roof, lattice windows above, a hipped roof.
  const t0 = 17, t1 = 27, td = 8;
  k.solids.push([t0, t1, 0, td, 3.5]);
  if (!model) {
    k.box(t0, t1, 0, td, -0.05, 3.5, TIMBER);
    k.roof(t0 - 0.3, t1 + 0.3, -0.85, 0.6, 3.45, 0.45, 0.25, true);
    k.box(t0, t1, 0.6, td, 3.5, 6.6, TIMBER);
    k.box(t0 - 0.1, t1 + 0.1, 0.5, 0.6, 3.7, 6.6, new THREE.Color('#2c1d18'));
    k.roof(t0 - 0.6, t1 + 0.6, -0.1, td + 0.6, 6.6, 1.7, 0.45);
    k.board({ u: (t0 + t1) / 2, w: 0.48, v: 4.0, width: t1 - t0 - 0.6, height: 2.2, facing: -1, draw: lattice('#2c1d18', '#d9e1e4', 28) });
    k.board({ u: (t0 + t1) / 2, w: -0.012, v: 0.15, width: t1 - t0 - 0.4, height: 3.1, facing: -1, draw: (c, W, H2) => {
      c.fillStyle = '#3a2620';
      c.fillRect(0, 0, W, H2);
      c.strokeStyle = '#24170f';
      c.lineWidth = 4;
      for (let x = 0; x < W; x += W / 18) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H2); c.stroke(); }
    } });
  }
  k.board({ u: t0 + 6.2, w: model ? -0.085 : -0.03, v: 2.35, width: 2.4, height: 0.62, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#2a2420';
    c.fillRect(0, 0, W, H2);
    c.strokeStyle = '#d8d2c4';
    c.lineWidth = H2 * 0.05;
    c.strokeRect(H2 * 0.08, H2 * 0.08, W - H2 * 0.16, H2 * 0.84);
    c.fillStyle = '#f0ece2';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${H2 * 0.42}px ${KAI}`;
    c.fillText('西售票处', W * 0.58, H2 * 0.42);
    c.font = `500 ${H2 * 0.16}px ${HEI}`;
    c.fillText('Tickets', W * 0.58, H2 * 0.78);
  } });
  // West: the white wall with its moon gate, shut dark behind.
  // A true circle (月洞门, 全景 at_434_1501 朝 300°): the round head on the wall's notch, its lower quarters filled in
  // over a low threshold, a grey brick ring round it; vines hang over the coping (landmarks.md 拙政园 院外 2).
  const MU = -9.5, MR = 1.18, MC = 1.3;
  k.wall(-15, -3, 0.1, 0.5, 4.0, WHITE, Facade.WallPlain, [[MU, MR, MC, true]]);
  for (const s of [-1, 1]) {
    const arc: [number, number][] = [];
    for (let i = 0; i <= 10; i++) { const a = Math.PI + (s > 0 ? 0.5 : 0) * Math.PI + (i / 10) * Math.PI / 2; arc.push([MU + Math.cos(a) * MR, MC + Math.sin(a) * MR]); }
    const quarter: [number, number][] = s < 0 ? [[MU - MR, 0], [MU, 0], ...arc.reverse()] : [[MU, 0], [MU + MR, 0], ...arc.reverse()];
    k.slab(quarter, 0.1, 0.5, WHITE, Facade.WallPlain);
  }
  for (let i = 0; i < 28; i++) {
    const a0 = (i / 28) * Math.PI * 2, a1 = ((i + 1) / 28) * Math.PI * 2;
    const p = (a: number, r: number): [number, number] => [MU + Math.cos(a) * r, MC + Math.sin(a) * r];
    const [u0, v0] = p(a0, MR), [u1, v1] = p(a1, MR), [U0, V0] = p(a0, MR + 0.14), [U1, V1] = p(a1, MR + 0.14);
    k.quad([u0, 0.06, v0], [U0, 0.06, V0], [U1, 0.06, V1], [u1, 0.06, v1], new THREE.Color('#6f6d68'), dir(k.f, 0, -1));
  }
  k.box(-15, -3, 0.02, 0.58, -0.05, 0.45, PLINTH);
  k.coping(-15, -3, 0.3, 0.2, 4.0);
  const VINE = ['#3d5a2a', '#4b6b30', '#58783a', '#344d25'].map((c) => new THREE.Color(c));
  for (let u = -14.8, i = 0; u < -3.2; u += 0.22 + rnd(i * 7) * 0.2, i++) {
    if (Math.abs(u - MU) < MR + 0.35 && rnd(i * 3) < 0.7) continue;
    const drop = 0.25 + rnd(i * 5 + 1) ** 1.6 * 1.7, wide = 0.18 + rnd(i * 11) * 0.3;
    // Each strand hangs as loose single leaves, a small tilted triangle each, thinning and wandering as it falls: not
    // stacked boxes, which read as voxels (zz q2 both judges, B219; before: clumps, B217).
    const front = dir(k.f, 0, -1);
    for (let z = 4.12, j = 0, x = u, wd = wide; z > 3.98 - drop && wd > 0.04; j++) {
      const n = Math.max(1, Math.round(wd / 0.06));
      for (let q = 0; q < n; q++) {
        const r1 = rnd(i * 31 + j * 7 + q), r2 = rnd(i * 37 + j * 11 + q), r3 = rnd(i * 41 + j * 13 + q);
        const cu = x + wd * (q + r1) / n, cv = z - r2 * 0.1, cw = 0.06 - r3 * 0.1, sz = 0.06 + r1 * 0.05, a = r2 * Math.PI * 2;
        k.tri([cu + Math.cos(a) * sz, cw, cv + Math.sin(a) * sz], [cu + Math.cos(a + 2.3) * sz, cw - 0.02, cv + Math.sin(a + 2.3) * sz],
          [cu + Math.cos(a + 4.1) * sz * 0.8, cw + 0.02, cv + Math.sin(a + 4.1) * sz * 0.8], VINE[(i + j + q) % 4], front);
      }
      z -= 0.09;
      x += (rnd(i * 23 + j) - 0.5) * 0.08 + wd * 0.06;
      wd *= 0.88;
    }
    // Along the coping, a ragged mat of leaves over its edge.
    for (let q = 0; q < 6; q++) {
      const r1 = rnd(i * 43 + q), r2 = rnd(i * 47 + q), cu = u - 0.05 + (wide + 0.1) * r1, cv = 3.98 + r2 * 0.24, sz = 0.08 + r2 * 0.06, a = r1 * 6.3;
      k.tri([cu + Math.cos(a) * sz, -0.12 + r2 * 0.1, cv + Math.sin(a) * sz], [cu + Math.cos(a + 2.2) * sz, -0.1, cv + Math.sin(a + 2.2) * sz],
        [cu + Math.cos(a + 4.2) * sz, -0.06, cv + Math.sin(a + 4.2) * sz], VINE[(i + q) % 4], UP);
    }
  }
  k.box(MU - MR, MU + MR, 0.4, 0.46, 0, MC + MR, DOOR, 0, true);
  k.board({ u: -6, w: 0.088, v: 1.5, width: 1.0, height: 0.62, facing: -1, draw: plaque('全国重点文物保护单位', { bg: '#2b2b2b', fg: '#d8d4c8', frame: '#555', rtl: false, font: HEI }) });
  if (model) {
    zhuozhengEastFront(k);
    zhongwangGate(k);
  }
}

function drawOldZhuozhengGate(k: Kit, H: number, D: number, du: number, dh: number): void {
  k.box(-3, -du, 0, D, -0.05, H, TILED);
  k.box(du, 3, 0, D, -0.05, H, TILED);
  k.box(-du, du, 0, D, dh, H, TILED);
  k.quad([-du, 0, dh], [du, 0, dh], [du, D, dh], [-du, D, dh], EAVE_UNDER, DOWN);
  for (const s of [-1, 1]) {
    k.box(s * du - (s > 0 ? 0 : 0.3), s * du + (s > 0 ? 0.3 : 0), -0.08, 0.02, 0, dh + 0.3, STONE_WARM, Facade.Granite);
    k.box(s > 0 ? du - 0.1 : -du, s > 0 ? du : -du + 0.1, 0.35, du + 0.3, 0, dh - 0.05, DOOR);
    k.box(s > 0 ? du : -3.05, s > 0 ? 3.05 : -du, -0.1, D + 0.05, -0.05, 0.4, PLINTH);
  }
  k.box(-du - 0.3, du + 0.3, -0.08, 0.02, dh, dh + 0.3, STONE_WARM, Facade.Granite);
  k.box(-3.15, 3.15, -0.25, D + 0.15, H - 0.3, H, new THREE.Color('#4f4b45'));
  k.roof(-3.7, 3.7, -0.75, D + 0.6, H, 1.35, 0.55);
  for (const [u0, u1, v0, v1] of [[-3, -du - 0.3, 0.4, H - 0.32], [du + 0.3, 3, 0.4, H - 0.32], [-du - 0.3, du + 0.3, dh + 0.3, H - 0.32]]) {
    k.board({ u: (u0 + u1) / 2, w: -0.012, v: v0, width: u1 - u0, height: v1 - v0, facing: -1, draw: brickTiles });
  }
}

// ----- 苏州博物馆's gate (ISSUES B126; B202 盲判第一轮后, _07, _79, _80, _81, 东北街全景 2017-05 300–355) -----
/** The museum's plaster, new and clean (no atlas picture, so none of the town's streaks: B202), as its buildings'. */
const MUSEUM_WHITE = new THREE.Color('#ecebe6');
/** The canopy's steel, light grey (_07: the trusses read near white against the glass). */
const MUSEUM_STEEL = new THREE.Color('#b9bcbe');
/** The canopy's glass seen from below, the sky through it; the timber louvres under it; its top, grey glass and slats. */
const MUSEUM_LOUVRE = new THREE.Color('#86684e');
/** The leaves of the gate: oxblood lacquer (_07). */
const MUSEUM_DOOR = new THREE.Color('#6e2a22');
/** The museum's grey stone (caps, plinths, piers, the panel's frame): plain, no granite atlas, whose dark mottle read as stains (盲判第一轮). */
const MUSEUM_STONE = new THREE.Color('#656c73');
/** The forecourt paved inside the gate, [u0, u1, w0, w1] in the gate's frame (from the gate to the hall's front). */
const MUSEUM_FORECOURT = [-10, 10, 0.65, 16.6] as const;
/** The forecourt's granite slabs (_81): a light grey. */
const MUSEUM_PAVING = new THREE.Color('#c9cac7');

/**
 * A museum street wall from u0 to u1, its street face at w0 (the street on -w), w1 behind, h high: white in a grey
 * stone frame, a grey plinth and coping, under the coping a row of small white panels between short grey posts over a
 * grey band, a grey pilaster every five or six metres (_79, _80, 全景 324–355). `skip`: spans of u with no posts
 * (the name panel).
 */
function museumWall(k: Kit, u0: number, u1: number, w0: number, w1: number, h: number, skip: [number, number][] = []): void {
  k.wall(u0, u1, w0, w1, h, MUSEUM_WHITE, 0);
  const d = 0.06;
  k.box(u0, u1, w0 - d, w1 + d, h - 0.32, h + 0.06, MUSEUM_STONE, 0);
  k.box(u0, u1, w0 - d, w1 + d, -0.05, 0.45, MUSEUM_STONE, 0);
  k.box(u0, u1, w0 - 0.04, w1 + 0.04, h - 0.98, h - 0.84, MUSEUM_STONE, 0, false, false);
  const free = (u: number) => !skip.some(([a, c]) => u > a - 0.2 && u < c + 0.2);
  const n = Math.max(1, Math.round((u1 - u0) / 1.3));
  for (let i = 1; i < n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    if (free(u)) for (const [wa, wb] of [[w0 - 0.04, w0], [w1, w1 + 0.04]]) k.box(u - 0.07, u + 0.07, wa, wb, h - 0.84, h - 0.32, GREY_STONE, 0, false, false);
  }
  const m = Math.max(1, Math.round((u1 - u0) / 5.8));
  for (let i = 0; i <= m; i++) {
    const u = Math.min(u1 - 0.18, Math.max(u0 + 0.18, u0 + ((u1 - u0) * i) / m));
    if (free(u)) k.box(u - 0.18, u + 0.18, w0 - 0.05, w0, 0.45, h - 0.32, MUSEUM_STONE, 0, false, false);
  }
}

/**
 * One pitched roof of the gate's canopy, ridge along the street: pale see-through glass on thin steel glazing bars
 * (Kit.glass), timber louvres a little under the glass, light steel trusses under every bay
 * (top chords, a tie, a zigzag web; nothing standing out past the eaves), a light grey fascia round it (_07 from under
 * it, _81 from the street; 盲判第二轮 read the old opaque top as a striped slab).
 */
function museumCanopyRoof(k: Kit, u0: number, u1: number, wf: number, wb: number, eave: number, ridge: number, bays: number): void {
  const wr = (wf + wb) / 2;
  // (盲判第二轮: a grey top over a pale underside read as one solid striped board: now the glazing bars, the glass as a
  // see-through pane on them, under it the timber louvres as slats with the sky dim through the glass between them.)
  const bars = Math.max(2, Math.round((u1 - u0) / 1.15));
  for (const [wa, wc] of [[wf, wr], [wr, wb]]) {
    const va = wa === wr ? ridge : eave, vc = wc === wr ? ridge : eave;
    for (let i = 1; i < bars; i++) {
      const u = u0 + ((u1 - u0) * i) / bars;
      k.beam([u, wa, va + 0.1], [u, wc, vc + 0.1], 0.05, MUSEUM_STEEL);
    }
    // The glass on the bars (盲判第三轮: with none the sky showed bare between the slats, and from above the timber read
    // as a red-brown grid): pale grey, half see-through.
    k.glass.push([[u0, wa, va + 0.07], [u1, wa, va + 0.07], [u1, wc, vc + 0.07], [u0, wc, vc + 0.07]]);
    // Louvres under the glass, a slat every 0.36 m.
    const n = Math.max(2, Math.round(Math.abs(wc - wa) / 0.36));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, w = wa + (wc - wa) * t, v = va + (vc - va) * t - 0.1;
      k.beam([u0 + 0.05, w, v], [u1 - 0.05, w, v], 0.11, MUSEUM_LOUVRE);
    }
  }
  for (const w of [wf, wb]) k.box(u0 - 0.06, u1 + 0.06, w - 0.06, w + 0.06, eave - 0.12, eave + 0.16, MUSEUM_STEEL);
  for (const u of [u0, u1]) {
    k.beam([u, wf, eave + 0.1], [u, wr, ridge + 0.1], 0.12, MUSEUM_STEEL);
    k.beam([u, wr, ridge + 0.1], [u, wb, eave + 0.1], 0.12, MUSEUM_STEEL);
  }
  for (let i = 0; i <= bays; i++) {
    const u = u0 + 0.15 + ((u1 - u0 - 0.3) * i) / bays;
    const tie = eave - 0.45;
    k.beam([u, wf + 0.1, eave - 0.06], [u, wr, ridge - 0.08], 0.09, MUSEUM_STEEL);
    k.beam([u, wr, ridge - 0.08], [u, wb - 0.1, eave - 0.06], 0.09, MUSEUM_STEEL);
    k.beam([u, wf + 0.5, tie], [u, wb - 0.5, tie], 0.07, MUSEUM_STEEL);
    // The web: a zigzag between the tie and the top chords.
    const seg = 4;
    for (let j = 0; j < seg; j++) {
      const ta = j / seg, tb = (j + 1) / seg;
      const wa = wf + 0.5 + (wb - wf - 1.0) * ta, wc = wf + 0.5 + (wb - wf - 1.0) * tb;
      const top = (w: number) => eave - 0.08 + (ridge - eave) * (1 - Math.abs(w - wr) / ((wb - wf) / 2));
      if (j % 2 === 0) k.beam([u, wa, tie], [u, wc, top(wc) - 0.05], 0.05, MUSEUM_STEEL);
      else k.beam([u, wa, top(wa) - 0.05], [u, wc, tie], 0.05, MUSEUM_STEEL);
    }
  }
}

function museum(k: Kit): void {
  const H = 4.6;
  // The walls either side of the gate (the name panel on the east one).
  museumWall(k, -28, -5.4, 0.15, 0.6, H);
  museumWall(k, 5.4, 17, 0.15, 0.6, H, [[8.6, 14.6]]);
  // The gateway's piers, dark grey stone; over the opening a grey lintel.
  for (const s of [-1, 1]) k.box(s > 0 ? 4.3 : -5.4, s > 0 ? 5.4 : -4.3, -0.1, 1.4, -0.05, 5.0, MUSEUM_STONE, 0, true);
  k.box(-4.3, 4.3, 0.25, 1.2, 4.05, 4.6, MUSEUM_STONE, 0);
  // Either side of the way in a fixed grille of upright steel bars; between them the two oxblood leaves, open back
  // into the forecourt, each with its half of the round ring handle on its edge (_07: shut, the ring whole).
  for (const s of [-1, 1]) {
    const a = s * 2.9, c = s * 4.3;
    k.box(Math.min(a, c), Math.max(a, c), 0.55, 0.65, 0, 0.12, IRON, 0, true);
    k.box(Math.min(a, c), Math.max(a, c), 0.55, 0.65, 3.9, 4.05, IRON);
    for (let u = Math.min(a, c) + 0.06; u < Math.max(a, c); u += 0.13) k.box(u - 0.02, u + 0.02, 0.58, 0.62, 0.12, 3.9, IRON, 0, false, false);
    const leaf0 = s * 2.95, leaf1 = s * 3.05;
    k.box(Math.min(leaf0, leaf1), Math.max(leaf0, leaf1), 0.7, 2.15, 0, 3.9, MUSEUM_DOOR, 0, true);
    // The half ring on the leaf's face toward the way in, at its free edge (w 2.15), and the bar across it.
    const fu = s * 2.93;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI, a1 = ((i + 1) / 8) * Math.PI;
      k.beam([fu, 2.15 - 0.42 * Math.sin(a0), 1.55 + 0.42 * Math.cos(a0)], [fu, 2.15 - 0.42 * Math.sin(a1), 1.55 + 0.42 * Math.cos(a1)], 0.045, MUSEUM_STEEL);
    }
    k.beam([fu, 2.05, 1.25], [fu, 2.05, 1.85], 0.04, MUSEUM_STEEL);
  }
  k.stops.push([-2.9, 2.9, 0.6]);
  // The canopy: two pitched roofs one over the other, ridges along the street, thrown out over the pavement.
  museumCanopyRoof(k, -6.9, 6.9, -2.6, 5.6, 5.35, 6.35, 6);
  museumCanopyRoof(k, -5.2, 5.2, -0.9, 3.9, 6.75, 7.4, 4);
  for (const su of [-1, 1]) for (const w of [-0.6, 3.6]) k.beam([su * 4.9, w, 6.35], [su * 4.9, w, 6.75], 0.1, MUSEUM_STEEL);
  for (const s of [-1, 1]) for (const w of [0.2, 3.6]) k.beam([s * 4.85, w, 5.0], [s * 4.85, w, 5.3], 0.16, MUSEUM_STEEL);
  // The forecourt inside the gate paved in grey granite slabs in a grid (_81, _66; 盲判第二轮: the bare ground read as flat
  // beige), from the gate to the hall's front, between the side halls (under their walls where they stand). Over the
  // map's plaza (SURFACE_Y.plaza 0.05, drawn with a polygon offset toward the eye, so a few cm over it); people stand on
  // it (museumForecourtPad, Terrain.setPads).
  {
    const [u0, u1, w0, w1] = MUSEUM_FORECOURT, v = SURFACE_Y.museumForecourt;
    k.quad([u0, w0, v], [u1, w0, v], [u1, w1, v], [u0, w1, v], MUSEUM_PAVING, UP,
      { kind: Facade.Paving, seed: 23, uv: [[u0 / 1.2, w0], [u1 / 1.2, w0], [u1 / 1.2, w1], [u0 / 1.2, w1]] });
  }
  // The name panel on the east wall: white framed in grey stone.
  k.box(8.6, 14.6, -0.35, 0.15, 0.9, 4.0, MUSEUM_STONE, 0, true);
  k.board({ u: 11.6, w: -0.362, v: 1.05, width: 5.7, height: 2.8, facing: -1, draw: (c, W0, H2) => {
    c.fillStyle = '#f5f4ef';
    c.fillRect(0, 0, W0, H2);
    // (盲判第三轮: the canvas is a power of two wide, so drawn square in its pixels everything came out narrow; drawn
    // here in the board's own proportions, W the width that keeps a square square.)
    const sx = W0 / H2 / (5.7 / 2.8), W = W0 / sx;
    c.save();
    c.scale(sx, 1);
    c.fillStyle = '#222';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 ${H2 * 0.2}px ${KAI}`;
    c.fillText('苏州博物馆', W / 2, H2 * 0.44);
    c.font = `600 ${H2 * 0.07}px ${HEI}`;
    c.fillText('SUZHOU MUSEUM', W / 2, H2 * 0.62);
    // Over the name the museum's mark, a square seal: red, a thin white line inside, 苏博 in white.
    const s = H2 * 0.13, x0 = W / 2 - s / 2, y0 = H2 * 0.15;
    c.fillStyle = '#a3262a';
    c.fillRect(x0, y0, s, s);
    c.strokeStyle = '#f5f4ef';
    c.lineWidth = s * 0.05;
    c.strokeRect(x0 + s * 0.1, y0 + s * 0.1, s * 0.8, s * 0.8);
    c.fillStyle = '#f5f4ef';
    c.font = `700 ${s * 0.34}px ${KAI}`;
    c.fillText('苏', W / 2, y0 + s * 0.33);
    c.fillText('博', W / 2, y0 + s * 0.69);
    c.restore();
  } });
  // The awning over the queue along the west wall: grey canvas on X-braced steel legs, a scalloped valance.
  const q0 = -27, q1 = -5.8, qf = -2.4, qh = 2.45, qr = 2.85;
  k.quad([q0, qf, qh], [q1, qf, qh], [q1, -1.1, qr], [q0, -1.1, qr], CANVAS, UP);
  k.quad([q0, -1.1, qr], [q1, -1.1, qr], [q1, 0.12, qh + 0.1], [q0, 0.12, qh + 0.1], CANVAS, UP);
  k.quad([q0, qf, qh], [q1, qf, qh], [q1, 0.12, qh + 0.1], [q0, 0.12, qh + 0.1], new THREE.Color('#6f7377'), DOWN);
  k.box(q0, q1, qf - 0.02, qf + 0.02, qh - 0.3, qh, CANVAS);
  const legs = Math.round((q1 - q0) / 3);
  for (let i = 0; i <= legs; i++) {
    const u = q0 + ((q1 - q0) * i) / legs;
    k.box(u - 0.05, u + 0.05, qf + 0.05, qf + 0.15, 0, qh, STEEL, 0, true);
    k.beam([u, qf + 0.1, qh], [u, 0.12, qh + 0.08], 0.05, STEEL);
    if (i < legs) {
      const u1 = q0 + ((q1 - q0) * (i + 1)) / legs;
      k.beam([u, qf + 0.1, 0.1], [u1, qf + 0.1, qh - 0.2], 0.04, STEEL);
      k.beam([u, qf + 0.1, qh - 0.2], [u1, qf + 0.1, 0.1], 0.04, STEEL);
    }
  }
  k.board({ u: -18, w: -0.1, v: 1.6, width: 0.7, height: 0.5, facing: -1, draw: (c, W, H2) => { c.fillStyle = '#f2f2ee'; c.fillRect(0, 0, W, H2); printLines(c, W * 0.1, H2 * 0.15, W * 0.8, H2 * 0.7, '#333', 9); } });
}

function shizilin(k: Kit): void {
  const H = 5.0;
  // The exit beside the gate (园林路 2019-04 (481,1304): a plain stone-framed door under a small dark name board,
  // steps down inside; landmarks.md 狮子林 院外 3). The garden's walks end here (shizilinVisit.ts yardExit).
  const EXIT = 10.5;
  // In pieces round the two doors: drawn as one outline with both notches, two triangles of its face came out as dark
  // wedges right of the name board and by the exit (szl q15 q41, both judges).
  k.wall(-12, -1.5, 0, 0.5, H, WHITE, Facade.WallPlain);
  const arch: [number, number][] = [[-1.5, 2.4]];
  for (let i = 1; i < 12; i++) { const a = Math.PI - (i / 12) * Math.PI; arch.push([Math.cos(a) * 1.5, 2.4 + Math.sin(a) * 1.5]); }
  arch.push([1.5, 2.4], [1.5, H], [-1.5, H]);
  k.slab(arch, 0, 0.5, WHITE, Facade.WallPlain);
  k.wall(1.5, EXIT - 0.66, 0, 0.5, H, WHITE, Facade.WallPlain);
  k.slab([[EXIT - 0.66, 2.3], [EXIT + 0.66, 2.3], [EXIT + 0.66, H], [EXIT - 0.66, H]], 0, 0.5, WHITE, Facade.WallPlain);
  k.wall(EXIT + 0.66, 12, 0, 0.5, H, WHITE, Facade.WallPlain);
  k.stops.push([-1.5, 1.5, 0.25], [EXIT - 0.66, EXIT + 0.66, 0.25]);
  for (const s of [-1, 1]) k.box(EXIT + s * 0.66 - (s > 0 ? 0 : 0.2), EXIT + s * 0.66 + (s > 0 ? 0.2 : 0), -0.07, 0.57, 0, 2.5, STONE_WARM, Facade.Granite);
  k.box(EXIT - 0.86, EXIT + 0.86, -0.07, 0.57, 2.3, 2.52, STONE_WARM, Facade.Granite);
  k.box(EXIT - 0.66, EXIT + 0.66, -0.04, 0.54, -0.05, 0.1, STONE, Facade.Granite);
  k.board({ u: EXIT, w: -0.08, v: 2.62, width: 1.1, height: 0.36, facing: -1, draw: plaque('出口') });
  if (shizilinGardenModel()) {
    // 南端停车场门 (全景 (497,1243)、(493,1254), 院外 4): two square stone piers, each with a little tiled cap and a
    // tablet let into its face, a steel sliding gate shut between them; the yard's low white wall runs on south.
    const P0 = -19.45, P1 = -12.45, PH = 2.55;
    for (const u of [P0, P1]) {
      k.box(u - 0.3, u + 0.3, -0.3, 0.3, -0.05, PH, STONE_WARM, Facade.Granite, true);
      k.box(u - 0.36, u + 0.36, -0.36, 0.36, PH, PH + 0.12, STONE, Facade.Granite);
      k.roof(u - 0.5, u + 0.5, -0.48, 0.48, PH + 0.12, 0.34, 0.06, true, 0);
      k.box(u - 0.19, u + 0.19, -0.33, -0.3, 0.8, 1.95, new THREE.Color('#4a4b4a'));
    }
    for (const v of [0.12, 0.9, 1.62]) k.box(P0 + 0.3, P1 - 0.3, -0.05, 0.05, v, v + 0.07, STEEL, 0, v > 1.5);
    for (let u = P0 + 0.42; u < P1 - 0.3; u += 0.16) k.box(u - 0.018, u + 0.018, -0.03, 0.03, 0.12, 1.72, STEEL);
    k.board({ u: P1 - 1.2, w: -0.08, v: 1.0, width: 0.9, height: 0.42, facing: -1, draw: plaque('停车场', { bg: '#2f4f7a', fg: '#f2f2ee', frame: '#f2f2ee', rtl: false, font: 'sans-serif' }) });
    // 潘儒巷: the garden's back wall keeps only shut doors (现实表 E3-潘儒巷 南 372–459: stone frames, red leaves, a
    // carved lintel); the opening the map had there is closed (shizilinVisit.ts).
    const WU = 68.45, W0 = 41.75, W1 = 43.15;
    for (const s of [-1, 1]) {
      const face = WU + s * 0.16, out = s * 0.08;
      const a = Math.min(face, face + out), b = Math.max(face, face + out);
      k.box(a, b, W0 - 0.18, W0, 0, 2.5, STONE_WARM, Facade.Granite);
      k.box(a, b, W1, W1 + 0.18, 0, 2.5, STONE_WARM, Facade.Granite);
      k.box(a, b, W0 - 0.18, W1 + 0.18, 2.32, 2.5, STONE_WARM, Facade.Granite);
      k.box(Math.min(face, face + s * 0.03), Math.max(face, face + s * 0.03), W0, W1, 0, 2.32, LACQUER);
      k.box(Math.min(face, face + s * 0.045), Math.max(face, face + s * 0.045), (W0 + W1) / 2 - 0.012, (W0 + W1) / 2 + 0.012, 0, 2.32, TIMBER);
      k.box(a, b, W0 - 0.3, W1 + 0.3, 2.55, 2.85, new THREE.Color('#8e8a82'));
    }
  }
  k.box(-12, 12, -0.06, 0.56, -0.05, 0.4, PLINTH);
  // The coping: a dark band of tiles and bricks under the tiled roof.
  k.box(-12.1, 12.1, -0.16, 0.66, H - 0.42, H, new THREE.Color('#3f4044'));
  k.coping(-12.15, 12.15, 0.25, 0.42, H, 0.45);
  // Black iron gates folded back inside, a stone sill.
  for (const s of [-1, 1]) {
    for (const u of [1.5, 2.2, 2.9]) k.box(s * u - 0.03, s * u + 0.03, 0.55, 0.62, 0, 3.4, IRON);
    for (const v of [0.15, 1.7, 3.35]) k.box(s > 0 ? 1.5 : -2.9, s > 0 ? 2.9 : -1.5, 0.55, 0.62, v, v + 0.06, IRON);
  }
  k.box(-1.5, 1.5, -0.04, 0.54, -0.05, 0.08, STONE, Facade.Granite);
  k.board({ u: 0, w: -0.02, v: 4.08, width: 1.9, height: 0.62, facing: -1, draw: plaque('獅子林', { bg: '#3a2f25', fg: '#d9c08a' }) });
  // The poster in its frame to the right, a notice to the left, a notice stand by the kerb.
  k.box(4.6, 6.9, -0.08, 0, 1.25, 3.2, new THREE.Color('#4a3d33'));
  // The framed garden picture (全景 (490,1268): the rockery and a pavilion over water, a title in the corner).
  k.board({ u: 5.75, w: -0.09, v: 1.35, width: 2.1, height: 1.75, facing: -1, draw: (c, W, H2) => {
    const sky = c.createLinearGradient(0, 0, 0, H2);
    sky.addColorStop(0, '#dfe6e2');
    sky.addColorStop(1, '#c9d2c6');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H2);
    c.fillStyle = '#5f7f6a';
    for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(W * (0.05 + i * 0.12), H2 * (0.32 + rnd(i) * 0.08), W * (0.08 + rnd(i + 9) * 0.05), 0, Math.PI * 2); c.fill(); }
    // Grey holed lake rocks piled into a ridge, a pavilion on top.
    for (let i = 0; i < 14; i++) {
      c.fillStyle = ['#a9a8a0', '#8f8e87', '#bdbcb4'][i % 3];
      c.beginPath(); c.ellipse(W * (0.12 + i * 0.058), H2 * (0.6 - rnd(i + 3) * 0.12), W * 0.05, H2 * (0.07 + rnd(i + 30) * 0.06), rnd(i) * 2, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#5d5c57';
      c.beginPath(); c.arc(W * (0.12 + i * 0.058), H2 * (0.6 - rnd(i + 3) * 0.12), W * 0.011, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#3a3a38';
    c.beginPath(); c.moveTo(W * 0.5, H2 * 0.3); c.lineTo(W * 0.62, H2 * 0.4); c.lineTo(W * 0.38, H2 * 0.4); c.fill();
    c.fillStyle = '#7a3524';
    c.fillRect(W * 0.41, H2 * 0.4, W * 0.02, H2 * 0.1); c.fillRect(W * 0.57, H2 * 0.4, W * 0.02, H2 * 0.1);
    const water = c.createLinearGradient(0, H2 * 0.7, 0, H2);
    water.addColorStop(0, '#7f9c93');
    water.addColorStop(1, '#5d7a73');
    c.fillStyle = water;
    c.fillRect(0, H2 * 0.72, W, H2 * 0.28);
    c.fillStyle = '#2e2a26';
    c.font = `700 ${H2 * 0.12}px ${KAI}`;
    c.fillText('狮子林', W * 0.06, H2 * 0.16);
    c.strokeStyle = '#3b2f26';
    c.lineWidth = W * 0.02;
    c.strokeRect(0, 0, W, H2);
  } });
  k.board({ u: -2.6, w: -0.01, v: 1.5, width: 0.6, height: 0.8, facing: -1, draw: (c, W, H2) => { c.fillStyle = '#f4f2ec'; c.fillRect(0, 0, W, H2); printLines(c, W * 0.1, H2 * 0.1, W * 0.8, H2 * 0.8, '#444', 3); } });
  for (const s of [-1, 1]) k.box(-7 + s * 0.45 - 0.03, -7 + s * 0.45 + 0.03, -1.6, -1.54, 0, 1.1, IRON, 0, true);
  k.box(-7.55, -6.45, -1.62, -1.54, 1.0, 1.85, new THREE.Color('#2f5f9a'));
  k.board({ u: -7, w: -1.63, v: 1.06, width: 1.0, height: 0.74, facing: -1, draw: (c, W, H2) => { c.fillStyle = '#e9eef2'; c.fillRect(0, 0, W, H2); c.fillStyle = '#2f5f9a'; c.fillRect(0, 0, W, H2 * 0.18); printLines(c, W * 0.08, H2 * 0.28, W * 0.84, H2 * 0.62, '#333', 13); } });
}

function beisita(k: Kit): void {
  // A granite plinth, four posts each row front and back, red beams, three roofs.
  k.box(-7.2, 7.2, -0.8, 4.0, -0.05, 0.3, STONE, Facade.Granite);
  const posts = [-5.8, -2.6, 2.6, 5.8];
  for (const u of posts) for (const w of [0.4, 2.8]) {
    k.box(u - 0.3, u + 0.3, w - 0.3, w + 0.3, 0.3, 0.7, STONE, Facade.Granite);
    k.box(u - 0.2, u + 0.2, w - 0.2, w + 0.2, 0.7, Math.abs(u) < 3 ? 5.6 : 4.6, LACQUER, 0, true);
  }
  for (const w of [0.4, 2.8]) {
    for (const s of [-1, 1]) k.box(s > 0 ? 2.6 : -5.8, s > 0 ? 5.8 : -2.6, w - 0.18, w + 0.18, 3.9, 4.5, LACQUER);
    k.box(-2.6, 2.6, w - 0.18, w + 0.18, 4.4, 5.0, LACQUER);
  }
  // Bracket bands (斗拱) under the roofs, dark green and gold.
  k.box(-2.9, 2.9, 0.1, 3.1, 5.0, 5.6, new THREE.Color('#2f4a3e'));
  for (const s of [-1, 1]) k.box(s > 0 ? 2.6 : -6.1, s > 0 ? 6.1 : -2.6, 0.1, 3.1, 4.5, 4.6, new THREE.Color('#2f4a3e'));
  k.roof(-3.9, 3.9, -1.0, 4.2, 5.6, 1.9, 0.8);
  for (const s of [-1, 1]) k.roof(s > 0 ? 2.4 : -7.2, s > 0 ? 7.2 : -2.4, -0.7, 3.9, 4.6, 1.3, 0.7);
  k.board({ u: 0, w: 0.2, v: 4.4, width: 2.2, height: 0.55, facing: -1, draw: plaque('報恩寺', { bg: '#8c2018', fg: '#e8c463', frame: '#e8c463' }) });
  k.stops.push([-2.4, 2.4, 1.6]);
}

function shuangta(k: Kit): void {
  const D = 5.5;
  // The white gable wall on the west stepping up above the roof (马头墙), the plain wall on the east.
  k.box(-5.45, -5.0, -0.4, D + 0.3, -0.05, 4.4, WHITE, Facade.WallPlain, true);
  k.box(-5.45, -5.0, 0.8, D - 0.8, 4.4, 5.6, WHITE, Facade.WallPlain);
  for (const [w0, w1, top] of [[-0.4, 0.8, 4.4], [0.8, D - 0.8, 5.6], [D - 0.8, D + 0.3, 4.4]]) {
    k.box(-5.6, -4.85, w0, w1, top, top + 0.18, RIDGE);
    k.tri([-5.225, w0, top + 0.18], [-5.225, w0 - 0.5, top + 0.75], [-5.225, w0 + 0.3, top + 0.18], RIDGE, dir(k.f, -1, 0));
  }
  k.box(5.0, 5.35, 0, D, -0.05, 3.9, WHITE, Facade.WallPlain, true);
  // The inner wall with the way through, the floor's stone edge.
  k.wall(-5.0, 5.0, 2.3, 2.55, 3.9, WHITE, Facade.WallPlain, [[0, 0.95, 2.65, false]]);
  k.box(-5.0, 5.0, -0.1, 2.3, -0.05, 0.15, STONE, Facade.Granite);
  // Dark posts along the open front, a beam, the lattice frieze under it.
  for (const u of [-4.85, -1.7, 1.7, 4.85]) k.box(u - 0.12, u + 0.12, 0.15, 0.4, 0.15, 3.6, TIMBER);
  k.box(-5.0, 5.0, 0.12, 0.42, 3.35, 3.9, TIMBER);
  k.board({ u: 0, w: 0.1, v: 2.95, width: 9.4, height: 0.4, facing: -1, draw: lattice('#3a2a22', '#efeae0', 18) });
  // Red railings between the posts, open in the middle bay.
  for (const [a, c] of [[-4.75, -1.85], [1.85, 4.75]]) {
    k.box(a, c, 0.24, 0.32, 0.18, 0.28, FENCE_RED, 0, true);
    k.box(a, c, 0.24, 0.32, 1.05, 1.15, FENCE_RED);
    for (let u = a + 0.08; u < c; u += 0.17) k.box(u - 0.025, u + 0.025, 0.25, 0.31, 0.28, 1.05, FENCE_RED);
  }
  k.stops.push([-1.7, 1.7, 0.3]);
  for (const s of [-1, 1]) k.lantern(s * 3.3, 0.8, 2.75);
  k.lantern(0, 1.4, 2.85, 0.26);
  k.roof(-5.6, 5.9, -0.85, D + 0.5, 3.9, 1.7, 0.4, false);
  k.lion(6.1, -0.55);
}

// 沧浪亭 (二级清单「沧浪亭」, ISSUES B247; data/cache/landmarks/cl/pano/ gate_2022-01_h193_z40, _h192_z18_plaque,
// gate_2019_h202_z20_plaque, gate_2022-09_h128_z45_W, overview_2022-01_h191): across the slab bridge, one flat white wall
// set back from the water behind a raised stone landing (the garden's ground a few steps over the street), its coping a
// row of small grey tiles over a light grey 枋子, a grey plinth; in its middle the door open in a dark brown frame under a
// grey brick hood (几层砖叠出, its top course jutting out, its ends curled), a board let into the hood; no tiled hood, no
// lattice windows. At its west end a square pier over the coping under a little tiled cap; at both ends a lower white wall
// stepping down to the water, closing the landing. A slim tree and a clipped box ball either side of the door, a small
// black-framed board on the wall west of it. The gate hall behind keeps under the coping: no roof seen from the street.
// Sizes in CL_GATE (the bridge's level, the landing, the steps down inside: terrain.ts 沧浪亭 段, canglang.ts).
const CL_WHITE = new THREE.Color('#efede7');
const CL_FANG = new THREE.Color('#b4b1a9');
const CL_PLINTH = new THREE.Color('#8b8a85');
const CL_BRICK = new THREE.Color('#8e8d88');
const CL_BRICK_DARK = new THREE.Color('#777671');
const CL_DOORFRAME = new THREE.Color('#4a3424');
const CL_LANDING_TOP = new THREE.Color('#8f8c84');
export const CL_GATE = {
  /**
   * The wall's face from the gate's line (w), its thickness, the 枋子's foot (over the gate's ground: the landing is L of
   * it), the 枋子's depth, the coping's rise. (gate_2022-01_h193_z40: the wall about 2.5 door frames' width over the
   * landing, its 枋子 a quarter of a frame's width deep; b1's 3.45 m left no room for the hood, judges b1 第 1 项.)
   */
  face: 1.2, thick: 0.42, body: 4.88, fang: 0.36, rise: 0.36,
  /** Its ends (u, west +), the west pier's width, the low end walls' tops. */
  west: 5.2, east: -5.2, pier: 0.62, pierTop: 6.0, low: 2.5,
  /** The door: half the opening, its height, the frame's width. */
  door: { half: 0.78, h: 2.55, frame: 0.12 },
  /**
   * The grey brick hood (门罩) sitting on the door frame (gate_2022-01_h192_z18_plaque, _h193_z40 zoomed, 2019_h202_z20):
   * its body half as wide as the frame's outer half and a ninth more, its top course (砖檐) 1.42 of it; its height (to
   * the top course's top, the curls a little more) 0.75 of the frame's width; a strip of white wall over it to the 枋子.
   */
  hood: { body: 1.0, eave: 1.28, h: 1.32, curl: 0.14 },
  /** The raised landing before the wall (top over the ground: just under the bridge deck's 0.63, terrain.ts CANGLANG_BRIDGE, which runs on over it), and the gate hall's depth behind it. */
  landing: 0.6, depth: 4.6,
  /** The gate hall's low roof behind the wall: its eave over the landing, and its ridge this far under the 枋子's foot. */
  hall: { eave: 2.4, under: 0.3 },
};
export type ClGate = typeof CL_GATE;
/** The end walls' rolled cap, and the dark line along its rim. */
const CL_CAP = new THREE.Color('#939496');
const CL_CAP_EDGE = new THREE.Color('#505153');

/** The low end walls' foot under the landing's top (m): they stand on the landing, not down the bank (B247 第三批). */
export const CL_END_FOOT = -0.02;
/**
 * The low end walls' top (gate_2019_h202_z40 x 700–805, gate_2022-01_h193_z40 x 840–960: one whole white wall, its front
 * to the water up nearly to the top, the top falling a little from the wall's line and turning down over a small round
 * shoulder): [w, v] from the back (w = face, v = landing + low) along a straight top falling to `corner` over the landing
 * at the front's line (w −0.2, a hand in from the landing's edge at w −0.35), then a quarter round of radius `r` tangent
 * to it ending upright on the front, which runs straight down to the foot. v over the gate's ground. (B247 第三批's
 * cos^0.8 sweep down to 1.45 over the landing read as a dark arc hung in the air, judges' 复核; B247 复修.)
 */
export const CL_END_TOP = { wf: -0.2, corner: 2.18, r: 0.36 };
export function clEndWall(C: ClGate = CL_GATE, K = CL_END_TOP): [number, number][] {
  const D = C.face - K.wf, vb = C.landing + C.low, s = (vb - C.landing - K.corner) / D, k = Math.hypot(1, s);
  // (x forward from the wall's line; the round's centre r behind the front and r under the top line.)
  const cx = D - K.r, cy = vb - s * cx - K.r * k, a0 = Math.atan(s), xt = cx + K.r * Math.sin(a0), out: [number, number][] = [];
  const NL = 6, NA = 8;
  for (let i = 0; i < NL; i++) { const x = (xt * i) / NL; out.push([C.face - x, vb - s * x]); }
  for (let j = 0; j <= NA; j++) { const a = a0 + ((Math.PI / 2 - a0) * j) / NA; out.push([C.face - (cx + K.r * Math.sin(a)), cy + K.r * Math.cos(a)]); }
  return out;
}

/** An upright box in the gate's frame [u, w, v]. */
export interface ClBox { u0: number; u1: number; w0: number; w1: number; v0: number; v1: number }
/**
 * One low end wall: its white body between ua and ub from `foot` up to `prof` (its top's curve, [w, v] from the wall's line
 * to the front), its grey plinth, and its rolled cap: per point of `base` (the cap's own curve, normally prof) one closed
 * cross-section ring [u, w, v] — the half-round over the top, a drip down each side a little out from the body, its
 * underside back in to the body's face — whose edge from ring[inner] to ring[inner + 1] runs inside the body (not drawn).
 */
export interface ClEnd { ua: number; ub: number; foot: number; prof: [number, number][]; base: [number, number][]; cap: [number, number, number][][]; inner: number; plinth: ClBox }
/**
 * The parts of the gate's ends that stand on the landing: the two low end walls, the west pier's boxes (the one before the
 * wall's face stands on the landing, the one behind on the garden's ground), its plinth, any flat dressed faces drawn down
 * under the landing (none: the landing's ends are rubble, `sides`, drawn by canglang.ts with its front). canglang() draws
 * from this and cl-clear measures it (B247 收尾).
 */
export interface ClGateParts { ends: ClEnd[]; pier: ClBox[]; plinths: ClBox[]; flats: ClBox[]; sides: { u: number; s: 1 | -1; w0: number; w1: number }[] }
/** The end walls' cap: its rise over the top, how far it stands out past the body each side, its drip under the top (a thin grey rim, gate_2019_h202_z40; B247 复修 from 0.09 / 0.03 / 0.04). */
export const CL_CAP_SIZE = { rise: 0.035, over: 0.02, drip: 0.02, M: 5 };
/** Along / out-and-up unit vectors of a [w, v] curve at point i. */
export function clCurveFrame(prof: [number, number][], i: number): { tw: number; tv: number; nw: number; nv: number } {
  const N = prof.length - 1, j = Math.min(N, i + 1), h = Math.max(0, i - 1);
  const dw = prof[j][0] - prof[h][0], dv = prof[j][1] - prof[h][1], l = Math.hypot(dw, dv) || 1;
  return { tw: dw / l, tv: dv / l, nw: dv / l, nv: -dw / l };
}
/** A cap's rings over `base` between ua and ub (CL_CAP_SIZE); ring points: the arc j = 0..M (ub side to ua side), then the ua side's drip foot, its underside's inner end on the body, the ub side's likewise. */
export function clCapRings(ua: number, ub: number, base: [number, number][], K = CL_CAP_SIZE): { cap: [number, number, number][][]; inner: number } {
  const um = (ua + ub) / 2, hb = (ub - ua) / 2, hc = hb + K.over;
  const cap = base.map((_, i) => {
    const { nw, nv } = clCurveFrame(base, i), [w, v] = base[i];
    const P = (s: number, n: number): [number, number, number] => [um + s, w + nw * n, v + nv * n];
    const ring: [number, number, number][] = [];
    for (let j = 0; j <= K.M; j++) { const a = (j / K.M) * Math.PI; ring.push(P(hc * Math.cos(a), K.rise * Math.sin(a))); }
    ring.push(P(-hc, -K.drip), P(-hb, -K.drip), P(hb, -K.drip), P(hc, -K.drip));
    return ring;
  });
  return { cap, inner: K.M + 2 };
}
export function clGateParts(C: ClGate = CL_GATE): ClGateParts {
  const F = C.face, B = F + C.thick, L = C.landing, foot = L + CL_END_FOOT, prof = clEndWall(C), wf = prof[prof.length - 1][0];
  const ends: ClEnd[] = [];
  // (Both inside the landing's ends: b3's west one stood 2 cm past it, its plinth 6 cm, over the rubble.)
  for (const [ua, ub] of [[C.east, C.east + 0.32], [C.west - 0.32, C.west]] as const) {
    const { cap, inner } = clCapRings(ua, ub, prof);
    ends.push({ ua, ub, foot, prof, base: prof, cap, inner, plinth: { u0: Math.max(C.east, ua - 0.04), u1: Math.min(C.west, ub + 0.04), w0: wf - 0.04, w1: F, v0: foot, v1: L + 0.3 } });
  }
  const pu0 = C.west - C.pier, pu1 = C.west;
  return {
    ends,
    // (The pier before the wall's face stands on the landing; behind it, on the garden's ground like the wall.)
    pier: [{ u0: pu0, u1: pu1, w0: F - 0.08, w1: F, v0: L - 0.02, v1: C.pierTop }, { u0: pu0, u1: pu1, w0: F, w1: B + 0.08, v0: -0.3, v1: C.pierTop }],
    plinths: [{ u0: pu0 - 0.03, u1: pu1, w0: F - 0.11, w1: B + 0.11, v0: L - 0.02, v1: L + 0.42 }],
    flats: [],
    sides: [{ u: C.east, s: -1, w0: -0.35, w1: F }, { u: C.west, s: 1, w0: -0.35, w1: F }],
  };
}

/** The gate hall's roof behind the wall: its eaves' line (w), ridge (w) and heights over the gate's ground, its u ends. */
export function clHallRoof(C: ClGate = CL_GATE): { u0: number; u1: number; wa: number; wb: number; wm: number; eave: number; top: number } {
  const w0 = C.east + 0.9, w1 = C.west - C.pier, wa = C.face + C.thick, wb = C.depth + 0.3;
  // (Its east end in from the wall's: over the lower east step its ridge's end showed from aslant, clGateFaults.)
  return { u0: w0 + 1.15, u1: w1 - 0.36, wa, wb, wm: (wa + wb) / 2, eave: C.landing + C.hall.eave, top: C.body - C.hall.under };
}

/**
 * What is wrong with the gate's sizes (cl-clear, B247 第二批; its self-test hands it a bad copy): the hood not on the
 * door frame, its top course not its widest, too wide or too narrow, too low or high for the frame, no white strip over
 * it or none at all to the 枋子; the gate hall's roof seen over the wall from 沧浪亭街 (the bridge's foot, before the gate
 * 8–15 m out, from aslant), with the eye 1.6 m over the street or the bridge.
 */
export function clGateFaults(C: ClGate = CL_GATE): string[] {
  const out: string[] = [];
  const L = C.landing, d = C.door, H = C.hood, frameTop = L + d.h + d.frame, outer = d.half + d.frame;
  const hoodTop = frameTop + H.h, curlTop = hoodTop + H.curl;
  if (H.body / outer < 1.05 || H.body / outer > 1.3) out.push(`门罩身宽是门框的 ${(H.body / outer).toFixed(2)} 倍（要 1.05–1.3）`);
  if (H.eave / outer < 1.3 || H.eave / outer > 1.55) out.push(`门罩砖檐宽是门框的 ${(H.eave / outer).toFixed(2)} 倍（要 1.3–1.55）`);
  if (H.eave <= H.body) out.push('门罩挑出的砖檐不在上沿（不比身宽）');
  if (H.h / (2 * outer) < 0.6 || H.h / (2 * outer) > 0.95) out.push(`门罩高是门框宽的 ${(H.h / (2 * outer)).toFixed(2)} 倍（要 0.6–0.95）`);
  const gap = C.body - curlTop;
  if (gap < 0.04) out.push(`门罩顶顶到枋子（缝 ${gap.toFixed(2)} m）`);
  if (gap > 0.3) out.push(`门罩顶和枋子之间白墙太宽（${gap.toFixed(2)} m）`);
  // The hall's roof: every point of its ridge and eaves under the line from each eye over the wall's face (w = face, its
  // top C.body + C.fang, the coping over it not counted; the east step and the walls past its ends L + C.low).
  const R = clHallRoof(C), T = C.body + C.fang;
  const eyes: [number, number, number][] = [];
  for (const w of [-8, -10, -12, -15]) for (const u of [-6, -3, 0, 3, 6]) eyes.push([u, w, 1.6]);
  for (const u of [-10, 10]) eyes.push([u, -10, 1.6]);
  // (The bridge's top at its north end: 0.63 over the street, terrain.ts CANGLANG_BRIDGE; its foot 8.7 m out.)
  for (const w of [-8.5, -6, -4, -2]) eyes.push([0, w, 0.63 + 1.6]);
  const pts: [number, number, number][] = [];
  for (let u = R.u0; u <= R.u1 + 1e-6; u += 0.5) pts.push([u, R.wm, R.top + 0.25], [u, R.wa, R.eave], [u, R.wb, R.eave]);
  let seen = 0;
  for (const [eu, ew, ev] of eyes) for (const [pu, pw, pv] of pts) {
    const t = (C.face - ew) / (pw - ew), u = eu + (pu - eu) * t, v = ev + (pv - ev) * t;
    if (t <= 0 || t >= 1) continue;
    // (Over the wall, the pier, or past its ends over the low end walls: the gallery's and the round window's walls on
    // beyond them are no lower.)
    const w0 = C.east + 0.9, w1 = C.west - C.pier;
    const top = u < C.east || u > C.west ? L + C.low : u < w0 ? L + C.low : u > w1 ? C.pierTop : T;
    if (v > top) seen++;
  }
  if (seen) out.push(`门厅屋面从街上看得到（${seen} 条视线）`);
  return out;
}
function canglang(k: Kit): void {
  const C = CL_GATE, F = C.face, B = F + C.thick, T = C.body + C.fang, L = C.landing;
  const { half, h: dh, frame: fr } = C.door;
  // The landing: dressed stone paving from the water's edge to the wall, the low walls at its ends; its face to the water
  // is the bank's rubble (canglang.ts drawRubble, gate_2022-01_h193_z40: rubble under the gate as along the bank), no
  // dressed edge course (judges b1 第 2 项).
  k.quad([C.east, -0.35, L], [C.west, -0.35, L], [C.west, F, L], [C.east, F, L], CL_LANDING_TOP, UP, rect(Facade.Granite, k.seed, C.east, C.west, -0.35, F));
  // (Its ends are rubble too, drawn with its front: clGateParts.sides, canglang.ts. b3's flat grey ends from 0.3 m under the
  // street hung down past the rubble beside the end walls, cl-gate-W x 820–850; B247 收尾.)
  const parts = clGateParts(C);
  for (const q of parts.flats) k.box(q.u0, q.u1, q.w0, q.w1, q.v0, q.v1, CL_LANDING_TOP);
  // The wall (u from the east end to the pier), its door, the plinth and the 枋子 a little proud.
  const w0 = C.east + 0.9, w1 = C.west - C.pier;
  k.wall(w0, w1, F, B, T, CL_WHITE, 0, [[0, half, L + dh, false]]);
  k.box(w0, -half - fr, F - 0.04, B, L - 0.02, L + 0.42, CL_PLINTH);
  k.box(half + fr, w1, F - 0.04, B, L - 0.02, L + 0.42, CL_PLINTH);
  k.box(w0, w1, F - 0.05, B, C.body, T, CL_FANG);
  // (tiledCoping runs along its frame's w = 0: the wall's middle line here.)
  const mid = { ox: k.f.ox - k.f.uy * (F + C.thick / 2), oy: k.f.oy + k.f.ux * (F + C.thick / 2), ux: k.f.ux, uy: k.f.uy };
  if (k.b) tiledCoping(k.b, mid, w0 - 0.02, w1 + 0.02, C.thick / 2 + 0.03, C.thick / 2 + 0.22, T - 0.02, C.rise, -1, [true, false]);
  // The door: dark brown frame, the opening's reveals, open.
  k.box(-half - fr, -half, F - 0.05, B + 0.02, L, L + dh + fr, CL_DOORFRAME);
  k.box(half, half + fr, F - 0.05, B + 0.02, L, L + dh + fr, CL_DOORFRAME);
  k.box(-half - fr, half + fr, F - 0.05, B + 0.02, L + dh, L + dh + fr, CL_DOORFRAME);
  k.box(-half, half, F, B, L - 0.06, L, STONE_WARM, Facade.Granite);
  // The grey brick hood sitting on the frame (gate_2022-01_h193_z40 zoomed, _h192_z18_plaque): a dark foot course, the
  // panel with its board between dark brick edges, a moulding, three courses each stepping out further, and on top the
  // widest course (砖檐) with its ends curled up; a strip of white wall between it and the 枋子.
  const H = C.hood, hv = L + dh + fr, hb = H.body, he = H.eave, s = H.h / 1.32;
  const course = (a: number, c: number, half2: number, out: number, col: THREE.Color) => k.box(-half2, half2, F - out, F, hv + a * s, hv + c * s, col);
  course(0, 0.12, hb + 0.04, 0.1, CL_BRICK_DARK);
  course(0.12, 0.74, hb, 0.07, CL_BRICK);
  for (const sg of [-1, 1]) k.box(sg > 0 ? hb - 0.07 : -hb, sg > 0 ? hb : -hb + 0.07, F - 0.095, F - 0.07, hv + 0.12 * s, hv + 0.74 * s, CL_BRICK_DARK);
  course(0.74, 0.82, hb + 0.04, 0.1, CL_BRICK_DARK);
  course(0.82, 0.94, hb + 0.08, 0.13, CL_BRICK);
  course(0.94, 1.06, hb + 0.13, 0.17, CL_BRICK_DARK);
  course(1.06, 1.18, hb + 0.19, 0.22, CL_BRICK);
  course(1.18, 1.32, he, 0.3, CL_BRICK_DARK);
  // (The curls: at each end of the top course a block turned up, its outer corner higher, gate_2022-01_h192_z18_plaque.)
  for (const sg of [-1, 1]) {
    const a = sg * (he - 0.14), c = sg * he, top = hv + H.h, n = dir(k.f, 0, -1);
    k.box(Math.min(a, c), Math.max(a, c), F - 0.3, F - 0.04, top, top + H.curl * 0.55, CL_BRICK_DARK);
    k.tri([a, F - 0.3, top + H.curl * 0.55], [c, F - 0.3, top + H.curl * 0.55], [c + sg * 0.04, F - 0.3, top + H.curl], CL_BRICK_DARK, n);
    k.tri([c, F - 0.04, top + H.curl * 0.55], [a, F - 0.04, top + H.curl * 0.55], [c + sg * 0.04, F - 0.04, top + H.curl], CL_BRICK_DARK, n.clone().negate());
    k.quad([c, F - 0.3, top + H.curl * 0.55], [c, F - 0.04, top + H.curl * 0.55], [c + sg * 0.04, F - 0.04, top + H.curl], [c + sg * 0.04, F - 0.3, top + H.curl], CL_BRICK_DARK, dir(k.f, sg, 0));
  }
  // (The board's writing can't be read in any year's panorama: 滄浪亭 by the name, landmarks.md ③.)
  k.board({ u: 0, w: F - 0.072, v: hv + 0.24 * s, width: 1.5, height: 0.38 * s, facing: -1, draw: plaque('滄浪亭', { bg: '#7d7c77', fg: '#2c2b28', frame: '#6c6b66' }) });
  // The small black-framed board west of the door.
  k.box(2.85, 3.25, F - 0.03, F, L + 1.62, L + 1.95, new THREE.Color('#1e1e1e'));
  k.board({ u: 3.05, w: F - 0.032, v: L + 1.66, width: 0.32, height: 0.25, facing: -1, draw: (c, W, H2) => { c.fillStyle = '#e8e4da'; c.fillRect(0, 0, W, H2); printLines(c, W * 0.12, H2 * 0.15, W * 0.76, H2 * 0.7, '#444', 17); } });
  // The west pier over the coping, its little tiled cap with curled ends.
  const pu0 = C.west - C.pier, pu1 = C.west;
  for (const q of parts.pier) k.box(q.u0, q.u1, q.w0, q.w1, q.v0, q.v1, CL_WHITE, 0, true);
  for (const q of parts.plinths) k.box(q.u0, q.u1, q.w0, q.w1, q.v0, q.v1, CL_PLINTH);
  k.box(pu0 - 0.03, pu1 + 0.03, F - 0.11, B + 0.11, C.pierTop - 0.25, C.pierTop, CL_FANG);
  k.roof(pu0 - 0.28, pu1 + 0.28, F - 0.38, B + 0.38, C.pierTop, 0.34, 0.12, true, 0.45);
  // The low walls at both ends, from the wall out to the landing's edge, standing on the landing (not down the bank's
  // face: judges' blind looks b2, its grey foot hung down the rubble), their tops sweeping down toward the water under a
  // rolled grey cap all along (gate_2022-01_h193_z40 x 60–200 and 840–960; b1–b2's flat black boards on each step read as
  // boards stuck in the wall, judges b1 表外 2, b2 表外 3). B247 第三批; clEndWall gives the profile (cl-clear checks it).
  for (const e of parts.ends) {
    const { ua, ub, prof, foot, cap, inner } = e, N = prof.length - 1, wf = prof[N][0];
    k.solids.push([ua, ub, wf, F, prof[0][1]]);
    const nOf = (nw: number, nv: number) => dir(k.f, 0, 1).multiplyScalar(nw).add(UP.clone().multiplyScalar(nv));
    // The body: its two faces from the foot up to the curve, its front, its top (under the cap).
    for (let i = 0; i < N; i++) {
      const [wa, va] = prof[i], [wb, vb] = prof[i + 1];
      for (const [u, sg] of [[ua, -1], [ub, 1]] as const) k.quad([u, wa, foot], [u, wb, foot], [u, wb, vb], [u, wa, va], CL_WHITE, dir(k.f, sg, 0));
      const { nw, nv } = clCurveFrame(prof, i);
      k.quad([ua, wa, va], [ub, wa, va], [ub, wb, vb], [ua, wb, vb], CL_WHITE, nOf(nw, nv));
    }
    k.quad([ua, wf, foot], [ub, wf, foot], [ub, wf, prof[N][1]], [ua, wf, prof[N][1]], CL_WHITE, dir(k.f, 0, -1));
    const p = e.plinth;
    k.box(p.u0, p.u1, p.w0, p.w1, p.v0, p.v1, CL_PLINTH);
    // The cap: a closed roll of grey lime sitting on the body, round over the top, a drip down each side just out from the
    // face and its underside back in to the face (b3's rim stood 5 cm out with nothing under it), all along the sweep and
    // closed at both ends.
    const R = cap[0].length, um = (ua + ub) / 2;
    for (let i = 0; i < N; i++) {
      const { nw, nv } = clCurveFrame(e.base, i);
      for (let j = 0; j < R; j++) {
        if (j === inner) continue;
        const a0 = cap[i][j], a1 = cap[i][(j + 1) % R], b1 = cap[i + 1][(j + 1) % R], b0 = cap[i + 1][j];
        // (Outward: from the ring's middle, a hand under the top, through the edge's middle.)
        const ds = (a0[0] + a1[0]) / 2 - um, dn = ((a0[1] + a1[1]) / 2 - e.base[i][0]) * nw + ((a0[2] + a1[2]) / 2 - e.base[i][1]) * nv + 0.01;
        const col = j < CL_CAP_SIZE.M ? CL_CAP : CL_CAP_EDGE;
        k.quad(a0, a1, b1, b0, col, dir(k.f, 1, 0).multiplyScalar(ds).add(nOf(nw, nv).multiplyScalar(dn)));
      }
    }
    // (Its ends: each ring a fan from its middle, facing along the curve.)
    for (const [i, sg] of [[0, -1], [N, 1]] as const) {
      const { tw, tv } = clCurveFrame(e.base, i), ring = cap[i];
      const c = ring.reduce((m, q) => [m[0] + q[0] / R, m[1] + q[1] / R, m[2] + q[2] / R], [0, 0, 0]);
      for (let j = 0; j < R; j++) k.tri(c, ring[j], ring[(j + 1) % R], CL_CAP, nOf(tw, tv).multiplyScalar(sg));
    }
  }
  // East of the door the wall's end stepping down: a lower length of wall to the landing's end.
  k.box(C.east, w0, F + 0.05, B - 0.05, -0.3, L + C.low, CL_WHITE, 0, true);
  k.box(C.east - 0.03, w0, F + 0.01, B - 0.01, L - 0.02, L + 0.38, CL_PLINTH);
  if (k.b) tiledCoping(k.b, mid, C.east - 0.12, w0 + 0.02, C.thick / 2 - 0.02, C.thick / 2 + 0.18, L + C.low - 0.02, 0.3, -1, [true, true]);
  // The gate hall behind: its side walls and a low roof, its ridge under the 枋子's foot, out of sight from the street
  // (clGateFaults; judges b1 第 6 项 saw a grey strip over the coping: b1's hood's top courses, run up through it).
  const R = clHallRoof(C);
  for (const [ua, ub] of [[R.u0 - 0.36, R.u0], [R.u1, R.u1 + 0.36]] as const) k.box(ua, ub, B, C.depth, -0.05, R.top - 0.1, CL_WHITE, 0, true);
  {
    const slant = Math.hypot(R.wm - R.wa, R.top - R.eave);
    for (const [w, sg] of [[R.wa, -1], [R.wb, 1]] as const) k.quad([R.u0, w, R.eave], [R.u1, w, R.eave], [R.u1, R.wm, R.top], [R.u0, R.wm, R.top], TILE, dir(k.f, 0, sg).add(UP), { kind: Facade.Roof, seed: 5, uv: [[R.u0 / 2, 0], [R.u1 / 2, 0], [R.u1 / 2, slant], [R.u0 / 2, slant]] });
    k.quad([R.u0, R.wa, R.eave], [R.u1, R.wa, R.eave], [R.u1, R.wb, R.eave], [R.u0, R.wb, R.eave], EAVE_UNDER, DOWN);
  }
}

function wangshi(k: Kit): void {
  const D = 5.6, R = 1.0;
  // The recessed front: grey stone piers at the corners, the white front wall back, the door between stone piers.
  for (const s of [-1, 1]) k.box(s > 0 ? 3.6 : -4.0, s > 0 ? 4.0 : -3.6, 0, R + 0.35, -0.05, 3.85, STONE, Facade.Granite, true);
  k.wall(-3.6, 3.6, R, R + 0.35, 3.85, WHITE, Facade.WallPlain, [[0, 0.9, 2.6, false]]);
  for (const s of [-1, 1]) k.box(s > 0 ? 0.9 : -1.3, s > 0 ? 1.3 : -0.9, R - 0.35, R, -0.05, 3.0, STONE, Facade.Granite, true);
  k.box(-1.3, 1.3, R - 0.35, R + 0.35, 2.6, 3.0, STONE, Facade.Granite);
  for (const s of [-1, 1]) k.box(s > 0 ? 0.78 : -0.9, s > 0 ? 0.9 : -0.78, R + 0.35, R + 1.25, 0, 2.55, DOOR);
  for (const s of [-1, 1]) k.drum(s * 1.5, R - 0.45, 0.33);
  k.box(-4.0, 4.0, -0.05, R + 0.35, -0.05, 0.12, STONE, Facade.Granite);
  k.board({ u: 0, w: R - 0.012, v: 3.02, width: 7.2, height: 0.42, facing: -1, draw: lattice('#3a2a22', '#efeae0', 16) });
  for (const s of [-1, 1]) {
    k.lantern(s * 1.0, R - 0.45, 2.45, 0.2);
    k.board({ u: s * 1.62, w: R - 0.012, v: 0.9, width: 0.26, height: 1.6, facing: -1, draw: couplet(s > 0 ? 3 : 7) });
  }
  // The heritage plates on the wall to the west, two rows of grey stone.
  k.board({ u: -2.6, w: R - 0.012, v: 1.5, width: 1.5, height: 0.9, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#f2efe6';
    c.fillRect(0, 0, W, H2);
    for (let i = 0; i < 6; i++) {
      const x = (i % 3) * (W / 3) + W * 0.02, y = Math.floor(i / 3) * (H2 / 2) + H2 * 0.05;
      c.fillStyle = i === 0 ? '#c8b98a' : '#8a8780';
      c.fillRect(x, y, W / 3 - W * 0.04, H2 / 2 - H2 * 0.1);
      printLines(c, x + W * 0.03, y + H2 * 0.08, W / 3 - W * 0.1, H2 / 2 - H2 * 0.25, '#2c2a26', i * 7);
    }
  } });
  for (const s of [-1, 1]) k.box(s > 0 ? 3.6 : -4.0, s > 0 ? 4.0 : -3.6, R + 0.35, D, -0.05, 3.85, WHITE, Facade.WallPlain, true);
  k.roof(-4.45, 4.45, -0.45, D + 0.4, 3.85, 1.6, 0.35, false);
  // East: a lower white house with a lattice window and a brick carving.
  k.box(4.0, 8.5, 0.6, D, -0.05, 3.4, WHITE, Facade.WallPlain, true);
  k.box(4.0, 8.5, 0.52, D, -0.05, 0.4, PLINTH);
  k.roof(3.8, 8.8, 0.25, D + 0.3, 3.4, 1.3, 0.3, false);
  k.board({ u: 6.1, w: 0.588, v: 1.2, width: 1.1, height: 1.3, facing: -1, draw: lattice('#3a2a22', '#cfd3cf', 18) });
  k.board({ u: 7.7, w: 0.588, v: 1.6, width: 0.5, height: 0.5, facing: -1, draw: (c, W, H2) => { c.fillStyle = '#9a958c'; c.fillRect(0, 0, W, H2); c.strokeStyle = '#5a564f'; c.lineWidth = 4; c.beginPath(); c.arc(W / 2, H2 / 2, W * 0.3, 0, Math.PI * 2); c.stroke(); } });
}

// 怡园 (二级清单「怡园」, ISSUES B246; sizes and the long wall in yiyuan.ts): a white block a metre over the long wall, from
// where that wall stops to 4.5 m north of the door; from the street only its tiled eave with curled ends over a light grey
// 枋子 (no roof seen: a low one hides behind the eave), the door open in a light grey stone frame, the board 怡園 over it
// clear of the eave, the black stele 怡園 to its left, the blue-framed garden picture to its right, the blue number plate
// on the long wall's end (gate_2022-11_h270_z35, gate_2016_h283_z30_plaque, gate_2016_h279_z13_tablet).
const YY_CLEAN = new THREE.Color('#efede7');
const YY_FANG = new THREE.Color('#a8a59d');
const YY_STONE = new THREE.Color('#c6c2b8');
const YY_PLINTH = new THREE.Color('#8f8e89');
function yiyuan(k: Kit, _g?: ScenicGate, world?: WorldData): void {
  const plan = world ? yiyuanPlan(world) : null;
  const S = plan?.south ?? -YY.house.north, N = YY.house.north, D = YY.house.depth, H = YY.house.body, F = H + YY.house.fang;
  const { u: du, half, h: dh, frame: fr } = YY.door;
  k.wall(S, N, 0, 0.45, F, YY_CLEAN, 0, [[du, half, dh, false]]);
  for (const s of [-1, 1]) k.box(s > 0 ? N - 0.4 : S, s > 0 ? N : S + 0.4, 0.45, D, -0.05, F, YY_CLEAN, 0, true);
  // Plinth, a little proud, either side of the door and round the north end.
  k.box(S, du - half - fr, -0.04, 0.45, -0.05, YY.wall.plinth, YY_PLINTH);
  k.box(du + half + fr, N + 0.04, -0.04, 0.45, -0.05, YY.wall.plinth, YY_PLINTH);
  k.box(N - 0.4, N + 0.04, 0.45, D, -0.05, YY.wall.plinth, YY_PLINTH);
  // The 枋子 under the eave: front, north end, the south end over the long wall.
  k.box(S - 0.04, N + 0.04, -0.05, 0.45, H, F, YY_FANG);
  k.box(N - 0.4, N + 0.04, 0.45, D, H, F, YY_FANG);
  k.box(S - 0.04, S + 0.4, 0.45, D, H, F, YY_FANG);
  // The door's stone frame, its top corners rounded off.
  k.box(du - half - fr, du - half, -0.05, 0.45, -0.05, dh, YY_STONE);
  k.box(du + half, du + half + fr, -0.05, 0.45, -0.05, dh, YY_STONE);
  k.box(du - half - fr, du + half + fr, -0.05, 0.45, dh, dh + fr, YY_STONE);
  for (const s of [-1, 1]) {
    const u = du + s * half;
    for (let i = 0; i < 4; i++) {
      const a0 = (i / 4) * (Math.PI / 2), a1 = ((i + 1) / 4) * (Math.PI / 2), r = 0.16;
      const p0 = [u - s * r + s * r * Math.cos(a0), dh - r + r * Math.sin(a0)], p1 = [u - s * r + s * r * Math.cos(a1), dh - r + r * Math.sin(a1)];
      k.tri([u, -0.051, dh], [p0[0], -0.051, p0[1]], [p1[0], -0.051, p1[1]], YY_STONE, dir(k.f, 0, -1));
    }
  }
  // The eave over the front: small grey tiles from a ridge over the wall, drip tiles along its edge, the ridge's ends
  // curled up (gate_2022-09_h228_z40_roof).
  if (k.b) tiledCoping(k.b, k.f, S - 0.1, N + 0.1, 0.225 + 0.03, YY.house.out, F - 0.02, YY.house.rise, -1, [true, true]);
  const ridge = F - 0.02 + YY.house.rise + 0.11, wc = 0.0;
  for (const [u, s] of [[S - 0.1, -1], [N + 0.1, 1]] as const) {
    k.box(Math.min(u, u - s * 0.45), Math.max(u, u - s * 0.45), wc - 0.09, wc + 0.09, ridge - 0.06, ridge + 0.14, RIDGE);
    for (const sw of [1, -1]) k.tri([u - s * 0.3, wc, ridge + 0.12], [u + s * 0.1, wc, ridge + 0.34], [u + s * 0.02, wc, ridge + 0.1], RIDGE, dir(k.f, 0, sw));
  }
  // A low roof behind, under the eave's ridge and the side walls' tops: not seen from the street.
  {
    const eave = H - 0.05, top = F - 0.08, w0 = 0.45, w1 = D + 0.3, wm = (w0 + w1) / 2;
    const slant = Math.hypot(wm - w0, top - eave);
    for (const [wa, sg] of [[w0, -1], [w1, 1]] as const) k.quad([S + 0.4, wa, eave], [N - 0.4, wa, eave], [N - 0.4, wm, top], [S + 0.4, wm, top], TILE, dir(k.f, 0, sg).add(UP), { kind: Facade.Roof, seed: 5, uv: [[S / 2, 0], [N / 2, 0], [N / 2, slant], [S / 2, slant]] });
    k.quad([S + 0.4, w0, eave], [N - 0.4, w0, eave], [N - 0.4, w1, eave], [S + 0.4, w1, eave], EAVE_UNDER, DOWN);
  }
  // The board 怡園 over the door (a wooden frame, gold, right to left), clear of the 枋子.
  k.box(du - YY.plaque.width / 2 - 0.04, du + YY.plaque.width / 2 + 0.04, -0.07, 0, YY.plaque.v - 0.04, YY.plaque.v + YY.plaque.height + 0.04, new THREE.Color('#5a3f2a'));
  k.board({ u: du, w: -0.082, v: YY.plaque.v, width: YY.plaque.width, height: YY.plaque.height, facing: -1, draw: plaque('怡園', { bg: '#4a3a2a', fg: '#e0c27a', frame: '#7a5a3a' }) });
  // The black stele 怡園 to the left of the door: big characters, small ones over and under too fine to read.
  // (Its frame wood brown, gate_2016_h279_z13_tablet; B246 第二批.)
  const T = YY.tablet;
  k.box(du + T.u - T.width / 2 - 0.05, du + T.u + T.width / 2 + 0.05, -0.06, 0, T.v - 0.05, T.v + T.height + 0.05, new THREE.Color('#5e4a36'));
  k.board({ u: du + T.u, w: -0.072, v: T.v, width: T.width, height: T.height, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#1b1c1c';
    c.fillRect(0, 0, W, H2);
    printLines(c, W * 0.12, H2 * 0.08, W * 0.76, H2 * 0.12, '#8d8a82', 41);
    c.fillStyle = '#e6e2d8';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 ${H2 * 0.36}px ${KAI}`;
    c.fillText('怡', W * 0.34, H2 * 0.5);
    c.fillText('園', W * 0.66, H2 * 0.5);
    printLines(c, W * 0.1, H2 * 0.72, W * 0.8, H2 * 0.2, '#8d8a82', 43);
  } });
  // The blue-framed garden picture to the right.
  const Pc = YY.picture;
  k.box(du + Pc.u0, du + Pc.u1, -0.06, 0, Pc.v0, Pc.v1, new THREE.Color('#2f4a8a'));
  k.board({ u: du + (Pc.u0 + Pc.u1) / 2, w: -0.07, v: Pc.v0 + 0.08, width: Pc.u1 - Pc.u0 - 0.16, height: Pc.v1 - Pc.v0 - 0.16, facing: -1, draw: (c, Wd, H2) => {
    c.fillStyle = '#f4f1e8';
    c.fillRect(0, 0, Wd, H2);
    c.fillStyle = '#333';
    c.font = `600 ${H2 * 0.08}px ${KAI}`;
    c.fillText('怡园', Wd * 0.05, H2 * 0.12);
    gardenPicture(c, Wd * 0.18, H2 * 0.08, Wd * 0.78, H2 * 0.84, 27);
  } });
  // The blue number plate on the long wall's north end (gate_2016_h270).
  if (plan) k.board({ u: S - 0.5, w: plan.face - 0.012, v: G_YY + 2.05, width: 0.34, height: 0.24, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#1f4fa0';
    c.fillRect(0, 0, W, H2);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${H2 * 0.24}px ${HEI}`;
    c.fillText('人民路', W / 2, H2 * 0.27);
    c.font = `700 ${H2 * 0.42}px ${HEI}`;
    c.fillText('1265号', W / 2, H2 * 0.68);
  } });
}

function wenmiao(k: Kit): void {
  const H = 4.2;
  k.wall(-8, 8, 0, 0.45, H, OCHRE, Facade.WallPlain, [[0, 1.5, 3.3, false]]);
  k.box(-8, 8, -0.05, 0.5, -0.05, 0.35, new THREE.Color('#8a5a48'));
  // (The long red wall carries on either side: no ends to the coping.)
  k.coping(-8.05, 8.05, 0.225, 0.3, H, 0.35, false);
  // Drip tiles along the coping's edge.
  for (let u = -7.9; u < 7.9; u += 0.3) k.box(u - 0.09, u + 0.09, -0.3, -0.24, H - 0.2, H - 0.03, RIDGE);
  // One leaf shut, one open inward.
  k.box(-1.5, 0, 0.3, 0.38, 0, 3.25, new THREE.Color('#4d2018'));
  k.box(1.42, 1.5, 0.45, 1.95, 0, 3.25, new THREE.Color('#4d2018'));
  k.board({ u: -2.55, w: -0.012, v: 1.6, width: 0.85, height: 0.62, facing: -1, draw: plaque('苏州碑刻博物馆', { bg: '#1c1c1c', fg: '#d8c58f', frame: '#6a5a3a', rtl: false, font: HEI }) });
  for (const [v, t] of [[2.05, '苏州文庙'], [1.45, '全国重点文物保护单位']] as const) k.board({ u: 2.45, w: -0.012, v, width: 0.7, height: 0.48, facing: -1, draw: plaque(t, { bg: '#1c1c1c', fg: '#d8c58f', frame: '#6a5a3a', rtl: false, font: HEI }) });
  k.board({ u: 2.45, w: -0.012, v: 2.7, width: 0.5, height: 0.32, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#1f4fa0';
    c.fillRect(0, 0, W, H2);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${H2 * 0.24}px ${HEI}`;
    c.fillText('人民路', W / 2, H2 * 0.27);
    c.font = `700 ${H2 * 0.42}px ${HEI}`;
    c.fillText('613号', W / 2, H2 * 0.68);
  } });
}

function panmen(k: Kit): void {
  // The plinth, granite posts with drum stones front and back, red beams, the plaque, three roofs.
  k.box(-7.6, 7.6, -1.3, 1.3, -0.05, 0.25, STONE, Facade.Granite);
  for (const u of [-6.0, -2.75, 2.75, 6.0]) {
    const top = Math.abs(u) < 3 ? 6.4 : 5.0;
    k.box(u - 0.28, u + 0.28, -0.28, 0.28, 0.25, top, STONE, Facade.Granite, true);
    for (const s of [-1, 1]) k.drum(u, s * 0.75, 0.36, true);
  }
  for (const s of [-1, 1]) {
    k.box(s > 0 ? 2.75 : -6.0, s > 0 ? 6.0 : -2.75, -0.22, 0.22, 3.6, 4.6, LACQUER);
    k.box(s > 0 ? 2.75 : -6.0, s > 0 ? 6.0 : -2.75, -0.24, 0.24, 2.9, 3.15, LACQUER);
  }
  k.box(-2.75, 2.75, -0.22, 0.22, 4.4, 6.4, LACQUER);
  k.box(-2.75, 2.75, -0.24, 0.24, 3.55, 3.85, LACQUER);
  k.board({ u: 0, w: -0.232, v: 5.0, width: 2.8, height: 0.95, facing: -1, draw: plaque('瑞光照晴', { bg: '#c0281e', fg: '#f3df9a', frame: '#e9c26a' }) });
  k.board({ u: 0, w: 0.232, v: 5.0, width: 2.8, height: 0.95, facing: 1, draw: plaque('瑞光照晴', { bg: '#c0281e', fg: '#f3df9a', frame: '#e9c26a' }) });
  k.box(-3.0, 3.0, -0.7, 0.7, 6.25, 6.55, new THREE.Color('#2f4a3e'));
  k.roof(-3.9, 3.9, -1.6, 1.6, 6.55, 2.0, 0.9);
  for (const s of [-1, 1]) {
    k.box(s > 0 ? 2.6 : -6.3, s > 0 ? 6.3 : -2.6, -0.55, 0.55, 4.6, 4.85, new THREE.Color('#2f4a3e'));
    k.roof(s > 0 ? 2.4 : -7.1, s > 0 ? 7.1 : -2.4, -1.3, 1.3, 4.85, 1.35, 0.75);
  }
  k.stops.push([-2.47, 2.47, 0]);
  for (const [a, c] of [[-5.72, -3.03], [3.03, 5.72]]) k.stops.push([a, c, 0]);
  // The ticket hall behind: white walls, dark timber doors and windows, a hipped roof. (Its back kept 1.5 m short
  // of 瑞光塔: at 15.5 its roof corner ran into the pagoda's footprint and lower eave, ISSUES B196.)
  const h0 = 7.5, h1 = 14.0;
  k.box(-8, 8, h0, h1, -0.05, 4.6, WHITE, Facade.WallPlain, true);
  k.box(-8.05, 8.05, h0 - 0.05, h1 + 0.05, -0.05, 0.45, PLINTH);
  k.roof(-8.7, 8.7, h0 - 0.8, h1 + 0.7, 4.6, 2.0, 0.6);
  k.board({ u: 0, w: h0 - 0.012, v: 0.4, width: 9, height: 2.9, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#efece4';
    c.fillRect(0, 0, W, H2);
    for (let i = 0; i < 5; i++) {
      const x = W * (0.03 + i * 0.195);
      c.fillStyle = '#2a1d17';
      c.fillRect(x, H2 * 0.08, W * 0.17, H2 * 0.92);
      c.fillStyle = i === 2 ? '#3b1c16' : '#cfc2ae';
      c.fillRect(x + W * 0.012, H2 * 0.14, W * 0.146, H2 * (i === 2 ? 0.86 : 0.5));
      c.fillStyle = '#d23a2e';
      if (i === 2) c.fillRect(x + W * 0.03, H2 * 0.18, W * 0.11, H2 * 0.05);
    }
  } });
  k.board({ u: 0, w: h0 - 0.02, v: 3.45, width: 3.0, height: 0.7, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#3a2418';
    c.fillRect(0, 0, W, H2);
    c.strokeStyle = '#b08a3e';
    c.lineWidth = H2 * 0.06;
    c.strokeRect(H2 * 0.06, H2 * 0.06, W - H2 * 0.12, H2 * 0.88);
  } });
  // Brown timber fences either side, granite balls before them.
  for (const s of [-1, 1]) {
    const a = s > 0 ? 7.6 : -14, c = s > 0 ? 14 : -7.6;
    k.box(a, c, 1.0, 1.1, 0.75, 0.85, WOOD, 0, true);
    k.box(a, c, 1.0, 1.1, 0.3, 0.38, WOOD);
    for (let u = a + 0.1; u < c; u += 1.6) k.box(u - 0.06, u + 0.06, 0.99, 1.11, 0, 1.0, WOOD);
  }
}

/**
 * An estate's round-headed gate in its white wall (狮林苑 on 狮子林巷, 百度全景 2019-04 #3–4, ISSUES B128): the middle of
 * the wall raised over the arch under its own little tiled roof, the wings lower under a tiled coping, the estate's
 * name in dark blue on a pale stone tablet over the arch, black iron gates folded back inside, a granite sill.
 */
function estateArch(k: Kit, g?: ScenicGate): void {
  const MID = 2.7, WING = 5.6, H = 4.3, HW = 3.2;
  k.wall(-MID, MID, 0, 0.45, H, WHITE, Facade.WallPlain, [[0, 1.6, 2.45, true]]);
  for (const s of [-1, 1]) {
    const [a, c] = s > 0 ? [MID, WING] : [-WING, -MID];
    k.wall(a, c, 0.05, 0.4, HW, WHITE, Facade.WallPlain);
    k.box(a, c, 0.01, 0.44, -0.05, 0.35, PLINTH);
    k.coping(a, c, 0.225, 0.2, HW, 0.28, s > 0);
  }
  k.box(-MID, MID, -0.04, 0.49, -0.05, 0.35, PLINTH);
  k.box(-MID - 0.08, MID + 0.08, -0.12, 0.57, H - 0.36, H, new THREE.Color('#3f4044'));
  k.coping(-MID - 0.15, MID + 0.15, 0.225, 0.38, H, 0.42);
  for (const s of [-1, 1]) {
    for (const u of [1.5, 2.05, 2.6]) k.box(s * u - 0.03, s * u + 0.03, 0.5, 0.57, 0, 2.9, IRON);
    for (const v of [0.15, 1.45, 2.85]) k.box(s > 0 ? 1.5 : -2.6, s > 0 ? 2.6 : -1.5, 0.5, 0.57, v, v + 0.05, IRON);
  }
  k.box(-1.6, 1.6, -0.04, 0.49, -0.05, 0.07, STONE, Facade.Granite);
  if (g?.name) k.board({ u: 0, w: -0.02, v: 3.3, width: 1.5, height: 0.5, facing: -1, draw: plaque(g.name, { bg: '#d6d2c6', fg: '#2c3a5c', frame: '#a8a397', rtl: false }) });
}

/**
 * 平江路's stele pavilion (碑亭) at its south mouth by 干将路, on the river side facing the street (全景 2017-05 平江路
 * (966,-25) looking 270–300°, ISSUES B129): a little square pavilion on a stone plinth, whitewashed walls at the back
 * and sides, an octagonal window and a notice in the south side, open to the street between two dark red posts under a
 * lattice valance, a hip-and-gable roof of grey tiles with its corners swept high; a dark stone stele inside against
 * the back wall, stone benches along the sides. Beside it a dark blue direction column and a carved stone post.
 */
function stelePavilion(k: Kit): void {
  // (Its front on the paving's edge (o), 2.35 m deep: the strip of cobbles between the street and the river is under
  // 2 m here, and the 3.3 m deep pavilion of B129 had its plinth hanging out over the water, 盲看 b234 img01/19, B235.)
  const U = 1.8, o = -1.0, D = 2.35 + o, H = 2.85;
  const RED = new THREE.Color('#5e2a20'), DARK_STONE = new THREE.Color('#3b3a37'), NAVY = new THREE.Color('#22324a');
  k.box(-U - 0.25, U + 0.25, o - 0.25, D + 0.1, -0.05, 0.32, STONE_WARM, Facade.Granite, true);
  // A step up at the front.
  k.box(-1.1, 1.1, o - 0.65, o - 0.25, -0.05, 0.16, STONE_WARM, Facade.Granite);
  // Back wall, and the side walls, the south one (u < 0) with its octagonal window.
  k.wall(-U, U, D - 0.3, D, H, WHITE, Facade.WallPlain);
  // (The south wall's window, octagonal in the panorama, is a square opening here: the kit's boards only face the street.)
  const W0 = o + 1.1, W1 = o + 1.6, V0 = 1.0, V1 = 1.55;
  k.box(-U - 0.01, -U + 0.3, o + 0.6, W0, 0.32, H, WHITE, Facade.WallPlain, true);
  k.box(-U - 0.01, -U + 0.3, W1, D - 0.3, 0.32, H, WHITE, Facade.WallPlain, true);
  k.box(-U - 0.01, -U + 0.3, W0, W1, 0.32, V0, WHITE, Facade.WallPlain, true);
  k.box(-U - 0.01, -U + 0.3, W0, W1, V1, H, WHITE, Facade.WallPlain);
  k.box(U - 0.3, U + 0.01, o + 0.6, D - 0.3, 0.32, H, WHITE, Facade.WallPlain, true);
  // Two dark red posts at the front corners, a beam and a lattice valance (挂落) between them.
  for (const s of [-1, 1]) k.box(s * (U - 0.15) - 0.09, s * (U - 0.15) + 0.09, o, o + 0.18, 0.32, H, RED, 0, true);
  k.box(-U, U, o - 0.02, o + 0.2, H - 0.22, H, RED);
  k.board({ u: 0, w: o - 0.03, v: H - 0.55, width: 2 * U - 0.5, height: 0.33, facing: -1, draw: lattice('#4a221a', '#cfc3ab', 18) });
  // Benches along the sides inside, the stele at the back.
  for (const s of [-1, 1]) k.box(s * (U - 0.55) - 0.2, s * (U - 0.55) + 0.2, o + 0.7, D - 0.5, 0.32, 0.75, STONE, Facade.Granite);
  k.box(-0.55, 0.55, D - 0.75, D - 0.35, 0.32, 0.6, STONE, Facade.Granite);
  k.box(-0.42, 0.42, D - 0.65, D - 0.45, 0.6, 2.2, DARK_STONE);
  k.board({ u: 0, w: D - 0.66, v: 0.75, width: 0.7, height: 1.3, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#34322f'; c.fillRect(0, 0, W, H2);
    c.fillStyle = '#c9b78a'; c.font = `700 ${W * 0.2}px ${KAI}`; c.textAlign = 'center';
    [...'平江路'].forEach((ch, i) => c.fillText(ch, W / 2, H2 * (0.22 + i * 0.2)));
    printLines(c, W * 0.12, H2 * 0.82, W * 0.76, H2 * 0.14, '#9a8a66', 5);
  } });
  // The roof: hip and gable, low, its corners turned up a little, no curled ridge ends (B234, 一级清单第 13 项: the
  // full-size curls and sweeps of a hall stood up on this little roof as a pair of big black horns; B235: lower still,
  // the hip ends seen from below had read as horns too). The eaves stop short of the water behind.
  k.roof(-U - 0.5, U + 0.5, o - 0.55, D + 0.25, H, 0.75, 0.15, true, 0);
  // Outside, by the street: the dark blue direction column, a carved stone post.
  k.box(U + 0.9, U + 1.35, -1.4, -1.1, -0.05, 2.7, NAVY, 0, true);
  k.board({ u: U + 1.125, w: -1.41, v: 0.6, width: 0.42, height: 1.9, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#22324a'; c.fillRect(0, 0, W, H2);
    c.fillStyle = '#f0f0ea';
    for (let i = 0; i < 9; i++) { c.fillRect(W * 0.12, H2 * (0.08 + i * 0.1), W * (0.5 + rnd(i + 3) * 0.35), H2 * 0.035); }
  } });
  // (B240, 判官 12-07 第 9 项「南口一个黑方块」: the column's back and sides had no board, a navy block from the
  // pavement side; the post in dark stone read as a black box. Its back carries the map too, and the post is the town's
  // grey granite with a cap and a carved band.)
  k.board({ u: U + 1.125, w: -1.09, v: 0.6, width: 0.42, height: 1.9, facing: 1, draw: (c, W, H2) => {
    c.fillStyle = '#22324a'; c.fillRect(0, 0, W, H2);
    c.fillStyle = '#e9e4d2'; c.fillRect(W * 0.1, H2 * 0.08, W * 0.8, H2 * 0.4);
    c.fillStyle = '#f0f0ea';
    for (let i = 0; i < 4; i++) c.fillRect(W * 0.12, H2 * (0.56 + i * 0.1), W * (0.5 + rnd(i + 11) * 0.35), H2 * 0.035);
  } });
  k.box(U + 0.86, U + 1.39, -1.44, -1.06, 2.7, 2.78, STONE);
  k.box(-U - 1.4, -U - 1.0, -1.2, -0.8, -0.05, 2.0, STONE, Facade.Granite, true);
  k.box(-U - 1.36, -U - 1.04, -1.16, -0.84, 1.2, 1.5, STONE_WARM);
  k.box(-U - 1.46, -U - 0.94, -1.26, -0.74, 2.0, 2.12, STONE);
  k.box(-U - 1.3, -U - 1.1, -1.1, -0.9, 2.12, 2.32, STONE);
}

/**
 * The tourist boats' landing on 平江路 by 白塔东路 (B129): a little ticket booth of dark timber under a tiled roof, its
 * window and 售票 board to the street, and the boats' board on two posts beside it (手摇船, the price, the times).
 * Its back to the river; the river steps down to the boats beside it (canals.ts addRiverSteps).
 */
function tourPier(k: Kit): void {
  const TIMBER_DARK = new THREE.Color('#3a2a20');
  k.box(-0.9, 0.9, 0.1, 1.5, -0.05, 0.15, STONE, Facade.Granite, true);
  k.box(-0.8, 0.8, 0.2, 1.4, 0.15, 2.3, TIMBER_DARK, 0, true);
  k.roof(-1.15, 1.15, -0.25, 1.85, 2.3, 0.7, 0.3);
  k.board({ u: 0, w: 0.18, v: 1.0, width: 1.0, height: 0.75, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#20180f'; c.fillRect(0, 0, W, H2);
    c.fillStyle = '#9fb4bf'; c.fillRect(W * 0.08, H2 * 0.1, W * 0.84, H2 * 0.62);
    c.fillStyle = '#e8d9a8'; c.font = `700 ${H2 * 0.16}px ${KAI}`; c.textAlign = 'center'; c.fillText('售 票', W / 2, H2 * 0.92);
  } });
  k.board({ u: 0, w: 0.18, v: 1.95, width: 1.4, height: 0.3, facing: -1, draw: plaque('游船售票', { rtl: false }) });
  // The boats' board.
  for (const u of [1.6, 2.9]) k.box(u - 0.05, u + 0.05, 0.6, 0.7, -0.05, 2.0, TIMBER_DARK, 0, true);
  k.box(1.45, 3.05, 0.58, 0.68, 0.95, 1.95, TIMBER_DARK);
  k.board({ u: 2.25, w: 0.57, v: 1.0, width: 1.5, height: 0.9, facing: -1, draw: (c, W, H2) => {
    c.fillStyle = '#efe6cf'; c.fillRect(0, 0, W, H2);
    c.fillStyle = '#7a2b1e'; c.font = `700 ${H2 * 0.2}px ${KAI}`; c.textAlign = 'center'; c.fillText('平江路 手摇船', W / 2, H2 * 0.25);
    printLines(c, W * 0.1, H2 * 0.38, W * 0.8, H2 * 0.5, '#4a3a30', 31);
  } });
}

const DRAW: Record<number, (k: Kit, g?: ScenicGate, world?: WorldData) => void> = {
  [SCENIC.ZHUOZHENG]: zhuozheng,
  [SCENIC.MUSEUM]: museum,
  [SCENIC.SHIZILIN]: shizilin,
  [SCENIC.BEISITA]: beisita,
  [SCENIC.SHUANGTA]: shuangta,
  [SCENIC.CANGLANG]: canglang,
  [SCENIC.WANGSHI]: wangshi,
  [SCENIC.YIYUAN]: yiyuan,
  [SCENIC.WENMIAO]: wenmiao,
  [SCENIC.PANMEN]: panmen,
  [SCENIC.ARCH]: estateArch,
  [SCENIC.TING]: stelePavilion,
  [SCENIC.PIER]: tourPier,
};

export function addScenicGates(world: WorldData, chunkAt: (x: number, y: number) => MeshBuilder): void {
  scenicGatesOf(world).forEach((g, i) => DRAW[g.kind]?.(new Kit(chunkAt(g.f.ox, g.f.oy), g.f, 41 + i), g, world));
}

/** Each gate's solid parts as map segments [x0, y0, x1, y1, top], and the openings vehicles stop at [x0, y0, x1, y1]. */
export function scenicGateColliders(world: WorldData): { walls: number[][]; drives: number[][] } {
  const walls: number[][] = [], drives: number[][] = [];
  for (const g of scenicGatesOf(world)) {
    const draw = DRAW[g.kind];
    if (!draw) continue;
    const k = new Kit(null, g.f, 0);
    draw(k, g, world);
    const f = g.f, at = (u: number, w: number) => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
    for (const [u0, u1, w0, w1, top] of k.solids) {
      const c = [at(u0, w0), at(u1, w0), at(u1, w1), at(u0, w1)];
      for (let j = 0; j < 4; j++) walls.push([...c[j], ...c[(j + 1) % 4], top]);
    }
    for (const [u0, u1, w] of k.stops) drives.push([...at(u0, w), ...at(u1, w)]);
  }
  return { walls, drives };
}

/** A gate's see-through glass (Kit.glass) in one mesh: pale grey, a little shiny, behind it what is under it. */
function glassMesh(f: Frame, quads: number[][][]): THREE.Mesh {
  const pos: number[] = [];
  for (const q of quads) {
    const [a, b, c, d] = q.map(([u, w, v]) => P(f, u, w, v));
    for (const p of [a, b, c, a, c, d]) pos.push(p.x, p.y, p.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: '#d3dadd', transparent: true, opacity: 0.38, roughness: 0.15, metalness: 0, side: THREE.DoubleSide, depthWrite: false,
  }));
  mesh.name = 'scenic-gate-glass';
  return mesh;
}

/** The gates' name boards, pictures, notices and painted faces, each a plane with its own canvas. */
export function buildScenicBoards(world: WorldData, anisotropy: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'scenic-gate-boards';
  const kits: Kit[] = [];
  for (const g of scenicGatesOf(world)) {
    const draw = DRAW[g.kind];
    if (!draw) continue;
    const k = new Kit(null, g.f, 0);
    draw(k, g, world);
    kits.push(k);
    const addBoard = ([u,w]: number[], angle: number, bd: Board) => {
      const { ox, oy, ux, uy } = g.f, c = Math.cos(angle), s = Math.sin(angle);
      const board = new Kit(null, { ox: ox + ux * u - uy * w, oy: oy + uy * u + ux * w,
        ux: ux * c - uy * s, uy: uy * c + ux * s }, 0);
      board.board(bd);
      kits.push(board);
    };
    if (g.kind === SCENIC.SHIZILIN && shizilinGardenModel()) {
      const calligraphy: Record<string, string> = { 燕誉堂: '燕譽堂', 小方厅: '小方廳', 立雪堂: '立雪堂',
        指柏轩: '揖峰指柏軒', 荷花厅: '花籃廳', 真趣亭: '真趣', 湖心亭: '湖心亭',
        问梅阁: '問梅閣', 暗香疏影楼: '暗香疏影樓', 卧云室: '臥雲室', 飞瀑亭: '飛瀑亭', 修竹阁: '修竹閣',
        见山楼: '見山樓', 御碑亭: '御碑亭', 石舫: '石舫' };
      for (const spec of lionGarden.buildings) {
        const caption = calligraphy[spec.name];
        if (!caption) continue;
        // On both long faces: the judges walk round the halls from either side (狮子林 19, ISSUES B219).
        for (const side of [-1, 1]) {
          addBoard(spec.center, 0, { u: 0, w: side * (spec.size[1] / 2 - 0.031), v: spec.eave - 0.43,
            width: Math.min(spec.size[0] * 0.72, Math.max(0.9, caption.length * 0.26)), height: 0.28,
            facing: side, draw: plaque(caption) });
        }
      }
      // 扇子亭's board on its curved front (its plan is a fan, shizilin_garden.py fan_pavilion; ISSUES B217), and the
      // 燕誉堂 board over the written screen inside (szl_commons_08).
      const fan = lionGarden.buildings.find((b) => b.name === '扇子亭');
      if (fan) {
        const a = -Math.PI / 4, r = 3.37, eave = fan.eave;
        addBoard([fan.center[0] - 2.2 + r * Math.cos(a), fan.center[1] + 2.45 + r * Math.sin(a)], a + Math.PI / 2,
          { u: 0, w: 0, v: eave - 0.36, width: 0.95, height: 0.26, facing: -1, draw: plaque('扇子亭') });
      }
      // 园周长廊's stelae (shizilin_garden.py, the tablets let into the south wall): the carved text on each face.
      const wallU = (w: number) => w > 47.74 ? 20.66 + (20.44 - 20.66) * (62.2 - w) / (62.2 - 47.74) : 20.08 + (20.44 - 20.08) * (w - 40.72) / (47.74 - 40.72);
      for (let i = 0; i < 9; i++) {
        const w = 40.6 + 1.0 + i * (57.4 - 40.6 - 2.0) / 8;
        const text = STELE_TEXT.slice((i * 7) % 20) + STELE_TEXT.slice(0, (i * 7) % 20);
        addBoard([wallU(w) + 0.226, w], Math.PI / 2, { u: 0, w: 0, v: 1.3, width: 0.56, height: 1.3, facing: -1,
          draw: columns(text, 12 + (i % 3)) });
      }
      const hallSpec = lionGarden.buildings.find((b) => b.name === '燕誉堂');
      if (hallSpec) {
        addBoard(hallSpec.center, 0, { u: 0, w: -1.068, v: 1.82, width: 3.6, height: 1.86, facing: 1,
          draw: columns(SCREEN_TEXT, 10, { bg: '#5e2f22', fg: '#5f9a6a' }) });
        addBoard(hallSpec.center, 0, { u: 0, w: -1.15 + 0.1, v: hallSpec.eave - 0.25, width: 1.6, height: 0.38,
          facing: 1, draw: plaque('燕譽堂', { bg: '#ece5d2', fg: '#1f1b18', frame: '#cfc5ad' }) });
      }
    }
    if (g.kind !== SCENIC.ZHUOZHENG) continue;
    const model = zhuozhengGardenModel();
    // 拙政园: name plaques under the front eaves of the halls the blind judges could not tell apart (ISSUES B217), on both
    // long sides, placed in the same building frame the Blender script draws them in (zhuozheng_garden.py frame()).
    const zzPlaques: Record<string, string> = { 远香堂: '遠香堂', 香洲: '香洲', 见山阁: '見山樓', 海棠春坞: '海棠春塢',
      玲珑馆: '玲瓏館', 秫香馆: '秫香館', 兰雪堂: '蘭雪堂', 芙蓉榭: '芙蓉榭', 倚玉轩: '倚玉軒', 听雨轩: '聽雨軒',
      十八曼陀罗花馆: '十八曼陀羅花館', 卅六鸳鸯馆: '卅六鴛鴦館', 小沧浪: '小滄浪', 玉兰堂: '玉蘭堂' };
    const publicHalls = new Set(['兰雪堂', '秫香馆', '远香堂', '卅六鸳鸯馆', '十八曼陀罗花馆']);
    const modelNames = new Set((model ?? []).map((part) => part.name.split('|')[0]));
    for (const b of world.buildings) {
      const name = world.names[b.n ?? -1], caption = zzPlaques[name];
      if (!caption || !modelNames.has(name)) continue;
      const { ox, oy, ux, uy } = g.f;
      const pts: number[][] = [];
      for (let i = 0; i + 1 < b.p.length; i += 2) {
        const dx = b.p[i] - ox, dy = b.p[i + 1] - oy;
        pts.push([ux * dx + uy * dy, ux * dy - uy * dx]);
      }
      let best = 0, ex = 1, ey = 0;
      pts.forEach((q, i) => {
        const p = pts[(i + pts.length - 1) % pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (L > best) { best = L; ex = (q[0] - p[0]) / L; ey = (q[1] - p[1]) / L; }
      });
      if (ex < 0) { ex = -ex; ey = -ey; }
      const us = pts.map(([x, y]) => x * ex + y * ey), vs = pts.map(([x, y]) => y * ex - x * ey);
      const pu = (Math.min(...us) + Math.max(...us)) / 2, pv = (Math.min(...vs) + Math.max(...vs)) / 2;
      const len = Math.max(...us) - Math.min(...us), depth = Math.max(...vs) - Math.min(...vs);
      // The paired hall (卅六鸳鸯馆 / 十八曼陀罗花馆) eaves at zhuozheng_garden.py PAIRED_EAVE (ISSUES B220).
      const paired = name === '卅六鸳鸯馆' || name === '十八曼陀罗花馆';
      const eave = name === '香洲' ? 2.55 : paired ? 3.3 : publicHalls.has(name) ? Math.max(2.74, b.h * 0.62) : b.h * 0.7;
      const width = Math.min(len * 0.6, Math.max(0.9, caption.length * 0.27));
      for (const side of [-1, 1]) {
        const along = name === '香洲' ? len / 2 - 2.9 : 0;
        addBoard([pu * ex - pv * ey, pu * ey + pv * ex], Math.atan2(ey, ex), { u: along, w: side * (depth / 2 + 0.012),
          v: eave - 0.42, width, height: 0.27, facing: side, draw: plaque(caption) });
      }
    }
    if (model?.some((p) => p.name.startsWith('别有洞天|'))) {
      addBoard(westGarden.gate.center, 0, { u: 0, w: -0.364, v: 2.47, width: 1.16, height: 0.25,
        facing: -1, draw: plaque('別有洞天', { bg: '#a9a392', fg: '#35332f', frame: '#8b8578' }) });
    }
    // 海棠春坞's 书卷额 over the court's door, grey brick carved with the name on both faces (landmarks.md 拙政园 17; the
    // model's plain stone slab read blank, ISSUES B220): zhuozheng_garden.py white_wall's gap, east wall u 29.9, door w 83.5.
    if (model?.some((p) => p.name.startsWith('海棠春坞庭院|'))) {
      for (const side of [-1, 1]) addBoard([29.9, 83.5], Math.PI / 2, { u: 0, w: side * 0.165, v: 2.26, width: 0.8, height: 0.28,
        facing: side, draw: plaque('海棠春塢', { bg: '#b7b2a6', fg: '#3b3934', frame: '#8e897d' }) });
    }
    if (model?.some((p) => p.name.startsWith('与谁同坐轩|'))) {
      addBoard(westGarden.fan.center, westGarden.fan.outwardDegrees * Math.PI / 180 - Math.PI / 2,
        { u: 0, w: -1.421, v: 2.00, width: 1.14, height: 0.24, facing: 1, draw: plaque('與誰同坐軒') });
    }
  }
  for (const k of kits) {
    if (k.glass.length) group.add(glassMesh(k.f, k.glass));
    for (const bd of k.boards) {
      const c = document.createElement('canvas');
      const ratio = bd.width / bd.height;
      c.height = bd.height > 1.5 ? 512 : 256;
      c.width = Math.min(2048, THREE.MathUtils.ceilPowerOfTwo(Math.round(c.height * ratio)));
      bd.draw(c.getContext('2d')!, c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = anisotropy;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(bd.width, bd.height), new THREE.MeshLambertMaterial({ map: tex }));
      const f = k.f, x = f.ox + f.ux * bd.u - f.uy * bd.w, y = f.oy + f.uy * bd.u + f.ux * bd.w;
      mesh.position.set(x, bd.v + bd.height / 2, -y);
      // The plane faces +z; turned to face along the frame's w times `facing`.
      const nx = -f.uy * bd.facing, ny = f.ux * bd.facing;
      mesh.rotation.y = Math.atan2(nx, -ny);
      group.add(mesh);
    }
  }
  return group;
}

/**
 * The queue outside 苏州博物馆 (ISSUES B126; 全景 2017-05: a long line under the awning along the west wall): where
 * each stands from the front, the way they face, the way in through the gate (after which they've gone in), and the
 * street's direction for newcomers to come along. Null if the museum's gate isn't on the map.
 */
export interface QueueLine {
  spots: [number, number][];
  face: number;
  inside: [number, number][];
  x: number;
  y: number;
  ux: number;
  uy: number;
  schedule?: (minutes: number, weekday: number) => { want: number; moving: boolean };
  /** Outdoor tours continue along their own waypoints and return the same person to the street. */
  visit?: {
    limit: number;
    radius: number;
    itineraries: {
      path: [number, number][];
      pauses: { leg: number; lookAt: [number, number] }[];
    }[];
  };
}

/**
 * 苏州博物馆's forecourt kept clear of the map's trees (ISSUES B202 盲判第一轮后): between the gate and 中央大厅 the
 * photographs show open paving (_81 through the gate, _31 at the hall's door), where the map had planted one tree on
 * its own. Taken out of world.trees here, before anything draws or collides with them (the map itself is left).
 */
/** 苏州博物馆's paved forecourt (ISSUES B202 盲判第三轮后) as a map ring and its drawn height, for Terrain.setPads. */
export function museumForecourtPad(world: WorldData): { ring: number[]; y: number } | null {
  const g = scenicGatesOf(world).find((s) => s.kind === SCENIC.MUSEUM);
  if (!g) return null;
  const f = g.f, [u0, u1, w0, w1] = MUSEUM_FORECOURT, ring: number[] = [];
  for (const [u, w] of [[u0, w0], [u1, w0], [u1, w1], [u0, w1]]) ring.push(f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w);
  return { ring, y: SURFACE_Y.museumForecourt };
}

/**
 * 狮子林's street front (全景 (490,1268)–(475,1327), landmarks.md 狮子林 1, 2; ISSUES B220): no utility poles or lines
 * along the garden wall, and only the black street lamps; the map's tall grey lamp 5 m south of the gate and the run of
 * concrete poles strung along the wall face stood in front of the gate (judge B: two poles before the doorway). Taken
 * out of the loaded data here, before the furniture and poles are built (the generator's data stays as it is).
 */
export function clearShizilinGateFront(world: WorldData): void {
  const g = scenicGatesOf(world).find((s) => s.kind === SCENIC.SHIZILIN);
  if (!g) return;
  const f = g.f;
  const local = (x: number, y: number) => {
    const dx = x - f.ox, dy = y - f.oy;
    return [dx * f.ux + dy * f.uy, -dx * f.uy + dy * f.ux];
  };
  const keep = (data: number[] | undefined, stride: number, drop: (i: number, u: number, w: number) => boolean) => {
    if (!data) return data;
    const out: number[] = [];
    for (let i = 0; i + stride - 1 < data.length; i += stride) {
      const [u, w] = local(data[i], data[i + 1]);
      if (!drop(i, u, w)) out.push(...data.slice(i, i + stride));
    }
    return out;
  };
  world.amenities = keep(world.amenities, AMENITY_STRIDE, (i, u, w) => world.amenities![i + 3] === 27 && Math.abs(u) < 7 && w > -6 && w < 0);
  world.poles = keep(world.poles, POLE_STRIDE, (_i, u, w) => Math.abs(u) < 40 && w > -6 && w < 0);
}

/**
 * 拙政园 and 狮子林 shut at night (both open 7:30–17:30; ISSUES B220: at 21:00 people walked and ran in both, judge A):
 * true for a point inside either garden out of those hours, for the crowd (Crowd.shut) to set no one walking there. The
 * tour queues keep their own hours (zhuozhengVisit / shizilinVisit schedule).
 */
export function gardensShut(world: WorldData): (x: number, y: number, minutes: number) => boolean {
  const rings = world.green.filter((g) => g.k === 1 && ['拙政园', '狮子林'].includes(world.names[g.n ?? -1] ?? '')).map((g) => g.p);
  const inside = (x: number, y: number, p: number[]) => {
    let c = false;
    for (let j = 0, k = p.length - 2; j < p.length; k = j, j += 2) {
      if ((p[j + 1] > y) !== (p[k + 1] > y) && x < ((p[k] - p[j]) * (y - p[j + 1])) / (p[k + 1] - p[j + 1]) + p[j]) c = !c;
    }
    return c;
  };
  return (x, y, minutes) => {
    const h = (((minutes % 1440) + 1440) % 1440) / 60;
    return (h < 7.5 || h >= 17.5) && rings.some((p) => inside(x, y, p));
  };
}

/**
 * Which of the two gardens a point is in ('拙政园', '狮子林', or ''): inside them the HUD names the garden, not the nearest
 * point of interest (第五轮 both judges: in 拙政园's west and middle it said 太平天国忠王府, in its east 苏州园林博物馆, the
 * map's points nearest the player; ISSUES B221).
 */
export function gardenNameAt(world: WorldData): (x: number, y: number) => string {
  const rings = world.green.filter((g) => g.k === 1 && ['拙政园', '狮子林'].includes(world.names[g.n ?? -1] ?? ''))
    .map((g) => ({ p: g.p, name: world.names[g.n ?? -1] }));
  return (x, y) => {
    for (const { p, name } of rings) {
      let c = false;
      for (let j = 0, k = p.length - 2; j < p.length; k = j, j += 2) {
        if ((p[j + 1] > y) !== (p[k + 1] > y) && x < ((p[k] - p[j]) * (y - p[j + 1])) / (p[k + 1] - p[j + 1]) + p[j]) c = !c;
      }
      if (c) return name;
    }
    return '';
  };
}

export function clearMuseumForecourt(world: WorldData): void {
  const g = scenicGatesOf(world).find((s) => s.kind === SCENIC.MUSEUM);
  if (!g || !world.trees) return;
  const f = g.f, t = world.trees, out: number[] = [];
  for (let i = 0; i + TREE_STRIDE - 1 < t.length; i += TREE_STRIDE) {
    const dx = t[i] - f.ox, dy = t[i + 1] - f.oy;
    const u = dx * f.ux + dy * f.uy, w = -dx * f.uy + dy * f.ux;
    if (w > 1 && w < 17 && Math.abs(u) < 14) continue;
    out.push(...t.slice(i, i + TREE_STRIDE));
  }
  world.trees = out;
}

export function museumQueue(world: WorldData): QueueLine | null {
  const g = scenicGatesOf(world).find((s) => s.kind === SCENIC.MUSEUM);
  if (!g) return null;
  const f = g.f, at = (u: number, w: number): [number, number] => [f.ox + f.ux * u - f.uy * w, f.oy + f.uy * u + f.ux * w];
  const spots: [number, number][] = [];
  for (let u = -6.4; u > -26.5; u -= 0.75) spots.push(at(u, -1.15));
  return { spots, face: Math.atan2(f.ux, -f.uy), inside: [at(-3.6, -0.8), at(-1.6, 1.0), at(0, 4.2), at(0, 9)], x: f.ox, y: f.oy, ux: -f.ux, uy: -f.uy };
}

/**
 * The museum's queue by the clock (game minutes) and the day of the week (0 Sunday): how many want to be in it, and
 * whether the gate is letting them in. Shut on Mondays (苏州博物馆 opens Tuesday to Sunday).
 */
export function queueWanted(minutes: number, weekday = 3): { want: number; moving: boolean } {
  if (weekday === 1) return { want: 0, moving: false };
  const h = (((minutes % 1440) + 1440) % 1440) / 60;
  // Open 9:00–17:00, last in at 16:00; people start queuing about half past eight; longest mid-morning.
  if (h < 8.4 || h >= 16) return { want: 0, moving: h >= 9 && h < 17 };
  const want = h < 9 ? Math.round(8 + (h - 8.4) * 20) : h < 11.5 ? 26 : h < 14 ? 22 : Math.round(22 - (h - 14) * 8);
  return { want: Math.max(0, Math.min(27, want)), moving: h >= 9 };
}

