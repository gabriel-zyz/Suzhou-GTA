import * as THREE from 'three';
import { BuildingStyle, Front, RoadStandard, standardOf, type SignLook, type WorldData } from './types';
import { releaseCanvasAfterUpload, v3 } from './meshBuilder';
import { AD_BOXES, AD_DAYS0, AD_POSTERS, AD_SCREENS, paintAd, type Ad } from './adPaint';

// LED screens high on the malls and big printed posters on their walls (docs/art-style.html「广告」and
// 「大屏、海报、灯箱的画面」, ISSUES B49). Where, after the street views: the two shopping districts on
// 人民路, at 观前街 (第一百货, 美罗: red printed posters, a small screen, 2022) and at 南门 (泰华: a big
// screen on the corner mall, posters on the domed one, 2022). 察院场 and 凤凰街 have none.
//
// A screen goes on a mall's face to a 大马路, high up, under the roof line and clear of the big names
// on the wall; it changes picture every few seconds, each screen starting from a different one, and the
// airport countdown's number goes up a day a second (a game minute). The posters go on the district's
// other tall walls to the street, near one end, and do not change.

/** The crossings at the heart of each district: [street, cross street]. */
const DISTRICTS: [string, string][] = [['人民路', '观前街'], ['人民路', '竹辉路']];
const RADIUS = 160;
const SCREENS_PER = 2, POSTERS_PER = 4;
const SW = 512, SH = 288, PW = 240, PH = 384;
/** Seconds each picture stays on a screen. */
const SWITCH = 4;
/** The static screen pictures (all but the countdown, AD_SCREENS[0]) in an atlas 4 x 3. */
const COLS = 4, ROWS = 3;

/** Each chain's signboard look, by its name in town (the first board of that name). */
export function chainLooks(world: WorldData): Map<string, SignLook> {
  const out = new Map<string, SignLook>(), looks = world.signLooks ?? [];
  for (let i = 0; i + 7 < world.signs.length; i += 8) {
    const look = looks[world.signs[i + 6]], text = world.signTexts[world.signs[i + 7]];
    if (look?.real && text && !out.has(text)) out.set(text, look);
  }
  return out;
}

/**
 * The light-box adverts (AD_BOXES) as the town can show them: one for a chain with no shop in town (its board can't be
 * drawn, B63 renamed or dropped some) gives way to another that has one, in turn (ISSUES B68).
 */
export function boxesInTown(world: WorldData): Ad[] {
  const looks = chainLooks(world), ok = AD_BOXES.filter((ad) => !ad.n || looks.has(ad.n));
  let k = 0;
  return AD_BOXES.map((ad) => (!ad.n || looks.has(ad.n) ? ad : ok[k++ % ok.length]));
}

/** A rectangle on a wall: left-bottom corner at a + u * t0 (u along the wall, n out of it), w x h, from height z0. */
interface Spot { ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; t0: number; w: number; z0: number; h: number }

export interface Billboards {
  group: THREE.Group;
  update(elapsed: number): void;
}

export function buildBillboards(world: WorldData, anisotropy: number): Billboards | null {
  const names = world.names;
  const roadsNamed = (name: string) => world.roads.filter((r) => names[r.n] === name);
  // The district centres.
  const centres: [number, number][] = [];
  for (const [a, b] of DISTRICTS) {
    let best = Infinity, at: [number, number] | null = null;
    for (const r of roadsNamed(a)) for (const q of roadsNamed(b)) {
      for (let i = 0; i < r.p.length; i += 2) for (let j = 0; j < q.p.length; j += 2) {
        const d = Math.hypot(r.p[i] - q.p[j], r.p[i + 1] - q.p[j + 1]);
        if (d < best) { best = d; at = [r.p[i], r.p[i + 1]]; }
      }
    }
    if (at && best < 30) centres.push(at);
  }
  if (!centres.length) return null;

  // The streets near the districts, for what a wall faces.
  const segs: { ax: number; ay: number; bx: number; by: number; half: number; s: RoadStandard | null }[] = [];
  for (const r of world.roads) {
    if (r.b) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      if (!centres.some(([cx, cy]) => Math.hypot(r.p[i] - cx, r.p[i + 1] - cy) < RADIUS + 200)) continue;
      segs.push({ ax: r.p[i], ay: r.p[i + 1], bx: r.p[i + 2], by: r.p[i + 3], half: r.w / 2, s: standardOf(r) });
    }
  }
  /** The kind of street in front of a wall's face at (x, y), facing (nx, ny), within 25 m. */
  const facing = (x: number, y: number, nx: number, ny: number): RoadStandard | null => {
    let best: RoadStandard | null = null, bd = 25;
    for (const s of segs) {
      const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
      const px = s.ax + dx * t, py = s.ay + dy * t;
      if ((px - x) * nx + (py - y) * ny <= 0) continue;
      const d = Math.hypot(px - x, py - y) - s.half;
      if (d < bd) { bd = d; best = s.s; }
    }
    return best;
  };
  // The signboards on the walls (the malls' big names high up): a screen or poster keeps clear of them.
  const boards: number[][] = [];
  for (let i = 0; i + 7 < world.signs.length; i += 8) {
    const [x0, y0, x1, y1, z, h] = world.signs.slice(i, i + 6);
    if (centres.some(([cx, cy]) => Math.hypot(x0 - cx, y0 - cy) < RADIUS + 60)) boards.push([x0, y0, x1, y1, z, h]);
  }
  const clear = (sp: Spot) => boards.every(([x0, y0, x1, y1, z, h]) => {
    // Not on this wall (more than a metre and a half off its line), or beside or above or below the rectangle.
    const off = (x: number, y: number) => Math.abs((x - sp.ax) * sp.nx + (y - sp.ay) * sp.ny);
    if (off(x0, y0) > 1.5 && off(x1, y1) > 1.5) return true;
    const t = (x: number, y: number) => (x - sp.ax) * sp.ux + (y - sp.ay) * sp.uy;
    const [ta, tb] = [Math.min(t(x0, y0), t(x1, y1)), Math.max(t(x0, y0), t(x1, y1))];
    return tb < sp.t0 - 0.5 || ta > sp.t0 + sp.w + 0.5 || z + h < sp.z0 - 0.5 || z > sp.z0 + sp.h + 0.5;
  });

  // The walls to the street in each district, longest first.
  interface Wall { b: number; e: number; ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; len: number; top: number; style: number; road: RoadStandard; d: number }
  const walls: Wall[][] = centres.map(() => []);
  world.buildings.forEach((b, bi) => {
    if (b.h < 12 || (b.s !== BuildingStyle.Commercial && b.s !== BuildingStyle.Modern)) return;
    const n = b.p.length / 2;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += b.p[i * 2]; cy += b.p[i * 2 + 1]; }
    cx /= n; cy /= n;
    const di = centres.findIndex(([x, y]) => Math.hypot(cx - x, cy - y) < RADIUS);
    if (di < 0) return;
    const fronts = new Map<number, number>();
    for (let i = 0; i + 1 < (b.fr?.length ?? 0); i += 2) fronts.set(b.fr![i], b.fr![i + 1]);
    for (let e = 0; e < n; e++) {
      if (!fronts.get(e) || fronts.get(e) === Front.None) continue;
      const ax = b.p[e * 2], ay = b.p[e * 2 + 1], bx = b.p[((e + 1) % n) * 2], by = b.p[((e + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 6) continue;
      // Outward normal of a counter-clockwise ring; seen from outside, a -> b runs left to right.
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy, ny = -ux;
      const road = facing((ax + bx) / 2 + nx * 0.5, (ay + by) / 2 + ny * 0.5, nx, ny);
      if (road !== RoadStandard.Main && road !== RoadStandard.Street) continue;
      walls[di].push({ b: bi, e, ax, ay, ux, uy, nx, ny, len, top: b.h, style: b.s, road, d: Math.hypot(cx - centres[di][0], cy - centres[di][1]) });
    }
  });

  const screens: Spot[] = [], posters: Spot[] = [];
  for (const list of walls) {
    const used = new Set<number>(), usedWall = new Set<string>();
    // Screens: a mall's face to a 大马路, 16 m or more; at most 14 m wide, its foot 8 m up or more.
    const big = list.filter((w) => w.style === BuildingStyle.Commercial && w.road === RoadStandard.Main && w.len >= 16 && w.top >= 15).sort((p, q) => q.len - p.len);
    let n = 0;
    for (const w of big) {
      if (n >= SCREENS_PER || used.has(w.b)) continue;
      let width = Math.min(14, w.len * 0.55), height = (width * 9) / 16;
      const top = w.top - 1.8;
      if (top - height < 8) { height = top - 8; width = (height * 16) / 9; }
      if (width < 6) continue;
      const sp: Spot = { ...w, t0: (w.len - width) / 2, w: width, z0: top - height, h: height };
      if (!clear(sp)) continue;
      screens.push(sp); used.add(w.b); usedWall.add(`${w.b}:${w.e}`); n++;
    }
    // Posters: the district's other tall walls to the street, near the wall's nearer end to the crossing.
    const rest = list.filter((w) => !used.has(w.b) && !usedWall.has(`${w.b}:${w.e}`)).sort((p, q) => q.top - p.top || p.d - q.d);
    n = 0;
    for (const w of rest) {
      if (n >= POSTERS_PER || used.has(w.b)) continue;
      const width = Math.min(7, w.len * 0.4, w.top * 0.3), height = width * 1.6, top = w.top - 1.2;
      if (top - height < 6 || width < 3) continue;
      for (const t0 of [0.8, w.len - width - 0.8]) {
        const sp: Spot = { ...w, t0, w: width, z0: top - height, h: height };
        if (!clear(sp)) continue;
        posters.push(sp); used.add(w.b); n++;
        break;
      }
    }
  }
  if (!screens.length && !posters.length) return null;

  const looks = chainLooks(world);
  const group = new THREE.Group();
  group.name = 'billboards';
  const yaw = (sp: Spot) => Math.atan2(sp.nx, -sp.ny);
  const centre = (sp: Spot, out: number) => v3(sp.ax + sp.ux * (sp.t0 + sp.w / 2) + sp.nx * out, sp.ay + sp.uy * (sp.t0 + sp.w / 2) + sp.ny * out, sp.z0 + sp.h / 2);

  // ---------- screens ----------
  const atlas = document.createElement('canvas');
  atlas.width = SW * COLS;
  atlas.height = SH * ROWS;
  const ag = atlas.getContext('2d')!;
  const one = document.createElement('canvas');
  one.width = SW;
  one.height = SH;
  const og = one.getContext('2d', { willReadFrequently: true })!;
  AD_SCREENS.slice(1).forEach((ad, i) => {
    paintAd(og, SW, SH, ad, 'screen', ad.n ? looks.get(ad.n) : undefined);
    ag.drawImage(one, (i % COLS) * SW, Math.floor(i / COLS) * SH);
  });
  const atlasMap = releaseCanvasAfterUpload(new THREE.CanvasTexture(atlas));
  // The countdown keeps its own canvas, painted again each second while it is showing.
  const clock = document.createElement('canvas');
  clock.width = SW;
  clock.height = SH;
  const cg = clock.getContext('2d', { willReadFrequently: true })!;
  paintAd(cg, SW, SH, AD_SCREENS[0], 'screen', undefined, AD_DAYS0);
  const clockMap = new THREE.CanvasTexture(clock);
  // Painted again every game day (not halved on the low picture tier, textureSize.ts).
  clockMap.userData.live = true;
  for (const t of [atlasMap, clockMap]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; }
  // Lit from within: the picture is the light (art-style: emissive for LED screens and light boxes only).
  const lit = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.92 });
  const atlasMat = lit(atlasMap), clockMat = lit(clockMap);
  const frameMat = new THREE.MeshLambertMaterial({ color: '#26282b' });
  const shown: { mesh: THREE.Mesh; start: number; at: number }[] = [];
  screens.forEach((sp, i) => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(sp.w + 0.6, sp.h + 0.6, 0.4), frameMat);
    frame.position.copy(centre(sp, 0.2));
    frame.rotation.y = yaw(sp);
    frame.castShadow = true;
    group.add(frame);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sp.w, sp.h), atlasMat);
    mesh.position.copy(centre(sp, 0.41));
    mesh.rotation.y = yaw(sp);
    group.add(mesh);
    // Each screen starts from a different picture.
    shown.push({ mesh, start: (i * 5 + 3) % AD_SCREENS.length, at: -1 });
  });
  const show = (s: (typeof shown)[number], k: number) => {
    s.at = k;
    const uv = s.mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
    let u0 = 0, v0 = 0, u1 = 1, v1 = 1;
    if (k === 0) s.mesh.material = clockMat;
    else {
      s.mesh.material = atlasMat;
      const i = k - 1, c = i % COLS, r = Math.floor(i / COLS);
      u0 = c / COLS; u1 = (c + 1) / COLS; v1 = 1 - r / ROWS; v0 = 1 - (r + 1) / ROWS;
    }
    // PlaneGeometry's corners: top-left, top-right, bottom-left, bottom-right.
    uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
    uv.needsUpdate = true;
  };
  for (const s of shown) show(s, s.start);

  // ---------- posters ----------
  if (posters.length) {
    const pc = document.createElement('canvas');
    pc.width = PW * AD_POSTERS.length;
    pc.height = PH;
    const pg = pc.getContext('2d')!;
    const p1 = document.createElement('canvas');
    p1.width = PW;
    p1.height = PH;
    const p1g = p1.getContext('2d', { willReadFrequently: true })!;
    AD_POSTERS.forEach((ad, i) => {
      paintAd(p1g, PW, PH, ad, 'poster', ad.n ? looks.get(ad.n) : undefined);
      pg.drawImage(p1, i * PW, 0);
    });
    const map = releaseCanvasAfterUpload(new THREE.CanvasTexture(pc));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = anisotropy;
    const mat = new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    posters.forEach((sp, i) => {
      const geo = new THREE.PlaneGeometry(sp.w, sp.h);
      const k = i % AD_POSTERS.length, uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      const u0 = k / AD_POSTERS.length, u1 = (k + 1) / AD_POSTERS.length;
      uv.setXY(0, u0, 1); uv.setXY(1, u1, 1); uv.setXY(2, u0, 0); uv.setXY(3, u1, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(centre(sp, 0.06));
      mesh.rotation.y = yaw(sp);
      group.add(mesh);
    });
  }
  console.info(`[billboards] ${screens.length} screens, ${posters.length} posters`);

  let second = -1;
  return {
    group,
    update(elapsed: number) {
      const step = Math.floor(elapsed / SWITCH);
      let counting = false;
      for (const s of shown) {
        const k = (s.start + step) % AD_SCREENS.length;
        if (k !== s.at) show(s, k);
        if (k === 0) counting = true;
      }
      // A day a second (a game minute), only ever up.
      const now = Math.floor(elapsed);
      if (counting && now !== second) {
        second = now;
        paintAd(cg, SW, SH, AD_SCREENS[0], 'screen', undefined, AD_DAYS0 + now);
        clockMap.needsUpdate = true;
      }
    },
  };
}
