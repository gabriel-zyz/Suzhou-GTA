// An animated GIF of the game itself as it plays, for seeing how people, vehicles and the camera
// move: starts vite, opens the game in headless Chrome on the real GPU, optionally sets things up,
// holds keys down as told, screenshots it as it runs and joins the frames with ffmpeg.
//
//   node scripts/game-gif.mjs <name> [seconds] [fps]
//     -> data/cache/mocap/<name>.gif
//   Env: SETUP: a JS expression run once the town is up (window.__game is the game), e.g.
//          "__game.teleportTo('平江路')"; KEYS: what to press when, "0:KeyW,1.5:+ShiftLeft,3:-KeyW"
//          (seconds in: "+" or nothing holds the key down, "-" lets it go); SIZE: default 640x400;
//          QUERY: more URL parameters for the game.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/mocap');
mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [W, H] = (process.env.SIZE ?? '640x400').split('x').map(Number);
const [name, seconds = '4', fps = '12'] = process.argv.slice(2);
if (!name) throw new Error('用法：node scripts/game-gif.mjs 名字 [秒数] [帧率]');
const keys = (process.env.KEYS ?? '').split(',').filter(Boolean).map((k) => {
  const [t, code] = k.split(':');
  return { t: Number(t), code: code.replace(/^[+-]/, ''), down: !code.startsWith('-') };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const server = await createServer({ root: ROOT, server: { port: 5193, strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-ggif-'));
const frames = mkdtempSync(join(tmpdir(), 'suzhou-ggif-frames-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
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
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}?force&res=1${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  // The help panel and the HUD's text out of the way.
  await evaluate(`document.querySelectorAll('body > div').forEach((d) => { if (!d.querySelector('canvas')) d.style.display = 'none'; })`);
  if (process.env.SETUP) console.log(JSON.stringify(await evaluate(process.env.SETUP)));
  await sleep(2500);
  const key = (code, down) => evaluate(`window.dispatchEvent(new KeyboardEvent('${down ? 'keydown' : 'keyup'}', { code: '${code}' }))`);
  const n = Math.round(Number(seconds) * Number(fps));
  const t0 = performance.now();
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = (performance.now() - t0) / 1000;
    while (k < keys.length && keys[k].t <= t) { await key(keys[k].code, keys[k].down); k++; }
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(frames, `f${String(i).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
    const wait = t0 + ((i + 1) * 1000) / Number(fps) - performance.now();
    if (wait > 0) await sleep(wait);
  }
  for (const kk of keys) if (kk.down) await key(kk.code, false);
  const real = (performance.now() - t0) / 1000;
  browser.close();
  const gif = join(OUT, `${name}.gif`);
  // Played at the speed it was filmed, whatever rate the screenshots managed.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', (n / real).toFixed(2), '-i', join(frames, 'f%04d.png'),
    '-vf', 'split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', gif]);
  console.log(`${gif}  (${n} frames in ${real.toFixed(1)} s)`);
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(frames, { recursive: true, force: true });
}
