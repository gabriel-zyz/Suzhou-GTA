// The playable area: Suzhou's old town inside the moat, plus a thin margin so
// the moat and its outer banks are included.
export const REGION = {
  key: 'suzhou-core',
  name: { zh: '苏州古城', en: 'Suzhou Old Town' },
  bbox: { south: 31.289, west: 120.596, north: 31.334, east: 120.645 },
  spawnStreet: '观前街',
};

export const RAW_PATH = `data/raw/${REGION.key}.osm.json`;
// Source for the compact old town only (scripts/build-mini.mjs); the game doesn't load it.
export const OUT_PATH = `data/${REGION.key}.json`;
export const CMAB_PATH = `data/cmab/${REGION.key}.json`;
