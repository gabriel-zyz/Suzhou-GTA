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
/** Cells of each kind, row after row: blue, green, big, police, emergency, then the painted words (two rows). */
export const PLATE_COUNT = { blue: 48, green: 32, big: 8, police: 8, emergency: 8 } as const;
const SIGN_ROWS = 4;
const ROWS = (PLATE_COUNT.blue + PLATE_COUNT.green + PLATE_COUNT.big + PLATE_COUNT.police + PLATE_COUNT.emergency) / COLS + SIGN_ROWS;

/**
 * The painted words, in the last rows: the text, its colours, and how wide it is for its height on
 * the vehicle (at most 16). `glow`: lit (a taxi's LED advert). The duty vehicles' words after
 * docs/art-style.html (B62, V21): 公安 / POLICE / 110 in navy on a police car's white; an ambulance's
 * as on Suzhou's 120 vans (V23): 苏州市急救中心 in blue down the sides, 江苏 120急救 in red over the
 * windscreen, AMBULANCE on the bonnet, the blue star of life; 消防救援 119 on a fire engine's white band,
 * 道路保洁 and 环卫 on the sanitation vehicles; a learner's 实习 sign; a taxi's roof advert.
 */
export const SIGNS = {
  robo: { text: '自动驾驶测试', color: '#2f63a8', back: '#f4f4f2', aspect: 6.5 },
  tour: { text: '观光车', color: '#3a1d55', back: '#f2c230', aspect: 3.2 },
  express: { text: '快递', color: '#2f6d4f', back: '#ebebe8', aspect: 2.0 },
  delivery: { text: '城市配送', color: '#7a3d12', back: '#f4c22c', aspect: 3.6 },
  green: { text: '新能源 · 古城通行', color: '#3b4a8a', back: '#f4c22c', aspect: 8.5 },
  taxiAd: { text: '平江路 · 来白相', color: '#ff6a3c', back: '#0b0c0e', aspect: 3.4, glow: true },
  learner: { text: '实习', color: '#151515', back: '#f2cf1d', aspect: 2.2 },
  police: { text: '公安', color: '#1c2f6e', back: '#f6f7f5', aspect: 2.0 },
  policeEn: { text: 'POLICE', color: '#1c2f6e', back: '#f6f7f5', aspect: 3.4 },
  police110: { text: '110', color: '#1c2f6e', back: '#f6f7f5', aspect: 1.8 },
  ambulance: { text: '苏州市急救中心', color: '#2350a8', back: '#f6f6f4', aspect: 6.5 },
  ambulance120: { text: '江苏 120急救', color: '#c8161d', back: '#f6f6f4', aspect: 5.2 },
  fire: { text: '消防救援  119', color: '#c8161d', back: '#f4f4f2', aspect: 6.0 },
  sweep: { text: '道路保洁', color: '#2f7a46', back: '#f4f4f2', aspect: 4.0 },
  sanitation: { text: '环卫', color: '#2f7a46', back: '#f4f4f2', aspect: 2.0 },
  star: { text: '✱', color: '#1f5fbf', back: '#f6f6f4', aspect: 1.0 },
  taxiLed: { text: '空车', color: '#38e070', back: '#0b0c0e', aspect: 2.0, glow: true },
  taxiBox: { text: '出租', color: '#f4f6f8', back: '#2459b8', aspect: 2.0, glow: true },
  taxiDoor: { text: 'TAXI 苏州出租', color: '#2f8a4a', back: '#ecebe8', aspect: 5.0 },
  taxiEvDoor: { text: '苏州出租车', color: '#2b3a55', back: '#f2f2ef', aspect: 4.2 },
  badge: { text: '⛉', color: '#1c2f6e', back: '#f6f7f5', aspect: 0.8 },
  policeNo: { text: '3577', color: '#1c2f6e', back: '#f6f7f5', aspect: 2.2 },
  fireDoor: { text: '消防救援', color: '#f4f4f2', back: '#c3141b', aspect: 3.6 },
  rescue: { text: '救 RESCUE 援', color: '#f4f4f2', back: '#c3141b', aspect: 5.5 },
  ambulanceEn: { text: 'AMBULANCE', color: '#2350a8', back: '#f6f6f4', aspect: 4.4 },
  // (A delivery box's label, ISSUES V49: the plain word, no company's name.)
  takeout: { text: '外卖', color: '#1c1d20', back: '#f1f2ee', aspect: 2.0 },
} as const;
export type Sign = keyof typeof SIGNS;
const SIGN_ORDER = Object.keys(SIGNS) as Sign[];

/** Kinds of plate as a vertex's b: blue 0, green 1, big 2, a painted word 3 (+ which), police 4 (white, a red 警), emergency 5 (white, a red 应急). */
export const PLATE_STYLE = { blue: 0, green: 1, big: 2, sign: 3, police: 4, emergency: 5 } as const;
export const plateCode = (style: number, sub = 0): number => (style * 16 + sub) / 64;
/** A painted word's code: the first sixteen are kind 3, the next sixteen kind 6. */
export const signCode = (sign: Sign): number => { const i = SIGN_ORDER.indexOf(sign); return i < 16 ? plateCode(PLATE_STYLE.sign, i) : plateCode(6, i - 16); };
/** The same as the shader decodes it (floor(b × 64 + 0.5)). */
export const signNumber = (sign: Sign): number => Math.round(signCode(sign) * 64);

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
function letter(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, red = ''): void {
  const [head, tail] = text.split('·');
  const chars = [...head, ...tail, ...red];
  const redFrom = chars.length - [...red].length;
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
    g.font = `${i === 0 || i >= redFrom ? 600 : 700} ${i === 0 || i >= redFrom ? 30 : 33}px ${SANS}`;
    if (i >= redFrom) g.fillStyle = '#c8161d';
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
  } else if (style === PLATE_STYLE.big) {
    g.fillStyle = '#e8c12c';
    g.fillRect(x, y, CELL_W * 0.27, CELL_H);
    g.fillStyle = '#4fae6c';
    g.fillRect(x + CELL_W * 0.27, y, CELL_W * 0.73, CELL_H);
  } else {
    g.fillStyle = '#f4f5f2';
    g.fillRect(x, y, CELL_W, CELL_H);
  }
  const ink = style === PLATE_STYLE.blue ? '#f2f5f8' : '#151515';
  g.strokeStyle = ink;
  g.lineWidth = 1.6;
  g.strokeRect(x + 3.5, y + 3.5, CELL_W - 7, CELL_H - 7);
  letter(g, text, x, y, ink, style === PLATE_STYLE.police ? '警' : style === PLATE_STYLE.emergency ? '应急' : '');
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
  if (s.text === '⛉') {
    // A police shield, simplified: navy with a gold star and a white rim.
    g.save();
    g.translate(x + CELL_W / 2, y + CELL_H / 2);
    g.scale(CELL_W / CELL_H / s.aspect, 1);
    g.fillStyle = '#f2f2f0';
    g.beginPath(); g.moveTo(-17, -21); g.lineTo(17, -21); g.lineTo(17, 4); g.quadraticCurveTo(0, 22, 0, 23); g.quadraticCurveTo(0, 22, -17, 4); g.closePath(); g.fill();
    g.fillStyle = s.color;
    g.beginPath(); g.moveTo(-14, -18); g.lineTo(14, -18); g.lineTo(14, 3); g.quadraticCurveTo(0, 18, 0, 19); g.quadraticCurveTo(0, 18, -14, 3); g.closePath(); g.fill();
    g.fillStyle = '#e2b334';
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 4 : 9; g.lineTo(Math.cos(a) * r, -3 + Math.sin(a) * r); }
    g.fill();
    g.restore();
    return;
  }
  if (s.text === '✱') {
    // The star of life: six blue arms, a white staff and snake up the middle.
    g.save();
    g.translate(x + CELL_W / 2, y + CELL_H / 2);
    g.scale(CELL_W / CELL_H, 1);
    g.fillStyle = s.color;
    for (let k = 0; k < 3; k++) { g.save(); g.rotate((k * Math.PI) / 3); g.fillRect(-4.5, -21, 9, 42); g.restore(); }
    g.fillStyle = '#ffffff';
    g.fillRect(-1, -15, 2, 30);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.2;
    g.beginPath();
    for (let t = 0; t <= 1; t += 0.05) g.lineTo(Math.sin(t * 9) * 3, -13 + t * 26);
    g.stroke();
    g.restore();
    return;
  }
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
    [numbers(PLATE_COUNT.police, 4, 53), PLATE_STYLE.police],
    [numbers(PLATE_COUNT.emergency, 4, 67), PLATE_STYLE.emergency],
  ];
  let cell = 0;
  for (const [texts, style] of lists) {
    for (const t of texts) {
      plateCell(g, (cell % COLS) * CELL_W, Math.floor(cell / COLS) * CELL_H, t, style);
      cell++;
    }
  }
  SIGN_ORDER.forEach((k, i) => signCell(g, (i % COLS) * CELL_W, (ROWS - SIGN_ROWS + Math.floor(i / COLS)) * CELL_H, SIGNS[k]));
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
    else if (style < 3.5) cell = ${(ROWS - SIGN_ROWS) * COLS}.0 + sub;
    else if (style > 5.5) cell = ${(ROWS - SIGN_ROWS) * COLS + 16}.0 + sub;
    else if (style < 4.5) cell = ${PLATE_COUNT.blue + PLATE_COUNT.green + PLATE_COUNT.big}.0 + mod(number, ${PLATE_COUNT.police}.0);
    else cell = ${PLATE_COUNT.blue + PLATE_COUNT.green + PLATE_COUNT.big + PLATE_COUNT.police}.0 + mod(number, ${PLATE_COUNT.emergency}.0);
    float col = mod(cell, ${COLS}.0), row = floor(cell / ${COLS}.0);
    uv = clamp(uv, vec2(0.015, 0.03), vec2(0.985, 0.97));
    return vec2((col + uv.x) / ${COLS}.0, 1.0 - (row + 1.0 - uv.y) / ${ROWS}.0);
  }
`;

/** The sign codes (as the shader decodes them: floor(b × 64 + 0.5)) of the words that glow. */
export const GLOW_SIGNS = SIGN_ORDER.filter((k) => 'glow' in SIGNS[k]).map((k) => signNumber(k));

/** A plate number for a parked car, from its place in the batch (the shader works out the same). */
export const batchPlate = (index: number): number => (index * 37 + 11) % 251;
