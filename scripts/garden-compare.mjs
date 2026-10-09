// Satellite picture of one garden (园林) for checking its planting, water and rockeries against the game
// (ROADMAP phase 4, ISSUES G12): the real garden's outline (data/suzhou-core.json green, same name) in red over
// Esri satellite tiles, framed with PAD metres round it. Pair it with a top-down shot.mjs of the compact map.
//
//   node scripts/garden-compare.mjs 拙政园   -> data/cache/compare/garden-拙政园.png
//   (env PAD: margin in metres, default 25; Z: satellite zoom, default 19)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = ROOT + '/data/cache/compare/';
const TILES = DIR + 'tiles/';
mkdirSync(TILES, { recursive: true });
const core = JSON.parse(readFileSync(ROOT + '/data/suzhou-core.json', 'utf8'));
const name = process.argv[2];
const pad = +(process.env.PAD ?? 25);
const Z = +(process.env.Z ?? 19);

const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const N = 256 * 2 ** Z;
const toPx = (x, y) => {
  const lat = lat0 + y / M_LAT, lon = lon0 + x / M_LON;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N];
};

const idx = core.names.indexOf(name);
const rings = core.green.filter((g) => g.n === idx).map((g) => g.p);
if (!rings.length) throw new Error(`没有找到园林「${name}」`);
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const p of rings) for (let i = 0; i < p.length; i += 2) {
  minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
}
const [x0, y0] = toPx(minX - pad, maxY + pad), [x1, y1] = toPx(maxX + pad, minY - pad);
const tx0 = Math.floor(x0 / 256), tx1 = Math.floor(x1 / 256), ty0 = Math.floor(y0 / 256), ty1 = Math.floor(y1 / 256);
const files = [];
for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
  const f = `${TILES}${Z}_${tx}_${ty}.jpg`;
  if (!existsSync(f)) {
    const res = await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`);
    if (!res.ok) throw new Error(`tile ${tx},${ty}: ${res.status}`);
    writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  files.push(f);
}
const out = `${DIR}garden-${name}.png`;
const cols = tx1 - tx0 + 1;
execFileSync('magick', ['montage', ...files, '-tile', `${cols}x`, '-geometry', '256x256+0+0', out]);
const ox = tx0 * 256, oy = ty0 * 256;
const draws = rings.map((p) => {
  const pts = [];
  for (let i = 0; i < p.length; i += 2) { const [px, py] = toPx(p[i], p[i + 1]); pts.push(`${(px - ox).toFixed(1)},${(py - oy).toFixed(1)}`); }
  return ['-draw', `polygon ${pts.join(' ')}`];
}).flat();
execFileSync('magick', [out, '-fill', 'none', '-stroke', '#ff3030', '-strokewidth', '2', ...draws,
  '-crop', `${Math.round(x1 - x0)}x${Math.round(y1 - y0)}+${Math.round(x0 - ox)}+${Math.round(y0 - oy)}`, '+repage', out]);
console.log(`${out}  (${Math.round(maxX - minX)}×${Math.round(maxY - minY)} m)`);
