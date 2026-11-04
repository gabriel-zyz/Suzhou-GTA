import * as THREE from 'three';
import { FIND_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';

// What the grid sweep found along the streets that the town had no piece for (ISSUES B115, docs/sweep.md; the user,
// 11-04: everything seen on the streets goes in, design doc or not), from world.finds (FIND_STRIDE numbers each:
// ax, ay, bx, by, kind, n, h; the piece runs a→b with the street on its right):
// - a printed hoarding (公益围挡, 北园路 2019): steel-framed panels 2.4 m tall printed with the city's public-service
//   pictures (a cartoon town under 文明城市, 非机动车有序停放 with a cyclist, an ink-wash 姑苏, 垃圾分类…), one picture
//   every 6 m, a white cap rail, the back plain grey sheet on posts; n picks the first picture;
// - a plain hoarding: dark green panels under a white band over a striped foot, or blue profiled sheet (n);
// - a big advert along a wall over the shutters (锦帆路 2019: 国家公益彩票 / 体育彩票 painted on a board the length of
//   a row of sheds), its foot h metres up; n picks the advert;
// - a vegetable stall (新春巷 2016): crates of greens, tomatoes, potatoes on low trestles under a striped tarp on poles,
//   a stool, a scale; n picks the produce;
// - a red cloth banner (横幅, 阔巷 2019) tied along a wall h metres up, white words on it; n picks the words;
// - a school's or estate's front (元和路 2019): grey brick below a white wave of coping between square stone piers
//   with a lamp ball on each, black iron railings over it;
// - a memorial archway (牌坊) in pale granite, or a timber archway (牌楼) with flying eaves under grey tiles (n 1), across
//   a→b (干将东路's river belt by 宫巷, 全景 2019-04 and 2021-04);
// - a granite balustrade along a waterside terrace (the same);
// - (B116, the first ten cells again) a picture painted on a wall (墙绘, 菉葭巷), its foot h up, n the picture; a row of
//   glass notice cases under a tiled eave on a wall (宣传栏, 碧凤坊一弄, 肖家巷); a hoarding-style advert on a frame
//   across a road over a tunnel's mouth (干将东路 at 乐桥), a→b across, h its foot; a string of pennants (察院场北).
// - (E3, B123) a covered walkway (长廊) along the back of a pavement by the river (临顿路 2019): red timber posts in two
//   rows, a grey tiled gable roof, a whitewashed back wall hung with pictures, a bench along it; it reaches 1.3 m from
//   the line toward the street (narrower than the real one: the compact map's pavement is 3.5 m and people walk past
//   its posts, not between them).
// Low polygons; the pictures painted on one canvas when the game loads; Lambert.

export const FindKind = { HoardArt: 0, Hoard: 1, WallAd: 2, Stall: 3, Banner: 4, RailWall: 5, Archway: 6, Balustrade: 7, WallArt: 8, WallCase: 9, Gantry: 10, Pennants: 11, Corridor: 12 } as const;

const W = 2048, H = 2048;
type Rect = [number, number, number, number];
/** Hoarding pictures: 6 cells 512 x 256 (rows 0-511); the plain sheets and the white cell after them. Adverts and banners: 1024 x 128 cells from row 512 (0-3 adverts, 4-7 banners, 8- more adverts). */
const MURALS = 6, ADS = 4, BANNERS = 4;
/** The adverts after the banners (B116): 8 welfare lottery, 9 a fashion poster, 10 a property advert, 11 the notice cases' glass, 12 the gantry's. */
const MORE_ADS = 5, AD_LOTTERY = 8, AD_CASES = 11, AD_GANTRY = 12;
const muralCell = (k: number): Rect => { const x = (k % 4) * 512, y = Math.floor(k / 4) * 256; return [x, y, 512, 256]; };
const adCell = (k: number): Rect => [(k % 2) * 1024, 512 + Math.floor(k / 2) * 128, 1024, 128];
const PLAIN: Record<string, Rect> = { green: [1024, 256, 256, 256], blue: [1280, 256, 256, 256], sheet: [1536, 256, 256, 256], white: [1984, 448, 32, 32] };
const uv = ([x, y, w, h]: Rect): Rect => [(x + 1) / W, 1 - (y + h - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H];
const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';

function paint(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  let s = 4211;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  const text = (t: string, x: number, y: number, size: number, color: string, maxW: number, font = HEI, weight = 800, align: CanvasTextAlign = 'center') => {
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    let px = size;
    g.font = `${weight} ${px}px ${font}`;
    while (px > 8 && g.measureText(t).width > maxW) g.font = `${weight} ${(px -= 1)}px ${font}`;
    g.fillText(t, x, y);
  };
  /** Weather on a print outdoors: faded, a dirty foot, streaks, a few torn corners. */
  const weather = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(x, y, w, h);
    const grad = g.createLinearGradient(0, y + h * 0.65, 0, y + h);
    grad.addColorStop(0, 'rgba(70,60,40,0)');
    grad.addColorStop(1, 'rgba(70,60,40,0.35)');
    g.fillStyle = grad;
    g.fillRect(x, y + h * 0.65, w, h * 0.35);
    for (let i = 0; i < w / 14; i++) { g.fillStyle = `rgba(60,50,35,${0.04 + r() * 0.06})`; g.fillRect(x + r() * w, y + r() * h * 0.5, 1 + r() * 2, 10 + r() * h * 0.5); }
    for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(230,228,220,0.9)'; const cx = x + r() * w, cy = y + h * (0.2 + r() * 0.6); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 6 + r() * 10, cy + 3); g.lineTo(cx + 2, cy + 8 + r() * 8); g.fill(); }
  };
  const building = (x: number, y: number, w: number, h: number, col: string) => {
    g.fillStyle = col; g.fillRect(x, y - h, w, h);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (let wy = y - h + 8; wy < y - 10; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 12) g.fillRect(wx, wy, 6, 7);
  };
  // The hoarding pictures.
  for (let k = 0; k < MURALS; k++) {
    const [x, y, w, h] = muralCell(k);
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (k === 0) {
      // A cartoon town under a blue sky, 创建文明城市.
      const sky = g.createLinearGradient(0, y, 0, y + h); sky.addColorStop(0, '#7cc3ee'); sky.addColorStop(1, '#d9f0fb');
      g.fillStyle = sky; g.fillRect(x, y, w, h);
      g.fillStyle = '#8cc45a'; g.beginPath(); g.moveTo(x, y + 190); g.quadraticCurveTo(x + 140, y + 150, x + 300, y + 182); g.quadraticCurveTo(x + 420, y + 160, x + w, y + 178); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
      const cols = ['#f2a63a', '#e8615a', '#5aa0d8', '#f4d24a', '#9a6fc8', '#55b48c', '#f08bb4'];
      for (let bx = x + 8; bx < x + w - 30; bx += 34 + r() * 20) building(bx, y + 200, 28 + r() * 22, 50 + r() * 70, cols[Math.floor(r() * cols.length)]);
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x, y + 240); g.quadraticCurveTo(x + 260, y + 205, x + w, y + 236); g.lineTo(x + w, y + 248); g.quadraticCurveTo(x + 260, y + 218, x, y + 252); g.fill();
      g.fillStyle = '#c8261e'; g.fillRect(x + 24, y + 18, 300, 54);
      text('创建文明城市', x + 174, y + 45, 40, '#ffffff', 280);
      text('共建美好家园', x + 410, y + 45, 30, '#c8261e', 170);
    } else if (k === 1) {
      // 非机动车有序停放: purple to white, a cyclist.
      const bg = g.createLinearGradient(x, 0, x + w, 0); bg.addColorStop(0, '#6a4aa8'); bg.addColorStop(0.55, '#b9a6e0'); bg.addColorStop(1, '#f4f1fb');
      g.fillStyle = bg; g.fillRect(x, y, w, h);
      text('非机动车', x + 150, y + 80, 56, '#ffffff', 260);
      text('有序停放', x + 150, y + 150, 56, '#ffe14a', 260);
      text('文明出行 从我做起', x + 150, y + 210, 22, '#ffffff', 260, HEI, 600);
      g.strokeStyle = '#2b2350'; g.lineWidth = 7;
      for (const cx of [x + 330, x + 450]) { g.beginPath(); g.arc(cx, y + 190, 40, 0, Math.PI * 2); g.stroke(); }
      g.beginPath(); g.moveTo(x + 330, y + 190); g.lineTo(x + 380, y + 120); g.lineTo(x + 440, y + 120); g.lineTo(x + 450, y + 190); g.moveTo(x + 380, y + 120); g.lineTo(x + 395, y + 190); g.lineTo(x + 440, y + 120); g.stroke();
      g.fillStyle = '#2f8fd8'; g.beginPath(); g.arc(x + 400, y + 62, 16, 0, Math.PI * 2); g.fill();
      g.fillRect(x + 386, y + 78, 26, 40);
    } else if (k === 2) {
      // An ink-wash 姑苏: misty hills, white walls under dark roofs, a pagoda, 人间天堂.
      g.fillStyle = '#efeee8'; g.fillRect(x, y, w, h);
      for (const [hy, a] of [[150, 0.18], [175, 0.3]] as [number, number][]) { g.fillStyle = `rgba(60,70,70,${a})`; g.beginPath(); g.moveTo(x, y + hy); for (let t = 0; t <= w; t += 32) g.lineTo(x + t, y + hy - 20 - Math.sin(t / 50 + hy) * 22 - r() * 10); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill(); }
      g.fillStyle = '#3a3e40'; for (let t = 0; t < 7; t++) { g.fillRect(x + 360 + 6 - t, y + 70 + t * 16, 22 + 2 * t - 12, 12); g.fillRect(x + 352 - t * 1.5, y + 80 + t * 16, 40 + t * 3, 4); }
      for (let bx = x + 20; bx < x + w - 60; bx += 70 + r() * 30) { g.fillStyle = '#fbfaf6'; g.fillRect(bx, y + 190, 60, 40); g.fillStyle = '#2f3336'; g.beginPath(); g.moveTo(bx - 6, y + 192); g.lineTo(bx + 30, y + 176); g.lineTo(bx + 66, y + 192); g.fill(); }
      g.fillStyle = 'rgba(110,150,160,0.35)'; g.fillRect(x, y + 232, w, 24);
      text('人间天堂', x + 120, y + 70, 52, '#8c1f1a', 220, KAI, 700);
      text('魅力姑苏', x + 120, y + 128, 40, '#2f3336', 220, KAI, 700);
    } else if (k === 3) {
      // 垃圾分类: green, the four bins.
      g.fillStyle = '#3c9a52'; g.fillRect(x, y, w, h);
      g.fillStyle = '#f4f8ee'; g.fillRect(x + 16, y + 16, w - 32, h - 32);
      text('垃圾分类 你我同行', x + w / 2, y + 52, 40, '#2f7d43', 440);
      [['#2f7d43', '厨余'], ['#52575c', '其他'], ['#1f5fa0', '可回收'], ['#c0392b', '有害']].forEach(([col, t], i) => {
        const bx = x + 50 + i * 110;
        g.fillStyle = col; g.fillRect(bx, y + 100, 80, 110); g.fillRect(bx - 4, y + 92, 88, 12);
        text(t, bx + 40, y + 160, 22, '#ffffff', 72);
      });
    } else if (k === 4) {
      // 礼让行人: blue, a zebra crossing, a walking figure.
      g.fillStyle = '#1f5aa8'; g.fillRect(x, y, w, h);
      g.fillStyle = '#ffffff'; for (let t = 0; t < 7; t++) { g.beginPath(); g.moveTo(x + 250 + t * 34, y + 160); g.lineTo(x + 272 + t * 34, y + 160); g.lineTo(x + 262 + t * 40, y + 240); g.lineTo(x + 236 + t * 40, y + 240); g.fill(); }
      g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(x + 380, y + 72, 16, 0, Math.PI * 2); g.fill(); g.fillRect(x + 368, y + 90, 24, 44);
      g.strokeStyle = '#ffd23a'; g.lineWidth = 9; g.beginPath(); g.moveTo(x + 372, y + 132); g.lineTo(x + 356, y + 160); g.moveTo(x + 388, y + 132); g.lineTo(x + 404, y + 160); g.stroke();
      text('车让人', x + 130, y + 70, 50, '#ffffff', 220);
      text('人守规', x + 130, y + 132, 50, '#ffd23a', 220);
      text('文明出行 礼让斑马线', x + 130, y + 196, 20, '#e6eefa', 230, HEI, 600);
    } else {
      // 保护环境: green hills under a pale sky, the slogan in white.
      const sky = g.createLinearGradient(0, y, 0, y + h); sky.addColorStop(0, '#bfe3f2'); sky.addColorStop(1, '#eaf6f0');
      g.fillStyle = sky; g.fillRect(x, y, w, h);
      for (const [hy, col] of [[150, '#6fb46a'], [190, '#4f9a52'], [222, '#3f8746']] as [number, string][]) { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + hy); for (let t = 0; t <= w; t += 24) g.lineTo(x + t, y + hy - Math.sin(t / 70 + hy) * 18); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 30, y + 30, 330, 70);
      text('保护环境 人人有责', x + 195, y + 65, 36, '#ffffff', 310);
    }
    g.restore();
    weather(x, y, w, h);
  }
  // The adverts along the walls.
  for (let k = 0; k < ADS; k++) {
    const [x, y, w, h] = adCell(k);
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (k === 0) {
      // 国家公益彩票 / 体育彩票 (锦帆路 2019): sky blue, clouds, the red name, the blue line.
      const sky = g.createLinearGradient(0, y, 0, y + h); sky.addColorStop(0, '#4a9ad8'); sky.addColorStop(1, '#bfe2f6');
      g.fillStyle = sky; g.fillRect(x, y, w, h);
      for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(x + r() * w, y + 20 + r() * 80, 30 + r() * 40, 10 + r() * 8, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#1d5fae'; g.beginPath(); g.arc(x + 70, y + 64, 44, 0, Math.PI * 2); g.fill();
      text('体彩', x + 70, y + 64, 30, '#ffffff', 70);
      text('天天体育彩票', x + 260, y + 40, 34, '#c8261e', 280);
      text('国家公益彩票', x + 560, y + 70, 64, '#c8261e', 420);
      text('乐善人生 公益体彩', x + 880, y + 64, 30, '#1d4f8f', 240);
    } else if (k === 1) {
      g.fillStyle = '#b8231c'; g.fillRect(x, y, w, h);
      text('专修 空调 冰箱 洗衣机 热水器', x + 420, y + 50, 52, '#ffffff', 760);
      text('上门服务 电话 0512-6***', x + 420, y + 100, 26, '#ffe14a', 600);
    } else if (k === 2) {
      g.fillStyle = '#1f4f9a'; g.fillRect(x, y, w, h);
      text('烟酒 副食品 批发零售', x + 512, y + 64, 64, '#ffd23a', 900);
    } else {
      g.fillStyle = '#f2d23c'; g.fillRect(x, y, w, h);
      text('高价回收 旧空调 旧电脑 废旧金属', x + 512, y + 64, 54, '#1d1d1d', 940);
    }
    g.restore();
    weather(x, y, w, h);
  }
  // The red banners: white (or yellow) words on red cloth, a darker hem, creases.
  const SLOGANS = ['同心同德 专项治理 群策群力 共建平安', '创建全国文明城市 共建美好幸福家园', '文明出行 礼让行人 安全第一', '垃圾分类 从我做起 人人参与'];
  for (let k = 0; k < BANNERS; k++) {
    const [x, y, w, h] = adCell(ADS + k);
    g.fillStyle = '#d0281f'; g.fillRect(x, y, w, h);
    g.fillStyle = '#a81c16'; g.fillRect(x, y, w, 8); g.fillRect(x, y + h - 8, w, 8);
    text(SLOGANS[k], x + w / 2, y + h / 2 + 2, 70, k % 2 ? '#ffe14a' : '#ffffff', w - 60);
    for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.06})`; g.fillRect(x + r() * w, y, 3 + r() * 10, h); }
  }
  // The adverts after the banners (B116).
  for (let k = 0; k < MORE_ADS; k++) {
    const [x, y, w, h] = adCell(AD_LOTTERY + k);
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (k === 0) {
      g.fillStyle = '#c8261e'; g.fillRect(x, y, w, h);
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + 70, y + 64, 44, 0, Math.PI * 2); g.fill();
      text('福', x + 70, y + 66, 50, '#c8261e', 70);
      text('中国福利彩票', x + 420, y + 50, 70, '#ffffff', 560);
      text('CHINA WELFARE LOTTERY   第 32050233 投注站', x + 420, y + 104, 24, '#ffe7a0', 600, HEI, 600);
    } else if (k === 1) {
      const bg = g.createLinearGradient(x, 0, x + w, 0); bg.addColorStop(0, '#1d1d22'); bg.addColorStop(1, '#5a4a3a');
      g.fillStyle = bg; g.fillRect(x, y, w, h);
      for (let i = 0; i < 4; i++) { const px = x + 80 + i * 240; g.fillStyle = ['#d8b48a', '#c99f7a', '#e2c3a0', '#b88c66'][i]; g.beginPath(); g.ellipse(px, y + 34, 16, 20, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = ['#2a2a2a', '#c23a30', '#f2f2ee', '#3a6fb8'][i]; g.fillRect(px - 26, y + 54, 52, 74); }
      text('SPRING NEW ARRIVALS', x + 760, y + 40, 40, '#ffffff', 420);
      text('春季新品 全场 8 折', x + 760, y + 92, 34, '#ffd23a', 420);
    } else if (k === 2) {
      g.fillStyle = '#1d3f6e'; g.fillRect(x, y, w, h);
      g.fillStyle = '#d8c48a'; g.fillRect(x, y + h - 14, w, 14);
      text('姑苏 · 园林里的家', x + 300, y + 52, 52, '#f2e6c8', 520, KAI, 700);
      text('城央 稀缺 臻品 新苏式院墅  热线 0512-6***', x + 700, y + 96, 26, '#ffffff', 620, HEI, 600);
    } else if (k === 3) {
      g.fillStyle = '#5a4a3a'; g.fillRect(x, y, w, h);
      for (let i = 0; i < 6; i++) {
        const px = x + 10 + i * 168;
        g.fillStyle = '#f4f2ea'; g.fillRect(px, y + 10, 156, 108);
        g.fillStyle = ['#c8261e', '#1f5fa0', '#2e7d3c'][i % 3]; g.fillRect(px + 6, y + 16, 144, 18);
        text(['社会主义核心价值观', '垃圾分类', '文明家庭', '防诈骗', '健康生活', '邻里守望'][i], px + 78, y + 25, 13, '#ffffff', 136);
        g.fillStyle = 'rgba(40,40,40,0.5)'; for (let l = 0; l < 6; l++) g.fillRect(px + 12, y + 44 + l * 11, 70 + r() * 60, 3);
        g.fillStyle = 'rgba(200,220,235,0.35)'; g.fillRect(px, y + 10, 156, 108);
      }
    } else {
      g.fillStyle = '#e8eef4'; g.fillRect(x, y, w, h);
      g.fillStyle = '#1f5fa0'; g.fillRect(x, y, 260, h);
      text('净界', x + 130, y + 64, 70, '#ffffff', 220);
      text('全新一代 高效净水科技', x + 620, y + 50, 52, '#1f3f6e', 640);
      text('全城热销 · 品质生活', x + 620, y + 102, 26, '#3a4a5a', 520, HEI, 600);
    }
    g.restore();
    weather(x, y, w, h);
  }
  // Plain hoarding: green panels, white band, striped foot; blue profiled sheet; the grey back sheet.
  {
    const [x, y, w, h] = PLAIN.green;
    g.fillStyle = '#1f5a3a'; g.fillRect(x, y, w, h);
    for (let k = 0; k < w; k += 32) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + k, y, 2, h); }
    g.fillStyle = '#e9ebe6'; g.fillRect(x, y, w, 24);
    for (let k = -32; k < w; k += 32) {
      for (const [dx, col] of [[0, '#f2c21b'], [16, '#1a1a1a']] as [number, string][]) { g.fillStyle = col; g.beginPath(); g.moveTo(x + k + dx, y + h); g.lineTo(x + k + dx + 16, y + h); g.lineTo(x + k + dx + 36, y + h - 28); g.lineTo(x + k + dx + 20, y + h - 28); g.fill(); }
    }
    text('文明施工 安全第一', x + w / 2, y + 120, 26, '#e9ebe6', 220);
    weather(x, y, w, h);
  }
  {
    const [x, y, w, h] = PLAIN.blue;
    for (let k = 0; k < w; k += 16) { const gr = g.createLinearGradient(x + k, 0, x + k + 16, 0); gr.addColorStop(0, '#1d4f9a'); gr.addColorStop(0.5, '#3f78c4'); gr.addColorStop(1, '#1d4f9a'); g.fillStyle = gr; g.fillRect(x + k, y, 16, h); }
    weather(x, y, w, h);
  }
  {
    const [x, y, w, h] = PLAIN.sheet;
    g.fillStyle = '#9da19f'; g.fillRect(x, y, w, h);
    for (let k = 0; k < w; k += 12) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + k, y, 2, h); }
    weather(x, y, w, h);
  }
  const t = releaseCanvasAfterUpload(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

class Batch {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: Rect = PLAIN.white): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), nr = g.getAttribute('normal'), t = g.getAttribute('uv');
    const [u0, v0, u1, v1] = uv(cell);
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.n.fromBufferAttribute(nr, i).applyMatrix3(this.nm).normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
      const u = t ? t.getX(i) : 0.5, w = t ? t.getY(i) : 0.5;
      this.uv.push(u0 + u * (u1 - u0), v0 + w * (v1 - v0));
      this.col.push(color.r, color.g, color.b);
    }
  }
  get empty(): boolean { return !this.pos.length; }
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

const C = (h: string) => new THREE.Color(h);
const COLOR = {
  white: C('#ffffff'), frame: C('#5d6164'), rail: C('#e4e4df'), post: C('#7f8386'), board: C('#4a4e52'),
  brick: C('#6f7378'), coping: C('#f2f1ec'), pier: C('#b9b5ac'), iron: C('#232426'), ball: C('#e8dfc0'), granite: C('#c2bdb2'),
  tiles: C('#3b3f44'), timber: C('#7a2e22'), crate: C('#3f7fc0'), crateRed: C('#c8402e'), trestle: C('#6b5a46'), tarpPole: C('#9a9c9e'), stool: C('#d23b2c'), scale: C('#dcdcd6'),
};
/** What heaps in the crates: greens, tomatoes, potatoes, carrots, cabbages, oranges. */
const PRODUCE = ['#4e8c2e', '#c8352a', '#b48a52', '#e2742a', '#9cc46a', '#e8a42a', '#3f7a26', '#d9cf8a'].map(C);
/** The tarps' stripes (彩条布): red, white, blue. */
const TARP = [C('#c23a30'), C('#eeeeea'), C('#2f62b0')];
/** Pieces are merged per tile this big, so the frustum culls the far ones. */
const TILE = 300;

/** `owners`: for each side in `colliders`, its find's start in world.finds (the checks, ISSUES B118). */
export function buildStreetFinds(world: WorldData, terrain: Terrain, anisotropy: number): { group: THREE.Group; colliders: number[]; owners: number[] } {
  const group = new THREE.Group();
  group.name = 'streetFinds';
  const data = world.finds ?? [];
  const colliders: number[] = [], owners: number[] = [];
  if (!data.length) return { group, colliders, owners };
  const tiles = new Map<string, Batch>();
  const up = new THREE.Vector3(0, 1, 0), base = new THREE.Matrix4(), m = new THREE.Matrix4(), t = new THREE.Matrix4();
  const at = (x: number, y: number, z: number) => m.copy(base).multiply(t.makeTranslation(x, y, z));
  const S = FIND_STRIDE;
  const counts = new Array(13).fill(0);
  for (let i = 0; i + S - 1 < data.length; i += S) {
    while (owners.length * 5 < colliders.length) owners.push(i - S);
    const [ax, ay, bx, by, kind, n, hh] = data.slice(i, i + S);
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.3) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L;
    const key = `${Math.floor(ax / TILE)},${Math.floor(ay / TILE)}`;
    const b = tiles.get(key) ?? new Batch();
    tiles.set(key, b);
    const z = Math.min(terrain.heightAt(ax, ay, 0), terrain.heightAt(bx, by, 0));
    // Local frame: x along a→b, z out of the front (the street, to the right of a→b), y up. Scene x = map x, z = -map y.
    base.makeRotationAxis(up, Math.atan2(uy, ux)).setPosition(ax, z, -ay);
    const P = (lx: number, lz: number) => [ax + ux * lx + uy * lz, ay + uy * lx - ux * lz];
    const solid = (x0: number, z0: number, x1: number, z1: number, top: number) => colliders.push(...P(x0, z0), ...P(x1, z1), top);
    counts[kind]++;
    if (kind === FindKind.HoardArt || kind === FindKind.Hoard) {
      // Panels on posts every 2 m (a picture spans three), a cap rail on top; the back is plain sheet.
      const HH = hh || 2.4, pics = kind === FindKind.HoardArt;
      const plain = n === 1 ? PLAIN.blue : PLAIN.green;
      for (let s0 = 0; s0 < L - 0.05; s0 += 6) {
        const w = Math.min(6, L - s0), k = (n + Math.round(s0 / 6)) % MURALS;
        const cell: Rect = pics ? (() => { const [x, y, cw, ch] = muralCell(k); return [x, y, (cw * w) / 6, ch] as Rect; })() : plain;
        b.add(new THREE.PlaneGeometry(w, HH - 0.12), at(s0 + w / 2, (HH - 0.12) / 2 + 0.02, 0.03), COLOR.white, cell);
        b.add(new THREE.PlaneGeometry(w, HH - 0.12).rotateY(Math.PI), at(s0 + w / 2, (HH - 0.12) / 2 + 0.02, -0.03), COLOR.white, PLAIN.sheet);
      }
      for (let s0 = 0; s0 <= L + 0.01; s0 += 2) b.add(new THREE.BoxGeometry(0.06, HH, 0.06), at(Math.min(s0, L), HH / 2, -0.07), COLOR.post);
      b.add(new THREE.BoxGeometry(L, 0.1, 0.12), at(L / 2, HH - 0.05, 0), pics ? COLOR.rail : COLOR.frame);
      b.add(new THREE.BoxGeometry(L, 0.08, 0.1), at(L / 2, 0.04, 0), COLOR.frame);
      solid(0, 0, L, 0, HH);
    } else if (kind === FindKind.WallAd) {
      // A board on the wall over the shutters, its foot hh up, 1.8 m tall, in a thin steel frame; a negative hh: standing
      // on two posts of its own (no wall where it was seen, B116).
      // (n 0-3 the first adverts, 8- the later ones, B116.)
      const v0 = Math.abs(hh) || 3, BH = 1.8, k = n >= AD_LOTTERY ? n : n % ADS;
      if (hh < 0) for (const x of [0.2, L - 0.2]) { b.add(new THREE.BoxGeometry(0.12, v0 + BH, 0.12), at(x, (v0 + BH) / 2, -0.06), COLOR.frame); colliders.push(...P(x - 0.1, -0.15), ...P(x + 0.1, 0.05), v0); }
      b.add(new THREE.BoxGeometry(L, BH + 0.1, 0.08), at(L / 2, v0 + BH / 2, 0.04), COLOR.board);
      b.add(new THREE.PlaneGeometry(L - 0.1, BH), at(L / 2, v0 + BH / 2, 0.085), COLOR.white, adCell(k));
    } else if (kind === FindKind.Stall) {
      // Low trestles of crates heaped with produce, a striped tarp on four poles, a stool and a scale.
      let q = (Math.round(ax * 10) * 73856093) ^ (Math.round(ay * 10) * 19349663);
      const rnd = () => ((q = (Math.imul(q, 1103515245) + 12345) >>> 0) / 4294967296);
      const D = 1.1, TH = 0.55;
      for (const lx of [0.15, L - 0.15]) for (const lz of [0.15, D - 0.15]) b.add(new THREE.BoxGeometry(0.05, TH, 0.05), at(lx, TH / 2, lz), COLOR.trestle);
      b.add(new THREE.BoxGeometry(L, 0.04, D), at(L / 2, TH, D / 2), COLOR.trestle);
      for (let cx = 0.35; cx < L - 0.2; cx += 0.62) for (const cz of [0.3, 0.8]) {
        const crate = rnd() < 0.3 ? COLOR.crateRed : COLOR.crate, prod = PRODUCE[(n * 3 + Math.floor(rnd() * PRODUCE.length)) % PRODUCE.length];
        b.add(new THREE.BoxGeometry(0.56, 0.2, 0.44), at(cx, TH + 0.12, cz), crate);
        // The heap: a few lumps over the crate's top.
        for (let e = 0; e < 4; e++) b.add(new THREE.IcosahedronGeometry(0.11 + rnd() * 0.05, 0), at(cx - 0.16 + (e % 2) * 0.32 + (rnd() - 0.5) * 0.06, TH + 0.25 + rnd() * 0.04, cz - 0.1 + Math.floor(e / 2) * 0.2), prod);
      }
      // Crates stacked on the ground at one end.
      for (let e = 0; e < 3; e++) b.add(new THREE.BoxGeometry(0.56, 0.28, 0.44).rotateY((rnd() - 0.5) * 0.3), at(L + 0.35, 0.14 + e * 0.28, 0.35 + (rnd() - 0.5) * 0.1), e % 2 ? COLOR.crateRed : COLOR.crate);
      // The tarp: four poles, a sloping striped sheet falling toward the street.
      const TL = L + 1.0, back = 2.35, front = 2.0;
      for (const lx of [-0.2, L + 0.8]) for (const [lz, ph] of [[-0.1, back], [D + 0.5, front]] as [number, number][]) b.add(new THREE.BoxGeometry(0.04, ph, 0.04), at(lx, ph / 2, lz), COLOR.tarpPole);
      const stripes = 6, slope = Math.atan2(back - front, D + 0.6);
      for (let e = 0; e < stripes; e++) {
        const sw = TL / stripes;
        b.add(new THREE.BoxGeometry(sw, 0.02, D + 0.8).rotateX(-slope), at(-0.2 + sw * (e + 0.5), (back + front) / 2 + 0.02, (D + 0.4) / 2), TARP[e % 3]);
      }
      b.add(new THREE.BoxGeometry(0.3, 0.3, 0.3), at(L * 0.6, 0.15, D + 0.45), COLOR.stool);
      b.add(new THREE.BoxGeometry(0.28, 0.08, 0.22), at(0.3, TH + 0.06, D - 0.1), COLOR.scale);
      solid(-0.1, 0, L + 0.65, 0, 1);
      solid(-0.1, D, L + 0.65, D, 1);
      solid(-0.1, 0, -0.1, D, 1);
      solid(L + 0.65, 0, L + 0.65, D, 1);
    } else if (kind === FindKind.Banner) {
      // Red cloth 0.8 m deep on the wall, its foot hh up; a negative hh: tied between two poles (no wall, B116).
      const v0 = Math.abs(hh) || 2.2, k = ADS + (n % BANNERS);
      if (hh < 0) for (const x of [0, L]) b.add(new THREE.CylinderGeometry(0.03, 0.03, v0 + 0.9, 5), at(x, (v0 + 0.9) / 2, 0), COLOR.frame);
      b.add(new THREE.PlaneGeometry(L, 0.8), at(L / 2, v0 + 0.4, 0.04), COLOR.white, adCell(k));
    } else if (kind === FindKind.RailWall) {
      // Square piers every 3 m, grey brick between rising to a white wave of coping, iron railings above.
      const PH = 1.9, steps = Math.max(1, Math.round(L / 3));
      for (let k = 0; k <= steps; k++) {
        const x = (L * k) / steps;
        b.add(new THREE.BoxGeometry(0.42, PH, 0.42), at(x, PH / 2, 0), COLOR.pier);
        b.add(new THREE.BoxGeometry(0.5, 0.08, 0.5), at(x, PH + 0.04, 0), COLOR.pier);
        b.add(new THREE.SphereGeometry(0.15, 8, 6), at(x, PH + 0.22, 0), COLOR.ball);
        if (k === steps) break;
        const x1 = (L * (k + 1)) / steps, bay = x1 - x;
        // The brick dips in a curve between the piers; a white coping rides its top.
        const segs = 6;
        for (let e = 0; e < segs; e++) {
          const t0 = e / segs, t1 = (e + 1) / segs, top = (t: number) => 0.6 + 0.45 * (2 * t - 1) ** 2;
          const xm = x + bay * (t0 + t1) / 2, h0 = (top(t0) + top(t1)) / 2;
          b.add(new THREE.BoxGeometry(bay / segs + 0.01, h0, 0.3), at(xm, h0 / 2, 0), COLOR.brick);
          b.add(new THREE.BoxGeometry(bay / segs + 0.02, 0.07, 0.36), at(xm, h0 + 0.03, 0), COLOR.coping);
        }
        b.add(new THREE.BoxGeometry(bay - 0.4, 0.04, 0.04), at(x + bay / 2, PH - 0.1, 0), COLOR.iron);
        for (let px = x + 0.35; px < x1 - 0.3; px += 0.14) b.add(new THREE.BoxGeometry(0.02, PH - 0.55, 0.02), at(px, 0.55 + (PH - 0.55) / 2 - 0.05, 0), COLOR.iron);
      }
      solid(0, 0, L, 0, PH);
    } else if (kind === FindKind.Archway) {
      // Across a→b: four posts (three openings), beams and a roof; granite (牌坊) or red timber under grey tiles (牌楼).
      const timber = n === 1, post = timber ? COLOR.timber : COLOR.granite, H = timber ? 5.6 : 5.0;
      const xs = [0, L * 0.3, L * 0.7, L];
      for (const x of xs) {
        b.add(new THREE.BoxGeometry(0.42, H, 0.42), at(x, H / 2, 0), post);
        b.add(new THREE.BoxGeometry(0.75, 0.5, 0.75), at(x, 0.25, 0), COLOR.granite);
      }
      for (const [x0, x1, v] of [[0, L, H - 1.3], [xs[1], xs[2], H - 0.4], [0, xs[1], H - 0.75], [xs[2], L, H - 0.75]] as [number, number, number][]) {
        b.add(new THREE.BoxGeometry(x1 - x0 + 0.5, 0.35, 0.36), at((x0 + x1) / 2, v, 0), post);
      }
      // Roofs over the middle and the sides: flared hips of grey tiles (timber) or stone caps (granite).
      for (const [x0, x1, v, w] of [[xs[1], xs[2], H + 0.1, 1.6], [0, xs[1], H - 0.3, 1.3], [xs[2], L, H - 0.3, 1.3]] as [number, number, number, number][]) {
        const len = x1 - x0 + (timber ? 1.4 : 0.7);
        if (timber) {
          for (const s of [1, -1]) b.add(new THREE.BoxGeometry(len, 0.08, w * 0.62).rotateX(s * 0.42), at((x0 + x1) / 2, v + 0.25, s * w * 0.27), COLOR.tiles);
          b.add(new THREE.BoxGeometry(len * 0.9, 0.16, 0.16), at((x0 + x1) / 2, v + 0.5, 0), COLOR.tiles);
          for (const ex of [x0 - 0.7, x1 + 0.7]) b.add(new THREE.ConeGeometry(0.12, 0.6, 4).rotateZ(ex < x0 ? 0.9 : -0.9), at(ex, v + 0.45, 0), COLOR.tiles);
        } else {
          b.add(new THREE.BoxGeometry(len, 0.3, w * 0.6), at((x0 + x1) / 2, v + 0.15, 0), COLOR.granite);
          b.add(new THREE.BoxGeometry(len * 0.8, 0.2, w * 0.35), at((x0 + x1) / 2, v + 0.4, 0), COLOR.granite);
        }
      }
      for (const x of xs) colliders.push(...P(x - 0.25, -0.25), ...P(x + 0.25, 0.25), H);
    } else if (kind === FindKind.WallArt) {
      // A picture painted straight onto the wall: no frame, its foot hh up, 2.2 m tall, the picture repeating along.
      const v0 = hh || 0.4, PH = 2.2;
      for (let s0 = 0; s0 < L - 0.05; s0 += 5) {
        const w = Math.min(5, L - s0), [x, y, cw, ch] = muralCell((n + Math.round(s0 / 5)) % MURALS);
        b.add(new THREE.PlaneGeometry(w, PH), at(s0 + w / 2, v0 + PH / 2, 0.02), COLOR.white, [x, y, (cw * w) / 5, ch]);
      }
    } else if (kind === FindKind.WallCase) {
      // Glass notice cases along a wall, 1.1 m tall from 1.0 m, a dark frame, a little eave of grey tiles over them.
      const v0 = hh || 1.0;
      b.add(new THREE.BoxGeometry(L, 1.2, 0.12), at(L / 2, v0 + 0.55, 0.06), COLOR.board);
      b.add(new THREE.PlaneGeometry(L - 0.1, 1.08), at(L / 2, v0 + 0.55, 0.125), COLOR.white, adCell(AD_CASES));
      b.add(new THREE.BoxGeometry(L + 0.3, 0.06, 0.5).rotateX(-0.35), at(L / 2, v0 + 1.28, 0.22), COLOR.tiles);
    } else if (kind === FindKind.Gantry) {
      // An advert board on a steel frame across the road: two posts at a and b, the board between them hh up.
      const v0 = hh || 5.0, BH = 2.0;
      for (const x of [0, L]) b.add(new THREE.BoxGeometry(0.3, v0 + BH, 0.3), at(x, (v0 + BH) / 2, 0), COLOR.frame);
      b.add(new THREE.BoxGeometry(L, BH, 0.25), at(L / 2, v0 + BH / 2, 0), COLOR.board);
      for (const sd of [1, -1]) b.add(new THREE.PlaneGeometry(L - 0.2, BH - 0.15).rotateY(sd > 0 ? 0 : Math.PI), at(L / 2, v0 + BH / 2, sd * 0.13), COLOR.white, adCell(AD_GANTRY));
      for (const x of [0, L]) colliders.push(...P(x - 0.2, -0.2), ...P(x + 0.2, 0.2), v0 + BH);
    } else if (kind === FindKind.Pennants) {
      // A string of little triangular flags between two poles, sagging, hh up at the poles.
      const v0 = hh || 2.0, nflag = Math.max(2, Math.round(L / 0.45));
      for (const x of [0, L]) b.add(new THREE.CylinderGeometry(0.03, 0.03, v0 + 0.1, 5), at(x, (v0 + 0.1) / 2, 0), COLOR.frame);
      for (let k = 0; k < nflag; k++) {
        const t = (k + 0.5) / nflag, sag = v0 - Math.sin(Math.PI * t) * 0.35, x = t * L;
        const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.15, 0, 0), new THREE.Vector3(0.15, 0, 0), new THREE.Vector3(0, -0.32, 0)]);
        tri.computeVertexNormals();
        b.add(tri, at(x, sag, 0), TARP[k % 3].clone().lerp(C(['#e8b419', '#2e7d3c', '#c23a30'][k % 3]), 0.5));
      }
    } else if (kind === FindKind.Corridor) {
      // Posts every 3 m in two rows (the back one in the wall), beams, a gable of grey tiles over both; the back wall
      // whitewashed to the beams, a picture in each bay, a bench along its foot.
      const D = 1.3, PH = 2.6, bays = Math.max(1, Math.round(L / 3));
      for (let k = 0; k <= bays; k++) {
        const x = (L * k) / bays;
        for (const zz of [0.12, D - 0.15]) b.add(new THREE.BoxGeometry(0.18, PH, 0.18), at(x, PH / 2, zz), COLOR.timber);
        colliders.push(...P(x - 0.12, D - 0.27), ...P(x + 0.12, D - 0.03), PH);
      }
      for (const zz of [0.12, D - 0.15]) b.add(new THREE.BoxGeometry(L + 0.2, 0.22, 0.2), at(L / 2, PH - 0.11, zz), COLOR.timber);
      b.add(new THREE.BoxGeometry(L, PH - 0.22, 0.2), at(L / 2, (PH - 0.22) / 2, 0.0), COLOR.white);
      b.add(new THREE.BoxGeometry(L + 0.1, 0.3, 0.26), at(L / 2, 0.15, 0.0), COLOR.brick);
      for (let k = 0; k < bays; k++) {
        const x0 = (L * k) / bays, w = L / bays - 0.7, [px, py, cw, ch] = muralCell((n + k) % MURALS);
        b.add(new THREE.PlaneGeometry(w, 0.9), at(x0 + L / bays / 2, 1.55, 0.125), COLOR.white, [px, py, cw * 0.5, ch]);
        b.add(new THREE.BoxGeometry(w + 0.12, 1.02, 0.02), at(x0 + L / bays / 2, 1.55, 0.11), COLOR.timber);
      }
      b.add(new THREE.BoxGeometry(L - 0.4, 0.06, 0.34), at(L / 2, 0.45, 0.3), COLOR.timber);
      for (let x = 0.6; x < L - 0.3; x += 1.5) b.add(new THREE.BoxGeometry(0.08, 0.42, 0.26), at(x, 0.21, 0.3), COLOR.timber);
      // The roof: two tiled slopes from a ridge over the middle, eaves 0.4 m past the posts, a ridge capping on top.
      const mid = D / 2, run = mid + 0.4, rise = 0.55, slope = Math.atan2(rise, run), sl = Math.hypot(run, rise);
      for (const sd of [1, -1]) b.add(new THREE.BoxGeometry(L + 0.8, 0.08, sl).rotateX(sd * slope), at(L / 2, PH + rise / 2, mid + sd * run / 2), COLOR.tiles);
      b.add(new THREE.BoxGeometry(L + 0.9, 0.16, 0.18), at(L / 2, PH + rise + 0.04, mid), COLOR.tiles);
      for (const ex of [-0.45, L + 0.45]) b.add(new THREE.ConeGeometry(0.1, 0.5, 4).rotateZ(ex < 0 ? 0.9 : -0.9), at(ex, PH + rise + 0.05, mid), COLOR.tiles);
      solid(0, 0, L, 0, PH);
    } else if (kind === FindKind.Balustrade) {
      // Granite posts every 1.6 m, a rail on top and a plinth below, 0.9 m high.
      for (let x = 0; x <= L + 0.01; x += 1.6) b.add(new THREE.BoxGeometry(0.2, 0.95, 0.2), at(Math.min(x, L), 0.475, 0), COLOR.granite);
      b.add(new THREE.BoxGeometry(L, 0.12, 0.18), at(L / 2, 0.86, 0), COLOR.granite);
      b.add(new THREE.BoxGeometry(L, 0.16, 0.22), at(L / 2, 0.08, 0), COLOR.granite);
      for (let x = 0.4; x < L - 0.2; x += 0.4) b.add(new THREE.BoxGeometry(0.08, 0.6, 0.08), at(x, 0.46, 0), COLOR.granite);
      solid(0, 0, L, 0, 0.95);
    }
  }
  const map = paint(anisotropy);
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
  for (const b of tiles.values()) {
    if (b.empty) continue;
    const mesh = new THREE.Mesh(b.build(), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  while (owners.length * 5 < colliders.length) owners.push(data.length - S);
  console.info(`[streetFinds] hoardings ${counts[0] + counts[1]}, wall adverts ${counts[2]}, stalls ${counts[3]}, banners ${counts[4]}, railed walls ${counts[5]}, archways ${counts[6]}, balustrades ${counts[7]}, wall pictures ${counts[8]}, notice cases ${counts[9]}, gantries ${counts[10]}, pennants ${counts[11]}, walkways ${counts[12]}`);
  return { group, colliders, owners };
}
