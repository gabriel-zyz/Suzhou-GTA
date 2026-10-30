// Looking far and moving slowly, for flicker and pops at a distance (ISSUES B83, B92): from set spots the
// camera moves a step a frame along a line, each frame is shot, and the page compares them: a pixel that
// changes for one frame and comes back is flicker (two faces fighting for the same depth), a 16 px block whose
// colour jumps in one frame and stays is a pop (a stand-in swapped, a part streamed in late). The same spot
// with the camera held still is shot first, and what changes there (water, smoke, swaying trees) is left out.
// Traffic, people, animals and boats are held still.
//
//   node scripts/far-flicker.mjs [run ...]      runs by name (default all of RUNS below)
//     -> data/cache/flicker/<time>/<run>-NN.png (the frames that had anything, marked red: flicker, yellow: pop)
//     and a line a run: flicker blocks, pop blocks, frames. TIMES (env): clock times, default 07:00,12:00,21:00;
//     QUALITY (env): 低|中|高, default 中; STEPS (env): frames a run, default 24.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = 1280, H = 800;
const STEPS = +(process.env.STEPS ?? 24);
const TIMES = (process.env.TIMES ?? '07:00,12:00,21:00').split(',');
const QUALITY = process.env.QUALITY ?? '中';
// Map metres; the pagoda's spots 16 m out from its middle (6 m out is inside it, the sky hidden).
// Map metres (x east, y north, h up): the eye, the point looked at, and the step a frame (the look moves with it).
const RUNS = {
  'pagoda-s': { eye: [-262, 802, 62], at: [-200, -900, 0], step: [0, -1.5, 0] },
  'pagoda-e': { eye: [-246, 818, 62], at: [3200, 200, 40], step: [1.5, 0, 0] },
  'pagoda-w': { eye: [-278, 818, 62], at: [-2400, 600, 0], step: [-1.5, 0, 0] },
  'pagoda-n': { eye: [-262, 834, 62], at: [-262, 2600, 0], step: [0, 1.5, 0] },
  'moat-e': { eye: [866, -150, 3], at: [3200, 0, 40], step: [0, 2, 0] },
  'moat-n': { eye: [945, -400, 3], at: [900, 1500, 2], step: [0, 2, 0] },
  'renmin-n': { eye: [-58, -560, 1.7], at: [-262, 818, 30], step: [0, 2, 0] },
  'renmin-s': { eye: [-120, -200, 1.7], at: [-120, -1800, 2], step: [0, -2, 0] },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(RUNS);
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

// The comparing, in the page: frames go in as PNG data URLs, decoded to RGBA.
const ANALYSE = `window.__ff = {
  B: 16, frames: [],
  async decode(url) {
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d');
    x.drawImage(bmp, 0, 0);
    return x.getImageData(0, 0, bmp.width, bmp.height).data;
  },
  async add(url) { this.frames.push(await this.decode(url)); return this.frames.length; },
  clear() { this.frames = []; },
  // Blocks with flicker pixels, per frame (from the 2nd to the one before last), and pops.
  find(w, h, still) {
    const F = this.frames, B = this.B, bw = Math.ceil(w / B), bh = Math.ceil(h / B), n = F.length;
    const d = (a, b, p) => (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2])) / 3;
    const flick = [], means = [];
    for (let i = 0; i < n; i++) {
      const m = new Float32Array(bw * bh * 3), f = F[i];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4, b = (((y / B) | 0) * bw + ((x / B) | 0)) * 3;
        m[b] += f[p]; m[b + 1] += f[p + 1]; m[b + 2] += f[p + 2];
      }
      for (let k = 0; k < m.length; k++) m[k] /= B * B;
      means.push(m);
    }
    for (let i = 1; i < n - 1; i++) {
      const cnt = new Uint16Array(bw * bh), a = F[i - 1], f = F[i], c = F[i + 1];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        if (Math.min(d(f, a, p), d(f, c, p)) > 40 && d(a, c, p) < 15) cnt[((y / B) | 0) * bw + ((x / B) | 0)]++;
      }
      flick.push(cnt);
    }
    const md = (a, b, k) => (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2])) / 3;
    const out = { flicker: [], pops: [], moving: [] };
    // Blocks that change with the camera held still: left out of a moving run.
    const busy = new Set(still ?? []);
    for (let k = 0; k < bw * bh; k++) {
      let any = 0;
      for (let i = 0; i < flick.length; i++) if (flick[i][k] >= 4) any++;
      const j = [];
      for (let i = 1; i < n; i++) j.push(md(means[i], means[i - 1], k * 3));
      const sorted = [...j].sort((p, q) => p - q), med = sorted[sorted.length >> 1];
      if (any || med > 3) out.moving.push(k);
      if (busy.has(k)) continue;
      for (let i = 0; i < flick.length; i++) if (flick[i][k] >= 6) out.flicker.push([i + 1, k % bw, (k / bw) | 0, flick[i][k]]);
      for (let i = 1; i < n - 1; i++) {
        const jump = j[i - 1], stays = md(means[i + 1], means[i - 1], k * 3);
        if (jump > 22 && med < 1.5 && stays > 18) out.pops.push([i, k % bw, (k / bw) | 0, Math.round(jump)]);
      }
    }
    return out;
  },
  // A frame with boxes round its blocks, as a PNG data URL.
  async marked(i, w, h, red, yellow) {
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
    x.putImageData(new ImageData(new Uint8ClampedArray(this.frames[i]), w, h), 0, 0);
    x.lineWidth = 2;
    for (const [list, col] of [[red, '#ff2020'], [yellow, '#ffe000']]) {
      x.strokeStyle = col;
      for (const [bx, by] of list) x.strokeRect(bx * this.B, by * this.B, this.B, this.B);
    }
    const blob = await c.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
    return btoa(s);
  },
};`;

const server = await createServer({ root: ROOT, server: { port: 5192, strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-flicker-'));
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
  for (const time of TIMES) {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${base}?force&time=${time}&timestop&weather=clear&quality=${encodeURIComponent(QUALITY)}` });
    for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
    await evaluate(`(() => { const g = window.__game; g.view.update = () => {}; g.camera.fov = 55; g.camera.updateProjectionMatrix();
      for (const k of ['traffic', 'crowd', 'animals', 'boats']) if (g[k]?.update) g[k].update = () => 0;
      const cv = g.renderer.domElement;
      document.querySelectorAll('body *').forEach((d) => { if (d !== cv && !d.contains(cv)) d.style.visibility = 'hidden'; }); })()`);
    await evaluate(ANALYSE);
    const dir = join(ROOT, 'data/cache/flicker', time.replace(':', ''));
    mkdirSync(dir, { recursive: true });
    const shoot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data;
    const put = (x, y, h, tx, ty, th) => evaluate(`(() => { const c = window.__game.camera; c.position.set(${x}, ${h}, ${-y}); c.lookAt(${tx}, ${th}, ${-ty}); c.updateMatrixWorld(); })()`);
    for (const name of names) {
      const r = RUNS[name];
      if (!r) throw new Error(`没有 ${name}`);
      const [x, y, h] = r.eye, [tx, ty, th] = r.at, [sx, sy, sh] = r.step;
      await evaluate(`window.__game.player.teleport(${x}, ${y})`);
      for (let k = 0; k < 10; k++) { await put(x, y, h, tx, ty, th); await sleep(500); }
      // Held still: what moves by itself.
      await evaluate('window.__ff.clear()');
      for (let i = 0; i < 8; i++) { await sleep(250); await evaluate(`window.__ff.add('data:image/png;base64,${await shoot()}')`); }
      const still = (await evaluate(`window.__ff.find(${W}, ${H}, null)`)).moving;
      // Flicker: steps of a few centimetres, so nothing really moves on screen but the faces that fight.
      const walk = async (scale, n) => {
        await evaluate('window.__ff.clear()');
        for (let i = 0; i < n; i++) {
          const ex = x + sx * i * scale, ey = y + sy * i * scale, eh = h + sh * i * scale;
          await put(ex, ey, eh, tx + sx * i * scale, ty + sy * i * scale, th + sh * i * scale);
          if (i % 6 === 0) await evaluate(`window.__game.player.teleport(${ex}, ${ey})`);
          await sleep(i ? 300 : 1500);
          await evaluate(`window.__ff.add('data:image/png;base64,${await shoot()}')`);
        }
        return evaluate(`window.__ff.find(${W}, ${H}, ${JSON.stringify(still)})`);
      };
      const found = { flicker: (await walk(0.03, 12)).flicker };
      const flickFrames = new Set(found.flicker.map((f) => f[0]));
      for (const i of flickFrames) {
        const red = found.flicker.filter((f) => f[0] === i).map((f) => [f[1], f[2]]);
        const png = await evaluate(`window.__ff.marked(${i}, ${W}, ${H}, ${JSON.stringify(red)}, [])`);
        writeFileSync(join(dir, `${name}-f${String(i).padStart(2, '0')}.png`), Buffer.from(png, 'base64'));
      }
      // Pops: steps of a metre or two.
      found.pops = (await walk(1, STEPS)).pops;
      const frames = new Set(found.pops.map((p) => p[0]));
      for (const i of frames) {
        const red = [];
        const yellow = found.pops.filter((p) => p[0] === i).map((p) => [p[1], p[2]]);
        const png = await evaluate(`window.__ff.marked(${i}, ${W}, ${H}, ${JSON.stringify(red)}, ${JSON.stringify(yellow)})`);
        writeFileSync(join(dir, `${name}-${String(i).padStart(2, '0')}.png`), Buffer.from(png, 'base64'));
      }
      const per = {}; for (const p of found.pops) per[p[0]] = (per[p[0]] ?? 0) + 1;
      console.log(`  跳变每帧 ${JSON.stringify(per)}`);
      console.log(`${time} ${name}: 闪烁 ${found.flicker.length} 块, 跳变 ${found.pops.length} 块, 闪烁帧 ${[...flickFrames].sort((a, b) => a - b).join(' ') || '-'}, 跳变帧 ${[...frames].sort((a, b) => a - b).join(' ') || '-'}（静止时自己在动的 ${still.length} 块不算）`);
    }
    await browser.send('Target.closeTarget', { targetId });
  }
  browser.close();
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
