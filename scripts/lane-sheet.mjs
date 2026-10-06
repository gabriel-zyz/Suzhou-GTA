// 百度全景 for many lanes at once, for the phase-2 check of the 小巷 section (docs/road-checklist.md, ISSUES R34):
// for each lane one point in the middle of its real course inside the moat (two on lanes over 250 m), the nearest
// panorama looking along the lane both ways, labelled with what the game draws there (the checklist's 「游戏断面」),
// and the panorama's date, its distance from the point and the street Baidu puts it on. Six lanes to a sheet.
// A panorama more than FAR metres off is most likely not in the lane: the row says so and shows no pictures.
// One that Baidu puts on another street is shown with that street's name (riverside lanes go by the river's).
//
//   node scripts/lane-sheet.mjs [section] [from] [count]   -> data/cache/lanes/小巷-01.jpg ... and 小巷.tsv
//   (section: the checklist's section, default 小巷; from, count: which of its in-town roads, by order)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ROOT, panoAt, panoShot, roadPoints } from './lib/baiduPano.mjs';

const [section = '小巷', fromArg = '0', countArg = '1000'] = process.argv.slice(2);
const OUT = ROOT + '/data/cache/lanes/';
mkdirSync(OUT, { recursive: true });
/** A panorama this far (m) from the point is taken as not in the lane. */
const FAR = 25;
/** Lanes this long (m, real, inside the moat) get two points. */
const TWO_POINTS = 250;
const PER_SHEET = 6;
const FONT = '/System/Library/Fonts/STHeiti Medium.ttc';

// The section's in-town rows: name and the game's cross-section.
const md = readFileSync(ROOT + '/docs/road-checklist.md', 'utf8').split('\n');
const start = md.findIndex((l) => l.startsWith(`## ${section}（`));
if (start < 0) throw new Error(`核对表里没有「${section}」一节`);
const header = md[start + 2].split('|').map((c) => c.trim());
const col = (n) => header.indexOf(n);
const rows = [];
for (let i = start + 4; i < md.length && md[i].startsWith('|'); i++) {
  const c = md[i].split('|').map((v) => v.trim());
  if (c[col('范围')] === '城外') continue;
  rows.push({ name: c[col('路名')], game: c[col('游戏断面')] });
}
const todo = rows.slice(+fromArg, +fromArg + +countArg);

const tsv = [];
let sheet = [], sheetNo = Math.floor(+fromArg / PER_SHEET);
const flush = () => {
  if (!sheet.length) return;
  const out = `${OUT}${section}-${String(++sheetNo).padStart(2, '0')}.jpg`;
  execFileSync('magick', [...sheet, '-append', '-quality', '80', out]);
  console.log(`-> ${out}`);
  sheet = [];
};
for (const [i, { name, game }] of todo.entries()) {
  const road = roadPoints(name, 1);
  const n = road && road.length > TWO_POINTS ? 2 : 1;
  const pts = n === 1 ? road?.points : roadPoints(name, 2).points;
  const shots = [], notes = [];
  for (const [k, { x, y, bearing }] of (pts ?? []).entries()) {
    const p = await panoAt(x, y);
    if (!p || p.off > FAR) {
      notes.push(p ? `点${k + 1} 没有（最近 ${p.off.toFixed(0)} m${p.road ? `，在${p.road}` : ''}）` : `点${k + 1} 没有`);
      continue;
    }
    const other = p.road && !p.road.includes(name) ? `（百度叫${p.road}）` : '';
    notes.push(`点${k + 1} ${p.date} 离 ${p.off.toFixed(0)} m${other}`);
    for (const h of [0, 180]) shots.push(await panoShot(p.id, bearing + h, { fov: 90, pitch: -15, width: 480, height: 270 }));
  }
  const label = `${+fromArg + i + 1}. ${name}  游戏：${game}\n${road ? `现实城内 ${road.length.toFixed(0)} m；` : '现实数据里没有；'}${notes.join('；')}`;
  tsv.push([name, game, road ? road.length.toFixed(0) : '', notes.join('；')].join('\t'));
  console.log(label.replace('\n', '  '));
  // One row: the label above the pictures (front, back of each point), or the label alone.
  const row = `${OUT}row-${+fromArg + i}.png`;
  const text = ['-size', '1960x', '-background', 'white', '-font', FONT, '-pointsize', '22', `caption:${label}`];
  if (shots.length) execFileSync('magick', ['(', ...text, ')', '(', ...shots.flatMap((f) => [f]), '+append', ')', '-append', '-bordercolor', 'white', '-border', '4', row]);
  else execFileSync('magick', [...text, '-bordercolor', 'white', '-border', '4', row]);
  sheet.push(row);
  if (sheet.length === PER_SHEET) flush();
}
flush();
writeFileSync(`${OUT}${section}-${fromArg}.tsv`, tsv.join('\n') + '\n');
