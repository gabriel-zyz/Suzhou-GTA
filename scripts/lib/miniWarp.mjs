// The real map (data/suzhou-core.json metres) onto the compact map (public/data/suzhou-mini.json): the finest level
// of the solved warp (lib/warp.mjs, as street-shots.mjs) and the compact map's street line nearest a point. Shared by
// grid-sweep.mjs and frontage-check.mjs.

import { readFileSync } from 'node:fs';
import { ROOT, core, coreHash } from './baiduPano.mjs';
import { generatorCode, lockHolder, tableHashes } from './buildStamp.mjs';
import { closestOnSegment } from './geometry.mjs';

let miniCache = null;
/** The compact map, read once. */
export const mini = () => (miniCache ??= JSON.parse(readFileSync(ROOT + '/public/data/suzhou-mini.json', 'utf8')));

let warpFile = null;
const warpData = () => (warpFile ??= JSON.parse(readFileSync(ROOT + '/data/cache/warp-mini.json', 'utf8')));
let warpX = null;
const H = 20, MARGIN = 300, S = 0.5;

/**
 * Why the compact map `m`, the warp file and the core file read here are not of one generation (null when they are):
 * build-mini writes the run's warp key and the core's sha1 into m.meta.build (T45). frontage-check, roadCheck, the gate
 * and build-mini's own checks refuse to judge rows on mixed data — 11-12 B3 read twenty-odd rows wrong that way.
 */
export function dataMismatch(m) {
  // (A map without meta is one being built, build-mini's own copy mid-run: its warp is the one in hand.)
  if (!m?.meta) return null;
  const b = m.meta.build, why = [];
  const holder = lockHolder(ROOT);
  if (holder && holder.pid !== process.pid) why.push(`生成在跑（pid ${holder.pid} ${holder.script}，${holder.since} 起）`);
  if (!b) why.push('缩小版里没有生成标记（meta.build），重跑 build-mini');
  else {
    let key = null;
    try { key = warpData().key; } catch { /* reported below */ }
    if (b.warpKey !== key) why.push(`缩小版的变形 ${String(b.warpKey).slice(0, 8)}，data/cache/warp-mini.json 是 ${String(key).slice(0, 8)}`);
    if (b.coreHash !== coreHash) why.push(`缩小版出自 core ${String(b.coreHash).slice(0, 8)}，data/suzhou-core.json 现在是 ${coreHash.slice(0, 8)}`);
  }
  return why.length ? `数据不是同一次生成的：${why.join('；')}（跑完 build-world 后再跑一次 build-mini，T45）` : null;
}

let codeNow = null;
/**
 * Why the compact map `m` was not made by the generator's code as it is now (null when it was): build-mini stores the
 * closure of its imports' sha1s in m.meta.build.code (buildStamp.mjs generatorCode), the checks' files apart. Only the
 * generator's part counts here (T54); a generator file importing a check's file counts too (its code would shape the
 * data). The gate, its baseline and regressions, grid-sweep's shots and npm run check refuse such data; frontage-check,
 * frontage-lint and road-check only print it (R9, ISSUES T52).
 */
export function codeMismatch(m) {
  if (!m?.meta) return null;
  const was = m.meta.build?.code;
  if (!was) return '缩小版里没有生成代码的哈希（meta.build.code），用现在的 build-mini 重跑一次';
  codeNow ??= generatorCode(ROOT);
  if (codeNow.leaks.length) return `生成代码 import 了核对的文件：${codeNow.leaks.join('、')}（核对的代码会改数据；改成写完缩小版以后再 import，或从 buildStamp.mjs CHECK_ONLY 拿掉，T54）`;
  if (was.hash === codeNow.hash) return null;
  const files = [...new Set([...Object.keys(was.files ?? {}), ...Object.keys(codeNow.files)])].filter((f) => was.files?.[f] !== codeNow.files[f]);
  return `缩小版不是现在的生成代码生成的：${files.slice(0, 6).join('、')}${files.length > 6 ? ` 等 ${files.length} 个文件` : ''} 改过，重跑 build-mini（T52）`;
}

/** The checks' files (buildStamp.mjs CHECK_ONLY) changed since the compact map was made, for printing only: [file, ...]. */
export function checkCodeChanged(m) {
  const was = m?.meta?.build?.code;
  if (!was?.checks) return [];
  codeNow ??= generatorCode(ROOT);
  return [...new Set([...Object.keys(was.checks), ...Object.keys(codeNow.checks)])].filter((f) => was.checks[f] !== codeNow.checks[f]).sort();
}

/** The tables (现实表, 路面表) changed since the compact map was made, for printing only: [file, ...]. */
export function tablesChanged(m) {
  const was = m?.meta?.build?.tables;
  if (!was) return [];
  const now = tableHashes(ROOT);
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((f) => was[f] !== now[f]).sort();
}

/** Core metres -> compact map. */
export function warp(x, y) {
  warpX ??= warpData().X;
  const minX = core.bounds.minX - MARGIN, minY = core.bounds.minY - MARGIN;
  const NX = Math.round((core.bounds.maxX + MARGIN - minX) / H) + 1, NY = Math.round((core.bounds.maxY + MARGIN - minY) / H) + 1;
  const fx = Math.min(Math.max((x - minX) / H, 0), NX - 1 - 1e-9), fy = Math.min(Math.max((y - minY) / H, 0), NY - 1 - 1e-9);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * NX + i;
  let a, b, c, wa, wb, wc;
  if (v <= u) { a = k; b = k + 1; c = k + NX + 1; wa = 1 - u; wb = u - v; wc = v; } else { a = k; b = k + NX + 1; c = k + NX; wa = 1 - v; wb = u; wc = v - u; }
  const ex = x - (minX + fx * H), ey = y - (minY + fy * H);
  return [wa * warpX[a * 2] + wb * warpX[b * 2] + wc * warpX[c * 2] + S * ex, wa * warpX[a * 2 + 1] + wb * warpX[b * 2 + 1] + wc * warpX[c * 2 + 1] + S * ey];
}

/** The compact map's street line nearest (mx, my), the road's own if named: { x, y, d, name, r }. */
export function snapMini(mx, my, name) {
  const m = mini();
  let best = null;
  for (const pass of name ? [1, 0] : [0]) {
    for (const r of m.roads) {
      if (r.u) continue;
      if (pass && m.names[r.n] !== name) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [px, py, d] = closestOnSegment(mx, my, ...r.p.slice(i, i + 4));
        if (!best || d < best.d) best = { x: px, y: py, d, name: m.names[r.n] ?? '', r };
      }
    }
    if (best && best.d < 25) return best;
  }
  return best;
}

/**
 * A street's cross-section at (x, y) on either map ({ roads, names }: the real map or the compact one): the nearest
 * line of the road named `name` (any road when unnamed or none of that name is within 25 m), and across it every
 * carriageway of that name running alongside within 20 m (a dual carriageway's two one-way lines). Returns
 * { x, y } the street's middle there (the mean of the carriageways' lines), { ux, uy } along it, { nx, ny } its left,
 * lo..hi the paved width across the middle (+ to the left), bearing (degrees from north), d (the point off the
 * nearest line), name, r (the nearest road).
 */
export function streetAt(data, x, y, name) {
  const segsOf = (named) => {
    const out = [];
    for (const r of data.roads) {
      if (r.u || (named && data.names[r.n] !== named)) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) out.push({ s: r.p.slice(i, i + 4), r });
    }
    return out;
  };
  let segs = name ? segsOf(name) : [];
  const nearest = (list) => {
    let best = null;
    for (const e of list) {
      const [px, py, d] = closestOnSegment(x, y, ...e.s);
      if (!best || d < best.d) best = { px, py, d, e };
    }
    return best;
  };
  let near = segs.length ? nearest(segs) : null;
  if (!near || near.d > 25) { segs = segsOf(''); near = nearest(segs); }
  if (!near) return null;
  const [ax, ay, bx, by] = near.e.s, L = Math.hypot(bx - ax, by - ay) || 1;
  const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux;
  const roadName = data.names[near.e.r.n] ?? '';
  // Along the normal through the nearest point: each carriageway of the same name, at s across, w wide.
  const hits = [];
  for (const e of segs) {
    if ((data.names[e.r.n] ?? '') !== roadName || (!roadName && e !== near.e)) continue;
    const [cx, cy, dx, dy] = e.s, ex = dx - cx, ey = dy - cy, el = Math.hypot(ex, ey);
    if (!el || Math.abs((ex * ux + ey * uy) / el) < 0.85) continue;
    const den = nx * ey - ny * ex;
    if (Math.abs(den) < 1e-9) continue;
    const s = ((cx - near.px) * ey - (cy - near.py) * ex) / den, k = ((cx - near.px) * ny - (cy - near.py) * nx) / den;
    if (k < -1e-6 || k > 1 + 1e-6 || Math.abs(s) > 20) continue;
    // (A line's two segments meeting on the normal count once.)
    if (!hits.some((h) => Math.abs(h.s - s) < 0.5)) hits.push({ s, w: e.r.w ?? 6 });
  }
  if (!hits.length) hits.push({ s: 0, w: near.e.r.w ?? 6 });
  const sm = hits.reduce((t, h) => t + h.s, 0) / hits.length;
  return {
    x: near.px + nx * sm, y: near.py + ny * sm, ux, uy, nx, ny,
    lo: Math.min(...hits.map((h) => h.s - h.w / 2)) - sm, hi: Math.max(...hits.map((h) => h.s + h.w / 2)) - sm,
    bearing: ((Math.atan2(ux, uy) * 180) / Math.PI + 360) % 360, d: near.d, name: roadName, r: near.e.r,
  };
}

/**
 * Where the game's camera stands for a panorama taken at real (x, y) looking `bearing`, on the street `name`: as far
 * across the compact map's street (as a share of its paved width) as the panorama car across the real one, at the
 * warped spot along it, and turned by the angle between the two streets' lines rather than taking the real bearing
 * as is. { x, y, bearing, off, real: the real street's cross-section, game: the compact map's, along }.
 */
export function cameraFor(core, x, y, bearing, name) {
  const [wx, wy] = warp(x, y);
  const real = streetAt(core, x, y, name), game = streetAt(mini(), wx, wy, name);
  if (!real || !game || real.d > 15 || game.d > 15 || real.name !== game.name) {
    const s = snapMini(wx, wy, name) ?? { x: wx, y: wy, d: 0, name: '' };
    return { x: s.x, y: s.y, bearing, off: s.d, name: s.name, along: false };
  }
  // Both lines run the same way: the real line's direction as the warp carries it.
  const [px, py] = warp(real.x + real.ux * 5, real.y + real.uy * 5), [qx, qy] = warp(real.x, real.y);
  if ((px - qx) * game.ux + (py - qy) * game.uy < 0) {
    Object.assign(game, { ux: -game.ux, uy: -game.uy, nx: -game.nx, ny: -game.ny, lo: -game.hi, hi: -game.lo, bearing: (game.bearing + 180) % 360 });
  }
  const across = (x - real.x) * real.nx + (y - real.y) * real.ny;
  const t = Math.min(Math.max((across - real.lo) / (real.hi - real.lo), 0), 1);
  // Kept 2 m inside the kerb (a quarter of a narrow lane): the panorama's spot is good to 2–3 m only (on 桃花坞大街's
  // westbound line the car comes out up to 2.5 m north of it, into the parked cars), and a car never drives there.
  const edge = Math.min(2, (game.hi - game.lo) / 4);
  const o = Math.min(Math.max(game.lo + t * (game.hi - game.lo), game.lo + edge), game.hi - edge);
  const turn = ((game.bearing - real.bearing + 540) % 360) - 180;
  return { x: game.x + game.nx * o, y: game.y + game.ny * o, bearing: (bearing + turn + 360) % 360, off: game.d, name: game.name, across, o, t, real, game, along: true };
}
