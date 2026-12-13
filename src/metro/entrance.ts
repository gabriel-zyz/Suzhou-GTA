import { layouts, byPassageName, lane, side, passageFor } from './path';
import * as T from 'three';
import type { Rescue } from '../player/rescue';
import { bearing, escalators, porch } from './porch';
import { canopy } from './canopy';
import { Parts } from './model';

export interface Entrance {
  station: string;
  number: string;
  x: number;
  y: number;
  z: number;
  estimated: boolean;
  hub?: boolean;
  angle: number;
  curbGap?: number;
  widthScale?: number;
  architecture?: string;
  apron?: number;
  half?: number;
  belts?: number;
}
export function pavement(e: Entrance, u: number, d: number) {
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle);
  u *= e.widthScale ?? 1;
  return { x: e.x + c * u - s * d, y: e.y + s * u + c * d };
}
export function local(e: Entrance, x: number, y: number) {
  const c = Math.cos(e.angle),
    s = Math.sin(e.angle);
  return {
    u: ((x - e.x) * c + (y - e.y) * s) / (e.widthScale ?? 1),
    d: -(x - e.x) * s + (y - e.y) * c,
  };
}

const block = (x: number, y: number) => Math.floor(x / 32) * 65536 + Math.floor(y / 32);
export function matchStair(e: Entrance) {
  const link = byPassageName(e.station),
    passage = passageFor(e.station);
  const branch = layouts[e.station]?.find((b) => b.number === e.number);
  const gallery = link?.branches.find((b) => b.number === e.number);
  if (!branch && !gallery) return;
  let limit = 1.875;
  if (branch) {
    if (branch.bay <= 1 || branch.bay >= 6) limit = 1.595;
    if (layouts[e.station].some((b) => Math.abs(b.bay - branch.bay) === 2)) limit = 1.519;
    if (
      passage &&
      side(branch.bay) === (passage.north === e.station ? 1 : -1) &&
      Math.abs(lane(branch.bay) - 32) < 2.51
    )
      limit = 1;
  }
  const width = (e.widthScale = Math.min(limit, e.widthScale ?? 1));
  if (gallery) gallery.scale = width;
  if (!branch) return;
  branch.scale = width;
  const style = porch(e.station, e.number);
  // A photographed count overrides the guess from the form. Either way the
  // stair beside the belts keeps its clear width.
  const seen = escalators(e.station, e.number),
    most = seen ?? (style === 'basin' ? 2 : ['wave', 'skylight', 'basin'].includes(style) ? 1 : 0);
  branch.belts = e.belts = most >= 2 && width >= 1.42 ? 2 : most >= 1 && width >= 1.12 ? 1 : 0;
}
export const landingHeight = 0.033;
export class EntranceFloors {
  private bins = new Map<number, Entrance[]>();
  add(e: Entrance, rescue: Rescue) {
    const scale = e.widthScale ?? 1;
    e.half = Math.min(1.83, Math.max(1.58, ((e.curbGap ?? 3.1) - 0.045) / scale));
    e.apron = 0.32;
    let top = e.z;
    for (const d of [-0.32, -0.89, -1.55, -2.21, -2.87, -3.53]) {
      let clear = true;
      for (const u of [0, -1.435, 1.435]) {
        const p = pavement(e, u, d),
          h = rescue.clear(p.x, p.y);
        if (h == null || Math.abs(h - e.z) > 0.31 || rescue.verge(p.x, p.y) < 0.08) clear = false;
        else top = Math.max(h, top);
      }
      if (!clear) break;
      e.apron = -d;
    }
    for (const u of [-1.38, 0, 1.38])
      for (const d of [0, 1, 2, 3, 4]) {
        const p = pavement(e, u, d),
          h = rescue.clear(p.x, p.y);
        if (h !== null && Math.abs(h - e.z) < 0.31) top = Math.max(h, top);
      }
    // Lawn and plaza graphics can be higher than street collision (SURFACE_Y).
    e.z = Math.max(0.064, top);
    for (const dx of [-7, 7])
      for (const dy of [-7, 7]) {
        const key = block(e.x + dx, e.y + dy),
          group = this.bins.get(key) ?? [];
        if (!group.includes(e)) group.push(e);
        this.bins.set(key, group);
      }
  }
  at(x: number, y: number) {
    const group = this.bins.get(block(x, y));
    if (group)
      for (const e of group) {
        const { u, d } = local(e, x, y);
        if (Math.abs(u) < e.half! && d >= -e.apron! && d <= 4.1) return e.z + (d >= 0 ? landingHeight : 0.014);
      }
    return null;
  }
  /** Inside an entrance mouth, stairs or escalators included, with a person's
   * width to spare: no street walker goes there, or they walk on air above the
   * flights at street level (B258, 察院场 2口). */
  opening(x: number, y: number, spare = 0.35) {
    const group = this.bins.get(block(x, y));
    if (group)
      for (const e of group) {
        const { u, d } = local(e, x, y);
        if ((Math.abs(u) - 1.51) * (e.widthScale ?? 1) < spare && d > -spare && d < 4 + spare) return true;
      }
    return false;
  }
  /** Out of an entrance mouth onto its nearest edge, as a wall pushes: a walker
   * stepping into it slides along its rim and round it (B258). True if moved. */
  pushOut(p: { x: number; y: number }, spare = 0.35) {
    const group = this.bins.get(block(p.x, p.y));
    if (!group) return false;
    for (const e of group) {
      const { u, d } = local(e, p.x, p.y),
        w = e.widthScale ?? 1,
        side = 1.51 * w + spare,
        across = u * w;
      if (Math.abs(across) >= side || d <= -spare || d >= 4 + spare) continue;
      // The nearest of the four rims, in metres.
      const gaps = [side - across, side + across, d + spare, 4 + spare - d];
      const k = gaps.indexOf(Math.min(...gaps));
      const nu = k === 0 ? side + 0.01 : k === 1 ? -side - 0.01 : across,
        nd = k === 2 ? -spare - 0.01 : k === 3 ? 4 + spare + 0.01 : d;
      const q = pavement(e, nu / w, nd);
      p.x = q.x;
      p.y = q.y;
      return true;
    }
    return false;
  }
}
// How far a walker must see past the top step before any wall or house
// front. A porch nearer than this stares at a wall (B253, Sanyuanfang 1).
// The audit asserts 3 m; placing asks a little more so a porch on the
// edge cannot flip between runs.
export const OPEN_AHEAD = 3.1;
export function ahead(e: Entrance, rescue: Rescue) {
  const s = Math.sin(e.angle),
    c = Math.cos(e.angle);
  return rescue.sight(e.x, e.y, e.x + s * OPEN_AHEAD, e.y - c * OPEN_AHEAD, e.z + 1.2);
}
// Which way an exit faces is a surveyed fact (docs/metro-refs.md). When the
// nearest fit would turn the porch, look within nine metres for a pavement
// that keeps the bearing to 15 degrees, narrow stair included. Failing that
// the turned porch stays: never a back yard for the sake of the bearing.
// A turned porch can end up facing a wall it was never meant to face. Then
// it takes the nearest fit with an open front, the bearing still weighed.
// A porch on its bearing keeps its place even against a wall: moving those
// skewed them in their alleys, and their streets are the fix (B253).
export function site(e: Entrance, rescue: Rescue, inside: (x: number, y: number) => boolean, others: Entrance[]) {
  const fit = place(e, rescue, inside, others, 'free')!,
    turn = Math.abs(
      Math.atan2(
        Math.sin(fit.angle - bearing(e.station, e.number)),
        Math.cos(fit.angle - bearing(e.station, e.number)),
      ),
    );
  if (turn < 0.27) return fit;
  return (
    place(e, rescue, inside, others, 'strict') ??
    place({ ...e, widthScale: 0.76 }, rescue, inside, others, 'strict') ??
    (ahead(fit, rescue) >= OPEN_AHEAD - 0.01 ? fit : place(e, rescue, inside, others, 'open')) ??
    fit
  );
}
function place(
  e: Entrance,
  rescue: Rescue,
  inside: (x: number, y: number) => boolean,
  others: Entrance[],
  mode: 'free' | 'strict' | 'open',
): Entrance | undefined {
  const strict = mode === 'strict';
  // Sample the approach as well as the building so an exit always has room to walk out.
  const compact = e.widthScale !== undefined;
  const target = bearing(e.station, e.number);
  const style = porch(e.station, e.number);
  const desired = {
    basin: 1.88,
    cut: 1.37,
    wave: 1.61,
    brick: 1.64,
    court: 1.55,
    bay: 1.36,
    mall: 1.47,
    skylight: 1.88,
    stone: 1.46,
    lift: 1,
  }[style];
  const minimum = 1.64 * (e.widthScale ?? 1);
  let best = -Infinity,
    choice = { ...e };
  for (let r = 0; r <= (strict ? 9 : compact ? 32 : 23); r += compact ? 0.88 : 1.5) {
    const n = Math.max(1, Math.ceil(r * (compact ? 5 : 3)));
    for (let j = 0; j < n; j++) {
      const a = (j * 2 * Math.PI) / n,
        x = e.x + Math.cos(a) * r,
        y = e.y + Math.sin(a) * r;
      if (!inside(x, y) || rescue.onMedian(x, y) || others.some((o) => Math.hypot(o.x - x, o.y - y) < 6)) continue;
      const gap = rescue.verge(x, y);
      if (gap < minimum) continue;
      const z = rescue.clear(x, y);
      if (z === null) continue;
      for (let i = 0; i < (compact ? 24 : 12); i++) {
        const offset = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / (compact ? 12 : 6);
        if (strict && Math.abs(offset) > 0.27) continue;
        const trial = { ...e, x, y, z, angle: target + offset };
        let curbGap = gap;
        for (const d of [4, 2, 1, 3]) {
          const v = pavement(trial, 0, d);
          curbGap = Math.min(curbGap, rescue.verge(v.x, v.y));
          if (curbGap < minimum) break;
        }
        if (curbGap < minimum) continue;
        trial.curbGap = curbGap;
        let score = 0;
        outer: for (const d of [0, -0.75, 0.8, 1.6, 2.4, 3.2, 4, -1.6, -2.4]) {
          for (const u of [0, -0.75, 0.75, -1.46, 1.46]) {
            const p = pavement(trial, u, d),
              h = rescue.clear(p.x, p.y);
            if (h === null || Math.abs(h - z) > 0.3 || !inside(p.x, p.y) || rescue.onMedian(p.x, p.y)) break outer;
            score++;
          }
        }
        if (score < 35) continue;
        // Overlapping discs leave no unsampled gap for a narrow fence,
        // tree trunk or a freestanding infill wall across the approach.
        let connected = true;
        for (let d = -1.86; d < 3.36; d += 0.295) {
          const v = pavement(trial, 0, d),
            h = rescue.clear(v.x, v.y);
          if (h == null || Math.abs(h - z) > 0.3) {
            connected = false;
            break;
          }
        }
        if (!connected) continue;
        if (mode !== 'free' && ahead(trial, rescue) < OPEN_AHEAD - 0.01) continue;
        let paved = 0;
        for (const d of [0, 2, 4]) {
          for (const u of [-1.3, 0, 1.3]) {
            const p = pavement(trial, u, d);
            if (rescue.onPavement(p.x, p.y)) paved++;
          }
        }
        // Keeping the bearing never justifies a porch in a back yard.
        if (strict && paved < 3) continue;
        // A forecourt can be paved. A surveyed exit and its orientation are
        // much harder to replace. Widen the vestibule where both cheeks fit.
        let scale = trial.widthScale ?? 1;
        if (!compact && desired > 1) {
          wider: for (let s = desired; s > 1.05; s -= 0.147) {
            if (curbGap < 1.7 * s) continue;
            for (const d of [0, 1, 2, 3, 4]) {
              for (const u of [-1.55, 1.55, -1.237, 1.237]) {
                const p = pavement(trial, u * s, d),
                  h = rescue.clear(p.x, p.y);
                if (h === null || Math.abs(h - z) > 0.3 || !inside(p.x, p.y) || rescue.onMedian(p.x, p.y))
                  continue wider;
              }
            }
            scale = s;
            break;
          }
          if (scale > 1) trial.widthScale = scale;
        }
        const quality = score - Math.abs(offset) * 4.9 + 0.37 * paved - r * 1.85 + (scale - 1) * 6.75;
        if (quality > best) {
          best = quality;
          choice = trial;
        }
        if (score === 45 && scale === desired && i === 0) return trial;
      }
    }
    if (best >= 49 + (desired - 1) * 6.75 - (r + 1.5) * 1.85) break;
  }
  if (!Number.isFinite(best)) {
    if (strict) return;
    if (!compact) return place({ ...e, widthScale: 0.76 }, rescue, inside, others, mode);
    if (mode === 'open') return;
  }
  return choice;
}
export function pavilion(e: Entrance) {
  const g = new T.Group(),
    p = new Parts();
  g.position.set(e.x, e.z, -e.y);
  g.rotation.y = e.angle;
  g.scale.x = e.widthScale ?? 1;
  g.name = e.station + e.number + '口';
  e.architecture = porch(e.station, e.number);
  canopy(e, g, p);
  p.finish(g);
  for (const c of g.children)
    if (c instanceof T.InstancedMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  g.updateMatrixWorld(true);
  return g;
}
