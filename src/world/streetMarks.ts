import * as THREE from 'three';
import { BuildingStyle, Front, type WorldData } from './types';
import { releaseCanvasAfterUpload, v3 } from './meshBuilder';
import { paintGraffiti, type GraffitiKind } from './graffitiPaint';
import { museumStreetWalls, museumYardWallsHidden } from './gardenWalls';

// What people have put on the walls (docs/art-style.html「街头和破旧」, ISSUES B46, B48): black-and-white
// graffiti pieces in made-up letters nobody can read (graffitiPaint.ts), black hand-written tags, and the sprayed small ads (疏通下水道,
// 收旧空调 and a phone number, its middle digits smudged) with the grey blocks where 城管 painted
// earlier ones out. Transparent quads a hair off the wall, from one atlas painted when the game loads.
//
// How many and where, as the design has it: graffiti 3-5 a kilometre on 十全街 and 五卅路, 0-1 on the
// other streets (some none); tags two or three times as many; small ads on the old grade's walls (the
// lanes, b.od) one or two every 50 m, now and then on the other streets. Never on gardens, temples,
// landmarks or named buildings, nor on the paved pedestrian and stone streets. The letters spell
// nothing; no gangs, no real numbers.

const ATLAS_W = 1024, ATLAS_H = 2048;
/**
 * Atlas regions: 8 pieces 512 x 256 (rows 0-1023), then 8 tags (1024-1279) and 8 ads (1280-1535) 256 x 128,
 * then 16 papers 128 x 256 (1536-2047), each drawn in its top PAPER_H pixels.
 */
const PIECES: GraffitiKind[] = ['throw', 'throw', 'throw', 'block', 'block', 'wild', 'wild', 'hand'];
const TAG_COUNT = 8, TAGS_Y = 1024, ADS_Y = 1280, PAPERS_Y = 1536, PAPER_H = 180;
/**
 * Paper stuck on the walls (art-style「街头和破旧」, ISSUES B50): gig posters for made-up bands (eight, two of them
 * torn), and the notices: 房屋出租, 寻狗启事, 招工, a torn 转让, and the rest. No phone numbers, only grey lines.
 */
type Paper = { gig: [string, string, string, string]; torn?: number } | { title: string; ink: string; bg?: string; lines?: number; torn?: number };
const PAPERS: Paper[] = [
  { gig: ['#2b2350', '#f2d23a', '评弹朋克夜', '平江路 · 周六 20:00'] },
  { gig: ['#b8322c', '#f6efe2', '阿要摇滚', '十全街 · 周五'] },
  { gig: ['#1f1f1f', '#e8473b', '护城河乐队', '巡演 苏州站'], torn: 0.35 },
  { gig: ['#e8c33a', '#1d1d1d', '弄堂电音', '周日 21:00'] },
  { gig: ['#2f7a4a', '#f2f0e8', '吴语说唱', '五卅路 · 小剧场'], torn: 0.2 },
  { gig: ['#3a5f8f', '#f4f1e6', '慢半拍', '新专辑 · 首唱'] },
  { gig: ['#d9d4c4', '#b8322c', '石库门噪音', '地下室 · 周四'] },
  { gig: ['#5a2340', '#f0c9d8', '糖粥乐队', '告别演出'], torn: 0.45 },
  { title: '房屋出租', ink: '#c8352e' },
  { title: '寻狗启事', ink: '#1d1d1d', bg: '#f6f2e6', lines: 5 },
  { title: '招工', ink: '#2b5aa0', lines: 3 },
  { title: '转让', ink: '#c8352e', torn: 0.5 },
  { title: '旺铺出租', ink: '#c8352e', bg: '#f4e9c8' },
  { title: '寻猫启事', ink: '#1d1d1d', lines: 5 },
  { title: '家电维修', ink: '#2b5aa0', bg: '#e9eef2', lines: 3 },
  { title: '单间出租', ink: '#1d1d1d', bg: '#f2e6e6', torn: 0.3 },
];
/** The bars and small pubs whose doors have gig posters by them (店名 from the shop name pool). */
const BAR = /酒吧|清吧|小酒馆|精酿/;
const ADS = ['疏通下水道', '收旧空调', '管道疏通', '回收旧家电', '修水电', '搬家', '开锁换锁', '高价回收'];
/** The streets with the most graffiti (art-style: 十全街, 五卅路 3-5 a km). */
const BUSY = new Set(['十全街', '五卅路']);

function paintAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const g = c.getContext('2d')!;
  const rnd = mulberry(7);
  // Pieces, each from its own seed, in the box the design's samples use.
  PIECES.forEach((kind, i) => {
    const x0 = (i % 2) * 512, y0 = Math.floor(i / 2) * 256;
    paintGraffiti(g, x0 + 512 * 0.06, y0 + 256 * 0.1, 512 * 0.88, 256 * 0.72, kind, mulberry(101 + i * 37));
  });
  // Tags: the hand-written kind, small, one or two lines, now and then a drip.
  for (let i = 0; i < TAG_COUNT; i++) {
    const x0 = (i % 4) * 256, y0 = TAGS_Y + Math.floor(i / 4) * 128;
    paintGraffiti(g, x0 + 10, y0 + 12, 236, 96, 'hand', mulberry(501 + i * 53), rnd() < 0.5 ? 1 : 0);
  }
  // Small ads: sprayed characters and a number with its middle smudged, red or black, soft-edged.
  ADS.forEach((text, i) => {
    const x0 = (i % 4) * 256, y0 = ADS_Y + Math.floor(i / 4) * 128;
    const ink = i % 3 === 0 ? '#b3121b' : '#1a1a1a';
    g.save();
    g.translate(x0 + 128, y0 + 64);
    g.shadowColor = ink;
    g.shadowBlur = 3;
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${text.length > 4 ? 40 : 46}px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
    g.fillText(text, 0, -22);
    g.font = '700 30px "Helvetica Neue", Arial, sans-serif';
    const pre = ['138', '139', '159', '186'][i % 4], post = String(10 + Math.floor(rnd() * 89));
    g.fillText(`${pre}`, -70, 26);
    g.fillText(post, 72, 26);
    // The middle digits: a smear, never a readable number.
    g.globalAlpha = 0.75;
    g.fillRect(-42, 14, 82, 22);
    g.restore();
  });
  PAPERS.forEach((paper, i) => paintPaper(g, (i % 8) * 128 + 4, PAPERS_Y + Math.floor(i / 8) * 256 + 4, 120, PAPER_H - 8, paper, mulberry(901 + i * 13)));
  return c;
}

/** Text squeezed to fit a width, centred at (x, y). */
function fit(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, size: number, color: string, weight = 700): void {
  g.font = `${weight} ${size}px "PingFang SC", "Heiti SC", "Microsoft YaHei", sans-serif`;
  const m = g.measureText(text).width;
  g.save();
  g.translate(x, y);
  if (m > w) g.scale(w / m, 1);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, 0);
  g.restore();
}

/** One sheet of paper (the design's paperNote, gigPoster): sun-yellowed, taped at the top, the torn ones ragged below. */
function paintPaper(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, paper: Paper, r: () => number): void {
  const torn = paper.torn ?? 0, bottom = h * (1 - torn);
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(w, 0);
  g.lineTo(w, bottom);
  for (let k = 8; k >= 0; k--) g.lineTo((k / 8) * w, bottom - r() * h * (torn ? 0.12 : 0.01));
  g.closePath();
  g.save();
  g.clip();
  if ('gig' in paper) {
    const [bg, fg, title, sub] = paper.gig;
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.4)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.25;
    g.fillStyle = fg;
    g.beginPath();
    g.arc(w * 0.5, h * 0.45, w * 0.32, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    fit(g, title, w / 2, h * 0.17, w * 0.86, h * 0.15, fg);
    fit(g, sub, w / 2, h * 0.8, w * 0.84, h * 0.075, fg, 400);
    fit(g, 'LIVE', w / 2, h * 0.91, w * 0.5, h * 0.07, fg);
  } else {
    g.fillStyle = paper.bg ?? '#f2eee2';
    g.fillRect(0, 0, w, h);
    fit(g, paper.title, w / 2, h * 0.14, w * 0.86, h * 0.16, paper.ink);
    g.fillStyle = 'rgba(35,35,35,0.55)';
    for (let i = 0; i < (paper.lines ?? 4); i++) g.fillRect(w * 0.1, h * 0.3 + i * h * 0.1, w * (0.45 + r() * 0.35), Math.max(2, h * 0.025));
    // The tear-off strips along the foot, some already taken.
    if (!torn) for (let k = 0; k < 7; k++) {
      if (r() < 0.4) continue;
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(w * (k / 7), h * 0.8, 1, h * 0.2);
      g.fillStyle = 'rgba(40,40,40,0.6)';
      g.fillRect(w * (k / 7) + w * 0.05, h * 0.84, w * 0.035, h * 0.12);
    }
  }
  // Sun-yellowed, creased.
  g.fillStyle = 'rgba(160,140,90,0.14)';
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.1)';
  g.fillRect(w * (0.3 + r() * 0.4), 0, 2, h);
  g.restore();
  g.fillStyle = 'rgba(235,230,205,0.85)';
  g.fillRect(-w * 0.02, -2, w * 0.24, h * 0.06);
  g.fillRect(w * 0.78, -2, w * 0.24, h * 0.06);
  g.restore();
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A wall a mark could go on: from (ax, ay) to (bx, by), its face to the left of that direction, how high. */
interface Wall { ax: number; ay: number; bx: number; by: number; h: number; street: string; old: boolean; off: number; scenic: boolean; gone?: boolean }

/** The marks on the walls, one mesh. */
export function buildStreetMarks(world: WorldData, anisotropy: number): THREE.Mesh | null {
  const names = world.names;
  // Streets by 20 m cell, for the street a wall faces.
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / 20)},${Math.floor(y / 20)}`;
  const segs: { ax: number; ay: number; bx: number; by: number; half: number; name: string; ok: boolean; ri: number }[] = [];
  world.roads.forEach((r, ri) => {
    const name = r.n != null && r.n >= 0 ? names[r.n] ?? '' : '';
    // (Not the paved pedestrian and stone streets: the new grade, kept clean.)
    const ok = !r.b && r.k <= 2 && r.s !== 3 && r.s !== 4;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s = { ax: r.p[i], ay: r.p[i + 1], bx: r.p[i + 2], by: r.p[i + 3], half: r.w / 2, name, ok, ri };
      const id = segs.push(s) - 1;
      const [x0, x1] = [Math.min(s.ax, s.bx), Math.max(s.ax, s.bx)], [y0, y1] = [Math.min(s.ay, s.by), Math.max(s.ay, s.by)];
      for (let cx = Math.floor((x0 - 12) / 20); cx <= Math.floor((x1 + 12) / 20); cx++) {
        for (let cy = Math.floor((y0 - 12) / 20); cy <= Math.floor((y1 + 12) / 20); cy++) {
          const k = `${cx},${cy}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k)!.push(id);
        }
      }
    }
  });
  /** The street in front of a wall's face (x, y, outward nx, ny): its segment, if one is close in front. */
  const facing = (x: number, y: number, nx: number, ny: number) => {
    let best: (typeof segs)[number] | null = null, bd = Infinity;
    for (const id of cells.get(key(x, y)) ?? []) {
      const s = segs[id], dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
      const px = s.ax + dx * t, py = s.ay + dy * t;
      if ((px - x) * nx + (py - y) * ny <= 0) continue;
      const d = Math.hypot(px - x, py - y) - s.half;
      if (d < bd) { bd = d; best = s; }
    }
    return best && bd < 8 ? best : null;
  };

  // The scenic areas (景区, user 10-08): round the attractions, city gates, monuments and museums in the
  // map's points of interest, and the classical gardens' and scenic parks' grounds and a strip outside their walls. Radii in
  // the shrunken map's metres; 盘门景区 is a big walled park. (观前街 and "Old Town" are whole districts.)
  const DISTRICTS = new Set(['苏州观前街', '观前街', 'Old Town']);
  const RADIUS: Record<string, number> = { attraction: 60, city_gate: 60, viewpoint: 60, monument: 45, memorial: 45, museum: 35 };
  const spots: [number, number, number][] = [];
  for (const p of world.pois ?? []) {
    const name = world.names[p.n] ?? '';
    if (DISTRICTS.has(name) || !RADIUS[p.k]) continue;
    spots.push([p.x, p.y, name === '盘门景区' ? 140 : RADIUS[p.k]]);
  }
  // Gardens, and the parks named after a scenic spot (盘门景区's grounds).
  const spotNames = new Set((world.pois ?? []).filter((p) => RADIUS[p.k] && !DISTRICTS.has(world.names[p.n] ?? '')).map((p) => world.names[p.n]));
  const isScenicGreen = (g: { k: number; n?: number }) => g.k === 1 || (g.n != null && (spotNames.has(world.names[g.n]) || /景区/.test(world.names[g.n] ?? '')));
  const gardens = (world.green ?? []).filter(isScenicGreen).map((g) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < g.p.length; i += 2) { x0 = Math.min(x0, g.p[i]); x1 = Math.max(x1, g.p[i]); y0 = Math.min(y0, g.p[i + 1]); y1 = Math.max(y1, g.p[i + 1]); }
    // A strip outside: 25 m round a garden; 70 m round a scenic park, whose gatehouses and ticket
    // offices stand outside the mapped grounds (盘门景区's along 新市路).
    return { p: g.p, x0, y0, x1, y1, m: g.k === 1 ? 25 : 70 };
  });
  const nearRing = (p: number[], x: number, y: number, margin: number) => {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      const dx = xi - xj, dy = yi - yj, t = Math.max(0, Math.min(1, ((x - xj) * dx + (y - yj) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - xj - dx * t, y - yj - dy * t) < margin) return true;
    }
    return inside;
  };
  const scenic = (x: number, y: number) =>
    spots.some(([sx, sy, r]) => (x - sx) ** 2 + (y - sy) ** 2 < r * r) ||
    gardens.some((g) => x > g.x0 - g.m && x < g.x1 + g.m && y > g.y0 - g.m && y < g.y1 + g.m && nearRing(g.p, x, y, g.m));

  const walls: Wall[] = [];
  const skip: number[] = [BuildingStyle.Temple, BuildingStyle.Garden, BuildingStyle.Museum, BuildingStyle.Pagoda, BuildingStyle.Civic];
  for (const b of world.buildings) {
    if (b.n != null || skip.includes(b.s) || b.h < 3 || b.lf) continue;
    const fronts = new Map<number, number>();
    for (let i = 0; i + 1 < (b.fr?.length ?? 0); i += 2) fronts.set(b.fr![i], b.fr![i + 1]);
    const n = b.p.length / 2;
    for (let e = 0; e < n; e++) {
      // Plain walls only: a street-facing wall without a shop, or a side wall.
      if (fronts.get(e) === Front.Shop) continue;
      const ax = b.p[e * 2], ay = b.p[e * 2 + 1], bx = b.p[((e + 1) % n) * 2], by = b.p[((e + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 3) continue;
      // Outward normal of a counter-clockwise ring; the face is to the right of a->b, so store it reversed.
      const nx = (by - ay) / len, ny = -(bx - ax) / len;
      const s = facing((ax + bx) / 2 + nx * 0.5, (ay + by) / 2 + ny * 0.5, nx, ny);
      if (!s || !s.ok) continue;
      walls.push({ ax: bx, ay: by, bx: ax, by: ay, h: b.h, street: s.name, old: b.od === 1, off: 0.03, scenic: scenic((ax + bx) / 2, (ay + by) / 2) });
    }
  }
  // The white compound walls along the streets and the yard walls along the lanes: the side facing the street.
  // Their data are the wall's centre line: the face is half the thickness out (gardenWalls.ts THICK 0.32),
  // a street wall's stone plinth 4 cm further (ISSUES B48: at 3 cm the marks were inside the wall).
  const addLine = (ax: number, ay: number, bx: number, by: number, h: number, off: number, gone = false) => {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 3) return;
    const nx = (by - ay) / len, ny = -(bx - ax) / len;
    for (const sg of [1, -1]) {
      const s = facing((ax + bx) / 2 + nx * sg * 0.4, (ay + by) / 2 + ny * sg * 0.4, nx * sg, ny * sg);
      if (!s || !s.ok) continue;
      const sc = scenic((ax + bx) / 2, (ay + by) / 2);
      walls.push(sg > 0 ? { ax: bx, ay: by, bx: ax, by: ay, h, street: s.name, old: false, off, scenic: sc, gone } : { ax, ay, bx, by, h, street: s.name, old: false, off, scenic: sc, gone });
      return;
    }
  };
  const sw = world.streetWalls ?? [];
  // (苏州博物馆's free-standing street-wall pieces aren't drawn, gardenWalls.ts museumStreetWalls: still listed, nothing on them.)
  const museumStreetHidden = museumStreetWalls(world).hidden;
  for (let i = 0; i + 4 < sw.length; i += 5) if (sw[i + 4] === 2) addLine(sw[i], sw[i + 1], sw[i + 2], sw[i + 3], 3.8, 0.24, museumStreetHidden.has(i / 5));
  const yw = world.yardWalls ?? [];
  // (Not the lane walls of 丁1c, B170, from yardLaneFrom on: the picks below draw from one stream in wall order, so
  // walls added to a street would move every street's graffiti and ads after it, B134.)
  const ywEnd = Math.min(yw.length, (world.yardLaneFrom ?? Infinity) * 4);
  // (苏州博物馆's doubled yard walls aren't drawn, gardenWalls.ts museumYardWallsHidden: still listed and picked, so no
  // other wall's marks move, B134, but nothing is drawn on them.)
  const museumHidden = museumYardWallsHidden(world);
  for (let i = 0; i + 3 < ywEnd; i += 4) addLine(yw[i], yw[i + 1], yw[i + 2], yw[i + 3], 2.2, 0.19, museumHidden.has(i / 4));
  if (!walls.length) return null;

  // Street lengths, for graffiti per kilometre; each street's own rate (some streets have none).
  const length = new Map<string, number>();
  for (const s of segs) if (s.ok && s.name) length.set(s.name, (length.get(s.name) ?? 0) + Math.hypot(s.bx - s.ax, s.by - s.ay));
  const hash = (str: string) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
  const byStreet = new Map<string, Wall[]>();
  for (const w of walls) { if (!byStreet.has(w.street)) byStreet.set(w.street, []); byStreet.get(w.street)!.push(w); }

  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const quad = (w: Wall, t: number, z0: number, width: number, height: number, u0: number, v0: number, u1: number, v1: number, lift = 0) => {
    if (w.gone) return;
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay), ux = (w.bx - w.ax) / len, uy = (w.by - w.ay) / len;
    // Face to the left of a->b (the street side), a hair off the wall (papers stuck over each other a hair more).
    const nx = -uy, ny = ux, off = w.off + lift;
    const base = pos.length / 3;
    // (Seen from the street the wall's a->b runs right to left, so the picture's left edge is at t + width.)
    for (const [s, z, u, v] of [[t + width, z0, u0, v1], [t, z0, u1, v1], [t, z0 + height, u1, v0], [t + width, z0 + height, u0, v0]]) {
      const p = v3(w.ax + ux * s + nx * off, w.ay + uy * s + ny * off, z);
      pos.push(p.x, p.y, p.z);
      const n = v3(nx, ny, 0);
      nor.push(n.x, n.y, n.z);
      uv.push(u / ATLAS_W, 1 - v / ATLAS_H);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const rnd = mulberry(4242);
  // Graffiti and tags keep off the scenic areas' walls (the small ads don't: the lanes round them have those too).
  const pickWall = (list: Wall[], need: number) => {
    for (let k = 0; k < 8; k++) {
      const w = list[Math.floor(rnd() * list.length)];
      if (!w.scenic && Math.hypot(w.bx - w.ax, w.by - w.ay) >= need + 0.6) return w;
    }
    return null;
  };
  let pieces = 0, tags = 0, ads = 0;
  for (const [street, list] of byStreet) {
    const km = (length.get(street) ?? 0) / 1000;
    // Graffiti per km: 3-5 on the busy streets; 0-1 elsewhere, two streets in five none at all.
    const h = hash(street);
    const rate = BUSY.has(street) ? 3 + h * 2 : h < 0.4 ? 0 : (h - 0.4) / 0.6;
    const nPieces = Math.floor(rate * km + rnd());
    const nTags = Math.floor(nPieces * (2 + rnd()) + (rate > 0 ? rnd() : 0));
    for (let k = 0; k < nPieces; k++) {
      const width = 0.6 + rnd() * 1.9, height = Math.min(1.2, width / 2);
      const w = pickWall(list, width);
      if (!w) continue;
      const len = Math.hypot(w.bx - w.ax, w.by - w.ay), t = 0.3 + rnd() * (len - width - 0.6);
      const i = Math.floor(rnd() * PIECES.length), u0 = (i % 2) * 512, v0 = Math.floor(i / 2) * 256;
      // About three in ten painted half out by 城管: the right part cut off (the grey shows from the shader's blocks).
      const cut = rnd() < 0.3 ? 0.55 + rnd() * 0.25 : 1;
      quad(w, t, 0.3 + rnd() * 0.3, width * cut, height, u0, v0, u0 + 512 * cut, v0 + 256);
      pieces++;
    }
    for (let k = 0; k < nTags; k++) {
      const width = 0.25 + rnd() * 0.7;
      const w = pickWall(list, width);
      if (!w) continue;
      const len = Math.hypot(w.bx - w.ax, w.by - w.ay), t = 0.3 + rnd() * (len - width - 0.6);
      const i = Math.floor(rnd() * TAG_COUNT), u0 = (i % 4) * 256, v0 = TAGS_Y + Math.floor(i / 4) * 128;
      quad(w, t, 0.8 + rnd() * 1.0, width, width / 2, u0, v0, u0 + 256, v0 + 128);
      tags++;
    }
    // Small ads: one or two every 50 m of old-grade wall, now and then elsewhere.
    for (const w of list) {
      const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
      // (Per metre of wall, both sides of the lane counted: about one or two per 50 m of lane.)
      const chance = (w.old ? 0.014 : 0.0015) * len;
      if (len < 2 || rnd() >= chance) continue;
      const width = 0.8 + rnd() * 0.4;
      if (len < width + 0.6) continue;
      const t = 0.3 + rnd() * (len - width - 0.6);
      const i = Math.floor(rnd() * ADS.length), u0 = (i % 4) * 256, v0 = ADS_Y + Math.floor(i / 4) * 128;
      quad(w, t, 1.0 + rnd() * 0.6, width, width / 2, u0, v0, u0 + 256, v0 + 128);
      ads++;
    }
  }
  // Paper (B50): at the lane mouths, about one in five, and by the bars' doors: a cluster of two to six sheets
  // stuck over each other at reach height, the bars' mostly gig posters.
  let papers = 0;
  const paperGrid = new Map<string, Wall[]>();
  for (const w of walls) {
    if (w.scenic || Math.hypot(w.bx - w.ax, w.by - w.ay) < 1.6) continue;
    const k = `${Math.floor((w.ax + w.bx) / 40)},${Math.floor((w.ay + w.by) / 40)}`;
    if (!paperGrid.has(k)) paperGrid.set(k, []);
    paperGrid.get(k)!.push(w);
  }
  /** The plain wall nearest (x, y) within `max` metres, and where along it. */
  const wallNear = (x: number, y: number, max: number) => {
    let best: Wall | null = null, bd = max, bt = 0;
    for (let cx = Math.floor(x / 20) - 1; cx <= Math.floor(x / 20) + 1; cx++) for (let cy = Math.floor(y / 20) - 1; cy <= Math.floor(y / 20) + 1; cy++) {
      for (const w of paperGrid.get(`${cx},${cy}`) ?? []) {
        const dx = w.bx - w.ax, dy = w.by - w.ay, l2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (y - w.ay) * dy) / l2));
        const d = Math.hypot(w.ax + dx * t - x, w.ay + dy * t - y);
        if (d < bd) { bd = d; best = w; bt = t * Math.sqrt(l2); }
      }
    }
    return best ? { w: best, t: bt } : null;
  };
  const paperAt: number[] = [];
  const cluster = (w: Wall, t: number, count: number, gigs: number) => {
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    // (Where they are, for looking at them: the wall point and its face's normal.)
    if (paperAt.length < 400) { const ux = (w.bx - w.ax) / len, uy = (w.by - w.ay) / len; paperAt.push(w.ax + ux * t, w.ay + uy * t, -uy, ux); }
    let at = Math.max(0.3, Math.min(len - 0.3 - count * 0.45, t - count * 0.22));
    for (let k = 0; k < count && at < len - 0.5; k++) {
      const i = rnd() < gigs ? Math.floor(rnd() * 8) : 8 + Math.floor(rnd() * 8);
      const width = i < 8 ? 0.55 + rnd() * 0.1 : 0.36 + rnd() * 0.1, height = width * (PAPER_H / 128);
      if (at + width > len - 0.3) break;
      const u0 = (i % 8) * 128, v0 = PAPERS_Y + Math.floor(i / 8) * 256;
      quad(w, at, 0.9 + rnd() * 0.55, width, height, u0, v0, u0 + 128, v0 + PAPER_H, 0.004 * (k + 1));
      at += width * (0.55 + rnd() * 0.4);
      papers++;
    }
  };
  // Lane mouths: where a lane's end meets another street.
  const mouths = new Set<string>();
  world.roads.forEach((r, ri) => {
    if (r.b || (r.s !== 2 && r.s !== 5)) return;
    for (const e of [0, r.p.length - 2]) {
      const x = r.p[e], y = r.p[e + 1];
      const k = `${Math.round(x / 6)},${Math.round(y / 6)}`;
      if (mouths.has(k)) continue;
      const other = (cells.get(key(x, y)) ?? []).some((id) => {
        const g = segs[id];
        if (g.ri === ri) return false;
        const dx = g.bx - g.ax, dy = g.by - g.ay, t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (y - g.ay) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(g.ax + dx * t - x, g.ay + dy * t - y) < g.half + 1;
      });
      if (!other) continue;
      mouths.add(k);
      if (rnd() >= 0.2) continue;
      const near = wallNear(x, y, 10);
      if (near) cluster(near.w, near.t, 2 + Math.floor(rnd() * 3), 0.4);
    }
  });
  // The bars and small pubs.
  const sg = world.signs ?? [];
  let bars = 0;
  for (let i = 0; i + 7 < sg.length; i += 8) {
    if (!BAR.test(world.signTexts[sg[i + 7]] ?? '')) continue;
    const near = wallNear((sg[i] + sg[i + 2]) / 2, (sg[i + 1] + sg[i + 3]) / 2, 7);
    if (!near) continue;
    cluster(near.w, near.t, 3 + Math.floor(rnd() * 4), 0.8);
    bars++;
  }
  if (!idx.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  const texture = releaseCanvasAfterUpload(new THREE.CanvasTexture(paintAtlas()));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const material = new THREE.MeshLambertMaterial({
    // (Both sides: the map's north turns over in three.js, so the winding does too.)
    map: texture, transparent: true, alphaTest: 0.35, depthWrite: false, side: THREE.DoubleSide,
    // Flat on the ground: drawn once, not back then front, which also had three.js look the shader up again every draw (ISSUES F16).
    forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'streetMarks';
  mesh.userData.counts = { pieces, tags, ads, papers };
  mesh.userData.paperSpots = paperAt;
  console.info(`[streetMarks] ${pieces} graffiti, ${tags} tags, ${ads} small ads, ${papers} papers (${mouths.size} lane mouths, ${bars} bars)`);
  return mesh;
}
