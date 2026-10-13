// A ride on the ferry from 平门码头 to 南广场码头 and a walk on the square (ISSUES B74), in headless Chrome on the real
// GPU (ISSUES T11) with the game's own camera: onto 平门码头's pontoon by its gate, F aboard, across, F off, T (refused
// on the square), walked into the edges of the square, put outside it (put back), and back aboard to 平门码头. Prints
// the player's place, the prompts and the boats at each step, and saves a picture of each in
// data/cache/shots/ferry-ride/. About five minutes (the boats keep their half hour alongside).
//
//   node scripts/ferry-ride.mjs     (SIZE: default 1280x800)

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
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

const server = await createServer({ root: ROOT, server: { port: 5191, strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-shot-'));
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
  await send('Page.navigate', { url: `${base}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);

  const OUTD = join(ROOT, 'data/cache/shots/ferry-ride'); mkdirSync(OUTD, { recursive: true });
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUTD, name + '.png'), Buffer.from(data, 'base64')); console.log('shot', name); };
  const key = (code, hold = 80) => evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), ${hold}); })()`);
  const state = () => evaluate(`(() => { const g = window.__game; const p = g.player.position; return { pos: [+p.x.toFixed(1), +(-p.z).toFixed(1), +p.y.toFixed(2)], riding: g.ferry.riding, prompt: document.getElementById('prompt')?.textContent, street: document.getElementById('street')?.textContent, area: document.getElementById('area')?.textContent, toast: document.getElementById('toast')?.textContent, boats: g.ferry.boats.map(b => [b.docked, b.route, +b.wait.toFixed(1), +b.speed.toFixed(2), +b.x.toFixed(1), +b.y.toFixed(1)]) }; })()`);
  await evaluate(`(() => { document.getElementById('help').style.display = 'none'; })()`);
  // 1. On 平门码头's pontoon, by its gate.
  await evaluate(`(() => { const g = window.__game, p = g.ferry.gates[1]; g.player.teleport(p.inX, p.inY, Math.atan2(p.x - p.inX, -(p.y - p.inY)), -1.15); g.view.yaw = g.player.heading + Math.PI; })()`);
  await sleep(2500);
  console.log('1', JSON.stringify(await state()));
  await shot('1-pingmen');
  // 2. On.
  await key('KeyF');
  await sleep(1500);
  console.log('2', JSON.stringify(await state()));
  await shot('2-aboard');
  // 3. Wait to leave and cross.
  let s;
  for (let t = 0; t < 200; t++) { await sleep(1000); s = await state(); if (t % 10 === 0) console.log('t', t, JSON.stringify(s)); if (t === 40) await shot('3-crossing'); if (s.riding >= 0 && s.boats[s.riding][0] && t > 30) break; }
  console.log('3', JSON.stringify(s));
  await shot('4-arrived');
  // 4. Off at 南广场码头.
  await key('KeyF');
  await sleep(1500);
  console.log('4', JSON.stringify(await state()));
  await shot('5-south-landing');
  // 5. T: no teleporting off the square.
  await key('KeyT');
  await sleep(600);
  console.log('5', JSON.stringify(await state()));
  // 6. Walk up the gangway and east along the walk to the gate at its end, then on into it.
  await evaluate(`(() => { const g = window.__game; const f = g.station.frame; const [x, y] = f.at(130, -34); g.player.teleport(x, y, Math.atan2(Math.cos(0.204), -Math.sin(0.204))); g.view.yaw = g.player.heading + Math.PI; })()`);
  await sleep(800);
  await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); })()`);
  await sleep(5000);
  await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); })()`);
  console.log('6', JSON.stringify(await state()), JSON.stringify(await evaluate(`(() => { const g = window.__game; const p = g.player.position; return g.station.frame.uv(p.x, -p.z); })()`)));
  await shot('6-walk-end');
  // 7. Put outside the square (as if it had got through): put back.
  await evaluate(`(() => { const g = window.__game; const [x, y] = g.station.frame.at(120, 0); g.player.position.set(x, 1, -y); })()`);
  await sleep(800);
  console.log('7', JSON.stringify(await state()), JSON.stringify(await evaluate(`(() => { const g = window.__game; const p = g.player.position; return g.station.frame.uv(p.x, -p.z); })()`)));
  // 8. Walked hard at the square's edges: the walk's iron gate, the hedge behind the east pavilion, the back wall of
  // the west walkway; and up the steps onto the square. Each from (u, v) in the square's frame, along a frame angle.
  const walks = [['gate', 134, -34, 0], ['hedge', 120, -33, Math.PI / 2], ['steps', 0, -34, Math.PI / 2], ['back wall', -98, 30, Math.PI], ['quay', 40, -33, -Math.PI / 2]];
  for (const [name, u, v, a] of walks) {
    await evaluate(`(() => { const g = window.__game; const f = g.station.frame; const [x, y] = f.at(${u}, ${v}); const phi = Math.atan2(f.uy, f.ux) + ${a}; g.player.teleport(x, y, phi + Math.PI / 2, 2); g.view.yaw = g.player.heading + Math.PI; })()`);
    await sleep(500);
    await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); })()`);
    await sleep(8000);
    await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); })()`);
    await sleep(500);
    console.log('8', name, JSON.stringify(await evaluate(`(() => { const g = window.__game; const p = g.player.position; return [...g.station.frame.uv(p.x, -p.z).map((q) => +q.toFixed(2)), +p.y.toFixed(2)]; })()`)));
    await shot('8-' + name.replace(' ', '-'));
  }
  // 9. Back to the town: aboard at 南广场码头, off at 平门码头, in the town again.
  await evaluate(`(() => { const g = window.__game, p = g.ferry.gates[0]; g.player.teleport(p.inX, p.inY, Math.atan2(p.x - p.inX, -(p.y - p.inY)), -1.15); g.view.yaw = g.player.heading + Math.PI; })()`);
  for (let t = 0; t < 200; t++) { await sleep(1000); s = await state(); if (s.prompt?.includes('按 F 上船')) break; }
  await key('KeyF');
  await sleep(1200);
  for (let t = 0; t < 200; t++) { await sleep(1000); s = await state(); if (s.riding >= 0 && s.boats[s.riding][0] && s.prompt?.includes('到了')) break; }
  await key('KeyF');
  await sleep(1500);
  console.log('9', JSON.stringify(await state()), JSON.stringify(await evaluate(`(() => { const g = window.__game; const p = g.player.position; return { inTown: g.boundary.contains(p.x, -p.z) }; })()`)));
  await shot('9-back-at-pingmen');
  browser.close();
} finally {
  chrome.kill();
  await server.close();
  // The throwaway profile (some 170 MB each run) goes with it, as check.mjs does (ISSUES T16).
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
