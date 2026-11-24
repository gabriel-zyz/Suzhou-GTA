// Each part's result, saved (generator-split.md 第一步第 4 条): STAGES=1 node scripts/build-mini.mjs writes, after each
// part of scripts/gen/, data/cache/stages/<nn>-<part>.json with a hash of every name the part gave and of the shared
// lists (SHARED) as they stand then; STAGES=items adds a short hash of each entry of the lists, so a change can be
// counted and placed. Two runs (one with a change) compared by scripts/stage-diff.mjs say which part a change first
// shows in. Only reads: the map is the same with it on or off. STAGES_DIR=<dir> writes elsewhere (a try's run).
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The lists more than one part changes (generator-split.md 第一步第 3 条), hashed after every part. */
export const SHARED = ['names', 'kept', 'green', 'plazas', 'outBuildings', 'outHouses', 'occ'];

/** Feeds a value into the hash `h` in a fixed form: Maps, Sets and typed arrays by content, a cycle as a mark. */
function feed(h, v, seen) {
  if (v === null || typeof v !== 'object') {
    h.update(typeof v === 'function' ? 'ƒ' : typeof v === 'number' ? `n${Object.is(v, -0) ? '-0' : v}` : `${(typeof v)[0]}${String(v)}`);
    h.update('\u0001');
    return;
  }
  if (seen.has(v)) { h.update('↺\u0001'); return; }
  seen.add(v);
  if (ArrayBuffer.isView(v)) { h.update(`T${v.constructor.name}${v.length}:`); h.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); }
  else if (v instanceof ArrayBuffer) { h.update('B:'); h.update(new Uint8Array(v)); }
  else if (v instanceof Map) { h.update('M['); for (const [k, x] of v) { feed(h, k, seen); feed(h, x, seen); } h.update(']'); }
  else if (v instanceof Set) { h.update('S['); for (const x of v) feed(h, x, seen); h.update(']'); }
  else if (Array.isArray(v)) { h.update('['); for (const x of v) feed(h, x, seen); h.update(']'); }
  else { h.update('{'); for (const k of Object.keys(v)) { h.update(`${k}:`); feed(h, v[k], seen); } h.update('}'); }
  seen.delete(v);
  h.update('\u0001');
}
const hashOf = (v) => { const h = createHash('sha1'); feed(h, v, new Set()); return h.digest('hex'); };

/** A rough place for an entry (its first number pair), to say where changed entries are. */
function placeOf(v) {
  if (!v || typeof v !== 'object') return null;
  for (const k of ['c', 'p', 'pts', 'ring', 'at', 'x']) {
    let x = v[k];
    if (k === 'x' && typeof x === 'number' && typeof v.y === 'number') return [Math.round(x), Math.round(v.y)];
    while (Array.isArray(x) && Array.isArray(x[0])) x = x[0];
    if (Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'number') return [Math.round(x[0]), Math.round(x[1])];
  }
  return null;
}

/** null when STAGES is not set; else a function (n, name, given, soFar) writing part n's file. */
export function stageDumper() {
  const mode = process.env.STAGES;
  if (!mode) return null;
  const dir = process.env.STAGES_DIR || 'data/cache/stages';
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const items = mode === 'items';
  return (n, name, given, soFar) => {
    const out = { part: name, given: {}, shared: {} };
    for (const k of Object.keys(given)) {
      // (Not the run's own: where it writes, and the stamp with the time in the map's meta.)
      if (k === 'OUT' || k === 'BUILD_CODE') continue;
      const v = given[k];
      out.given[k] = hashOf(v?.meta?.build ? { ...v, meta: { ...v.meta, build: null } } : v);
    }
    for (const k of SHARED) {
      if (!(k in soFar)) continue;
      const v = soFar[k];
      const e = { hash: hashOf(v) };
      const list = Array.isArray(v) ? v : v instanceof Map ? [...v] : null;
      if (list) {
        e.length = list.length;
        if (items) e.items = list.map((x) => { const p = placeOf(Array.isArray(x) && v instanceof Map ? x[1] : x); return p ? [hashOf(x).slice(0, 10), p] : [hashOf(x).slice(0, 10)]; });
      }
      out.shared[k] = e;
    }
    writeFileSync(join(dir, `${String(n).padStart(2, '0')}-${name}.json`), JSON.stringify(out));
  };
}
