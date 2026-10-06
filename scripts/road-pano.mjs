// 百度全景 along one named road, for checking its cross-section (ROADMAP phase 2, docs/road-checklist.md,
// ISSUES T9 T15): a few points evenly along the real road inside the moat (data/suzhou-core.json), at each
// the nearest panorama, photographed ahead, behind, left and right of the road's line, pitched a little
// down so the kerbs and markings show; the four put together in one picture with the capture date.
//
//   node scripts/road-pano.mjs 竹辉路 [n]   -> data/cache/pano/竹辉路-1.jpg ... (n points, default 4)
//   (env FOV: horizontal view, default 90; PITCH: default -12; ALL=1 takes the whole road, not just in town;
//    YEAR=2019 the capture nearest that year where there are several)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pointInRing, unflat } from './lib/geometry.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = ROOT + '/data/cache/pano/';
mkdirSync(DIR, { recursive: true });
const core = JSON.parse(readFileSync(ROOT + '/data/suzhou-core.json', 'utf8'));
const [name, nArg] = process.argv.slice(2);
const N = +(nArg ?? 4);
const FOV = +(process.env.FOV ?? 90), PITCH = +(process.env.PITCH ?? -12);

// ---------- coordinates: core local metres -> WGS84 -> GCJ-02 -> BD-09 -> BD Mercator ----------

const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);

function wgsToGcj(lon, lat) {
  const a = 6378245.0, ee = 0.00669342162296594323;
  const x = lon - 105, y = lat - 35;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dLat += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLat += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  dLat += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  let dLon = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dLon += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLon += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  dLon += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  const rad = (lat / 180) * Math.PI;
  let magic = Math.sin(rad);
  magic = 1 - ee * magic * magic;
  const sq = Math.sqrt(magic);
  dLat = (dLat * 180) / (((a * (1 - ee)) / (magic * sq)) * Math.PI);
  dLon = (dLon * 180) / ((a / sq) * Math.cos(rad) * Math.PI);
  return [lon + dLon, lat + dLat];
}
function gcjToBd(lon, lat) {
  const xp = (Math.PI * 3000) / 180;
  const z = Math.sqrt(lon * lon + lat * lat) + 0.00002 * Math.sin(lat * xp);
  const t = Math.atan2(lat, lon) + 0.000003 * Math.cos(lon * xp);
  return [z * Math.cos(t) + 0.0065, z * Math.sin(t) + 0.006];
}
// Baidu's own lon/lat -> Mercator (the 30–45° band covers Suzhou).
const LL2MC = [0.00220636496208, 111320.7020209128, 51751.86112841131, 3796837.749470245, 992013.7397791013, -1221952.21711287, 1340652.697009075, -620943.6990984312, 144416.9293806241, 37.5];
function bdToMc(lon, lat) {
  const c = LL2MC, d = Math.abs(lat) / c[9];
  const y = c[2] + c[3] * d + c[4] * d ** 2 + c[5] * d ** 3 + c[6] * d ** 4 + c[7] * d ** 5 + c[8] * d ** 6;
  return [c[0] + c[1] * Math.abs(lon), y * Math.sign(lat)];
}
const toMc = (x, y) => bdToMc(...gcjToBd(...wgsToGcj(lon0 + x / M_LON, lat0 + y / M_LAT)));

// ---------- points along the road ----------

const ring = (() => {
  const lines = core.water.lines.filter((l) => core.names[l.n] === '外城河').map((l) => unflat(l.p));
  let r = lines.shift();
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  for (let g = 0; lines.length && g < 100; g++) {
    const end = r[r.length - 1];
    const i = lines.findIndex((l) => same(l[0], end) || same(l[l.length - 1], end));
    if (i < 0) break;
    let l = lines.splice(i, 1)[0];
    if (!same(l[0], end)) l = l.slice().reverse();
    r = r.concat(l.slice(1));
  }
  return r;
})();
const segs = [];
for (const r of core.roads) {
  if (core.names[r.n] !== name) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const [ax, ay, bx, by] = r.p.slice(i, i + 4);
    if (!process.env.ALL && !pointInRing([(ax + bx) / 2, (ay + by) / 2], ring)) continue;
    segs.push([ax, ay, bx, by, Math.hypot(bx - ax, by - ay)]);
  }
}
if (!segs.length) throw new Error(`没有找到「${name}」（城内）`);
// Order the segments along the road's long axis so the points run from one end to the other.
const [sx, sy] = segs.reduce(([x, y], s) => [x + s[2] - s[0], y + s[3] - s[1]], [0, 0]);
const ax = Math.hypot(sx, sy) ? sx / Math.hypot(sx, sy) : 1, ay = Math.hypot(sx, sy) ? sy / Math.hypot(sx, sy) : 0;
segs.sort((a, b) => (a[0] + a[2]) * ax + (a[1] + a[3]) * ay - ((b[0] + b[2]) * ax + (b[1] + b[3]) * ay));
const total = segs.reduce((t, s) => t + s[4], 0);

// Baidu answers 404 when asked too often: wait and try again.
const get = async (url) => {
  for (let k = 0; ; k++) {
    const r = await fetch(url);
    if (r.ok) return r;
    if (k >= 4) throw new Error(`${r.status} ${url}`);
    await new Promise((res) => setTimeout(res, 1500 * 2 ** k));
  }
};
const seen = new Set();
for (let k = 0; k < N; k++) {
  let want = ((k + 0.5) / N) * total, s = segs[0];
  for (s of segs) { if (want <= s[4]) break; want -= s[4]; }
  const t = s[4] ? Math.min(want / s[4], 1) : 0;
  const x = s[0] + (s[2] - s[0]) * t, y = s[1] + (s[3] - s[1]) * t;
  // Compass bearing of the road here, along the long axis.
  let bearing = (Math.atan2(s[2] - s[0], s[3] - s[1]) * 180) / Math.PI;
  if ((s[2] - s[0]) * ax + (s[3] - s[1]) * ay < 0) bearing += 180;
  bearing = (bearing + 360) % 360;
  // The nearest named cross street, to tell the sections apart.
  let cross = '', cd = 80;
  for (const r of core.roads) {
    const nm = core.names[r.n];
    if (!nm || nm === name || r.k > 2) continue;
    for (let i = 0; i < r.p.length; i += 2) { const d = Math.hypot(r.p[i] - x, r.p[i + 1] - y); if (d < cd) { cd = d; cross = nm; } }
  }
  const [mx, my] = toMc(x, y);
  const q = await (await get(`https://mapsv0.bdimg.com/?qt=qsdata&x=${mx.toFixed(0)}&y=${my.toFixed(0)}&l=19&action=0&mode=day`)).json();
  const id = q?.content?.id;
  if (!id || seen.has(id)) { console.log(`${k + 1}/${N} (${x.toFixed(0)},${y.toFixed(0)})：${id ? '和上一点同一个全景' : '附近没有全景'}`); continue; }
  seen.add(id);
  let meta = (await (await get(`https://mapsv0.bdimg.com/?qt=sdata&sid=${id}`)).json())?.content?.[0] ?? {};
  const years = (meta.TimeLine ?? []).map((v) => v.TimeLine).join(' ');
  // An older capture (a street dug up for the metro in 2022, say): the one nearest the year asked for.
  const pick = process.env.YEAR && (meta.TimeLine ?? []).slice().sort((a, b) => Math.abs(a.Year - process.env.YEAR) - Math.abs(b.Year - process.env.YEAR))[0];
  if (pick && pick.ID !== id) meta = (await (await get(`https://mapsv0.bdimg.com/?qt=sdata&sid=${pick.ID}`)).json())?.content?.[0] ?? meta;
  const pid = meta.ID ?? id;
  const off = Math.hypot(meta.X / 100 - mx, meta.Y / 100 - my);
  const files = [];
  for (const [label, h] of [['前', 0], ['后', 180], ['左', 270], ['右', 90]]) {
    const f = `${DIR}${pid}-${(bearing + h) % 360 | 0}-${FOV}-${PITCH}.jpg`;
    if (!existsSync(f)) writeFileSync(f, Buffer.from(await (await get(`https://mapsv0.bdimg.com/?qt=pr3d&fovy=${FOV}&quality=85&panoid=${pid}&heading=${((bearing + h) % 360).toFixed(0)}&pitch=${PITCH}&width=768&height=432`)).arrayBuffer()));
    files.push('-label', label, f);
  }
  const out = `${DIR}${name}-${k + 1}.jpg`;
  execFileSync('montage', [...files, '-tile', '2x2', '-geometry', '+4+4', '-pointsize', '22', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', '-title', `${name} ${k + 1}/${N}  ${meta.Date ?? ''}  ${meta.Rname ?? ''}  离取点 ${off.toFixed(0)} m  朝 ${bearing.toFixed(0)}°  ${cross ? `近${cross} ${cd.toFixed(0)} m` : ''}`, out]);
  console.log(`${k + 1}/${N} (${x.toFixed(0)},${y.toFixed(0)}) ${meta.Date ?? ''} ${meta.Rname ?? ''} 离取点 ${off.toFixed(0)} m${cross ? ` 近${cross} ${cd.toFixed(0)} m` : ''}（有 ${years}）-> ${out}`);
}
