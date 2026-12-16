// One generation at a time, and the checks only on the data of one generation (ISSUES T45).
//
// build-world writes data/suzhou-core.json, build-mini the warp (data/cache/warp-mini.json) and public/data/suzhou-mini.json;
// frontage-check, roadCheck and the sweep gate read all three. 11-12 two sub-agents ran both scripts by turns and the three
// files came from three different runs: B3's tables read twenty-odd rows wrong that were right on any one run's data.
//   - buildLock(root, script): data/cache/build.lock, { pid, script, since }; a lock whose pid is gone is cleared. Both
//     generators take it at their start and drop it on exit; a second one stops at once and says who holds it.
//   - writeAtomic(file, data): to a temporary file and renamed over, so no reader sees half a file.
//   - build-mini puts { warpKey, coreHash } of the run into the compact map's meta.build; miniWarp.mjs dataMismatch
//     compares them with the warp file and the core file the checks read, and the checks refuse when they differ.

//   - generatorCode(root): build-mini's own code — the closure of its local imports, static and dynamic, each file's sha1
//     with whole-line comments and blank lines left out — { hash, files }, the checks' files (CHECK_ONLY) hashed apart
//     ({ checks, checkHash }); build-mini stores it as meta.build.code and miniWarp.mjs codeMismatch names the generator
//     files changed since (R9, ISSUES T52: round 8 checked data a changed generator had not made), checkCodeChanged the
//     checks' (printed only, T54). tableHashes(root): each 现实表 and 路面表's sha1, stored beside it and only printed when changed.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

export const LOCK = 'data/cache/build.lock';

export const sha1 = (data) => createHash('sha1').update(data).digest('hex');

/** Written to `${file}.tmp-<pid>` and renamed over `file`. */
export function writeAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

/** Who holds the build lock now ({ pid, script, since }), or null; a dead holder's lock is removed. */
export function lockHolder(root) {
  const f = join(root, LOCK);
  if (!existsSync(f)) return null;
  let h = null;
  try { h = JSON.parse(readFileSync(f, 'utf8')); } catch { /* half-written or junk: treated as dead */ }
  if (h && Number.isInteger(h.pid) && alive(h.pid)) return h;
  rmSync(f, { force: true });
  return null;
}

/**
 * Takes data/cache/build.lock for this process (released on exit), or exits 3 saying who holds it. A lock left by a
 * process that is gone is cleared first.
 */
export function buildLock(root, script) {
  const f = join(root, LOCK);
  mkdirSync(dirname(f), { recursive: true });
  for (let tries = 0; tries < 3; tries++) {
    const h = lockHolder(root);
    if (h) {
      console.error(`[lock] 另一次生成在跑：pid ${h.pid}（${h.script}，${h.since} 起），等它跑完再生成（${LOCK}）`);
      process.exit(3);
    }
    try {
      writeFileSync(f, JSON.stringify({ pid: process.pid, script, since: new Date().toISOString() }), { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    const release = () => {
      try { if (JSON.parse(readFileSync(f, 'utf8')).pid === process.pid) rmSync(f, { force: true }); } catch { /* gone */ }
    };
    process.on('exit', release);
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { release(); process.exit(130); });
    return;
  }
  console.error(`[lock] 拿不到 ${LOCK}`);
  process.exit(3);
}

/** A source file's sha1 without its whole-line comments and blank lines (a comment edited doesn't make the data stale). */
const codeSha = (src) => sha1(src.split(/\r?\n/).filter((l) => { const t = l.trim(); return t && !t.startsWith('//') && !t.startsWith('/*') && !t.startsWith('*'); }).join('\n'));

/**
 * The checks' files: what build-mini imports only after the map is written (the invariants' diff, the 回退 check, the
 * corner clashes) and what only the checks import (the lints, surface-diff). Their code is hashed apart (`checkHash`):
 * a check edited is printed, not a stale map (T54: round 9 had to regenerate for edits to the checks alone).
 * frontageCheck and roadCheck stay the generator's: build-mini lays lamps and settles faces by them before writing.
 */
export const CHECK_ONLY = new Set(['scripts/lib/frontageLint.mjs', 'scripts/lib/roadLint.mjs', 'scripts/lib/surfaceDiff.mjs',
  'scripts/lib/invariantDiff.mjs', 'scripts/lib/tableConflicts.mjs', 'scripts/lib/sweepGate.mjs',
  // (新口径 T57: the hard/soft grading and what it reads, printed by build-mini only after the map is written.)
  // (landmarks.mjs left the list in 丁1c, B170: the generator keeps the lane walls off the landmarks' ranges with it.)
  // (emptyFrontage.mjs left it in B263: the generator fills the empty frontage it finds, fillFrontage.mjs.)
  'scripts/lib/rowGrade.mjs', 'scripts/lib/oneWays.mjs']);

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
const hashOf = (files) => sha1(Object.entries(files).map(([f, h]) => `${f} ${h}`).join('\n'));
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/**
 * build-mini's code: the closure of its relative imports (static, dynamic, bare) without the checks' files,
 * { hash, files: { path: sha1 }, checks: { path: sha1 } (CHECK_ONLY and what only they import), checkHash, leaks }.
 * `leaks`: a generator file importing a check's file ('a -> b'), so a check's code would shape the data; build-mini's
 * own dynamic imports after it writes the map (`writeAtomic(OUT`) are the one exception.
 */
export function generatorCode(root, entry = 'scripts/build-mini.mjs') {
  const files = {}, checks = {}, leaks = [], todo = [entry], checkTodo = [];
  const sources = {};
  const read = (f) => { if (!(f in sources)) { try { sources[f] = readFileSync(join(root, f), 'utf8'); } catch { sources[f] = null; } } return sources[f]; };
  while (todo.length) {
    const f = todo.pop();
    if (f in files) continue;
    const src = read(f);
    if (src === null) continue;
    files[f] = codeSha(src);
    const written = f === entry ? src.indexOf('writeAtomic(OUT') : -1;
    for (const m of src.matchAll(IMPORT_RE)) {
      const to = posix.normalize(posix.join(posix.dirname(f), m[1]));
      if (!CHECK_ONLY.has(to)) { todo.push(to); continue; }
      checkTodo.push(to);
      if (!(written >= 0 && m.index > written && /^import\s*\(/.test(m[0]))) leaks.push(`${f} -> ${to}`);
    }
  }
  while (checkTodo.length) {
    const f = checkTodo.pop();
    if (f in checks || f in files) continue;
    const src = read(f);
    if (src === null) continue;
    checks[f] = codeSha(src);
    for (const m of src.matchAll(IMPORT_RE)) checkTodo.push(posix.normalize(posix.join(posix.dirname(f), m[1])));
  }
  const gen = sorted(files), chk = sorted(checks);
  return { hash: hashOf(gen), files: gen, checks: chk, checkHash: hashOf(chk), leaks: [...new Set(leaks)] };
}

/** Each table under docs/sweep (现实表, 路面表) and its sha1. */
export function tableHashes(root) {
  const dir = join(root, 'docs/sweep'), out = {};
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.tsv')).sort()) out[f] = sha1(readFileSync(join(dir, f)));
  return out;
}
