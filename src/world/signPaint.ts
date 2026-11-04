import type { SignLook } from './types';

// Painting the shop signboards after the 店面规范 (scripts/lib/shopfronts.mjs, docs/shopfront-standard.html),
// on a canvas on the page or an OffscreenCanvas in the sign painter's worker (signWorker.ts, ISSUES F18):
// nothing here touches three.js or the page.

/** A 2D context on the page or off it. */
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A cell's boards laid out on an atlas `width` × `height`, each `rowH` tall, for paintBoards or the worker. */
export interface BoardJob {
  id: number;
  width: number;
  height: number;
  rowH: number;
  boards: { look: SignLook; text: string; w: number; x: number; y: number }[];
}

/**
 * Paints a job's boards, each clipped to its own place on the atlas; and, in the atlas's lower half, each coloured
 * board's letters alone on nothing (ISSUES B102): signs.ts hangs those on a quad two centimetres in front of the
 * board, so the lettering stands off it in earnest (发光字 on their standoffs), with the board's own letters and their
 * drop shadow behind.
 */
export function paintBoards(g: Ctx, job: BoardJob): void {
  for (const b of job.boards) {
    g.save();
    g.translate(b.x, b.y);
    g.beginPath();
    g.rect(0, 0, b.w, job.rowH);
    g.clip();
    drawBoard(g, b.w, job.rowH, b.look, b.text);
    g.restore();
    if (!boardColor(b.look) || b.look.lay === 'vertical' || b.look.roof) continue;
    g.save();
    g.translate(b.x, b.y + job.height / 2);
    g.beginPath();
    g.rect(0, 0, b.w, job.rowH);
    g.clip();
    lettersOnly = true;
    try { drawBoard(g, b.w, job.rowH, b.look, b.text); } finally { lettersOnly = false; }
    g.restore();
  }
}

/** While set, drawBoard paints the letters alone: no board, frame, band, neon or drop shadow. */
let lettersOnly = false;

const FONTS: Record<string, string> = {
  hei: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  song: '"Songti SC", "STSong", "SimSun", "Noto Serif SC", serif',
  kai: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", serif',
  brush: '"Xingkai SC", "STXingkai", "Hannotate SC", "Kaiti SC", "STKaiti", "KaiTi", serif',
  round: '"Yuanti SC", "STYuanti", "Hiragino Maru Gothic ProN", "PingFang SC", sans-serif',
  latin: '"Helvetica Neue", Helvetica, Arial, "PingFang SC", sans-serif',
  serif: 'Didot, "Bodoni 72", "Times New Roman", "Songti SC", serif',
};

/** The plain looks 0-9, for data built before signLooks (mirrors LEGACY_LOOKS in scripts/lib/shopAssign.mjs). */
export const LEGACY: SignLook[] = [
  { bg: 'lacquer', ink: 'gold', font: 'kai' },
  { bg: 'wood', ink: '#3a2110', font: 'song' },
  { bg: '#b3211d', ink: '#ffe7a3', font: 'hei' },
  { bg: '#f7f5ef', ink: '#c1262c', font: 'hei' },
  { bg: '#1d4f9b', ink: '#ffffff', font: 'hei' },
  { bg: '#1b7a45', ink: '#ffffff', font: 'hei' },
  { bg: '#25282c', ink: '#f4f1ea', font: 'hei' },
  { bg: '#f1c232', ink: '#1c1c1c', font: 'hei' },
  { bg: 'none', ink: 'steel', font: 'hei' },
  { bg: 'none', ink: '#d42a2c', font: 'hei' },
];

const CJK = /[⺀-鿿＀-￯]/;

/** A board's flat colour, for the far quads; null for letters straight on the wall. */
export function boardColor(look: SignLook): string | null {
  if (look.bg === 'none') return null;
  if (look.bg === 'lacquer') return '#1a1511';
  if (look.bg === 'wood') return '#bb8d57';
  return look.bg;
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

function inkStyle(g: Ctx, ink: string, y0: number, y1: number): string | CanvasGradient {
  if (ink === 'gold' || ink === 'steel') {
    const grad = g.createLinearGradient(0, y0, 0, y1);
    if (ink === 'gold') {
      grad.addColorStop(0, '#f6df98');
      grad.addColorStop(1, '#b8892f');
    } else {
      grad.addColorStop(0, '#f4f6f8');
      grad.addColorStop(0.55, '#c3c9cf');
      grad.addColorStop(1, '#8d959d');
    }
    return grad;
  }
  return ink;
}

/**
 * One line of letters centred at (x, y), `size` px high, no wider than maxW: condensed (down to 60%)
 * then shrunk when too long; a short Chinese name spread out across the room, as signwriters do.
 */
/** The letters' drop shadow on a coloured board (px; 0 = none): set by drawBoard, 发光字 standing off the board (ISSUES B102). */
let embossPx = 0;
function line(g: Ctx, str: string, x: number, y: number, size: number, font: string, weight: string, maxW: number, edge: string | null): void {
  g.font = `${weight} ${size}px ${font}`;
  const natural = g.measureText(str).width;
  const write = (s: string, px: number, py: number) => {
    if (edge) g.strokeText(s, px, py);
    if (embossPx > 0) {
      // The shadow the raised letters throw down and to the right on the board, then the letters over it.
      const ink = g.fillStyle;
      g.fillStyle = 'rgba(0,0,0,0.36)';
      g.fillText(s, px + embossPx, py + embossPx * 1.25);
      g.fillStyle = ink;
    }
    g.fillText(s, px, py);
  };
  const chars = [...str];
  if (chars.length > 1 && chars.length <= 6 && chars.every((c) => CJK.test(c)) && natural < maxW * 0.6) {
    const span = Math.min(maxW * 0.8, natural * 1.5);
    const step = span / chars.length;
    chars.forEach((c, i) => write(c, x - span / 2 + step * (i + 0.5), y));
    return;
  }
  let squeeze = Math.min(1, maxW / natural);
  if (squeeze < 0.6) {
    size *= squeeze / 0.6;
    squeeze = 0.6;
    g.font = `${weight} ${size}px ${font}`;
  }
  g.save();
  g.translate(x, y);
  g.scale(squeeze, 1);
  write(str, 0, 0);
  g.restore();
}

export function logo(g: Ctx, l: NonNullable<SignLook['logo']>, cx: number, cy: number, s: number, boardFill: string | null): void {
  const [shape, fill, ink, glyph] = l;
  const lw = Math.max(1, s * 0.09);
  // A logo the colour of its board gets an outline in its ink.
  const outline = fill === boardFill;
  const finish = () => {
    g.fillStyle = fill;
    g.fill();
    if (outline) {
      g.strokeStyle = ink;
      g.lineWidth = lw;
      g.stroke();
    }
  };
  const rrect = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  switch (shape) {
    case 'ring':
      g.beginPath();
      g.arc(cx, cy, s, 0, Math.PI * 2);
      finish();
      g.beginPath();
      g.arc(cx, cy, s * 0.8, 0, Math.PI * 2);
      g.strokeStyle = ink;
      g.lineWidth = lw;
      g.stroke();
      break;
    case 'square': rrect(cx - s, cy - s, 2 * s, 2 * s, s * 0.12); finish(); break;
    case 'round': rrect(cx - s * 1.15, cy - s * 0.9, 2.3 * s, 1.8 * s, s * 0.8); finish(); break;
    case 'pill': rrect(cx - s * 1.35, cy - s * 0.75, 2.7 * s, 1.5 * s, s * 0.75); finish(); break;
    case 'diamond':
      g.beginPath();
      g.moveTo(cx, cy - s);
      g.lineTo(cx + s, cy);
      g.lineTo(cx, cy + s);
      g.lineTo(cx - s, cy);
      g.closePath();
      finish();
      break;
    case 'shield':
      g.beginPath();
      g.moveTo(cx - s, cy - s);
      g.lineTo(cx + s, cy - s);
      g.lineTo(cx + s, cy - s * 0.1);
      g.quadraticCurveTo(cx + s, cy + s * 0.65, cx, cy + s);
      g.quadraticCurveTo(cx - s, cy + s * 0.65, cx - s, cy - s * 0.1);
      g.closePath();
      finish();
      break;
    case 'cross':
      rrect(cx - s, cy - s, 2 * s, 2 * s, s * 0.18);
      finish();
      g.fillStyle = ink;
      g.fillRect(cx - s * 0.25, cy - s * 0.72, s * 0.5, s * 1.44);
      g.fillRect(cx - s * 0.72, cy - s * 0.25, s * 1.44, s * 0.5);
      break;
    case 'clam': {
      // An open clam hinged on the left, a pearl inside (醉蛤酒吧).
      const hx = cx - s, hy = cy + s * 0.15, rx = cx + s, ry = cy + s * 0.15, tx = cx + s * 0.7, ty = cy - s * 0.85;
      const shell = (c1x: number, c1y: number, ex: number, ey: number, c2x: number, c2y: number) => {
        g.beginPath();
        g.moveTo(hx, hy);
        g.quadraticCurveTo(c1x, c1y, ex, ey);
        g.quadraticCurveTo(c2x, c2y, hx, hy);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = lw;
        g.lineJoin = 'round';
        g.stroke();
        // Ribs fan out from the hinge to just short of the rim.
        g.globalAlpha = 0.7;
        g.lineWidth = lw * 0.65;
        for (const t of [0.35, 0.55, 0.75]) {
          const q = (a: number, b: number, c: number) => (1 - t) * (1 - t) * a + 2 * t * (1 - t) * b + t * t * c;
          const px = q(hx, c1x, ex), py = q(hy, c1y, ey);
          g.beginPath();
          g.moveTo(hx, hy);
          g.lineTo(hx + (px - hx) * 0.88, hy + (py - hy) * 0.88);
          g.stroke();
        }
        g.globalAlpha = 1;
      };
      shell(cx, cy + s * 1.3, rx, ry, cx, cy + s * 0.02);
      shell(cx - s * 0.5, cy - s * 1.05, tx, ty, cx + s * 0.25, cy + s * 0.05);
      g.beginPath();
      g.arc(cx + s * 0.12, cy + s * 0.02, s * 0.22, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = lw * 0.65;
      g.stroke();
      return;
    }
    default:
      g.beginPath();
      g.arc(cx, cy, s, 0, Math.PI * 2);
      finish();
  }
  if (glyph) {
    const n = [...glyph].length, cjk = CJK.test(glyph);
    const size = s * (n === 1 ? (cjk ? 1.15 : 1.3) : n === 2 ? (cjk ? 0.78 : 0.95) : 0.62);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${size}px ${FONTS.hei}`;
    g.fillText(glyph, cx, cy + (shape === 'shield' ? -s * 0.1 : 0) + size * 0.04);
  }
}

/**
 * A board whose lettering runs down it (a lightbox's, a cloth banner's): drawn lying along the
 * atlas row, `w` px from its top to its foot, each character turned a quarter so it stands
 * upright when the board's texture is turned back (Signs.build).
 */
function drawVertical(g: Ctx, w: number, h: number, look: SignLook, text: string): void {
  g.fillStyle = boardColor(look) ?? '#d7141f';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = Math.max(1, h * 0.04);
  g.strokeRect(0, 0, w, h);
  const chars = [...text], step = w / Math.max(chars.length, 2.2);
  const size = Math.min(h * 0.78, step * 0.86), start = (w - step * chars.length) / 2;
  g.fillStyle = inkStyle(g, look.ink, 0, h) as string;
  g.font = `700 ${size}px ${FONTS[look.font ?? 'hei'] ?? FONTS.hei}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  chars.forEach((c, i) => {
    g.save();
    g.translate(start + step * (i + 0.5), h / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(c, 0, size * 0.04);
    g.restore();
  });
}

/**
 * 精气旺座舞厅's board after the user's photo (ISSUES B121): khaki, a raised rim round a sunk panel, the name in yellow
 * gold edged dark red, all but 舞, a big red brush stroke standing taller than the rest.
 */
function drawDance(g: Ctx, w: number, h: number, text: string): void {
  if (!lettersOnly) {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#d3b678');
    grad.addColorStop(1, '#bb9a5a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // The rim: lit along its top and left, shaded along its foot and right; the panel inside a shade darker.
    const r = h * 0.09;
    g.fillStyle = '#c4a463';
    g.fillRect(r, r, w - 2 * r, h - 2 * r);
    g.fillStyle = 'rgba(255,240,200,0.45)';
    g.fillRect(0, 0, w, h * 0.025);
    g.fillRect(r, h - r, w - 2 * r, h * 0.02);
    g.fillStyle = 'rgba(70,45,10,0.35)';
    g.fillRect(r, r, w - 2 * r, h * 0.02);
    g.fillRect(0, h - h * 0.025, w, h * 0.025);
    // Weathering: rain streaks down from the top, a grimy foot.
    for (let i = 0; i < 26; i++) {
      const x = (((i * 7919) % 997) / 997) * w, len = h * (0.15 + (((i * 31) % 17) / 17) * 0.5);
      g.fillStyle = `rgba(80,60,30,${0.04 + ((i * 13) % 7) * 0.012})`;
      g.fillRect(x, 0, Math.max(1, h * 0.012), len);
    }
    const foot = g.createLinearGradient(0, h * 0.8, 0, h);
    foot.addColorStop(0, 'rgba(60,45,20,0)');
    foot.addColorStop(1, 'rgba(60,45,20,0.18)');
    g.fillStyle = foot;
    g.fillRect(0, h * 0.8, w, h * 0.2);
  }
  const chars = [...text], step = (w - h * 0.5) / chars.length, x0 = h * 0.25, size = Math.min(h * 0.6, step * 0.92);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  chars.forEach((c, i) => {
    const x = x0 + step * (i + 0.5), big = c === '舞';
    const sz = big ? Math.min(h * 0.98, step * 1.35) : size, y = h * 0.5 + (big ? 0 : h * 0.03);
    g.font = big ? `700 ${sz}px ${FONTS.brush}` : `900 ${sz}px ${FONTS.kai}`;
    if (!lettersOnly) {
      g.fillStyle = 'rgba(40,10,0,0.4)';
      g.fillText(c, x + h * 0.03, y + h * 0.035);
    }
    g.strokeStyle = big ? '#5a0a06' : '#8c1d12';
    g.lineWidth = sz * (big ? 0.07 : 0.11);
    g.strokeText(c, x, y);
    if (big) g.fillStyle = '#d8161d';
    else {
      const ink = g.createLinearGradient(0, y - sz / 2, 0, y + sz / 2);
      ink.addColorStop(0, '#fff07a');
      ink.addColorStop(0.55, '#f4cf2c');
      ink.addColorStop(1, '#d99a14');
      g.fillStyle = ink;
    }
    g.fillText(c, x, y);
  });
}

/** Draws one board, w x h px, as the shopfront standard's elevations draw it. */
export function drawBoard(g: Ctx, w: number, h: number, look: SignLook, text: string): void {
  embossPx = 0;
  if (look.lay === 'vertical') {
    drawVertical(g, w, h, look, text);
    return;
  }
  if (look.lay === 'dance') {
    drawDance(g, w, h, text);
    return;
  }
  const flat = boardColor(look);
  // On a coloured board the letters stand off it (发光字): a drop shadow under them, about 3% of the board's height.
  embossPx = flat && !look.roof && !lettersOnly ? Math.max(1.5, h * 0.032) : 0;
  if (lettersOnly) {
    // (The standoff layer: nothing but the letters, laid out exactly as on the board.)
  } else if (look.bg === 'wood') {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#d2a56c');
    grad.addColorStop(1, '#a87a45');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(80,45,15,0.2)';
    g.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      g.beginPath();
      g.moveTo(0, (h / 6) * i);
      g.bezierCurveTo(w / 3, (h / 6) * i - 2, (w * 2) / 3, (h / 6) * i + 3, w, (h / 6) * i);
      g.stroke();
    }
  } else if (flat) {
    g.fillStyle = flat;
    g.fillRect(0, 0, w, h);
  }
  if (lettersOnly) {
    // (No frame, band or neon on the standoff layer.)
  } else if (look.bg === 'wood' || look.bg === 'lacquer') {
    g.strokeStyle = look.bg === 'wood' ? '#6b4424' : '#b8923e';
    g.lineWidth = Math.max(1.5, h * 0.04);
    g.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
  } else if (flat) {
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = Math.max(1, h * 0.03);
    g.strokeRect(0, 0, w, h);
  }
  // A chain's brand stripes along the board's foot; the lettering keeps to the rest.
  if (look.band?.length) {
    const sh = Math.min(0.08, 0.24 / look.band.length) * h;
    if (!lettersOnly) look.band.forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(0, h - sh * (look.band!.length - i), w, sh);
    });
    h -= sh * look.band.length;
  }
  // Neon round the board (bars, KTV, the dance hall).
  if (look.props?.includes('neon') && !lettersOnly) {
    g.save();
    const c = look.ink[0] === '#' ? look.ink : '#ffd76a';
    g.shadowColor = c;
    g.shadowBlur = h * 0.2;
    g.strokeStyle = c;
    g.lineWidth = Math.max(2, h * 0.045);
    g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
    g.restore();
  }

  const font = FONTS[look.font ?? 'hei'] ?? FONTS.hei;
  const weight = look.font === 'song' ? '900' : '700';
  const ink = inkStyle(g, look.ink, h * 0.15, h * 0.85);
  const ink2 = look.ink2 ? inkStyle(g, look.ink2, h * 0.6, h) : ink;
  // Letters straight on the wall get an edge, so they read on any facade; not the rooftop names, solid letters
  // against the sky (ISSUES B101).
  let edge: string | null = null;
  if (!flat && !look.roof) {
    edge = look.ink === 'steel' ? '#2f3438' : look.ink[0] === '#' && luminance(look.ink) < 0.55 ? '#fbefe0' : '#2f3438';
    g.strokeStyle = edge;
    g.lineWidth = Math.max(2, h * 0.07);
    g.lineJoin = 'round';
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const restoreEdge = () => {
    if (!edge) return;
    g.strokeStyle = edge;
    g.lineWidth = Math.max(2, h * 0.07);
  };
  const cx = w / 2, cy = h / 2;
  const nudge = h * 0.03;

  if (look.lay === 'logo' && look.logo) {
    if (!lettersOnly) logo(g, look.logo, cx, cy, h * 0.36, flat);
    return;
  }
  if (look.lay === 'circles') {
    const chars = [...text], r = h * 0.34, step = Math.min(r * 2.5, (w - h * 0.35) / chars.length), x0 = cx - (step * (chars.length - 1)) / 2;
    chars.forEach((c, i) => {
      if (!lettersOnly) {
        g.beginPath();
        g.arc(x0 + i * step, cy, r, 0, Math.PI * 2);
        g.fillStyle = '#f4f1ea';
        g.fill();
      }
      g.fillStyle = ink;
      line(g, c, x0 + i * step, cy + nudge, r * 1.15, font, weight, r * 2, null);
    });
    return;
  }
  let left = h * 0.24;
  const right = w - h * 0.24;
  if (look.logo && look.lay !== 'center') {
    const wide = look.logo[0] === 'round' || look.logo[0] === 'pill';
    const s = h * (look.logo[0] === 'clam' ? 0.44 : 0.34);
    if (!lettersOnly) logo(g, look.logo, left + s + (wide ? s * 0.35 : 0), cy, s, flat);
    left += s * 2 + (wide ? s * 0.7 : 0) + h * 0.19;
    restoreEdge();
  }
  const tx = (left + right) / 2, tw = right - left;
  g.fillStyle = ink;
  if (look.lay === 'latin' && look.en) {
    line(g, look.en, tx, h * 0.4, h * 0.44, look.font === 'serif' ? FONTS.serif : FONTS.latin, '700', tw, edge);
    g.fillStyle = ink2;
    line(g, text, tx, h * 0.8, h * 0.2, FONTS.hei, '600', tw, edge);
    return;
  }
  if (look.lay === 'center' && look.logo) {
    // The logo between the halves (沙县 ⊙ 小吃); a longer name keeps its last two characters on the right.
    const chars = [...text], half = chars.length >= 4 ? chars.length - 2 : Math.ceil(chars.length / 2), s = h * 0.34, size = h * 0.5, room = w / 2 - s - h * 0.45;
    if (!lettersOnly) logo(g, look.logo, cx, cy, s, flat);
    restoreEdge();
    g.fillStyle = ink;
    line(g, chars.slice(0, half).join(''), cx - s - h * 0.19 - Math.min(room, size * half * 0.75), cy + nudge, size, font, weight, room, edge);
    line(g, chars.slice(half).join(''), cx + s + h * 0.19 + Math.min(room, size * (chars.length - half) * 0.75), cy + nudge, size, font, weight, room, edge);
    return;
  }
  const second = look.sub ?? look.en;
  if (second) {
    line(g, text, tx, h * 0.4, h * 0.42, font, weight, tw, edge);
    g.fillStyle = ink2;
    line(g, second, tx, h * 0.8, h * 0.19, look.sub ? FONTS.hei : FONTS.latin, '600', tw * 0.9, edge);
  } else line(g, text, tx, cy + nudge, h * 0.58, font, weight, tw, edge);
}
