// Side-by-side pictures of this game and Taipei Rush (https://www.taipei-rush.app/), for finding the next
// gap in the picture (ISSUES B93「怎么对照的」, B95): both opened in the same headless Chrome at the same
// window size and pixel density, each standing, then walking, then turning, a screenshot at each moment,
// and the pairs joined left (ours) / right (theirs) with ImageMagick.
//
//   node scripts/side-by-side.mjs [name]
//     -> data/cache/shots/sbs-<name>-<moment>.png (ours, theirs, and the pair)
//     SIZE (env): default 1280x800; DPR: default 1; QUERY: more URL parameters for this game (time=,
//     weather=, quality=); SPOT (env): x,y[,heading] in map metres to stand at in this game (default the
//     spawn); MOMENTS (env): comma list of stand,walk,turn,look (default all); URL: a built copy of this
//     game instead of a dev server; SIDE (env): ours or taipei to shoot one side only (the pairs are
//     made from the other side's pictures already there); CHROME, as the other scripts.
// Taipei Rush's title screen (11-02): 開始遊戲 is `button.ti-btn.primary`, then a city card `button.cty-card.here`,
// an opening scene skipped with `button.sv-skip`, then a help popup closed with `.ph-close`; keys only move the
// player after Page.bringToFront. Its clock starts at 16:00: give this game `time=16:00` for the same light.

import { spawn } from 'node:child_process';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { CHROME, gpuFlags } from './lib/chrome.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/shots');
mkdirSync(OUT, { recursive: true });
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const DPR = Number(process.env.DPR ?? 1);
const name = process.argv[2] ?? 'day';
const MOMENTS = (process.env.MOMENTS ?? 'stand,walk,turn,look').split(',');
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

/** Opens `url` in a tab, runs `start` once loaded, then shoots each moment: standing, after walking, after turning. */
async function shoot(browser, side, url, start) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const key = (code, k, vk, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  await send('Page.navigate', { url });
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await start(evaluate, send);
  const files = {};
  // Taipei Rush's announcements pop up a minute or so into the street (a contest notice, 11-02): any
  // close button actually on top is pressed before each picture.
  const CLOSE = `(() => { let n = 0; for (const b of document.querySelectorAll('button')) { const c = b.className || ''; if (!/close|hh-x|\\bx\\b/.test(c)) continue; const r = b.getBoundingClientRect(); if (!r.width) continue; const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (top === b || b.contains(top)) { b.click(); n++; } } return n; })()`;
  const shot = async (moment) => {
    if (!MOMENTS.includes(moment)) return;
    if (side === 'taipei') { const n = await evaluate(CLOSE).catch(() => 0); if (n) { console.error(`台北狂飆：关掉了 ${n} 个弹窗`); await sleep(1500); } }
    await sleep(1500);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = join(OUT, `sbs-${name}-${moment}-${side}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    files[moment] = file;
    console.log(file);
  };
  await shot('stand');
  // Walking forward a while, then turning on the spot, then looking round with the mouse.
  await key('KeyW', 'w', 87, true);
  await sleep(5000);
  await shot('walk');
  await key('KeyW', 'w', 87, false);
  await key('KeyD', 'd', 68, true);
  await sleep(2500);
  await key('KeyD', 'd', 68, false);
  await shot('turn');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: W / 2, y: H / 2 });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: W / 2 + 400, y: H / 2 - 60 });
  await sleep(500);
  await shot('look');
  await browser.send('Target.closeTarget', { targetId });
  return files;
}

const server = process.env.URL || process.env.SIDE === 'taipei' ? null : await createServer({ root: ROOT, server: { port: 5196, strictPort: false }, logLevel: 'error', clearScreen: false });
await server?.listen();
const profile = mkdtempSync(join(tmpdir(), 'suzhou-sbs-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
  ...gpuFlags(), '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--window-size=${W},${H}`, 'about:blank',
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

  const ours = async (evaluate) => {
    for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
    if (process.env.SPOT) {
      const [x, y, heading] = process.env.SPOT.split(',').map(Number);
      await evaluate(`(() => { const g = window.__game; g.player.teleport(${x}, ${y}); ${Number.isFinite(heading) ? `g.player.heading = ${heading};` : ''} g.traffic.reset?.(); g.crowd.reset?.(); })()`);
    }
    // The streamed parts round the spot (signs, shop interiors) come in over a few frames.
    await sleep(8000);
  };
  const taipei = async (evaluate) => {
    const click = async (selector, tries = 60) => {
      for (let i = 0; i < tries; i++) {
        const ok = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (b && b.offsetParent !== null) { b.click(); return true; } return false; })()`).catch(() => false);
        if (ok) return true;
        await sleep(1000);
      }
      return false;
    };
    if (!await click('button.ti-btn.primary')) console.error('台北狂飆：没找到 開始遊戲');
    if (!await click('button.cty-card.here', 30)) console.error('台北狂飆：没找到城市卡');
    // An opening scene plays (skipped), then the street with a help popup.
    await sleep(8000);
    await click('button.sv-skip', 20);
    await sleep(15000);
    await click('.ph-close', 10);
    await sleep(10000);
  };
  const base = process.env.URL ?? server?.resolvedUrls.local[0];
  const SIDE = process.env.SIDE;
  const existing = (side) => Object.fromEntries(MOMENTS.map((m) => [m, join(OUT, `sbs-${name}-${m}-${side}.png`)]).filter(([, f]) => existsSync(f)));
  const a = SIDE === 'taipei' ? existing('ours') : await shoot(browser, 'ours', `${base}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}`, ours);
  const b = SIDE === 'ours' ? existing('taipei') : await shoot(browser, 'taipei', 'https://www.taipei-rush.app/', taipei);
  for (const m of MOMENTS) {
    if (!a[m] || !b[m]) continue;
    const pair = join(OUT, `sbs-${name}-${m}.png`);
    try {
      execSync(`convert "${a[m]}" "${b[m]}" +append "${pair}"`);
      console.log(pair);
    } catch {
      console.error('没有 ImageMagick 的 convert，没拼图');
    }
  }
  browser.close();
} finally {
  chrome.kill();
  await server?.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
