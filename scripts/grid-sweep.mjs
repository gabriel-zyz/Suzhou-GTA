// 网格扫街 (docs/sweep.md, ISSUES T27): the old town inside the moat cut into 500 m cells of the real map
// (data/suzhou-core.json metres, columns A–H west to east, rows 1–10 north to south), each cell swept
// against 百度全景 and the game at the same spots.
//
//   node scripts/grid-sweep.mjs grid            the cells: what each holds (markdown table)
//   node scripts/grid-sweep.mjs C4              one cell's inventory: named roads inside the moat, lanes, named
//                                               buildings and POIs of the core map, OSM's notable named places,
//                                               what the compact map already has there
//                                               -> data/cache/sweep/C4/inventory.md
//   node scripts/grid-sweep.mjs C4 pano         every panorama in the cell (BFS over Baidu's links from the named
//                                               roads), a pick every ~40 m, four ways each (前右后左, pitch 8)
//                                               -> data/cache/sweep/C4/points.json, 对照-*.jpg (panorama rows only)
//   node scripts/grid-sweep.mjs C4 game         the game at the same spots (warped to the compact map, as far across
//                                               its street as the panorama car, turned as the street turns there,
//                                               lib/miniWarp.mjs cameraFor), four ways each -> 对照-*.jpg with game rows below
//   node scripts/grid-sweep.mjs C4 both         pano then game
//   node scripts/grid-sweep.mjs C4 ground       the lanes' road surface (sweep.md step 5): every point of points.json
//                                               on a 小巷 of the compact map, looking down the lane ahead (pitch -35),
//                                               twelve to a sheet, labelled with what the game paves there; asphalt or brick, and
//                                               which bond (人字纹, 横排错缝, 顺排, 老砖), is read off these
//                                               -> 路面-*.jpg, ground.tsv
//   node scripts/grid-sweep.mjs C4 gate         can the cell be marked ✓, by what scripts can tell: every named street's 现实表 (and
//                                               路面表) linted and checked row by row, the views with no table row looked at,
//                                               20 views sampled once built, every 不对 dealt with, surface-diff clean
//                                               (scripts/lib/sweepGate.mjs gateCell; sweep.md steps 7, 8; ISSUES T31, T42)
//   node scripts/grid-sweep.mjs C4 baseline     what the cell's tables check to now (each table's sha1 and 不对 rows) ->
//                                               data/cache/sweep/C4/gate-baseline.json: later runs may not make a row of an
//                                               unchanged table wrong (回退, sweep-gate; gate writes it itself when it passes, T45)
//   node scripts/grid-sweep.mjs C4 final        the ring's spot check, once its cells are all through the gate: in each of
//                                               楼, 路, 设施 a third of the views judged on today's data (finalCell)
//   node scripts/grid-sweep.mjs C4 rows         each point and direction's 现实表 rows near by (30 m, 60° either side, left and right)
//                                               into the 结论表's 表行 column, for the spot-checkers (sweep-plan 第 4 步; env
//                                               TABLES=docs/sweep:docs/sweep/draft reads the cell's tables from those folders)
//   node scripts/grid-sweep.mjs C4 doctor       clears what a shoot left behind: a dead process's lock, its Chrome process
//                                               group and profile, T33's endless wait loops; game/both run it first and take
//                                               the shooting lock data/cache/sweep/.shooting (lib/sweepTools.mjs)
//   node scripts/grid-sweep.mjs C4 clean        once the cell is done: drops its raw panorama views and game shots (the
//                                               Mac's disk is tight), keeping the sheets, points.json and inventory.md
//   (env STEP: metres between picks, default 40; YEAR: the capture nearest that year (default: the street's 现实表's
//   '# 年份:', a row's '年 2020' on its stretch); ONLY: a road name, only its
//    points; FRESH=1: ignore points.json and pick again)
//
// Runs outside the sandbox (network, Chrome). ISSUES T9, T16.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DIR, ROOT, core, get, panoAt, panoShot, ring, toMc } from './lib/baiduPano.mjs';
import { pointInRing, unflat } from './lib/geometry.mjs';
import { PROFILES } from './lib/streetProfiles.mjs';
import { cellBox, COLS, finalCell, gateCell, mergeTable, readTable, ROWS, tablePath, writeBaseline, writeTable } from './lib/sweepGate.mjs';
import { doctor, rowsInView, shootLock, tablesForRows, trackChrome } from './lib/sweepTools.mjs';
import { FRONTAGE_TABLE_RE, readFrontageTable, rowYear, SIDES as FRONTAGE_SIDES, tableYear } from './lib/frontageTable.mjs';
import { cameraFor, codeMismatch, dataMismatch, mini, snapMini, warp } from './lib/miniWarp.mjs';

const STEP = +(process.env.STEP ?? 40);
const FONT = '/System/Library/Fonts/STHeiti Medium.ttc';
const SWEEP = ROOT + '/data/cache/sweep/';
const META = DIR + 'meta/';
mkdirSync(META, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const nameOf = (i) => core.names[i];
const inBox = (b, x, y) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3];
const inTown = (x, y) => pointInRing([x, y], ring);

/** The named roads' pieces inside the cell and the moat, 5 m steps: { name, k, pieces: [[x, y, bearing]...] }. */
function roadsIn(box) {
  const by = new Map();
  for (const r of core.roads) {
    const name = nameOf(r.n) ?? '';
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by_] = r.p.slice(i, i + 4);
      const L = Math.hypot(bx - ax, by_ - ay);
      if (!L) continue;
      const bearing = ((Math.atan2(bx - ax, by_ - ay) * 180) / Math.PI + 360) % 360;
      for (let d = 2.5; d < L; d += 5) {
        const x = ax + ((bx - ax) * d) / L, y = ay + ((by_ - ay) * d) / L;
        if (!inBox(box, x, y) || !inTown(x, y)) continue;
        const key = name || `无名${r.k}`;
        if (!by.has(key)) by.set(key, { name, k: r.k, len: 0, pieces: [] });
        const e = by.get(key);
        e.len += 5;
        e.pieces.push([x, y, bearing]);
      }
    }
  }
  return [...by.values()].sort((a, b) => a.k - b.k || b.len - a.len);
}

// ---------- the real places in a cell ----------

const { south, west, north, east } = core.meta.bbox;
const lat0 = (south + north) / 2, lon0 = (west + east) / 2, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const fromLL = (lon, lat) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];
const centreOf = (p) => { let x = 0, y = 0, n = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; n++; } return [x / n, y / n]; };

let osmCache = null;
/** OSM's notable named places (raw data): { name, what, x, y, gov }. Banks, ATMs, car parks and the like left out. */
function osmPlaces() {
  if (osmCache) return osmCache;
  const raw = JSON.parse(readFileSync(ROOT + '/data/raw/suzhou-core.osm.json', 'utf8'));
  const els = raw.elements ?? raw;
  const SKIP = new Set(['bank', 'atm', 'parking', 'bicycle_parking', 'toilets', 'charging_station', 'fuel', 'vending_machine', 'bicycle_rental', 'parking_entrance', 'waste_basket', 'bench', 'drinking_water', 'telephone', 'post_box', 'recycling', 'car_rental', 'taxi', 'bus_station', 'shelter', 'motorcycle_parking']);
  const out = [];
  for (const e of els) {
    const t = e.tags;
    if (!t?.name) continue;
    const what = t.historic ? `historic=${t.historic}` : t.tourism ? `tourism=${t.tourism}` : t.amenity && !SKIP.has(t.amenity) ? `amenity=${t.amenity}` : t.leisure ? `leisure=${t.leisure}` : t.office ? `office=${t.office}` : t.religion ? `religion=${t.religion}` : t.building && t.building !== 'yes' && t.building !== 'residential' && t.building !== 'apartments' ? `building=${t.building}` : t.man_made ? `man_made=${t.man_made}` : t.shop && /mall|department_store|supermarket|books/.test(t.shop) ? `shop=${t.shop}` : '';
    if (!what) continue;
    let lon, lat;
    if (e.type === 'node') { lon = e.lon; lat = e.lat; } else if (e.bounds) { lon = (e.bounds.minlon + e.bounds.maxlon) / 2; lat = (e.bounds.minlat + e.bounds.maxlat) / 2; } else continue;
    const [x, y] = fromLL(lon, lat);
    const gov = /government|townhall|courthouse|公安|法院|检察|政府|委员会|党校|人大|政协|街道办|居委会|社区服务|税务|海关|市政|公署/.test(`${t.office ?? ''} ${t.amenity ?? ''} ${t.name}`);
    out.push({ name: t.name, what, x, y, gov, area: e.type === 'way' });
  }
  osmCache = out;
  return out;
}

/** What the compact map already has in the warped cell: named buildings, POIs, civic things. */
function miniHas(box) {
  const m = mini();
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => warp(x, y));
  const inside = (x, y) => pointInRing([x, y], corners);
  const names = new Set();
  for (const b of m.buildings) if (b.n != null && inside(...centreOf(b.p))) names.add(m.names[b.n]);
  for (const p of m.pois) if (inside(p.x, p.y)) names.add(m.names[p.n]);
  for (const g of m.green ?? []) if (g.n != null && inside(...centreOf(g.p))) names.add(m.names[g.n]);
  return [...names];
}

function inventory(id, box, print = true) {
  const roads = roadsIn(box);
  const named = roads.filter((r) => r.name), lanes = roads.filter((r) => !r.name);
  const bl = core.buildings.filter((b) => b.n != null && inBox(box, ...centreOf(b.p)) && inTown(...centreOf(b.p)));
  const pois = core.pois.filter((p) => inBox(box, p.x, p.y) && inTown(p.x, p.y));
  const osm = osmPlaces().filter((p) => inBox(box, p.x, p.y) && inTown(p.x, p.y));
  const has = new Set(miniHas(box));
  const lines = [];
  lines.push(`# ${id} 格：现实 x ${box[0]}..${box[2]}，y ${box[1]}..${box[3]}（core 米）`, '');
  lines.push(`## 有名字的路（城内段，${named.length} 条，${(named.reduce((t, r) => t + r.len, 0) / 1000).toFixed(2)} km）`, '', '| 路名 | OSM 等级 | 城内段 m | 断面表 | 缩小版 |', '|---|---|---|---|---|');
  const mn = new Set(mini().roads.map((r) => mini().names[r.n]).filter(Boolean));
  for (const r of named) lines.push(`| ${r.name} | ${r.k} | ${r.len} | ${PROFILES[r.name] ? '有' : ''} | ${mn.has(r.name) ? '有' : '**没有**'} |`);
  lines.push('', `## 无名的巷（${lanes.length} 类，共 ${(lanes.reduce((t, r) => t + r.len, 0) / 1000).toFixed(2)} km）`, '');
  for (const r of lanes) lines.push(`- 等级 ${r.k}：${r.len} m`);
  lines.push('', `## 完整地图里有名字的楼和地点（${bl.length + pois.length}）`, '');
  for (const b of bl) { const [x, y] = centreOf(b.p); lines.push(`- 楼 ${nameOf(b.n)} (${x.toFixed(0)},${y.toFixed(0)}) 高 ${b.h} m${has.has(nameOf(b.n)) ? ' — 缩小版已有' : ''}`); }
  for (const p of pois) lines.push(`- 地点 ${nameOf(p.n)} ${p.k} (${p.x.toFixed(0)},${p.y.toFixed(0)})${has.has(nameOf(p.n)) ? ' — 缩小版已有' : ''}`);
  lines.push('', `## OSM 有名字的地方（${osm.length}；政府机关标出来，不做）`, '');
  for (const p of osm.sort((a, b) => a.what.localeCompare(b.what))) lines.push(`- ${p.name} ${p.what} (${p.x.toFixed(0)},${p.y.toFixed(0)})${p.gov ? ' **政府机关**' : ''}${has.has(p.name) ? ' — 缩小版已有' : ''}`);
  lines.push('', `## 缩小版这一格里已有名字的东西（${has.size}）`, '', [...has].join('、') || '（没有）', '');
  const text = lines.join('\n');
  mkdirSync(SWEEP + id, { recursive: true });
  writeFileSync(`${SWEEP}${id}/inventory.md`, text);
  if (print) console.log(text);
  return { roads, named, lanes, bl, pois, osm };
}

// ---------- the panoramas of a cell ----------

/** A panorama's metadata (sdata), cached on disk. */
async function metaOf(id) {
  const f = `${META}${id}.json`;
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'));
  const m = (await (await get(`https://mapsv0.bdimg.com/?qt=sdata&sid=${id}`)).json())?.content?.[0] ?? {};
  const keep = { ID: m.ID, Date: m.Date, Rname: m.Rname, X: m.X, Y: m.Y, MoveDir: m.MoveDir, Links: (m.Links ?? []).map((l) => ({ PID: l.PID, X: l.X, Y: l.Y, DIR: l.DIR })), Roads: (m.Roads ?? []).map((r) => ({ Name: r.Name, Panos: (r.Panos ?? []).map((p) => ({ PID: p.PID, X: p.X, Y: p.Y, DIR: p.DIR })) })), TimeLine: (m.TimeLine ?? []).map((t) => ({ ID: t.ID, Year: t.Year, TimeLine: t.TimeLine })) };
  writeFileSync(f, JSON.stringify(keep));
  return keep;
}

/** Baidu Mercator (×100, as sdata gives it) -> core metres, linearised about the cell's centre. */
function mcInverse(box) {
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const [mx0, my0] = toMc(cx, cy), [ex, ey] = toMc(cx + 10, cy + 10);
  const sx = (ex - mx0) / 10, sy = (ey - my0) / 10;
  return (X, Y) => [cx + (X / 100 - mx0) / sx, cy + (Y / 100 - my0) / sy];
}

async function pickPoints(id, box, inv) {
  // The year: YEAR=, else the year the street's 现实表 was written from ('# 年份: 2022'), and on a stretch whose row
  // says '年 2020', that one (sweep-plan 第 7 步: the spot check then looks at the panorama the table was written from).
  const envYear = process.env.YEAR && +process.env.YEAR;
  const tables = new Map();
  for (const f of existsSync(`${ROOT}/docs/sweep`) ? readdirSync(`${ROOT}/docs/sweep`) : []) {
    const m = f.match(FRONTAGE_TABLE_RE);
    if (!m || m[1] !== id) continue;
    const file = `${ROOT}/docs/sweep/${f}`, { rows } = readFrontageTable(file);
    tables.set(m[2], { year: tableYear(file), rows: rows.filter((r) => rowYear(r)) });
  }
  const yearAt = (road, x, y) => {
    if (envYear) return envYear;
    const t = tables.get(road);
    if (!t) return undefined;
    for (const r of t.rows) { const v = FRONTAGE_SIDES[r.侧][0] === 'x' ? x : y, lo = Math.min(+r.x从, +r.x到), hi = Math.max(+r.x从, +r.x到); if (v >= lo - 5 && v <= hi + 5) return rowYear(r); }
    return t.year ?? undefined;
  };
  const fromMc = mcInverse(box);
  const picks = [];
  const seen = new Set();
  // 1. Along the named roads, every STEP metres: the nearest panorama.
  for (const r of inv.named) {
    if (process.env.ONLY && r.name !== process.env.ONLY) continue;
    let acc = STEP, k = 0, last = null;
    for (const [x, y, bearing] of r.pieces) {
      // The pieces are 5 m steps; a jump between pieces (another stretch of the road) starts afresh.
      acc += last && Math.hypot(x - last[0], y - last[1]) > 8 ? STEP : 5;
      last = [x, y];
      if (acc < STEP) continue;
      acc = 0;
      const p = await panoAt(x, y, yearAt(r.name, x, y));
      if (!p || p.off > 30 || seen.has(p.id)) continue;
      seen.add(p.id);
      picks.push({ id: p.id, road: r.name, k: ++k, x: p.at[0], y: p.at[1], bearing: Math.round(bearing), date: p.date, rname: p.road, years: p.years });
      process.stdout.write(`\r${r.name} ${k} 个全景点   `);
    }
  }
  console.log();
  // 2. Every other panorama in the cell: breadth-first over Baidu's links from those, kept inside the box.
  const m0 = toMc(box[0], box[1]), m1 = toMc(box[2], box[3]);
  const pad = 15 * 1.2;
  const mBox = [Math.min(m0[0], m1[0]) - pad, Math.min(m0[1], m1[1]) - pad, Math.max(m0[0], m1[0]) + pad, Math.max(m0[1], m1[1]) + pad];
  const inM = (X, Y) => X / 100 >= mBox[0] && X / 100 <= mBox[2] && Y / 100 >= mBox[1] && Y / 100 <= mBox[3];
  const all = new Map();
  const queue = picks.map((p) => p.id);
  const visited = new Set(queue);
  let fetched = 0;
  // Baidu answers in 1–3 s each: six at a time.
  let inFlight = 0;
  const step = async () => {
    const pid = queue.shift();
    inFlight++;
    const m = await metaOf(pid).finally(() => inFlight--);
    fetched++;
    if (!m.ID) return;
    all.set(m.ID, m);
    const next = [...m.Links.map((l) => l.PID), ...m.Roads.flatMap((r) => r.Panos.map((p) => p.PID))];
    const pos = new Map([...m.Links, ...m.Roads.flatMap((r) => r.Panos)].map((l) => [l.PID, l]));
    for (const n of next) {
      if (!n || visited.has(n)) continue;
      const l = pos.get(n);
      if (l && !inM(l.X, l.Y)) continue;
      visited.add(n);
      queue.push(n);
    }
    process.stdout.write(`\r全景图 ${all.size} 个（取了 ${fetched}，排队 ${queue.length}）   `);
  };
  const workers = [];
  for (let w = 0; w < 6; w++) workers.push((async () => { while (fetched < 1200) { if (!queue.length) { if (!inFlight) return; await sleep(200); } else await step(); } })());
  await Promise.all(workers);
  console.log();
  // Picks among the rest where no pick is within 0.75 STEP: lanes without a named road, and the gaps.
  const near = (x, y, d) => picks.some((p) => Math.hypot(p.x - x, p.y - y) < d);
  const rest = [...all.values()].filter((m) => !seen.has(m.ID)).map((m) => ({ m, at: fromMc(m.X, m.Y) })).filter(({ at }) => inBox(box, ...at) && inTown(...at));
  // Farthest-first so the lanes get covered evenly.
  let added = 0;
  for (let guard = 0; guard < 400; guard++) {
    let best = null;
    for (const r of rest) {
      if (seen.has(r.m.ID)) continue;
      let dmin = Infinity;
      for (const p of picks) dmin = Math.min(dmin, Math.hypot(p.x - r.at[0], p.y - r.at[1]));
      if (!best || dmin > best.dmin) best = { ...r, dmin };
    }
    if (!best || best.dmin < STEP * 0.75) break;
    const { m, at } = best;
    seen.add(m.ID);
    const dir = m.Links[0]?.DIR ?? m.MoveDir ?? 0;
    const counts = {};
    const rn = m.Rname || m.Roads[0]?.Name || '无名巷';
    picks.push({ id: m.ID, road: rn, lane: true, k: (counts[rn] = (counts[rn] ?? 0) + 1), x: at[0], y: at[1], bearing: Math.round(+dir), date: m.Date, rname: rn, years: m.TimeLine.map((t) => t.TimeLine).join(' ') });
    added++;
  }
  // Number the lane picks per road, in the order along their road (by position).
  const perRoad = new Map();
  for (const p of picks.filter((p) => p.lane)) { if (!perRoad.has(p.road)) perRoad.set(p.road, []); perRoad.get(p.road).push(p); }
  for (const [, ps] of perRoad) { ps.sort((a, b) => a.y - b.y || a.x - b.x); ps.forEach((p, i) => (p.k = i + 1)); }
  console.log(`挑了 ${picks.length} 个点（沿有名的路 ${picks.length - added}，巷和缺口 ${added}），全景图共 ${all.size} 个`);
  void near;
  return picks;
}

const VIEWS = [['前', 0], ['右', 90], ['后', 180], ['左', 270]];
const PITCH = +(process.env.PITCH ?? 8);
// Points found along Baidu's links (`lane`) can carry the same road and number as a road pick: told apart by 巷.
const tileOf = (p) => `${p.road}-${p.k}${p.lane ? '巷' : ''}`;

async function panoViews(picks) {
  const files = {};
  for (const [i, p] of picks.entries()) {
    files[p.id] = [];
    for (const [, turn] of VIEWS) files[p.id].push(await panoShot(p.id, p.bearing + turn, { fov: 90, pitch: PITCH }));
    process.stdout.write(`\r全景 ${i + 1}/${picks.length}   `);
  }
  console.log();
  return files;
}

// ---------- the lanes' road surface ----------

/** Looking down the lane, near enough to tell asphalt from brick and one bond from another. */
const GROUND = { fov: 80, pitch: -35, width: 640, height: 360 };
const surfaceOf = (r) => (r.hb ? `砖（${['', '人字纹', '横排错缝', '顺排', '老砖'][r.hb] ?? r.hb}）` : r.hs ? '沥青两边砖' : r.s === 5 ? '小方石' : '沥青');

async function groundSheets(id, picks) {
  const out = `${SWEEP}${id}/`;
  const rows = [], tsv = [];
  for (const p of picks) {
    const [mx, my] = p.mini ?? warp(p.x, p.y);
    const named = p.miniRoad ?? (p.road === '无名巷' ? undefined : p.road);
    const at = snapMini(mx, my, named);
    if (!at || at.d > 15 || (at.r.s !== 2 && at.r.s !== 5)) continue;
    rows.push({ p, at });
  }
  const files = [];
  for (const [i, { p, at }] of rows.entries()) {
    // Ahead only: the points are STEP apart, so each looks over the stretch to the next.
    const shot = await panoShot(p.id, p.bearing, GROUND);
    const label = `${i + 1}. ${p.road} #${p.k}${p.lane ? `（百度叫${p.rname || '无名'}）` : ''} ${p.date}\n游戏：${at.name || '无名巷'} ${at.r.w} m ${surfaceOf(at.r)}`;
    const f = `${out}ground-${i}.jpg`;
    execFileSync('montage', ['-label', label, shot, '-geometry', '640x360+3+3', '-pointsize', '19', '-font', FONT, f]);
    files.push(f);
    tsv.push([i + 1, p.road, p.k, p.id, p.x.toFixed(0), p.y.toFixed(0), at.name, at.r.w, surfaceOf(at.r)].join('\t'));
    process.stdout.write(`\r路面 ${i + 1}/${rows.length}   `);
  }
  console.log();
  const made = [];
  for (let i = 0; i < files.length; i += 12) {
    const f = `${out}路面-${String(i / 12 + 1).padStart(3, '0')}.jpg`;
    execFileSync('montage', [...files.slice(i, i + 12), '-tile', '3x', '-geometry', '+2+2', '-quality', '85', f]);
    made.push(f);
  }
  for (const f of files) rmSync(f, { force: true });
  writeFileSync(`${out}ground.tsv`, '序\t路\t点\t全景\tx\ty\t游戏路\t宽\t游戏路面\n' + tsv.join('\n') + '\n');
  console.log(`${id}: 小巷上 ${rows.length} 个点，${made.length} 张路面图 -> ${out}路面-*.jpg`);
}

// ---------- the game at the same spots ----------

async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) rej(new Error(msg.error.message)); else res(msg.result); }
  };
  return { send: (method, params = {}, sessionId) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }), close: () => ws.close() };
}

/**
 * The game in headless Chrome (as shot.mjs): teleport, look, capture, close. 1280×720, 90° high as the panoramas: Baidu's
 * pr3d `fovy` is the vertical angle, so a 16:9 view of fovy 90 spans about 121° across (two views 30° apart overlap by
 * 125 px of 768, not 222). At 90° across the game looked 1.8× closer than the panorama.
 */
async function openGame() {
  const { createServer } = await import('vite');
  const { CHROME, gpuFlags } = await import('./lib/chrome.mjs');
  const W = 1280, Hh = 720, FOV = 90;
  const server = process.env.URL ? null : await createServer({ root: ROOT, server: { port: 5192, strictPort: false, hmr: false, watch: null }, logLevel: 'error', clearScreen: false });
  await server?.listen();
  const base = process.env.URL ?? server.resolvedUrls.local[0];
  const profile = mkdtempSync(join(tmpdir(), 'suzhou-shot-'));
  // (Its own process group, detached: on exit, ^C or a crash the whole group goes, renderers too; doctor knows it by
  // data/cache/sweep/.chrome-<pid>.json. sweep-plan 第 4 步.)
  const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), `--window-size=${W},${Hh}`, 'about:blank'], { stdio: 'ignore', detached: true });
  const tracked = trackChrome(SWEEP, chrome, profile);
  const close = async () => {
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch { chrome.kill(); }
    await server?.close();
    if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
    tracked.kill();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) { await sleep(100); const f = join(profile, 'DevToolsActivePort'); if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0]; }
    if (!port) throw new Error('Chrome 没有打开调试端口（看 $TMPDIR 里有没有残留的 suzhou-shot-*，ISSUES T16）');
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const browser = await cdp(webSocketDebuggerUrl);
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: Hh, deviceScaleFactor: 1, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
    // The clock stands still at 11:00 in clear weather (a cell's hundred shots take an hour of game time: night by the end).
    await send('Page.navigate', { url: `${base}?force&time=11&timestop&weather=clear${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
    for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
    await evaluate(`(() => { const g = window.__game; g.view.update = () => {}; g.camera.fov = ${FOV}; g.camera.updateProjectionMatrix(); const gl = g.renderer.domElement; for (const d of document.body.children) if (d !== gl && !d.contains(gl) && d.tagName !== 'SCRIPT') d.style.display = 'none'; })()`);
    return {
      teleport: async (x, y) => { await evaluate(`(() => { const g = window.__game; g.player.teleport(${x}, ${y}); g.traffic.reset?.(); g.crowd.reset?.(); g.traffic.group.visible = false; })()`); },
      // (Moving traffic is hidden: a bus pulling up next to the camera blanked whole views in B3; where cars are
      // never counts against a cell, sweep.md. Parked cars are the fleet's and stay.)
      // (The view's own update is switched off again each time: something in the game puts it back now and then, and
      // then all four shots of a point come out the same, from behind the player.)
      // (So is the lens and the HUD: another session editing src/ used to reload the page mid-run through Vite's HMR,
      // and the rest of the cell came out at the game's own lens with the minimap on. HMR is off now as well.)
      // [sx, sy]: the projection's scale across and up (sweep-plan 第 5 步, see ALONG below).
      look: async ([x, y, h], [tx, ty, th], [sx, sy] = [1, 1]) => { await evaluate(`(() => { const g = window.__game; g.view.update = () => {}; const c = g.camera; c.fov = ${FOV}; c.updateProjectionMatrix(); c.projectionMatrix.elements[0] *= ${sx}; c.projectionMatrix.elements[5] *= ${sy}; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); const gl = g.renderer.domElement; for (const d of document.body.children) if (d !== gl && !d.contains(gl) && d.tagName !== 'SCRIPT') d.style.display = 'none'; c.position.set(${x}, ${h}, ${-y}); c.lookAt(${tx}, ${th}, ${-ty}); })()`); },
      capture: async (file) => { const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(file, Buffer.from(data, 'base64')); },
      close: async () => { browser.close(); await close(); },
    };
  } catch (e) { await close(); throw e; }
}

/**
 * How much the compact map shortens a street's length (its warp's scale, lib/miniWarp.mjs S), while what runs across it
 * (the carriageway, the pavements, how far back the houses stand) keeps its real size. Looking along the street (前, 后)
 * everything ahead is half as far as in the panorama, so it showed twice as big and swung out to the sides: a house 41°
 * right of ahead in the panorama stood 74° right in the game, in the 右 picture (B3 spot-check 11-10, sweep-plan 第 5
 * 步). So the game's projection is scaled by ALONG both ways for 前/后 (a wider view) and by 1 / ALONG across for 左/右
 * (the street's length stretched back out): then a thing's direction and size in each picture match the panorama's.
 */
const ALONG = 0.5;

async function gameViews(id, picks) {
  // (Not of a map the generator as it is now did not make, nor of mixed data: the shots would be judged against code that
  // isn't the game's, R9 T52.)
  const stale = dataMismatch(mini()) ?? codeMismatch(mini());
  if (stale) { console.error(`[grid-sweep] ${id} game：${stale}`); process.exit(1); }
  const dir = `${SWEEP}${id}/game/`;
  mkdirSync(dir, { recursive: true });
  const game = await openGame();
  const files = {};
  try {
    for (const [i, p] of picks.entries()) {
      // As far across the street as the panorama car, turned as the street turns on the compact map (miniWarp cameraFor).
      const s = cameraFor(core, p.x, p.y, p.bearing, p.lane ? '' : p.road);
      p.mini = [Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10];
      p.miniOff = Math.round(s.off);
      p.miniRoad = s.name ?? '';
      p.miniBearing = Math.round(s.bearing);
      await game.teleport(s.x, s.y);
      // The streamed parts (signs, shop interiors) come in round the new spot: a few seconds, looking ahead meanwhile.
      const b = (s.bearing * Math.PI) / 180;
      const eye = [s.x, s.y, 2.2];
      const at = (turn) => { const a = b + (turn * Math.PI) / 180, D = 20; return [s.x + Math.sin(a) * D, s.y + Math.cos(a) * D, 2.2 + Math.tan((PITCH * Math.PI) / 180) * D]; };
      for (let k = 0; k < 7; k++) { await game.look(eye, at(0)); await sleep(500); }
      files[p.id] = [];
      for (const [label, turn] of VIEWS) {
        await game.look(eye, at(turn), turn % 180 ? [1 / ALONG, 1] : [ALONG, ALONG]);
        await sleep(350);
        const f = `${dir}${tileOf(p)}-${label}.jpg`;
        await game.capture(f);
        files[p.id].push(f);
      }
      process.stdout.write(`\r游戏 ${i + 1}/${picks.length}   `);
    }
  } finally { await game.close(); }
  console.log();
  return files;
}

// ---------- sheets ----------

/** One sheet per two points: for each, its four panorama views, and under them the game's four when there are any. */
function sheets(id, picks, panoFiles, gameFiles) {
  const out = `${SWEEP}${id}/`;
  const per = [];
  for (const p of picks) {
    const tiles = [];
    for (const [i, [label]] of VIEWS.entries()) tiles.push('-label', `${label} ${(p.bearing + VIEWS[i][1]) % 360}°`, panoFiles[p.id][i]);
    if (gameFiles?.[p.id]) for (const [i, [label]] of VIEWS.entries()) tiles.push('-label', `游戏 ${label}${p.miniBearing != null ? ` ${(p.miniBearing + VIEWS[i][1]) % 360}°` : ''}`, gameFiles[p.id][i]);
    const f = `${out}tile-${tileOf(p)}.jpg`;
    const title = `${id} ${p.road} #${p.k}${p.lane ? '（巷，' + p.rname + '）' : ''}  现实 (${p.x.toFixed(0)},${p.y.toFixed(0)}) 拍于 ${p.date || '?'}${p.years ? `（有 ${p.years}）` : ''}` + (p.mini ? `  游戏 (${p.mini}) ${p.miniRoad}${p.miniOff > 8 ? ` 离路 ${p.miniOff} m` : ''}` : '');
    execFileSync('montage', [...tiles, '-tile', '4x', '-geometry', '448x252+3+3', '-pointsize', '18', '-font', FONT, '-title', title, f]);
    per.push({ p, f });
  }
  const made = [], sheetOf = new Map();
  for (let i = 0; i < per.length; i += 2) {
    const group = per.slice(i, i + 2);
    // Named by its points, not by its place in the run (an ONLY= run of one road numbered its sheets from 001 again and
    // wrote over another road's, sweep-plan 第 7 步): 对照-桃花坞大街-01+02.jpg, 对照-韩衙庄-07+中街路-01.jpg.
    const num = (q) => `${String(q.k).padStart(2, '0')}${q.lane ? '巷' : ''}`;
    const [a0, a1] = group.map((g) => g.p);
    const f = `${out}对照-${a0.road}-${num(a0)}${a1 ? `+${a1.road === a0.road ? '' : `${a1.road}-`}${num(a1)}` : ''}.jpg`;
    execFileSync('montage', [...group.map((g) => g.f), '-tile', '1x', '-geometry', '+0+8', f]);
    made.push(f);
    for (const g of group) sheetOf.set(g.p, f.split('/').pop());
  }
  for (const g of per) rmSync(g.f, { force: true });
  writeFileSync(`${out}sheets.txt`, made.join('\n') + '\n');
  console.log(`${made.length} 张对照图 -> ${out}对照-*.jpg`);
  if (gameFiles) {
    // The verdict table (sweep.md step 3): a row per point and direction, kept across re-shoots.
    const entries = picks.flatMap((p) => VIEWS.map(([label]) => ({ '点': tileOf(p), '方向': label, '对照图': sheetOf.get(p) })));
    const t = mergeTable(ROOT, id, entries);
    console.log(`结论表 ${t.file}：${t.rows} 行，${t.fresh} 行初看还空着${t.stale ? `；${t.stale} 个判过的镜头数据变了（sweep-verdicts.mjs ${id} 待判）` : ''}`);
  }
}

// ---------- main ----------

const [arg, what] = process.argv.slice(2);
if (!arg || arg === 'grid') {
  console.log('| 格 | 现实范围 x / y | 有名的路 | 城内 km | 巷 km | 有名的楼和地点 | OSM 名胜 |', '\n|---|---|---|---|---|---|---|');
  for (let row = 1; row <= ROWS; row++) for (const c of COLS) {
    const id = `${c}${row}`, box = cellBox(id);
    const roads = roadsIn(box);
    const named = roads.filter((r) => r.name), lanes = roads.filter((r) => !r.name);
    if (!named.length && !lanes.length) continue;
    const bl = core.buildings.filter((b) => b.n != null && inBox(box, ...centreOf(b.p)) && inTown(...centreOf(b.p))).length + core.pois.filter((p) => inBox(box, p.x, p.y) && inTown(p.x, p.y)).length;
    const osm = osmPlaces().filter((p) => inBox(box, p.x, p.y) && inTown(p.x, p.y)).length;
    console.log(`| ${id} | ${box[0]}..${box[2]} / ${box[1]}..${box[3]} | ${named.map((r) => r.name).join('、')} | ${(named.reduce((t, r) => t + r.len, 0) / 1000).toFixed(2)} | ${(lanes.reduce((t, r) => t + r.len, 0) / 1000).toFixed(2)} | ${bl} | ${osm} |`);
  }
} else {
  const id = arg.toUpperCase(), box = cellBox(id);
  if (what === 'gate') {
    const problems = gateCell(ROOT, id);
    for (const p of problems.slice(0, 40)) console.log(p);
    if (problems.length > 40) console.log(`……共 ${problems.length} 条`);
    console.log(problems.length ? `${id} 不能标 ✓：${problems.length} 条` : `${id} 过关：现实表、路面表核对没有硬项不对、单行对得上（新口径 T57，软项只打印），有一至三级地标的格抽样看过图，判不对的都处理了，俯视像素核对 0 片（抽查过期的不在这里拦，见 state.md 和 ${id} final）`);
    process.exit(problems.length ? 1 : 0);
  }
  if (what === 'baseline') {
    // (A passed cell's tables as they check now, kept as what later runs are held to: gate writes it when it passes;
    // this writes it by hand, e.g. for a cell passed before T45 that a stricter rule's missing tables keep from the gate.)
    const why = writeBaseline(ROOT, id);
    console.log(why ? `${id} 基线没写：${why}` : `${id} 基线写好：data/cache/sweep/${id}/gate-baseline.json`);
    process.exit(why ? 1 : 0);
  }
  if (what === 'final') {
    // The ring's spot check (sweep-plan 四、「验收规矩」): once, when the ring's cells are all through the gate.
    const problems = finalCell(ROOT, id);
    for (const p of problems.slice(0, 40)) console.log(p);
    if (problems.length > 40) console.log(`……共 ${problems.length} 条`);
    console.log(problems.length ? `${id} 圈末抽查没过：${problems.length} 条` : `${id} 圈末抽查过：楼、路、设施各有三分之一的镜头是对着现在的数据判的（没有一至三级地标的格不用盲判，T57）`);
    process.exit(problems.length ? 1 : 0);
  }
  if (what === 'doctor') {
    const { fixed, found } = doctor(SWEEP, { gridSweepSrc: readFileSync(new URL(import.meta.url), 'utf8') });
    for (const f of fixed) console.log(`清了：${f}`);
    for (const f of found) console.log(`看到：${f}`);
    console.log(fixed.length || found.length ? `doctor：清了 ${fixed.length} 处，另有 ${found.length} 处` : 'doctor：干净');
    process.exit(0);
  }
  if (what === 'rows') {
    const pf = `${SWEEP}${id}/points.json`;
    if (!existsSync(pf)) throw new Error(`先跑 node scripts/grid-sweep.mjs ${id} pano`);
    // (TABLES: other folders, ':' between, e.g. docs/sweep:docs/sweep/draft; the first table of a road wins.)
    const dirs = (process.env.TABLES ?? 'docs/sweep').split(':').map((d) => join(ROOT, d)), files = [];
    for (const d of dirs) for (const road of (existsSync(d) ? readdirSync(d) : []).map((f) => f.match(FRONTAGE_TABLE_RE)).filter((m) => m && m[1] === id).map((m) => m[2])) if (!files.some((f) => f.road === road)) files.push({ road, file: join(d, `${id}-${road}.tsv`) });
    const dirT = dirs.join('、');
    if (!files.length) throw new Error(`${id} 还没有现实表（${dirT}/${id}-<路>.tsv）`);
    const tables = tablesForRows(core, files);
    const picks = JSON.parse(readFileSync(pf, 'utf8'));
    const file = tablePath(ROOT, id);
    const { meta, rows } = readTable(file);
    const byKey = new Map(rows.map((r) => [`${r['点']}|${r['方向']}`, r]));
    let n = 0, blank = 0, missing = 0;
    for (const p of picks) for (const [label, turn] of VIEWS) {
      const r = byKey.get(`${tileOf(p)}|${label}`);
      if (!r) { missing++; continue; }
      r['表行'] = rowsInView(core, tables, p, turn);
      if (r['表行']) n++; else blank++;
    }
    if (!rows.length) throw new Error(`没有结论表 ${file}（先跑 grid-sweep.mjs ${id} game）`);
    writeTable(file, meta, rows);
    console.log(`${id}：${files.map((f) => f.road).join('、')} 的表；${n} 个镜头带表行，${blank} 个近处没有表行${missing ? `，${missing} 个镜头结论表里没有（没拍游戏）` : ''} -> ${file}`);
    process.exit(0);
  }
  if (what === 'clean') {
    const pf = `${SWEEP}${id}/points.json`;
    let n = 0;
    const views = (p) => [...VIEWS.map(([, turn]) => `${DIR}${p.id}-${(((p.bearing + turn) % 360) + 360) % 360 | 0}-90-${PITCH}.jpg`),
      ...[0, 180].map((turn) => `${DIR}${p.id}-${(((p.bearing + turn) % 360) + 360) % 360 | 0}-${GROUND.fov}-${GROUND.pitch}-${GROUND.width}.jpg`)];
    if (existsSync(pf)) for (const p of JSON.parse(readFileSync(pf, 'utf8'))) for (const f of views(p)) if (existsSync(f)) { rmSync(f); n++; }
    rmSync(`${SWEEP}${id}/game`, { recursive: true, force: true });
    console.log(`${id}: 删了 ${n} 张原始全景图和游戏截图目录`);
    process.exit(0);
  }
  const inv = inventory(id, box, !what);
  if (what) {
    const pf = `${SWEEP}${id}/points.json`;
    let picks;
    if ((what === 'pano' || what === 'both') && (!existsSync(pf) || process.env.FRESH)) { picks = await pickPoints(id, box, inv); writeFileSync(pf, JSON.stringify(picks, null, 1)); }
    else {
      if (!existsSync(pf)) throw new Error(`先跑 node scripts/grid-sweep.mjs ${id} pano`);
      picks = JSON.parse(readFileSync(pf, 'utf8'));
    }
    // (ONLY works on a subset, but points.json keeps every point: the subset's records are the same objects.)
    const all = picks;
    if (process.env.ONLY) picks = picks.filter((p) => p.road === process.env.ONLY);
    if (what === 'ground') { await groundSheets(id, picks); process.exit(0); }
    if (what === 'game' || what === 'both') {
      // One shoot at a time, and nothing left over from the last (sweep-plan 第 4 步, T33).
      const { fixed } = doctor(SWEEP, { gridSweepSrc: readFileSync(new URL(import.meta.url), 'utf8') });
      for (const f of fixed) console.log(`doctor 清了：${f}`);
      await shootLock(SWEEP);
    }
    const panoFiles = await panoViews(picks);
    let gameFiles = null;
    if (what === 'game' || what === 'both') { gameFiles = await gameViews(id, picks); writeFileSync(pf, JSON.stringify(all, null, 1)); }
    sheets(id, picks, panoFiles, gameFiles);
  }
}
