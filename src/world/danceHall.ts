import * as THREE from 'three';
import { NIGHT } from './night';
import { WALL_T, stairPassage, toMap, type Shop, type Shops } from './shops';

// 精气旺座舞厅 on 干将东路 (宇龙楼) after the user's photo of its door (ISSUES B121): a stone surround of pale grey
// panels round a tall doorway, the khaki board with the gold name and the big red 舞 over it (signPaint.ts `dance`),
// blue LED strips round the surround, a blue plate with the building's name; two timber doors with glazed tops
// standing open into a passage, red dado and white walls, a blue light trough down the ceiling, a white stair going
// straight up to the hall. From seven to ten in the evening the hall's lights (a mirror ball's spots, washes of
// colour on the beat) come down the stairs and out onto the pavement, and people come and go (people/crowd.ts Venue).

/** The board over the door: bottom, top, width (m above the building's foot); mirrors HALL_BOARD in scripts/lib/streetscape.mjs. */
export const HALL_BOARD = [3.0, 3.85, 3.5] as const;
/** Where the flight starts (local z, m in from the wall's face): the landing inside the doors before it. */
export const HALL_LANDING = 1.7;
/** The stairs: each step's rise and going (m). */
const RISE = 0.17, RUN = 0.28;
/** How far the stone surround stands out from the wall (m), and the passage walls' height. */
const STONE = 0.07, WALL_H = 5.4;
/** The doors: open this far (rad from shut), their height and thickness. */
const LEAF_OPEN = 1.3, LEAF_H = 2.35, LEAF_T = 0.045;
/** The two open leaves as solid walls, local [x0, z0, x1, z1, top] each, for a doorway d0..d1 (shopfronts.ts openingSolids). */
export function hallLeaves(d0: number, d1: number): number[] {
  const w = (d1 - d0 - 0.14) / 2, ax = Math.cos(LEAF_OPEN) * w, az = WALL_T + Math.sin(LEAF_OPEN) * w;
  return [d0 + 0.07, WALL_T, d0 + 0.07 + ax, az, LEAF_H, d1 - 0.07, WALL_T, d1 - 0.07 - ax, az, LEAF_H];
}
/** The landing's ceiling over the floor (m). */
const CEIL = 2.72;
/** The hall's hours (game minutes): its lights on, fading over a few minutes either end. */
export const HALL_OPEN = 19 * 60, HALL_SHUT = 22 * 60;

// ---------- the paintings ----------

/** The atlas the passage, the doors and the plate are painted on (px), and where each is. */
const AW = 2048, AH = 2048;
type Rect = [number, number, number, number];
const R_WALL_L: Rect = [0, 0, 1024, 1024];
const R_WALL_R: Rect = [1024, 0, 1024, 1024];
const R_FLOOR: Rect = [0, 1024, 512, 512];
const R_TREAD: Rect = [512, 1024, 512, 128];
const R_RISER: Rect = [512, 1160, 512, 96];
const R_DOOR: Rect = [1024, 1024, 256, 640];
const R_PLATE: Rect = [1280, 1024, 256, 128];
const R_WHITE: Rect = [1300, 1200, 32, 32];
const R_BACK: Rect = [1536, 1024, 384, 576];

const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", serif';

/** A fixed-seed draw in [0, 1). */
const rnd = (n: number): number => { const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

/** Fine grain and specks over a rectangle (dirt, the grit in render and tile). */
function grain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, n: number, dark: string, seed: number): void {
  g.fillStyle = dark;
  for (let i = 0; i < n; i++) g.fillRect(x + rnd(seed + i * 2) * w, y + rnd(seed + i * 2 + 1) * h, 1 + rnd(seed + i) * 1.5, 1 + rnd(seed - i) * 1.5);
}

/** The stone panels of the surround, 1.2 m × 1.8 m a repeat: two columns of 0.6 × 0.9 m panels, pale warm grey, faintly veined. */
function stoneTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const g = c.getContext('2d')!;
  const tints = ['#cdc8bd', '#c6c1b6', '#d2cdc3', '#c9c3b7'];
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const x = i * 256, y = j * 384;
      g.fillStyle = tints[i + j * 2];
      g.fillRect(x, y, 256, 384);
      // Veins: a few long faint wavering lines across the panel.
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = `rgba(120,112,100,${0.08 + rnd(i * 7 + j * 13 + k) * 0.08})`;
        g.lineWidth = 1 + rnd(k + i) * 1.5;
        g.beginPath();
        let vx = x + rnd(k * 3 + i + j) * 256, vy = y;
        g.moveTo(vx, vy);
        for (let s = 0; s < 8; s++) {
          vx += (rnd(k * 31 + s + i * 5 + j) - 0.45) * 60;
          vy += 48;
          g.lineTo(vx, vy);
        }
        g.stroke();
      }
      grain(g, x, y, 256, 384, 900, 'rgba(90,85,75,0.18)', i * 101 + j * 37);
      grain(g, x, y, 256, 384, 300, 'rgba(255,255,250,0.25)', i * 53 + j * 71);
    }
  }
  // The joints, dark, a lighter line along the lower edge of each.
  g.fillStyle = '#7d776c';
  for (const x of [0, 256]) g.fillRect(x, 0, 3, 768);
  for (const y of [0, 384]) g.fillRect(0, y, 512, 3);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (const x of [3, 259]) g.fillRect(x, 0, 1, 768);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/** Height of the stairs' pitch line over the landing at z (m): flat to the flight, then up it. */
function pitch(z: number, top: number): number {
  return Math.min(top, Math.max(0, (z - HALL_LANDING) * (RISE / RUN)));
}

/**
 * A passage wall: white render going grey, a glossy red dado 1.1 m up following the stairs, a dark skirting, posters
 * on the landing (dances, the price of a ticket) and up the flight. `left`: the wall on the left going in (z runs to
 * the right as one faces it); the right one is painted the other way round so its posters read.
 */
function paintWall(g: CanvasRenderingContext2D, r: Rect, z0: number, z1: number, top: number, left: boolean): void {
  const [rx, ry, rw, rh] = r;
  const X = (z: number) => rx + (left ? (z - z0) / (z1 - z0) : (z1 - z) / (z1 - z0)) * rw;
  const Y = (y: number) => ry + rh - (y / WALL_H) * rh;
  g.save();
  g.beginPath();
  g.rect(rx, ry, rw, rh);
  g.clip();
  const wall = g.createLinearGradient(0, Y(WALL_H), 0, Y(0));
  wall.addColorStop(0, '#e9e4da');
  wall.addColorStop(1, '#ddd6c9');
  g.fillStyle = wall;
  g.fillRect(rx, ry, rw, rh);
  grain(g, rx, ry, rw, rh, 2500, 'rgba(110,100,85,0.12)', left ? 3 : 5);
  // The dado and its rail, along the pitch line.
  const band = (y0: number, y1: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    const n = 48;
    for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n; g.lineTo(X(z), Y(pitch(z, top) + y1)); }
    for (let i = n; i >= 0; i--) { const z = z0 + ((z1 - z0) * i) / n; g.lineTo(X(z), Y(pitch(z, top) + y0)); }
    g.closePath();
    g.fill();
  };
  band(-0.3, 1.1, '#a8201f');
  band(0.55, 0.62, 'rgba(255,170,160,0.18)');
  band(1.06, 1.12, '#5c120e');
  band(-0.3, 0.12, '#3d1410');
  // Scuffs on the dado where people brush past, and handprints by the door.
  for (let i = 0; i < 40; i++) {
    const z = z0 + rnd(i * 3 + (left ? 1 : 2)) * (z1 - z0), y = pitch(z, top) + 0.2 + rnd(i * 5) * 0.8;
    g.fillStyle = `rgba(40,10,8,${0.08 + rnd(i) * 0.12})`;
    g.fillRect(X(z), Y(y), 3 + rnd(i * 7) * 10, 2 + rnd(i * 11) * 4);
  }
  // Posters: [z, y, w, h, kind].
  const posters: [number, number, number, number, number][] = left
    ? [[0.55, 1.3, 0.55, 0.78, 0], [1.25, 1.35, 0.42, 0.6, 1], [2.6, 2.2, 0.5, 0.7, 2], [3.9, 3.0, 0.5, 0.7, 0]]
    : [[0.75, 1.4, 0.36, 0.26, 3], [1.3, 1.3, 0.5, 0.72, 2], [3.2, 2.6, 0.5, 0.7, 1]];
  for (const [z, y, w, h, kind] of posters) {
    const x0 = Math.min(X(z), X(z + w)), x1 = Math.max(X(z), X(z + w)), y0 = Y(y + h), y1 = Y(y), pw = x1 - x0, ph = y1 - y0;
    poster(g, x0, y0, pw, ph, kind);
  }
  // A cable run up the corner by the ceiling, a switch box by the door.
  g.fillStyle = '#d8d4cb';
  g.fillRect(rx, Y(2.62), rw, 4);
  g.fillStyle = '#f2efe8';
  const sx = X(left ? 0.32 : 0.4);
  g.fillRect(sx - 6, Y(1.5), 12, 16);
  g.restore();
}

/** One poster, pasted up and fading: a dance party, a ticket price, the rules. */
function poster(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: number): void {
  const bg = ['#c2185b', '#f4e04d', '#6a1b9a', '#fbf7ee'][kind];
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const cx = x + w / 2;
  if (kind === 0 || kind === 2) {
    // A couple dancing, in silhouette, under the title.
    g.fillStyle = kind === 0 ? '#ffd54a' : '#ffffff';
    g.font = `900 ${Math.round(h * 0.13)}px ${KAI}`;
    g.fillText(kind === 0 ? '周末舞会' : '交谊舞', cx, y + h * 0.13);
    g.fillStyle = 'rgba(20,0,20,0.85)';
    const fx = cx, fy = y + h * 0.6, s = h * 0.22;
    g.beginPath(); g.arc(fx - s * 0.32, fy - s * 1.0, s * 0.16, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(fx + s * 0.3, fy - s * 0.95, s * 0.15, 0, Math.PI * 2); g.fill();
    g.beginPath();
    g.moveTo(fx - s * 0.5, fy - s * 0.8); g.lineTo(fx - s * 0.1, fy - s * 0.8); g.lineTo(fx - s * 0.2, fy + s * 0.9); g.lineTo(fx - s * 0.45, fy + s * 0.9);
    g.fill();
    g.beginPath();
    g.moveTo(fx + s * 0.1, fy - s * 0.78); g.lineTo(fx + s * 0.5, fy - s * 0.78); g.lineTo(fx + s * 0.9, fy + s * 0.9); g.lineTo(fx, fy + s * 0.9);
    g.fill();
    g.fillStyle = kind === 0 ? '#ffffff' : '#ffd54a';
    g.font = `700 ${Math.round(h * 0.07)}px ${HEI}`;
    g.fillText(kind === 0 ? '慢三 快四 伦巴' : '每晚 7:00—10:00', cx, y + h * 0.9);
  } else if (kind === 1) {
    g.fillStyle = '#c62828';
    g.font = `900 ${Math.round(h * 0.16)}px ${HEI}`;
    g.fillText('舞票', cx, y + h * 0.22);
    g.font = `900 ${Math.round(h * 0.3)}px ${HEI}`;
    g.fillText('10元', cx, y + h * 0.55);
    g.fillStyle = '#333';
    g.font = `600 ${Math.round(h * 0.08)}px ${HEI}`;
    g.fillText('茶水免费', cx, y + h * 0.84);
  } else {
    g.fillStyle = '#b71c1c';
    g.font = `700 ${Math.round(h * 0.26)}px ${HEI}`;
    g.fillText('文明跳舞', cx, y + h * 0.36);
    g.fillText('禁止吸烟', cx, y + h * 0.72);
  }
  // Faded, the corners curling, the tape.
  g.fillStyle = 'rgba(255,250,235,0.18)';
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(240,235,210,0.7)';
  for (const [ax, ay] of [[x, y], [x + w - 6, y]]) g.fillRect(ax, ay, 6, 4);
}

/** The passage's other surfaces: floor tiles, the stair treads and risers, a door leaf, the plate, the hall's door at the top. */
function paintRest(g: CanvasRenderingContext2D, width: number): void {
  // The landing's floor: 0.6 m grey tiles over `width` × HALL_LANDING, worn and dirty from the door in.
  {
    const [x, y, w, h] = R_FLOOR, sx = w / width, sy = h / HALL_LANDING;
    g.fillStyle = '#c9c5bc';
    g.fillRect(x, y, w, h);
    for (let i = 0; i * 0.6 < width; i++) for (let j = 0; j * 0.6 < HALL_LANDING; j++) {
      g.fillStyle = `rgba(${rnd(i * 5 + j) > 0.5 ? '255,255,255' : '80,75,65'},${0.04 + rnd(i * 3 + j * 7) * 0.06})`;
      g.fillRect(x + i * 0.6 * sx, y + h - (j + 1) * 0.6 * sy, 0.6 * sx, 0.6 * sy);
    }
    g.fillStyle = '#8f8a80';
    for (let i = 1; i * 0.6 < width; i++) g.fillRect(x + i * 0.6 * sx, y, 2, h);
    for (let j = 1; j * 0.6 < HALL_LANDING; j++) g.fillRect(x, y + h - j * 0.6 * sy, w, 2);
    const wear = g.createLinearGradient(0, y + h, 0, y);
    wear.addColorStop(0, 'rgba(70,60,45,0.35)');
    wear.addColorStop(1, 'rgba(70,60,45,0)');
    g.fillStyle = wear;
    g.fillRect(x + w * 0.2, y, w * 0.6, h);
    grain(g, x, y, w, h, 1200, 'rgba(60,55,45,0.25)', 9);
  }
  // A tread: pale tile, a dark grooved nosing strip at the front (the bottom of the rect), dirtier down the middle.
  {
    const [x, y, w, h] = R_TREAD;
    g.fillStyle = '#dcd8cf';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(80,72,60,0.2)';
    g.fillRect(x + w * 0.25, y, w * 0.5, h);
    g.fillStyle = '#4a4540';
    g.fillRect(x, y + h - 22, w, 16);
    g.fillStyle = '#6a645c';
    for (let k = 0; k < 3; k++) g.fillRect(x, y + h - 20 + k * 5, w, 1);
    grain(g, x, y, w, h, 400, 'rgba(60,55,45,0.25)', 11);
  }
  {
    const [x, y, w, h] = R_RISER;
    g.fillStyle = '#e6e2d9';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(60,40,30,0.25)';
    g.fillRect(x, y + h - 12, w, 12);
    grain(g, x, y, w, h, 300, 'rgba(60,55,45,0.2)', 13);
  }
  // A door leaf: varnished timber going orange, a glazed top in six panes, a fielded panel under, a brass pull.
  {
    const [x, y, w, h] = R_DOOR, m = w * 0.09;
    const wood = g.createLinearGradient(x, 0, x + w, 0);
    wood.addColorStop(0, '#a8662e');
    wood.addColorStop(0.5, '#c07a3a');
    wood.addColorStop(1, '#a35f2a');
    g.fillStyle = wood;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(70,35,10,0.25)';
    for (let i = 0; i < 30; i++) {
      g.beginPath();
      const gx = x + rnd(i * 17) * w;
      g.moveTo(gx, y);
      g.bezierCurveTo(gx + 6, y + h * 0.3, gx - 6, y + h * 0.6, gx + 3, y + h);
      g.stroke();
    }
    const gy0 = y + m, gy1 = y + h * 0.6;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const pw = (w - 3 * m) / 2, ph = (gy1 - gy0 - 2 * m * 0.6) / 3;
      const px = x + m + i * (pw + m), py = gy0 + j * (ph + m * 0.6);
      const glass = g.createLinearGradient(px, py, px + pw, py + ph);
      glass.addColorStop(0, '#9fb3bd');
      glass.addColorStop(0.45, '#d9e4e8');
      glass.addColorStop(0.55, '#8ea2ad');
      glass.addColorStop(1, '#6b7f8a');
      g.fillStyle = glass;
      g.fillRect(px, py, pw, ph);
      g.fillStyle = 'rgba(40,20,5,0.4)';
      g.fillRect(px, py, pw, 2);
    }
    g.fillStyle = 'rgba(60,30,8,0.35)';
    g.fillRect(x + m, gy1 + m, w - 2 * m, h - (gy1 - y) - 2 * m - h * 0.06);
    g.fillStyle = wood;
    g.fillRect(x + m + 6, gy1 + m + 6, w - 2 * m - 12, h - (gy1 - y) - 2 * m - h * 0.06 - 12);
    g.fillStyle = '#d4b04a';
    g.fillRect(x + w - m * 1.6, y + h * 0.5, m * 0.6, h * 0.12);
    const kick = g.createLinearGradient(0, y + h * 0.85, 0, y + h);
    kick.addColorStop(0, 'rgba(40,25,10,0)');
    kick.addColorStop(1, 'rgba(40,25,10,0.45)');
    g.fillStyle = kick;
    g.fillRect(x, y + h * 0.85, w, h * 0.15);
  }
  // The blue plate with the building's name (宇龍樓 on its face, 百度全景 2016).
  {
    const [x, y, w, h] = R_PLATE;
    g.fillStyle = '#1c4f9e';
    g.fillRect(x, y, w, h);
    g.strokeStyle = '#f2f4f7';
    g.lineWidth = 5;
    g.strokeRect(x + 7, y + 7, w - 14, h - 14);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${Math.round(h * 0.5)}px ${HEI}`;
    g.fillText('宇龙楼', x + w / 2, y + h / 2 + 2);
  }
  {
    const [x, y, w, h] = R_WHITE;
    g.fillStyle = '#ffffff';
    g.fillRect(x, y, w, h);
  }
  // The top of the stairs: white wall, the hall's doorway with a bead curtain, 舞池 in red over it.
  {
    const [x, y, w, h] = R_BACK;
    g.fillStyle = '#e2ddd2';
    g.fillRect(x, y, w, h);
    grain(g, x, y, w, h, 800, 'rgba(100,90,80,0.15)', 17);
    const dw = w * 0.56, dh = h * 0.72, dx = x + (w - dw) / 2, dy = y + h - dh;
    g.fillStyle = '#140a16';
    g.fillRect(dx, dy, dw, dh);
    for (let i = 0; i < 26; i++) {
      const bx = dx + 4 + (i * (dw - 8)) / 25;
      for (let k = 0; k * 9 < dh - 4; k++) {
        g.fillStyle = ['#7a2a5a', '#2a3a7a', '#7a6a2a', '#3a1a3a'][(i + k) % 4];
        g.fillRect(bx - 1.5, dy + 3 + k * 9, 3, 6);
      }
    }
    g.fillStyle = '#c3121b';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${Math.round(w * 0.16)}px ${KAI}`;
    g.fillText('舞 池', x + w / 2, dy - w * 0.12);
  }
}

// ---------- building it ----------

/** Positions, normals, uvs and colours of one mesh, in the shop's local frame turned into the scene's. */
class Geo {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  /** For the lights' overlay: each vertex's local position (x along, y up, z in) and what it is (0 inside, 1 the pavement). */
  readonly loc: number[] = [];
  readonly kind: number[] = [];
  /** Darker the further in from the door (the daylight falls off down a passage, as shopLayouts.ts Kit's rooms). */
  constructor(private readonly s: Shop, private readonly deep = false) {}

  /** A local point (x along the wall, y over the floor, z in from its face) in the scene. */
  at(x: number, y: number, z: number): [number, number, number] {
    const [mx, my] = toMap(this.s, x, z);
    return [mx, this.s.floor + y, -my];
  }
  dir(x: number, y: number, z: number): [number, number, number] {
    const s = this.s, mx = s.ux * x - s.nx * z, my = s.uy * x - s.ny * z;
    return [mx, y, -my];
  }

  /** A quad a b c d (local, counter-clockwise seen from its front), its normal, uvs per corner, a colour. */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uv: number[][], color = 0xffffff, kind = 0): void {
    const N = this.dir(n[0], n[1], n[2]), C = new THREE.Color(color), l = Math.hypot(...N) || 1;
    for (let i = 0; i < 3; i++) N[i] /= l;
    // (The local frame is mirrored in the scene's: wound to face the way of the normal, as shopLayouts.ts Kit does.)
    const A = this.at(a[0], a[1], a[2]), B = this.at(b[0], b[1], b[2]), Cc = this.at(c[0], c[1], c[2]);
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [Cc[0] - A[0], Cc[1] - A[1], Cc[2] - A[2]];
    const flip = (e1[1] * e2[2] - e1[2] * e2[1]) * N[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * N[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * N[2] < 0;
    for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      const p = [a, b, c, d][k];
      this.pos.push(...this.at(p[0], p[1], p[2]));
      this.nor.push(...N);
      this.uv.push(uv[k][0], uv[k][1]);
      const dim = this.deep ? 1 - 0.55 * THREE.MathUtils.clamp((p[2] - 0.4) / 4.5, 0, 1) - (n[1] < -0.3 ? 0.15 : 0) : 1;
      this.col.push(C.r * dim, C.g * dim, C.b * dim);
      this.loc.push(p[0], p[1], p[2]);
      this.kind.push(kind);
    }
  }

  /** A box x0..x1 × y0..y1 × z0..z1, every face but those listed in `skip` ('-z' the street side...), uvs from `uvOf`. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, uvOf: (face: string, a: number, b: number, c: number, d: number) => number[][] = white, skip = ''): void {
    const f = (name: string, a: number[], b: number[], c: number[], d: number[], n: number[], u0: number, u1: number, v0: number, v1: number) => {
      if (!skip.includes(name)) this.quad(a, b, c, d, n, uvOf(name, u0, u1, v0, v1), color);
    };
    f('-z', [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], x0, x1, y0, y1);
    f('+z', [x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [0, 0, 1], x1, x0, y0, y1);
    f('-x', [x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [-1, 0, 0], z1, z0, y0, y1);
    f('+x', [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], z0, z1, y0, y1);
    f('+y', [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], x0, x1, -z0, -z1);
    f('-y', [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], [0, -1, 0], x0, x1, z1, z0);
  }

  mesh(material: THREE.Material, overlay = false): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    if (overlay) {
      g.setAttribute('aLocal', new THREE.Float32BufferAttribute(this.loc, 3));
      g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 1));
    } else {
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    }
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

/** UVs of a rectangle of the atlas, corners in the quad's order (bottom-left, bottom-right, top-right, top-left). */
function rect(r: Rect, f0 = 0, f1 = 1, g0 = 0, g1 = 1): number[][] {
  const [x, y, w, h] = r;
  const U = (f: number) => (x + f * w) / AW, V = (g: number) => 1 - (y + (1 - g) * h) / AH;
  return [[U(f0), V(g0)], [U(f1), V(g0)], [U(f1), V(g1)], [U(f0), V(g1)]];
}
const white = (): number[][] => rect(R_WHITE, 0.3, 0.7, 0.3, 0.7);
/** Stone UVs by metres (the texture repeats every 1.2 × 1.8 m). */
const stoneUv = (_face: string, a: number, b: number, c: number, d: number): number[][] =>
  [[a / 1.2, c / 1.8], [b / 1.2, c / 1.8], [b / 1.2, d / 1.8], [a / 1.2, d / 1.8]];

/** The lights' overlay: a mirror ball's spots and washes of colour on the beat, added onto the passage (and the pavement outside). */
function showMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uOn: { value: 0 }, uBall: { value: new THREE.Vector3() }, uDoor: { value: new THREE.Vector2() } }]),
    vertexShader: /* glsl */ `
      attribute vec3 aLocal;
      attribute float aKind;
      varying vec3 vL;
      varying float vK;
      #include <fog_pars_vertex>
      void main() {
        vL = aLocal;
        vK = aKind;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uOn;
      uniform vec3 uBall;
      uniform vec2 uDoor;
      varying vec3 vL;
      varying float vK;
      #include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec3 pal(float k) {
        k = fract(k) * 5.0;
        return k < 1.0 ? vec3(1.0, 0.12, 0.55) : k < 2.0 ? vec3(0.15, 0.45, 1.0) : k < 3.0 ? vec3(1.0, 0.8, 0.15) : k < 4.0 ? vec3(0.2, 1.0, 0.45) : vec3(0.7, 0.25, 1.0);
      }
      void main() {
        vec3 d = vL - uBall;
        float r = length(d);
        vec3 n = d / max(r, 1e-3);
        // The ball turning: its facets' spots sweep round the walls.
        float az = atan(n.x, n.z) + uTime * 0.45, el = asin(clamp(n.y, -1.0, 1.0));
        vec2 gcell = vec2(az, el) * 9.0, cell = floor(gcell), f = fract(gcell) - 0.5;
        float pick = h21(cell);
        float spot = smoothstep(0.24, 0.1, length(f)) * step(0.3, pick);
        vec3 col = spot * pal(pick * 3.7 + floor(uTime * 0.5) * 0.2) * 2.2 / (1.0 + r * 0.25);
        // Washes of colour down the stairs from the hall, pulsing on the beat (about 120 a minute).
        float beat = 0.6 + 0.4 * pow(0.5 + 0.5 * cos(uTime * 12.566), 3.0);
        vec3 wash = mix(pal(uTime * 0.07), pal(uTime * 0.07 + 0.4), 0.5 + 0.5 * sin(uTime * 0.9 + vL.x * 2.0));
        col += wash * beat * 1.1 * exp(-r * 0.32);
        if (vK > 0.5) {
          // Out on the pavement: only what comes through the door, spreading and fading away from it.
          float away = max(0.0, -vL.z), spread = uDoor.y + away * 0.55;
          float m = smoothstep(spread, spread - 0.5, abs(vL.x - uDoor.x)) * pow(max(0.0, 1.0 - away / 3.0), 1.6);
          col = (spot * pal(pick * 3.7) * 0.45 + wash * beat * 0.4) * m;
        }
        gl_FragColor = vec4(col * uOn, 1.0);
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          gl_FragColor.rgb *= 1.0 - fogFactor;
        #endif
        #include <colorspace_fragment>
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
}

/** Where people go in and come out (people/crowd.ts Venue): map points [x, y, height] from the pavement up the stairs. */
export interface HallWay {
  /** The spot on the pavement just outside the doors. */
  x: number;
  y: number;
  /** Up the stairs on the right going in (from just outside the door to the hall's doorway), and down the other side. */
  up: number[][];
  down: number[][];
  /** Arrivals and departures a minute (real), by the game's clock. */
  rates: (minutes: number) => { come: number; go: number };
  /** The way along the street (unit, map). */
  ux: number;
  uy: number;
}

export interface DanceHall {
  group: THREE.Group;
  way: HallWay;
  /** By the game's clock (minutes) and the real time passed (s). */
  update(minutes: number, dt: number): void;
}

/** How bright the hall's lights are at a time (0..1): on from seven, off at ten, a few minutes' fade either side. */
export function hallLights(m: number): number {
  return THREE.MathUtils.clamp(Math.min((m - HALL_OPEN + 3) / 5, (HALL_SHUT + 2 - m) / 5), 0, 1);
}

/** Arrivals and departures a real minute (one game hour): a stream in from seven, out at closing. */
function hallRates(m: number): { come: number; go: number } {
  const come = m < HALL_OPEN - 10 || m > HALL_SHUT - 15 ? 0 : m < 21 * 60 ? 14 : 14 - ((m - 21 * 60) / 45) * 11;
  const go = m < HALL_OPEN + 20 || m > HALL_SHUT + 15 ? 0 : m < 21 * 60 + 30 ? 4 : 16;
  return { come, go };
}

/** 精气旺座舞厅's front, passage and lights, or null where the data has no such shop. */
export function buildDanceHall(shops: Shops, anisotropy: number): DanceHall | null {
  const s = shops.list.find((q) => q.look?.hall && !q.closed);
  if (!s) return null;
  const [d0, d1] = stairPassage(s.open0, s.open1, true), c = (d0 + d1) / 2, pw = d1 - d0;
  const top = s.openTop - s.floor, end = Math.max(HALL_LANDING + 1, s.depth - 0.1);
  const steps = Math.floor((end - HALL_LANDING - 0.3) / RUN), stairTop = steps * RISE;
  const bw = Math.min(HALL_BOARD[2], 2 * s.half - 0.5) / 2;
  const boardBottom = HALL_BOARD[0] - s.floor, boardTop = HALL_BOARD[1] - s.floor;
  const X0 = -bw - 0.12, X1 = bw + 0.12, YT = boardTop + 0.18, ground = -0.1;

  const atlas = document.createElement('canvas');
  atlas.width = AW;
  atlas.height = AH;
  const ag = atlas.getContext('2d')!;
  paintWall(ag, R_WALL_L, WALL_T, end, stairTop, true);
  paintWall(ag, R_WALL_R, WALL_T, end, stairTop, false);
  paintRest(ag, pw);
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;

  const stoneG = new Geo(s), outG = new Geo(s), inG = new Geo(s, true), ledG = new Geo(s), showG = new Geo(s);

  // The stone surround: piers either side of the doorway from the ground to over the board, a head over the
  // doorway, the reveals through the wall and a darker granite plinth along the foot.
  stoneG.box(X0, d0, ground, YT, -STONE, 0, 0xffffff, stoneUv, '+z');
  stoneG.box(d1, X1, ground, YT, -STONE, 0, 0xffffff, stoneUv, '+z');
  stoneG.box(d0, d1, top, YT, -STONE, 0, 0xffffff, stoneUv, '+z-x+x');
  stoneG.quad([d0, 0, -STONE], [d0, 0, WALL_T], [d0, top, WALL_T], [d0, top, -STONE], [1, 0, 0], stoneUv('', -STONE, WALL_T, 0, top));
  stoneG.quad([d1, 0, WALL_T], [d1, 0, -STONE], [d1, top, -STONE], [d1, top, WALL_T], [-1, 0, 0], stoneUv('', WALL_T, -STONE, 0, top));
  stoneG.quad([d0, top, -STONE], [d1, top, -STONE], [d1, top, WALL_T], [d0, top, WALL_T], [0, -1, 0], stoneUv('', d0, d1, -STONE, WALL_T));
  for (const [a, b] of [[X0 - 0.02, d0], [d1, X1 + 0.02]]) stoneG.box(a, b, ground, 0.12, -STONE - 0.025, 0, 0x8d877d, stoneUv, '+z');
  // A grooved line down each pier's middle, as on the photo.
  for (const x of [(X0 + d0) / 2, (d1 + X1) / 2]) stoneG.box(x - 0.012, x + 0.012, 0.15, boardBottom - 0.05, -STONE - 0.002, -STONE + 0.01, 0x8a8478, stoneUv, '+z');

  // Timber jambs and head round the doorway, in the reveal.
  const wood = 0x9a5a28;
  outG.box(d0, d0 + 0.07, 0, top, WALL_T - 0.09, WALL_T, wood);
  outG.box(d1 - 0.07, d1, 0, top, WALL_T - 0.09, WALL_T, wood);
  outG.box(d0, d1, top - 0.07, top, WALL_T - 0.09, WALL_T, wood);
  // The two leaves standing open into the passage, hinged on the jambs, glazed tops toward the street.
  const leafW = (pw - 0.14) / 2, lh = Math.min(LEAF_H, top - 0.08);
  for (const side of [1, -1]) {
    const hx = side > 0 ? d0 + 0.07 : d1 - 0.07, hz = WALL_T;
    // Shut, a leaf runs across the doorway from its hinge; open, swung in by LEAF_OPEN.
    const ax = side * Math.cos(LEAF_OPEN), az = Math.sin(LEAF_OPEN), nx = -az * side, nz = ax * side;
    const corner = (u: number, y: number, t: number) => [hx + ax * u + nx * t, y, hz + az * u + nz * t];
    const lo = 0.01, hi = lh;
    // The face toward the doorway (the street sees it), the back, and the edges.
    const f0 = side > 0 ? [0, 1] : [1, 0];
    outG.quad(corner(0, lo, -LEAF_T / 2), corner(leafW, lo, -LEAF_T / 2), corner(leafW, hi, -LEAF_T / 2), corner(0, hi, -LEAF_T / 2), [-nx, 0, -nz], rect(R_DOOR, f0[0], f0[1]));
    outG.quad(corner(leafW, lo, LEAF_T / 2), corner(0, lo, LEAF_T / 2), corner(0, hi, LEAF_T / 2), corner(leafW, hi, LEAF_T / 2), [nx, 0, nz], rect(R_DOOR, f0[1], f0[0]));
    outG.quad(corner(leafW, lo, -LEAF_T / 2), corner(leafW, lo, LEAF_T / 2), corner(leafW, hi, LEAF_T / 2), corner(leafW, hi, -LEAF_T / 2), [ax, 0, az], white(), wood);
    outG.quad(corner(0, hi, -LEAF_T / 2), corner(leafW, hi, -LEAF_T / 2), corner(leafW, hi, LEAF_T / 2), corner(0, hi, LEAF_T / 2), [0, 1, 0], white(), wood);
  }
  // The blue plate high on the right pier, beside the board.
  {
    const px = (d1 + X1) / 2, py = boardBottom - 0.45, z = -STONE - 0.012;
    outG.quad([px - 0.2, py, z], [px + 0.2, py, z], [px + 0.2, py + 0.2, z], [px - 0.2, py + 0.2, z], [0, 0, -1], rect(R_PLATE));
  }

  // The passage: its floor to the flight, the stairs, the walls, the ceiling and the stairs' soffit, the wall at the top.
  const showQuad = (a: number[], b: number[], cc: number[], d: number[], n: number[], kind = 0) => showG.quad(a, b, cc, d, n, white(), 0xffffff, kind);
  const both = (a: number[], b: number[], cc: number[], d: number[], n: number[], uv: number[][], color = 0xffffff) => {
    inG.quad(a, b, cc, d, n, uv, color);
    showQuad(a, b, cc, d, n);
  };
  both([d0, 0.005, 0], [d1, 0.005, 0], [d1, 0.005, HALL_LANDING], [d0, 0.005, HALL_LANDING], [0, 1, 0], rect(R_FLOOR));
  for (let i = 0; i < steps; i++) {
    const z = HALL_LANDING + i * RUN, y0 = i * RISE, y1 = y0 + RISE, z1 = i === steps - 1 ? end : z + RUN;
    both([d0, y0, z], [d1, y0, z], [d1, y1, z], [d0, y1, z], [0, 0, -1], rect(R_RISER));
    both([d0, y1, z], [d1, y1, z], [d1, y1, z1], [d0, y1, z1], [0, 1, 0], i === steps - 1 ? white() : rect(R_TREAD), i === steps - 1 ? 0xcfcac0 : 0xffffff);
  }
  both([d0, 0, end], [d0, 0, WALL_T], [d0, WALL_H, WALL_T], [d0, WALL_H, end], [1, 0, 0], rect(R_WALL_L, 1, 0));
  both([d1, 0, WALL_T], [d1, 0, end], [d1, WALL_H, end], [d1, WALL_H, WALL_T], [-1, 0, 0], rect(R_WALL_R, 1, 0));
  both([d0, stairTop, end], [d1, stairTop, end], [d1, WALL_H, end], [d0, WALL_H, end], [0, 0, -1], rect(R_BACK, 0, 1, 0, Math.min(1, (WALL_H - stairTop) / 2.85)));
  // Over the doors a bulkhead down to the doorway's head, then the landing's ceiling and the soffit up over the flight.
  const ceilAt = (z: number) => CEIL + pitch(z, stairTop);
  both([d1, top, WALL_T], [d0, top, WALL_T], [d0, CEIL, WALL_T], [d1, CEIL, WALL_T], [0, 0, 1], white(), 0xe6e2da);
  both([d0, CEIL, WALL_T], [d0, CEIL, HALL_LANDING], [d1, CEIL, HALL_LANDING], [d1, CEIL, WALL_T], [0, -1, 0], white(), 0xe9e6df);
  const zTop = HALL_LANDING + (WALL_H - CEIL) * (RUN / RISE);
  both([d0, CEIL, HALL_LANDING], [d0, ceilAt(Math.min(end, zTop)), Math.min(end, zTop)], [d1, ceilAt(Math.min(end, zTop)), Math.min(end, zTop)], [d1, CEIL, HALL_LANDING], [0, -0.85, -0.5], white(), 0xe3dfd8);
  // A stainless rail up the right-hand wall.
  {
    const r0 = HALL_LANDING - 0.1, r1 = end - 0.3, x = d1 - 0.06;
    const y = (z: number) => pitch(z, stairTop) + 0.9;
    inG.quad([x, y(r0) - 0.02, r0], [x, y(r1) - 0.02, r1], [x, y(r1) + 0.02, r1], [x, y(r0) + 0.02, r0], [-1, 0, 0], white(), 0xb8bcc0);
    inG.quad([x, y(r0) + 0.02, r0], [x, y(r1) + 0.02, r1], [x + 0.04, y(r1) + 0.02, r1], [x + 0.04, y(r0) + 0.02, r0], [0, 1, 0], white(), 0xd8dce0);
  }
  // The pavement outside, for the light that comes out through the door.
  showQuad([d0 - 2, ground + 0.012, -3], [d1 + 2, ground + 0.012, -3], [d1 + 2, ground + 0.012, 0], [d0 - 2, ground + 0.012, 0], [0, 1, 0], 1);

  // Blue LED strips: up the surround's outer edges and along its top, under the board's top edge; the light trough down the ceiling.
  const led = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => ledG.box(x0, x1, y0, y1, z0, z1, 0xffffff, white, '+z');
  led(X0 - 0.005, X0 + 0.025, 0.15, YT, -STONE - 0.025, -STONE + 0.005);
  led(X1 - 0.025, X1 + 0.005, 0.15, YT, -STONE - 0.025, -STONE + 0.005);
  led(X0, X1, YT - 0.03, YT, -STONE - 0.025, -STONE + 0.005);
  led(-bw, bw, boardTop + 0.04, boardTop + 0.07, -0.14, -0.1);
  ledG.quad([c - 0.12, CEIL - 0.005, WALL_T + 0.25], [c + 0.12, CEIL - 0.005, WALL_T + 0.25], [c + 0.12, CEIL - 0.005, HALL_LANDING], [c - 0.12, CEIL - 0.005, HALL_LANDING], [0, -1, 0], white());
  const zl = Math.min(end - 0.3, zTop);
  ledG.quad([c - 0.12, CEIL - 0.005, HALL_LANDING], [c + 0.12, CEIL - 0.005, HALL_LANDING], [c + 0.12, ceilAt(zl) - 0.005, zl], [c - 0.12, ceilAt(zl) - 0.005, zl], [0, -0.85, -0.5], white());

  // (After dark the strips' blue on the stone round them.)
  const stoneMat = new THREE.MeshLambertMaterial({ map: stoneTexture(anisotropy), vertexColors: true, emissive: 0x2a4aa8, emissiveIntensity: 0 });
  const outMat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  // Inside, lit by its own lights after dark.
  const inMat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.1 });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x3a7dff });
  const show = showMaterial();
  show.uniforms.uBall.value.set(c, stairTop + 2.2, end - 0.4);
  show.uniforms.uDoor.value.set(c, pw / 2);

  const group = new THREE.Group();
  group.name = 'dance-hall';
  const parts = [stoneG.mesh(stoneMat), outG.mesh(outMat), inG.mesh(inMat), ledG.mesh(ledMat)];
  for (const m of parts) {
    m.receiveShadow = true;
    group.add(m);
  }
  parts[0].castShadow = true;
  const lights = showG.mesh(show, true);
  lights.renderOrder = 2;
  lights.visible = false;
  group.add(lights);

  // The ways in and out (map points with heights over the ground): up the right of the passage going in, down the other side.
  const lane = 0.42;
  const way = (x: number, inward: boolean): number[][] => {
    const pts = [[x, -0.75, ground], [x, 0.4, 0], [x, HALL_LANDING - 0.1, 0], [x, HALL_LANDING + (steps - 1) * RUN + 0.1, stairTop], [c, end - 0.2, stairTop]];
    if (!inward) pts.reverse();
    return pts.map(([lx, lz, y]) => [...toMap(s, lx, lz), s.floor + y]);
  };
  const [ox, oy] = toMap(s, c, -0.75);
  const hall: HallWay = { x: ox, y: oy, up: way(c + lane, true), down: way(c - lane, false), rates: hallRates, ux: s.ux, uy: s.uy };

  let time = 0;
  return {
    group,
    way: hall,
    update(minutes: number, dt: number) {
      time += dt;
      const on = hallLights(minutes), night = NIGHT.value;
      lights.visible = on > 0;
      show.uniforms.uOn.value = on;
      show.uniforms.uTime.value = time;
      // The strips glow brighter after dark (bloom takes them); the passage's own lights lift it at night.
      ledMat.color.setRGB(0.22 + 0.5 * night, 0.5 + 0.9 * night, 1.0 + 2.2 * night);
      inMat.emissiveIntensity = 0.08 + 0.42 * night;
      stoneMat.emissiveIntensity = 0.06 * night;
    },
  };
}
