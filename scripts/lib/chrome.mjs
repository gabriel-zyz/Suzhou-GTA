// Where Chrome is and how to start it for the scripts that drive the game headless (shot.mjs,
// fps-compare.mjs, check.mjs, ...): on the Mac the real GPU through Metal; on Linux (a cloud session
// with no GPU, ISSUES T24) ANGLE on SwiftShader, which renders in software but draws exactly the same
// picture, so screenshots and draw-call counts are good while frame times only compare with each other.

import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';

const MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LINUX = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

export const CHROME = process.env.CHROME ?? (platform() === 'darwin' ? MAC : LINUX.find((p) => existsSync(p)) ?? LINUX[0]);

/** The GPU flags for this platform (append the window size and the rest after). */
export function gpuFlags() {
  if (platform() === 'darwin') return ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
  // Software WebGL2 through ANGLE's Vulkan backend on SwiftShader; --no-sandbox because containers
  // usually run as root without user namespaces.
  return ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'];
}

// ---- Throwaway Chrome profiles (ISSUES T16 复发 11-27) ----
// Every headless run gets a fresh --user-data-dir in the system temp dir (~170 MB once the game has loaded).
// They used to pile up (117 dirs, 7.9 GB in four days) three ways: scripts that never removed the dir
// (traffic-rec and the ad-hoc copies of it); runs killed by a timeout or ^C before their `finally`; and
// Chrome's child processes writing Default/Cache back after the rm, because only the main process was killed.
// launchChrome() covers all three: Chrome gets its own process group and the whole group is killed; the dir
// goes on close(), on exit, on SIGINT/SIGTERM/SIGHUP; and a small shell watcher outside node removes it if
// node itself is kill -9'd. Write any new headless script, ad-hoc ones too, with launchChrome, never a bare
// mkdtempSync + spawn.

const live = new Set();
let hooked = false;
const killGroup = (pid, sig) => { try { process.kill(-pid, sig); return true; } catch { try { process.kill(pid, sig); } catch {} return false; } };
const groupAlive = (pid) => { try { process.kill(-pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rmAll = (dirs) => { for (const d of dirs) try { rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {} };

function hookExit() {
  if (hooked) return;
  hooked = true;
  // Synchronous on exit (process.exit included): kill the groups and remove the dirs; the watcher removes
  // anything a dying child wrote afterwards.
  process.on('exit', () => { for (const l of live) { killGroup(l.chrome.pid, 'SIGKILL'); rmAll(l.dirs); } });
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(sig, () => { if (live.size) console.error(`\n[chrome] 收到 ${sig}，关掉浏览器、删临时目录`); process.exit(code); });
  }
}

/**
 * Start Chrome on a fresh temp profile. `prefix` names it ('suzhou-shot-' …); `args` are every flag except
 * --user-data-dir (headless, GPU flags, window size, start URL). `extraDirs` are more temp dirs (frames …)
 * to remove with it. Returns { chrome, profile, close }: await close() when done; it is also run on exit
 * and on ^C/kill, so a forgotten or skipped close() still leaves nothing behind.
 */
export function launchChrome(prefix, args, { extraDirs = [] } = {}) {
  sweepStaleProfiles();
  const profile = mkdtempSync(join(tmpdir(), prefix));
  const chrome = spawn(CHROME, [`--user-data-dir=${profile}`, ...args], { stdio: 'ignore', detached: true });
  const dirs = [profile, ...extraDirs];
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const watcher = spawn('/bin/sh', ['-c',
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 2; done; kill -TERM -${chrome.pid} 2>/dev/null; sleep 3; kill -KILL -${chrome.pid} 2>/dev/null; sleep 1; rm -rf ${dirs.map(q).join(' ')}`,
  ], { detached: true, stdio: 'ignore' });
  watcher.unref();
  const entry = { chrome, dirs };
  live.add(entry);
  hookExit();
  let closing = null;
  const close = () => closing ??= (async () => {
    killGroup(chrome.pid, 'SIGTERM');
    for (let i = 0; i < 30 && groupAlive(chrome.pid); i++) await sleep(100);
    killGroup(chrome.pid, 'SIGKILL');
    for (let i = 0; i < 30 && groupAlive(chrome.pid); i++) await sleep(100);
    rmAll(dirs);
    live.delete(entry);
    try { watcher.kill('SIGKILL'); } catch {}
  })();
  return { chrome, profile, close };
}

let swept = false;
/**
 * Remove suzhou-* temp dirs that no running process names on its command line and that have not been touched
 * for 6 hours: what older versions, killed runs and hand-written scripts left. Runs once per process, on
 * import of this module (so ad-hoc scripts that only import CHROME/gpuFlags clean up too). Never throws.
 */
export function sweepStaleProfiles({ maxAgeMs = 6 * 3600e3, log = false } = {}) {
  if (swept) return [];
  swept = true;
  const removed = [];
  try {
    const dirs = readdirSync(tmpdir()).filter((d) => d.startsWith('suzhou-'));
    if (!dirs.length) return removed;
    const ps = execSync('ps -axww -o command', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    for (const d of dirs) {
      const p = join(tmpdir(), d);
      try {
        if (ps.includes(d)) continue;
        if (Date.now() - statSync(p).mtimeMs < maxAgeMs) continue;
        rmSync(p, { recursive: true, force: true });
        removed.push(p);
      } catch {}
    }
    if (log && removed.length) console.error(`[chrome] 删了 ${removed.length} 个残留的临时目录`);
  } catch {}
  return removed;
}
sweepStaleProfiles();
