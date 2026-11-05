// Satellite picture round a point of the real town (Esri World Imagery, ISSUES T9) with the full map's roads drawn
// over it in yellow and named, a dot every 10 m and the coordinates every 20 m, red rings at the points given: for
// placing a gate or a building at its real spot (ISSUES B126).
//
//   node scripts/sat-view.mjs 拙政园 430,1515 [55] [434,1501 ...]   -> data/cache/compare/sat-拙政园.png
//   (R: half the side in metres, default 60; env Z: zoom, default 19, about 0.25 m a pixel)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = ROOT + '/data/cache/compare/', TILES = DIR + 'tiles/';
mkdirSync(TILES, { recursive: true });
const core = JSON.parse(readFileSync(ROOT + '/data/suzhou-core.json', 'utf8'));
const [label, at, rArg, ...marks] = process.argv.slice(2);
const [cx, cy] = at.split(',').map(Number), R = +(rArg ?? 60), Z = +(process.env.Z ?? 19);
const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const N = 256 * 2 ** Z;
const toPx = (x, y) => { const lat = lat0 + y / M_LAT, lon = lon0 + x / M_LON; const s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N]; };
const [x0, y0] = toPx(cx - R, cy + R), [x1, y1] = toPx(cx + R, cy - R);
const tx0 = Math.floor(x0 / 256), tx1 = Math.floor(x1 / 256), ty0 = Math.floor(y0 / 256), ty1 = Math.floor(y1 / 256);
const files = [];
for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
  const f = `${TILES}${Z}_${tx}_${ty}.jpg`;
  if (!existsSync(f)) { const res = await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`); writeFileSync(f, Buffer.from(await res.arrayBuffer())); }
  files.push(f);
}
const out = `${DIR}sat-${label}.png`;
execFileSync('magick', ['montage', ...files, '-tile', `${tx1 - tx0 + 1}x`, '-geometry', '256x256+0+0', out]);
const ox = tx0 * 256, oy = ty0 * 256;
const P = (x, y) => { const [px, py] = toPx(x, y); return `${(px - ox).toFixed(1)},${(py - oy).toFixed(1)}`; };
const draws = [];
for (const r of core.roads) {
  let near = false; for (let i = 0; i < r.p.length; i += 2) if (Math.abs(r.p[i] - cx) < R * 1.5 && Math.abs(r.p[i + 1] - cy) < R * 1.5) near = true;
  if (!near) continue;
  const pts = []; for (let i = 0; i < r.p.length; i += 2) pts.push(P(r.p[i], r.p[i + 1]));
  draws.push('-stroke', '#ffe000', '-strokewidth', '1', '-fill', 'none', '-draw', `polyline ${pts.join(' ')}`);
  const nm = core.names[r.n]; if (nm) { const m = Math.floor(r.p.length / 4) * 2; draws.push('-stroke', 'none', '-fill', '#ffe000', '-draw', `text ${P(r.p[m], r.p[m + 1])} '${nm}'`); }
}
// grid every 10 m (labels every 20)
for (let gx = Math.ceil((cx - R) / 10) * 10; gx <= cx + R; gx += 10) for (let gy = Math.ceil((cy - R) / 10) * 10; gy <= cy + R; gy += 10) {
  draws.push('-stroke', 'none', '-fill', '#00ffff', '-draw', `point ${P(gx, gy)}`);
  if (gx % 20 === 0 && gy % 20 === 0) draws.push('-fill', '#00ffffaa', '-draw', `text ${P(gx, gy)} '${gx},${gy}'`);
}
for (const m of marks) { const [mx, my] = m.split(',').map(Number); const [px, py] = P(mx, my).split(',').map(Number); draws.push('-stroke', '#ff2020', '-strokewidth', '2', '-fill', 'none', '-draw', `circle ${px},${py} ${px + 6},${py}`); }
execFileSync('magick', [out, '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-pointsize', '13', ...draws, '-crop', `${Math.round(x1 - x0)}x${Math.round(y1 - y0)}+${Math.round(x0 - ox)}+${Math.round(y0 - oy)}`, '+repage', out]);
console.log(out);
