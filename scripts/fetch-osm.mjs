// Downloads the raw OpenStreetMap extract for the playable area via Overpass.
// The result is cached in data/raw/ so we only hit the public API once; pass
// --force to re-download.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { REGION, RAW_PATH } from './region.mjs';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const force = process.argv.includes('--force');
if (existsSync(RAW_PATH) && !force) {
  console.log(`[fetch] ${RAW_PATH} already exists, skipping (use --force to re-download)`);
  process.exit(0);
}

const { south, west, north, east } = REGION.bbox;
const bbox = `${south},${west},${north},${east}`;
const query = `
[out:json][timeout:180][bbox:${bbox}];
(
  way["building"];
  relation["building"]["type"="multipolygon"];
  way["highway"];
  way["natural"="water"];
  relation["natural"="water"];
  way["waterway"];
  relation["waterway"="riverbank"];
  way["leisure"~"^(park|garden)$"];
  relation["leisure"~"^(park|garden)$"];
  way["landuse"~"^(grass|forest|recreation_ground|village_green)$"];
  way["amenity"~"^(school|university|college|kindergarten|hospital|parking)$"];
  relation["amenity"~"^(school|university|college|hospital)$"];
  way["leisure"~"^(pitch|stadium|sports_centre|track|playground)$"];
  way["landuse"~"^(construction|brownfield|railway)$"];
  node["name"]["tourism"~"^(attraction|museum|viewpoint)$"];
  way["name"]["tourism"~"^(attraction|museum)$"];
  node["name"]["historic"];
  way["name"]["historic"];
  nwr["shop"]["name"];
  nwr["amenity"~"^(restaurant|cafe|fast_food|bank|pharmacy|bar|pub|ice_cream|clinic|post_office|marketplace|food_court)$"]["name"];
  nwr["tourism"~"^(hotel|guest_house|hostel)$"]["name"];
  nwr["craft"]["name"];
);
out geom;
`;

async function run() {
  let lastError;
  for (const url of ENDPOINTS) {
    try {
      console.log(`[fetch] querying ${url} for bbox ${bbox} ...`);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'User-Agent': 'suzhou-gta/0.1 (hobby browser game prototype)',
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ data: query }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const json = await res.json();
      json.suzhou = { region: REGION.key, bbox: REGION.bbox, endpoint: url, retrievedAt: new Date().toISOString() };
      mkdirSync(dirname(RAW_PATH), { recursive: true });
      writeFileSync(RAW_PATH, JSON.stringify(json));
      const kb = (JSON.stringify(json).length / 1024).toFixed(0);
      console.log(`[fetch] saved ${json.elements.length} elements (${kb} KB) to ${RAW_PATH}`);
      return;
    } catch (err) {
      lastError = err;
      console.warn(`[fetch] ${url} failed: ${err.message}`);
    }
  }
  throw lastError;
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
