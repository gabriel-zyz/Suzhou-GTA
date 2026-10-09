// Downloads the old town's small public amenities from OpenStreetMap (public toilets, benches, fitness
// stations, waste points, bicycle parking, parcel lockers) into data/amenities.json, which is kept in
// the repo: build-mini.mjs places them from it (ISSUES B64). Pass --force to download again.
import { existsSync, writeFileSync } from 'node:fs';
import { REGION } from './region.mjs';

const OUT = 'data/amenities.json';
// The main Overpass server answers this with an HTML page (ISSUES B62); kumi works.
const ENDPOINTS = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'];

if (existsSync(OUT) && !process.argv.includes('--force')) {
  console.log(`[amenities] ${OUT} already exists, skipping (use --force to download again)`);
  process.exit(0);
}
const { south, west, north, east } = REGION.bbox;
const query = `
[out:json][timeout:90][bbox:${south},${west},${north},${east}];
(
  nwr["amenity"~"^(toilets|bench|waste_disposal|recycling|bicycle_parking|charging_station|parcel_locker|vending_machine|drinking_water|post_box)$"];
  nwr["leisure"~"^(fitness_station|outdoor_seating)$"];
);
out center tags;
`;

let last;
for (const url of ENDPOINTS) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': 'suzhou-gta/0.1 (hobby browser game prototype)', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const items = json.elements.map((e) => ({
      id: `${e.type[0]}${e.id}`,
      lat: e.lat ?? e.center?.lat,
      lon: e.lon ?? e.center?.lon,
      kind: e.tags.amenity ?? e.tags.leisure,
      tags: e.tags,
    })).filter((e) => e.lat != null).sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
    writeFileSync(OUT, JSON.stringify({ source: url, retrievedAt: new Date().toISOString(), attribution: '© OpenStreetMap contributors', items }, null, 1));
    const n = {};
    for (const e of items) n[e.kind] = (n[e.kind] ?? 0) + 1;
    console.log(`[amenities] ${items.length} saved to ${OUT}:`, n);
    process.exit(0);
  } catch (err) {
    last = err;
    console.warn(`[amenities] ${url} failed: ${err.message}`);
  }
}
throw last;
