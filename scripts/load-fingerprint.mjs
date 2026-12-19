// What the town is once it stands, as hashes (ISSUES F25): for changes to the loading that must leave the result as
// it was. Opens the game in headless Chrome and hashes, group by group, every mesh's vertex data under each top-level
// object of the scene, the colliders' segments, the map data as the loading left it (trees moved, houses cleared ...),
// the ground's heights on a grid and the minimap's picture; and the shader programs linked, by count and by source.
//
//   node scripts/load-fingerprint.mjs out.json [before.json]
//     with before.json: lists the groups whose hash differs (exit 1 if any does). Take two of the same code first:
//     what differs between those (things that move or stream in) says nothing.
//     URL (env): this address instead of a dev server; QUERY: more URL parameters; SOURCES=<file>: the linked
//     programs' sources written there, by hash, to find the odd one when programSources differs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { cdp, gpuFlags, launchChrome } from './lib/chrome.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [outFile, beforeFile] = process.argv.slice(2);
if (!outFile) { console.error('usage: node scripts/load-fingerprint.mjs out.json [before.json]'); process.exit(2); }

const IN_PAGE = `(async () => {
  const g = window.__game;
  if (g.settled) await g.settled;
  const mix = (h, v) => Math.imul(h ^ v, 0x01000193) >>> 0;
  const bytes = (h, arr) => {
    if (!arr) return mix(h, 7);
    const n = arr.byteLength;
    if (arr.byteOffset % 4 === 0 && n % 4 === 0) { const u = new Uint32Array(arr.buffer, arr.byteOffset, n / 4); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); }
    else { const u = new Uint8Array(arr.buffer, arr.byteOffset, n); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); }
    return mix(h >>> 0, n);
  };
  const str = (h, s) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };
  const nums = (h, a) => bytes(h, a instanceof Float64Array ? a : Float64Array.from(a));
  const out = {};
  // The scene, a group to each top-level object (and one level down for the big ones).
  const geo = (h, o) => {
    const ge = o.geometry;
    if (!ge) return h;
    h = str(h, o.type);
    for (const k of Object.keys(ge.attributes).sort()) { h = str(h, k); const a = ge.attributes[k]; h = bytes(h, a.isInterleavedBufferAttribute ? a.data.array : a.array); }
    if (ge.index) h = bytes(h, ge.index.array);
    if (o.isInstancedMesh) { h = mix(h, o.count); h = bytes(h, o.instanceMatrix.array.subarray(0, o.count * 16)); if (o.instanceColor) h = bytes(h, o.instanceColor.array.subarray(0, o.count * 3)); }
    h = nums(h, o.matrix.elements);
    return h;
  };
  const seen = new Map();
  g.scene.children.forEach((c, i) => {
    let h = 2166136261, meshes = 0, verts = 0;
    c.traverse((o) => { if (o.geometry) { h = geo(h, o); meshes++; verts += o.geometry.attributes.position?.count ?? 0; } });
    const base = c.name || c.type, n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out['scene/' + base + (n ? '#' + n : '')] = h.toString(16) + ' m' + meshes + ' v' + verts + ' c' + c.children.length;
  });
  out['scene/order'] = str(2166136261, g.scene.children.map((c) => c.name || c.type).join('|')).toString(16) + ' n' + g.scene.children.length;
  // The colliders' grids.
  for (const [k, v] of Object.entries(g.walls)) if (v && Array.isArray(v.segs)) out['walls/' + k] = nums(2166136261, v.segs).toString(16) + ' n' + v.segs.length / 5;
  for (const [k, v] of Object.entries(g.walls)) if (Array.isArray(v) && typeof v[0] === 'number') out['walls/' + k] = nums(2166136261, v).toString(16) + ' n' + v.length;
  // The map data as the loading left it.
  for (const [k, v] of Object.entries(g.world)) { let s; try { s = JSON.stringify(v); } catch { continue; } if (s !== undefined) out['world/' + k] = str(2166136261, s).toString(16) + ' l' + s.length; }
  // The ground.
  // (A hash to each 100 m cell: the heights under whatever moves (boats' decks, lifts) differ from run to run, and one
  // hash of the whole town would hide every other cell behind them.)
  { const b = g.world.bounds, f = new Float64Array(1), cells = new Map(); let w = 2166136261;
    for (let x = b.minX; x <= b.maxX; x += 6.3) for (let y = b.minY; y <= b.maxY; y += 6.3) {
      const k = Math.floor(x / 100) + ',' + Math.floor(y / 100);
      f[0] = g.terrain.heightAt(x, y); cells.set(k, bytes(cells.get(k) ?? 2166136261, f)); w = mix(w, g.terrain.inWater(x, y) ? 1 : 0);
    }
    for (const [k, h] of cells) out['terrain/h/' + k] = h.toString(16);
    out['terrain/inWater'] = w.toString(16); }
  // The minimap's picture of the town.
  { const c = g.minimap.map; out['minimap/map'] = bytes(2166136261, c.getContext('2d').getImageData(0, 0, c.width, c.height).data).toString(16) + ' ' + c.width + 'x' + c.height; }
  // Road graph, signals, parked vehicles, shops, posts: counts and where they are.
  out['graph'] = nums(2166136261, g.graph.nodes.flatMap((n) => [n.x, n.y, n.edges.length])).toString(16) + ' n' + g.graph.nodes.length + ' e' + g.graph.edges.length;
  out['fleet'] = g.fleet.count + '';
  out['shops'] = nums(2166136261, g.shops.list.flatMap((s) => [s.cx, s.cy, s.floor ?? -1, s.closed ? 1 : 0])).toString(16) + ' n' + g.shops.list.length;
  out['riverSteps'] = str(2166136261, JSON.stringify(g.riverSteps)).toString(16) + ' ladders ' + str(2166136261, JSON.stringify(g.ladders)).toString(16);
  // Which programs, by their sources as linked (HOOK below): the same count of another set (the patched chunks left
  // out, another light count) would pass the line above (ISSUES F27).
  // (Up to the moment the town stood, window.__loadMarks.ready: after it the people near by bring their own programs in,
  // which ones depending on who walks past. programsLater is the whole count, for the eye only.)
  { const ready = window.__loadMarks?.ready ?? Infinity, all = window.__linked ?? [], set = [...new Set(all.filter((_, i) => window.__linkedAt[i] <= ready))].sort();
    out['programSources'] = str(2166136261, set.join('|')).toString(16) + ' distinct ' + set.length + ' linked ' + all.filter((_, i) => window.__linkedAt[i] <= ready).length;
    out['programs'] = (window.__loadMarks?.programs ?? g.renderer.info.programs.length) + '';
    out['loadMarks'] = JSON.stringify(window.__loadMarks ?? {}) + ' programsLater ' + g.renderer.info.programs.length; }
  return JSON.stringify(out);
})()`;

// Before the page's own scripts: every program linked on any WebGL2 context noted by the hash of its two sources.
const HOOK = `(() => { const P = WebGL2RenderingContext.prototype, link = P.linkProgram, L = (window.__linked = []);
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16); };
  const S = (window.__linkedSources = {});
  P.linkProgram = function (p) { try { const src = (this.getAttachedShaders(p) ?? []).map((s) => this.getShaderSource(s) ?? ''), k = src.map(hash).join('+'); L.push(k); (window.__linkedAt ??= []).push(performance.now()); S[k] = src; } catch {} return link.call(this, p); }; })()`;

// DIST=<folder>: a built copy served by vite preview (what players get), in place of the dev server.
const DIST = process.env.DIST ? resolve(process.env.DIST) : null;
const server = process.env.URL ? null : DIST
  ? await preview({ root: ROOT, build: { outDir: DIST }, preview: { port: 5197, strictPort: false }, logLevel: 'error' })
  : await createServer({ root: ROOT, server: { port: 5197, strictPort: false }, logLevel: 'error', clearScreen: false });
if (!DIST) await server?.listen();
const { profile, close } = launchChrome('suzhou-fingerprint-', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), '--window-size=1280,800', 'about:blank']);
let result;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); const f = join(profile, 'DevToolsActivePort'); if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0]; }
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await cdp(webSocketDebuggerUrl);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
  // NETWORK=<Mbit/s>: the download limited (40 ms latency), as fps-compare.mjs does: whatever arrives late (textures) is
  // then late against the building of the town, which is when an early compile would catch a material half made.
  if (process.env.NETWORK) { await send('Network.enable'); await send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: Number(process.env.NETWORK) * 125000, uploadThroughput: Number(process.env.NETWORK) * 125000 }); }
  const t0 = Date.now();
  await send('Page.navigate', { url: `${process.env.URL ?? server.resolvedUrls.local[0]}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  await send('Page.bringToFront');
  for (let i = 0; i < 400; i++) {
    const r = await send('Runtime.evaluate', { expression: '!!(window.__game && window.__game.traffic)', returnByValue: true }).catch(() => null);
    if (r?.result?.value) break;
    await sleep(250);
  }
  const loadMs = Date.now() - t0;
  // (A few seconds of play first: what streams in round the player in the first frames is then in, however long the loading took.)
  await sleep(4000);
  const r = await send('Runtime.evaluate', { expression: IN_PAGE, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000));
  result = { loadMs, ...JSON.parse(r.result.value) };
  // SOURCES=<file>: the linked programs' sources themselves, by the same hashes, to see which program is the odd one.
  if (process.env.SOURCES) writeFileSync(process.env.SOURCES, (await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__linkedSources)', returnByValue: true })).result.value);
  browser.close();
} finally {
  await close();
  await server?.close();
}
writeFileSync(outFile, JSON.stringify(result, null, 1));
console.log(`载入 ${(result.loadMs / 1000).toFixed(1)} s，${Object.keys(result).length - 1} 组，写到 ${outFile}`);
if (beforeFile) {
  const before = JSON.parse(readFileSync(beforeFile, 'utf8'));
  const keys = [...new Set([...Object.keys(before), ...Object.keys(result)])].filter((k) => k !== 'loadMs' && k !== 'loadMarks' && before[k] !== result[k]);
  for (const k of keys) console.log(`不同  ${k}\n    前 ${before[k]}\n    后 ${result[k]}`);
  console.log(keys.length ? `${keys.length} 组不同` : '全部相同');
  process.exit(keys.length ? 1 : 0);
}
