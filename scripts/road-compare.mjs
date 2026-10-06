// Side-by-side picture of one named road for the town-wide checklist (docs/road-checklist.md,
// ISSUES T14): left the real road network (data/suzhou-core.json) over Esri satellite tiles,
// right the compact map's roads (public/data/suzhou-mini.json); the road in red, one-way arrows,
// road names. Long roads can be cut into sections along their long side.
//
//   node scripts/road-compare.mjs 人民路 [2/3]   -> data/cache/compare/人民路[-2of3].png
//   node scripts/road-compare.mjs 观前街,太监弄,宫巷   (a quarter: all three framed and in red)
//   (env PAD: margin in metres, default 120; Z: satellite zoom, default 17)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = ROOT + '/data/cache/compare/';
mkdirSync(DIR + 'tiles', { recursive: true });
const core = JSON.parse(readFileSync(ROOT + '/data/suzhou-core.json', 'utf8'));
const mini = JSON.parse(readFileSync(ROOT + '/public/data/suzhou-mini.json', 'utf8'));
const [name, sec] = process.argv.slice(2);
// Several names (comma-separated) frame and highlight a whole quarter at once.
const names = new Set(name.split(','));
const pad = +(process.env.PAD ?? 120);
const Z = +(process.env.Z ?? 17);

const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const ll = (x, y) => [lon0 + x / M_LON, lat0 + y / M_LAT];
const tileXY = (lon, lat) => { const n = 2 ** Z, r = (lat * Math.PI) / 180; return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n]; };

function bboxOf(world, inTown) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of world.roads) if (names.has(world.names[r.n])) for (let i = 0; i < r.p.length; i += 2) {
    const x = r.p[i], y = r.p[i + 1];
    if (inTown && !inTown(x, y)) continue;
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}
function section(b) {
  if (!sec) return b;
  const [i, n] = sec.split('/').map(Number);
  const w = b[2] - b[0], h = b[3] - b[1];
  if (w > h) { const s = w / n; return [b[0] + s * (i - 1), b[1], b[0] + s * i, b[3]]; }
  const s = h / n; return [b[0], b[3] - s * i, b[2], b[3] - s * (i - 1)];
}
const COL = ['#ff9a3c', '#ffe14d', '#bfefff', '#ff7fd0', '#9aff9a', '#d0d0d0'];
function svg(world, b, scale, bg) {
  const [x0, y0, x1, y1] = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  const W = (x1 - x0) * scale, H = (y1 - y0) * scale;
  const X = (x) => ((x - x0) * scale).toFixed(1), Y = (y) => ((y1 - y) * scale).toFixed(1);
  let out = bg ? bg(x0, y0, x1, y1, W, H) : `<rect width="${W}" height="${H}" fill="#222"/>`;
  const labels = new Map();
  const roads = world.roads.filter((r) => { for (let i = 0; i < r.p.length; i += 2) if (r.p[i] > x0 && r.p[i] < x1 && r.p[i + 1] > y0 && r.p[i + 1] < y1) return true; return false; });
  for (const pass of [0, 1]) for (const r of roads) {
    const nm = world.names[r.n] ?? '';
    const hit = names.has(nm);
    if (pass !== +hit) continue;
    const pts = []; for (let i = 0; i < r.p.length; i += 2) pts.push(`${X(r.p[i])},${Y(r.p[i + 1])}`);
    const w = Math.max(1.5, (r.w ?? 3) * scale * (bg ? 0.35 : 1));
    const c = hit ? '#ff2020' : r.k === 4 ? '#777' : COL[r.s ?? r.k];
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${hit ? 0.8 : 0.85}" stroke-linecap="round"/>`;
    if (r.o) { // one-way arrow at the middle
      const m = Math.floor(r.p.length / 4) * 2; if (m + 3 < r.p.length) {
        let [ax, ay, bx, by] = r.p.slice(m, m + 4); if (r.o < 0) [ax, ay, bx, by] = [bx, by, ax, ay];
        const mx = (ax + bx) / 2, my = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / L, uy = (by - ay) / L, s = 9 / scale;
        out += `<polygon points="${X(mx + ux * s)},${Y(my + uy * s)} ${X(mx - ux * s - uy * s * 0.6)},${Y(my - uy * s + ux * s * 0.6)} ${X(mx - ux * s + uy * s * 0.6)},${Y(my - uy * s - ux * s * 0.6)}" fill="#fff" stroke="#000" stroke-width="0.8"/>`;
      }
    }
    if (nm && r.k !== 4) { const m = Math.floor(r.p.length / 4) * 2; const x = r.p[m], y = r.p[m + 1]; if (x > x0 && x < x1 && y > y0 && y < y1 && !labels.has(nm + Math.round(x / 150) + ',' + Math.round(y / 150))) labels.set(nm + Math.round(x / 150) + ',' + Math.round(y / 150), [nm, X(x), Y(y)]); }
  }
  for (const [nm, x, y] of labels.values()) out += `<text x="${x}" y="${y}" font-size="13" font-family="PingFang SC" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${nm}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}">${out}</svg>`;
}
function satellite(x0, y0, x1, y1, W, H) {
  const [lA, bA] = ll(x0, y1), [lB, bB] = ll(x1, y0);
  const [tx0, ty0] = tileXY(lA, bA), [tx1, ty1] = tileXY(lB, bB);
  let out = '';
  for (let tx = Math.floor(tx0); tx <= Math.floor(tx1); tx++) for (let ty = Math.floor(ty0); ty <= Math.floor(ty1); ty++) {
    const f = `${DIR}tiles/${Z}_${tx}_${ty}.jpg`;
    if (!existsSync(f)) execSync(`curl -s -o "${f}" https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`);
    const px = ((tx - tx0) / (tx1 - tx0)) * W, py = ((ty - ty0) / (ty1 - ty0)) * H;
    out += `<image href="file://${f}" x="${px}" y="${py}" width="${W / (tx1 - tx0) + 0.5}" height="${H / (ty1 - ty0) + 0.5}" preserveAspectRatio="none"/>`;
  }
  return out + `<rect width="${W}" height="${H}" fill="#000" opacity="0.25"/>`;
}
const rb = section(bboxOf(core)), gb = section(bboxOf(mini));
const span = Math.max(rb[2] - rb[0], rb[3] - rb[1]) + 2 * pad;
const rs = Math.min(1.6, 1300 / span), gs = Math.min(3, (1300 / span) * 2);
const html = `<html><body style="margin:0;background:#111;display:flex;gap:8px;align-items:flex-start;color:#fff;font:14px PingFang SC">
<div><div>现实 ${name}</div>${svg(core, rb, rs, satellite)}</div><div><div>游戏 ${name}（红色）</div>${svg(mini, gb, gs, null)}</div></body></html>`;
const tag = name + (sec ? '-' + sec.replace('/', 'of') : '');
writeFileSync(`${DIR}${tag}.html`, html);
const Wt = Math.ceil((rb[2] - rb[0] + 2 * pad) * rs + (gb[2] - gb[0] + 2 * pad) * gs + 20);
const Ht = Math.ceil(Math.max((rb[3] - rb[1] + 2 * pad) * rs, (gb[3] - gb[1] + 2 * pad) * gs) + 30);
const png = `${DIR}${tag}.png`;
try { execSync(`rm -f "${png}"`); } catch {}
const ch = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${DIR}prof`, '--allow-file-access-from-files', '--hide-scrollbars', `--screenshot=${png}`, `--window-size=${Math.max(500, Wt)},${Ht}`, `file://${DIR}${tag}.html`], { stdio: 'ignore' });
const t0 = Date.now();
while (!existsSync(png) && Date.now() - t0 < 30000) execSync('sleep 0.3');
execSync('sleep 0.5'); ch.kill();
console.log(png, Wt, Ht);
