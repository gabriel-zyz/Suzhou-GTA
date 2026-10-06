// 百度全景 along one named road, for checking its cross-section (ROADMAP phase 2, docs/road-checklist.md,
// ISSUES T9 T15): a few points evenly along the real road inside the moat (data/suzhou-core.json), at each
// the nearest panorama, photographed ahead, behind, left and right of the road's line, pitched a little
// down so the kerbs and markings show; the four put together in one picture with the capture date.
//
//   node scripts/road-pano.mjs 竹辉路 [n]   -> data/cache/pano/竹辉路-1.jpg ... (n points, default 4)
//   (env FOV: horizontal view, default 90; PITCH: default -12; ALL=1 takes the whole road, not just in town;
//    YEAR=2019 the capture nearest that year where there are several)

import { execFileSync } from 'node:child_process';
import { DIR, panoAt, panoShot, roadPoints } from './lib/baiduPano.mjs';

const [name, nArg] = process.argv.slice(2);
const N = +(nArg ?? 4);
const FOV = +(process.env.FOV ?? 90), PITCH = +(process.env.PITCH ?? -12);

const road = roadPoints(name, N, !!process.env.ALL);
if (!road) throw new Error(`没有找到「${name}」（城内）`);
const seen = new Set();
for (const [k, { x, y, bearing, cross, crossD }] of road.points.entries()) {
  const p = await panoAt(x, y, process.env.YEAR && +process.env.YEAR);
  if (!p || seen.has(p.first)) { console.log(`${k + 1}/${N} (${x.toFixed(0)},${y.toFixed(0)})：${p ? '和上一点同一个全景' : '附近没有全景'}`); continue; }
  seen.add(p.first);
  const files = [];
  for (const [label, h] of [['前', 0], ['后', 180], ['左', 270], ['右', 90]]) files.push('-label', label, await panoShot(p.id, bearing + h, { fov: FOV, pitch: PITCH }));
  const out = `${DIR}${name}-${k + 1}.jpg`;
  const near = cross ? `近${cross} ${crossD.toFixed(0)} m` : '';
  execFileSync('montage', [...files, '-tile', '2x2', '-geometry', '+4+4', '-pointsize', '22', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-title', `${name} ${k + 1}/${N}  ${p.date}  ${p.road}  离取点 ${p.off.toFixed(0)} m  朝 ${bearing.toFixed(0)}°  ${near}`, out]);
  console.log(`${k + 1}/${N} (${x.toFixed(0)},${y.toFixed(0)}) ${p.date} ${p.road} 离取点 ${p.off.toFixed(0)} m${cross ? ` ${near}` : ''}（有 ${p.years}）-> ${out}`);
}
