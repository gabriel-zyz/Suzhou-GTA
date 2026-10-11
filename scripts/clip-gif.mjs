// An animated GIF of the people comparison page (dev/people.html), for seeing how a walk or a run
// moves rather than one frame of it: starts vite, opens the page in headless Chrome on the real GPU,
// draws it at evenly spaced instants (window.__lineup.at) and joins the frames with ffmpeg.
//
//   node scripts/clip-gif.mjs <name> "<query>" [seconds] [fps]
//     -> data/cache/mocap/<name>.gif. <query>: the page's URL parameters, e.g.
//        "pose=walk&view=side&ids=hero,hero&walk=Walk_Loop,cmu_walk". SIZE (env): default 720x420.
//     PAGE (env): another page with the same window.__lineup.at, e.g. PAGE=boarding (dev/boarding.html,
//     getting in and out of vehicles, ISSUES P29). SHEET=4x3 (env): instead of a GIF, that many frames
//     spread over the seconds, tiled into one picture (<name>.png), for looking a move over at a glance.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/mocap');
mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [W, H] = (process.env.SIZE ?? '720x420').split('x').map(Number);
const [name, query, seconds = '2.4', fps = '20'] = process.argv.slice(2);
if (!name || query === undefined) throw new Error('用法：node scripts/clip-gif.mjs 名字 "页面参数" [秒数] [帧率]');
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

const server = await createServer({ root: ROOT, server: { port: 5192, strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-gif-'));
const frames = mkdtempSync(join(tmpdir(), 'suzhou-gif-frames-'));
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
  await send('Page.navigate', { url: `${base}dev/${process.env.PAGE ?? 'people'}.html?${query}&t=0` });
  for (let i = 0; i < 120 && !(await evaluate('!!window.__lineup').catch(() => false)); i++) await sleep(250);
  await sleep(1500);
  const sheet = process.env.SHEET?.split('x').map(Number);
  const n = sheet ? sheet[0] * sheet[1] : Math.round(Number(seconds) * Number(fps));
  for (let i = 0; i < n; i++) {
    await evaluate(`window.__lineup.at(${(sheet ? (i / Math.max(1, n - 1)) * Number(seconds) : i / Number(fps)).toFixed(4)})`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(frames, `f${String(i).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
  }
  browser.close();
  if (sheet) {
    const png = join(OUT, `${name}.png`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', join(frames, 'f%04d.png'),
      '-vf', `scale=${Math.round(W / 2)}:-1,tile=${sheet[0]}x${sheet[1]}:padding=4:color=white`, '-frames:v', '1', png]);
    console.log(png);
  } else {
    const gif = join(OUT, `${name}.gif`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps, '-i', join(frames, 'f%04d.png'),
      '-vf', 'split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', gif]);
    console.log(gif);
  }
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(frames, { recursive: true, force: true });
}
