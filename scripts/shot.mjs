// Screenshots of the game from set camera positions, for checking streets and landmarks against
// 百度全景 (ROADMAP phase 3) when the browser pane is hidden (ISSUES T11): starts vite, opens the game in
// headless Chrome on the real GPU, puts the player near each spot, fixes the camera and saves a PNG.
//
//   node scripts/shot.mjs <name> <x,y,h> <tx,ty,th> [<name> <x,y,h> <tx,ty,th> ...]
//     -> data/cache/shots/<name>.png. Map metres: x east, y north, h up; the camera at (x,y,h)
//     looks at (tx,ty,th). FOV (env): vertical field of view, default 55; SIZE: default 1280x800;
//     EVAL: a JS expression to evaluate in the game once it is up, its value printed (window.__game is the game);
//     QUERY: more URL parameters for the game, e.g. QUERY=night=1 (ISSUES B55);
//     URL: shoot this address of the game instead of starting a dev server (a built copy served with
//     `vite preview`, or the deployed site), for before/after pictures of a change (ISSUES F21).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/shots');
mkdirSync(OUT, { recursive: true });
import { CHROME, gpuFlags } from './lib/chrome.mjs';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const FOV = +(process.env.FOV ?? 55);
const args = process.argv.slice(2);
if (!args.length || args.length % 3) throw new Error('用法：node scripts/shot.mjs 名字 x,y,h tx,ty,th [...]');
const shots = [];
for (let i = 0; i < args.length; i += 3) shots.push({ name: args[i], eye: args[i + 1].split(',').map(Number), at: args[i + 2].split(',').map(Number) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A camera with a building wall within 4 m along its line of sight shoots a wall (ISSUES T68): said before shooting,
// so the spot is moved instead of handed to a reviewer (the test is scripts/lib/shotWall.mjs, shared with sample-look.mjs).
{
  const { wallTester } = await import('./lib/shotWall.mjs');
  const wallAhead = wallTester(JSON.parse(readFileSync(join(ROOT, 'public/data/suzhou-mini.json'), 'utf8')));
  for (const s of shots) {
    const d = wallAhead(s.eye, s.at);
    if (d !== null) console.warn(`[shot] ${s.name}：视线 ${d} m 处就是墙，拍出来多半只有墙，换个机位`);
  }
}

async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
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

const server = process.env.URL ? null : await createServer({ root: ROOT, server: { port: 5191, strictPort: false }, logLevel: 'error', clearScreen: false });
await server?.listen();
const base = process.env.URL ?? server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-shot-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
  ...gpuFlags(), `--window-size=${W},${H}`, 'about:blank',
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
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  // The page always counts as visible: the game pauses itself when the document is hidden (main.ts visibilitychange),
  // which headless Chrome reports when the Mac's screen locks or sleeps mid-run (a whole set of pause menus, ISSUES B102).
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
  await send('Page.navigate', { url: `${base}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  // The camera stays where it is put: the view's own update is switched off.
  await evaluate(`(() => { const g = window.__game; g.view.update = () => {}; g.camera.fov = ${FOV}; g.camera.updateProjectionMatrix(); document.querySelectorAll('body > div').forEach((d) => { if (!d.querySelector('canvas')) d.style.display = 'none'; }); })()`);
  // EVAL (env): an expression evaluated once the town is up, its value printed (counts of things, positions).
  if (process.env.EVAL) console.log(JSON.stringify(await evaluate(process.env.EVAL)));
  for (const s of shots) {
    const [x, y, h] = s.eye, [tx, ty, th] = s.at;
    await evaluate(`(() => { const g = window.__game; g.player.teleport(${x}, ${y}); g.traffic.reset?.(); g.crowd.reset?.(); })()`);
    // A few seconds for the streamed parts (signs, shop interiors) to come in round the new spot.
    for (let k = 0; k < 8; k++) {
      await evaluate(`(() => { const c = window.__game.camera; c.position.set(${x}, ${h}, ${-y}); c.lookAt(${tx}, ${th}, ${-ty}); })()`);
      await sleep(500);
    }
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = join(OUT, `${s.name}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(file);
    // BURST (env): so many more frames of the same view, BURST_MS apart (default 200), as <name>-b1.png …: for things
    // that only show in motion (shadows that swim or jump as the sun turns; a still frame with timestop hides them).
    for (let b = 1; b <= +(process.env.BURST ?? 0); b++) {
      // STEP_MIN (env, with ?timestop): the clock put on by so many game minutes before each frame instead of waiting,
      // so the frames are evenly spaced in game time however slow the machine is (1/30 = a frame at 30 a second).
      if (process.env.STEP_MIN) await evaluate(`(async () => { window.__game.clock.minutes += ${+process.env.STEP_MIN}; for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); })()`);
      else await sleep(+(process.env.BURST_MS ?? 200));
      const more = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, `${s.name}-b${b}.png`), Buffer.from(more.data, 'base64'));
    }
  }
  browser.close();
} finally {
  chrome.kill();
  await server?.close();
  // The throwaway profile (some 170 MB each run) goes with it, as check.mjs does (ISSUES T16).
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
