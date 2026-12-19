// How smoothly the game runs next to Taipei Rush, under the same conditions: each opened in the same
// headless Chrome on the real GPU, at the same window size and pixel density, the player walking and
// then sprinting while the time between animation frames is recorded (ISSUES F9, T18).
//
//   node scripts/fps-compare.mjs [ours|taipei|both] [runs]
//     SIZE (env): default 1280x800; DPR: default 2 (a Retina screen); DURATION: default 12;
//     QUERY: more URL parameters for this game (prof: where its frame time goes, ?prof in main.ts),
//     e.g. QUERY=quality=low for a picture tier (quality.ts, ISSUES F15);
//     PROFILE (env): a file to save the CPU profile of the walk to (.cpuprofile, opens in Chrome's
//     DevTools), and the functions taking the most time printed (ISSUES F16);
//     URL (env): measure this address of the game instead of a local dev server, e.g. the deployed
//     https://suzhou-gta.vercel.app/ (the production build players get, ISSUES X4);
//     HOOK, REPORT (env): JS run in the game before the walk (to count or trace something) and after
//     it (its value printed as JSON);
//     NETWORK (env): the page's download limited to this many Mbit/s, 40 ms latency, from the first request (how long a
//                    player on an ordinary line waits for the town: the garden models, ISSUES B222).
//     THROTTLE (env): slow the page's CPU this many times once loaded (an ordinary computer, ISSUES F21).
//     SETTLE (env): seconds to wait after loading before recording (default 6; longer where the first
//     frames are slow, as with STUBGL on a machine without a GPU).
//     STUBGL=1 (env): every WebGL call made a no-op once loaded, so a frame costs only the main thread's
//     own work (the game, and three.js's traversal, sorting and draw submission): for a machine without
//     a GPU, where SwiftShader takes seconds a frame (a cloud session, ISSUES T24). Nothing is drawn.
//
// Prints for each: frames a second, the 50th / 95th / 99th percentile and the longest frame (ms), and
// how many frames took over 33 ms (a visible hitch); the JS heap before and after, and the resident
// memory of Chrome's graphics and page processes at the end (procMB, MB; the textures and buffers are
// in the graphics process).

import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
import { CHROME, gpuFlags, launchChrome } from './lib/chrome.mjs';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const DPR = Number(process.env.DPR ?? 2);
const SECONDS = Number(process.env.DURATION ?? 12);
const which = process.argv[2] ?? 'both';
const runs = Number(process.argv[3] ?? 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Inspector.targetCrashed') console.error('页面崩溃了');
    if (msg.method) listeners.get(`${msg.method}|${msg.sessionId ?? ''}`)?.(msg.params);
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
    on: (method, sessionId, fn) => listeners.set(`${method}|${sessionId ?? ''}`, fn),
    close: () => ws.close(),
  };
}

/** Every WebGL2 call that isn't a query made a no-op (STUBGL): what is left is the main thread's own work. */
const STUB_GL = `(() => {
  const p = WebGL2RenderingContext.prototype;
  let n = 0;
  for (const k of Object.getOwnPropertyNames(p)) {
    const d = Object.getOwnPropertyDescriptor(p, k);
    if (!d || typeof d.value !== 'function' || k === 'constructor') continue;
    // Queries stay (three.js reads them); so do the shader and program calls, cheap and needed for a
    // program compiled after this point to link (or three.js logs an error for every material).
    if (/^(get|is|check|create|fence|client|make|shader|compile|attach|detach|link|validate|bindAttribLocation|useProgram|delete)/.test(k)) continue;
    p[k] = function () {};
    n++;
  }
  return n;
})()`;

/** Starts collecting frame times in the page; `stop()` there returns them. */
const RECORD = `(() => {
  const times = []; let last = performance.now(), on = true;
  const f = (t) => { const now = performance.now(); times.push(now - last); last = now; if (on) requestAnimationFrame(f); };
  requestAnimationFrame(f);
  window.__stopFrames = () => { on = false; return times; };
  return true;
})()`;

function summary(times) {
  if (times.length < 8) throw new Error(`只录到 ${times.length} 帧（页面没在画，或一帧就要几秒）`);
  const t = times.slice(5).sort((a, b) => a - b);
  const total = times.slice(5).reduce((s, x) => s + x, 0);
  const q = (p) => t[Math.min(t.length - 1, Math.floor(t.length * p))];
  return { fps: +(t.length / (total / 1000)).toFixed(1), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), max: +t[t.length - 1].toFixed(1), hitches: t.filter((x) => x > 33.4).length, frames: t.length };
}

async function measure(browser, name, url, start) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  // Given up on after 30 s (a page reloading under it would otherwise leave it waiting for good).
  const evaluate = async (expression) => {
    const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), sleep(30000).then(() => null)]);
    if (r) return r.result.value;
    // Frozen, or only this call lost? A screenshot and the simplest sum tell.
    const shot = await Promise.race([send('Page.captureScreenshot', { format: 'jpeg', quality: 50 }).then(() => 'screenshot ok'), sleep(10000).then(() => 'screenshot timed out')]);
    const sum = await Promise.race([send('Runtime.evaluate', { expression: '1+1', returnByValue: true }).then((x) => `1+1 = ${x.result.value}`), sleep(10000).then(() => '1+1 timed out')]);
    throw new Error(`页面没有回应：${expression.slice(0, 60)}; ${shot}; ${sum}`);
  };
  const key = (code, k, vk, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Page.enable');
  await send('Inspector.enable');
  await send('Runtime.enable');
  // Errors thrown in the page (a frame loop that died would otherwise read as "no frames").
  const errors = [];
  browser.on('Runtime.exceptionThrown', sessionId, (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  if (process.env.NETWORK) {
    const rate = Number(process.env.NETWORK) * 125000;
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: rate, uploadThroughput: rate / 4 });
  }
  const navAt = Date.now();
  await send('Page.navigate', { url });
  // In front and focused, or Chrome holds back its animation frames as a background tab once the
  // keys go in (as soak.mjs, ISSUES F14, F15).
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // THROTTLE (env): the page's CPU slowed this many times (Chrome's own throttling), standing in for an
  // ordinary computer (ISSUES F21); the loading isn't slowed.
  await start(evaluate);
  // How long the player waits: from opening the address to the town standing (and the page's own marks, if it keeps any).
  const loadMs = Date.now() - navAt;
  const loadMarks = await evaluate(`window.__loadMarks ?? null`).catch(() => null);
  if (process.env.THROTTLE) await send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
  if (process.env.STUBGL) console.error(`WebGL 空转：${await evaluate(STUB_GL)} 个调用换成了空函数`);
  // Settle: shaders compiled, what streams in near the start loaded, the resolution found.
  await sleep(Number(process.env.SETTLE ?? 6) * 1000);
  const canvas = await evaluate(`(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c ? [c.width, c.height] : null; })()`);
  await evaluate(RECORD);
  await evaluate('window.__prof?.read()');
  const heap0 = await evaluate('Math.round(performance.memory.usedJSHeapSize / 1048576)');
  if (process.env.HOOK) await evaluate(process.env.HOOK);
  if (process.env.PROFILE) {
    await send('Profiler.enable');
    await send('Profiler.setSamplingInterval', { interval: 200 });
    await send('Profiler.start');
  }
  // Walk, then sprint, then turn while sprinting.
  await key('KeyW', 'w', 87, true);
  await sleep(SECONDS * 400);
  await key('ShiftLeft', 'Shift', 16, true);
  await sleep(SECONDS * 400);
  await key('KeyD', 'd', 68, true);
  await sleep(SECONDS * 200);
  for (const [c, k, vk] of [['KeyD', 'd', 68], ['ShiftLeft', 'Shift', 16], ['KeyW', 'w', 87]]) await key(c, k, vk, false);
  const times = await evaluate('window.__stopFrames()');
  if (process.env.REPORT) console.log(JSON.stringify(await evaluate(process.env.REPORT)));
  if (process.env.PROFILE) {
    const { profile: cpu } = await send('Profiler.stop');
    writeFileSync(process.env.PROFILE, JSON.stringify(cpu));
    printTop(cpu);
  }
  const heap1 = await evaluate('Math.round(performance.memory.usedJSHeapSize / 1048576)');
  // (The slow frames first: reading the averages starts both afresh.)
  const slow = await evaluate('window.__prof?.slow.slice() ?? null');
  const parts = await evaluate('window.__prof?.read() ?? null');
  // And what the dynamic resolution decided along the way (resolution.ts).
  const res = parts ? await evaluate('window.__game?.resolution?.log.slice(-25) ?? null') : null;
  // With ?prof, which groups the draw calls of one frame go to (the main view, and the sun's shadow).
  const calls = parts ? await evaluate(`(() => {
    const g = window.__game, r = g.renderer, orig = r.renderBufferDirect.bind(r), counts = {};
    const top = (o) => { let p = o; while (p.parent && p.parent !== g.scene) p = p.parent; return p.name || p.type; };
    r.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      const t = top(object), k = (camera.isOrthographicCamera ? 'shadow ' : '') + (t === 'figures' ? object.name : t);
      counts[k] = (counts[k] || 0) + 1;
      return orig(camera, scene, geometry, material, object, group);
    };
    r.render(g.scene, g.camera);
    r.renderBufferDirect = orig;
    return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30));
  })()`) : null;
  const procMB = processMemory();
  if (errors.length) console.error(`页面报错 ${errors.length} 次，第一次：${errors[0]}`);
  await browser.send('Target.closeTarget', { targetId });
  return { name, canvas, loadMs, ...(loadMarks ? { loadMarks } : {}), ...summary(times), heapMB: [heap0, heap1], procMB, ...(parts ? { parts, calls, slow, res } : {}) };
}

/** The functions with the most time of their own, and with what they call, in a CPU profile (ms a second). */
function printTop(cpu) {
  const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = cpu.timeDeltas;
  cpu.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (dt[i] ?? 0)));
  const seconds = (cpu.endTime - cpu.startTime) / 1e6;
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').replace(/\?.*/, '')}:${n.callFrame.lineNumber + 1}`;
  const own = new Map(), total = new Map();
  // Total: each sample counted once for every distinct function on its stack.
  const parent = new Map();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  for (const [id, us] of self) {
    const k = name(byId.get(id));
    own.set(k, (own.get(k) ?? 0) + us);
    const seen = new Set();
    for (let p = id; p !== undefined; p = parent.get(p)) {
      const kp = name(byId.get(p));
      if (seen.has(kp)) continue;
      seen.add(kp);
      total.set(kp, (total.get(kp) ?? 0) + us);
    }
  }
  const show = (m, label) => {
    console.log(label);
    for (const [k, us] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${(us / 1000 / seconds).toFixed(2).padStart(7)}  ${k}`);
  };
  show(own, 'own time (ms a second):');
  show(total, 'with what it calls (ms a second):');
}

/** Resident memory (MB) of this Chrome's graphics process and of its pages, from ps. */
function processMemory() {
  const out = { gpu: 0, pages: 0 };
  for (const line of execSync('ps -axo rss=,command=', { encoding: 'utf8', maxBuffer: 1 << 24 }).split('\n')) {
    if (!line.includes(profile)) continue;
    const kb = parseInt(line, 10);
    if (line.includes('--type=gpu-process')) out.gpu += kb;
    else if (line.includes('--type=renderer')) out.pages += kb;
  }
  return { gpu: Math.round(out.gpu / 1024), pages: Math.round(out.pages / 1024) };
}

const server = which === 'taipei' || process.env.URL ? null : await createServer({ root: ROOT, server: { port: 5194, strictPort: false }, logLevel: 'error', clearScreen: false });
await server?.listen();
const { chrome, profile, close: closeChrome } = launchChrome('suzhou-fps-', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  ...gpuFlags(),
  // CHROME_FLAGS (env): more flags, e.g. "--disable-gpu-vsync --disable-frame-rate-limit" to let frames run past
  // the screen's 60 a second (what a frame really costs, when the game is quicker than the screen).
  ...(process.env.CHROME_FLAGS ?? '').split(/\s+/).filter(Boolean),
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', `--window-size=${W},${H}`, 'about:blank',
]);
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
  const ours = async (evaluate) => {
    for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  };
  const taipei = async (evaluate) => {
    await sleep(5000);
    // The title screen: press 開始遊戲, then wait for the street.
    for (let i = 0; i < 40; i++) {
      const clicked = await evaluate(`(() => { const b = [...document.querySelectorAll('button, a, div, span')].find((e) => e.textContent.trim().startsWith('開始遊戲') && e.offsetParent); if (b) { b.click(); return true; } return false; })()`).catch(() => false);
      if (clicked) break;
      await sleep(500);
    }
    await sleep(12000);
  };
  for (let r = 0; r < runs; r++) {
    if (which !== 'taipei') console.log(JSON.stringify(await measure(browser, '地上苏E', `${process.env.URL ?? server.resolvedUrls.local[0]}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}`, ours)));
    if (which !== 'ours') console.log(JSON.stringify(await measure(browser, '臺北狂飆', 'https://www.taipei-rush.app/', taipei)));
  }
  browser.close();
} finally {
  await closeChrome();
  await server?.close();
}
