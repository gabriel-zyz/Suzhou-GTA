import * as THREE from 'three';
import { BuildingStyle, Front, type WorldData } from './types';
import { releaseCanvasAfterUpload, v3 } from './meshBuilder';

// What people have put on the walls (docs/art-style.html「街头和破旧」, ISSUES B46): coloured
// graffiti pieces in GTA's fat round letters, marker tags, and the sprayed small ads (疏通下水道,
// 收旧空调 and a phone number, its middle digits smudged) with the grey blocks where 城管 painted
// earlier ones out. Transparent quads a hair off the wall, from one atlas painted when the game loads.
//
// How many and where, as the design has it: graffiti 3-5 a kilometre on 十全街 and 五卅路, 0-1 on the
// other streets (some none); tags two or three times as many; small ads on the old grade's walls (the
// lanes, b.od) one or two every 50 m, now and then on the other streets. Never on gardens, temples,
// landmarks or named buildings, nor on the paved pedestrian and stone streets. The words are made up;
// nothing rude, no gangs, no real numbers.

const ATLAS = 1024;
/** Atlas regions: 4 pieces 512 x 256, then 8 tags and 8 ads 256 x 128. */
const PIECES = ['GUSU', 'SZ512', 'MOAT', 'ZAN'];
const TAGS = ['zk', 'Rio', 'AH7', 'lu', 'Moe', 'K2', 'tofu', 'Sb'];
const ADS = ['疏通下水道', '收旧空调', '管道疏通', '回收旧家电', '修水电', '搬家', '开锁换锁', '高价回收'];
/** The streets with the most graffiti (art-style: 十全街, 五卅路 3-5 a km). */
const BUSY = new Set(['十全街', '五卅路']);

function paintAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = ATLAS;
  const g = c.getContext('2d')!;
  const rnd = mulberry(7);
  // Graffiti pieces: fat letters, a light-to-dark fill, a black outline and a white rim, a few drips.
  const fills = [['#ffe14d', '#ff7a1a'], ['#7cf0ff', '#2b6cff'], ['#ff8be0', '#b0179a'], ['#b6ff6b', '#2a9a3a']];
  PIECES.forEach((word, i) => {
    const x0 = (i % 2) * 512, y0 = Math.floor(i / 2) * 256;
    g.save();
    g.translate(x0 + 256, y0 + 128);
    g.rotate((rnd() - 0.5) * 0.12);
    g.font = `900 ${word.length > 4 ? 120 : 150}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 34; g.strokeStyle = '#ffffff'; g.strokeText(word, 0, 0);
    g.lineWidth = 20; g.strokeStyle = '#111111'; g.strokeText(word, 0, 0);
    const grad = g.createLinearGradient(0, -70, 0, 70);
    grad.addColorStop(0, fills[i][0]);
    grad.addColorStop(1, fills[i][1]);
    g.fillStyle = grad;
    g.fillText(word, 0, 0);
    // Shine on the upper half of the letters.
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(-256, -70, 512, 30);
    g.globalCompositeOperation = 'source-over';
    // Drips from the bottom edge.
    g.fillStyle = fills[i][1];
    for (let k = 0; k < 6; k++) {
      const x = -180 + rnd() * 360, len = 18 + rnd() * 50;
      g.fillRect(x, 52, 5, len);
      g.beginPath(); g.arc(x + 2.5, 52 + len, 4, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  });
  // Tags: one quick stroke of marker or spray, black or a single colour.
  const inks = ['#111111', '#111111', '#c0262b', '#1d3fa8', '#111111', '#3b3b3b', '#7a1fa2', '#111111'];
  TAGS.forEach((t, i) => {
    const x0 = (i % 4) * 256, y0 = 512 + Math.floor(i / 4) * 128;
    g.save();
    g.translate(x0 + 128, y0 + 64);
    g.rotate(-0.15 + rnd() * 0.2);
    g.font = `italic 700 ${64 + rnd() * 20}px "Marker Felt", "Brush Script MT", "Comic Sans MS", cursive`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = inks[i];
    g.fillText(t, 0, 0);
    // The flourish underneath.
    g.strokeStyle = inks[i];
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(-70, 34); g.quadraticCurveTo(0, 50 + rnd() * 10, 80, 26); g.stroke();
    g.restore();
  });
  // Small ads: sprayed characters and a number with its middle smudged, red or black, soft-edged.
  ADS.forEach((text, i) => {
    const x0 = (i % 4) * 256, y0 = 768 + Math.floor(i / 4) * 128;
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
  return c;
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
interface Wall { ax: number; ay: number; bx: number; by: number; h: number; street: string; old: boolean }

/** The marks on the walls, one mesh. */
export function buildStreetMarks(world: WorldData, anisotropy: number): THREE.Mesh | null {
  const names = world.names;
  // Streets by 20 m cell, for the street a wall faces.
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / 20)},${Math.floor(y / 20)}`;
  const segs: { ax: number; ay: number; bx: number; by: number; half: number; name: string; ok: boolean }[] = [];
  for (const r of world.roads) {
    const name = r.n != null && r.n >= 0 ? names[r.n] ?? '' : '';
    // (Not the paved pedestrian and stone streets: the new grade, kept clean.)
    const ok = !r.b && r.k <= 2 && r.s !== 3 && r.s !== 4;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s = { ax: r.p[i], ay: r.p[i + 1], bx: r.p[i + 2], by: r.p[i + 3], half: r.w / 2, name, ok };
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
  }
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

  const walls: Wall[] = [];
  const skip: number[] = [BuildingStyle.Temple, BuildingStyle.Garden, BuildingStyle.Museum, BuildingStyle.Pagoda];
  for (const b of world.buildings) {
    if (b.n != null || skip.includes(b.s) || b.h < 3) continue;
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
      walls.push({ ax: bx, ay: by, bx: ax, by: ay, h: b.h, street: s.name, old: b.od === 1 });
    }
  }
  // The white compound walls along the streets and the yard walls along the lanes: the side facing the street.
  const addLine = (ax: number, ay: number, bx: number, by: number, h: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 3) return;
    const nx = (by - ay) / len, ny = -(bx - ax) / len;
    for (const sg of [1, -1]) {
      const s = facing((ax + bx) / 2 + nx * sg * 0.4, (ay + by) / 2 + ny * sg * 0.4, nx * sg, ny * sg);
      if (!s || !s.ok) continue;
      walls.push(sg > 0 ? { ax: bx, ay: by, bx: ax, by: ay, h, street: s.name, old: false } : { ax, ay, bx, by, h, street: s.name, old: false });
      return;
    }
  };
  const sw = world.streetWalls ?? [];
  for (let i = 0; i + 4 < sw.length; i += 5) if (sw[i + 4] === 2) addLine(sw[i], sw[i + 1], sw[i + 2], sw[i + 3], 3.8);
  const yw = world.yardWalls ?? [];
  for (let i = 0; i + 3 < yw.length; i += 4) addLine(yw[i], yw[i + 1], yw[i + 2], yw[i + 3], 2.2);
  if (!walls.length) return null;

  // Street lengths, for graffiti per kilometre; each street's own rate (some streets have none).
  const length = new Map<string, number>();
  for (const s of segs) if (s.ok && s.name) length.set(s.name, (length.get(s.name) ?? 0) + Math.hypot(s.bx - s.ax, s.by - s.ay));
  const hash = (str: string) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
  const byStreet = new Map<string, Wall[]>();
  for (const w of walls) { if (!byStreet.has(w.street)) byStreet.set(w.street, []); byStreet.get(w.street)!.push(w); }

  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const quad = (w: Wall, t: number, z0: number, width: number, height: number, u0: number, v0: number, u1: number, v1: number) => {
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay), ux = (w.bx - w.ax) / len, uy = (w.by - w.ay) / len;
    // Face to the left of a->b (the street side), a hair off the wall.
    const nx = -uy, ny = ux, off = 0.03;
    const base = pos.length / 3;
    // (Seen from the street the wall's a->b runs right to left, so the picture's left edge is at t + width.)
    for (const [s, z, u, v] of [[t + width, z0, u0, v1], [t, z0, u1, v1], [t, z0 + height, u1, v0], [t + width, z0 + height, u0, v0]]) {
      const p = v3(w.ax + ux * s + nx * off, w.ay + uy * s + ny * off, z);
      pos.push(p.x, p.y, p.z);
      const n = v3(nx, ny, 0);
      nor.push(n.x, n.y, n.z);
      uv.push(u / ATLAS, 1 - v / ATLAS);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const rnd = mulberry(4242);
  const pickWall = (list: Wall[], need: number) => {
    for (let k = 0; k < 8; k++) {
      const w = list[Math.floor(rnd() * list.length)];
      if (Math.hypot(w.bx - w.ax, w.by - w.ay) >= need + 0.6) return w;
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
      const i = Math.floor(rnd() * TAGS.length), u0 = (i % 4) * 256, v0 = 512 + Math.floor(i / 4) * 128;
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
      const i = Math.floor(rnd() * ADS.length), u0 = (i % 4) * 256, v0 = 768 + Math.floor(i / 4) * 128;
      quad(w, t, 1.0 + rnd() * 0.6, width, width / 2, u0, v0, u0 + 256, v0 + 128);
      ads++;
    }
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
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'streetMarks';
  mesh.userData.counts = { pieces, tags, ads };
  console.info(`[streetMarks] ${pieces} graffiti, ${tags} tags, ${ads} small ads`);
  return mesh;
}
