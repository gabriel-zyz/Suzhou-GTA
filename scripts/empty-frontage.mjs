// 空地扫描 (ISSUES B119): in the swept cells of the compact map, the street frontage with no building behind the
// pavement for 15 m or more, and what is there instead (a lawn, a square, bare ground). Most are real (parks, the
// river belts, car parks, schoolyards); the rest are blocks the generator or a sweep left empty where the panorama has
// houses (因果巷's north side under a lawn, B119). After sweeping a cell, run it and look at every run in that cell.
//
//   node scripts/empty-frontage.mjs D5 E5 ...           -> data/cache/sweep/empty-frontage.json (the cells' runs)
//   node scripts/empty-frontage.mjs --sheets D5 E5 ...  and sheets of four runs each: the panorama turned toward the
//        run, the game's nearest sweep view, the satellite round the real spot with the full map's buildings (yellow)
//        and green (red) -> data/cache/sweep/empty-frontage/sheet-*.jpg
//   (The cells must have been swept: their points.json and game views. A few minutes.)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ROOT, core, panoShot } from './lib/baiduPano.mjs';
import { emptyRuns } from './lib/emptyFrontage.mjs';

const args = process.argv.slice(2), SHEETS = args.includes('--sheets');
const CELLS = args.filter((a) => /^[A-H]\d+$/.test(a));
if (!CELLS.length) throw new Error('用法：node scripts/empty-frontage.mjs [--sheets] D5 E5 ...');
const m = JSON.parse(readFileSync(ROOT + '/public/data/suzhou-mini.json', 'utf8'));
const pts = {};
for (const c of CELLS) pts[c] = JSON.parse(readFileSync(`${ROOT}/data/cache/sweep/${c}/points.json`, 'utf8')).filter((p) => p.mini);
const nameOf = (r) => (r.n >= 0 ? m.names[r.n] : '无名');
// Is a swept cell's panorama point within 40 m (only the cells asked for)?
const cellOf = (x, y) => { let best = null; for (const c of CELLS) for (const p of pts[c]) { const d = Math.hypot(p.mini[0] - x, p.mini[1] - y); if (!best || d < best.d) best = { d, c, p }; } return best && best.d <= 40 ? best : null; };

// (The runs themselves: lib/emptyFrontage.mjs, which the 现实表 grading uses too, T57.)
const out = [];
for (const run of emptyRuns(m)) {
  const at = cellOf((run.from[0] + run.to[0]) / 2, (run.from[1] + run.to[1]) / 2);
  if (at) out.push({ cell: at.c, street: nameOf(run.r), side: run.side, from: run.from.map((v) => +v.toFixed(1)), to: run.to.map((v) => +v.toFixed(1)), len: run.len, what: Object.entries(run.whats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}${v * 2}`).join(' '), pano: `${at.p.road}#${at.p.k}` });
}
out.sort((a, b) => a.cell.localeCompare(b.cell) || b.len - a.len);
const OUT = ROOT + '/data/cache/sweep/empty-frontage.json';
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`${out.length} 段空地 -> ${OUT}`);
for (const [i, r] of out.entries()) console.log(`#${i} ${r.cell} ${r.street} ${r.side > 0 ? '左' : '右'} ${r.len} m ${r.what} 全景 ${r.pano}`);
if (SHEETS) await sheets(out);

// ---------- sheets ----------

async function sheets(runs) {
  const DIR_OUT = ROOT + '/data/cache/sweep/empty-frontage/';
  mkdirSync(DIR_OUT, { recursive: true });
  const warpX = JSON.parse(readFileSync(ROOT + '/data/cache/warp-mini.json', 'utf8')).X;
  const H = 20, MARGIN = 300, S = 0.5;
  // As grid-sweep.mjs: the finest level of the solved warp, core metres -> compact map.
  const warp = (x, y) => {
    const minX = core.bounds.minX - MARGIN, minY = core.bounds.minY - MARGIN;
    const NX = Math.round((core.bounds.maxX + MARGIN - minX) / H) + 1, NY = Math.round((core.bounds.maxY + MARGIN - minY) / H) + 1;
    const fx = Math.min(Math.max((x - minX) / H, 0), NX - 1 - 1e-9), fy = Math.min(Math.max((y - minY) / H, 0), NY - 1 - 1e-9);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * NX + i;
    let a, b, c, wa, wb, wc;
    if (v <= u) { a = k; b = k + 1; c = k + NX + 1; wa = 1 - u; wb = u - v; wc = v; } else { a = k; b = k + NX + 1; c = k + NX; wa = 1 - v; wb = u; wc = v - u; }
    const ex = x - (minX + fx * H), ey = y - (minY + fy * H);
    return [wa * warpX[a * 2] + wb * warpX[b * 2] + wc * warpX[c * 2] + S * ex, wa * warpX[a * 2 + 1] + wb * warpX[b * 2 + 1] + wc * warpX[c * 2 + 1] + S * ey];
  };
  // The real point for a compact-map one: Newton steps on the warp from a real guess nearby.
  const unwarp = (mx, my, x, y) => {
    for (let it = 0; it < 30; it++) {
      const [wx, wy] = warp(x, y), [ax, ay] = warp(x + 1, y), [bx, by] = warp(x, y + 1);
      const j11 = ax - wx, j21 = ay - wy, j12 = bx - wx, j22 = by - wy, det = j11 * j22 - j12 * j21, ex = mx - wx, ey = my - wy;
      x += (j22 * ex - j12 * ey) / det; y += (-j21 * ex + j11 * ey) / det;
      if (Math.hypot(ex, ey) < 0.05) break;
    }
    return [x, y];
  };
  const { south, west, north, east } = core.meta.bbox;
  const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
  const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi), M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  const Z = 18, N = 256 * 2 ** Z;
  const toPx = (x, y) => { const lat = lat0 + y / M_LAT, lon = lon0 + x / M_LON, s = Math.sin((lat * Math.PI) / 180); return [((lon + 180) / 360) * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N]; };
  const TILES = ROOT + '/data/cache/compare/tiles/';
  mkdirSync(TILES, { recursive: true });
  const satellite = async (cx, cy, f) => {
    const R = 75, [x0, y0] = toPx(cx - R, cy + R), [x1, y1] = toPx(cx + R, cy - R);
    const tx0 = Math.floor(x0 / 256), tx1 = Math.floor(x1 / 256), ty0 = Math.floor(y0 / 256), ty1 = Math.floor(y1 / 256), files = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const t = `${TILES}${Z}_${tx}_${ty}.jpg`;
      if (!existsSync(t)) writeFileSync(t, Buffer.from(await (await fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${ty}/${tx}`)).arrayBuffer()));
      files.push(t);
    }
    execFileSync('magick', ['montage', ...files, '-tile', `${tx1 - tx0 + 1}x`, '-geometry', '256x256+0+0', f]);
    const ox = tx0 * 256, oy = ty0 * 256, poly = (p) => p.reduce((s, v, i) => (i % 2 ? s : [...s, toPx(v, p[i + 1])]), []).map(([px, py]) => `${(px - ox).toFixed(1)},${(py - oy).toFixed(1)}`).join(' ');
    const near = (p) => p.some((v, i) => i % 2 === 0 && Math.abs(v - cx) < R + 40 && Math.abs(p[i + 1] - cy) < R + 40);
    const d = [];
    for (const b of core.buildings) if (near(b.p)) d.push('-stroke', '#ffe000', '-draw', `polygon ${poly(b.p)}`);
    for (const g of core.green) if (near(g.p)) d.push('-stroke', '#ff3030', '-draw', `polygon ${poly(g.p)}`);
    const [mx, my] = toPx(cx, cy);
    d.push('-stroke', '#00e5ff', '-strokewidth', '3', '-draw', `circle ${(mx - ox).toFixed(0)},${(my - oy).toFixed(0)} ${(mx - ox + 7).toFixed(0)},${(my - oy).toFixed(0)}`);
    execFileSync('magick', [f, '-fill', 'none', '-strokewidth', '1.5', ...d, '-crop', `${Math.round(x1 - x0)}x${Math.round(y1 - y0)}+${Math.round(x0 - ox)}+${Math.round(y0 - oy)}`, '+repage', '-resize', '420x420', f]);
  };
  const VIEWS = [['前', 0], ['右', 90], ['后', 180], ['左', 270]];
  const rows = [];
  for (const [n, r] of runs.entries()) {
    const [road, k] = r.pano.split('#'), p = pts[r.cell].find((q) => q.road === road && q.k === +k);
    const dx = r.to[0] - r.from[0], dy = r.to[1] - r.from[1], L = Math.hypot(dx, dy) || 1;
    const mx = (r.from[0] + r.to[0]) / 2 - (dy / L) * r.side * 9, my = (r.from[1] + r.to[1]) / 2 + (dx / L) * r.side * 9;
    const bearing = ((Math.atan2(mx - p.mini[0], my - p.mini[1]) * 180) / Math.PI + 360) % 360;
    const pano = await panoShot(p.id, bearing, { fov: 90, pitch: 8 });
    let best = null;
    for (const [label, turn] of VIEWS) { const d = Math.abs((((p.bearing + turn) % 360) - bearing + 540) % 360 - 180); if (!best || d < best.d) best = { d, label }; }
    const game = `${ROOT}/data/cache/sweep/${r.cell}/game/${p.road}-${p.k}-${best.label}.jpg`;
    const real = unwarp(mx, my, p.x, p.y), sat = `${DIR_OUT}sat-${n}.png`;
    await satellite(real[0], real[1], sat);
    const row = `${DIR_OUT}row-${n}.jpg`;
    execFileSync('montage', ['-label', `#${n} ${r.cell} ${r.street} ${r.len} m ${r.what} 全景 ${r.pano} 朝 ${bearing.toFixed(0)}°`, pano, '-label', `游戏 ${best.label}（扫街时拍的）`, existsSync(game) ? game : pano, '-label', `卫星 现实 (${real.map(Math.round)})`, sat, '-tile', '3x', '-geometry', '420x236+2+2', '-pointsize', '15', '-font', '/System/Library/Fonts/STHeiti Medium.ttc', row]);
    rows.push(row);
  }
  for (let i = 0; i < rows.length; i += 4) execFileSync('montage', [...rows.slice(i, i + 4), '-tile', '1x', '-geometry', '+0+4', `${DIR_OUT}sheet-${String(i / 4).padStart(2, '0')}.jpg`]);
  console.log(`${Math.ceil(rows.length / 4)} 张 -> ${DIR_OUT}sheet-*.jpg`);
}
