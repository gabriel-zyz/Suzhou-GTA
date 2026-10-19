// A long run of the game, to see whether it grows heavier the longer it is played (ROADMAP phase 5
// acceptance; ISSUES F14): headless Chrome on the real GPU, the player walking and sprinting about and
// sent to the next stop of the T-key tour every minute, and every minute the JS heap after a forced
// garbage collection, the GPU's geometries and textures, the frame times, and what is about (traffic,
// people, parked and loose vehicles, bodies down).
//
//   node scripts/soak.mjs [minutes]      (default 30; SIZE default 1280x800, DPR default 2)
//
// Prints a line a minute and a summary: how much each grew from minute 2 to the end.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const DPR = Number(process.env.DPR ?? 2);
const MINUTES = Number(process.argv[2] ?? 30);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Inspector.targetCrashed') console.error('页面崩溃了');
    if (msg.method === 'Runtime.exceptionThrown') console.error('页面报错：', msg.params.exceptionDetails?.exception?.description?.split('\n').slice(0, 4).join(' | ') ?? msg.params.exceptionDetails?.text);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    }
  };
  return {
    send: (method, params = {}, sessionId) => new Promise((res, rej) => {
      pending.set(++id, { res, rej });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    }),
    close: () => ws.close(),
  };
}

/** Frame times since the last read, and what is about now. */
const SAMPLE = `(() => {
  const g = window.__game, t = (window.__frames ?? []).splice(0).sort((a, b) => a - b);
  const q = (p) => +(t[Math.min(t.length - 1, Math.floor(t.length * p))] ?? 0).toFixed(1);
  const m = g.renderer.info.memory;
  return {
    heap: Math.round(performance.memory.usedJSHeapSize / 1048576), geo: m.geometries, tex: m.textures,
    fps: +(t.length / (t.reduce((s, x) => s + x, 0) / 1000 || 1)).toFixed(1), p50: q(0.5), p95: q(0.95), hitches: t.filter((x) => x > 33.4).length,
    cars: g.traffic.agents.length, peds: g.crowd.peds.length, fleet: g.fleet.vehicles?.length ?? null, loose: g.loose?.length ?? null,
    calls: g.renderer.info.render.calls, scene: g.scene.children.length,
  };
})()`;

const server = await createServer({ root: ROOT, server: { port: 5196, strictPort: false, watch: null, hmr: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'suzhou-soak-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--enable-precise-memory-info',
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${W},${H}`, 'about:blank',
], { stdio: 'ignore' });
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    const f = join(profile, 'DevToolsActivePort');
    if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0];
  }
  if (!port) throw new Error('Chrome 没有打开调试端口');
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await cdp(webSocketDebuggerUrl);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const key = (code, k, vk, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Page.enable');
  await send('Inspector.enable');
  await send('HeapProfiler.enable');
  await send('Runtime.enable');
  // In front and focused, or Chrome stops drawing it a minute in as a background tab.
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}?force` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  await sleep(6000);
  await evaluate(`(() => { window.__frames = []; let last = performance.now(); const f = () => { const n = performance.now(); window.__frames.push(n - last); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); return true; })()`);
  const tour = await evaluate('window.__game.tour.map((t) => t.name)');
  const rows = [];
  const t0 = Date.now();
  for (let min = 1; min <= MINUTES; min++) {
    // A minute about the place: to the next sight, then walking, sprinting and turning.
    await evaluate(`window.__game.teleportTo(${JSON.stringify(tour[min % tour.length])})`);
    await key('KeyW', 'w', 87, true);
    for (let s = 0; s < 6; s++) {
      if (s % 2) await key('ShiftLeft', 'Shift', 16, true); else await key('ShiftLeft', 'Shift', 16, false);
      const turn = s % 3 === 0 ? ['KeyA', 'a', 65] : ['KeyD', 'd', 68];
      await key(...turn, true);
      await sleep(1500);
      await key(...turn, false);
      await sleep(8500);
    }
    for (const [c, k, vk] of [['ShiftLeft', 'Shift', 16], ['KeyW', 'w', 87]]) await key(c, k, vk, false);
    const s = await evaluate(SAMPLE);
    await send('HeapProfiler.collectGarbage');
    s.gcHeap = await evaluate('Math.round(performance.memory.usedJSHeapSize / 1048576)');
    s.min = min;
    s.at = tour[min % tour.length];
    rows.push(s);
    console.log(JSON.stringify(s));
  }
  const a = rows[Math.min(1, rows.length - 1)], b = rows[rows.length - 1];
  console.log(`\n${MINUTES} 分钟（实际 ${((Date.now() - t0) / 60000).toFixed(1)}）：回收后堆 ${a.gcHeap} → ${b.gcHeap} MB，几何 ${a.geo} → ${b.geo}，贴图 ${a.tex} → ${b.tex}，帧率 ${a.fps} → ${b.fps}，95 分位 ${a.p95} → ${b.p95} ms`);
  console.log(`回收后堆最高 ${Math.max(...rows.map((r) => r.gcHeap))} MB，最低 ${Math.min(...rows.slice(1).map((r) => r.gcHeap))} MB`);
  browser.close();
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
