// 俯视像素核对的判法 (sweep-plan 第 6 步, ISSUES T38): what a drawn colour is, which meant/drawn pairs are wrong, the
// tiles, their data hashes, the patches; and a cell's state for the sweep gate from the last run's cache (no browser).
// scripts/surface-diff.mjs draws the tiles and uses these.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { warp } from './miniWarp.mjs';
import { cellBox } from './sweepCells.mjs';

export const TILE = 200, STEP = 0.5, MPP = 0.25;
/** A patch this big or bigger is a finding (m²). */
export const AREA = 2;

/** What the data has at a point. */
export const MEANT = ['', '水', '沥青', '铺装路', '人行道', '广场', '绿化带', '草地', '裸地'];

/** What a drawn colour is (calibrated 11-10 with no shadows: the ground's #9d9788 draws 157,152,139; the asphalt
 * 85–120 grey; slabs and squares 165–186 warm grey; lawns and belts green over blue by 30–50; water green over red). */
export const DRAWN = ['裸地', '绿', '水', '沥青色', '浅色铺装', '别的'];
export function drawnKind(r, g, b) {
  if (Math.abs(r - 157) <= 4 && Math.abs(g - 152) <= 4 && Math.abs(b - 139) <= 4) return 0;
  if (g - b >= 20 && g - r >= 3) return 1;
  if (g - r >= 12 && Math.abs(g - b) <= 12 && r - b <= -6) return 2;
  const lum = (r + g + b) / 3;
  if (Math.abs(r - b) <= 10 && Math.abs(g - r) <= 6 && lum >= 80 && lum <= 125) return 3;
  if (lum > 125) return 4;
  return 5;
}

/**
 * Which meant/drawn pairs are findings: something to stand on drawn as bare ground, grass or water; water drawn as
 * ground or paving; a lawn or belt bare or paved; bare ground in the data drawn as water or asphalt (a surface the
 * data doesn't have).
 */
export function wrong(meant, drawn) {
  if (meant >= 2 && meant <= 5) return drawn === 0 || drawn === 1 || drawn === 2;
  if (meant === 1) return drawn === 0 || drawn === 3 || drawn === 4;
  // (A lawn drawn light: a garden's paths and terraces, which the gardens draw and the data doesn't list; not judged.)
  if (meant === 6 || meant === 7) return drawn === 0 || drawn === 3;
  if (meant === 8) return drawn === 2 || drawn === 3;
  return false;
}

/** All points within EDGE m of (i, j) meant the same: away from the edges between kinds (kerbs, a cut wall's
 * thickness, a building drawn a little past its footprint), where drawing and data may part by a pixel or two. */
export const EDGE = 1;
export function interior(d, n, i, j, r = Math.round(EDGE / STEP)) {
  const k = d[(j * n + i) * 4];
  for (let b = Math.max(0, j - r); b <= Math.min(n - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(n - 1, i + r); a++) if (d[(b * n + a) * 4] !== k) return false;
  return true;
}

/** The 200 m tiles over the town (inside the moat), or over sweep cells (their real boxes warped onto the mini map). */
export function tilesOf(m, cells = []) {
  const B = m.boundary;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < B.length; i += 2) { x0 = Math.min(x0, B[i]); x1 = Math.max(x1, B[i]); y0 = Math.min(y0, B[i + 1]); y1 = Math.max(y1, B[i + 1]); }
  const boxes = cells.map((c) => {
    const [a, b, c2, d] = cellBox(c.toUpperCase()), P = [[a, b], [c2, b], [a, d], [c2, d]].map(([x, y]) => warp(x, y));
    return [Math.min(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[0])), Math.max(...P.map((p) => p[1]))];
  });
  const out = [];
  for (let cy = y1 - TILE / 2; cy > y0 - TILE / 2; cy -= TILE) for (let cx = x0 + TILE / 2; cx < x1 + TILE / 2; cx += TILE) {
    if (boxes.length && !boxes.some(([a, b, c, d]) => cx + TILE / 2 > a && cx - TILE / 2 < c && cy + TILE / 2 > b && cy - TILE / 2 < d)) continue;
    out.push({ key: `${Math.round(cx)},${Math.round(cy)}`, cx, cy });
  }
  return out;
}

/**
 * The map data lying in a tile (and 20 m round it), as a string to hash: what is drawn there can only change with it.
 * An object counts when its outline's box (widened by half its width) overlaps, not only when one of its points is in:
 * a road whose two points lie either side of the tile draws across it. The layers kept in an object ({ polys, lines } of
 * the water) count too. (B143 复发 r10: a cache kept 154 tiles unredrawn through round 8 and hid real findings.)
 */
export function tileData(m, t, pad = 20) {
  const x0 = t.cx - TILE / 2 - pad, x1 = t.cx + TILE / 2 + pad, y0 = t.cy - TILE / 2 - pad, y1 = t.cy + TILE / 2 + pad;
  const parts = [];
  const flatIn = (a, r = 0) => {
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (let i = 0; i + 1 < a.length; i += 2) { ax = Math.min(ax, a[i]); bx = Math.max(bx, a[i]); ay = Math.min(ay, a[i + 1]); by = Math.max(by, a[i + 1]); }
    return bx + r >= x0 && ax - r <= x1 && by + r >= y0 && ay - r <= y1;
  };
  const layer = (k, v) => {
    if (v.length && typeof v[0] === 'number') {
      // A flat list of unknown stride (the infill boxes, …): every number pair inside, with the 8 numbers after it.
      for (let i = 0; i + 1 < v.length; i += 2) if (v[i] >= x0 && v[i] <= x1 && v[i + 1] >= y0 && v[i + 1] <= y1) parts.push(k, v.slice(i, i + 8).join(','));
      return;
    }
    v.forEach((o, i) => {
      const p = Array.isArray(o) ? o : o && Array.isArray(o.p) ? o.p : o && typeof o.x === 'number' ? [o.x, o.y] : null;
      if (p && typeof p[0] === 'number' && flatIn(p, typeof o?.w === 'number' ? o.w / 2 + 3 : 0)) parts.push(k, i, JSON.stringify(o));
    });
  };
  for (const [k, v] of Object.entries(m)) {
    if (['meta', 'names', 'signTexts', 'kitTexts', 'signLooks', 'bounds', 'spawn'].includes(k)) continue;
    if (Array.isArray(v)) layer(k, v);
    else if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) if (Array.isArray(v2)) layer(`${k}.${k2}`, v2);
  }
  return parts.join('|');
}

/**
 * What the game's own code is (and this script's): a change there may change any tile. Every file under src (the
 * roof rules are a .json the buildings import, B143 复发), the packages' lock (three, vite) and the judging scripts.
 */
export function codeHash(ROOT) {
  const h = createHash('sha1');
  const walk = (dir) => { for (const f of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = join(dir, f.name); if (f.isDirectory()) walk(p); else h.update(f.name).update(readFileSync(p)); } };
  walk(join(ROOT, 'src'));
  // And this check's own way of judging.
  for (const f of ['package-lock.json', 'scripts/surface-diff.mjs', 'scripts/lib/surfaceDiff.mjs', 'scripts/lib/topDown.mjs']) if (existsSync(join(ROOT, f))) h.update(readFileSync(join(ROOT, f)));
  return h.digest('hex');
}

/** A tile's disagreeing points (away from the edges between kinds) joined into patches of one meant/drawn pair. */
export function patches(d, cx, cy) {
  const n = TILE / STEP, bad = new Int16Array(n * n).fill(-1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const o = (j * n + i) * 4, meant = d[o];
    if (!meant || meant === 9) continue;
    const drawn = drawnKind(d[o + 1], d[o + 2], d[o + 3]);
    if (wrong(meant, drawn) && interior(d, n, i, j)) bad[j * n + i] = meant * 10 + drawn;
  }
  const out = [], seen = new Uint8Array(n * n);
  for (let s = 0; s < n * n; s++) {
    if (bad[s] < 0 || seen[s]) continue;
    const pair = bad[s], stack = [s], cells = [];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % n, j = (c - i) / n;
      cells.push(c);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const ii = i + a, jj = j + b, q = jj * n + ii;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n && !seen[q] && bad[q] === pair) { seen[q] = 1; stack.push(q); }
      }
    }
    const area = cells.length * STEP * STEP;
    if (area < AREA) continue;
    const x = cells.reduce((t, c) => t + (c % n), 0) / cells.length, y = cells.reduce((t, c) => t + Math.floor(c / n), 0) / cells.length;
    out.push({ x: Math.round(cx - TILE / 2 + (x + 0.5) * STEP), y: Math.round(cy - TILE / 2 + (y + 0.5) * STEP), area: +area.toFixed(1), meant: Math.floor(pair / 10), drawn: pair % 10 });
  }
  return out;
}


/** The cache of the last runs and the whitelisted findings (known-spots.json, cat surface-<meant>-<drawn>). */
export const CACHE = (root) => join(root, 'data/cache/surface-diff/tiles.json');
export function knownSpots(root) {
  return JSON.parse(readFileSync(join(root, 'scripts/known-spots.json'), 'utf8')).spots.filter((k) => k.cat.startsWith('surface-'));
}
export const isKnown = (known, f) => known.some((k) => k.cat === `surface-${f.meant}-${f.drawn}` && Math.hypot(k.x - f.x, k.y - f.y) <= 3);

/**
 * For the sweep gate: a cell's tiles as the last run left them. Problems: a tile not run on the current data and code
 * (run `node scripts/surface-diff.mjs <格>`), a finding not on the whitelist.
 */
export function cellSurface(root, cell) {
  const m = JSON.parse(readFileSync(join(root, 'public/data/suzhou-mini.json'), 'utf8'));
  const cache = existsSync(CACHE(root)) ? JSON.parse(readFileSync(CACHE(root), 'utf8')) : {};
  const code = codeHash(root), known = knownSpots(root), problems = [];
  let stale = 0;
  for (const t of tilesOf(m, [cell])) {
    const hash = createHash('sha1').update(code).update(tileData(m, t)).digest('hex').slice(0, 12);
    if (cache[t.key]?.hash !== hash) { stale++; continue; }
    for (const f of cache[t.key].found) if (!isKnown(known, f)) problems.push(`${cell} 俯视像素核对：(${f.x},${f.y}) ${f.area} m² 数据是${MEANT[f.meant]}，画成${DRAWN[f.drawn]}`);
  }
  if (stale) problems.unshift(`${cell} 俯视像素核对：${stale} 块没对着现在的数据和代码跑过（node scripts/surface-diff.mjs ${cell}）`);
  return problems;
}
