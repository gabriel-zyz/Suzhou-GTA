import * as THREE from 'three';
import { churchGate } from './gongxiang';
import { FIND_STRIDE, type WorldData } from './types';
import type { Terrain } from './terrain';
import { releaseAfterUpload, releaseCanvasAfterUpload } from './meshBuilder';
import { WALL_TOP, oldWallDirt } from './realWalls';

// What the grid sweep found along the streets that the town had no piece for (ISSUES B115, docs/sweep.md; the user,
// 11-04: everything seen on the streets goes in, design doc or not), from world.finds (FIND_STRIDE numbers each:
// ax, ay, bx, by, kind, n, h; the piece runs a→b with the street on its right):
// - a printed hoarding (公益围挡, 北园路 2019): steel-framed panels 2.4 m tall printed with the city's public-service
//   pictures (a cartoon town under 文明城市, 非机动车有序停放 with a cyclist, an ink-wash 姑苏, 垃圾分类…), one picture
//   every 6 m, a white cap rail, the back plain grey sheet on posts; n picks the first picture;
// - a plain hoarding: dark green panels under a white band over a striped foot, or blue profiled sheet (n 1); dark green
//   hung with coloured boards and fans (n 2) or with white roundels and squares (n 3) (B3 second re-sweep);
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
// - (B3 re-sweep, 桃花坞大街 2020-03, 2022-09) a direction sign hung from an arm over the road (指路牌): a steel pole at a,
//   the arm reaching to b hh up, the blue board in a grey lattice frame (镂空框架) under its far half, facing along the
//   road both ways; a low whitewashed wall (矮白墙) 1.3 m high under a coping of grey tiles before an estate.
// - (B3 third re-sweep, 大营弄 and 廖家巷 全景 2022-09, 2022-01) a guard booth (岗亭) of black steel with a band of glass
//   round it under a flat overhanging lid, a→b its front; fans (扇面) painted along a whitewashed wall, each its own
//   fan-shaped piece of a landscape picture in a dark outline, h their foot (the wall itself is a yard wall on the same
//   line); a green welded-mesh fence (铁丝网围栏) 1.8 m high on posts round a lawn.
// Low polygons; the pictures painted on one canvas when the game loads; Lambert.

export const FindKind = { HoardArt: 0, Hoard: 1, WallAd: 2, Stall: 3, Banner: 4, RailWall: 5, Archway: 6, Balustrade: 7, WallArt: 8, WallCase: 9, Gantry: 10, Pennants: 11, Corridor: 12, SignArm: 13, LowWall: 14, Booth: 15, Fans: 16, Mesh: 17, Loader: 18, Ivy: 19, DoorHood: 20, MastLamp: 21, SheetRoof: 22, Rubble: 23, TarpTable: 24, WallBits: 25, OuterStair: 26, PoleKit: 27 } as const;

const W = 2048, H = 2048;
type Rect = [number, number, number, number];
/** Hoarding pictures: 6 cells 512 x 256 (rows 0-511); the plain sheets and the white cell after them. Adverts and banners: 1024 x 128 cells from row 512 (0-3 adverts, 4-7 banners, 8- more adverts). */
const MURALS = 6, ADS = 4, BANNERS = 4;
/** The adverts after the banners (B116): 8 welfare lottery, 9 a fashion poster, 10 a property advert, 11 the notice cases' glass, 12 the gantry's;
 * (B3 re-sweep) 13 a blue direction sign, 14 the blue boards about the 桃花坞 quarter's rebuilding (n 14 on a wall advert).
 * (B3 桃花坞大街 road re-sweep) 15 the supermarket's long blue board, 16 the fruit shop's green one, 17 a restaurant's dark red one,
 * 18 and 19 the dark boards of the restaurants east of 中街路: 15 in the last cell of the advert rows, 16-19 in the free band at the
 * foot of the sheet (rows 1792-2047). */
const MORE_ADS = 7, AD_LOTTERY = 8, AD_CASES = 11, AD_GANTRY = 12, AD_DIRECTION = 13, SHOP_BOARDS = [15, 16, 17, 18, 19];
const muralCell = (k: number): Rect => { const x = (k % 4) * 512, y = Math.floor(k / 4) * 256; return [x, y, 512, 256]; };
const adCell = (k: number): Rect => (k >= 16 ? [(k % 2) * 1024, 1792 + Math.floor((k - 16) / 2) * 128, 1024, 128] : [(k % 2) * 1024, 512 + Math.floor(k / 2) * 128, 1024, 128]);
const PLAIN: Record<string, Rect> = { green: [1024, 256, 256, 256], blue: [1280, 256, 256, 256], sheet: [1536, 256, 256, 256], white: [1984, 448, 32, 32] };
/** (B3 second re-sweep) Dark green hoarding hung with things, a 6 m panel each, n 2 and 3: coloured boards and fans
 * close together (桃花桥路 by 平四路, 全景 2022-09 #1); white roundels and squares every so often (中街路, #4). */
const HUNG: Record<number, Rect> = { 2: [0, 1536, 512, 256], 3: [512, 1536, 512, 256], 4: [1536, 1536, 512, 256] };
/** (B3 third re-sweep) The fans' pictures, four cells 256 x 128: peach blossom, an ink-wash town, lotus, hills and a pagoda. */
const fanCell = (k: number): Rect => [1024 + (k % 2) * 256, 1536 + Math.floor((k % 4) / 2) * 128, 256, 128];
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
    } else if (k === 5) {
      // 指路牌 (桃花坞大街 2020-03 #9, #12): white words and arrows on blue, a white rule round the edge.
      g.fillStyle = '#1d4f9e'; g.fillRect(x, y, w, h);
      g.strokeStyle = '#f2f4f6'; g.lineWidth = 5; g.strokeRect(x + 8, y + 8, w - 16, h - 16);
      text('← 桃花桥路', x + 190, y + 50, 40, '#ffffff', 300);
      text('中街路 →', x + 840, y + 50, 40, '#ffffff', 300);
      text('↑ 桃花坞大街', x + 512, y + 50, 40, '#ffffff', 320);
      text('Taohuaqiao Rd     Taohuawu St     Zhongjie Rd', x + 512, y + 100, 20, '#dfe8f4', 900, HEI, 600);
    } else if (k === 6) {
      // The blue boards along the 桃花坞 quarter being rebuilt (中街路 at 桃花坞大街, 2022-09 #18): its name and a slogan.
      g.fillStyle = '#2a63b4'; g.fillRect(x, y, w, h);
      g.fillStyle = '#e9eff7'; g.fillRect(x, y + h - 22, w, 22);
      text('桃花坞历史文化片区', x + 300, y + 52, 50, '#ffffff', 540, KAI, 700);
      text('保护更新 留住乡愁 共建美好家园', x + 740, y + 56, 30, '#ffe58a', 520);
      text('姑苏区 · 桃花坞', x + 512, y + h - 11, 16, '#2a63b4', 400, HEI, 600);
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
  // (B3 桃花坞大街 road re-sweep, 全景 2022-09 #8, #13, #14) The north side's shop boards: 洋河蓝色经典 and 太平洋超市 in white
  // and yellow on one long blue board; 轩豪果业 in yellow on green; 李梅饭店 in gold on dark red.
  for (const k of SHOP_BOARDS) {
    const [x, y, w, h] = adCell(k);
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (k === 15) {
      g.fillStyle = '#1f5fb4'; g.fillRect(x, y, w, h);
      g.fillStyle = '#f2f4f6'; g.fillRect(x, y + 6, w, 4); g.fillRect(x, y + h - 10, w, 4);
      text('洋河蓝色经典', x + 250, y + 66, 58, '#ffffff', 420);
      g.fillStyle = '#e8c23a'; g.beginPath(); g.arc(x + 500, y + 64, 22, 0, Math.PI * 2); g.fill();
      text('太平洋超市', x + 760, y + 66, 64, '#ffffff', 440);
    } else if (k === 16) {
      g.fillStyle = '#5fae2e'; g.fillRect(x, y, w, h);
      g.fillStyle = '#3f8a1e'; g.fillRect(x, y + h - 16, w, 16);
      text('轩豪果业', x + 420, y + 62, 76, '#ffe94a', 560, KAI, 700);
      text('新鲜水果 天天低价', x + 830, y + 66, 28, '#ffffff', 300);
    } else if (k === 18 || k === 19) {
      g.fillStyle = k === 18 ? '#2a2420' : '#3a1c18'; g.fillRect(x, y, w, h);
      g.fillStyle = '#b8964a'; g.fillRect(x, y + 8, w, 3); g.fillRect(x, y + h - 11, w, 3);
      text(k === 18 ? '苏帮菜馆' : '桃坞面馆', x + 330, y + 64, 66, '#e2c27a', 460, KAI, 700);
      text(k === 18 ? '家常小炒 承接宴席' : '红汤面 焖肉面 爆鱼面', x + 760, y + 66, 28, '#efe2c0', 380);
    } else {
      g.fillStyle = '#6e1a16'; g.fillRect(x, y, w, h);
      g.strokeStyle = '#d8b24a'; g.lineWidth = 4; g.strokeRect(x + 10, y + 10, w - 20, h - 20);
      text('李梅饭店', x + 420, y + 64, 70, '#e8c870', 520, KAI, 700);
      text('家常菜 订餐 151****6722', x + 820, y + 66, 26, '#f2e6c8', 300);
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
  // (B3 second re-sweep) The hung hoardings: the plain green with no words, and what is hung on it.
  for (const k of [2, 3]) {
    const [x, y, w, h] = HUNG[k];
    g.fillStyle = '#1f4a34'; g.fillRect(x, y, w, h);
    for (let e = 0; e < w; e += 21) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x + e, y, 2, h); }
    if (k === 2) {
      // Boards of every colour, a fan between some, printed with slogans and pictures, hung at eye height.
      const cols = ['#d23a2c', '#2f6fc0', '#f2c23a', '#e9e4d8', '#3a9a5a', '#c84a8c', '#f08a2a'];
      let bx = x + 6;
      while (bx < x + w - 40) {
        const bw = 52 + r() * 40, col = cols[Math.floor(r() * cols.length)];
        if (r() < 0.3) {
          // A fan (扇面): a white-edged arc band.
          const cx = bx + bw / 2, cy = y + 170;
          g.fillStyle = '#f4efe2'; g.beginPath(); g.arc(cx, cy, 52, Math.PI * 1.15, Math.PI * 1.85); g.arc(cx, cy, 20, Math.PI * 1.85, Math.PI * 1.15, true); g.fill();
          g.fillStyle = col; g.beginPath(); g.arc(cx, cy, 46, Math.PI * 1.2, Math.PI * 1.8); g.arc(cx, cy, 26, Math.PI * 1.8, Math.PI * 1.2, true); g.fill();
        } else {
          g.fillStyle = col; g.fillRect(bx, y + 92, bw, 62);
          g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(bx + 6, y + 100, bw - 12, 8); g.fillRect(bx + 6, y + 114, (bw - 12) * 0.7, 6);
          g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(bx + 6, y + 126, bw - 12, 20);
        }
        bx += bw + 10 + r() * 16;
      }
    } else {
      // A white roundel with a picture, then a white square board, far apart on the green.
      g.fillStyle = '#f2f2ee'; g.beginPath(); g.arc(x + 120, y + 118, 46, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5a9ad0'; g.beginPath(); g.arc(x + 120, y + 118, 36, Math.PI, 0); g.fill();
      g.fillStyle = '#4a8a4e'; g.fillRect(x + 92, y + 118, 56, 14);
      text('桃花坞', x + 120, y + 145, 13, '#2a2a2a', 70);
      g.fillStyle = '#f2f2ee'; g.fillRect(x + 340, y + 78, 84, 78);
      g.fillStyle = '#2f6fa8'; g.fillRect(x + 350, y + 88, 64, 30);
      text('历史文化片区', x + 382, y + 136, 11, '#2a2a2a', 70);
    }
    weather(x, y, w, h);
  }
  // (B3 third re-sweep) The fans' pictures (大营弄's wall, 全景 2022-09 #1–3): pale grounds, soft colours.
  for (let k = 0; k < 4; k++) {
    const [x, y, w, h] = fanCell(k);
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = ['#fbe9ec', '#e4eef2', '#e6f2dc', '#f6eccf'][k]; g.fillRect(x, y, w, h);
    if (k === 0) {
      // Peach blossom (桃花坞): a dark branch, pink flowers.
      g.strokeStyle = '#4a3a30'; g.lineWidth = 5; g.beginPath(); g.moveTo(x + 20, y + 110); g.quadraticCurveTo(x + 110, y + 60, x + 230, y + 40); g.stroke();
      for (let i = 0; i < 26; i++) { g.fillStyle = i % 3 ? '#e98aa6' : '#d2577c'; g.beginPath(); g.arc(x + 40 + r() * 190, y + 30 + r() * 70, 5 + r() * 5, 0, Math.PI * 2); g.fill(); }
    } else if (k === 1) {
      // White walls under dark roofs by the water.
      g.fillStyle = 'rgba(70,80,80,0.25)'; g.beginPath(); g.moveTo(x, y + 60); for (let t = 0; t <= w; t += 20) g.lineTo(x + t, y + 50 - Math.sin(t / 30) * 14); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
      for (let bx = x + 18; bx < x + w - 40; bx += 52) { g.fillStyle = '#fbfaf6'; g.fillRect(bx, y + 70, 40, 28); g.fillStyle = '#33373a'; g.beginPath(); g.moveTo(bx - 5, y + 72); g.lineTo(bx + 20, y + 60); g.lineTo(bx + 45, y + 72); g.fill(); }
      g.fillStyle = 'rgba(90,140,160,0.45)'; g.fillRect(x, y + 100, w, 28);
    } else if (k === 2) {
      // Lotus leaves and a pink flower.
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#5f9a4e' : '#4a8540'; g.beginPath(); g.ellipse(x + 20 + r() * 220, y + 60 + r() * 55, 22, 11, r(), 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#e17aa0'; g.beginPath(); g.arc(x + 128, y + 50, 13, 0, Math.PI * 2); g.fill();
    } else {
      // Blue-green hills and a pagoda.
      for (const [hy, col] of [[70, '#8db6a8'], [95, '#5e927e']] as [number, string][]) { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + hy); for (let t = 0; t <= w; t += 16) g.lineTo(x + t, y + hy - Math.sin(t / 40 + hy) * 14); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill(); }
      g.fillStyle = '#5a4a40'; for (let t = 0; t < 6; t++) g.fillRect(x + 180 - t * 0.5, y + 30 + t * 10, 12 + t, 7);
    }
    g.restore();
  }
  // (B3 third re-sweep) The hoarding on 大营弄's north side (全景 2022-09 #3): dark green, fan-shaped pictures in white
  // edges far apart, one a big view of the town, black and yellow stripes along the foot.
  {
    const [x, y, w, h] = HUNG[4];
    g.fillStyle = '#1f4a34'; g.fillRect(x, y, w, h);
    for (let e = 0; e < w; e += 21) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x + e, y, 2, h); }
    for (const [cx, R, k] of [[x + 110, 70, 1], [x + 360, 96, 3]] as [number, number, number][]) {
      const cy = y + 190, [px, py] = fanCell(k);
      g.save();
      g.beginPath(); g.arc(cx, cy, R, Math.PI * 1.17, Math.PI * 1.83); g.arc(cx, cy, R * 0.4, Math.PI * 1.83, Math.PI * 1.17, true); g.closePath();
      g.fillStyle = '#f4f2ec'; g.fill(); g.clip();
      g.drawImage(c, px, py, 256, 128, cx - R, cy - R, R * 2, R * 0.75);
      g.restore();
      g.strokeStyle = '#f4f2ec'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R, Math.PI * 1.17, Math.PI * 1.83); g.stroke();
    }
    for (let k = -32; k < w; k += 32) {
      for (const [dx, col] of [[0, '#f2c21b'], [16, '#1a1a1a']] as [number, string][]) { g.fillStyle = col; g.beginPath(); g.moveTo(x + k + dx, y + h); g.lineTo(x + k + dx + 16, y + h); g.lineTo(x + k + dx + 36, y + h - 28); g.lineTo(x + k + dx + 20, y + h - 28); g.fill(); }
    }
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
  /** (?real=1) Per vertex: metres up an old wall's face and the wall's height; 0, 0 for everything else. */
  private wear: number[] = [];
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly nm = new THREE.Matrix3();
  /** `wall`: the height of a plastered wall's box (centred on its own origin), which under ?real=1 takes the scanned dirt of years. */
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, cell: Rect = PLAIN.white, wall = 0): void {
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
      if (WALL_TOP) this.wear.push(wall > 0 ? p.getY(i) + wall / 2 : 0, wall);
    }
  }
  get empty(): boolean { return !this.pos.length; }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (WALL_TOP) g.setAttribute('aWear', new THREE.Float32BufferAttribute(this.wear, 2));
    g.computeBoundingSphere();
    return releaseAfterUpload(g);
  }
}

const C = (h: string) => new THREE.Color(h);
const COLOR = {
  white: C('#ffffff'), frame: C('#5d6164'), rail: C('#e4e4df'), post: C('#7f8386'), board: C('#4a4e52'),
  brick: C('#6f7378'), coping: C('#f2f1ec'), pier: C('#b9b5ac'), iron: C('#232426'), ball: C('#e8dfc0'), granite: C('#c2bdb2'),
  lamp: C('#8b9094'), lampGlass: C('#f3f1e4'), sheet: C('#a9a8a0'), sheetDark: C('#8e8d85'), sheetStain: C('#6f6a5e'), rubble: C('#8a7f70'),
  acUnit: C('#dcdcd4'), acFan: C('#3a3c3e'), hoodGreen: C('#3f7f4a'), hoodBlue: C('#5c7a94'), pot: C('#8a4a32'), bamboo: C('#b39a5c'),
  lattice: C('#4c5053'), stair: C('#5b5650'), sleeve: C('#e8601c'), templeYellow: C('#e3b54e'), plinthDark: C('#5d6164'),
  pinkPier: C('#dfae90'), greyTile: C('#8c8a86'), shrub: C('#3e6233'),
  tiles: C('#3b3f44'), timber: C('#7a2e22'), loader: C('#e9a21b'), ivy: C('#3f5f2e'), ivyLight: C('#5b7f3c'), redBrick: C('#8c4a36'), door: C('#5a2620'), glass: C('#5b6a72'), mesh: C('#2f6a3f'), crate: C('#3f7fc0'), crateRed: C('#c8402e'), trestle: C('#6b5a46'), tarpPole: C('#9a9c9e'), stool: C('#d23b2c'), scale: C('#dcdcd6'),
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
  const counts = new Array(28).fill(0);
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
        const crop = ([x, y, cw, ch]: Rect): Rect => [x, y, (cw * w) / 6, ch];
        const cell: Rect = pics ? crop(muralCell(k)) : HUNG[n] ? crop(HUNG[n]) : plain;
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
      // (The shop boards, 15-19, a metre tall: B3 桃花坞大街 road re-sweep.)
      const v0 = Math.abs(hh) || 3, BH = SHOP_BOARDS.includes(n) ? 1.0 : 1.8, k = n >= AD_LOTTERY ? n : n % ADS;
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
    } else if (kind === FindKind.SignArm) {
      // A pole at a, an arm out to b hh up (5.6 m), the board under its far half in a grey lattice frame, facing along the
      // road (the local z) both ways.
      const v0 = hh || 5.6, BH = 1.5, x0 = Math.max(0.6, L * 0.4);
      b.add(new THREE.CylinderGeometry(0.12, 0.15, v0 + 0.4, 8), at(0, (v0 + 0.4) / 2, 0), COLOR.frame);
      b.add(new THREE.BoxGeometry(L + 0.2, 0.16, 0.16), at(L / 2, v0, 0), COLOR.frame);
      if (n === 1) {
        // (B3 桃花坞大街 road re-sweep, 全景 2020-03 #4, 2022-09 #10, #11) A signal mast instead: the arm's far end carries a
        // three-lamp head facing each way along the road, a second one half way; red no-entry boards on the pole at 2.6 m.
        for (const x of [L - 0.3, L * 0.55]) for (const sd of [1, -1]) {
          b.add(new THREE.BoxGeometry(0.34, 1.0, 0.24), at(x, v0 - 0.62, sd * 0.2), COLOR.iron);
          for (const [k, col] of [[0, C('#d8352a')], [1, C('#e8a41e')], [2, C('#2fbf5a')]] as [number, THREE.Color][]) b.add(new THREE.CircleGeometry(0.1, 10).rotateY(sd > 0 ? 0 : Math.PI), at(x, v0 - 0.32 - k * 0.3, sd * 0.325), col);
        }
        for (const [y, w] of [[2.9, 0.6], [2.2, 0.5]] as [number, number][]) b.add(new THREE.BoxGeometry(w, 0.62, 0.05), at(0, y, 0.2), C('#c8261e'));
        b.add(new THREE.BoxGeometry(0.4, 0.06, 0.06), at(0, 2.9, 0.23), COLOR.white);
        colliders.push(...P(-0.2, -0.2), ...P(0.2, 0.2), v0);
        continue;
      }
      // The lattice frame: an outer rectangle, an inner one, short bars between them like a window's tracery.
      const f0 = x0 - 0.35, f1 = L + 0.1, top = v0 - 0.1, bot = v0 - BH - 0.6;
      for (const [u0, u1, y0, y1] of [[f0, f1, top - 0.08, top], [f0, f1, bot, bot + 0.08], [f0, f0 + 0.08, bot, top], [f1 - 0.08, f1, bot, top]] as [number, number, number, number][]) b.add(new THREE.BoxGeometry(u1 - u0, y1 - y0, 0.1), at((u0 + u1) / 2, (y0 + y1) / 2, 0), COLOR.post);
      for (let u = f0 + 0.3; u < f1 - 0.2; u += 0.45) for (const [y0, y1] of [[top - 0.3, top - 0.08], [bot + 0.08, bot + 0.3]] as [number, number][]) b.add(new THREE.BoxGeometry(0.05, y1 - y0, 0.08), at(u, (y0 + y1) / 2, 0), COLOR.post);
      b.add(new THREE.BoxGeometry(f1 - f0 - 0.5, BH, 0.08), at((f0 + f1) / 2, (top + bot) / 2, 0), COLOR.board);
      for (const sd of [1, -1]) b.add(new THREE.PlaneGeometry(f1 - f0 - 0.6, BH - 0.1).rotateY(sd > 0 ? 0 : Math.PI), at((f0 + f1) / 2, (top + bot) / 2, sd * 0.045), COLOR.white, adCell(n === 3 ? 10 : AD_DIRECTION));
      colliders.push(...P(-0.2, -0.2), ...P(0.2, 0.2), v0);
    } else if (kind === FindKind.LowWall) {
      // (n 2: the stretch a scenic gate's own wall stands in, drawn by the gate: scenicGates.ts.)
      if (n === 2) continue;
      // (n 3: 乐群社会堂's railing on 宫巷, church_2019_front_h79 and _SW_h50, B245: square pink brick piers with caps, black
      // iron railings between over a low wall of small grey bricks, a row of shrubs behind; open before the porch's steps,
      // gongxiang.ts churchGate.)
      if (n === 3) {
        const RH = hh || 1.9, BASE = 0.55, gate = churchGate(world);
        let g0 = Infinity, g1 = -Infinity;
        if (gate) {
          const tc = (gate.x - ax) * ux + (gate.y - ay) * uy;
          if (Math.abs((gate.x - ax) * uy - (gate.y - ay) * ux) < 4) { g0 = tc - gate.half; g1 = tc + gate.half; }
        }
        // Runs either side of the gate, piers at their ends and about every 2.6 m.
        const runs = ([[0, Math.min(L, g0)], [Math.max(0, g1), L]] as [number, number][]).filter(([r0, r1]) => r1 - r0 > 0.5);
        for (const [r0, r1] of runs) {
          const steps = Math.max(1, Math.round((r1 - r0) / 2.6));
          for (let k = 0; k <= steps; k++) {
            const x = r0 + ((r1 - r0) * k) / steps;
            b.add(new THREE.BoxGeometry(0.46, RH, 0.46), at(x, RH / 2, 0), COLOR.pinkPier);
            b.add(new THREE.BoxGeometry(0.56, 0.1, 0.56), at(x, RH + 0.05, 0), COLOR.pinkPier);
            b.add(new THREE.BoxGeometry(0.4, 0.14, 0.4), at(x, RH + 0.17, 0), COLOR.pinkPier);
            if (k === steps) break;
            const x1 = r0 + ((r1 - r0) * (k + 1)) / steps, bay = x1 - x, mid = (x + x1) / 2;
            b.add(new THREE.BoxGeometry(bay, BASE, 0.3), at(mid, BASE / 2, 0), COLOR.greyTile);
            b.add(new THREE.BoxGeometry(bay, 0.05, 0.34), at(mid, BASE + 0.025, 0), COLOR.greyTile);
            for (const y of [BASE + 0.12, RH - 0.25]) b.add(new THREE.BoxGeometry(bay - 0.4, 0.04, 0.04), at(mid, y, 0), COLOR.iron);
            for (let px = x + 0.33; px < x1 - 0.28; px += 0.13) b.add(new THREE.BoxGeometry(0.02, RH - 0.2 - BASE, 0.02), at(px, BASE + (RH - 0.2 - BASE) / 2, 0), COLOR.iron);
            // The shrubs behind, clipped round, a little over the base.
            for (let sx = x + 0.55; sx < x1 - 0.4; sx += 0.75) b.add(new THREE.SphereGeometry(0.48, 7, 5).scale(1, 1.25, 0.9), at(sx, BASE + 0.55, -0.62), COLOR.shrub);
          }
          solid(r0, 0, r1, 0, RH);
        }
        continue;
      }
      // Whitewashed brick 1.3 m high (hh), a plinth gone grey, a coping of small grey tiles two ways from a dark ridge.
      // (n 1: a temple's yellow wall, the game's temple yellow, its plinth dark: 城隍庙 on 无名5, 北寺塔 on 人民路, B152.)
      const WH = hh || 1.3, T = WH > 2.5 ? 0.36 : 0.24;
      b.add(new THREE.BoxGeometry(L, WH, T), at(L / 2, WH / 2, 0), n === 1 ? COLOR.templeYellow : COLOR.coping, PLAIN.white, n === 1 ? 0 : WH);
      b.add(new THREE.BoxGeometry(L + 0.02, WH > 2.5 ? 0.45 : 0.28, T + 0.02), at(L / 2, WH > 2.5 ? 0.225 : 0.14, 0), n === 1 || WH > 2.5 ? COLOR.plinthDark : COLOR.pier);
      for (const sd of [1, -1]) b.add(new THREE.BoxGeometry(L + 0.2, 0.05, 0.26).rotateX(sd * 0.45), at(L / 2, WH + 0.07, sd * 0.11), COLOR.tiles);
      b.add(new THREE.BoxGeometry(L + 0.22, 0.08, 0.08), at(L / 2, WH + 0.14, 0), COLOR.tiles);
      solid(0, 0, L, 0, WH + 0.15);
    } else if (kind === FindKind.Booth) {
      // A guard booth (大营弄 at 廖家巷, 2022-09 #5): a black steel box L wide and 1.6 deep, glass round it from 1 m to
      // 2.2, a flat lid a little proud; it stands behind its front a→b.
      const D = 1.6, BH = 2.5;
      b.add(new THREE.BoxGeometry(L, 1.0, D), at(L / 2, 0.5, -D / 2), COLOR.iron);
      b.add(new THREE.BoxGeometry(L - 0.06, 1.2, D - 0.06), at(L / 2, 1.6, -D / 2), COLOR.glass);
      for (const x of [0.05, L - 0.05]) for (const z of [-0.05, -D + 0.05]) b.add(new THREE.BoxGeometry(0.1, BH - 1.0, 0.1), at(x, 1.0 + (BH - 1.0) / 2, z), COLOR.iron);
      b.add(new THREE.BoxGeometry(L, 0.3, D), at(L / 2, BH - 0.15, -D / 2), COLOR.iron);
      b.add(new THREE.BoxGeometry(L + 0.3, 0.1, D + 0.3), at(L / 2, BH + 0.05, -D / 2), COLOR.iron);
      solid(0, -D, L, 0, BH + 0.1);
    } else if (kind === FindKind.Fans) {
      // Fans painted on a whitewashed wall every 3.6 m, n the first picture, hh their foot: each a picture cut to a fan
      // (an arc of 108° between radii 0.26 and 0.64) in a dark outline, on the wall's street face (its plaster stands out
      // to about 0.23 from the line: at 0.17 they were inside it).
      const v0 = hh || 1.15, R = 0.64, r = 0.26, a0 = Math.PI * 0.2, a1 = Math.PI * 0.8;
      // A strip of quads between the inner and outer arcs, the picture's u across the fan and v up it.
      const sector = (ro: number, ri: number, e: number) => {
        const pos: number[] = [], uvs: number[] = [], idx: number[] = [], N = 12, y0 = r * Math.sin(a0);
        for (let k = 0; k <= N; k++) {
          const a = a0 - e + ((a1 - a0 + 2 * e) * k) / N;
          for (const rr of [ri, ro]) {
            const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
            pos.push(x, y, 0);
            uvs.push(Math.min(1, Math.max(0, (x + R) / (2 * R))), Math.min(1, Math.max(0, (y - y0) / (R - y0))));
          }
          if (k < N) idx.push(2 * k, 2 * k + 2, 2 * k + 1, 2 * k + 1, 2 * k + 2, 2 * k + 3);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
      };
      for (let s0 = 1.5, k = 0; s0 < L - 1.0; s0 += 3.6, k++) {
        b.add(sector(R + 0.05, r - 0.04, 0.05), at(s0, v0 - r * Math.sin(a0), 0.235), COLOR.iron);
        b.add(sector(R, r, 0), at(s0, v0 - r * Math.sin(a0), 0.245), COLOR.white, fanCell(n + k));
      }
    } else if (kind === FindKind.Mesh) {
      // A welded-mesh fence (廖家巷 by 平四路, 2022-01 #2): dark green posts every 2.5 m, a rail at the top and the foot,
      // the mesh between them thin wires 0.2 m apart both ways.
      const MH = hh || 1.8;
      for (let x = 0; x <= L + 0.01; x += 2.5) b.add(new THREE.BoxGeometry(0.07, MH + 0.05, 0.07), at(Math.min(x, L), (MH + 0.05) / 2, 0), COLOR.mesh);
      for (const y of [0.08, MH - 0.03]) b.add(new THREE.BoxGeometry(L, 0.05, 0.04), at(L / 2, y, 0), COLOR.mesh);
      for (let x = 0.2; x < L - 0.05; x += 0.2) b.add(new THREE.PlaneGeometry(0.018, MH - 0.1), at(x, MH / 2, 0), COLOR.mesh);
      for (let y = 0.3; y < MH - 0.1; y += 0.2) b.add(new THREE.PlaneGeometry(L, 0.018), at(L / 2, y, 0), COLOR.mesh);
      solid(0, 0, L, 0, MH);
    } else if (kind === FindKind.Loader) {
      // (B3 fourth re-sweep, 前新街 2017-05 #1) A yellow wheel loader parked by the wall, its bucket down at a: a body
      // along a→b behind the front line, the cab with glass round it over the middle, four big black tyres, the lift
      // arms and the bucket at the a end, the counterweight at the b end.
      const W = 2.3, z0 = -W / 2 - 0.15, wr = 0.75;
      b.add(new THREE.BoxGeometry(L - 1.4, 1.0, W - 0.5), at(0.9 + (L - 1.4) / 2, 1.15, z0), COLOR.loader);
      b.add(new THREE.BoxGeometry(1.4, 1.5, W - 0.6), at(L - 1.0, 1.4, z0), COLOR.loader);
      b.add(new THREE.BoxGeometry(1.5, 1.35, 1.3), at(L * 0.52, 2.35, z0), COLOR.loader);
      b.add(new THREE.BoxGeometry(1.44, 1.0, 1.34), at(L * 0.52, 2.38, z0), COLOR.glass);
      b.add(new THREE.BoxGeometry(1.7, 0.1, 1.5), at(L * 0.52, 3.07, z0), COLOR.loader);
      for (const x of [1.7, L - 1.5]) for (const sd of [1, -1]) b.add(new THREE.CylinderGeometry(wr, wr, 0.55, 12).rotateX(Math.PI / 2), at(x, wr, z0 + sd * (W / 2 - 0.27)), COLOR.iron);
      for (const sd of [1, -1]) b.add(new THREE.BoxGeometry(2.0, 0.22, 0.18).rotateZ(-0.35), at(1.2, 1.25, z0 + sd * 0.55), COLOR.loader);
      b.add(new THREE.BoxGeometry(0.9, 0.75, W), at(0.25, 0.4, z0), COLOR.iron);
      b.add(new THREE.BoxGeometry(0.12, 0.78, W), at(0.65, 0.42, z0), COLOR.loader);
      // (All four sides: a car or a person meets the machine wherever they come at it.)
      const za = z0 - W / 2, zb = z0 + W / 2;
      solid(0, za, L, za, 3.1); solid(L, za, L, zb, 3.1); solid(L, zb, 0, zb, 3.1); solid(0, zb, 0, za, 3.1);
    } else if (kind === FindKind.Ivy) {
      // (B3 fourth re-sweep, 前新街 2017-05 #1) A wall smothered in ivy: a red brick foot hh/4 high, the ivy a dark green
      // mass over the rest up to hh (4.5 m), its top in lumps and a lighter green standing out here and there.
      const WH = hh || 4.5, T = 0.4, foot = WH * 0.25;
      b.add(new THREE.BoxGeometry(L, foot, T - 0.1), at(L / 2, foot / 2, -0.05), COLOR.redBrick);
      b.add(new THREE.BoxGeometry(L, WH - foot - 0.4, T), at(L / 2, foot + (WH - foot - 0.4) / 2, 0), COLOR.ivy);
      for (let x = 0.4, k = 0; x < L; x += 0.9, k++) {
        const top = 0.25 + ((k * 37) % 7) / 10;
        b.add(new THREE.BoxGeometry(1.1, top + 0.35, T + 0.08), at(Math.min(x, L - 0.55), WH - 0.4 + (top + 0.35) / 2 - 0.35, 0), k % 3 ? COLOR.ivy : COLOR.ivyLight);
        if (k % 2) b.add(new THREE.BoxGeometry(0.7, 0.9, 0.12), at(Math.min(x + 0.3, L - 0.35), foot + 0.8 + (k % 4) * 0.5, T / 2 + 0.04), COLOR.ivyLight);
      }
      solid(0, 0, L, 0, WH);
    } else if (kind === FindKind.DoorHood) {
      // (B3 fourth re-sweep, 前新街 2017-05 #2) A yard door with a little tiled hood (门罩) on a whitewashed yard wall's
      // street face (the yard wall's own line, its face 0.16 out; a→b over 1.5 m, the shortest piece a find keeps), in
      // its middle: a grey stone frame, the door n (0 black, 1 red), the
      // hood a pent of grey tiles on two brackets at 2.4 m, a dark ridge along the wall.
      const c = L / 2, fz = 0.17, dw = 0.55;
      b.add(new THREE.PlaneGeometry(2 * dw + 0.24, 2.25), at(c, 1.125, fz), COLOR.pier);
      b.add(new THREE.PlaneGeometry(2 * dw, 2.1), at(c, 1.05, fz + 0.01), n === 1 ? COLOR.door : COLOR.iron);
      b.add(new THREE.BoxGeometry(2 * dw + 0.9, 0.06, 0.62).rotateX(0.38), at(c, 2.52, fz + 0.3), COLOR.tiles);
      b.add(new THREE.BoxGeometry(2 * dw + 0.95, 0.1, 0.1), at(c, 2.66, fz + 0.04), COLOR.tiles);
      for (const sd of [-1, 1]) b.add(new THREE.BoxGeometry(0.08, 0.08, 0.5), at(c + sd * (dw + 0.3), 2.36, fz + 0.25), COLOR.tiles);
      b.add(new THREE.BoxGeometry(0.4, 0.12, 0.3), at(c, 0.06, fz + 0.15), COLOR.granite);
    } else if (kind === FindKind.MastLamp) {
      // (B3 fifth re-sweep, 桃花坞大街 at 中街路 全景 2022-09 #18, 中街路 #2) A tall street lamp at a, its heads facing the
      // street (+z): n 0 a grey pole hh (9 m) up with a crossbar and two flat LED heads side by side; n 1 a high mast
      // (高杆灯) hh (16 m), a thicker tapered pole with a square frame on top and four floodlights round it.
      if (n === 1) {
        const HM = hh || 16;
        b.add(new THREE.CylinderGeometry(0.13, 0.3, HM, 10), at(0, HM / 2, 0), COLOR.lamp);
        b.add(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 10), at(0, 0.25, 0), COLOR.lamp);
        b.add(new THREE.BoxGeometry(1.5, 0.12, 1.5), at(0, HM - 0.2, 0), COLOR.lamp);
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2 + Math.PI / 4, cx = Math.sin(ang) * 0.75, cz = Math.cos(ang) * 0.75;
          b.add(new THREE.BoxGeometry(0.55, 0.42, 0.2).rotateY(ang).rotateX(0), at(cx, HM + 0.1, cz), COLOR.lamp);
          b.add(new THREE.PlaneGeometry(0.46, 0.34).rotateY(ang), at(cx + Math.sin(ang) * 0.11, HM + 0.1, cz + Math.cos(ang) * 0.11), COLOR.lampGlass);
        }
        b.add(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 4), at(0, HM + 0.6, 0), COLOR.lamp);
        colliders.push(...P(-0.42, -0.42), ...P(0.42, 0.42), HM);
      } else {
        const HL = hh || 9;
        b.add(new THREE.CylinderGeometry(0.08, 0.15, HL, 8), at(0, HL / 2, 0), COLOR.lamp);
        b.add(new THREE.BoxGeometry(1.3, 0.08, 0.08), at(0, HL - 0.15, 0.15), COLOR.lamp);
        b.add(new THREE.BoxGeometry(0.08, 0.5, 0.08), at(0, HL - 0.35, 0.08), COLOR.lamp);
        for (const sx of [-0.5, 0.5]) {
          b.add(new THREE.BoxGeometry(0.42, 0.14, 0.62).rotateX(-0.12), at(sx, HL - 0.05, 0.4), COLOR.lamp);
          b.add(new THREE.PlaneGeometry(0.36, 0.56).rotateX(Math.PI / 2 - 0.12), at(sx, HL - 0.13, 0.42), COLOR.lampGlass);
        }
        colliders.push(...P(-0.16, -0.16), ...P(0.16, 0.16), HL);
      }
    } else if (kind === FindKind.SheetRoof) {
      // (B3 fifth re-sweep, 韩衙庄 全景 2014-05 #4) A shed's roof of corrugated asbestos sheet (石棉瓦) over a brick shed: its
      // low edge along a→b hh up over the street side, n/10 m deep back from it (−z), rising 0.45 m to the back; the
      // corrugations ribs a hand's width apart, two greys, a dirty stain here and there, half bricks laid on it to hold it.
      const D = (n || 40) / 10, rise = 0.45, HH = hh || 2.6, slope = Math.atan2(rise, D + 0.3), sl = Math.hypot(D + 0.3, rise);
      for (let x = -0.25, k = 0; x < L + 0.25; x += 0.18, k++) {
        const col = k % 2 ? COLOR.sheet : COLOR.sheetDark, w = Math.min(0.18, L + 0.25 - x);
        b.add(new THREE.BoxGeometry(w, 0.03, sl).rotateX(slope), at(x + w / 2, HH + rise / 2 + (k % 2) * 0.02, -D / 2 + 0.15), (k * 7) % 11 === 3 ? COLOR.sheetStain : col);
      }
      for (let x = 0.5, k = 0; x < L - 0.3; x += 1.3, k++) for (const f of [0.25, 0.7]) {
        const zz = -(D + 0.3) * f + 0.15;
        b.add(new THREE.BoxGeometry(0.22, 0.06, 0.11).rotateY(k * 0.7), at(x + (k % 2) * 0.3, HH + rise * f + 0.06, zz), COLOR.redBrick);
      }
      // The timber under its front edge.
      b.add(new THREE.BoxGeometry(L + 0.4, 0.1, 0.1), at(L / 2, HH - 0.05, -0.05), COLOR.trestle);
    } else if (kind === FindKind.Rubble) {
      // (B3 fifth re-sweep, 韩衙庄 #4) A heap of broken brick and rubble along a→b against the shed: a low mound of earth and
      // dust, broken red and grey bricks over it every which way, a few bits of tile.
      const HR = hh || 0.55;
      b.add(new THREE.CylinderGeometry(0.3, Math.max(0.6, L / 2), HR, 7).scale(1, 1, 0.6), at(L / 2, HR / 2, -0.4), COLOR.rubble);
      let sd = ((Math.floor(ax * 13 + ay * 7) >>> 0) % 2147483646) + 1;
      const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < Math.round(L * 9); k++) {
        const x = rr() * L, zz = -0.4 + (rr() - 0.5) * 0.9, h0 = HR * (1 - Math.min(1, Math.abs(x - L / 2) / (L / 2 + 0.3))) * (0.6 + rr() * 0.4);
        b.add(new THREE.BoxGeometry(0.1 + rr() * 0.14, 0.06, 0.06 + rr() * 0.05).rotateY(rr() * 3).rotateZ((rr() - 0.5) * 0.8), at(x, h0 + 0.03, zz), rr() < 0.6 ? COLOR.redBrick : rr() < 0.5 ? COLOR.brick : COLOR.tiles);
      }
      solid(0, -0.9, L, -0.9, HR); solid(0, 0, L, 0, HR);
    } else if (kind === FindKind.TarpTable) {
      // (B3 fifth re-sweep, 韩衙庄 #4) A table left out by the shed under a tarp: 1.2 x 0.7, 0.75 high, the tarp (n 0 blue,
      // 1 striped red-white-blue) over it hanging half way down its sides, steel legs below.
      const cx = L / 2, cz = -0.5, tarp = n === 1 ? TARP[0] : TARP[2];
      for (const lx of [-0.55, 0.55]) for (const lz of [-0.3, 0.3]) b.add(new THREE.BoxGeometry(0.04, 0.75, 0.04), at(cx + lx, 0.375, cz + lz), COLOR.tarpPole);
      b.add(new THREE.BoxGeometry(1.32, 0.05, 0.82), at(cx, 0.78, cz), tarp);
      for (const sd of [1, -1]) {
        b.add(new THREE.PlaneGeometry(1.34, 0.45).rotateX(sd * 0.12), at(cx, 0.56, cz + sd * 0.42), tarp);
        b.add(new THREE.PlaneGeometry(0.84, 0.4).rotateY(Math.PI / 2).rotateZ(sd * 0.1), at(cx + sd * 0.67, 0.58, cz), tarp);
      }
      b.add(new THREE.BoxGeometry(0.3, 0.12, 0.2).rotateY(0.4), at(cx - 0.3, 0.87, cz + 0.1), COLOR.redBrick);
      solid(cx - 0.68, cz - 0.42, cx + 0.68, cz - 0.42, 0.8); solid(cx - 0.68, cz + 0.42, cx + 0.68, cz + 0.42, 0.8);
    } else if (kind === FindKind.WallBits) {
      // (B3 fifth re-sweep, 韩衙庄, 无名巷 全景 2014-05; 桃花桥路 2022-09) What hangs on an old house's street wall, a→b on
      // its face (the street +z), n which, hh its height: 0 an air conditioner's outdoor unit on brackets; 1 a green
      // fibreglass rain hood (雨搭) over a door or window, 2 a grey-blue one; 3 a doorstep's clutter: buckets, a pot plant,
      // a stool, a broom; 4 washing on a bamboo pole out from the wall; 5 a band of grey geometric lattice panels
      // (花格装饰板) under a row of windows, a→b its length; 6 a timber lattice window (木花窗); 7 a little tiled door hood.
      const fz = 0.18;
      if (n === 0) {
        const y = hh || 2.3;
        b.add(new THREE.BoxGeometry(0.82, 0.56, 0.3), at(L / 2, y, fz + 0.2), COLOR.acUnit);
        b.add(new THREE.CircleGeometry(0.2, 10), at(L / 2 + 0.12, y, fz + 0.355), COLOR.acFan);
        for (const sx of [-0.3, 0.3]) b.add(new THREE.BoxGeometry(0.04, 0.04, 0.42), at(L / 2 + sx, y - 0.3, fz + 0.18), COLOR.tarpPole);
        b.add(new THREE.BoxGeometry(0.03, y - 0.3, 0.03), at(L / 2 - 0.5, (y - 0.3) / 2, fz + 0.03), COLOR.acUnit);
      } else if (n === 1 || n === 2) {
        const y = hh || 2.3, D = 0.7, col = n === 1 ? COLOR.hoodGreen : COLOR.hoodBlue;
        for (let x = 0, k = 0; x < L - 0.01; x += 0.2, k++) b.add(new THREE.BoxGeometry(Math.min(0.2, L - x), 0.02, D + 0.05).rotateX(0.3), at(x + Math.min(0.2, L - x) / 2, y - 0.1 + (k % 2) * 0.015, fz + D / 2), col);
        for (const x of [0.1, L - 0.1]) b.add(new THREE.BoxGeometry(0.04, 0.04, D).rotateX(-0.6), at(x, y - 0.28, fz + D / 2 - 0.05), COLOR.tarpPole);
      } else if (n === 3) {
        let sd = ((Math.floor(ax * 31 + ay * 17) >>> 0) % 2147483646) + 1;
        const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
        for (let x = 0.2; x < L - 0.1; x += 0.35 + rr() * 0.3) {
          const what = Math.floor(rr() * 5), zz = fz + 0.2 + rr() * 0.25;
          if (what === 0) b.add(new THREE.CylinderGeometry(0.15, 0.12, 0.3, 8), at(x, 0.15, zz), rr() < 0.5 ? COLOR.crateRed : COLOR.crate);
          else if (what === 1) { b.add(new THREE.CylinderGeometry(0.18, 0.13, 0.28, 8), at(x, 0.14, zz), COLOR.pot); b.add(new THREE.IcosahedronGeometry(0.26, 0), at(x, 0.48, zz), COLOR.ivyLight); }
          else if (what === 2) b.add(new THREE.BoxGeometry(0.3, 0.32, 0.3), at(x, 0.16, zz), COLOR.stool);
          else if (what === 3) b.add(new THREE.BoxGeometry(0.04, 1.2, 0.04).rotateZ(0.25), at(x, 0.6, fz + 0.08), COLOR.trestle);
          else b.add(new THREE.BoxGeometry(0.45, 0.3, 0.32), at(x, 0.15, zz), COLOR.crate);
        }
      } else if (n === 4) {
        const y = hh || 2.2;
        b.add(new THREE.CylinderGeometry(0.025, 0.025, L, 5).rotateZ(Math.PI / 2), at(L / 2, y, fz + 0.6), COLOR.bamboo);
        for (const x of [0.15, L - 0.15]) b.add(new THREE.BoxGeometry(0.04, 0.04, 0.6), at(x, y, fz + 0.3), COLOR.tarpPole);
        const CL = [COLOR.crateRed, COLOR.white, COLOR.crate, COLOR.hoodGreen, COLOR.stool, COLOR.sheet];
        for (let x = 0.35, k = 0; x < L - 0.3; x += 0.5, k++) b.add(new THREE.PlaneGeometry(0.42, 0.55 + (k % 3) * 0.15), at(x, y - 0.32 - (k % 3) * 0.07, fz + 0.6), CL[(((k + Math.floor(ax)) % CL.length) + CL.length) % CL.length]);
      } else if (n === 5) {
        const y = hh || 3.4;
        for (let x = 0.3; x + 1.6 <= L - 0.2; x += 2.3) {
          b.add(new THREE.BoxGeometry(1.7, 0.72, 0.04), at(x + 0.8, y, fz + 0.02), COLOR.lattice);
          b.add(new THREE.BoxGeometry(1.5, 0.52, 0.03), at(x + 0.8, y, fz + 0.04), COLOR.white);
          for (let u = 0; u <= 6; u++) b.add(new THREE.BoxGeometry(0.05, 0.52, 0.04), at(x + 0.05 + u * 0.25, y, fz + 0.06), COLOR.lattice);
          for (const v of [-0.13, 0.13]) b.add(new THREE.BoxGeometry(1.5, 0.05, 0.04), at(x + 0.8, y + v, fz + 0.06), COLOR.lattice);
          for (let u = 0; u < 6; u++) b.add(new THREE.BoxGeometry(0.12, 0.05, 0.04), at(x + 0.17 + u * 0.25, y + (u % 2 ? 0.06 : -0.06), fz + 0.07), COLOR.lattice);
        }
      } else if (n === 7) {
        // A little tiled hood over a house door (门罩): a pent of grey tiles on two brackets, a dark ridge along the wall.
        const y = hh || 2.3;
        b.add(new THREE.BoxGeometry(L + 0.3, 0.06, 0.62).rotateX(0.38), at(L / 2, y + 0.12, fz + 0.26), COLOR.tiles);
        b.add(new THREE.BoxGeometry(L + 0.35, 0.1, 0.1), at(L / 2, y + 0.26, fz + 0.02), COLOR.tiles);
        for (const x of [0.1, L - 0.1]) b.add(new THREE.BoxGeometry(0.08, 0.08, 0.45), at(x, y - 0.04, fz + 0.2), COLOR.tiles);
      } else if (n === 8) {
        // (B3 桃花坞大街 road re-sweep, 全景 2020-03 #1 looking 348°) An iron bar gate (铁栅门) in a doorway: a dark doorway, a
        // steel frame round it, upright bars 12 cm apart, two cross rails.
        const GH = hh || 2.1;
        b.add(new THREE.PlaneGeometry(L, GH), at(L / 2, GH / 2, fz + 0.005), COLOR.iron);
        for (const [x0, x1, y0, y1] of [[0, 0.06, 0, GH], [L - 0.06, L, 0, GH], [0, L, GH - 0.06, GH], [0, L, 0, 0.06]] as [number, number, number, number][]) b.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.05), at((x0 + x1) / 2, (y0 + y1) / 2, fz + 0.04), COLOR.stair);
        for (let x = 0.12; x < L - 0.08; x += 0.12) b.add(new THREE.BoxGeometry(0.025, GH - 0.1, 0.025), at(x, GH / 2, fz + 0.05), COLOR.stair);
        for (const y of [0.9, 1.6]) b.add(new THREE.BoxGeometry(L - 0.1, 0.04, 0.04), at(L / 2, y, fz + 0.05), COLOR.stair);
      } else if (n === 9) {
        // A roller shutter pulled down (卷帘门): grey-white slats hh high (2.6 m), the guides each side, the box over it.
        const SH = hh || 2.6;
        b.add(new THREE.BoxGeometry(L, SH, 0.04), at(L / 2, SH / 2, fz + 0.02), COLOR.sheet);
        for (let y = 0.15; y < SH; y += 0.15) b.add(new THREE.BoxGeometry(L - 0.04, 0.012, 0.01), at(L / 2, y, fz + 0.045), COLOR.sheetDark);
        for (const x of [0.03, L - 0.03]) b.add(new THREE.BoxGeometry(0.06, SH, 0.07), at(x, SH / 2, fz + 0.035), COLOR.frame);
        b.add(new THREE.BoxGeometry(L + 0.1, 0.3, 0.3), at(L / 2, SH + 0.15, fz + 0.15), COLOR.sheetDark);
        b.add(new THREE.BoxGeometry(0.4, 0.05, 0.05), at(L / 2, 0.35, fz + 0.06), COLOR.frame);
      } else if (n === 10) {
        // A plank door in a grey stone frame, dark brown-red, two leaves (an old house's front door).
        const DH = hh || 2.1;
        b.add(new THREE.PlaneGeometry(L + 0.2, DH + 0.12), at(L / 2, (DH + 0.12) / 2, fz + 0.005), COLOR.pier);
        b.add(new THREE.BoxGeometry(L, DH, 0.04), at(L / 2, DH / 2, fz + 0.025), COLOR.door);
        b.add(new THREE.BoxGeometry(0.02, DH, 0.05), at(L / 2, DH / 2, fz + 0.03), COLOR.iron);
        for (let x = 0.12; x < L - 0.05; x += 0.14) b.add(new THREE.BoxGeometry(0.008, DH, 0.05), at(x, DH / 2, fz + 0.028), COLOR.trestle);
      } else if (n === 6 || n === 11) {
        // (n 11 a lattice glass door to the ground, 2.1 m: 桃花坞大街 2020-03 #1 looking 78°, 168°.)
        const y0 = n === 11 ? 0.05 : hh || 1.0, WH = n === 11 ? 2.1 : 1.3;
        b.add(new THREE.BoxGeometry(L, WH, 0.06), at(L / 2, y0 + WH / 2, fz + 0.02), COLOR.timber);
        b.add(new THREE.BoxGeometry(L - 0.16, WH - 0.16, 0.03), at(L / 2, y0 + WH / 2, fz + 0.055), COLOR.glass);
        for (let u = 0.2; u < L - 0.1; u += 0.2) b.add(new THREE.BoxGeometry(0.035, WH - 0.16, 0.04), at(u, y0 + WH / 2, fz + 0.075), COLOR.timber);
        for (let v = 0.2; v < WH - 0.1; v += 0.2) b.add(new THREE.BoxGeometry(L - 0.16, 0.035, 0.04), at(L / 2, y0 + v, fz + 0.075), COLOR.timber);
      }
    } else if (kind === FindKind.PoleKit) {
      // (B3 桃花坞大街 road re-sweep, 全景 2020-03 #1, #3, #4) What a lane's concrete pole has on it, at a (poles.ts puts the
      // pole there): n & 1 a sleeve of orange and white reflective bands round its foot to 1.8 m; n & 2 a pole-top
      // transformer (变压器) on a steel platform at 4.6 m, its box grey-green, three bushings on top.
      if (n & 1) for (let k = 0; k < 6; k++) b.add(new THREE.CylinderGeometry(0.2, 0.21, 0.3, 10), at(0, 0.15 + k * 0.3, 0), k % 2 ? COLOR.white : COLOR.sleeve);
      if (n & 2) {
        b.add(new THREE.BoxGeometry(1.4, 0.08, 0.9), at(0, 4.6, 0.55), COLOR.frame);
        b.add(new THREE.BoxGeometry(0.9, 1.0, 0.7), at(0, 5.15, 0.6), COLOR.hoodBlue);
        for (const x of [-0.25, 0, 0.25]) b.add(new THREE.CylinderGeometry(0.05, 0.07, 0.35, 6), at(x, 5.8, 0.6), COLOR.white);
        for (const x of [-0.5, 0.5]) b.add(new THREE.BoxGeometry(0.05, 0.8, 0.05).rotateX(0.5), at(x, 4.25, 0.3), COLOR.frame);
      }
      colliders.push(...P(-0.21, -0.21), ...P(0.21, 0.21), 1.8);
    } else if (kind === FindKind.OuterStair) {
      // (B3 fifth re-sweep, 大营弄 #1 全景 2022-09) A steel stair up the outside of a block's end wall, a→b along the wall
      // (the street +z): a flight along the wall each storey, turning on a landing at each end, a railing on the open side,
      // hh the top landing's height, grey steel gone rusty.
      const ST = 2.9, D = 1.0, zz = 0.18 + D / 2, top = hh || 12;
      const flights = Math.max(1, Math.round(top / ST)), run = Math.max(1.2, L - 2 * D);
      for (let k = 0; k < flights; k++) {
        const y0 = k * ST, y1 = Math.min(top, (k + 1) * ST), dir = k % 2 ? -1 : 1, x0 = dir > 0 ? D : D + run, x1 = dir > 0 ? D + run : D;
        const len = Math.hypot(run, y1 - y0), sl = Math.atan2(y1 - y0, run) * dir;
        b.add(new THREE.BoxGeometry(len, 0.08, D - 0.1).rotateZ(sl), at((x0 + x1) / 2, (y0 + y1) / 2, zz), COLOR.stair);
        b.add(new THREE.BoxGeometry(len, 0.05, 0.05).rotateZ(sl), at((x0 + x1) / 2, (y0 + y1) / 2 + 0.95, zz + D / 2), COLOR.stair);
        // The landing it reaches, and its posts down to the ground.
        const lx = dir > 0 ? D + run + D / 2 : D / 2;
        b.add(new THREE.BoxGeometry(D, 0.1, D), at(lx, y1, zz), COLOR.stair);
        b.add(new THREE.BoxGeometry(D, 0.05, 0.05), at(lx, y1 + 1.0, zz + D / 2), COLOR.stair);
        b.add(new THREE.BoxGeometry(0.05, 1.0, 0.05), at(lx + (dir > 0 ? D / 2 : -D / 2), y1 + 0.5, zz + D / 2), COLOR.stair);
      }
      for (const x of [0.05, L - 0.05]) b.add(new THREE.BoxGeometry(0.1, top, 0.1), at(x, top / 2, zz + D / 2 - 0.05), COLOR.stair);
      solid(0, 0.18 + D, L, 0.18 + D, 1.0);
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
  if (WALL_TOP) oldWallDirt(mat, anisotropy);
  for (const b of tiles.values()) {
    if (b.empty) continue;
    const mesh = new THREE.Mesh(b.build(), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  while (owners.length * 5 < colliders.length) owners.push(data.length - S);
  console.info(`[streetFinds] hoardings ${counts[0] + counts[1]}, wall adverts ${counts[2]}, stalls ${counts[3]}, banners ${counts[4]}, railed walls ${counts[5]}, archways ${counts[6]}, balustrades ${counts[7]}, wall pictures ${counts[8]}, notice cases ${counts[9]}, gantries ${counts[10]}, pennants ${counts[11]}, walkways ${counts[12]}, sign arms ${counts[13]}, low walls ${counts[14]}, booths ${counts[15]}, painted fans ${counts[16]}, mesh fences ${counts[17]}, loaders ${counts[18]}, ivy walls ${counts[19]}, door hoods ${counts[20]}, mast lamps ${counts[21]}, sheet roofs ${counts[22]}, rubble ${counts[23]}, tarp tables ${counts[24]}, wall bits ${counts[25]}, outer stairs ${counts[26]}`);
  return { group, colliders, owners };
}
