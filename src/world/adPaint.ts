import type { SignLook } from './types';
import { drawBoard, logo } from './signs';

// The pictures on the LED screens high on the malls, the posters on their walls and the bus shelters'
// light boxes (docs/art-style.html「大屏、海报、灯箱的画面」, ISSUES B49): the user's three (the airport
// countdown that only ever goes up, Make Suzhou Great Again!, 上有天堂，下有苏州) and adverts for the
// chains in town. A chain's advert carries the same signboard as its shops in the street (drawBoard
// with the chain's look), so the names and colours match. Ported from the design doc; keep the two alike.

type Ctx = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
/** screen: the LED screens (a dot grid over the picture); poster: printed, sun-faded, folded; box: a light box. */
export type AdKind = 'screen' | 'poster' | 'box';
/** A chain's advert (n: the chain's name in town, head: the big line, sub: the small one, icon: the picture), or one of the user's (art). */
export interface Ad { n?: string; head?: string; sub?: string; icon?: string; art?: string }
interface IconColours { bg: string; acc: string; ink: string; look: SignLook; bgFill: string; steam: string }

const TAU = Math.PI * 2;
const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const SERIF = '"Songti SC", "STSong", "Noto Serif SC", "SimSun", serif';
const LATIN = '"Helvetica Neue", Helvetica, Arial, "PingFang SC", sans-serif';

function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s: string): number { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619); return h >>> 0; }
function rgbOf(hex: string): number[] { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lum(hex: string): number { const [r, g, b] = rgbOf(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
function vgrad(g: Ctx, x: number, y: number, w: number, h: number, stops: [number, string][]): void {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  for (const [t, c] of stops) gr.addColorStop(t, c);
  g.fillStyle = gr; g.fillRect(x, y, w, h);
}
function grain(g: Ctx, w: number, h: number, r: () => number, amt: number): void {
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const k = (r() - 0.5) * 2 * amt; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  g.putImageData(id, 0, 0);
}

export const AD_DAYS0 = 893621;
export const AD_SCREENS: Ad[] = [
  { art: 'airport' },
  { art: 'msga' },
  { art: 'heaven' },
  { n: '瑞星咖啡', head: '一杯下肚\n瑞星高照', sub: '照不照，看你睡没睡', icon: 'cup' },
  { n: '裤底咖啡', head: '9.9 一杯', sub: '比隔壁瑞星的便宜', icon: 'cup' },
  { n: '猩巴克咖啡', head: '一杯坐一下午', sub: '插座随便用', icon: 'cup' },
  { n: '啃得鸡', head: '疯狂星期八', sub: '一周多出来一天，专门吃鸡', icon: 'drum' },
  { n: '麦当捞', head: '24 小时营业', sub: '苏州人的深夜食堂', icon: 'burger' },
  { n: '湖底捞', head: '过生日来', sub: '服务员给你唱歌，全店一起看', icon: 'pot' },
  { n: '蜜雪冰橙', head: '柠檬水 4 块', sub: '苏州最便宜的避暑胜地', icon: 'lemon' },
  { n: '梨子旗舰店', head: '新机发布', sub: '跟去年差不多，就是贵一点', icon: 'phone' },
  { n: '周大富珠宝', head: '金价又涨了', sub: '早买早心疼', icon: 'ring' },
  { n: '连家地产', head: '古城学区房', sub: '一平米够买一辆小电驴，再加一辆', icon: 'house' },
];
export const AD_POSTERS: Ad[] = [
  { n: '八匹狼', head: '比隔壁多一匹', icon: 'wolves' },
  { n: '362°', head: '比别人多一度', icon: 'angle' },
  { n: '四只松鼠', head: '多一只，多一份', icon: 'squirrels' },
  { n: '86度C', head: '再热一度，刚刚好', icon: 'thermo' },
  { n: '8-12便利店', head: '营业时间 8 点到 12 点', sub: '哪个 12 点自己猜', icon: 'clock' },
];
export const AD_BOXES: Ad[] = [
  { n: '一家门便利店', head: '关东煮第二串半价', sub: '第三串请自觉', icon: 'oden' },
  { n: '小鸟驿站', head: '您的快递已到', sub: '取件码 3-2-8817，请排队', icon: 'parcel' },
  { n: '迅丰速运', head: '迅速送达', sub: '（以实际到达时间为准）', icon: 'snail' },
  { n: '老百姓大药铺', head: '本铺只卖药', sub: '不卖后悔药', icon: 'pill' },
  { n: '宝屿眼镜', head: '看清楚苏州', sub: '从配一副眼镜开始', icon: 'glasses' },
  { n: '米香村', head: '鲜肉月饼', sub: '排队 40 分钟，咬一口就值了', icon: 'mooncake' },
  { n: '黄天圆糕团', head: '青团上市', sub: '绿得刚刚好', icon: 'qingtuan' },
  { n: '哈根大师', head: '一个球的价钱', sub: '够吃一碗头汤面', icon: 'scoop' },
  { n: '找钱银行', head: '缺钱？', sub: '来找钱', icon: 'coins' },
  { n: '7日酒店', head: '住满 7 日', sub: '送第 8 日', icon: 'bed' },
];
export const AD_ART_LABEL: Record<string, string> = { airport: '苏州机场快要来啦！倒计时 893621 天（只往上加）', msga: 'Make Suzhou Great Again!', heaven: '上有天堂，下有苏州' };
const AD_OUT = '#2a211a';

const adBg = (d: SignLook) => (d.bg?.[0] === '#' ? d.bg : d.bg === 'lacquer' ? '#1a1511' : d.bg === 'wood' ? '#a87a45' : '#efe9dc');
/** t > 0 往白里调，t < 0 往黑里调。 */
const adMix = (hex: string, t: number) => `rgb(${rgbOf(hex).map((v) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)))})`;
function adText(g: Ctx, str: string, x: number, y: number, maxW: number, size: number, { font = FONT, weight = '800', color = '#fff' as string | CanvasGradient, align = 'left' as CanvasTextAlign, edge = '' } = {}): void {
  g.font = `${weight} ${size}px ${font}`;
  const w = g.measureText(str).width;
  if (w > maxW) { size *= maxW / w; g.font = `${weight} ${size}px ${font}`; }
  g.textAlign = align; g.textBaseline = 'middle';
  if (edge) { g.strokeStyle = edge; g.lineWidth = size * 0.14; g.lineJoin = 'round'; g.strokeText(str, x, y); }
  g.fillStyle = color; g.fillText(str, x, y);
}
function adCirc(g: Ctx, x: number, y: number, rad: number, c: Paint): void { g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fillStyle = c; g.fill(); }
function adRect(g: Ctx, x: number, y: number, w: number, h: number, rad: number, c: Paint): void { g.beginPath(); g.roundRect(x, y, w, h, rad); g.fillStyle = c; g.fill(); }
function adLine(g: Ctx, c: Paint, w: number): void { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); }
function adPoly(g: Ctx, pts: number[][], c: Paint): void { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = c; g.fill(); }
function adStar(g: Ctx, x: number, y: number, R: number, c: Paint): void { const p: number[][] = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? R * 0.42 : R; p.push([x + Math.cos(a) * q, y + Math.sin(a) * q]); } adPoly(g, p, c); }
/** 一个小标签：圆角底、白字。 */
function adTag(g: Ctx, str: string, x: number, y: number, size: number, bg = '#d8302a', fg = '#fff'): void {
  g.font = `800 ${size}px ${FONT}`; const w = g.measureText(str).width + size * 0.7;
  adRect(g, x - w / 2, y - size * 0.7, w, size * 1.4, size * 0.4, bg); adText(g, str, x, y + size * 0.05, w, size, { color: fg, align: 'center' });
}

/** 广告上的画：(cx, cy) 为中心，大约画在 ±s 里。 */
function adIcon(g: Ctx, kind: string, cx: number, cy: number, s: number, c: IconColours, r: () => number): void {
  const O = AD_OUT, lw = Math.max(1, s * 0.035);
  switch (kind) {
    case 'cup': { // 外带杯：杯盖、杯套、热气
      adPoly(g, [[cx - s * 0.38, cy - s * 0.45], [cx + s * 0.38, cy - s * 0.45], [cx + s * 0.28, cy + s * 0.78], [cx - s * 0.28, cy + s * 0.78]], '#f4f1ea'); adLine(g, O, lw);
      adPoly(g, [[cx - s * 0.355, cy - s * 0.12], [cx + s * 0.355, cy - s * 0.12], [cx + s * 0.315, cy + s * 0.4], [cx - s * 0.315, cy + s * 0.4]], adMix(c.bg, -0.1)); adLine(g, O, lw);
      if (c.look.logo) logo(g, c.look.logo, cx, cy + s * 0.14, s * 0.16, c.bg);
      adRect(g, cx - s * 0.46, cy - s * 0.62, s * 0.92, s * 0.18, s * 0.06, '#e6e0d4'); adLine(g, O, lw);
      for (const k of [-1, 0, 1]) { const x = cx + k * s * 0.22; g.beginPath(); g.moveTo(x, cy - s * 0.72); g.bezierCurveTo(x - s * 0.14, cy - s * 0.84, x + s * 0.14, cy - s * 0.94, x, cy - s * 1.06); adLine(g, c.steam, lw * 1.6); }
      break;
    }
    case 'drum': { // 鸡腿
      g.translate(cx, cy); g.rotate(-0.6);
      adRect(g, s * 0.2, -s * 0.1, s * 0.65, s * 0.2, s * 0.1, '#f3ead8');
      adCirc(g, s * 0.86, -s * 0.12, s * 0.14, '#f3ead8'); adCirc(g, s * 0.86, s * 0.12, s * 0.14, '#f3ead8');
      g.beginPath(); g.ellipse(-s * 0.15, 0, s * 0.58, s * 0.44, 0, 0, TAU); g.fillStyle = '#d38a34'; g.fill(); adLine(g, O, lw);
      for (let k = 0; k < 40; k++) { const a = r() * TAU, q = Math.sqrt(r()) * 0.88; adCirc(g, -s * 0.15 + Math.cos(a) * s * 0.55 * q, Math.sin(a) * s * 0.41 * q, s * (0.025 + r() * 0.04), r() < 0.5 ? '#a85e1c' : '#ecb15a'); }
      break;
    }
    case 'burger': {
      const w = s * 0.88;
      adRect(g, cx - w, cy + s * 0.3, 2 * w, s * 0.3, s * 0.14, '#d99a48'); adLine(g, O, lw);
      adRect(g, cx - w * 1.03, cy + s * 0.1, 2.06 * w, s * 0.22, s * 0.1, '#5a3420');
      adPoly(g, [[cx - w * 0.9, cy + s * 0.08], [cx + w * 0.95, cy + s * 0.08], [cx + w * 0.25, cy + s * 0.3]], '#f2c230');
      for (let k = 0; k <= 9; k++) adCirc(g, cx - w * 1.02 + (k * 2.04 * w) / 9, cy + s * 0.06, s * 0.1, '#5aa13a');
      g.beginPath(); g.moveTo(cx - w, cy + s * 0.04); g.quadraticCurveTo(cx - w, cy - s * 0.72, cx, cy - s * 0.72); g.quadraticCurveTo(cx + w, cy - s * 0.72, cx + w, cy + s * 0.04); g.closePath(); g.fillStyle = '#e0a04e'; g.fill(); adLine(g, O, lw);
      for (let k = 0; k < 14; k++) { g.beginPath(); g.ellipse(cx + (r() - 0.5) * w * 1.4, cy - s * (0.15 + r() * 0.42), s * 0.045, s * 0.025, r(), 0, TAU); g.fillStyle = '#fbefd2'; g.fill(); }
      break;
    }
    case 'pot': { // 鸳鸯锅，旁边一块插蜡烛的蛋糕
      const y = cy + s * 0.05;
      adCirc(g, cx, y, s * 0.82, '#3b3b3b'); adCirc(g, cx, y, s * 0.7, '#c8301e');
      g.beginPath(); g.moveTo(cx, y - s * 0.7); g.arc(cx, y, s * 0.7, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fillStyle = '#e9c35a'; g.fill();
      g.beginPath(); g.moveTo(cx, y - s * 0.7); g.lineTo(cx, y + s * 0.7); adLine(g, '#cfd3d6', lw * 1.6);
      for (let k = 0; k < 16; k++) adCirc(g, cx - s * (0.1 + r() * 0.5), y + (r() - 0.5) * s * 0.9, s * 0.04, '#7a1208');
      for (let k = 0; k < 6; k++) adCirc(g, cx + s * (0.15 + r() * 0.45), y + (r() - 0.5) * s * 0.8, s * 0.05, '#7aa84a');
      adRect(g, cx - s * 1.0, cy + s * 0.5, s * 0.5, s * 0.36, s * 0.04, '#f6d9e4'); adLine(g, O, lw);
      adRect(g, cx - s * 1.0, cy + s * 0.5, s * 0.5, s * 0.1, s * 0.04, '#fff');
      adRect(g, cx - s * 0.77, cy + s * 0.3, s * 0.05, s * 0.2, 1, '#4aa3df'); adCirc(g, cx - s * 0.745, cy + s * 0.26, s * 0.05, '#ffb02e');
      break;
    }
    case 'lemon': { // 柠檬水
      adPoly(g, [[cx - s * 0.42, cy - s * 0.55], [cx + s * 0.42, cy - s * 0.55], [cx + s * 0.32, cy + s * 0.85], [cx - s * 0.32, cy + s * 0.85]], 'rgba(255,255,255,0.88)'); adLine(g, O, lw);
      adPoly(g, [[cx - s * 0.4, cy - s * 0.3], [cx + s * 0.4, cy - s * 0.3], [cx + s * 0.32, cy + s * 0.82], [cx - s * 0.32, cy + s * 0.82]], '#f4d23c');
      for (const [x, y] of [[-0.15, 0.0], [0.17, 0.25], [-0.1, 0.5]]) { adCirc(g, cx + x * s, cy + y * s, s * 0.15, '#e3b812'); adCirc(g, cx + x * s, cy + y * s, s * 0.12, '#fff3a0'); }
      g.beginPath(); g.moveTo(cx + s * 0.1, cy - s * 0.4); g.lineTo(cx + s * 0.3, cy - s * 1.0); adLine(g, '#e4002b', lw * 3);
      g.beginPath(); g.ellipse(cx, cy - s * 0.55, s * 0.44, s * 0.1, 0, Math.PI, TAU); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fill(); adLine(g, O, lw);
      break;
    }
    case 'phone': { // 去年、今年两台，长得一样
      for (const [k, lab, price] of [[-1, '去年', '¥5999'], [1, '今年', '¥6999']] as [number, string, string][]) {
        const x = cx + k * s * 0.45;
        adRect(g, x - s * 0.3, cy - s * 0.66, s * 0.6, s * 1.12, s * 0.1, '#26282b');
        const gr = g.createLinearGradient(0, cy - s * 0.6, 0, cy + s * 0.4); gr.addColorStop(0, '#4b7bd8'); gr.addColorStop(1, '#a35bc9');
        adRect(g, x - s * 0.26, cy - s * 0.6, s * 0.52, s * 1.0, s * 0.07, gr);
        adRect(g, x - s * 0.08, cy - s * 0.58, s * 0.16, s * 0.05, s * 0.025, '#26282b');
        adText(g, lab, x, cy + s * 0.62, s * 0.6, s * 0.17, { color: c.ink, align: 'center' });
        adText(g, price, x, cy + s * 0.84, s * 0.7, s * 0.15, { color: c.ink, align: 'center', weight: '600' });
      }
      adTag(g, '+¥1000', cx + s * 0.62, cy - s * 0.78, s * 0.13);
      break;
    }
    case 'ring': { // 金价往上的折线，前面一枚金戒指
      const pts = [[-0.95, 0.55], [-0.6, 0.3], [-0.35, 0.42], [0, -0.05], [0.3, 0.05], [0.8, -0.7]];
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(cx + x * s, cy + y * s) : g.moveTo(cx + x * s, cy + y * s))); adLine(g, '#d8302a', lw * 3);
      adPoly(g, [[cx + s * 0.95, cy - s * 0.9], [cx + s * 0.62, cy - s * 0.82], [cx + s * 0.88, cy - s * 0.55]], '#d8302a');
      const gr = g.createLinearGradient(cx - s * 0.4, 0, cx + s * 0.4, 0); gr.addColorStop(0, '#b8892f'); gr.addColorStop(0.5, '#f6df98'); gr.addColorStop(1, '#a67a26');
      g.beginPath(); g.ellipse(cx - s * 0.1, cy + s * 0.38, s * 0.4, s * 0.4, 0, 0, TAU); adLine(g, gr, s * 0.13);
      adPoly(g, [[cx - s * 0.3, cy - s * 0.12], [cx + s * 0.1, cy - s * 0.12], [cx + s * 0.18, cy - s * 0.02], [cx - s * 0.1, cy + s * 0.12], [cx - s * 0.38, cy - s * 0.02]], '#dff3ff'); adLine(g, '#6d8ea8', lw);
      break;
    }
    case 'house': { // 学区房，旁边两辆小电驴
      const x0 = cx - s * 0.95, y0 = cy - s * 0.05;
      adRect(g, x0, y0, s * 0.85, s * 0.75, 0, '#ece6d8'); adLine(g, O, lw);
      adPoly(g, [[x0 - s * 0.1, y0 + s * 0.02], [x0 + s * 0.425, y0 - s * 0.45], [x0 + s * 0.95, y0 + s * 0.02]], '#4a4d52');
      adRect(g, x0 + s * 0.32, y0 + s * 0.35, s * 0.22, s * 0.4, 0, '#6a4a32');
      adRect(g, x0 + s * 0.24, y0 + s * 0.08, s * 0.38, s * 0.18, s * 0.03, '#1d4f8f'); adText(g, '学区', x0 + s * 0.43, y0 + s * 0.17, s * 0.34, s * 0.13, { align: 'center' });
      for (const [x, y] of [[0.48, 0.25], [0.55, 0.62]]) {
        const bx = cx + x * s, by = cy + y * s;
        adCirc(g, bx - s * 0.2, by, s * 0.1, '#222'); adCirc(g, bx + s * 0.2, by, s * 0.1, '#222');
        adPoly(g, [[bx - s * 0.22, by - s * 0.05], [bx + s * 0.1, by - s * 0.05], [bx + s * 0.18, by - s * 0.3], [bx + s * 0.25, by - s * 0.3], [bx + s * 0.25, by - s * 0.05], [bx - s * 0.05, by + s * 0.03], [bx - s * 0.28, by + s * 0.0]], '#3a7bd5');
        adRect(g, bx - s * 0.25, by - s * 0.14, s * 0.24, s * 0.06, s * 0.03, '#222');
      }
      break;
    }
    case 'wolves': { // 八只狼头，最后一只是多出来的
      const u = s * 0.2;
      for (let i = 0; i < 8; i++) {
        const x = cx + ((i % 4) - 1.5) * s * 0.5, y = cy + (Math.floor(i / 4) - 0.5) * s * 0.85, col = i === 7 ? c.acc : '#7c7f86';
        adPoly(g, [[x - u, y - u * 0.5], [x - u * 0.7, y - u * 1.3], [x - u * 0.25, y - u * 0.7], [x + u * 0.25, y - u * 0.7], [x + u * 0.7, y - u * 1.3], [x + u, y - u * 0.5], [x + u * 0.6, y + u * 0.4], [x, y + u], [x - u * 0.6, y + u * 0.4]], col); adLine(g, O, lw * 0.8);
        adPoly(g, [[x - u * 0.35, y + u * 0.2], [x + u * 0.35, y + u * 0.2], [x, y + u * 0.95]], '#e6e2d8');
        adCirc(g, x - u * 0.38, y - u * 0.15, u * 0.11, '#f5d24a'); adCirc(g, x + u * 0.38, y - u * 0.15, u * 0.11, '#f5d24a'); adCirc(g, x, y + u * 0.78, u * 0.13, '#1a1a1a');
      }
      adTag(g, '+1', cx + s * 1.0, cy + s * 0.05, s * 0.15);
      break;
    }
    case 'angle': { // 量角器转了一圈多一度
      g.beginPath(); g.arc(cx, cy, s * 0.8, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.85)'; g.fill(); adLine(g, O, lw);
      for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU, q = k % 9 ? 0.9 : 0.82; g.beginPath(); g.moveTo(cx + Math.cos(a) * s * 0.8, cy + Math.sin(a) * s * 0.8); g.lineTo(cx + Math.cos(a) * s * 0.8 * q, cy + Math.sin(a) * s * 0.8 * q); adLine(g, O, lw * 0.6); }
      const a0 = -Math.PI / 2, a1 = a0 + TAU * (362 / 360);
      g.beginPath(); for (let k = 0; k <= 80; k++) { const t = k / 80, a = a0 + (a1 - a0) * t, q = s * (0.45 + 0.13 * t); k ? g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q) : g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } adLine(g, '#d8302a', lw * 2.2);
      const q = s * 0.58, ex = cx + Math.cos(a1) * q, ey = cy + Math.sin(a1) * q;
      adPoly(g, [[ex + s * 0.12, ey], [ex - s * 0.04, ey - s * 0.1], [ex - s * 0.04, ey + s * 0.1]], '#d8302a');
      adText(g, '362°', cx, cy + s * 0.05, s * 0.6, s * 0.3, { color: O, align: 'center' });
      adTag(g, '+1°', cx + s * 0.62, cy - s * 0.78, s * 0.14);
      break;
    }
    case 'squirrels': {
      const one = (x: number, y: number, u: number) => {
        g.beginPath(); g.moveTo(x + u * 0.3, y + u * 0.45); g.bezierCurveTo(x + u * 1.25, y + u * 0.3, x + u * 1.15, y - u * 0.95, x + u * 0.45, y - u * 0.75); adLine(g, '#8f5222', u * 0.42);
        g.beginPath(); g.ellipse(x, y + u * 0.15, u * 0.38, u * 0.5, 0, 0, TAU); g.fillStyle = '#b06a2e'; g.fill();
        g.beginPath(); g.ellipse(x - u * 0.08, y + u * 0.25, u * 0.2, u * 0.32, 0, 0, TAU); g.fillStyle = '#f1d9b0'; g.fill();
        adCirc(g, x - u * 0.12, y - u * 0.42, u * 0.28, '#b06a2e'); adPoly(g, [[x - u * 0.05, y - u * 0.62], [x + u * 0.05, y - u * 0.92], [x + u * 0.12, y - u * 0.58]], '#b06a2e');
        adCirc(g, x - u * 0.22, y - u * 0.45, u * 0.05, '#1a1a1a'); adCirc(g, x - u * 0.3, y + u * 0.05, u * 0.13, '#7a4a1e');
      };
      const u = s * 0.42;
      ([[-0.5, -0.45], [0.35, -0.45], [-0.5, 0.5], [0.35, 0.5]] as [number, number][]).forEach(([x, y]) => one(cx + x * s, cy + y * s, u));
      adTag(g, '+1', cx + s * 0.75, cy + s * 0.05, s * 0.15);
      break;
    }
    case 'thermo': { // 温度计停在 86，旁边一块蛋糕
      const x = cx - s * 0.45;
      adRect(g, x - s * 0.12, cy - s * 0.9, s * 0.24, s * 1.4, s * 0.12, '#f4f1ea'); adLine(g, O, lw);
      adCirc(g, x, cy + s * 0.6, s * 0.22, '#d8302a'); adRect(g, x - s * 0.06, cy - s * 0.55, s * 0.12, s * 1.15, s * 0.06, '#d8302a');
      for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(x + s * 0.12, cy - s * 0.75 + k * s * 0.22); g.lineTo(x + s * 0.22, cy - s * 0.75 + k * s * 0.22); adLine(g, O, lw * 0.7); }
      adTag(g, '86°C', x + s * 0.46, cy - s * 0.55, s * 0.13);
      adPoly(g, [[cx + s * 0.05, cy + s * 0.75], [cx + s * 0.95, cy + s * 0.75], [cx + s * 0.95, cy + s * 0.15], [cx + s * 0.05, cy + s * 0.5]], '#f3d9a4');
      adPoly(g, [[cx + s * 0.05, cy + s * 0.5], [cx + s * 0.95, cy + s * 0.15], [cx + s * 0.95, cy + s * 0.05], [cx + s * 0.05, cy + s * 0.4]], '#fff');
      g.beginPath(); g.moveTo(cx + s * 0.05, cy + s * 0.75); g.lineTo(cx + s * 0.95, cy + s * 0.75); g.lineTo(cx + s * 0.95, cy + s * 0.05); g.lineTo(cx + s * 0.05, cy + s * 0.4); g.closePath(); adLine(g, O, lw);
      adCirc(g, cx + s * 0.7, cy + s * 0.03, s * 0.1, '#d8302a');
      break;
    }
    case 'clock': { // 指针都在 12，看不出白天还是半夜
      adCirc(g, cx, cy, s * 0.82, '#1f1d1a'); adCirc(g, cx, cy, s * 0.72, '#f6f3ec');
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; adCirc(g, cx + Math.cos(a) * s * 0.62, cy + Math.sin(a) * s * 0.62, s * 0.025, '#1f1d1a'); }
      adText(g, '12', cx, cy - s * 0.48, s * 0.4, s * 0.24, { color: '#d8302a', align: 'center' });
      const a8 = (8 / 12) * TAU - Math.PI / 2;
      adText(g, '8', cx + Math.cos(a8) * s * 0.48, cy + Math.sin(a8) * s * 0.48, s * 0.3, s * 0.24, { color: '#d8302a', align: 'center' });
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - s * 0.32); adLine(g, '#1f1d1a', lw * 3);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + s * 0.02, cy - s * 0.52); adLine(g, '#1f1d1a', lw * 1.8);
      adCirc(g, cx, cy, s * 0.05, '#1f1d1a');
      adText(g, '？', cx + s * 0.85, cy - s * 0.65, s * 0.5, s * 0.45, { color: c.acc, align: 'center' });
      break;
    }
    case 'oden': { // 纸杯关东煮，三串：原价、半价、自觉
      ([[-0.32, '原价', -0.12], [0, '半价', 0], [0.32, '自觉', 0.12]] as [number, string, number][]).forEach(([x, lab, tilt], i) => {
        const bx = cx + x * s, top = cy - s * 0.95;
        g.beginPath(); g.moveTo(bx, cy + s * 0.2); g.lineTo(bx + tilt * s, top); adLine(g, '#d9b98a', lw * 1.4);
        const at = (t: number): [number, number] => [bx + tilt * s * t, cy + s * 0.2 - (cy + s * 0.2 - top) * t];
        const [ax, ay] = at(0.55), [bx2, by2] = at(0.8);
        if (i === 0) { adPoly(g, [[ax - s * 0.13, ay + s * 0.1], [ax + s * 0.13, ay + s * 0.1], [ax, ay - s * 0.14]], '#7d7a72'); adCirc(g, bx2, by2, s * 0.1, '#e8dcc0'); }
        if (i === 1) { adRect(g, ax - s * 0.11, ay - s * 0.11, s * 0.22, s * 0.22, s * 0.03, '#e9c27a'); adCirc(g, bx2, by2, s * 0.1, '#e8dcc0'); }
        if (i === 2) { adCirc(g, ax, ay, s * 0.1, '#e8dcc0'); adCirc(g, bx2, by2, s * 0.1, '#e8dcc0'); }
        adTag(g, lab, bx + tilt * s, top - s * 0.08, s * 0.1, i === 2 ? '#d8302a' : '#1f1d1a');
      });
      adPoly(g, [[cx - s * 0.6, cy + s * 0.05], [cx + s * 0.6, cy + s * 0.05], [cx + s * 0.45, cy + s * 0.85], [cx - s * 0.45, cy + s * 0.85]], '#f4f1ea'); adLine(g, O, lw);
      g.beginPath(); g.ellipse(cx, cy + s * 0.05, s * 0.6, s * 0.09, 0, 0, TAU); g.fillStyle = '#b78a4a'; g.fill(); adLine(g, O, lw);
      adRect(g, cx - s * 0.52, cy + s * 0.35, s * 1.04, s * 0.14, 0, c.acc);
      break;
    }
    case 'parcel': { // 快递箱，贴着取件码
      adPoly(g, [[cx - s * 0.75, cy - s * 0.25], [cx + s * 0.35, cy - s * 0.25], [cx + s * 0.35, cy + s * 0.75], [cx - s * 0.75, cy + s * 0.75]], '#c99a5e');
      adPoly(g, [[cx - s * 0.75, cy - s * 0.25], [cx - s * 0.4, cy - s * 0.6], [cx + s * 0.7, cy - s * 0.6], [cx + s * 0.35, cy - s * 0.25]], '#ddb27a');
      adPoly(g, [[cx + s * 0.35, cy - s * 0.25], [cx + s * 0.7, cy - s * 0.6], [cx + s * 0.7, cy + s * 0.4], [cx + s * 0.35, cy + s * 0.75]], '#a97d45');
      adPoly(g, [[cx - s * 0.6, cy - s * 0.25], [cx - s * 0.25, cy - s * 0.6], [cx - s * 0.05, cy - s * 0.6], [cx - s * 0.4, cy - s * 0.25]], '#e8d9a8');
      adRect(g, cx - s * 0.62, cy + s * 0.05, s * 0.84, s * 0.42, s * 0.03, '#fff'); adLine(g, O, lw * 0.6);
      adText(g, '3-2-8817', cx - s * 0.2, cy + s * 0.26, s * 0.76, s * 0.2, { color: '#1f1d1a', align: 'center' });
      break;
    }
    case 'snail': { // 蜗牛驮着快递，后面画几道速度线
      for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(cx - s * 1.0, cy + s * (0.1 + k * 0.2)); g.lineTo(cx - s * 0.6, cy + s * (0.1 + k * 0.2)); adLine(g, c.steam, lw * 1.4); }
      g.beginPath(); g.moveTo(cx - s * 0.55, cy + s * 0.72); g.quadraticCurveTo(cx + s * 0.3, cy + s * 0.78, cx + s * 0.7, cy + s * 0.6); g.lineTo(cx + s * 0.8, cy + s * 0.15); g.quadraticCurveTo(cx + s * 0.62, cy + s * 0.05, cx + s * 0.5, cy + s * 0.5); g.lineTo(cx - s * 0.5, cy + s * 0.55); g.closePath(); g.fillStyle = '#c9b48a'; g.fill(); adLine(g, O, lw);
      for (const dx of [0.68, 0.82]) { g.beginPath(); g.moveTo(cx + s * 0.72, cy + s * 0.15); g.lineTo(cx + s * dx, cy - s * 0.12); adLine(g, O, lw); adCirc(g, cx + s * dx, cy - s * 0.12, s * 0.04, O); }
      adCirc(g, cx, cy + s * 0.3, s * 0.38, '#9a6a3a'); g.beginPath(); for (let k = 0; k < 60; k++) { const a = k * 0.22, q = s * 0.34 * (1 - k / 66); k ? g.lineTo(cx + Math.cos(a) * q, cy + s * 0.3 + Math.sin(a) * q) : g.moveTo(cx + q, cy + s * 0.3); } adLine(g, '#6a4422', lw);
      adPoly(g, [[cx - s * 0.3, cy - s * 0.05], [cx + s * 0.25, cy - s * 0.05], [cx + s * 0.25, cy - s * 0.45], [cx - s * 0.3, cy - s * 0.45]], '#c99a5e'); adLine(g, O, lw);
      adRect(g, cx - s * 0.06, cy - s * 0.45, s * 0.08, s * 0.4, 0, '#e8d9a8');
      break;
    }
    case 'pill': { // 一栋房子打叉，旁边一粒胶囊
      const x0 = cx - s * 0.95, y0 = cy - s * 0.1;
      adRect(g, x0, y0, s * 0.7, s * 0.6, 0, '#ece6d8'); adPoly(g, [[x0 - s * 0.08, y0], [x0 + s * 0.35, y0 - s * 0.38], [x0 + s * 0.78, y0]], '#4a4d52');
      for (const sgn of [1, -1]) { g.beginPath(); g.moveTo(x0 - s * 0.05, y0 + (sgn > 0 ? -s * 0.3 : s * 0.62)); g.lineTo(x0 + s * 0.75, y0 + (sgn > 0 ? s * 0.62 : -s * 0.3)); adLine(g, '#d8302a', lw * 3); }
      g.save(); g.translate(cx + s * 0.4, cy + s * 0.1); g.rotate(-0.7);
      adRect(g, -s * 0.5, -s * 0.2, s * 1.0, s * 0.4, s * 0.2, '#f4f1ea'); g.beginPath(); g.roundRect(-s * 0.5, -s * 0.2, s * 0.5, s * 0.4, [s * 0.2, 0, 0, s * 0.2]); g.fillStyle = '#d8302a'; g.fill();
      g.beginPath(); g.roundRect(-s * 0.5, -s * 0.2, s * 1.0, s * 0.4, s * 0.2); adLine(g, O, lw);
      g.restore();
      break;
    }
    case 'glasses': { // 一副圆眼镜，镜片里一座塔、一座桥
      for (const k of [-1, 1]) { g.beginPath(); g.arc(cx + k * s * 0.45, cy, s * 0.36, 0, TAU); g.fillStyle = 'rgba(200,228,245,0.85)'; g.fill(); }
      const lx = cx - s * 0.45; for (let k = 0; k < 5; k++) { const w = s * (0.16 - k * 0.025); adRect(g, lx - w / 2, cy + s * 0.2 - k * s * 0.1, w, s * 0.08, 0, '#9a5a3e'); }
      const rx = cx + s * 0.45; g.beginPath(); g.arc(rx, cy + s * 0.2, s * 0.18, Math.PI, TAU); adLine(g, '#8a857a', lw * 2.2); g.beginPath(); g.moveTo(rx - s * 0.3, cy + s * 0.2); g.lineTo(rx + s * 0.3, cy + s * 0.2); adLine(g, '#5d7f8c', lw * 2);
      for (const k of [-1, 1]) { g.beginPath(); g.arc(cx + k * s * 0.45, cy, s * 0.36, 0, TAU); adLine(g, '#1f1d1a', lw * 2.4); }
      g.beginPath(); g.moveTo(cx - s * 0.1, cy - s * 0.05); g.quadraticCurveTo(cx, cy - s * 0.15, cx + s * 0.1, cy - s * 0.05); adLine(g, '#1f1d1a', lw * 2);
      for (const k of [-1, 1]) { g.beginPath(); g.moveTo(cx + k * s * 0.8, cy - s * 0.05); g.lineTo(cx + k * s * 0.98, cy - s * 0.15); adLine(g, '#1f1d1a', lw * 2); }
      break;
    }
    case 'mooncake': { // 苏式鲜肉月饼：起酥的层、红印子，前面一只咬了一口
      for (const [x, y, rad] of [[0.3, -0.25, 0.48], [-0.2, 0.2, 0.55]]) {
        const X = cx + x * s, Y = cy + y * s, R = rad * s;
        adCirc(g, X, Y, R, '#e8c27a'); g.beginPath(); g.arc(X, Y, R, 0, TAU); adLine(g, '#b8893e', lw);
        for (let k = 1; k < 4; k++) { g.beginPath(); g.arc(X, Y, R * (1 - k * 0.18), 0, TAU); adLine(g, 'rgba(184,137,62,0.5)', lw * 0.7); }
        adCirc(g, X, Y, R * 0.14, '#c8301e');
      }
      for (let k = 0; k < 4; k++) adCirc(g, cx - s * 0.62 + k * s * 0.07, cy + s * 0.55 + (k % 2) * s * 0.06, s * 0.12, c.bgFill);
      break;
    }
    case 'qingtuan': { // 箬叶上三个青团
      g.beginPath(); g.ellipse(cx, cy + s * 0.42, s * 0.95, s * 0.3, -0.1, 0, TAU); g.fillStyle = '#6f9a3a'; g.fill(); adLine(g, '#3f5a22', lw);
      g.beginPath(); g.moveTo(cx - s * 0.9, cy + s * 0.5); g.lineTo(cx + s * 0.9, cy + s * 0.32); adLine(g, '#a8c46a', lw);
      for (const [x, y] of [[-0.42, 0.18], [0.42, 0.18], [0, -0.2]]) {
        const X = cx + x * s, Y = cy + y * s, gr = g.createRadialGradient(X - s * 0.1, Y - s * 0.12, s * 0.03, X, Y, s * 0.36);
        gr.addColorStop(0, '#7fbe5c'); gr.addColorStop(1, '#2f6a24'); adCirc(g, X, Y, s * 0.34, gr);
      }
      break;
    }
    case 'scoop': { // 一个冰淇淋球 = 一碗面
      adPoly(g, [[cx - s * 0.95, cy - s * 0.05], [cx - s * 0.55, cy - s * 0.05], [cx - s * 0.75, cy + s * 0.65]], '#d9a35a'); adLine(g, O, lw);
      adCirc(g, cx - s * 0.75, cy - s * 0.18, s * 0.24, '#f3e2c0'); g.beginPath(); g.arc(cx - s * 0.75, cy - s * 0.18, s * 0.24, 0, TAU); adLine(g, O, lw);
      adText(g, '=', cx - s * 0.25, cy + s * 0.05, s * 0.4, s * 0.5, { color: c.ink, align: 'center' });
      g.beginPath(); g.moveTo(cx + s * 0.05, cy - s * 0.1); g.lineTo(cx + s * 1.0, cy - s * 0.1); g.quadraticCurveTo(cx + s * 0.95, cy + s * 0.6, cx + s * 0.525, cy + s * 0.62); g.quadraticCurveTo(cx + s * 0.1, cy + s * 0.6, cx + s * 0.05, cy - s * 0.1); g.closePath(); g.fillStyle = '#f4f1ea'; g.fill(); adLine(g, O, lw);
      g.beginPath(); g.moveTo(cx + s * 0.08, cy + s * 0.02); g.lineTo(cx + s * 0.97, cy + s * 0.02); adLine(g, '#3b6fb6', lw * 1.5);
      g.beginPath(); g.ellipse(cx + s * 0.525, cy - s * 0.1, s * 0.475, s * 0.1, 0, 0, TAU); g.fillStyle = '#8a5a2a'; g.fill();
      for (let k = 0; k < 6; k++) adCirc(g, cx + s * (0.25 + r() * 0.55), cy - s * (0.08 + r() * 0.06), s * 0.025, '#5aa13a');
      break;
    }
    case 'coins': { // 一摞硬币，前面一枚立着
      for (let k = 0; k < 6; k++) { const y = cy + s * 0.6 - k * s * 0.13; g.beginPath(); g.ellipse(cx - s * 0.35, y, s * 0.42, s * 0.13, 0, 0, TAU); g.fillStyle = k % 2 ? '#e3b23c' : '#d4a12e'; g.fill(); adLine(g, '#8a6418', lw); }
      adCirc(g, cx + s * 0.4, cy + s * 0.15, s * 0.5, '#e3b23c'); g.beginPath(); g.arc(cx + s * 0.4, cy + s * 0.15, s * 0.5, 0, TAU); adLine(g, '#8a6418', lw * 1.5);
      g.beginPath(); g.arc(cx + s * 0.4, cy + s * 0.15, s * 0.4, 0, TAU); adLine(g, '#b8892f', lw);
      adText(g, '¥', cx + s * 0.4, cy + s * 0.17, s * 0.5, s * 0.55, { color: '#8a6418', align: 'center' });
      break;
    }
    case 'bed': { // 床，旁边一页日历写着 8
      adRect(g, cx - s * 0.95, cy + s * 0.05, s * 1.3, s * 0.4, s * 0.04, '#f4f1ea');
      adRect(g, cx - s * 0.6, cy + s * 0.05, s * 0.95, s * 0.4, s * 0.04, c.acc);
      adRect(g, cx - s * 0.9, cy - s * 0.08, s * 0.32, s * 0.16, s * 0.06, '#fff'); adLine(g, O, lw * 0.6);
      adRect(g, cx - s * 1.0, cy - s * 0.3, s * 0.08, s * 0.95, 0, '#8a6a48'); adRect(g, cx - s * 1.0, cy + s * 0.45, s * 1.42, s * 0.1, 0, '#8a6a48');
      adRect(g, cx + s * 0.34, cy + s * 0.4, s * 0.08, s * 0.25, 0, '#8a6a48');
      adRect(g, cx + s * 0.45, cy - s * 0.8, s * 0.5, s * 0.6, s * 0.04, '#fff'); adLine(g, O, lw);
      adRect(g, cx + s * 0.45, cy - s * 0.8, s * 0.5, s * 0.15, 0, '#d8302a');
      adText(g, '8', cx + s * 0.7, cy - s * 0.43, s * 0.4, s * 0.38, { color: '#1f1d1a', align: 'center' });
      break;
    }
  }
}

/** 连锁店广告：上面一块和门头一样的招牌，中间画，旁边或下面写广告词。 */
function paintChainAd(g: Ctx, W: number, H: number, ad: Ad, d: SignLook | undefined, r: () => number): void {
  if (!d || !ad.n || !ad.head) { g.fillStyle = '#444'; g.fillRect(0, 0, W, H); adText(g, (ad.n ?? '') + '：店名池里没有', W / 2, H / 2, W * 0.9, H * 0.08, { align: 'center' }); return; }
  const bg = adBg(d), light = lum(bg) > 0.62, ink = light ? '#1f1d1a' : '#ffffff';
  const acc = d.ink?.[0] === '#' && Math.abs(lum(d.ink) - lum(bg)) > 0.3 ? d.ink : ink;
  vgrad(g, 0, 0, W, H, [[0, adMix(bg, 0.14)], [1, adMix(bg, -0.22)]]);
  const wide = W > H;
  const sw = wide ? W * 0.46 : W * 0.86, sh = sw / (wide ? 4.4 : 3.4), sx = wide ? W * 0.05 : (W - sw) / 2, sy = wide ? H * 0.08 : W * 0.07;
  g.save(); g.translate(sx, sy); drawBoard(g, sw, sh, d, ad.n); g.restore();
  const icx = wide ? W * 0.77 : W / 2, icy = wide ? H * 0.54 : H * 0.46, s = wide ? H * 0.33 : W * 0.3;
  adCirc(g, icx, icy, s * 1.15, light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.12)');
  g.save(); adIcon(g, ad.icon ?? '', icx, icy, s, { bg, acc, ink, look: d, bgFill: adMix(bg, 0.02), steam: light ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.7)' }, r); g.restore();
  const lines = ad.head.split('\n');
  if (wide) {
    const x = W * 0.06, mw = W * 0.5, hs = H * (lines.length > 1 ? 0.11 : 0.16);
    let y = H * (lines.length > 1 ? 0.48 : 0.53);
    for (const l of lines) { adText(g, l, x, y, mw, hs, { color: acc }); y += hs * 1.25; }
    if (ad.sub) adText(g, ad.sub, x, y + H * 0.01, mw, H * 0.075, { color: ink, weight: '600' });
  } else {
    let y = H * (ad.sub ? 0.77 : 0.82); const hs = W * 0.12;
    for (const l of lines) { adText(g, l, W / 2, y, W * 0.88, hs, { color: acc, align: 'center' }); y += hs * 1.25; }
    if (ad.sub) adText(g, ad.sub, W / 2, y + W * 0.01, W * 0.88, W * 0.07, { color: ink, weight: '600', align: 'center' });
  }
}

/**
 * A chain's advert wrapped round a bus's lower side (ISSUES V27): long and low (W about 6.5 H, the
 * left side) or shorter (about 4.4 H, the right side, ahead of the middle door). The chain's
 * signboard, its line, its picture, as on its light boxes, laid out along the bus.
 */
export function paintBusAd(g: Ctx, W: number, H: number, ad: Ad, d?: SignLook): void {
  const r = rng(hash((ad.n ?? '') + 'bus'));
  g.save();
  g.clearRect(0, 0, W, H);
  if (!d || !ad.n || !ad.head) { g.fillStyle = '#c8ccd0'; g.fillRect(0, 0, W, H); g.restore(); return; }
  const bg = adBg(d), light = lum(bg) > 0.62, ink = light ? '#1f1d1a' : '#ffffff';
  const acc = d.ink?.[0] === '#' && Math.abs(lum(d.ink) - lum(bg)) > 0.3 ? d.ink : ink;
  vgrad(g, 0, 0, W, H, [[0, adMix(bg, 0.12)], [1, adMix(bg, -0.25)]]);
  // A sweep of a lighter tone along it, as the wraps have.
  g.beginPath(); g.moveTo(0, H * 0.78); g.bezierCurveTo(W * 0.3, H * 0.55, W * 0.6, H * 1.05, W, H * 0.62); g.lineTo(W, H); g.lineTo(0, H); g.closePath();
  g.fillStyle = light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)'; g.fill();
  const wide = W / H > 5;
  const sh = H * (wide ? 0.46 : 0.36), sw = sh * 4.4, sx = H * 0.14, sy = wide ? (H - sh) / 2 : H * 0.1;
  g.save(); g.translate(sx, sy); drawBoard(g, sw, sh, d, ad.n); g.restore();
  const icx = W - H * 0.62, icy = H * 0.52, s = H * 0.36;
  adCirc(g, icx, icy, s * 1.15, light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.12)');
  g.save(); adIcon(g, ad.icon ?? '', icx, icy, s, { bg, acc, ink, look: d, bgFill: adMix(bg, 0.02), steam: light ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.7)' }, r); g.restore();
  const head = ad.head.replace(/\n/g, ' ');
  const x = wide ? sx + sw + H * 0.3 : sx, mw = icx - s * 1.3 - x;
  if (wide) {
    adText(g, head, x, H * (ad.sub ? 0.4 : 0.52), mw, H * 0.34, { color: acc });
    if (ad.sub) adText(g, ad.sub, x, H * 0.76, mw, H * 0.15, { color: ink, weight: '600' });
  } else {
    adText(g, head, x, H * 0.66, mw, H * 0.24, { color: acc });
    if (ad.sub) adText(g, ad.sub, x, H * 0.88, mw, H * 0.11, { color: ink, weight: '600' });
  }
  g.restore();
  grain(g, W, H, r, 5);
}

/** 机场倒计时：夜里一块空草地，插一根风向袋；数字只往上加。 */
function paintAirport(g: Ctx, W: number, H: number, days: number, r: () => number): void {
  vgrad(g, 0, 0, W, H * 0.72, [[0, '#0b1734'], [0.8, '#2b4a86'], [1, '#6a7fa6']]);
  vgrad(g, 0, H * 0.72, W, H * 0.28, [[0, '#3e5a2c'], [1, '#22351a']]);
  for (let k = 0; k < 50; k++) adCirc(g, r() * W, r() * H * 0.6, W * 0.002 * (1 + r()), `rgba(255,255,255,${0.3 + r() * 0.6})`);
  for (let x = 0; x < W; x += W * (0.02 + r() * 0.04)) { const h = H * (0.02 + r() * 0.06); g.fillStyle = '#1a2440'; g.fillRect(x, H * 0.72 - h, W * 0.03, h); }
  for (let k = 0; k < 30; k++) { const x = r() * W, y = H * (0.74 + r() * 0.24); g.beginPath(); g.moveTo(x, y); g.lineTo(x + W * 0.006, y - H * 0.03); adLine(g, '#5a7a3a', 1.2); }
  const px = W * 0.88, py = H * 0.36;
  g.beginPath(); g.moveTo(px, H * 0.8); g.lineTo(px, py); adLine(g, '#c9ccd0', W * 0.006);
  for (let k = 0; k < 4; k++) { const x0 = px + k * W * 0.022, x1 = x0 + W * 0.022, h0 = H * (0.05 - k * 0.008), h1 = h0 - H * 0.008, dy = k * H * 0.012; adPoly(g, [[x0, py + dy - h0 / 2], [x1, py + dy + H * 0.012 - h1 / 2], [x1, py + dy + H * 0.012 + h1 / 2], [x0, py + dy + h0 / 2]], k % 2 ? '#f4f1ea' : '#f07a1a'); }
  g.save(); g.translate(W * 0.8, H * 0.15); g.rotate(-0.2); g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath(); g.ellipse(0, 0, W * 0.045, H * 0.012, 0, 0, TAU); g.fill();
  adPoly(g, [[-W * 0.005, 0], [W * 0.01, -H * 0.05], [W * 0.018, 0], [W * 0.01, H * 0.05]], 'rgba(255,255,255,0.85)');
  adPoly(g, [[-W * 0.04, 0], [-W * 0.034, -H * 0.022], [-W * 0.028, 0]], 'rgba(255,255,255,0.85)'); g.restore();
  adText(g, '苏州机场快要来啦！', W * 0.06, H * 0.17, W * 0.66, H * 0.13);
  adText(g, '倒计时', W * 0.06, H * 0.39, W * 0.2, H * 0.08, { color: '#cfe0ff', weight: '600' });
  const str = String(days), bw = W * 0.075, bh = H * 0.22, y0 = H * 0.46;
  [...str].forEach((ch, i) => {
    const x = W * 0.06 + i * bw * 1.1;
    adRect(g, x, y0, bw, bh, bw * 0.12, '#120d06');
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, y0 + bh / 2 - 0.5, bw, 1);
    adText(g, ch, x + bw / 2, y0 + bh * 0.53, bw * 0.9, bh * 0.85, { font: LATIN, color: '#ffb02e', align: 'center' });
  });
  adText(g, '天', W * 0.06 + str.length * bw * 1.1 + W * 0.01, y0 + bh / 2, W * 0.1, H * 0.12);
}
/** Make Suzhou Great Again：红底白字，一排星，底下一溜古城的剪影。 */
function paintMsga(g: Ctx, W: number, H: number, r: () => number): void {
  vgrad(g, 0, 0, W, H, [[0, '#c9222b'], [1, '#8e1219']]);
  for (let k = 0; k < 9; k++) adStar(g, W * (0.18 + k * 0.08), H * 0.15, H * 0.035, '#fff');
  adText(g, 'MAKE SUZHOU', W / 2, H * 0.4, W * 0.86, H * 0.22, { font: LATIN, weight: '900', align: 'center' });
  adText(g, 'GREAT AGAIN!', W / 2, H * 0.64, W * 0.86, H * 0.22, { font: LATIN, weight: '900', align: 'center' });
  g.fillStyle = 'rgba(255,255,255,0.22)';
  let x = 0; while (x < W) { const w = W * (0.04 + r() * 0.06), h = H * (0.04 + r() * 0.04); g.fillRect(x, H - h, w, h); adPoly(g, [[x - W * 0.008, H - h], [x + w / 2, H - h - H * 0.04], [x + w + W * 0.008, H - h]], 'rgba(255,255,255,0.22)'); x += w + W * 0.01; }
  for (let k = 0; k < 7; k++) { const w = W * (0.045 - k * 0.005); g.fillRect(W * 0.12 - w / 2, H * (0.94 - k * 0.04), w, H * 0.03); }
}
/** 上有天堂，下有苏州：上半是天和云，下半是粉墙黛瓦和河。 */
function paintHeaven(g: Ctx, W: number, H: number, r: () => number): void {
  vgrad(g, 0, 0, W, H * 0.6, [[0, '#6fa5db'], [1, '#eef3f2']]);
  g.save(); g.globalAlpha = 0.18; for (let k = 0; k < 9; k++) { const a = Math.PI * (0.15 + k * 0.088); adPoly(g, [[W / 2, -H * 0.1], [W / 2 + Math.cos(a) * W, -H * 0.1 + Math.sin(a) * W], [W / 2 + Math.cos(a + 0.04) * W, -H * 0.1 + Math.sin(a + 0.04) * W]], '#ffe7a0'); } g.restore();
  for (let k = 0; k < 6; k++) { const x = r() * W, y = H * (0.3 + r() * 0.15); for (let j = 0; j < 5; j++) adCirc(g, x + (j - 2) * W * 0.03, y - (j % 2) * H * 0.03, W * (0.03 + r() * 0.02), 'rgba(255,255,255,0.9)'); }
  const base = H * 0.66;
  let x = -W * 0.02;
  while (x < W) {
    const w = W * (0.07 + r() * 0.08), h = H * (0.08 + r() * 0.07);
    g.fillStyle = '#f0ece2'; g.fillRect(x, base - h, w, h);
    adPoly(g, [[x - W * 0.012, base - h], [x - W * 0.016, base - h - H * 0.02], [x + w * 0.15, base - h - H * 0.045], [x + w * 0.85, base - h - H * 0.045], [x + w + W * 0.016, base - h - H * 0.02], [x + w + W * 0.012, base - h]], '#3d4145');
    if (r() < 0.7) { g.fillStyle = '#4a4440'; g.fillRect(x + w * 0.35, base - h * 0.6, w * 0.22, h * 0.3); }
    x += w + W * 0.004;
  }
  vgrad(g, 0, base, W, H - base, [[0, '#7a98a0'], [1, '#4d6a74']]);
  for (let k = 0; k < 40; k++) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(r() * W, base + r() * (H - base), W * (0.02 + r() * 0.05), 1.5); }
  g.beginPath(); g.moveTo(W * 0.62, base + H * 0.02); g.quadraticCurveTo(W * 0.72, base - H * 0.14, W * 0.82, base + H * 0.02); adLine(g, '#9a958a', H * 0.03);
  adText(g, '上有天堂', W / 2, H * 0.2, W * 0.7, H * 0.2, { font: SERIF, weight: '900', color: '#6a3e0c', align: 'center', edge: 'rgba(255,255,255,0.8)' });
  adText(g, '下有苏州', W / 2, H * 0.84, W * 0.7, H * 0.2, { font: SERIF, weight: '900', color: '#ffffff', align: 'center', edge: 'rgba(30,40,50,0.55)' });
}
/** 画一张广告。kind：screen 大屏（加点阵）、poster 墙面海报（褪色、折痕）、box 灯箱。 */
export function paintAd(g: Ctx, W: number, H: number, ad: Ad, kind: AdKind, look?: SignLook, days = AD_DAYS0): void {
  const r = rng(hash((ad.n ?? ad.art ?? '') + kind));
  g.save(); g.clearRect(0, 0, W, H);
  if (ad.art === 'airport') paintAirport(g, W, H, days, r);
  else if (ad.art === 'msga') paintMsga(g, W, H, r);
  else if (ad.art === 'heaven') paintHeaven(g, W, H, r);
  else paintChainAd(g, W, H, ad, look, r);
  g.restore();
  if (kind === 'screen') {
    const step = Math.max(3, W / 170);
    g.fillStyle = 'rgba(0,0,0,0.22)'; for (let x = 0; x < W; x += step) g.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += step) g.fillRect(0, y, W, 1);
  } else {
    if (kind === 'poster') {
      g.fillStyle = 'rgba(255,250,235,0.1)'; g.fillRect(0, 0, W, H);
      for (const t of [1 / 3, 2 / 3]) { g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, H * t, W, 1); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, H * t + 1, W, 1); }
      vgrad(g, 0, H * 0.8, W, H * 0.2, [[0, 'rgba(60,40,20,0)'], [1, 'rgba(60,40,20,0.18)']]);
    }
    grain(g, W, H, r, 6);
  }
}
