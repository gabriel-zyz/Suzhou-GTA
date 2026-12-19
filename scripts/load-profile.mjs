// Where the loading time goes (ISSUES F25): opens the game in headless Chrome on the real GPU with the CPU profiler
// on from the first request until the town stands (window.__game.traffic), and prints the time, main.ts's marks along
// the way (window.__loadMarks, ms from the page's start), the seconds by source file and the functions with the most
// time of their own; then the longest frames of the seconds after.
//
//   node scripts/load-profile.mjs [out.cpuprofile]
//     NOPROF=1: the time alone (the profiler itself adds a second or so);
//     DIST=<folder>: a built copy (`npx vite build --outDir <folder>`), served here by vite preview: what players get;
//     NETWORK=<Mbit/s>: the download limited, 40 ms latency; URL: this address instead; QUERY: more URL parameters; TAIL: seconds watched after the line (5);
//     EVAL: a JS expression, or @file holding one, evaluated in the page at the end and printed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { cdp, gpuFlags, launchChrome } from './lib/chrome.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// DIST=<folder>: a built copy served by vite preview (what players get), in place of the dev server.
const DIST = process.env.DIST ? resolve(process.env.DIST) : null;
const server = process.env.URL ? null : DIST
  ? await preview({ root: ROOT, build: { outDir: DIST }, preview: { port: 5196, strictPort: false }, logLevel: 'error' })
  : await createServer({ root: ROOT, server: { port: 5196, strictPort: false }, logLevel: 'error', clearScreen: false });
if (!DIST) await server?.listen();
const { profile, close } = launchChrome('suzhou-loadprof-', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), '--window-size=1280,800', 'about:blank']);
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
  // NOPROF=1: the time alone, without the profiler's own drag on it.
  const PROF = !process.env.NOPROF;
  if (PROF) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 500 }); await send('Profiler.start'); }
  // NETWORK=<Mbit/s>: the download limited (40 ms latency, no cache), as fps-compare.mjs does.
  if (process.env.NETWORK) { await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); await send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: Number(process.env.NETWORK) * 125000, uploadThroughput: Number(process.env.NETWORK) * 31250 }); }
  const t0 = Date.now();
  await send('Page.navigate', { url: `${process.env.URL ?? server.resolvedUrls.local[0]}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  await send('Page.bringToFront');
  for (let i = 0; i < 400; i++) {
    const r = await send('Runtime.evaluate', { expression: '!!(window.__game && window.__game.traffic)', returnByValue: true }).catch(() => null);
    if (r?.result?.value) break;
    await sleep(250);
  }
  const loadMs = Date.now() - t0;
  // (The profile stops at the line: the frames after it are play, not loading.)
  const cpu = PROF ? (await send('Profiler.stop')).profile : null;
  // What is left to do after the line (work put off, programs compiled on first use): the frames of the next TAIL
  // seconds (5), and when everything put off was done (window.__game.settled, if the game has such a thing).
  await send('Runtime.evaluate', { expression: `(() => { const w = window; w.__tail = { gaps: [], settled: null }; let last = performance.now(); const t0 = last; const f = () => { const n = performance.now(); w.__tail.gaps.push(Math.round(n - last)); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); Promise.resolve(w.__game.settled).then(() => { w.__tail.settled = Math.round(performance.now() - t0); }); })()` });
  await sleep((+process.env.TAIL || 5) * 1000);
  const tail = JSON.parse((await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__tail)', returnByValue: true })).result.value);
  const gaps = [...tail.gaps].sort((a, b) => b - a);
  console.log(`过线之后 ${+process.env.TAIL || 5} 秒：${tail.gaps.length} 帧，最长的几帧 ${gaps.slice(0, 5).join(' / ')} ms，推后的活 ${tail.settled === null ? '没做完' : `过线后 ${tail.settled} ms 做完`}`);
  // EVAL: a JS expression (or @file holding one) evaluated in the page now, its value printed (window.__game is the game).
  if (process.env.EVAL) {
    const expression = process.env.EVAL.startsWith('@') ? readFileSync(process.env.EVAL.slice(1), 'utf8') : process.env.EVAL;
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    console.log('EVAL', r.exceptionDetails ? JSON.stringify(r.exceptionDetails).slice(0, 1500) : JSON.stringify(r.result.value));
  }
  const marks = (await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__loadMarks ?? null)', returnByValue: true })).result.value;
  console.log(`载入 ${(loadMs / 1000).toFixed(1)} s${marks && marks !== 'null' ? `\n分段 ${marks}` : ''}`);
  if (cpu) {
    if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(cpu));
    const self = new Map();
    cpu.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (cpu.timeDeltas[i] ?? 0)));
    const byFile = new Map(), byFn = new Map();
    for (const n of cpu.nodes) {
      const t = (self.get(n.id) ?? 0) / 1000;
      if (!t) continue;
      const file = n.callFrame.url.replace(/\?.*/, '').split('/').slice(-2).join('/') || `(${n.callFrame.functionName})`;
      byFile.set(file, (byFile.get(file) ?? 0) + t);
      const fn = `${n.callFrame.functionName || '(anon)'} ${file}:${n.callFrame.lineNumber + 1}`;
      byFn.set(fn, (byFn.get(fn) ?? 0) + t);
    }
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, t]) => `${(t / 1000).toFixed(2)} s  ${n}`).join('\n');
    console.log(`\n按文件：\n${top(byFile, 45)}\n\n按函数（自身）：\n${top(byFn, 45)}`);
  }
  browser.close();
} finally {
  await close();
  await server?.close();
}
