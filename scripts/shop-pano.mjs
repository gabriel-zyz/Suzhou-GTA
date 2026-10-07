// 百度全景里的真店（ISSUES B35）：给店的经纬度（OSM），取最近的全景，朝店的方向拍三张，拼一张图。
// 用来照真店画连锁店门面（art-style.html「连锁店门面」）。
//
//   node scripts/shop-pano.mjs 名字 lat,lon [lat,lon ...]   -> data/cache/pano/shop_名字_n.jpg
//   (env FOV: 每张的水平视角，默认 60；YEAR：取最接近那年的一次)

import { execFileSync } from 'node:child_process';
import { DIR, core, panoAt, panoShot, toMc } from './lib/baiduPano.mjs';

const [name, ...spots] = process.argv.slice(2);
const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const FOV = +(process.env.FOV ?? 60);
let n = 0;
for (const s of spots) {
  const [lat, lon] = s.split(',').map(Number);
  const x = (lon - lon0) * M_LON, y = (lat - lat0) * M_LAT;
  const p = await panoAt(x, y, process.env.YEAR && +process.env.YEAR);
  if (!p) { console.log(`${s} 附近没有全景`); continue; }
  const meta = (await (await fetch(`https://mapsv0.bdimg.com/?qt=sdata&sid=${p.id}`)).json())?.content?.[0];
  const [mx, my] = toMc(x, y);
  const b = (Math.atan2(mx - meta.X / 100, my - meta.Y / 100) * 180) / Math.PI;
  const files = [];
  for (const d of [-FOV / 2, 0, FOV / 2]) files.push(await panoShot(p.id, b + d, { fov: FOV, pitch: 4, width: 1024, height: 640 }));
  const out = `${DIR}shop_${name}_${++n}.jpg`;
  execFileSync('montage', [...files, '-tile', '3x1', '-geometry', '640x400+2+2', '-pointsize', '20', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-title', `${name} ${s} ${p.date} ${p.road} 全景离店 ${p.off.toFixed(0)} m`, out]);
  console.log(`${p.date} ${p.road} -> ${out}`);
}
