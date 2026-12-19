// Screenshots of the game from set camera positions, for checking streets and landmarks against
// 百度全景 (ROADMAP phase 3) when the browser pane is hidden (ISSUES T11): starts vite, opens the game in
// headless Chrome on the real GPU, puts the player near each spot, fixes the camera and saves a PNG.
//
//   node scripts/shot.mjs <name> <x,y,h> <tx,ty,th> [<name> <x,y,h> <tx,ty,th> ...]
//     Many shots in one run is the fast way (one game load); arguments may also come as one string with spaces.
//     -> data/cache/shots/<name>.png. Map metres: x east, y north, h up; the camera at (x,y,h)
//     looks at (tx,ty,th). FOV (env): vertical field of view, default 55; SIZE: default 1280x800;
//     EVAL: a JS expression to evaluate in the game once it is up, its value printed (window.__game is the game);
//     QUERY: more URL parameters for the game, e.g. QUERY=night=1 (ISSUES B55);
//     URL: shoot this address of the game instead of starting a dev server (a built copy served with
//     `vite preview`, or the deployed site), for before/after pictures of a change (ISSUES F21).
//     MAP: shoot this copy of the map instead of public/data/suzhou-mini.json (served in its place; public is not
//     touched), e.g. one try-step.mjs made (ISSUES T72).
//     CLOCKS: game times for the shots in turn (HH:MM,HH:MM,…), set before each shot; use with QUERY=…&timestop.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/shots');
const MAP_FILE = process.env.MAP ? resolve(process.env.MAP) : join(ROOT, 'public/data/suzhou-mini.json');
mkdirSync(OUT, { recursive: true });
import { CHROME, cdp, gpuFlags, launchChrome } from './lib/chrome.mjs';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const FOV = +(process.env.FOV ?? 55);
// (Arguments with spaces in them are split: zsh's `for s in "名 x,y,h tx,ty,th"; do node scripts/shot.mjs $s` hands
// over one word, and the run quit on 用法 twice before anyone saw it; ISSUES B247 复修.)
const args = process.argv.slice(2).flatMap((a) => a.trim().split(/\s+/)).filter(Boolean);
if (!args.length || args.length % 3) throw new Error('用法：node scripts/shot.mjs 名字 x,y,h tx,ty,th [...]');
const shots = [];
for (let i = 0; i < args.length; i += 3) shots.push({ name: args[i], eye: args[i + 1].split(',').map(Number), at: args[i + 2].split(',').map(Number) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A camera with a building wall within 4 m along its line of sight shoots a wall (ISSUES T68): said before shooting,
// so the spot is moved instead of handed to a reviewer (the test is scripts/lib/shotWall.mjs, shared with sample-look.mjs).
{
  const { wallTester } = await import('./lib/shotWall.mjs');
  const wallAhead = wallTester(JSON.parse(readFileSync(MAP_FILE, 'utf8')));
  for (const s of shots) {
    const d = wallAhead(s.eye, s.at);
    if (d !== null) console.warn(`[shot] ${s.name}：视线 ${d} m 处就是墙，拍出来多半只有墙，换个机位`);
  }
  // An eye inside a house (or on a wall) shoots the house's inside: refused, not warned — tj 的 bj-wmouth (-62,-6) stood
  // 0.9 m inside 邵磨针巷:26's ring, its shots showed the floor above as a thick slab over the street in two rounds of
  // blind looks, the warning above printed and passed by (B244 第二批). SHOT_INDOOR=1 for a hall meant to be shot inside.
  if (process.env.SHOT_INDOOR !== '1') {
    const inside = shots.filter((s) => wallAhead(s.eye, s.at) === 0);
    for (const s of inside) console.error(`[shot] ${s.name}（${s.eye.join(',')}）眼点在楼里或贴着墙，不拍，换机位（室内机位用 SHOT_INDOOR=1）`);
    for (const s of inside) shots.splice(shots.indexOf(s), 1);
  }
  // A camera inside a garden model's solid (a rock's collider, a post) shoots the solid's inside faces (ISSUES B218):
  // refused, not warned, so no such shot reaches a judge.
  const { solidTester } = await import('./lib/shotWall.mjs');
  const inSolid = solidTester(JSON.parse(readFileSync(MAP_FILE, 'utf8')));
  const bad = shots.flatMap((s) => { const what = inSolid(s.eye); return what ? [`${s.name}（${s.eye.join(',')}）在${what}的碰撞体里`] : []; });
  if (bad.length) {
    console.error(`[shot] 眼点在园林模型里面，换机位：\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
}

// No hot reload or file watching: an edit to src/ while shooting would reload the page mid-shot (ISSUES 6314 坑, B235 复发).
const server = process.env.URL ? null : await createServer({
  root: ROOT, server: { port: 5191, strictPort: false, hmr: false, watch: null }, logLevel: 'error', clearScreen: false,
  // MAP: that file answers for the map (before vite's own static files).
  plugins: process.env.MAP ? [{ name: 'shot-map', configureServer(s) { s.middlewares.use((req, res, next) => {
    if ((req.url ?? '').split('?')[0].endsWith('/data/suzhou-mini.json')) { res.setHeader('content-type', 'application/json'); res.setHeader('content-length', statSync(MAP_FILE).size); createReadStream(MAP_FILE).pipe(res); } else next();
  }); } }] : [],
});
await server?.listen();
const base = process.env.URL ?? server.resolvedUrls.local[0];
const { chrome, profile, close: closeChrome } = launchChrome('suzhou-shot-', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  ...gpuFlags(), `--window-size=${W},${H}`, ...(process.env.CHROME_FLAGS ?? '').split(/\s+/).filter(Boolean), 'about:blank',
]);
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
  // The page always counts as visible: the game pauses itself when the document is hidden (main.ts visibilitychange),
  // which headless Chrome reports when the Mac's screen locks or sleeps mid-run (a whole set of pause menus, ISSUES B102).
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
  await send('Page.navigate', { url: `${base}?force${process.env.QUERY ? `&${process.env.QUERY}` : ''}` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);
  // The camera stays where it is put: the view's own update is switched off.
  await evaluate(`(() => { const g = window.__game; g.view.update = () => {}; g.camera.fov = ${FOV}; g.camera.updateProjectionMatrix(); document.querySelectorAll('body > div').forEach((d) => { if (!d.querySelector('canvas')) d.style.display = 'none'; }); })()`);
  // A camera in or just under a tree's crown shoots leaves and boughs a metre off the lens as dark strips and boards in the
  // sky (day-zz-hanqing2, three rounds put down to the 涵青亭 model; ISSUES B221). Tested on the trees as the game planted
  // them (the gardens move, shrink and drop some of the map's), once the town is up: refused in the two gardens, where the
  // blind judges look; elsewhere only said, as the wall test is (a street camera by a camphor is often wanted).
  {
    const { crownTester } = await import('./lib/shotWall.mjs');
    const { pointInRing, unflat } = await import('./lib/geometry.mjs');
    const mini = JSON.parse(readFileSync(MAP_FILE, 'utf8'));
    const inCrown = crownTester({ trees: await evaluate('Array.from(window.__game.world.trees)') });
    const gardens = mini.green.filter((g) => ['拙政园', '狮子林'].includes(mini.names[g.n ?? -1])).map((g) => unflat(g.p));
    const near = shots.flatMap((s) => { const tree = inCrown(s.eye, s.at); return tree ? [[s, tree]] : []; });
    for (const [s, tree] of near) console.warn(`[shot] ${s.name}（${s.eye.join(',')}）在树冠里或贴着树冠：${tree}`);
    if (near.some(([s]) => gardens.some((r) => pointInRing(s.eye.slice(0, 2), r)))) {
      console.error('[shot] 园里的机位贴着树冠，换机位，这一批不拍');
      process.exitCode = 1;
      shots.length = 0;
    }
  }
  // EVAL (env): an expression evaluated once the town is up, its value printed (counts of things, positions).
  // CPUPROFILE (env): a file for the main thread's CPU profile taken while EVAL runs (which function the time goes
  // to; open it in DevTools' Performance panel, or sum self time by function; ISSUES F26).
  if (process.env.CPUPROFILE) {
    await send('Profiler.enable');
    await send('Profiler.setSamplingInterval', { interval: 250 });
    await send('Profiler.start');
  }
  if (process.env.EVAL) console.log(JSON.stringify(await evaluate(process.env.EVAL)));
  if (process.env.CPUPROFILE) writeFileSync(process.env.CPUPROFILE, JSON.stringify((await send('Profiler.stop')).profile));
  // CLOCKS (env): game times for the shots in turn, HH:MM or minutes, comma-separated (with ?timestop): each shot at
  // its own time, so a set can match an older one that was taken with the clock running (ISSUES B276).
  const clocks = (process.env.CLOCKS ?? '').split(',').filter(Boolean).map((c) => (c.includes(':') ? +c.split(':')[0] * 60 + +c.split(':')[1] : +c));
  for (const [si, s] of shots.entries()) {
    const [x, y, h] = s.eye, [tx, ty, th] = s.at;
    if (clocks[si] !== undefined) await evaluate(`window.__game.clock.minutes = ${clocks[si]}`);
    await evaluate(`(() => { const g = window.__game; g.player.teleport(${x}, ${y}); g.traffic.reset?.(); g.crowd.reset?.(); })()`);
    // A shot named for the rower ("…rower…"): 平江河's first tour boat put under way at the point looked at (B240).
    if (s.name.includes('rower')) await evaluate(`window.__game.boats.showTourAt?.(${tx}, ${ty}, ${x}, ${y})`);
    // A few seconds for the streamed parts (signs, shop interiors) to come in round the new spot.
    for (let k = 0; k < 8; k++) {
      await evaluate(`(() => { const c = window.__game.camera; c.position.set(${x}, ${h}, ${-y}); c.lookAt(${tx}, ${th}, ${-ty}); })()`);
      await sleep(500);
    }
    // (The street cube drawn whole from the camera's place before the shot, ISSUES B271 复修: it draws a face every few
    // frames and skips every other, so at 2560 a slow machine could catch it half new, half from the spot before.)
    await evaluate(`(async () => { const g = window.__game; if (g.streetCube) for (let i = 0; i < 6; i++) g.streetCube.step(g.renderer, g.scene, g.camera, true); for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = join(OUT, `${s.name}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(file);
    // BURST (env): so many more frames of the same view, BURST_MS apart (default 200), as <name>-b1.png …: for things
    // that only show in motion (shadows that swim or jump as the sun turns; a still frame with timestop hides them).
    for (let b = 1; b <= +(process.env.BURST ?? 0); b++) {
      // STEP_MIN (env, with ?timestop): the clock put on by so many game minutes before each frame instead of waiting,
      // so the frames are evenly spaced in game time however slow the machine is (1/30 = a frame at 30 a second).
      if (process.env.STEP_MIN) await evaluate(`(async () => { window.__game.clock.minutes += ${+process.env.STEP_MIN}; for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); })()`);
      else await sleep(+(process.env.BURST_MS ?? 200));
      const more = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, `${s.name}-b${b}.png`), Buffer.from(more.data, 'base64'));
    }
  }
  browser.close();
} finally {
  await closeChrome();
  await server?.close();
}
