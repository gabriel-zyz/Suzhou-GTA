// The real towers beyond the old town's east moat, for the skyline (src/world/skyline.ts, ISSUES B73):
// every building OpenStreetMap has in Suzhou Industrial Park west of 星湖街 and round Jinji Lake (金鸡湖),
// the 湖西 CBD round the Gate to the East (东方之门) and the 湖东 one round Suzhou IFS, with the
// heights OSM gives (环球188, 苏州中心, 兆润财富中心, 凤凰文化广场…). OSM has a height for only a few
// dozen of the 3,600; the others get one from their kind and footprint (see `estimate`), steady from
// run to run. The Gate and IFS are left out: skyline.ts draws them itself.
//
//   node scripts/fetch-skyline.mjs [--force]   -> public/data/skyline.json (committed)
//   The Overpass answer is kept in data/raw/sip-buildings.osm.json; --force fetches it again.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = ROOT + 'data/raw/sip-buildings.osm.json';
const OUT = ROOT + 'public/data/skyline.json';
const BBOX = [31.288, 120.646, 31.342, 120.748];
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
/**
 * Heights OSM lacks, from the Chinese Wikipedia list of Suzhou's skyscrapers (苏州摩天大楼列表, 2026-10)
 * and the English one: 尼盛广场 188 m, 宏海大厦 151 m, 东吴证券大厦 (CSSD Plaza) 222 m. The 尼盛 tower
 * shows to the right of the Gate down 干将东路, higher than its top (全景 2021, ISSUES B73).
 */
const NAMED = { 尼盛万丽酒店: 188, 宏海国际A座: 151, 东吴证券大厦: 222 };
/** Drawn by skyline.ts itself: the Gate to the East's outline and three parts, Suzhou IFS. */
const OWN = new Set([933819302, 933819303, 933819304, 933819305, 477238586]);

// The map's projection (scripts/build-world.mjs), full size: skyline.ts moves the whole district as one.
const lat0 = 31.3115, lon0 = 120.6205, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const project = (lat, lon) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];

if (!existsSync(RAW) || process.argv.includes('--force')) {
  const query = `[out:json][timeout:180][bbox:${BBOX.join(',')}];(way["building"];way["building:part"]["height"];relation["building"]["type"="multipolygon"];);out geom tags;`;
  let ok = false;
  for (const url of ENDPOINTS) {
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      console.log(`[skyline] ${url} …`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'suzhou-gta/0.1 (hobby browser game prototype)', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
      }).catch((e) => ({ ok: false, status: e.message }));
      const text = res.ok ? await res.text() : '';
      if (text.startsWith('{')) {
        mkdirSync(ROOT + 'data/raw', { recursive: true });
        writeFileSync(RAW, text);
        ok = true;
      } else {
        console.log(`[skyline]   ${res.status ?? 'not JSON'}, again in 20 s`);
        await new Promise((r) => setTimeout(r, 20000));
      }
    }
    if (ok) break;
  }
  if (!ok) throw new Error('Overpass 没有回应');
}
const raw = JSON.parse(readFileSync(RAW, 'utf8'));

/** 0..1 from an OSM id, so an estimated height stays the same from run to run. */
const hash = (id, salt = 0) => {
  let a = (id * 2654435761 + salt * 40503) >>> 0;
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
};

/** The smallest rectangle round a ring: [length, depth] in metres. */
function rect(ring) {
  let best = [Infinity, 0, 0];
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = Math.atan2(ring[i + 1][1] - ring[i][1], ring[i + 1][0] - ring[i][0]);
    const c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of ring) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    if ((u1 - u0) * (v1 - v0) < best[0]) best = [(u1 - u0) * (v1 - v0), Math.max(u1 - u0, v1 - v0), Math.min(u1 - u0, v1 - v0)];
  }
  return [best[1], best[2]];
}

const area = (ring) => {
  let a = 0;
  for (let i = 0; i + 1 < ring.length; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2;
};

/** Drops points within `tol` m of the line through their neighbours (Douglas–Peucker on the open ring). */
function simplify(ring, tol) {
  const pts = ring.slice(0, -1);
  if (pts.length <= 4) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1, k = -1;
    for (let m = i + 1; m < j; m++) {
      const d = Math.abs((bx - ax) * (ay - pts[m][1]) - (ax - pts[m][0]) * (by - ay)) / L;
      if (d > far) { far = d; k = m; }
    }
    if (far > tol) { keep[k] = true; stack.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// The two business districts, where a tall plain `building=yes` is an office tower.
const CBD = [[31.311, 120.66, 31.326, 120.682], [31.316, 120.698, 31.333, 120.722]];
const inCbd = (lat, lon) => CBD.some(([s, w, n, e]) => lat > s && lat < n && lon > w && lon < e);

/** Kinds of facade (skyline.ts): glass offices, stone offices, flats, podiums and sheds. */
const GLASS = 0, STONE = 1, FLATS = 2, LOW = 3;

/**
 * Height (m) and kind of a building OSM has no height for, from its tag and footprint, checked
 * against the satellite (Esri, shadows) and 全景: east of 相门 up to 星海街 the estates are 6-storey
 * slabs; elsewhere blocks under 15 m deep are too, blocks 15–19 m deep are 11–18 storeys and deeper ones the Park's 18–33 storey
 * towers. The 湖西 and 湖东 CBDs' compact blocks are office towers of 60–160 m (one in four in
 * stone); south of 苏州大道 the plain buildings are factory sheds.
 */
function estimate(id, tag, lat, lon, x, A, len, dep) {
  const r = hash(id), r2 = hash(id, 1);
  const homes = tag === 'apartments' || tag === 'residential';
  if (tag === 'house' || tag === 'detached' || tag === 'garage' || tag === 'kindergarten' || A < 180) return [10, LOW];
  if (tag === 'school' || tag === 'hospital' || tag === 'retail' || tag === 'roof' || tag === 'service' || tag === 'train_station') return [tag === 'hospital' ? 40 : 18, LOW];
  if (homes) {
    // Between the moat and 星海街 the estates are 1980s–90s 6-storey slabs, joined into deep blocks
    // in places (全景 at 相门 east, 2017; down 干将东路 nothing tall stands before the CBD).
    if (x < 4300) return [[16, 19, 19, 19, 22][Math.floor(r * 5)], FLATS];
    if (dep < 15) return [[16, 19, 19, 19, 22][Math.floor(r * 5)], FLATS];
    if (dep < 19) return [[11, 12, 15, 18][Math.floor(r * 4)] * 3 + 3, FLATS];
    return [[18, 24, 26, 28, 30, 33][Math.floor(r * 6)] * 3 + 3, FLATS];
  }
  if (inCbd(lat, lon)) {
    if (A > 4500 || len / dep > 3.2) return [18 + r * 14, LOW];
    if (A < 450) return [14, LOW];
    return [60 + r * 100, r2 < 0.25 ? STONE : GLASS];
  }
  // Outside the districts a plain building is a shed, a shop or a school, now and then a tower of flats.
  if (x >= 4300 && dep >= 19 && A > 350 && A < 1500 && len / dep < 2.2 && r2 < 0.3) return [[18, 24, 30][Math.floor(r * 3)] * 3 + 3, FLATS];
  return [A > 2500 ? 14 : 16, LOW];
}

const out = [];
let tagged = 0, ifsRing = [];
const known = [], guessed = [];
for (const e of raw.elements) {
  // Suzhou IFS keeps its footprint, for skyline.ts to taper.
  if (e.id === 477238586) ifsRing = simplify(e.geometry.map((p) => project(p.lat, p.lon)), 0.5).flatMap(([x, y]) => [Math.round(x * 2) / 2, Math.round(y * 2) / 2]);
  if (OWN.has(e.id)) continue;
  const t = e.tags ?? {};
  const rings = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
  for (const g of rings) {
    if (!g || g.length < 4) continue;
    const lat = g.reduce((s, p) => s + p.lat, 0) / g.length, lon = g.reduce((s, p) => s + p.lon, 0) / g.length;
    let ring = g.map((p) => project(p.lat, p.lon));
    if (Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) > 0.1) ring.push(ring[0]);
    const A = Math.abs(area(ring));
    if (A < 60) continue;
    const [len, dep] = rect(ring);
    const tag = t.building && t.building !== 'no' ? t.building : 'part';
    let h = parseFloat(t.height) || NAMED[t.name] || 0, kind;
    if (h > 0) {
      tagged++;
      kind = /^(apartments|residential)$/.test(tag) ? FLATS : h > 60 ? GLASS : LOW;
    } else if (+t['building:levels'] > 0) {
      tagged++;
      h = +t['building:levels'] * 3.3 + 2;
      kind = /^(apartments|residential)$/.test(tag) ? FLATS : h > 60 ? GLASS : LOW;
    } else {
      if (tag === 'part') continue;
      [h, kind] = estimate(e.id, tag, lat, lon, project(lat, lon)[0], A, len, dep);
    }
    // Too low to show over the haze from the old town.
    if (h < 15) continue;
    const pts = simplify(ring, 0.8);
    if (area([...pts, pts[0]]) < 0) pts.reverse(); // counter-clockwise
    const min = parseFloat(t.min_height) || 0;
    const flat = [kind, Math.round(h * 2) / 2, Math.round(min), e.id % 997];
    for (const [x, y] of pts) flat.push(Math.round(x * 2) / 2, Math.round(y * 2) / 2);
    out.push(flat);
    const [cx, cy] = project(lat, lon);
    (h === parseFloat(t.height) || NAMED[t.name] ? known : guessed).push({ flat, cx, cy, h });
  }
}
// A guessed office tower right beside a known one is its podium or annex: the 尼盛, 宏海 and 苏州中心
// blocks are one tower on a low base.
for (const g of guessed) {
  if (g.flat[0] !== GLASS && g.flat[0] !== STONE) continue;
  if (known.some((k) => k.h >= 100 && Math.hypot(k.cx - g.cx, k.cy - g.cy) < 75)) {
    g.flat[0] = LOW;
    g.flat[1] = 24 + (g.flat[3] % 10);
  }
}
const [gx, gy] = project(31.31889, 120.67472), [ix, iy] = project(31.3241, 120.7128);
writeFileSync(OUT, JSON.stringify({
  attribution: '© OpenStreetMap contributors (ODbL)',
  note: 'Real local metres (x east, y north) from 31.3115N 120.6205E, as scripts/build-world.mjs. Each building: kind (0 glass office, 1 stone office, 2 flats, 3 low), height, min height, seed, ring x,y…',
  gate: [Math.round(gx * 10) / 10, Math.round(gy * 10) / 10],
  ifs: [Math.round(ix * 10) / 10, Math.round(iy * 10) / 10],
  ifsRing,
  b: out,
}));
const kinds = [0, 0, 0, 0];
for (const b of out) kinds[b[0]]++;
console.log(`[skyline] ${out.length} buildings (${tagged} with OSM heights; glass ${kinds[0]}, stone ${kinds[1]}, flats ${kinds[2]}, low ${kinds[3]}) -> ${OUT}`);
