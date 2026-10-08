// Measures the green belt along both banks of the moat (环古城风貌带) on the satellite (Esri World
// Imagery, ISSUES T9), for build-mini.mjs to lay out again (ISSUES B61). Every 10 m along the moat's
// centre line, on each bank: out from the water's edge, how far the trees and lawns run before a
// street, a building or other water. Paths and paving between the trees don't end the belt; 8 m with
// nothing green does. Full-size map metres (data/suzhou-core.json); tiles cached in data/cache/sat.
//
//   node scripts/moat-band.mjs            -> data/moat-band.json
//   node scripts/moat-band.mjs --shot     also data/cache/compare/moat-band_<n>.png, the belt over the satellite

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { BoxGrid, closestOnSegment, pointInRing, unflat } from './lib/geometry.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const TILES = ROOT + '/data/cache/sat/';
mkdirSync(TILES, { recursive: true });
const core = JSON.parse(readFileSync(ROOT + '/data/suzhou-core.json', 'utf8'));
const nameOf = (n) => (n != null && n >= 0 ? core.names[n] : '');

/** Station spacing along the moat, how far out a belt may run, and how much bare ground ends it (m). */
const STEP = 10, REACH = 90, GAP = 8;
/** Zoom of the imagery: about 0.5 m a pixel here. */
const Z = 18;

// ----- the full map's projection (build-world.mjs) and web mercator -----
const { lat: lat0, lon: lon0 } = core.meta.origin;
const phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const N = 256 * 2 ** Z;
const toPx = (x, y) => {
  const lat = lat0 + y / M_LAT, lon = lon0 + x / M_LON;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N];
};

// ----- tiles: fetched once, decoded to RGB with ImageMagick -----
const decoded = new Map();
async function fetchTile(tx, ty) {
  const f = `${TILES}${Z}_${tx}_${ty}.jpg`;
  if (existsSync(f)) return f;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`);
    if (res.ok) { writeFileSync(f, Buffer.from(await res.arrayBuffer())); return f; }
  }
  throw new Error(`tile ${tx},${ty} failed`);
}
function tileRGB(tx, ty) {
  const k = `${tx},${ty}`;
  let t = decoded.get(k);
  if (!t) {
    t = execFileSync('magick', [`${TILES}${Z}_${tx}_${ty}.jpg`, '-resize', '256x256!', 'rgb:-'], { maxBuffer: 1 << 20 });
    decoded.set(k, t);
  }
  return t;
}
const rgbAt = (px, py) => {
  const tx = Math.floor(px / 256), ty = Math.floor(py / 256);
  const t = tileRGB(tx, ty), i = (Math.floor(py - ty * 256) * 256 + Math.floor(px - tx * 256)) * 3;
  return [t[i], t[i + 1], t[i + 2]];
};
/** Trees and grass: clearly greener than red and blue; very dark pixels (shadow) count as neither. */
const isGreen = ([r, g, b]) => g - Math.max(r, b) >= 6 && r + g + b > 90 && r + g + b < 560;
/** Share of green pixels in a 3 m square. */
const greenAt = (x, y) => {
  let n = 0, g = 0;
  for (let u = -1.5; u <= 1.5; u += 0.5) for (let v = -1.5; v <= 1.5; v += 0.5) {
    const [px, py] = toPx(x + u, y + v);
    n++;
    if (isGreen(rgbAt(px, py))) g++;
  }
  return g / n;
};

// ----- the moat, the streets, the buildings, the other water -----
function joinLines(lines) {
  const left = lines.map((l) => unflat(l.p));
  let ring = left.shift();
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  for (let guard = 0; left.length && guard < 100; guard++) {
    const end = ring[ring.length - 1];
    const i = left.findIndex((l) => same(l[0], end) || same(l[l.length - 1], end));
    if (i < 0) break;
    let l = left.splice(i, 1)[0];
    if (!same(l[0], end)) l = l.slice().reverse();
    ring = ring.concat(l.slice(1));
  }
  if (same(ring[0], ring[ring.length - 1])) ring.pop();
  return ring;
}
const moatRing = joinLines(core.water.lines.filter((l) => nameOf(l.n) === '外城河'));
const ringFlat = moatRing.flat();
const polys = core.water.polys.map((w) => ({ ring: unflat(w.p), holes: (w.hl ?? []).map(unflat) }));
const inPoly = (q, x, y) => pointInRing([x, y], q.ring) && !q.holes.some((h) => pointInRing([x, y], h));
// The moat's own water: every polygon the centre line runs through.
const moatPolys = polys.filter((q) => moatRing.some(([x, y], i) => i % 4 === 0 && inPoly(q, x, y)));
const otherPolys = polys.filter((q) => !moatPolys.includes(q));
const polyGrid = (list) => {
  const g = new BoxGrid(100);
  for (const q of list) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of q.ring) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    g.add(a, b, c, d, q);
  }
  return g;
};
const moatGrid = polyGrid(moatPolys), otherGrid = polyGrid(otherPolys);
const inMoat = (x, y) => [...moatGrid.near(x, y, 0)].some((q) => inPoly(q, x, y));
const inOther = (x, y) => [...otherGrid.near(x, y, 0)].some((q) => inPoly(q, x, y));
const buildings = polyGrid(core.buildings.map((b) => ({ ring: unflat(b.p), holes: [] })));
const inBuilding = (x, y) => [...buildings.near(x, y, 0)].some((q) => inPoly(q, x, y));
// Streets (anything a car or a crowd uses, with its pavement) end a belt; footpaths and the bridges over the moat don't.
const streets = new BoxGrid(40);
for (const r of core.roads) {
  if (r.k === 4) continue;
  const reach = r.w / 2 + (r.k <= 1 ? 3 : r.k === 3 ? 1 : 0.5);
  for (let j = 0; j + 3 < r.p.length; j += 2) {
    const [ax, ay, bx, by] = r.p.slice(j, j + 4);
    streets.add(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach, { ax, ay, bx, by, reach, b: r.b });
  }
}
const onStreet = (x, y) => [...streets.near(x, y, 0)].some((s) => !s.b && closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.reach);
const onBridge = (x, y) => [...streets.near(x, y, 0)].some((s) => s.b && closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.reach);

// ----- stations every STEP m round the ring -----
const stations = [];
{
  const n = moatRing.length;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = moatRing[i], [bx, by] = moatRing[(i + 1) % n];
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-6) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let t = carry; t < L; t += STEP) stations.push({ x: ax + ux * t, y: ay + uy * t, ux, uy });
    carry = (carry - L) % STEP;
    if (carry < 0) carry += STEP;
  }
  // Each station's normal from the line around it (the vertices bend sharply in places).
  for (let i = 0; i < stations.length; i++) {
    const a = stations[(i - 2 + stations.length) % stations.length], b = stations[(i + 2) % stations.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    stations[i].tx = (b.x - a.x) / L;
    stations[i].ty = (b.y - a.y) / L;
  }
}

// Tiles for every spot the scan may look at.
{
  const need = new Set();
  for (const s of stations) for (const side of [1, -1]) for (let d = 0; d <= 60 + REACH + 4; d += 20) {
    const [px, py] = toPx(s.x - s.ty * side * d, s.y + s.tx * side * d);
    for (const ex of [-1, 0, 1]) for (const ey of [-1, 0, 1]) need.add(`${Math.floor(px / 256) + ex},${Math.floor(py / 256) + ey}`);
  }
  const list = [...need].map((k) => k.split(',').map(Number));
  console.log(`[moat-band] ${stations.length} stations, ${list.length} tiles`);
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(([tx, ty]) => fetchTile(tx, ty)));
}

/** One bank at one station: [water edge from the centre line, belt width] (m), or the belt 0 where there is no bank. */
function scan(s, side) {
  // Left of the line's direction for side 1.
  const nx = -s.ty * side, ny = s.tx * side;
  let d0 = -1;
  for (let d = 0; d < 80; d += 0.5) if (!inMoat(s.x + nx * d, s.y + ny * d) && !inMoat(s.x + nx * (d + 1), s.y + ny * (d + 1))) { d0 = d; break; }
  if (d0 < 0) return [0, 0];
  let lastGreen = 0;
  for (let e = 0; e <= REACH; e += 1) {
    const x = s.x + nx * (d0 + e), y = s.y + ny * (d0 + e);
    if (onBridge(x, y)) return [d0, 0];
    if (onStreet(x, y) || inBuilding(x, y) || inOther(x, y) || inMoat(x, y)) break;
    if (greenAt(x, y) >= 0.35) lastGreen = e + 1;
    else if (e - lastGreen >= GAP) break;
  }
  return [d0, lastGreen];
}

const inner = [], outer = [];
const innerSide = (s) => (pointInRing([s.x - s.ty * 5, s.y + s.tx * 5], moatRing) ? 1 : -1);
for (const s of stations) {
  const si = innerSide(s);
  inner.push(scan(s, si));
  outer.push(scan(s, -si));
}
// A running median over five stations (50 m) takes out single trees and gaps.
const smooth = (list) => list.map((_, i) => {
  if (list[i][1] === 0 && list[i][0] === 0) return 0;
  const w = [];
  for (let k = -2; k <= 2; k++) w.push(list[(i + k + list.length) % list.length][1]);
  return w.sort((a, b) => a - b)[2];
});
const wi = smooth(inner), wo = smooth(outer);
const out = {
  note: 'ISSUES B61: the moat belt measured on the satellite. Stations every `step` m round the moat centre line (full-size map metres): [x, y, tx, ty] (point, direction); per bank [water edge, belt width] from the centre line.',
  step: STEP,
  stations: stations.map((s) => [Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, Math.round(s.tx * 1000) / 1000, Math.round(s.ty * 1000) / 1000, innerSide(s)]),
  inner: inner.map(([d], i) => [d, wi[i]]),
  outer: outer.map(([d], i) => [d, wo[i]]),
};
writeFileSync(ROOT + '/data/moat-band.json', JSON.stringify(out));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`[moat-band] inner belt mean ${mean(wi).toFixed(1)} m, outer ${mean(wo).toFixed(1)} m; none inner ${wi.filter((w) => w < 3).length}, none outer ${wo.filter((w) => w < 3).length} of ${stations.length}`);

if (process.argv.includes('--shot')) {
  // The belts drawn over the satellite, in eight pieces round the ring.
  const DIR = ROOT + '/data/cache/compare/';
  mkdirSync(DIR, { recursive: true });
  const parts = 8, per = Math.ceil(stations.length / parts);
  for (let p = 0; p < parts; p++) {
    const idx = [];
    for (let i = p * per; i < Math.min(stations.length, (p + 1) * per); i++) idx.push(i);
    const pts = [];
    for (const i of idx) {
      const s = stations[i], si = out.stations[i][4];
      for (const [list, side] of [[out.inner, si], [out.outer, -si]]) {
        const [d, w] = list[i], nx = -s.ty * side, ny = s.tx * side;
        pts.push([s.x + nx * d, s.y + ny * d], [s.x + nx * (d + w), s.y + ny * (d + w)]);
      }
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { const [u, v] = toPx(x, y); x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v); }
    x0 -= 60; y0 -= 60; x1 += 60; y1 += 60;
    const tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256), tx1 = Math.floor(x1 / 256), ty1 = Math.floor(y1 / 256);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) await fetchTile(tx, ty);
    const files = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) files.push(`${TILES}${Z}_${tx}_${ty}.jpg`);
    const mont = DIR + 'moat-band_m.png';
    execFileSync('montage', [...files, '-tile', `${tx1 - tx0 + 1}x`, '-geometry', '+0+0', mont]);
    const W = tx1 - tx0 + 1, ox = tx0 * 256, oy = ty0 * 256;
    let svg = '';
    for (const i of idx) {
      const s = stations[i], si = out.stations[i][4];
      for (const [list, side, col] of [[out.inner, si, '#ff0'], [out.outer, -si, '#f0f']]) {
        const [d, w] = list[i], nx = -s.ty * side, ny = s.tx * side;
        const [a, b] = toPx(s.x + nx * d, s.y + ny * d), [c, e] = toPx(s.x + nx * (d + w), s.y + ny * (d + w));
        svg += `<line x1="${a - ox}" y1="${b - oy}" x2="${c - ox}" y2="${e - oy}" stroke="${col}" stroke-width="3" stroke-opacity="0.7"/>`;
      }
    }
    const svgFile = DIR + 'moat-band_o.svg';
    writeFileSync(svgFile, `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 256}" height="${(ty1 - ty0 + 1) * 256}">${svg}</svg>`);
    const outFile = `${DIR}moat-band_${p}.png`;
    execFileSync('magick', [mont, '-background', 'none', svgFile, '-composite', '-resize', '1400x1400>', outFile]);
    console.log(outFile);
  }
}
