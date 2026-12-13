import type { BuildingData, WorldData } from '../world/types';
import exits from './exits.json';
import links from './passage-exits.json';
import { bearing, porch } from './porch';

// The survey pins refer to the smaller game projection, not GPS coordinates.
// Retain storeys above the ground-floor openings. The surveyed shop row at
// Beisita 1 needs its real doorway. Preserve building indices and source data.
interface Lot {
  owner: string;
  id: string;
  x: number;
  y: number;
  sn: number;
  cs: number;
}
// The compressed map puts the unsurveyed 4 entrance behind a whitewashed
// compound wall. Fit the actual opening to its run along Zhuhui Road.
export function streetSill(owner: string, id: string, x: number, y: number) {
  if (owner === '南园北路' && id === '4') return { x: 520.1, y: -940.6 };
  // Keep the shutter on the adjoining shop accessible from the street.
  if (owner === '南门' && id === '2') return { x: 39.8, y: -1168 };
  // Recess the open flight off the walking line on Jianxin Lane. Only
  // the level, paved forecourt should meet the existing pavement there.
  if (owner === '临顿路' && id === '5') return { x: 318.1, y: -35.1 };
  // Leave a full landing between the last stone bollard on Dongbei St
  // and the station. Keep the steps on the plaza side of the crossing.
  if (owner === '拙政园苏博' && id === '1') return { x: 136.5, y: 809 };
  // Door 1 is recessed into a storefront. The photo pin falls just behind
  // the compressed row instead of on its east (Renmin Road) elevation.
  if (owner === '北寺塔' && id === '1') return { x: -263.73, y: 622.8 };
  // The real canopy stands on the Renmin Road pavement, which the compressed
  // row leaves 3 m wide. The pin falls 8.6 m behind that front, so the cut
  // became a dark tunnel. Against the front the cut opens onto the pavement.
  if (owner === '三元坊' && id === '4') return { x: -74.65, y: -623.03 };
  // The real canopy stands on the 竹辉路 pavement, north side. Facing west
  // from the pin, the cut ran 29 m through the block (buildings[526]) to a
  // low dark tunnel. At the block's south-west corner it is a 9 m arcade
  // open to 竹辉路 and the lane to the west (B256).
  if (owner === '南门' && id === '3') return { x: 47.39, y: -1001.11 };
  return { x, y };
}
function inFrame(lot: Lot, x: number, y: number) {
  const a = x - lot.x,
    b = y - lot.y;
  return { u: a * lot.cs + b * lot.sn, d: b * lot.cs - a * lot.sn };
}
type Rect = [number, number, number, number];
const inRect = ([l, r, b, t]: Rect, x: number, y: number, pad = 0) =>
  x > l - pad && x < r + pad && y > b - pad && y < t + pad;
function split(rect: Rect, hole: Rect): Rect[] {
  const [l, r, b, t] = rect,
    [p, q, f, g] = hole;
  if (p >= r || q <= l || f >= t || g <= b) return [rect];
  const keep: Rect[] = [
    [l, p, b, t],
    [q, r, b, t],
    [Math.max(l, p), Math.min(r, q), b, f],
    [Math.max(l, p), Math.min(r, q), g, t],
  ];
  return keep.filter(([x, y, v, w]) => y - x > 0.68 && w - v > 0.68);
}
function arcade(world: WorldData, building: BuildingData, reservations: Lot[]) {
  const b = building,
    p = b.p;
  const beisi = b.tr === '人民路:32' && b.tc === 'D3';
  if (
    b.n != null ||
    (!beisi && (b.tr || b.tc)) ||
    b.lm != null ||
    b.hl ||
    b.lf ||
    b.rh ||
    b.tg ||
    b.rm ||
    b.mr ||
    b.gw ||
    ![0, 1, 4].includes(b.s) ||
    b.h < 6.25 ||
    p.length !== 8
  )
    return;
  const x0 = p[0],
    y0 = p[1],
    w = Math.hypot(p[2] - x0, p[3] - y0),
    h = Math.hypot(p[6] - x0, p[7] - y0);
  // D3 has been compressed to a 3.04 m deep strip. The stair continues
  // behind the store, so no piece of the back wall can span the opening.
  if (w < 4.5 || h < (beisi ? 2.9 : 4.5)) return;
  const cs = (p[2] - x0) / w,
    sn = (p[3] - y0) / w;
  const xy = (u: number, v: number) => [x0 + u * cs - v * sn, y0 + u * sn + v * cs];
  const uv = (x: number, y: number) => [(x - x0) * cs + (y - y0) * sn, (y - y0) * cs - (x - x0) * sn] as const;
  const corner = xy(w, h);
  if (Math.hypot(corner[0] - p[4], corner[1] - p[5]) > 0.39) return;
  const outline: Rect = [0, w, 0, h];
  let bottom = [outline];
  for (const lot of reservations) {
    if (beisi && (lot.owner !== '北寺塔' || lot.id !== '1')) continue;
    if (Math.abs(lot.x - x0) > w + h || Math.abs(lot.y - y0) > w + h) continue;
    const [a, d] = uv(lot.x, lot.y);
    if (!inRect(outline, a, d)) continue;
    // Cut a bay from the street to behind the stair. Snap its side walls
    // to the house axes. Both the remaining shops and their collision are
    // built from these exact same polygons.
    const dx = cs * -lot.sn + sn * lot.cs,
      dy = sn * lot.sn + cs * lot.cs;
    const half = beisi ? 3.14 : porch(lot.owner, lot.id) === 'lift' ? 2.46 : 3.73;
    const bay: Rect =
      Math.abs(dx) > 0.707
        ? [dx > 0 ? 0 : a - 5.41, dx > 0 ? a + 5.41 : w, d - half, d + half]
        : [a - half, a + half, dy > 0 ? 0 : d - 5.41, dy > 0 ? d + 5.41 : h];
    bottom = bottom.flatMap((cell) => split(cell, bay));
  }
  if (bottom[0] === outline) return;
  const signs: number[] = [];
  for (let i = 0; i < world.signs.length; i += 8) {
    const row = world.signs.slice(i, i + 8);
    const actual = uv((row[0] + row[2]) * 0.5, (row[1] + row[3]) * 0.5);
    if (inRect(outline, ...actual, 0.44) && !bottom.some((r) => inRect(r, ...actual, 0.4))) continue;
    signs.push(...row);
  }
  world.signs = signs;
  for (const [l, r, q, t] of bottom) {
    const fr: number[] = [];
    const keep = [q === 0, r === w, t === h, l === 0];
    for (let j = 0; j < (b.fr?.length ?? 0); j += 2) {
      const i = b.fr![j];
      if (keep[i]) fr.push(i, b.fr![j + 1]);
    }
    const lower: BuildingData = { p: [...xy(l, q), ...xy(r, q), ...xy(r, t), ...xy(l, t)], h: 5.38, s: 4, fr };
    if (beisi) Object.assign(lower, { s: b.s, wt: b.wt, ww: b.ww, so: b.so, ev: b.ev });
    world.buildings.push(lower);
  }
  b.lf = 5.36;
  b.arcade = true;
  delete b.fr;
}

export function reserveEntrances(world: WorldData) {
  if (!world.station) return;
  const lots: Lot[] = [];
  for (const [owner, all] of Object.entries({ ...exits, ...links }))
    for (const [id, [x, y]] of Object.entries(all)) {
      const a = bearing(owner, id);
      lots.push({ owner, id, ...streetSill(owner, id, x, y), sn: Math.sin(a), cs: Math.cos(a) });
    }
  const south = lots.find((e) => e.owner === '南园北路' && e.id === '4');
  if (south && world.streetWalls) {
    const kept: number[] = [],
      sw = world.streetWalls;
    for (let i = 0; i < sw.length; i += 5) {
      const { u, d } = inFrame(south, (sw[i] + sw[i + 2]) * 0.5, (sw[i + 1] + sw[i + 3]) * 0.5);
      // Only the three white infill panels at the opening. Temple and
      // garden walls, side walls and all compound gates remain in place.
      if (sw[i + 4] === 2 && Math.abs(d) < 0.21 && Math.abs(u) < 2.34) continue;
      kept.push(...sw.slice(i, i + 5));
    }
    world.streetWalls = kept;
  }
  const original = world.buildings.length;
  for (let i = 0; i < original; i++) arcade(world, world.buildings[i], lots);

  // Free the pedestrian approach. Parked scooters, street trees and planters
  // used to take priority over a surveyed stair even if a whole side was open.
  const bins = new Map<number, Lot[]>();
  const cell = (x: number, y: number) => Math.floor(x / 32) * 65536 + Math.floor(y / 32);
  for (const a of lots)
    for (const dx of [-12, 12])
      for (const dy of [-12, 12]) {
        const key = cell(a.x + dx, a.y + dy);
        const row = bins.get(key) ?? [];
        if (!row.includes(a)) row.push(a);
        bins.set(key, row);
      }
  function keep(data: number[], n: number, margin: number) {
    const out: number[] = [];
    for (let i = 0; i < data.length; i += n) {
      const x = data[i],
        y = data[i + 1];
      const inside = bins.get(cell(x, y))?.some((a) => {
        const { u, d } = inFrame(a, x, y);
        return d >= -4.05 - margin && d < 4.6 + margin && Math.abs(u) < (d < -0.6 ? 1.73 : 2.61) + margin;
      });
      if (!inside) out.push(...data.slice(i, i + n));
    }
    return out;
  }
  world.trees = keep(world.trees, 4, 0.41);
  world.vehicles = keep(world.vehicles, 5, 1.08);
  world.lamps = keep(world.lamps, 3, 0.25);
  if (world.poles) world.poles = keep(world.poles, 4, 0.25);
  if (world.amenities) world.amenities = keep(world.amenities, 5, 0.34);
}
