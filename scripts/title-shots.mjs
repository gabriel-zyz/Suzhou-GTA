// Screenshots of the landing page (ISSUES P50) in headless Chrome on the real GPU: the loading look,
// the menu over each of the title's shots, 操作说明 and 设置 from the menu, Enter to start, the view
// coming down to the player, the game, and the pause menu.
//
//   node scripts/title-shots.mjs  ->  data/cache/shots/title/*.jpg
//     SIZE (env): default 1280x720 (390x844 for a phone's width).
//     QUERY (env): added to the page's address, e.g. ?lang=en (shots go in a folder of that name).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const QUERY = process.env.QUERY ?? '';
const OUT = join(ROOT, 'data/cache/shots/title', QUERY.replace(/[^a-z0-9=]+/gi, '_').replace(/^_|_$/g, ''));
mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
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
const profile = mkdtempSync(join(tmpdir(), 'suzhou-title-'));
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
  const snap = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    const file = join(OUT, `${name}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(file);
  };
  const click = (sel, i = 0) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)})[${i}].click()`);
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  // (No ?force: that skips the title.)
  await send('Page.navigate', { url: base + QUERY });
  for (let i = 0; i < 240 && !(await evaluate("document.getElementById('loader')?.classList.contains('ready')").catch(() => false)); i++) await sleep(500);
  // The shots: over the roofs (0–13 s), after a car (13–23 s), down 观前街 (23–34 s).
  let at = 0;
  for (const [t, name] of [[3, '1-roofs'], [17, '2-chase'], [28, '3-guanqian']]) {
    await sleep((t - at) * 1000);
    at = t;
    await snap(name);
  }
  await click('#title-menu button', 1);
  await sleep(500);
  await snap('4-help');
  await click('#title-menu button', 2);
  await sleep(500);
  await snap('5-settings');
  await click('.title-close');
  // Back up to 开始游戏 (设置 is still the one chosen), then Enter.
  for (let i = 0; i < 2; i++) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp', windowsVirtualKeyCode: 38 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp', windowsVirtualKeyCode: 38 });
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(700);
  await snap('6-coming-down');
  await sleep(2500);
  await snap('7-playing');
  await evaluate('window.__game.pause.open()');
  await sleep(500);
  await snap('8-pause');
  // The loading look, put back on by hand (locally the town is in too fast to catch it).
  await evaluate(`(() => {
    window.__game.pause.close();
    const l = document.getElementById('loader');
    l.hidden = false;
    l.className = '';
    document.getElementById('title-menu').hidden = true;
    document.getElementById('loader-bar').style.setProperty('--f', '0.45');
    document.getElementById('loader-text').textContent = '正在加载地图… 75%';
  })()`);
  await sleep(1500);
  await snap('0-loading');
  browser.close();
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
