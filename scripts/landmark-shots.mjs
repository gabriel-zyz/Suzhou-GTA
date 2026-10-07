// A landmark in 百度全景 and in the game from the same spot (ROADMAP phase 3 step 4, ISSUES T17): the
// panorama nearest a point in front of the landmark, looking at it, and the game's camera at the same
// spot carried into the compact map by the cached warp, looking the same way; one above the other.
//
//   node scripts/landmark-shots.mjs 北寺塔 [x,y]   -> data/cache/shots/地标-北寺塔.jpg
//   (x,y: where to look from, core-map metres; default the nearest point on a street or lane, Baidu takes
//   the panorama nearest it. env PITCH: default 8; FOV: horizontal, default 90)

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ROOT, core, panoAt, panoShot } from './lib/baiduPano.mjs';

const [name, from] = process.argv.slice(2);
const PITCH = +(process.env.PITCH ?? 8), FOV = +(process.env.FOV ?? 90);
const SHOTS = ROOT + '/data/cache/shots/';
const n = core.names.indexOf(name);
// A named POI, else a named building (方塔, 双塔（东塔）): its pagoda's centre or its first corner.
const named = core.buildings.find((b) => b.n === n);
const poi = core.pois.find((p) => p.n === n) ?? (named && { x: named.pg?.[0] ?? named.p[0], y: named.pg?.[1] ?? named.p[1] });
if (!poi) throw new Error(`没有地标「${name}」`);
// Where to look from: the nearest point on a street or lane (Baidu's cars stay on them).
function nearestStreet(x, y, k) {
  let best = null;
  for (const r of core.roads) {
    if (r.k > k || r.u) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4), dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)), px = ax + dx * t, py = ay + dy * t;
      const dd = Math.hypot(px - x, py - y);
      if (!best || dd < best.d) best = { d: dd, x: px, y: py };
    }
  }
  return [best.x, best.y];
}


// The warp (as street-shots.mjs).
const H = 20, MARGIN = 300, S = 0.5;
const X = JSON.parse(readFileSync(ROOT + '/data/cache/warp-mini.json', 'utf8')).X;
const minX = core.bounds.minX - MARGIN, minY = core.bounds.minY - MARGIN;
const NX = Math.round((core.bounds.maxX + MARGIN - minX) / H) + 1, NY = Math.round((core.bounds.maxY + MARGIN - minY) / H) + 1;
function warp(x, y) {
  const gx = Math.min(Math.max((x - minX) / H, 0), NX - 1 - 1e-9), gy = Math.min(Math.max((y - minY) / H, 0), NY - 1 - 1e-9);
  const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, k = j * NX + i;
  let a, b, c, wa, wb, wc;
  if (v <= u) { a = k; b = k + 1; c = k + NX + 1; wa = 1 - u; wb = u - v; wc = v; }
  else { a = k; b = k + NX + 1; c = k + NX; wa = 1 - v; wb = u; wc = v - u; }
  const ex = x - (minX + gx * H), ey = y - (minY + gy * H);
  return [wa * X[a * 2] + wb * X[b * 2] + wc * X[c * 2] + S * ex, wa * X[a * 2 + 1] + wb * X[b * 2 + 1] + wc * X[c * 2 + 1] + S * ey];
}

// (No panorama on the nearest lane, inside a temple's grounds say: the nearest street.)
// env AT=mx,my: look at that compact-map point instead (a garden's gate), taken back to the real town.
if (process.env.AT) {
  const [ax, ay] = process.env.AT.split(',').map(Number);
  let [ux, uy] = [poi.x, poi.y];
  for (let k = 0; k < 60; k++) {
    const [wx, wy] = warp(ux, uy);
    ux += (ax - wx) * 1.6; uy += (ay - wy) * 1.6;
  }
  poi.x = ux; poi.y = uy;
}
const [fx, fy] = from ? from.split(',').map(Number) : nearestStreet(poi.x, poi.y, 2);
const p = (await panoAt(fx, fy)) ?? (from ? null : await panoAt(...nearestStreet(poi.x, poi.y, 1)));
if (!p) throw new Error(`(${fx},${fy}) 附近没有全景`);
// From the camera to the landmark (north is +y; Baidu's heading is clockwise from north).
const [cx, cy] = p.at;
const heading = (Math.atan2(poi.x - cx, poi.y - cy) * 180) / Math.PI;
const pano = await panoShot(p.id, heading, { fov: FOV, pitch: PITCH });
const [mx, my] = warp(cx, cy), [tx, ty] = warp(poi.x, poi.y);
const d = Math.hypot(tx - mx, ty - my) || 1, D = 20;
const at = [mx + ((tx - mx) / d) * D, my + ((ty - my) / d) * D, 2.2 + Math.tan((PITCH * Math.PI) / 180) * D];
const shot = `地标-${name}-游戏`;
execFileSync('node', [ROOT + '/scripts/shot.mjs', shot, [mx, my, 2.2].map((q) => q.toFixed(1)).join(','), at.map((q) => q.toFixed(1)).join(',')], { stdio: 'inherit', env: { ...process.env, SIZE: '1280x720', FOV: String(FOV === 90 ? 58.7 : FOV) } });
const out = `${SHOTS}地标-${name}.jpg`;
execFileSync('montage', ['-label', `全景 ${p.date} ${p.road} 朝 ${heading.toFixed(0)}°，离地标 ${Math.hypot(poi.x - cx, poi.y - cy).toFixed(0)} m`, pano, '-label', `游戏 (${mx.toFixed(0)},${my.toFixed(0)}) 离地标 ${d.toFixed(0)} m`, `${SHOTS}${shot}.png`, '-tile', '1x2', '-geometry', '960x540+4+4', '-pointsize', '22', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', out]);
console.log(`${name}: ${p.date} ${p.road} 全景在 (${cx.toFixed(0)},${cy.toFixed(0)}) 朝 ${heading.toFixed(0)}° -> ${out}`);
