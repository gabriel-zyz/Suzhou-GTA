// 百度全景 in a row along a stretch of street, all looking the same way, for finding a gate or a shop front along it
// (ISSUES T9, B126): from x0,y0 to x1,y1 (real-town metres, data/suzhou-core.json) every `step` m the nearest
// panorama, looking left (L) or right (R) of the way from the first point to the second, or at a compass bearing;
// two to a row, each labelled with where it was taken, when and Baidu's road name.
//
//   node scripts/pano-strip.mjs 东北街拙政园 230,1450 560,1545 L [15]   -> data/cache/pano/strip-东北街拙政园.jpg
//   (env FOV: horizontal view, default 90; PITCH: default 0; YEAR: the capture nearest that year)
import { execFileSync } from 'node:child_process';
import { DIR, panoAt, panoShot } from './lib/baiduPano.mjs';
const [label, a, b, side, stepArg] = process.argv.slice(2);
const [x0, y0] = a.split(',').map(Number), [x1, y1] = b.split(',').map(Number);
const step = +(stepArg ?? 20), L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L / step));
const bearing = (90 - (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 360) % 360;
const look = side === 'L' ? bearing - 90 : side === 'R' ? bearing + 90 : +side;
const FOV = +(process.env.FOV ?? 90), PITCH = +(process.env.PITCH ?? 0);
const files = [], seen = new Set();
for (let k = 0; k <= n; k++) {
  const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n;
  const p = await panoAt(x, y, process.env.YEAR && +process.env.YEAR);
  if (!p || seen.has(p.id)) continue;
  seen.add(p.id);
  files.push('-label', `(${p.at[0].toFixed(0)},${p.at[1].toFixed(0)}) ${p.date} ${p.road} ${look.toFixed(0)}°`, await panoShot(p.id, look, { fov: FOV, pitch: PITCH }));
}
const out = `${DIR}strip-${label}.jpg`;
execFileSync('montage', [...files, '-tile', '2x', '-geometry', '+4+4', '-pointsize', '20', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', out]);
console.log(files.length / 3, '->', out);
