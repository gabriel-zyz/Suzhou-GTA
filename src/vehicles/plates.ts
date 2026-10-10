import * as THREE from 'three';

// Number plates with their lettering, and the few words painted on vehicles (ISSUES V11), in one
// atlas the vehicle material samples (vehicleMaterial). Suzhou's plates are 苏E and 苏U; the numbers
// are all letters (the user's call, 10-06: no real plate is all letters, so none is anyone's), as
// docs/art-style.html draws them: blue with white letters, the new-energy cars' green (white
// fading to green, black letters, a D before five letters), the big new-energy vehicles' yellow and
// green (the buses).
//
// A plate's vertices carry where they are on the plate in their colour (r, g) and which kind of
// plate it is in b (PLATE_CODE): the shader looks the cell up from that and the vehicle's plate
// number (Lamps w, or for a parked car its place in the batch).

const COLS = 8;
const CELL_W = 168;
const CELL_H = 48;
/** Cells of each kind, row after row: blue, green, big, then the painted words. */
export const PLATE_COUNT = { blue: 48, green: 32, big: 8 } as const;
const ROWS = (PLATE_COUNT.blue + PLATE_COUNT.green + PLATE_COUNT.big) / COLS + 1;

/** The painted words, in the last row: the text, its colours, and how wide it is for its height on the vehicle. */
export const SIGNS = {
  robo: { text: '自动驾驶测试', color: '#2f63a8', back: '#f4f4f2', aspect: 6.5 },
  tour: { text: '观光车', color: '#3a1d55', back: '#f2c230', aspect: 3.2 },
  express: { text: '快递', color: '#2f6d4f', back: '#ebebe8', aspect: 2.0 },
  delivery: { text: '城市配送', color: '#7a3d12', back: '#f4c22c', aspect: 3.6 },
  green: { text: '新能源 · 古城通行', color: '#3b4a8a', back: '#f4c22c', aspect: 8.5 },
} as const;
export type Sign = keyof typeof SIGNS;
const SIGN_ORDER = Object.keys(SIGNS) as Sign[];

/** Kinds of plate as a vertex's b: blue 0, green 1, big 2, a painted word 3 (+ which). */
export const PLATE_STYLE = { blue: 0, green: 1, big: 2, sign: 3 } as const;
export const plateCode = (style: number, sub = 0): number => (style * 16 + sub) / 64;
export const signCode = (sign: Sign): number => plateCode(PLATE_STYLE.sign, SIGN_ORDER.indexOf(sign));

/** Letters on Chinese plates: no I or O (they read as 1 and 0). */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Plate numbers, the same every time. */
function numbers(n: number, len: number, seed: number, first = ''): string[] {
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const out: string[] = [];
  while (out.length < n) {
    const city = rnd() < 0.55 ? 'E' : 'U';
    let tail = first;
    while (tail.length < len) tail += LETTERS[Math.floor(rnd() * LETTERS.length)];
    out.push(`苏${city}·${tail}`);
  }
  return out;
}

const SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

/** A plate's lettering in the cell at (x, y): each character in its own slot, narrow and tall as on the real ones. */
function letter(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  const [head, tail] = text.split('·');
  const chars = [...head, ...tail];
  const slots = chars.length + 0.35;
  const pad = 9, w = (CELL_W - pad * 2) / slots;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let cx = x + pad + w / 2;
  chars.forEach((c, i) => {
    g.save();
    g.translate(cx, y + CELL_H / 2 + 1);
    g.scale(0.62, 1);
    g.font = `${i === 0 ? 600 : 700} ${i === 0 ? 30 : 33}px ${SANS}`;
    g.fillText(c, 0, 0);
    g.restore();
    cx += w;
    // The dot after the city letter.
    if (i === 1) {
      g.beginPath();
      g.arc(cx - w * 0.33, y + CELL_H / 2 + 1, 2.2, 0, Math.PI * 2);
      g.fill();
      cx += w * 0.35;
    }
  });
}

function plateCell(g: CanvasRenderingContext2D, x: number, y: number, text: string, style: number): void {
  if (style === PLATE_STYLE.blue) {
    g.fillStyle = '#1f4ea3';
    g.fillRect(x, y, CELL_W, CELL_H);
  } else if (style === PLATE_STYLE.green) {
    const gr = g.createLinearGradient(0, y, 0, y + CELL_H);
    gr.addColorStop(0, '#f2f7f2');
    gr.addColorStop(1, '#58b977');
    g.fillStyle = gr;
    g.fillRect(x, y, CELL_W, CELL_H);
  } else {
    g.fillStyle = '#e8c12c';
    g.fillRect(x, y, CELL_W * 0.27, CELL_H);
    g.fillStyle = '#4fae6c';
    g.fillRect(x + CELL_W * 0.27, y, CELL_W * 0.73, CELL_H);
  }
  const ink = style === PLATE_STYLE.blue ? '#f2f5f8' : '#151515';
  g.strokeStyle = ink;
  g.lineWidth = 1.6;
  g.strokeRect(x + 3.5, y + 3.5, CELL_W - 7, CELL_H - 7);
  letter(g, text, x, y, ink);
  // Two screw heads in the top corners, inside the border.
  g.fillStyle = 'rgba(0,0,0,0.3)';
  for (const sx of [x + 9, x + CELL_W - 9]) {
    g.beginPath();
    g.arc(sx, y + 8.5, 1.6, 0, Math.PI * 2);
    g.fill();
  }
}

/** A painted word in its cell, drawn narrow so it comes out right stretched over `aspect`. */
function signCell(g: CanvasRenderingContext2D, x: number, y: number, s: (typeof SIGNS)[Sign]): void {
  g.fillStyle = s.back;
  g.fillRect(x, y, CELL_W, CELL_H);
  g.save();
  g.translate(x + CELL_W / 2, y + CELL_H / 2 + 1);
  g.scale(CELL_W / CELL_H / s.aspect, 1);
  g.fillStyle = s.color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 34px ${SANS}`;
  const w = g.measureText(s.text).width;
  const room = (CELL_H * s.aspect) * 0.92;
  if (w > room) g.scale(room / w, room / w);
  g.fillText(s.text, 0, 0);
  g.restore();
}

let atlas: THREE.CanvasTexture | null = null;

/** The atlas, drawn once. */
export function plateAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL_W;
  canvas.height = ROWS * CELL_H;
  const g = canvas.getContext('2d')!;
  const lists: [string[], number][] = [
    [numbers(PLATE_COUNT.blue, 5, 17), PLATE_STYLE.blue],
    [numbers(PLATE_COUNT.green, 6, 29, 'D'), PLATE_STYLE.green],
    [numbers(PLATE_COUNT.big, 6, 41, 'D'), PLATE_STYLE.big],
  ];
  let cell = 0;
  for (const [texts, style] of lists) {
    for (const t of texts) {
      plateCell(g, (cell % COLS) * CELL_W, Math.floor(cell / COLS) * CELL_H, t, style);
      cell++;
    }
  }
  SIGN_ORDER.forEach((k, i) => signCell(g, i * CELL_W, (ROWS - 1) * CELL_H, SIGNS[k]));
  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  return atlas;
}

/** The atlas's layout, for the shader. */
export const PLATE_GLSL = `
  vec2 plateUv(vec2 uv, float code, float number, float choose) {
    float style = floor(code / 16.0), sub = code - style * 16.0;
    if (style < 1.5 && choose < 1.5) style = choose;
    float cell;
    if (style < 0.5) cell = mod(number, ${PLATE_COUNT.blue}.0);
    else if (style < 1.5) cell = ${PLATE_COUNT.blue}.0 + mod(number, ${PLATE_COUNT.green}.0);
    else if (style < 2.5) cell = ${PLATE_COUNT.blue + PLATE_COUNT.green}.0 + mod(number, ${PLATE_COUNT.big}.0);
    else cell = ${(ROWS - 1) * COLS}.0 + sub;
    float col = mod(cell, ${COLS}.0), row = floor(cell / ${COLS}.0);
    uv = clamp(uv, vec2(0.015, 0.03), vec2(0.985, 0.97));
    return vec2((col + uv.x) / ${COLS}.0, 1.0 - (row + 1.0 - uv.y) / ${ROWS}.0);
  }
`;

/** A plate number for a parked car, from its place in the batch (the shader works out the same). */
export const batchPlate = (index: number): number => (index * 37 + 11) % 251;
