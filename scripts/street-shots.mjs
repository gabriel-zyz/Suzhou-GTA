// The game at the same spots as road-pano.mjs, for checking the houses along a street against 百度全景
// (ROADMAP phase 3, ISSUES T16): the same points along the real road, carried into the compact map by the
// cached warp (data/cache/warp-mini.json) and put on the street's line there, photographed ahead, behind,
// left and right at eye height, pitched like the panoramas; the four put together like road-pano's, and
// next to the panorama picture when there is one.
//
//   node scripts/street-shots.mjs 人民路 [n] [k,k...]   -> data/cache/shots/人民路-1.jpg, 人民路-1-对照.jpg ...
//   (n points as road-pano, default 4; k: only those points. env PITCH: default 8, as PITCH=8 road-pano)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { DIR, ROOT, core, roadPoints } from './lib/baiduPano.mjs';

const [name, nArg, only] = process.argv.slice(2);
const N = +(nArg ?? 4);
const PITCH = +(process.env.PITCH ?? 8);
const pick = only ? new Set(only.split(',').map(Number)) : null;
const SHOTS = ROOT + '/data/cache/shots/';

// The finest level of the solved warp (lib/warp.mjs `level`): a 20 m grid over the core map's bounds
// with a 300 m margin, each vertex's compact-map position. Inside landmark patches it is the patch's own
// scaling, near enough for a camera.
const H = 20, MARGIN = 300, S = 0.5;
const X = JSON.parse(readFileSync(ROOT + '/data/cache/warp-mini.json', 'utf8')).X;
const minX = core.bounds.minX - MARGIN, minY = core.bounds.minY - MARGIN;
const NX = Math.round((core.bounds.maxX + MARGIN - minX) / H) + 1, NY = Math.round((core.bounds.maxY + MARGIN - minY) / H) + 1;
function warp(x, y) {
  const fx = Math.min(Math.max((x - minX) / H, 0), NX - 1 - 1e-9), fy = Math.min(Math.max((y - minY) / H, 0), NY - 1 - 1e-9);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * NX + i;
  let a, b, c, wa, wb, wc;
  if (v <= u) { a = k; b = k + 1; c = k + NX + 1; wa = 1 - u; wb = u - v; wc = v; }
  else { a = k; b = k + NX + 1; c = k + NX; wa = 1 - v; wb = u; wc = v - u; }
  const ex = x - (minX + fx * H), ey = y - (minY + fy * H);
  return [wa * X[a * 2] + wb * X[b * 2] + wc * X[c * 2] + S * ex, wa * X[a * 2 + 1] + wb * X[b * 2 + 1] + wc * X[c * 2 + 1] + S * ey];
}

// The street's own ways in the compact map, to put each camera on the street's line.
const mini = JSON.parse(readFileSync(ROOT + '/public/data/suzhou-mini.json', 'utf8'));
const segs = [];
for (const r of mini.roads) {
  if (mini.names[r.n] !== name || r.u) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(r.p.slice(i, i + 4));
}
if (!segs.length) throw new Error(`缩小版里没有「${name}」`);
function snap(x, y) {
  let best = null;
  for (const [ax, ay, bx, by] of segs) {
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
    if (!best || d < best.d) best = { d, x: px, y: py };
  }
  return best;
}

const road = roadPoints(name, N);
if (!road) throw new Error(`没有找到「${name}」（城内）`);
const jobs = [];
for (const [k, { x, y, bearing }] of road.points.entries()) {
  if (pick && !pick.has(k + 1)) continue;
  const [mx, my] = warp(x, y);
  const s = snap(mx, my);
  // Bearing in the compact map: the map keeps streets' bearings (warp `directionRoad`), so the real one.
  const b = (bearing * Math.PI) / 180, fx = Math.sin(b), fy = Math.cos(b);
  const eye = [s.x, s.y, 2.2];
  const views = [['前', 0], ['后', 180], ['左', -90], ['右', 90]].map(([label, turn]) => {
    const a = b + (turn * Math.PI) / 180, D = 20;
    const at = [s.x + Math.sin(a) * D, s.y + Math.cos(a) * D, 2.2 + Math.tan((PITCH * Math.PI) / 180) * D];
    return { label, shot: `${name}-${k + 1}-${label}`, at };
  });
  jobs.push({ k: k + 1, real: [x, y], mini: [s.x, s.y], off: s.d, eye, views, fx, fy });
}
const args = jobs.flatMap((j) => j.views.flatMap((v) => [v.shot, j.eye.map((q) => q.toFixed(1)).join(','), v.at.map((q) => q.toFixed(1)).join(',')]));
// Same view as the panoramas: 90° across, 768x432.
execFileSync('node', [ROOT + '/scripts/shot.mjs', ...args], { stdio: 'inherit', env: { ...process.env, SIZE: '1280x720', FOV: '58.7' } });
for (const j of jobs) {
  const files = j.views.flatMap((v) => ['-label', v.label, `${SHOTS}${v.shot}.png`]);
  const out = `${SHOTS}${name}-${j.k}.jpg`;
  execFileSync('montage', [...files, '-tile', '2x2', '-geometry', '768x432+4+4', '-pointsize', '22', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-title', `游戏 ${name} ${j.k}/${N}  现实 (${j.real.map((q) => q.toFixed(0))}) → 缩小版 (${j.mini.map((q) => q.toFixed(0))})，离路线 ${j.off.toFixed(0)} m`, out]);
  const pano = `${DIR}${name}-${j.k}.jpg`;
  if (existsSync(pano)) {
    const both = `${SHOTS}${name}-${j.k}-对照.jpg`;
    execFileSync('montage', [pano, out, '-tile', '1x2', '-geometry', '+0+6', both]);
    console.log(`${j.k}: 缩小版 (${j.mini.map((q) => q.toFixed(0))}) -> ${both}`);
  } else console.log(`${j.k}: 缩小版 (${j.mini.map((q) => q.toFixed(0))}) -> ${out}（没有全景图，先跑 PITCH=8 node scripts/road-pano.mjs ${name} ${N}）`);
}
