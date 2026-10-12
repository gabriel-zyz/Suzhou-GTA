// The town's street surfaces seen from straight above, sampled for bare ground (ISSUES R46, T19): starts vite,
// opens the game in headless Chrome on the real GPU (ISSUES T11), and for each 200 m tile inside the moat
// draws only what lies under 2 m (no traffic, people, trees, signs; the walls cut off), orthographic, top
// down. Along every asphalt carriageway (across it every 1.2 m) and down the middle of every pavement it
// should have (docs/road-standard.md widths), every metre, it reads the drawn colour: warm and light (the
// bare ground's #9d9788, the old bridges' beige, a plaza's) or green is a hit. Each hit carries what is
// meant to be there (pavement, belt, paved street, plaza, lawn, building), so the report can leave those out.
//
//   node scripts/surface-scan.mjs                -> data/cache/surface-scan.json, a report of the clusters
//   SHOTS=12 node scripts/surface-scan.mjs       -> also data/cache/surface-scan/<kind>_<n>.png of the 12
//                                                   biggest clusters of each kind, 60 m round each, 0.1 m/px
//   node scripts/surface-scan.mjs at name x,y size   -> one top-down picture (MPP, CLIP as below)
//
// Env: CLIP (m, default 2) where things are cut off; MPP (m/px) for `at`; QUERY more game parameters.
// Run outside the sandbox (Chrome's debugging port, ISSUES T12). About 3 minutes for the whole town.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache');
mkdirSync(join(OUT, 'surface-scan'), { recursive: true });
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CLIP = +(process.env.CLIP ?? 2);
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the page: the top-down renderer and the samplers (window.__td, __scanSetup, __scan). */
const PAGE = `(() => {
  const g = window.__game;
  g.view.update = () => {};
  const HIDE = ['traffic', 'figures', 'vehicles', 'trees', 'trees-far', 'signs', 'wires', 'poleCables', 'skyline', 'leaf spray', 'boats', 'player',
    'undershadows', 'skids', 'exhaust', 'fire', 'billboards', 'streetMarks', 'shop-interiors', 'shop-plugs', 'hedge-fringes', 'small-props', 'poles',
    'knocked-posts', 'signals', 'amenities', 'busStops'];
  window.__td = (cx, cy, half, px, read) => {
    const { renderer, scene, camera } = g;
    const saved = scene.children.map((c) => c.visible);
    scene.children.forEach((c) => { c.visible = c.visible && !HIDE.includes(c.name) && c.type !== 'Points'; });
    renderer.clippingPlanes = [{ normal: camera.position.clone().set(0, -1, 0), constant: ${CLIP} }];
    const fog = scene.fog; scene.fog = null;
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
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    return url;
  };
  const inRing = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const inAny = (list, x, y) => list.some((q) => inRing(q.p, x, y));
  window.__scanSetup = () => {
    const W = g.world, T = g.terrain, B = W.boundary;
    const walkOf = (r) => r.s === 0 ? 3.4 : r.s === 1 ? 2.6 : r.s === 2 && r.w >= 5.5 ? 1.2 : 0;
    const pts = [];
    W.roads.forEach((r, i) => {
      if (r.k > 2 || T.elevated.has(i) || r.hb || !(r.s === 0 || r.s === 1 || r.s === 2) || r.vd) return;
      const walk = walkOf(r);
      for (let j = 0; j + 3 < r.p.length; j += 2) {
        const ax = r.p[j], ay = r.p[j + 1], dx = r.p[j + 2] - ax, dy = r.p[j + 3] - ay, L = Math.hypot(dx, dy);
        if (L < 0.5) continue;
        const tx = dx / L, ty = dy / L, nx = -ty, ny = tx;
        for (let s = 0.5; s < L; s += 1) {
          const x0 = ax + tx * s, y0 = ay + ty * s;
          if (!inRing(B, x0, y0)) continue;
          for (let o = -r.w / 2 + 0.6; o <= r.w / 2 - 0.6; o += 1.2) pts.push(x0 + nx * o, y0 + ny * o, 0, i);
          if (walk) for (const sd of [1, -1]) { const o = sd * (r.w / 2 + walk / 2); pts.push(x0 + nx * o, y0 + ny * o, 1, i); }
        }
      }
    });
    window.__pts = pts;
    const grid = new Map();
    for (const b of W.buildings) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]); }
      for (let cx = Math.floor(x0 / 10); cx <= Math.floor(x1 / 10); cx++) for (let cy = Math.floor(y0 / 10); cy <= Math.floor(y1 / 10); cy++) {
        const k = cx + ',' + cy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(b);
      }
    }
    window.__inBuilding = (x, y) => inAny(grid.get(Math.floor(x / 10) + ',' + Math.floor(y / 10)) ?? [], x, y);
    return pts.length / 4;
  };
  window.__scan = (cx, cy, half, mpp) => {
    const T = g.terrain, px = Math.round(half * 2 / mpp);
    window.__td(cx, cy, half, px, true);
    const buf = window.__pixels, pts = window.__pts, hits = [], x0 = cx - half, y0 = cy - half;
    for (let i = 0; i < pts.length; i += 4) {
      const x = pts[i], y = pts[i + 1];
      if (x < x0 || x >= x0 + 2 * half || y < y0 || y >= y0 + 2 * half) continue;
      const k = (Math.floor((y - y0) / mpp) * px + Math.floor((x - x0) / mpp)) * 4;
      const R = buf[k], G = buf[k + 1], Bc = buf[k + 2], warm = R - Bc, lum = (R + G + Bc) / 3;
      const beige = warm / lum > 0.11 && warm < 60 && lum > 95 && G >= Bc, green = G > R + 8 && G > Bc + 8;
      if (!beige && !green) continue;
      // What is meant to be there: 1 pavement, 2 green belt, 4 paved street, 8 plaza, 16 lawn, 32 building, 64 shop.
      let f = 0;
      if (g.pavements.contains(x, y)) f |= 1;
      if (g.belts.contains(x, y)) f |= 2;
      if (g.paved.paves(x, y)) f |= 4;
      if (inAny(g.world.plazas, x, y)) f |= 8;
      if (inAny(g.world.green, x, y)) f |= 16;
      if (window.__inBuilding(x, y)) f |= 32;
      if (g.shops.roomAt(x, y)) f |= 64;
      hits.push([+x.toFixed(1), +y.toFixed(1), pts[i + 2], pts[i + 3], R, G, Bc, T.deckAt(x, y) ? 1 : 0, T.inWater(x, y) ? 1 : 0, f]);
    }
    return hits;
  };
})()`;

/** What a hit is: bare ground (nothing meant to be there), or which surface it was taken for. */
function kindOf(h) {
  const green = h[5] > h[4] + 8, f = h[9];
  if (h[8]) return 'water';
  if (f & 96) return 'building';
  if (green) return f & 2 ? 'green-belt' : f & 16 ? 'green-lawn' : 'green';
  if (f & 4) return 'paved';
  if (f & 2) return 'belt';
  if (f & 1) return 'pavement';
  if (f & 8) return 'plaza';
  return h[7] ? 'deck' : 'bare';
}

/** Hits of one kind grouped by touching 6 m cells, biggest first. */
function clusters(list) {
  const cell = new Map();
  list.forEach((h, i) => { const k = `${Math.floor(h[0] / 6)},${Math.floor(h[1] / 6)}`; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i); });
  const seen = new Set(), out = [];
  for (const k of cell.keys()) {
    if (seen.has(k)) continue;
    const stack = [k], members = [];
    seen.add(k);
    while (stack.length) {
      const c = stack.pop(), [cx, cy] = c.split(',').map(Number);
      members.push(...cell.get(c));
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const n = `${cx + dx},${cy + dy}`;
        if (cell.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    out.push(members.map((i) => list[i]));
  }
  return out.sort((a, b) => b.length - a.length);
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

const server = await createServer({ root: ROOT, server: { port: 5194, strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'suzhou-scan-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1000,1000', 'about:blank',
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
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
    return r.result.value;
  };
  await send('Page.enable');
  await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  await sleep(1500);
  await evaluate(PAGE);
  /** A top-down picture, the player put there first so what streams in near them is in. */
  const picture = async (file, cx, cy, size, mpp) => {
    await evaluate(`window.__game.player.teleport(${cx}, ${cy})`);
    await sleep(400);
    const url = await evaluate(`window.__td(${cx}, ${cy}, ${size / 2}, ${Math.round(size / mpp)})`);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file);
  };
  if (args[0] === 'at') {
    for (let i = 1; i + 2 <= args.length - 1; i += 3) {
      const [x, y] = args[i + 1].split(',').map(Number);
      await picture(join(OUT, 'surface-scan', `${args[i]}.png`), x, y, +args[i + 2], +(process.env.MPP ?? 0.1));
    }
  } else {
    const samples = await evaluate('window.__scanSetup()');
    const world = await evaluate('(() => { const W = window.__game.world; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < W.boundary.length; i += 2) { x0 = Math.min(x0, W.boundary[i]); x1 = Math.max(x1, W.boundary[i]); y0 = Math.min(y0, W.boundary[i + 1]); y1 = Math.max(y1, W.boundary[i + 1]); } return { x0, y0, x1, y1, roads: W.roads.map((r) => [r.k, r.s, r.n == null || r.n < 0 ? "" : W.names[r.n]]) }; })()');
    const TILE = 200, MPP = 0.2, hits = [];
    for (let y = world.y1 - TILE / 2; y > world.y0 - TILE / 2; y -= TILE) {
      for (let x = world.x0 + TILE / 2; x < world.x1 + TILE / 2; x += TILE) {
        await evaluate(`window.__game.player.teleport(${x}, ${y})`);
        await sleep(400);
        hits.push(...(await evaluate(`window.__scan(${x}, ${y}, ${TILE / 2}, ${MPP})`)));
      }
    }
    writeFileSync(join(OUT, 'surface-scan.json'), JSON.stringify(hits));
    const tally = (k) => { const c = {}; for (const h of hits.filter((h) => h[2] === k)) c[kindOf(h)] = (c[kindOf(h)] ?? 0) + 1; return c; };
    console.log(`取了 ${samples} 点，命中 ${hits.length}`);
    console.log('车行道：', JSON.stringify(tally(0)));
    console.log('人行道带：', JSON.stringify(tally(1)));
    const shots = +(process.env.SHOTS ?? 0);
    for (const [k, label] of [[0, '车行道上露地'], [1, '人行道带露地']]) {
      const list = clusters(hits.filter((h) => h[2] === k && kindOf(h) === 'bare'));
      console.log(`\n${label}：${list.reduce((a, c) => a + c.length, 0)} 点，${list.length} 处，最大的：`);
      for (const [n, c] of list.slice(0, 25).entries()) {
        const x = c.reduce((a, h) => a + h[0], 0) / c.length, y = c.reduce((a, h) => a + h[1], 0) / c.length;
        const roads = [...new Set(c.map((h) => h[3]))].slice(0, 3).map((i) => `${world.roads[i][2] || '无名'}#${i}(k${world.roads[i][0]}s${world.roads[i][1]})`).join(' ');
        console.log(`  ${String(c.length).padStart(4)}  (${x.toFixed(0)},${y.toFixed(0)})  ${roads}`);
        if (n < shots) await picture(join(OUT, 'surface-scan', `${k ? 'walk' : 'road'}_${String(n).padStart(2, '0')}.png`), Math.round(x), Math.round(y), 60, 0.1);
      }
    }
  }
  browser.close();
} finally {
  chrome.kill();
  await server.close();
  if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
