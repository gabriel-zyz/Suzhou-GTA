// 百度全景 at one spot of the real town (data/suzhou-core.json metres), for phase 3 (ROADMAP: houses
// along the streets, landmarks): the nearest panorama, looked at in four directions (or the ones
// given), put together in one picture with the capture date. ISSUES T9.
//
//   node scripts/pano-at.mjs -1795,648 [270,0,90,180] [label]   -> data/cache/pano/at_-1795_648.jpg
//   (env FOV: horizontal view, default 90; PITCH: default 0; YEAR: the capture nearest that year)
//   Compact-map coordinates: prefix with m (m-990,350); they go back to the real town through the warp.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DIR, panoAt, panoShot } from './lib/baiduPano.mjs';

const [at, dirs, label] = process.argv.slice(2);
let [x, y] = at.replace(/^m/, '').split(',').map(Number);
if (at.startsWith('m')) [x, y] = unwarp(x, y);
const heads = (dirs ?? '0,90,180,270').split(',').map(Number);
const FOV = +(process.env.FOV ?? 90), PITCH = +(process.env.PITCH ?? 0);
const p = await panoAt(x, y, process.env.YEAR && +process.env.YEAR);
if (!p) { console.log(`(${x},${y}) 附近没有全景`); process.exit(1); }
const files = [];
for (const h of heads) files.push('-label', `朝 ${h}°`, await panoShot(p.id, h, { fov: FOV, pitch: PITCH }));
const out = `${DIR}at_${Math.round(x)}_${Math.round(y)}${label ? '_' + label : ''}.jpg`;
execFileSync('montage', [...files, '-tile', heads.length > 2 ? '2x' : `${heads.length}x1`, '-geometry', '+4+4', '-pointsize', '22', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-title', `(${Math.round(x)},${Math.round(y)}) ${p.date} ${p.road} 离取点 ${p.off.toFixed(0)} m（有 ${p.years}）`, out]);
console.log(`${p.date} ${p.road} 离取点 ${p.off.toFixed(0)} m -> ${out}`);

/**
 * The real-town point a compact-map point came from: the nearest of the named roads' vertices in the
 * compact map, matched by name and order along the road to the real one (good to a few metres
 * near streets, which is where the panoramas are).
 */
function unwarp(mx, my) {
  const ROOT = new URL('..', import.meta.url).pathname;
  const mini = JSON.parse(readFileSync(ROOT + 'public/data/suzhou-mini.json', 'utf8'));
  const core = JSON.parse(readFileSync(ROOT + 'data/suzhou-core.json', 'utf8'));
  // The nearest named road in the compact map, and how far along it the point lies.
  let best = null;
  for (const r of mini.roads) {
    const name = mini.names[r.n];
    if (!name) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / L2));
      const d = Math.hypot(ax + dx * t - mx, ay + dy * t - my);
      if (!best || d < best.d) best = { d, name, x: ax + dx * t, y: ay + dy * t, side: (dx * (my - ay) - dy * (mx - ax)) / Math.sqrt(L2) };
    }
  }
  // Same name in the real town: the stretch whose direction matches, by nearest bearing-free projection.
  // Scale: the compact map is about half size, so go out from the real road by twice the offset.
  const cands = core.roads.filter((r) => core.names[r.n] === best.name);
  // Position along the compact road as a share of all the named road's vertices' extent, matched by rank.
  const pts = (roads) => roads.flatMap((r) => { const o = []; for (let i = 0; i < r.p.length; i += 2) o.push([r.p[i], r.p[i + 1]]); return o; });
  const mp = pts(mini.roads.filter((r) => mini.names[r.n] === best.name)), cp = pts(cands);
  const axis = (P) => { const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]); return Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) ? 0 : 1; };
  const k = axis(mp), lo = (P) => Math.min(...P.map((q) => q[k])), hi = (P) => Math.max(...P.map((q) => q[k]));
  const share = (best[k ? 'y' : 'x'] - lo(mp)) / ((hi(mp) - lo(mp)) || 1);
  const target = lo(cp) + share * (hi(cp) - lo(cp));
  let c = null;
  for (const q of cp) if (!c || Math.abs(q[k] - target) < Math.abs(c[k] - target)) c = q;
  console.log(`缩小版 (${mx},${my}) 在 ${best.name} 边 ${best.d.toFixed(0)} m → 现实约 (${c[0].toFixed(0)},${c[1].toFixed(0)})`);
  return c;
}
