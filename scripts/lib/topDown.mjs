// The game seen from straight above, for the scripts that read the drawn street surfaces (surface-scan.mjs, ISSUES
// T19; surface-diff.mjs, sweep-plan 第 6 步): starts vite, opens the game in headless Chrome on the real GPU (ISSUES
// T11) and puts window.__td in the page, which draws only what lies under CLIP m (no traffic, people, trees, signs;
// the walls cut off), orthographic, top down, and hands back a PNG or leaves the pixels in window.__pixels.
// Run outside the sandbox (Chrome's debugging port, ISSUES T12).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { CHROME, gpuFlags } from './chrome.mjs';

export const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * window.__td(cx, cy, half, px, read): the square 2·half m round (cx, cy) drawn into px × px pixels, things above
 * `clip` m cut off (shadows: the sun's shadows drawn, as in the game). read: the pixels left in window.__pixels (RGBA, bottom row first, i.e. row 0 is y = cy − half);
 * else a PNG data URL.
 */
export const topDownPage = (clip = 2, shadows = true) => `(() => {
  const g = window.__game;
  g.view.update = () => {};
  const HIDE = ['traffic', 'figures', 'vehicles', 'trees', 'trees-far', 'signs', 'wires', 'poleCables', 'skyline', 'leaf spray', 'boats', 'cruise-boats', 'player',
    'undershadows', 'skids', 'exhaust', 'fire', 'billboards', 'streetMarks', 'shop-interiors', 'shop-plugs', 'hedge-fringes', 'small-props', 'poles',
    'knocked-posts', 'signals', 'amenities', 'busStops'];
  window.__td = (cx, cy, half, px, read) => {
    const { renderer, scene, camera } = g;
    const saved = scene.children.map((c) => c.visible);
    scene.children.forEach((c) => { c.visible = c.visible && !HIDE.includes(c.name) && c.type !== 'Points'; });
    renderer.clippingPlanes = [{ normal: camera.position.clone().set(0, -1, 0), constant: ${clip} }];
    const fog = scene.fog; scene.fog = null;
    const shadowsWere = renderer.shadowMap.enabled; renderer.shadowMap.enabled = ${shadows};
    const pr = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(px, px, false);
    camera.position.set(cx, 300, -cy);
    camera.up.set(0, 0, -1);
    camera.lookAt(cx, 0, -cy);
    camera.updateMatrixWorld();
    camera.projectionMatrix.makeOrthographic(-half, half, half, -half, 1, 600);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    let url = '';
    if (read) { const gl = renderer.getContext(); window.__pixels = new Uint8Array(px * px * 4); gl.readPixels(0, 0, px, px, gl.RGBA, gl.UNSIGNED_BYTE, window.__pixels); }
    else url = renderer.domElement.toDataURL('image/png');
    scene.children.forEach((c, i) => { c.visible = saved[i]; });
    renderer.clippingPlanes = [];
    scene.fog = fog;
    renderer.shadowMap.enabled = shadowsWere;
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    return url;
  };
})()`;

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

/** The game open in headless Chrome with window.__td in it: { evaluate(expr), close() }. */
export async function openTopDown({ clip = 2, shadows = true, query = '', port = 5194 } = {}) {
  const server = await createServer({ root: ROOT, server: { port, strictPort: false, hmr: false }, logLevel: 'error', clearScreen: false });
  await server.listen();
  const profile = mkdtempSync(join(tmpdir(), 'suzhou-scan-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
    ...gpuFlags(), '--window-size=1000,1000', 'about:blank',
  ], { stdio: 'ignore' });
  const close = async () => {
    chrome.kill();
    await server.close();
    if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    let devPort;
    for (let i = 0; i < 100 && !devPort; i++) {
      await sleep(100);
      const f = join(profile, 'DevToolsActivePort');
      if (existsSync(f)) devPort = readFileSync(f, 'utf8').split('\n')[0];
    }
    if (!devPort) throw new Error('Chrome 没有打开调试端口');
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${devPort}/json/version`)).json();
    const browser = await cdp(webSocketDebuggerUrl);
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
      return r.result.value;
    };
    await send('Page.enable');
    // (real=0: the colours each kind of surface is told by were calibrated on the picture before the realistic look
    // became the default, 11-26; this view checks where each surface lies, not how it is shaded, ISSUES B192.
    // TOPDOWN_REAL=1 in the environment draws it under the default look, to see what that look puts on the roads.)
    await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}?force${process.env.TOPDOWN_REAL ? '' : '&real=0'}${query ? `&${query}` : ''}` });
    for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
    await sleep(1500);
    await evaluate(topDownPage(clip, shadows));
    return { evaluate, close: async () => { browser.close(); await close(); } };
  } catch (e) {
    await close();
    throw e;
  }
}
