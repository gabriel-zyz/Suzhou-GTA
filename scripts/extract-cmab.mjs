// Cuts the playable area out of the CMAB building dataset (Zhang et al. 2025,
// CC BY 4.0, https://doi.org/10.6084/m9.figshare.27992417).
//
// Input:  data/raw/cmab/processed_suzhou_*_all.{shp,shx,dbf} (extracted from
//         the provincial jiangsu.zip; ~345 MB, not committed)
// Output: data/cmab/<region>.json (committed) with footprints in lat/lon plus
//         height, function, age, quality, structure and style.
//
// Dependency-free shapefile/dBASE reader: Polygon records only.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { REGION, CMAB_PATH } from './region.mjs';

const DIR = 'data/raw/cmab';
const base = readdirSync(DIR).find((f) => /^processed_suzhou_.*_all\.shp$/.test(f))?.replace(/\.shp$/, '');
if (!base) {
  console.error(`[cmab] no processed_suzhou_*_all.shp in ${DIR}; extract it from jiangsu.zip first`);
  process.exit(1);
}

const R = 6378137;
const toLonLat = (x, y) => [(x / R) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI)];
const toMerc = (lon, lat) => [(lon * Math.PI / 180) * R, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R];

// Small margin so buildings straddling the edge are kept.
const M = 0.002;
const { south, west, north, east } = REGION.bbox;
const [mx0, my0] = toMerc(west - M, south - M);
const [mx1, my1] = toMerc(east + M, north + M);

// ---------- .shx + .shp ----------
const shx = readFileSync(`${DIR}/${base}.shx`);
const shp = readFileSync(`${DIR}/${base}.shp`);
const count = (shx.length - 100) / 8;
const picked = []; // [recordIndex, rings]
for (let i = 0; i < count; i++) {
  const offset = shx.readInt32BE(100 + i * 8) * 2;
  const p = offset + 8; // skip record header
  const type = shp.readInt32LE(p);
  if (type !== 5 && type !== 15 && type !== 25) continue; // Polygon / PolygonZ / PolygonM
  const bx0 = shp.readDoubleLE(p + 4), by0 = shp.readDoubleLE(p + 12);
  const bx1 = shp.readDoubleLE(p + 20), by1 = shp.readDoubleLE(p + 28);
  if (bx1 < mx0 || bx0 > mx1 || by1 < my0 || by0 > my1) continue;
  const numParts = shp.readInt32LE(p + 36), numPoints = shp.readInt32LE(p + 40);
  const partsAt = p + 44, pointsAt = partsAt + numParts * 4;
  const rings = [];
  for (let k = 0; k < numParts; k++) {
    const start = shp.readInt32LE(partsAt + k * 4);
    const end = k + 1 < numParts ? shp.readInt32LE(partsAt + (k + 1) * 4) : numPoints;
    const ring = [];
    for (let j = start; j < end; j++) {
      const [lon, lat] = toLonLat(shp.readDoubleLE(pointsAt + j * 16), shp.readDoubleLE(pointsAt + j * 16 + 8));
      ring.push([Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7]);
    }
    rings.push(ring);
  }
  picked.push([i, rings]);
}

// ---------- .dbf ----------
const dbf = readFileSync(`${DIR}/${base}.dbf`);
const headerLen = dbf.readUInt16LE(8), recordLen = dbf.readUInt16LE(10);
const fields = [];
for (let o = 32, at = 1; dbf[o] !== 0x0d; o += 32) {
  const name = dbf.toString('latin1', o, o + 11).replace(/\0.*$/, '');
  const len = dbf[o + 16];
  fields.push({ name, type: String.fromCharCode(dbf[o + 11]), len, at });
  at += len;
}
const WANT = ['Height', 'Function', 'Age', 'Quality', 'Structure', 'Style'];
const wanted = fields.filter((f) => WANT.includes(f.name));
const decoder = new TextDecoder('utf-8');

// Douglas-Peucker in local meters: the footprints come from raster
// segmentation and carry hundreds of stair-step vertices.
const kx = 111320 * Math.cos((((south + north) / 2) * Math.PI) / 180), ky = 110574;
function simplify(ring, tol) {
  const pts = ring.map(([lon, lat]) => [lon * kx, lat * ky]);
  const keep = new Uint8Array(pts.length);
  // Rings are closed (first point == last), so split at the point farthest
  // from the start and simplify the two halves.
  let far = 0, farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > farD) { farD = d; far = i; }
  }
  keep[0] = keep[far] = keep[pts.length - 1] = 1;
  const stack = [[0, far], [far, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bestD = tol;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return ring.filter((_, i) => keep[i]).map(([lon, lat]) => [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]);
}

const STYLE_CODE = { Traditional: 'T', Modern: 'M' };
const buildings = [];
for (const [i, rings] of picked) {
  const rec = headerLen + i * recordLen;
  const attrs = {};
  for (const f of wanted) {
    const raw = decoder.decode(dbf.subarray(rec + f.at, rec + f.at + f.len)).trim();
    attrs[f.name] = f.type === 'N' || f.type === 'F' ? (raw === '' ? null : Number(raw)) : raw;
  }
  const r = rings.map((ring) => simplify(ring, 0.8)).filter((ring) => ring.length >= 4);
  if (!r.length) continue;
  // r: rings (shapefile order: outer rings clockwise, holes counter-clockwise), h: height m,
  // s: style T/M (null if missing), f: function, a: age.
  buildings.push({ r, h: attrs.Height == null ? null : Math.round(attrs.Height * 10) / 10, s: STYLE_CODE[attrs.Style] ?? null, f: attrs.Function, a: attrs.Age });
}

mkdirSync('data/cmab', { recursive: true });
writeFileSync(CMAB_PATH, JSON.stringify({
  source: 'CMAB (Zhang et al. 2025), CC BY 4.0, https://doi.org/10.6084/m9.figshare.27992417',
  file: base,
  fields: fields.map((f) => f.name),
  buildings,
}));
console.log(`[cmab] ${count} records in ${base}; kept ${buildings.length} in bbox -> ${CMAB_PATH}`);
console.log(`[cmab] dbf fields: ${fields.map((f) => `${f.name}:${f.type}${f.len}`).join(' ')}`);
