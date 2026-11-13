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

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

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
