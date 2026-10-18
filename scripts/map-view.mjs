// Top-down plan of one spot of the compact map (public/data/suzhou-mini.json), for phase 3 (ROADMAP:
// houses along the streets): roads at their drawn width (carriageways grey, paved streets tan,
// footpaths light) with the pavement band, OSM buildings blue, generated houses brown, named ones
// labelled, garden and yard walls dark, water blue. Coordinates in map metres.
//
//   node scripts/map-view.mjs -994,352 [R=80] [mark x,y ...]   -> data/cache/compare/view_-994_352.png
//   (env MINI: another copy of the map to draw, e.g. one saved before a change)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { walkOf } from './lib/roadStandard.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = ROOT + '/data/cache/compare/';
mkdirSync(DIR, { recursive: true });
const w = JSON.parse(readFileSync(process.env.MINI ?? ROOT + '/public/data/suzhou-mini.json', 'utf8'));
const [at, rArg, ...marks] = process.argv.slice(2);
const [cx, cy] = at.split(',').map(Number);
const R = +(rArg ?? 80);
const SIZE = 900, s = SIZE / (2 * R);
const X = (x) => ((x - cx + R) * s).toFixed(1), Y = (y) => ((cy + R - y) * s).toFixed(1);
const near = (p) => { for (let i = 0; i < p.length; i += 2) if (Math.abs(p[i] - cx) < R * 1.3 && Math.abs(p[i + 1] - cy) < R * 1.3) return true; return false; };
const path = (p, close) => p.reduce((a, v, i) => a + (i % 2 ? `,${Y(v)} ` : `${i ? 'L' : 'M'}${X(v)}`), '') + (close ? 'Z' : '');

let out = `<rect width="${SIZE}" height="${SIZE}" fill="#f4f1ea"/>`;
for (const g of w.green) if (near(g.p)) out += `<path d="${path(g.p, true)}" fill="#cfe3b8"/>`;
for (const p of w.water.polys) if (near(p.p)) out += `<path d="${path(p.p, true)}" fill="#9cc8e8"/>`;
const roads = w.roads.filter((r) => near(r.p));
const COL = ['#8a8a8a', '#9a9a9a', '#b0b0b0', '#d8b98a', '#c9a878', '#c2a070'];
for (const r of roads) { const walk = walkOf(r); if (walk) out += `<path d="${path(r.p)}" fill="none" stroke="#ddd6c8" stroke-width="${((r.w + 2 * walk) * s).toFixed(1)}"/>`; }
for (const r of roads) out += `<path d="${path(r.p)}" fill="none" stroke="${r.k === 4 && r.s === undefined ? '#e6dcc4' : COL[r.s ?? r.k]}" stroke-width="${(r.w * s).toFixed(1)}"/>`;
for (const r of roads) out += `<path d="${path(r.p)}" fill="none" stroke="#fff" stroke-width="0.6" stroke-dasharray="4 4"/>`;
const labels = [];
for (const b of w.buildings) if (near(b.p)) {
  out += `<path d="${path(b.p, true)}" fill="${b.n != null ? '#3050c0' : '#6a80d0'}" fill-opacity="0.75" stroke="#203080" stroke-width="0.6"/>`;
  if (b.n != null) { let x = 0, y = 0; for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; y += b.p[i + 1]; } labels.push([w.names[b.n], (2 * x) / b.p.length, (2 * y) / b.p.length]); }
}
const f = w.infill;
for (let i = 0; i + 6 < f.length; i += 7) {
  const [hx, hy, ang, hl, hw] = f.slice(i, i + 5);
  if (Math.abs(hx - cx) > R * 1.3 || Math.abs(hy - cy) > R * 1.3) continue;
  const c = Math.cos(ang), n = Math.sin(ang), p = [];
  for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(hx + u * c - v * n, hy + u * n + v * c);
  out += `<path d="${path(p, true)}" fill="#b07040" fill-opacity="0.75" stroke="#603010" stroke-width="0.6"/>`;
}
for (const gw of w.gardenWalls) if (near(gw)) out += `<path d="${path(gw)}" fill="none" stroke="#202020" stroke-width="2.5"/>`;
// City walls (their foot, 10.8 m wide) and the stairs up them (ISSUES B75).
for (const cw of w.cityWalls ?? []) if (near(cw)) out += `<path d="${path(cw)}" fill="none" stroke="#8a8a84" stroke-opacity="0.75" stroke-width="${(10.8 * s).toFixed(1)}" stroke-linejoin="round"/><path d="${path(cw)}" fill="none" stroke="#303030" stroke-width="1"/>`;
const ws = w.cityWallStairs ?? [];
for (let i = 0; i + 3 < ws.length; i += 4) {
  const p = w.cityWalls[ws[i]], cum = [0];
  for (let k = 2; k < p.length; k += 2) cum.push(cum.at(-1) + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]));
  const at = (d) => { let k = 1; while (k < cum.length - 1 && cum[k] < d) k++; const t = (d - cum[k - 1]) / (cum[k] - cum[k - 1] || 1); return [p[2 * k - 2] + (p[2 * k] - p[2 * k - 2]) * t, p[2 * k - 1] + (p[2 * k + 1] - p[2 * k - 1]) * t, (p[2 * k] - p[2 * k - 2]) / (cum[k] - cum[k - 1] || 1), (p[2 * k + 1] - p[2 * k - 1]) / (cum[k] - cum[k - 1] || 1)]; };
  const [ox, oy, tx, ty] = at(ws[i + 1]), dir = ws[i + 2], side = ws[i + 3], nx = -ty * side, ny = tx * side;
  const q = (u, v) => [ox + tx * dir * u + nx * v, oy + ty * dir * u + ny * v];
  out += `<path d="${path([...q(-2.4, 5.4), ...q(15, 5.4), ...q(15, 8), ...q(-2.4, 8)], true)}" fill="#e0a030" stroke="#603000" stroke-width="1"/>`;
}
const yw = w.yardWalls;
let yp = '';
for (let i = 0; i + 3 < yw.length; i += 4) if (Math.abs(yw[i] - cx) < R * 1.3 && Math.abs(yw[i + 1] - cy) < R * 1.3) yp += `M${X(yw[i])},${Y(yw[i + 1])}L${X(yw[i + 2])},${Y(yw[i + 3])}`;
if (yp) out += `<path d="${yp}" stroke="#404040" stroke-width="1.2"/>`;
const sw = w.streetWalls;
let sp = '';
for (let i = 0; i + 4 < sw.length; i += 5) if (Math.abs(sw[i] - cx) < R * 1.3 && Math.abs(sw[i + 1] - cy) < R * 1.3) sp += `M${X(sw[i])},${Y(sw[i + 1])}L${X(sw[i + 2])},${Y(sw[i + 3])}`;
if (sp) out += `<path d="${sp}" stroke="#802020" stroke-width="2"/>`;
const shown = new Set();
for (const r of roads) {
  const nm = w.names[r.n];
  if (!nm || shown.has(nm)) continue;
  const m = Math.floor(r.p.length / 4) * 2, x = r.p[m], y = r.p[m + 1];
  if (Math.abs(x - cx) > R || Math.abs(y - cy) > R) continue;
  shown.add(nm);
  out += `<text x="${X(x)}" y="${Y(y)}" font-size="15" font-family="PingFang SC" fill="#000" stroke="#fff" stroke-width="3" paint-order="stroke">${nm}</text>`;
}
for (const [nm, x, y] of labels) out += `<text x="${X(x)}" y="${Y(y)}" font-size="12" font-family="PingFang SC" fill="#fff" stroke="#203080" stroke-width="3" paint-order="stroke">${nm}</text>`;
for (const m of marks) { const [mx, my] = m.split(',').map(Number); out += `<circle cx="${X(mx)}" cy="${Y(my)}" r="7" fill="none" stroke="#e00" stroke-width="2.5"/>`; }
// Scale bar: 10 m.
out += `<path d="M20,${SIZE - 20}h${(10 * s).toFixed(1)}" stroke="#000" stroke-width="3"/><text x="20" y="${SIZE - 28}" font-size="13">10 m · (${cx},${cy}) ±${R}</text>`;

const tag = `view_${cx}_${cy}_${R}`;
writeFileSync(`${DIR}${tag}.html`, `<html><head><meta charset="utf-8"></head><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${out}</svg></body></html>`);
const png = `${DIR}${tag}.png`;
try { execSync(`rm -f "${png}"`); } catch {}
const ch = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${DIR}prof`, '--hide-scrollbars', `--screenshot=${png}`, `--window-size=${SIZE},${SIZE}`, `file://${DIR}${tag}.html`], { stdio: 'ignore' });
const t0 = Date.now();
while (!existsSync(png) && Date.now() - t0 < 30000) execSync('sleep 0.3');
execSync('sleep 0.5'); ch.kill();
console.log(png);
