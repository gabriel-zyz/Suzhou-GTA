// The footprints of the lakeside towers modelled in Blender (东方之门, 苏州中心 and the towers round them; ISSUES B260),
// out of the Park's raw OpenStreetMap data (data/raw/sip-buildings.osm.json, scripts/fetch-skyline.mjs), into
// scripts/blender/sip_footprints.json: the Park's own metres (x east, y north from the map's origin, full size), so the
// Blender script (scripts/blender/sip_towers.py) builds each where it stands and skyline.ts moves them with the Park.
//   node scripts/sip-landmark-footprints.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const lat0 = 31.3115, lon0 = 120.6205, phi = (lat0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const project = (lat, lon) => [(lon - lon0) * M_LON, (lat - lat0) * M_LAT];

/** key: OSM way ids (the first is the building's own; any others are drawn as part of it). */
export const TOWERS = {
  gate: [933819302, 933819303, 933819304, 933819305],
  szc1: [462717390],
  szc2: [462717391],
  szc3: [462717389],
  szc4: [462717385],
  szc5: [462717384],
  szc6: [462717392],
  szc7: [462717393],
  szcMall: [480395603],
  szcWing: [540697972],
  szcSouth: [462717383],
  szcNorth: [462717386],
  global188a: [462717396],
  global188b: [462717395],
  global188mall: [462717398],
  zhaorunA: [462717409],
  zhaorunB: [462717408],
  phoenixE: [461664711],
  phoenixW: [461664710],
  dongwu: [461664717],
  nisheng: [462717419],
  honghaiA: [474785203],
  jiaotong: [462717429],
};

const raw = JSON.parse(readFileSync(`${ROOT}data/raw/sip-buildings.osm.json`, 'utf8'));
const byId = new Map(raw.elements.map((e) => [e.id, e]));
const out = {};
for (const [key, ids] of Object.entries(TOWERS)) {
  out[key] = ids.map((id) => {
    const e = byId.get(id);
    if (!e) throw new Error(`${key}: way ${id} not in the raw data`);
    const g = e.geometry ?? [];
    const ring = g.map((p) => project(p.lat, p.lon).map((v) => Math.round(v * 100) / 100));
    if (ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
    const t = e.tags ?? {};
    return { id, name: t.name ?? '', h: parseFloat(t.height) || 0, minH: parseFloat(t.min_height) || 0, ring };
  });
}
writeFileSync(`${ROOT}scripts/blender/sip_footprints.json`, JSON.stringify(out, null, 1));
console.log(`scripts/blender/sip_footprints.json: ${Object.keys(out).length} buildings`);
