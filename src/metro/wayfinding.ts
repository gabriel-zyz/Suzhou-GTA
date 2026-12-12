// Suzhou Rail Transit wayfinding, after photos of 乐桥 (line 1 concourse,
// 2018 and 2026) and 南门 (line 4 platform, 2025) on Wikimedia Commons
// (docs/metro-refs.md「站内导向」, ISSUES B254). One painter for every
// hanging board: near-black lightbox, white text, the line number in a
// rounded square of the line colour with 号线 / Line N beside it, Chinese
// above English, exits in yellow behind a thin yellow rule.
import { hubLine, lines } from './network';

export const BOARD = '#25272d';
export const EXIT_INK = '#f6c31c';
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';

export const pinyin: Record<string, string> = {
  养育巷: 'Yangyuxiang',
  乐桥: 'Leqiao',
  临顿路: 'Lindun Lu',
  相门: 'Xiangmen',
  苏州火车站: 'Suzhou Railway Station',
  北寺塔: 'Beisita',
  察院场: 'Chayuanchang',
  三元坊: 'Sanyuanfang',
  南门: 'Nanmen',
  南园北路: 'Nanyuan Beilu',
  拙政园苏博: 'Humble Administrator’s Garden · Suzhou Museum',
  悬桥巷: 'Xuanqiaoxiang',
  望星桥苏大: 'Wangxingqiao · Soochow University',
  木渎: 'Mudu',
  钟南街: 'Zhongnan Jie',
  龙道浜: 'Longdaobang',
  同里: 'Tongli',
  太湖香山: 'Taihu Xiangshan',
  阳澄湖南: 'Yangchenghu South',
  苏州新区火车站: 'Suzhou New District Railway Station',
  华云: 'Huayun',
  骑河: 'Qihe',
  桑田岛: 'Sangtiandao',
  察乐通道: 'Chale Passage',
  悬临通道: 'Xuanlin Passage',
  南广场: 'South Square',
  北站房: 'North Building',
  观前街: 'Guanqian Jie',
  人民路: 'Renmin Lu',
  嘉馀坊: 'Jiayufang',
  富仁坊巷: 'Furenfang Xiang',
  大儒巷: 'Daru Xiang',
  钮家巷: 'Niujia Xiang',
};
// Paired words: Chinese on top, English below, as on the boards.
const glossary: Record<string, string> = {
  出口: 'Exit',
  出站: 'Exit',
  站台: 'Platform',
  站厅: 'Concourse',
  地面: 'Street',
  无障碍电梯: 'Accessible Lift',
  铁路换乘: 'Railway',
  游船码头: 'Ferry Pier',
  铁路进站: 'Railway Departures',
  号口: 'Exit',
};
const lineColour = (id: number) => (id === 2 ? hubLine.color : (lines.find((l) => l.id === id)?.color ?? '#888'));

/** Rounded square in the line colour with a white numeral. */
export function chip(g: CanvasRenderingContext2D, id: number, x: number, y: number, s: number) {
  g.fillStyle = lineColour(id);
  g.beginPath();
  g.roundRect(x, y - s / 2, s, s, s * 0.16);
  g.fill();
  g.fillStyle = '#fff';
  g.font = '700 ' + Math.round(s * 0.78) + 'px ' + FONT;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(id), x + s / 2, y + s * 0.04);
}

type Item =
  | { kind: 'arrow'; c: string; exit: boolean }
  | { kind: 'line'; ids: number[] }
  | { kind: 'pair'; cn: string; en: string; exit: boolean; big?: boolean }
  | { kind: 'rule' };

const ARROWS = '↑↓←→↗↖↘↙';
const ascii = (w: string) => /^[\x20-\x7e’]+$/.test(w);
const exitWord = (w: string) => w === '出口' || w === '出站' || w === '号口';

function parse(text: string): Item[] {
  const words = text.split(/\s+/).filter(Boolean);
  const items: Item[] = [];
  const exitSign = words.some(exitWord) && !words.includes('号线');
  for (let i = 0; i < words.length; i++) {
    const w = words[i],
      next = words[i + 1];
    if (ARROWS.includes(w)) items.push({ kind: 'arrow', c: w, exit: exitSign });
    else if (w === '·' || w === '/' || w === '|') items.push({ kind: 'rule' });
    else if (/^\d$/.test(w) && next === '号线') {
      items.push({ kind: 'line', ids: [Number(w)] });
      i++;
    } else if (/^[\dA-Za-z]{1,3}$/.test(w) && next === '号口') {
      items.push({ kind: 'pair', cn: w, en: '', exit: true, big: true });
      items.push({ kind: 'pair', cn: '号口', en: 'Exit', exit: true });
      i++;
    } else if (/^[\dA-Za-z]{1,3}$/.test(w)) items.push({ kind: 'pair', cn: w, en: '', exit: exitSign, big: true });
    else if (ascii(w)) {
      // A run of English words: the subtitle of the word before it, or a line of its own.
      let en = w;
      while (words[i + 1] && ascii(words[i + 1]) && !/^[\dA-Za-z]{1,3}$/.test(words[i + 1])) en += ' ' + words[++i];
      const last = items.at(-1);
      if (last?.kind === 'pair' && last.en === en) continue;
      if (last?.kind === 'pair' && !last.en && !last.big) last.en = en;
      else items.push({ kind: 'pair', cn: '', en, exit: false });
    } else {
      const exit = exitWord(w);
      if (exit && items.length && items.at(-1)!.kind !== 'rule' && items.at(-1)!.kind !== 'arrow' && !exitSign)
        items.push({ kind: 'rule' });
      items.push({
        kind: 'pair',
        cn: w,
        en: glossary[w] ?? pinyin[w] ?? '',
        exit: exit || exitSign,
      });
    }
  }
  return items;
}

/** Paint one hanging board onto a canvas of any size. */
export function paintBoard(g: CanvasRenderingContext2D, text: string, w: number, h: number) {
  g.fillStyle = BOARD;
  g.fillRect(0, 0, w, h);
  // A thin lighter frame, the aluminium edge of the lightbox.
  g.strokeStyle = '#4a4d55';
  g.lineWidth = Math.max(2, h * 0.025);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
  const items = parse(text);
  const cnSize = h * 0.4,
    enSize = h * 0.2,
    gap = h * 0.22;
  const font = (n: number, weight = 600) => (g.font = weight + ' ' + Math.round(n) + 'px ' + FONT);
  const widthOf = (it: Item) => {
    if (it.kind === 'arrow') return h * 0.52;
    if (it.kind === 'rule') return h * 0.06;
    if (it.kind === 'line') {
      font(cnSize * 0.62);
      return it.ids.length * h * 0.6 + h * 0.08 + Math.max(g.measureText('号线').width, h * 0.62);
    }
    font(it.big ? h * 0.7 : cnSize);
    const a = g.measureText(it.cn).width;
    font(enSize, 500);
    return Math.max(a, it.en ? g.measureText(it.en).width : 0);
  };
  const widths = items.map(widthOf);
  const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, items.length - 1);
  const room = w - h * 0.5;
  const k = Math.min(1, room / total);
  g.save();
  g.translate(h * 0.25, h / 2);
  g.scale(k, k);
  let x = 0;
  g.textBaseline = 'middle';
  items.forEach((it, i) => {
    const ink = 'exit' in it && it.exit ? EXIT_INK : '#fff';
    if (it.kind === 'arrow') {
      g.fillStyle = ink;
      g.font = '700 ' + Math.round(h * 0.62) + 'px ' + FONT;
      g.textAlign = 'center';
      g.fillText(it.c, x + widths[i] / 2, h * 0.02);
    } else if (it.kind === 'rule') {
      g.fillStyle = '#8b8e94';
      g.fillRect(x, -h * 0.32, Math.max(2, h * 0.02), h * 0.64);
    } else if (it.kind === 'line') {
      const s = h * 0.56;
      it.ids.forEach((id, j) => chip(g, id, x + j * h * 0.6, 0, s));
      const tx = x + it.ids.length * h * 0.6 + h * 0.08;
      g.fillStyle = '#fff';
      g.textAlign = 'left';
      font(cnSize * 0.62);
      g.fillText('号线', tx, -h * 0.12);
      font(enSize * 0.95, 500);
      g.fillText('Line ' + it.ids.join('&'), tx, h * 0.2);
    } else {
      g.fillStyle = ink;
      g.textAlign = 'left';
      if (it.big) {
        font(h * 0.7, 700);
        g.fillText(it.cn, x, h * 0.03);
      } else if (!it.cn) {
        font(enSize * 1.25, 500);
        g.fillText(it.en, x, 0);
      } else {
        font(cnSize);
        g.fillText(it.cn, x, it.en ? -h * 0.1 : 0);
        if (it.en) {
          font(enSize, 500);
          g.fillText(it.en, x, h * 0.25);
        }
      }
    }
    x += widths[i] + gap;
  });
  g.restore();
}
