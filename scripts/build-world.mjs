// Converts the raw Overpass extract into the compact world file the game
// loads. Coordinates are projected to local meters around the region centre:
// x = east, y = north (the client maps y to -z).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { REGION, RAW_PATH, OUT_PATH, CMAB_PATH } from './region.mjs';
import {
  BoxGrid, boxed, centroid, cleanRing, closestOnSegment, distToSegment, flat, hash01, num, orient, orientedBox, pointInRing, r1, signedArea,
} from './lib/geometry.mjs';
import { FRONT, STYLE, buildStreetscape } from './lib/streetscape.mjs';
import { integrateCmab } from './lib/cmab.mjs';
import { separateCarriageways } from './lib/carriageways.mjs';
import { readUnnamed, UNNAMED_FILE, UNNAMED_RE } from './lib/frontageTable.mjs';
import { buildLock, writeAtomic } from './lib/buildStamp.mjs';

// One generation at a time: build-mini takes the same lock, and its checks refuse a map of another core (T45).
buildLock(process.cwd(), 'build-world');

const raw = JSON.parse(readFileSync(RAW_PATH, 'utf8'));
const { south, west, north, east } = REGION.bbox;
const lat0 = (south + north) / 2;
const lon0 = (west + east) / 2;
const phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const project = ({ lat, lon }) => [r1((lon - lon0) * M_LON), r1((lat - lat0) * M_LAT)];

// Suzhou's old town has a 24 m height limit, which also bounds our guesses
// for buildings without height data (~99% of them).
const OLD_TOWN_HEIGHT_CAP = 24;
const LEVEL_HEIGHT = 3.2;

// Roof codes for the `g` descriptor.
const ROOF = { GABLE: 0, HIP: 1 };
// Road class codes shared with src/world/types.ts: [class, default width m].
const ROADS = {
  trunk: [0, 16], trunk_link: [0, 7], primary: [0, 14], primary_link: [0, 7],
  secondary: [1, 11], secondary_link: [1, 6], tertiary: [1, 8], tertiary_link: [1, 6],
  unclassified: [2, 6], residential: [2, 6], living_street: [2, 5], service: [2, 4],
  pedestrian: [3, 7],
  footway: [4, 2.5], path: [4, 2], cycleway: [4, 2.5], steps: [4, 2.5], corridor: [4, 2],
};
const WATERWAY_WIDTH = { river: 20, canal: 8, stream: 3, ditch: 1.5, drain: 1.5 };

// Joins multipolygon member ways into closed rings.
function assembleRings(members, role) {
  const segs = members
    .filter((m) => m.type === 'way' && m.role === role && m.geometry)
    .map((m) => m.geometry.map(project));
  const key = (p) => `${p[0]},${p[1]}`;
  const rings = [];
  while (segs.length) {
    let ring = segs.pop().slice();
    for (let guard = 0; key(ring[0]) !== key(ring[ring.length - 1]) && guard < 10000; guard++) {
      const end = key(ring[ring.length - 1]);
      const i = segs.findIndex((s) => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (i < 0) break;
      let s = segs.splice(i, 1)[0];
      if (key(s[0]) !== end) s = s.slice().reverse();
      ring = ring.concat(s.slice(1));
    }
    const cleaned = key(ring[0]) === key(ring[ring.length - 1]) ? cleanRing(ring) : null;
    if (cleaned) rings.push(cleaned);
  }
  return rings;
}

// Returns [{ outer, holes }] for a closed way or multipolygon relation.
function polygonsOf(el) {
  if (el.type === 'way') {
    if (!el.geometry || el.geometry.length < 4) return [];
    const g = el.geometry;
    if (g[0].lat !== g[g.length - 1].lat || g[0].lon !== g[g.length - 1].lon) return [];
    const ring = cleanRing(g.map(project));
    return ring ? [{ outer: orient(ring, true), holes: [] }] : [];
  }
  if (el.type === 'relation' && el.members) {
    const polys = assembleRings(el.members, 'outer').map((r) => ({ outer: orient(r, true), holes: [] }));
    for (const inner of assembleRings(el.members, 'inner')) {
      const host = polys.find((p) => pointInRing(inner[0], p.outer));
      if (host) host.holes.push(orient(inner, false));
    }
    return polys;
  }
  return [];
}

// ---------- names ----------

const names = [];
const nameIndex = new Map();
/**
 * Streets OSM has without a name, or under another name, that Baidu's panoramas name (扫街现实表要按名找街; 百度路名纠正,
 * over OSM's name): way id → name. Their names are
 * numbered last (LATE_NAMES), after every other name, so that naming one leaves the others' numbers be: the
 * streetscape rolls a street's shops and signs by its number, and 诗巷 put in among them had changed the shops all over
 * town (T44). 宜多宾巷 (B146) was numbered in its place before that and stays there (EARLY_NAMED).
 */
const EARLY_NAMED = new Set([442518552]);
const OSM_NAMES = {
  525823907: '庆元坊', // D5 段 OSM 无名，全景和 D6 庆元坊相接（D5 扫街，T44）
  525823875: '泗通桥弄', // 百度路名「泗通桥弄」（D5 四个全景点，T44）
  442518552: '宜多宾巷', // 人民路以西，百度路名「宜多宾巷」（D6 扫街，B146）
  862940967: '诗巷', // 宫巷以东、第一天门到富仁坊巷的 service，百度路名「诗巷」（E5 三个全景点，T44）
  462717288: '赛银巷', // 东花桥巷到白塔东路，百度路名「赛银巷」（E3、E4 全景点，T44）
  407520124: '牛角浜', // 旧学前到观成巷，百度路名「牛角浜」（E4 全景点，T44）
  987270708: '濂溪坊', // 干将东路以北，百度路名「濂溪坊」（F5、F6 全景点，T44）
  525823871: '观巷', // 干将东路 (320,-186) 往北到莲目巷口 (290,-96)，百度路名「观巷」（E6 五个全景点，2019-04，T44）；和 E5 y 86 往北的 OSM 观巷同名两段，名字共用一个号
  448092294: '公管弄', // (-107,1561)→(-40,1392) 的 residential，百度路名「公管弄」（D3 公管弄-1巷 全景点，T44）
  // 百度路名纠正（盖过 OSM 自己的名字）：
  454323080: '河沿下塘', // (-631,132)→(-685,820) 贯穿 C5、C4，OSM 叫王天井巷，百度路名「河沿下塘」（王天井巷东边那条，B146）
};
/**
 * Lanes OSM has without a name and Baidu doesn't name either, that the sweep keeps tables for (T44): way id → 无名3.
 * The way gets `sk`, the key its tables find it by; its name stays none (the game would show it on the signs).
 */
const UNNAMED = readUnnamed('.');
for (const e of UNNAMED.errors) console.log(`[build] ${e}`);
/**
 * Lanes OSM hasn't got at all that the panoramas show (T44): data/extra-ways.json, measured off the satellite picture
 * (scripts/sat-view.mjs). { ways: [{ name or 无名, highway, width, p: [[x, y], ...] real-map metres, 据 }] }.
 */
const EXTRA_PATH = 'data/extra-ways.json';
/** Roads named after all else is numbered (OSM_NAMES): road → name. */
const LATE_NAMES = new Map();
const EXTRA = existsSync(EXTRA_PATH) ? JSON.parse(readFileSync(EXTRA_PATH, 'utf8')).ways ?? [] : [];
function nameId(name) {
  if (!name) return -1;
  if (!nameIndex.has(name)) { nameIndex.set(name, names.length); names.push(name); }
  return nameIndex.get(name);
}

// ---------- buildings ----------

function isPagoda(t) {
  if (t['tower:construction'] === 'lattice' || t['tower:type'] === 'communication') return false;
  return t.building === 'pagoda' || t['tower:type'] === 'pagoda' || /塔(（.*）)?$/.test(t.name ?? '');
}

function buildingStyle(t) {
  if (isPagoda(t)) return STYLE.PAGODA;
  if (['temple', 'religious', 'mosque', 'pavilion'].includes(t.building) || t.historic === 'building') return STYLE.TEMPLE;
  return null; // decided by height below
}

function guessLevels(t, area, box, rand) {
  switch (t.building) {
    case 'house': case 'terrace': case 'detached': return 2;
    case 'apartments': case 'residential': return rand < 0.5 ? 5 : 6;
    case 'commercial': case 'retail': case 'office': case 'hotel': return 3 + Math.floor(rand * 3);
    case 'university': case 'school': case 'college': return 3 + Math.floor(rand * 3);
    case 'train_station': return 4;
  }
  const elongated = box.hl / Math.max(box.hw, 1) > 2.3;
  if (area < 60) return 1;
  if (area < 200) return rand < 0.7 ? 2 : 1;
  if (area < 500) return rand < 0.6 ? 2 : 3;
  // Long slabs are typically the 1980s-90s 5-6 storey residential blocks.
  if (area < 1500) return elongated ? (rand < 0.5 ? 5 : 6) : 3 + Math.floor(rand * 2);
  return 4 + Math.floor(rand * 3);
}

const buildings = [];
const skipped = { roof: 0, lattice: 0, tiny: 0 };
for (const el of raw.elements) {
  const t = el.tags ?? {};
  if (!t.building || t.building === 'no') continue;
  if (t.building === 'roof') { skipped.roof++; continue; }
  if (t['tower:construction'] === 'lattice') { skipped.lattice++; continue; }
  for (const { outer, holes } of polygonsOf(el)) {
    const area = Math.abs(signedArea(outer)) - holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
    if (area < 8) { skipped.tiny++; continue; }
    const box = orientedBox(outer);
    const rand = hash01(el.id);
    const tagHeight = num(t.height);
    const tagLevels = num(t['building:levels']);
    let style = buildingStyle(t);

    let height;
    if (style === STYLE.PAGODA) {
      height = tagHeight ?? (area > 80 ? 45 : 12);
    } else if (style === STYLE.TEMPLE) {
      height = tagHeight ?? (tagLevels ? tagLevels * 4.5 : t.building === 'pavilion' ? 4 : 9);
    } else {
      const levels = tagLevels ?? guessLevels(t, area, box, rand);
      height = tagHeight ?? Math.min(levels * LEVEL_HEIGHT + 0.4, OLD_TOWN_HEIGHT_CAP);
      style = height > 3.5 * LEVEL_HEIGHT ? STYLE.MODERN : STYLE.TRADITIONAL;
      if (style === STYLE.MODERN && ['commercial', 'retail', 'hotel', 'office'].includes(t.building)) style = STYLE.COMMERCIAL;
    }

    const b = {
      id: el.id, ring: outer, holes, h: r1(height), style, name: t.name,
      area, obbInfo: box, center: [box.cx, box.cy], explicitHeight: tagHeight != null || tagLevels != null,
    };
    if (style === STYLE.PAGODA) b.pg = [r1(box.cx), r1(box.cy), r1(Math.sqrt(area / Math.PI)), tagLevels ?? (height > 50 ? 9 : 7)];
    buildings.push(b);
  }
}

// ---------- roads ----------

const roads = [];
const plazas = [];
for (const el of raw.elements) {
  const t = el.tags ?? {};
  if (el.type !== 'way' || !t.highway || !el.geometry) continue;
  const cls = ROADS[t.highway];
  if (!cls) continue;
  // A passage through a building is a street at grade: under 金门 and 阊门 the gateways (ISSUES R41).
  if (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') continue;
  if (num(t.layer) < 0 || t.indoor === 'yes') continue;
  if (t.area === 'yes') {
    for (const { outer, holes } of polygonsOf(el)) plazas.push({ ring: outer, holes });
    continue;
  }
  const [k, defaultWidth] = cls;
  let w = num(t.width) ?? (num(t.lanes) && k <= 2 ? num(t.lanes) * 3.3 : defaultWidth);
  if (t.oneway === 'yes' && k <= 1 && !num(t.width) && !num(t.lanes)) w *= 0.6;
  const pts = [];
  for (const p of el.geometry.map(project)) {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  if (pts.length < 2) continue;
  // (OSM_NAMES over OSM's own name: a 百度路名纠正 too, 河沿下塘 that OSM calls 王天井巷, C4/C5.)
  const late = OSM_NAMES[el.id] && !EARLY_NAMED.has(el.id) ? OSM_NAMES[el.id] : undefined;
  const road = { k, w: r1(w), p: flat(pts), n: late ? -1 : nameId(OSM_NAMES[el.id] ?? t.name) };
  if (late) LATE_NAMES.set(road, late);
  // (An unnamed way keeps its OSM id, for the sweep to tell which lane a panorama point is on, T44; build-mini drops it.)
  if (road.n < 0 && !late) {
    road.i = el.id;
    if (UNNAMED.byWay.has(el.id)) road.sk = UNNAMED.byWay.get(el.id);
  } else if (UNNAMED.byWay.has(el.id)) console.log(`[build] ${UNNAMED_FILE}：way ${el.id} 有名字「${names[road.n]}」，不该登记成 ${UNNAMED.byWay.get(el.id)}`);
  if (t.bridge && t.bridge !== 'no') road.b = 1;
  // One-way traffic along (1) or against (-1) the way's point order; roundabouts are implied one-way.
  if (['yes', 'true', '1'].includes(t.oneway) || ((t.junction === 'roundabout' || t.junction === 'circular') && t.oneway !== 'no')) road.o = 1;
  else if (t.oneway === '-1' || t.oneway === 'reverse') road.o = -1;
  roads.push(road);
}
for (const [id, sk] of UNNAMED.byWay) if (!roads.some((r) => r.i === id)) console.log(`[build] ${UNNAMED_FILE}：${sk} 的 way ${id} 不在 OSM 的路里`);
// Divided roads whose two carriageways overlap at their mapped widths are pushed apart.
console.log(`[build] carriageways separated ${JSON.stringify(separateCarriageways(roads))}`);

// ---------- water & green ----------

const waterPolys = [];
const waterLines = [];
const green = [];
for (const el of raw.elements) {
  const t = el.tags ?? {};
  if (t.natural === 'water' || t.waterway === 'riverbank') {
    for (const { outer, holes } of polygonsOf(el)) waterPolys.push({ ring: outer, holes });
  } else if (el.type === 'way' && t.waterway && WATERWAY_WIDTH[t.waterway] && el.geometry) {
    if (t.tunnel && t.tunnel !== 'no') continue;
    const w = num(t.width) ?? WATERWAY_WIDTH[t.waterway];
    waterLines.push({ w: r1(w), p: flat(el.geometry.map(project)), n: nameId(t.name) });
  } else if (t.leisure === 'park' || t.leisure === 'garden' || ['grass', 'forest', 'recreation_ground', 'village_green'].includes(t.landuse)) {
    for (const { outer, holes } of polygonsOf(el)) green.push({ ring: outer, holes, k: t.leisure === 'garden' ? 1 : 0, n: t.name ? nameId(t.name) : undefined });
  }
}

// ---------- CMAB: real rooftops where OSM has none ----------

let cmabStats = null;
let cmabHouses = [];
if (existsSync(CMAB_PATH)) {
  const cmab = JSON.parse(readFileSync(CMAB_PATH, 'utf8'));
  const result = integrateCmab(cmab, {
    projectLonLat: ([lon, lat]) => project({ lat, lon }),
    buildings,
    roads,
  });
  buildings.push(...result.modern);
  cmabHouses = result.houses;
  cmabStats = result.stats;
}

// Pitched roofs for low, roughly rectangular footprints: the white-wall,
// dark-tile look that makes the old town read as Suzhou. Decided after CMAB
// has corrected styles.
for (const b of buildings) {
  if ((b.style !== STYLE.TRADITIONAL && b.style !== STYLE.TEMPLE) || b.holes.length || !b.obbInfo) continue;
  const box = b.obbInfo;
  const fill = b.area / box.area;
  const small = box.area < (b.style === STYLE.TEMPLE ? 3000 : 900);
  if (fill > 0.78 && small && box.hw > 1.5) {
    const kind = b.style === STYLE.TEMPLE ? ROOF.HIP : ROOF.GABLE;
    b.g = [r1(box.cx), r1(box.cy), Math.round(box.ang * 1000) / 1000, r1(box.hl), r1(box.hw), kind];
  }
}

// ---------- procedural infill (fallback without CMAB) ----------
// OSM is missing most of the old town's small houses, leaving whole blocks
// empty. Fill open land that isn't road, water, green, a sports ground,
// parking or a campus with small traditional houses facing the nearest street.

const INFILL = { spacing: 13, jitter: 1.2, setback: 2.2, buildingGap: 1.2, maxRoadDist: 80 };

// Areas where no house may stand, with the clearance to keep from their edges.
const blockers = new BoxGrid(50);
function addBlocker(ring, clearance) {
  const b = boxed(ring, { clearance });
  blockers.add(b.minX - clearance, b.minY - clearance, b.maxX + clearance, b.maxY + clearance, b);
}
for (const b of buildings) addBlocker(b.ring, INFILL.buildingGap);
for (const w of waterPolys) addBlocker(w.ring, 1.5);
for (const g of green) addBlocker(g.ring, 1);
for (const p of plazas) addBlocker(p.ring, 1);
let exclusionCount = 0;
for (const el of raw.elements) {
  const t = el.tags ?? {};
  const excluded =
    ['school', 'university', 'college', 'kindergarten', 'hospital', 'parking'].includes(t.amenity) ||
    ['pitch', 'stadium', 'sports_centre', 'track', 'playground'].includes(t.leisure) ||
    ['construction', 'brownfield', 'railway'].includes(t.landuse);
  if (!excluded || t.building) continue;
  for (const { outer } of polygonsOf(el)) { addBlocker(outer, 1); exclusionCount++; }
}

// Linear features (roads, canals) as segments with their half width + setback.
const lines = new BoxGrid(40);
function addLine(flatPts, clearance, isRoad) {
  for (let i = 0; i + 3 < flatPts.length; i += 2) {
    const [ax, ay, bx, by] = flatPts.slice(i, i + 4);
    lines.add(Math.min(ax, bx) - clearance, Math.min(ay, by) - clearance, Math.max(ax, bx) + clearance, Math.max(ay, by) + clearance, { ax, ay, bx, by, clearance, isRoad });
  }
}
for (const r of roads) addLine(r.p, r.w / 2 + (r.k === 4 ? 0.8 : INFILL.setback), r.k !== 4);
for (const w of waterLines) addLine(w.p, w.w / 2 + 1.5, false);

function blocked(x, y) {
  for (const b of blockers.near(x, y, 0)) {
    if (x < b.minX - b.clearance || x > b.maxX + b.clearance || y < b.minY - b.clearance || y > b.maxY + b.clearance) continue;
    if (pointInRing([x, y], b.ring)) return true;
    for (let i = 0, j = b.ring.length - 1; i < b.ring.length; j = i++) {
      if (distToSegment(x, y, b.ring[j][0], b.ring[j][1], b.ring[i][0], b.ring[i][1]) < b.clearance) return true;
    }
  }
  for (const s of lines.near(x, y, 0)) {
    if (distToSegment(x, y, s.ax, s.ay, s.bx, s.by) < s.clearance) return true;
  }
  return false;
}

function nearestRoad(x, y) {
  let best = null, bestD = INFILL.maxRoadDist;
  for (const s of lines.near(x, y, INFILL.maxRoadDist)) {
    if (!s.isRoad) continue;
    const d = distToSegment(x, y, s.ax, s.ay, s.bx, s.by);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

const infillHouses = [];
if (!cmabStats) {
  const { spacing, jitter } = INFILL;
  const [bx0, by0] = project({ lat: south, lon: west });
  const [bx1, by1] = project({ lat: north, lon: east });
  let seed = 0;
  for (let gx = bx0 + spacing / 2; gx < bx1; gx += spacing) {
    for (let gy = by0 + spacing / 2; gy < by1; gy += spacing) {
      seed++;
      const rA = hash01(seed * 3 + 1), rB = hash01(seed * 3 + 2), rC = hash01(seed * 3 + 3);
      const cx = gx + (rA - 0.5) * 2 * jitter, cy = gy + (rB - 0.5) * 2 * jitter;
      if (blocked(cx, cy)) continue;
      const road = nearestRoad(cx, cy);
      if (!road) continue;
      let ang = Math.atan2(road.by - road.ay, road.bx - road.ax);
      let hl = (7 + rC * 4) / 2, hw = (5.5 + rA * 3) / 2;
      if (hw > hl) { [hl, hw] = [hw, hl]; ang += Math.PI / 2; }
      ang = Math.round(ang * 1000) / 1000;
      hl = r1(hl); hw = r1(hw);
      const c = Math.cos(ang), s = Math.sin(ang);
      const at = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
      // Corner order matches the client's expansion: CCW starting at (-hl, -hw).
      const corners = [at(-hl, -hw), at(hl, -hw), at(hl, hw), at(-hl, hw)];
      const probes = [...corners, at(0, -hw), at(0, hw), at(-hl, 0), at(hl, 0)];
      if (probes.some(([px, py]) => blocked(px, py))) continue;
      const levels = rB < 0.25 ? 1 : rB < 0.85 ? 2 : 3;
      infillHouses.push({
        id: 1e9 + seed, ring: corners, holes: [], h: r1(levels * LEVEL_HEIGHT + 0.4), style: STYLE.TRADITIONAL,
        obb: [r1(cx), r1(cy), ang, hl, hw],
      });
      addBlocker(corners, 0.6);
    }
  }
}

// ---------- streetscape: fronts, shops, signs, trees ----------

const allHouses = [...cmabHouses, ...infillHouses];
const street = buildStreetscape([...buildings, ...allHouses], {
  roads, waterPolys, waterLines, green, rawElements: raw.elements, project,
  // Which shop goes where (lib/shopAssign.mjs) goes by street name and by real places.
  streetName: (r) => (r.n >= 0 ? names[r.n] : null), locate: ([lon, lat]) => project({ lat, lon }),
});

// The lanes OSM hasn't got (EXTRA_PATH, T44), after the streetscape: its shops are rolled one after another, so a
// road put in before them changes the shops and signs all over town. Each end within 4 m of a road joins it: at its vertex within 1.5 m, else
// at a vertex put in where the end meets it, so the network (which joins ways by shared vertices) runs on into the lane.
let extraJoined = 0;
// (Two passes: all the lanes first, then their ends joined, so a lane's end can join a lane listed after it: 无名41's
// north end 1.5 m from 无名42 had stayed loose, 汽车不连通.)
const extraRoads = [];
for (const e of EXTRA) {
  const cls = ROADS[e.highway];
  if (!cls || !(e.p?.length >= 2) || (!e.name && !UNNAMED_RE.test(e['无名'] ?? ''))) { console.log(`[build] ${EXTRA_PATH}：读不了 ${JSON.stringify(e).slice(0, 80)}`); continue; }
  const road = { k: cls[0], w: r1(e.width ?? cls[1]), p: flat(e.p.map(([x, y]) => [r1(x), r1(y)])), n: -1, ex: 1 };
  if (e.name) LATE_NAMES.set(road, e.name);
  else road.sk = e['无名'];
  roads.push(road);
  extraRoads.push(road);
}
for (const road of extraRoads) {
  for (const end of [0, road.p.length - 2]) {
    const [x, y] = [road.p[end], road.p[end + 1]];
    let best = null;
    for (const r of roads) {
      if (r === road) continue;
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const [px, py, d] = closestOnSegment(x, y, ...r.p.slice(j, j + 4));
        if (d < 4 && (!best || d < best.d)) best = { r, j, px: r1(px), py: r1(py), d };
      }
    }
    if (!best) continue;
    const { r, j } = best, v = [[r.p[j], r.p[j + 1]], [r.p[j + 2], r.p[j + 3]]].find(([vx, vy]) => Math.hypot(vx - best.px, vy - best.py) < 1.5);
    let to = v;
    // (exv: the vertices put in, which build-mini leaves out of its warp, as it does the lane, ex.)
    if (!to) { r.p.splice(j + 2, 0, best.px, best.py); if (!r.ex) (r.exv ??= []).push(best.px, best.py); to = [best.px, best.py]; }
    road.p[end] = to[0]; road.p[end + 1] = to[1];
    extraJoined++;
  }
}
if (EXTRA.length) console.log(`[build] ${EXTRA_PATH}: ${EXTRA.length} lanes OSM hasn't got, ${extraJoined} ends joined to roads`);

// ---------- points of interest ----------

const pois = [];
const seenPoi = new Set();
for (const el of raw.elements) {
  const t = el.tags ?? {};
  if (!t.name || !(t.tourism === 'attraction' || t.tourism === 'museum' || t.tourism === 'viewpoint' || t.historic)) continue;
  if (seenPoi.has(t.name)) continue;
  let at;
  if (el.type === 'node') at = project(el);
  else if (el.geometry) at = centroid(el.geometry.map(project));
  if (!at) continue;
  seenPoi.add(t.name);
  pois.push({ n: nameId(t.name), x: at[0], y: at[1], k: t.tourism ?? t.historic });
}

// ---------- spawn ----------

let spawn = { x: 0, y: 0, heading: 0 };
const spawnRoad = roads.find((r) => names[r.n] === REGION.spawnStreet);
if (spawnRoad) {
  const n = spawnRoad.p.length / 2;
  const i = Math.floor(n / 2) - 1;
  const [ax, ay, bx, by] = spawnRoad.p.slice(i * 2, i * 2 + 4);
  spawn = { x: r1((ax + bx) / 2), y: r1((ay + by) / 2), heading: Math.round(Math.atan2(by - ay, bx - ax) * 1000) / 1000 };
}

// ---------- serialise ----------

const polyOut = ({ ring, holes }, extra = {}) => {
  const o = { p: flat(ring), ...extra };
  if (holes?.length) o.hl = holes.map(flat);
  return o;
};

const buildingsOut = buildings.map((b) => {
  const o = polyOut(b, { h: b.h, s: b.style });
  if (b.name) o.n = nameId(b.name);
  if (b.g) o.g = b.g;
  if (b.pg) o.pg = b.pg;
  // Street-facing walls as [edgeIndex, frontCode] pairs.
  const fr = [];
  b.fronts?.forEach((f, i) => { if (f !== FRONT.NONE) fr.push(i, f); });
  if (fr.length) o.fr = fr;
  return o;
});

// [cx, cy, angle, halfLength, halfWidth, height, fronts] per house; fronts packs
// a 2-bit front code per edge (edge e in bits 2e..2e+1).
const infill = [];
for (const b of allHouses) {
  let bits = 0;
  b.fronts.forEach((f, i) => { bits |= f << (i * 2); });
  infill.push(...b.obb, b.h, bits);
}

const [minX, minY] = project({ lat: south, lon: west });
const [maxX, maxY] = project({ lat: north, lon: east });
// (The names OSM hasn't got, last: OSM_NAMES.)
for (const [road, name] of LATE_NAMES) road.n = nameId(name);
const world = {
  meta: {
    region: REGION.key,
    name: REGION.name,
    origin: { lat: lat0, lon: lon0 },
    bbox: REGION.bbox,
    retrievedAt: raw.suzhou?.retrievedAt ?? null,
    osmBase: raw.osm3s?.timestamp_osm_base ?? null,
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
    buildingsAttribution: cmabStats ? 'Buildings: CMAB (Zhang et al. 2025), CC BY 4.0' : null,
    buildingsAttributionUrl: cmabStats ? 'https://doi.org/10.6084/m9.figshare.27992417' : null,
  },
  bounds: { minX, minY, maxX, maxY },
  spawn,
  names,
  buildings: buildingsOut,
  infill,
  roads,
  plazas: plazas.map((p) => polyOut(p)),
  water: { polys: waterPolys.map((w) => polyOut(w)), lines: waterLines },
  green: green.map((g) => polyOut(g, g.n !== undefined ? { k: g.k, n: g.n } : { k: g.k })),
  pois,
  signs: street.signs,
  signTexts: street.signTexts,
  signLooks: street.signLooks,
  trees: street.trees,
  lamps: street.lamps,
  vehicles: street.vehicles,
};

mkdirSync(dirname(OUT_PATH), { recursive: true });
const json = JSON.stringify(world);
writeAtomic(OUT_PATH, json);

const byStyle = buildings.reduce((m, b) => ((m[b.style] = (m[b.style] ?? 0) + 1), m), {});
byStyle.houseRows = allHouses.length;
console.log(`[build] bounds ${Math.round(maxX - minX)} x ${Math.round(maxY - minY)} m`);
console.log(`[build] OSM buildings ${buildings.length} (style counts ${JSON.stringify(byStyle)}, pitched roofs ${buildings.filter((b) => b.g).length}, pagodas ${buildings.filter((b) => b.pg).length}); skipped ${JSON.stringify(skipped)}`);
console.log(cmabStats ? `[build] CMAB ${JSON.stringify(cmabStats)}` : `[build] no CMAB file; procedural infill houses ${infillHouses.length} (exclusion areas ${exclusionCount})`);
console.log(`[build] streetscape ${JSON.stringify(street.stats)}`);
console.log(`[build] roads ${roads.length}, plazas ${plazas.length}, water polys ${waterPolys.length}, water lines ${waterLines.length}, green ${green.length}, pois ${pois.length}, names ${names.length}, sign texts ${street.signTexts.length}`);
console.log(`[build] spawn ${JSON.stringify(spawn)} on ${spawnRoad ? REGION.spawnStreet : 'origin (spawn street not found)'}`);
console.log(`[build] wrote ${OUT_PATH} (${(json.length / 1024).toFixed(0)} KB)`);
