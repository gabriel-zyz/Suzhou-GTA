// Deterministic Cook still & comparison renderer for a round (r00, r01, r02, ...):
//   node scripts/cook-render.mjs r01
//
// In a SINGLE headless Chrome session (via launchChrome GPU lock):
//   1. Renders S01..S04 studio parity shots at 2x reference resolution with 8x sub-frame accumulation
//   2. Renders S06 6-frame motion contact sheet (3x2 grid)
//   3. Renders S05 live in-game Suzhou street close-up & crowd diversity shot (观前街 / 平江路)
//   4. Builds side-by-side comparison sheets (cook/compare/<round>/S01..S04.png + all.jpg)
//   5. Runs scripts/cook-color-check.mjs on R01..R04 vs S01..S04

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { cdp, gpuFlags, launchChrome } from './lib/chrome.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const MAGICK = '/opt/homebrew/bin/magick';
const NODE = process.execPath;
const SIDE_BY_SIDE = '/Users/gabrielchang/.agents/skills/cook/scripts/side-by-side.mjs';

const round = process.argv[2] ?? 'r00';
const STILLS = join(ROOT, 'cook/stills', round);
const COMPARE = join(ROOT, 'cook/compare', round);
const REFS = join(ROOT, 'cook/refs');
mkdirSync(STILLS, { recursive: true });
mkdirSync(COMPARE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STUDIO_SHOTS = [
  { id: 'S01', ref: 'R01.png', w: 1034, h: 514 },
  { id: 'S02', ref: 'R02.png', w: 1004, h: 514 },
  { id: 'S03', ref: 'R03.png', w: 1034, h: 504 },
  { id: 'S04', ref: 'R04.png', w: 1004, h: 504 },
];

const server = await createServer({
  root: ROOT,
  server: { port: 5194, strictPort: false, hmr: false, watch: null },
  logLevel: 'error',
  clearScreen: false,
});
await server.listen();
const base = server.resolvedUrls.local[0];

const { profile, close: closeChrome } = launchChrome('suzhou-cook-', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  ...gpuFlags(), '--window-size=1280,800', 'about:blank',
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
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) {
      throw new Error(`Page JS error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ''}`);
    }
    return res.result?.value;
  };

  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });",
  });

  // 1. Studio close-up parity shots S01..S04 + 6-frame motion strip S06
  await send('Emulation.setDeviceMetricsOverride', { width: 1034, height: 514, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}dev/cook-shots.html?shot=S01&accum=1` });
  for (let i = 0; i < 200 && !(await evaluate('!!(window.__cook)').catch(() => false)); i++) await sleep(200);

  for (const s of STUDIO_SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: false });
    await sleep(120);
    await evaluate(`window.__cook.renderShot(${JSON.stringify(s.id)}, 8, 0.4)`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const out = join(STILLS, `${s.id}.png`);
    writeFileSync(out, Buffer.from(data, 'base64'));
    console.log(`[cook-render] wrote ${out}`);
  }

  // S06: 6-frame motion contact sheet (3x2 tiles of 640x360 -> 1920x720)
  const motionFrames = [];
  await send('Emulation.setDeviceMetricsOverride', { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });
  await sleep(120);
  for (let f = 0; f < 6; f++) {
    const t = 0.2 + f * 0.28;
    await evaluate(`window.__cook.renderShot(${JSON.stringify(`S06_${f}`)}, 4, ${t})`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const fp = join(STILLS, `_s06_f${f}.png`);
    writeFileSync(fp, Buffer.from(data, 'base64'));
    motionFrames.push(fp);
  }
  const s06Out = join(STILLS, 'S06.png');
  execFileSync(MAGICK, ['montage', ...motionFrames, '-geometry', '640x360+4+4', '-tile', '3x2', '-background', '#1a1a1c', s06Out]);
  console.log(`[cook-render] wrote ${s06Out}`);

  // 2. S05: In-game Suzhou street pedestrian close-up & crowd diversity (观前街 sunny afternoon eye-level)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 640, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}?force&timestop&weather=clear` });
  for (let i = 0; i < 240 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) await sleep(500);

  // Teleport hero off to the side of Guanqian Street so hero never blocks the camera, warm the live crowd for 20s,
  // then automatically aim the eye-level camera along the sunlit Guanqian Street corridor right into the densest pedestrian stream!
  await evaluate(`(() => {
    const g = window.__game;
    g.clock.minutes = 13 * 60 + 30;
    g.view.update = () => {};
    g.camera.fov = 28;
    g.camera.updateProjectionMatrix();
    document.querySelectorAll('body > div').forEach((d) => { if (!d.querySelector('canvas')) d.style.display = 'none'; });
    g.player.teleport(82, 88.5);
    g.traffic.reset?.();
    g.crowd.reset?.();
    g.camera.position.set(22, 1.56, -86.5);
    g.camera.lookAt(-40, 1.46, -86.5);
  })()`);
  await sleep(20000);
  // Pick the x-station along Guanqian Street (28..82) with the most live pedestrians in the 6..38 m ahead window!
  await evaluate(`(() => {
    const g = window.__game;
    g.clock.minutes = 13 * 60 + 30;
    const people = g.crowd?.people ?? [];
    let bestX = 48, bestScore = -1;
    for (let cx = 28; cx <= 82; cx += 4) {
      let score = 0;
      for (const p of people) {
        const px = p.x ?? p.pos?.x ?? 0, py = p.y ?? p.pos?.y ?? 0;
        if (py >= 80 && py <= 96 && px > cx + 5 && px < cx + 38) {
          score += px < cx + 16 ? 3 : 1;
        }
      }
      if (score > bestScore) { bestScore = score; bestX = cx; }
    }
    g.player.teleport(bestX - 10, 88.5);
    g.camera.position.set(bestX, 1.54, -86.2);
    g.camera.lookAt(bestX + 45, 1.44, -88.2);
  })()`);
  for (let k = 0; k < 8; k++) {
    await sleep(300);
  }
  if (await evaluate('!!window.__waitHdAvatars')) {
    await evaluate('window.__waitHdAvatars()');
    await sleep(250);
  }
  const s05Shot = await send('Page.captureScreenshot', { format: 'png' });
  const s05Out = join(STILLS, 'S05.png');
  writeFileSync(s05Out, Buffer.from(s05Shot.data, 'base64'));
  console.log(`[cook-render] wrote ${s05Out}`);

  browser.close();
} finally {
  await closeChrome();
  await server.close();
}

const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}` };

// 3. Build side-by-side comparisons (reference left, render right)
const allPairs = [];
for (const s of STUDIO_SHOTS) {
  const ref = join(REFS, s.ref);
  const ren = join(STILLS, `${s.id}.png`);
  const cmp = join(COMPARE, `${s.id}.png`);
  execFileSync(NODE, [SIDE_BY_SIDE, '--out', cmp, ref, ren], { stdio: 'inherit', env });
  allPairs.push(ref, ren);
}
execFileSync(NODE, [SIDE_BY_SIDE, '--out', join(COMPARE, 'all.jpg'), ...allPairs], { stdio: 'inherit', env });
// Also compose a 2x2 quad in exact R00_full.jpg layout next to R00_full.jpg!
const quadRender = join(STILLS, 'S00_quad.png');
execFileSync(MAGICK, [
  'montage',
  join(STILLS, 'S01.png'), join(STILLS, 'S02.png'),
  join(STILLS, 'S03.png'), join(STILLS, 'S04.png'),
  '-geometry', '512x256+2+2', '-tile', '2x2', '-background', '#ffffff',
  quadRender,
], { env });
execFileSync(NODE, [SIDE_BY_SIDE, '--out', join(COMPARE, 'S00_full.jpg'), join(REFS, 'R00_full.jpg'), quadRender], { stdio: 'inherit', env });

// 4. Run quantitative HSV grid color check
console.log('\n--- Quantitative Color Check (4x4 HSV Grid) ---');
execFileSync(NODE, [join(ROOT, 'scripts/cook-color-check.mjs'), ...allPairs], { stdio: 'inherit', env });
