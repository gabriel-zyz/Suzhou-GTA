// The ground under the Park's towers (src/world/skyline.ts, ISSUES B260): its main roads and its water (金鸡湖 and the
// rivers and ponds round it), from OpenStreetMap, over the same box as the towers (scripts/fetch-skyline.mjs). Till
// 12-16 the Park stood on a bare grey plain: no road, no lake, nothing lit between the towers at night.
//
//   node scripts/fetch-skyline-ground.mjs [--force]   -> public/data/skyline-ground.json (committed)
//   The Overpass answer is kept in data/raw/sip-ground.osm.json; --force fetches it again.
//   Output in the map's full-size metres from its origin, as skyline.json's towers: skyline.ts moves both as one.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const RAW = ROOT + 'data/raw/sip-ground.osm.json';
const OUT = ROOT + 'public/data/skyline-ground.json';
const BBOX = [31.288, 120.646, 31.342, 120.748];
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

// The map's projection (scripts/build-world.mjs), full size; as scripts/fetch-skyline.mjs.
const lat0 = 31.3115, lon0 = 120.6205, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const project = (lat, lon) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];

if (!existsSync(RAW) || process.argv.includes('--force')) {
  const query = `[out:json][timeout:180][bbox:${BBOX.join(',')}];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"];way["natural"="water"];relation["natural"="water"];way["landuse"="reservoir"];);out geom;`;
  let ok = false;
  for (const url of ENDPOINTS) {
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      console.log(`[ground] ${url} …`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'map-client/0.1', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
      }).catch((e) => ({ ok: false, status: e.message }));
      const text = res.ok ? await res.text() : '';
      if (text.startsWith('{')) {
        mkdirSync(ROOT + 'data/raw', { recursive: true });
        writeFileSync(RAW, text);
        ok = true;
      } else {
        console.log(`[ground]   ${res.status ?? 'not JSON'}, again in 20 s`);
        await new Promise((r) => setTimeout(r, 20000));
      }
    }
    if (ok) break;
  }
  if (!ok) throw new Error('Overpass 没有回应');
}
const raw = JSON.parse(readFileSync(RAW, 'utf8'));

/** Carriageway widths (m) by class, as the real ones run (现代大道 and 星港街 about 40 m with their verges). */
const WIDTH = { motorway: 28, trunk: 32, primary: 30, secondary: 22, tertiary: 14 };
const round = (v) => Math.round(v * 10) / 10;
const pts = (geom) => geom.flatMap((g) => project(g.lat, g.lon)).map(round);

const roads = [];
const water = [];
const area = (r) => {
  let a = 0;
  for (let i = 0; i + 3 < r.length; i += 2) a += r[i] * r[i + 3] - r[i + 2] * r[i + 1];
  return Math.abs(a) / 2;
};
for (const e of raw.elements) {
  const t = e.tags ?? {};
  if (e.type === 'way' && t.highway) {
    // (Not the tunnels: 金鸡湖隧道 runs under the lake.)
    if (t.tunnel === 'yes' || Number(t.layer) < 0) continue;
    const cls = t.highway.replace('_link', '');
    const link = t.highway.endsWith('_link');
    // Two carriageways drawn as two ways in OSM (oneway): each half the width.
    const w = link ? 8 : (WIDTH[cls] ?? 10) / (t.oneway === 'yes' ? 2 : 1);
    if (e.geometry?.length > 1) roads.push([w, ...pts(e.geometry)]);
  } else if (e.type === 'way' && e.geometry?.length > 3) {
    const r = pts(e.geometry);
    if (area(r) > 2000) water.push(r);
  } else if (e.type === 'relation') {
    // The outer ways joined end to end into rings (a big lake's shore comes in several pieces).
    const open = (e.members ?? []).filter((m) => m.role === 'outer' && m.geometry?.length > 1).map((m) => m.geometry.map((g) => [g.lat, g.lon]));
    const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
    while (open.length) {
      let ring = open.shift();
      for (let grew = true; grew && !same(ring[0], ring[ring.length - 1]); ) {
        grew = false;
        for (let i = 0; i < open.length; i++) {
          const w = open[i], end = ring[ring.length - 1];
          if (same(w[0], end)) ring = ring.concat(w.slice(1));
          else if (same(w[w.length - 1], end)) ring = ring.concat(w.slice(0, -1).reverse());
          else continue;
          open.splice(i, 1);
          grew = true;
          break;
        }
      }
      const r = ring.flatMap(([la, lo]) => project(la, lo)).map(round);
      if (ring.length > 3 && area(r) > 2000) water.push(r);
    }
  }
}
writeFileSync(OUT, JSON.stringify({ roads, water }));
console.log(`[ground] ${roads.length} roads, ${water.length} water bodies -> ${OUT}`);
