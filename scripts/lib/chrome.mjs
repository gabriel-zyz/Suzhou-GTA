// Where Chrome is and how to start it for the scripts that drive the game headless (shot.mjs,
// fps-compare.mjs, check.mjs, ...): on the Mac the real GPU through Metal; on Linux (a cloud session
// with no GPU, ISSUES T24) ANGLE on SwiftShader, which renders in software but draws exactly the same
// picture, so screenshots and draw-call counts are good while frame times only compare with each other.

import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
  process.on('exit', () => { for (const l of live) { killGroup(l.chrome.pid, 'SIGKILL'); rmAll(l.dirs); } dropGpuLock(); });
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
  takeGpuLock();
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
    if (!live.size) dropGpuLock();
    try { watcher.kill('SIGKILL'); } catch {}
  })();
  return { chrome, profile, close };
}

// ---- One headless Chrome on the machine at a time (ISSUES T71 复发 12-11) ----
// Two at once on the Mac's GPU (a shot.mjs run beside check.mjs's surface-diff) stalled the shots for 35 minutes
// with nothing on screen. launchChrome() now waits for another process's Chrome to close first, printing who it
// waits on each minute. A holder that is gone is taken over; one that is our own ancestor (check.mjs whose child
// starts a Chrome while its own is open) does not block. Not a name starting suzhou-: sweepStaleProfiles would take it.
const GPU_LOCK = join(tmpdir(), 'chrome-gpu-lock-suzhou');
let lockHeld = false;
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function isAncestor(pid) {
  try {
    for (let p = process.ppid, n = 0; p > 1 && n < 32; n++) {
      if (p === pid) return true;
      p = +execSync(`ps -o ppid= -p ${p}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    }
  } catch {}
  return false;
}
function takeGpuLock() {
  if (lockHeld || process.env.CHROME_NO_LOCK) return;
  const t0 = Date.now();
  let said = -1;
  for (;;) {
    try { mkdirSync(GPU_LOCK); writeFileSync(join(GPU_LOCK, 'pid'), `${process.pid}\n${process.argv.slice(1).join(' ').slice(0, 200)}`); lockHeld = true; return; } catch {}
    let pid = 0, what = '';
    try { [pid, what] = readFileSync(join(GPU_LOCK, 'pid'), 'utf8').split('\n'); pid = +pid; } catch {}
    if (pid && (pid === process.pid || isAncestor(pid))) return;
    if (!pid ? Date.now() - (statSync(GPU_LOCK, { throwIfNoEntry: false })?.mtimeMs ?? 0) > 5000 : !pidAlive(pid)) { rmSync(GPU_LOCK, { recursive: true, force: true }); continue; }
    const min = Math.floor((Date.now() - t0) / 60e3);
    if (min !== said) { said = min; console.error(`[chrome] 等另一个无头 Chrome 关掉（pid ${pid}：${what}），已等 ${min} 分钟`); }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
  }
}
function dropGpuLock() {
  if (!lockHeld) return;
  lockHeld = false;
  try { if (+readFileSync(join(GPU_LOCK, 'pid'), 'utf8').split('\n')[0] === process.pid) rmSync(GPU_LOCK, { recursive: true, force: true }); } catch {}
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

/**
 * A DevTools-protocol client on Chrome's websocket: { send(method, params, sessionId), close() }. Every call fails
 * after CDP_TIMEOUT_S seconds (default 300) and all calls fail when the socket closes, so a Chrome whose GPU hangs
 * stops the script with an error instead of waiting for ever (12-11: surface-diff sat 12 h on one call, ISSUES T71).
 */
export async function cdp(url, timeoutMs = (+process.env.CDP_TIMEOUT_S || 300) * 1000) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  const failAll = (why) => { for (const { rej, timer } of pending.values()) { clearTimeout(timer); rej(new Error(why)); } pending.clear(); };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej, timer } = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) for (const fn of listeners) fn(msg);
  };
  ws.onclose = () => failAll('Chrome 的调试连接断了');
  return {
    get connected() { return ws.readyState === WebSocket.OPEN; },
    on: (fn) => listeners.push(fn),
    send: (method, params = {}, sessionId) => new Promise((res, rej) => {
      if (ws.readyState !== WebSocket.OPEN) return rej(new Error('Chrome 的调试连接已关闭'));
      const n = ++id;
      const timer = setTimeout(() => {
        pending.delete(n);
        rej(new Error(`Chrome 在 ${timeoutMs / 1000} s 内没回 ${method}（显卡卡住？见 ISSUES T71；CDP_TIMEOUT_S 可调）`));
      }, timeoutMs);
      pending.set(n, { res, rej, timer });
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
    }),
    close: () => { listeners.length = 0; ws.onclose = null; failAll('已关闭'); ws.close(); },
  };
}
