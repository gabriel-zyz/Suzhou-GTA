// Browser walkthrough. The state clock is advanced to sample each phase.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/shots');
mkdirSync(OUT, { recursive: true });
import { cdp, gpuFlags, launchChrome } from './lib/chrome.mjs';
const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = process.env.URL
  ? null
  : await createServer({
      root: ROOT,
      server: { port: 5191, strictPort: false, hmr: false, watch: null },
      logLevel: 'error',
      clearScreen: false,
    });
await server?.listen();
const base = process.env.URL ?? server.resolvedUrls.local[0];
const {
  chrome,
  profile,
  close: closeChrome,
} = launchChrome('suzhou-shot-', [
  '--headless=new',
  '--remote-debugging-port=0',
  '--no-first-run',
  ...gpuFlags(),
  `--window-size=${W},${H}`,
  'about:blank',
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
  const { targetId } = await browser.send('Target.createTarget', {
    url: 'about:blank',
  });
  const { sessionId } = await browser.send('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) =>
    (
      await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    ).result.value;
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: W,
    height: H,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // The page always counts as visible: the game pauses itself when the document is hidden (main.ts visibilitychange),
  // which headless Chrome reports when the Mac's screen locks or sleeps mid-run (a whole set of pause menus, ISSUES B102).
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });",
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "window.errors=[];console.error=(...a)=>errors.push(a.join(' '));window.onerror=(e)=>errors.push(e)",
  });
  await send('Page.navigate', { url: base + 'dev/metro-view.html' });
  for (let i = 0; i < 100 && !(await evaluate('!!window.shot')); i++) await sleep(100);
  await sleep(500);
  if (process.argv.includes('--rail')) {
    if (!(await evaluate('prepRail().catch(e=>{errors.push(e.stack)})')))
      throw Error('Station test ' + (await evaluate('errors.join(" ")')));
    await sleep(580);
    const views = [
      ['south', 19, 6, 3, 0, 62, 10.6],
      ['eaves', -24, 28, 2, 3, 62, 13.7],
      ['doors', 2.4, 51, 2.83, 0, 62, 2.85],
      ['lobby', 4, 64, 2.86, -2, 87, 4.39],
      ['lobby2', -7, 76, 2.66, 20, 82, 3.54],
      ['upper', 0, 111, 11.31, 1, 158, 13.68],
      ['gate', 13.5, 149.85, 11.34, 39, 150, 12.67],
      ['near', 29.2, 141, 11.41, 38, 138, 11.72],
      ['queue', 30.7, 171.9, 11.35, 36, 174, 11.29],
      ['aisle', 4.8, 126, 11.46, -4.77, 136, 10.95],
      ['canopy', 8.76, 151.2, 11.5, 0, 127, 18.2],
      ['north', -3.1, 226, 2.87, 18, 217, 3.21],
      ['night', 1.4, 114, 11.34, -6, 164, 12.58, true],
      ['nightdoors', 8, 24, 3.1, 0, 62, 9.34, true],
    ];
    for (const [label, ...args] of views) {
      const result = await evaluate('railShot(...' + JSON.stringify(args) + ')');
      await sleep(120);
      const errors = await evaluate('window.errors.slice(-3)');
      if (!result || errors?.length) throw Error(label + ' ' + errors.join(' '));
      console.log(label, result);
      const shot = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 96,
      });
      writeFileSync(join(OUT, 'check-station-' + label + '.jpg'), Buffer.from(shot.data, 'base64'));
    }
    const { images, index, floor } = await evaluate('railSigns()');
    const path = join(ROOT, 'data/cache/metro/rail/signs');
    mkdirSync(path, { recursive: true });
    for (const [i, bytes] of images.entries()) writeFileSync(join(path, i + '.png'), Buffer.from(bytes, 'base64'));
    for (const [i, bytes] of floor.entries()) writeFileSync(join(path, 'floor' + i + '.png'), Buffer.from(bytes, 'base64'));
    writeFileSync(join(path, 'index.json'), JSON.stringify(index));
    console.log(index.length + ' signs, ' + images.length + ' different faces, ' + floor.length + ' painted floors');
  } else if (process.argv.includes('--stair')) {
    for (const [name, ...args] of [
      // A single-line station (B2): the island core rises straight into the
      // hall through an opening in its floor (B255).
      ['foot', '三元坊', -17, 0, 6.1, -1.571, -0.02],
      ['side', '三元坊', -8, 0, 2.6, -2.6, 0.1],
      ['mid', '三元坊', -5.5, 3, 6.1, -1.571, 0.1],
      ['low', '三元坊', -10.5, 0.5, 6.1, -1.571, 0.25],
      ['top', '三元坊', 2.4, 6, 6.1, 1.571, -0.25],
      ['down', '三元坊', 1.4, 6, 6.1, 1.571, -0.3],
      ['hall-rail', '三元坊', 4, 6, 9.6, 2.2, -0.35],
      ['behind', '三元坊', 12, 0, 6.1, 1.571, 0],
      ['far-aisle', '三元坊', -6, 0, 9.6, -1.2, 0.12],
      ['floor-end', '三元坊', 14, 0.8, 6.1, -1.571, -0.6],
      ['bench', '三元坊', -17, 0.3, 2.2, 3.1416, -0.3],
      // 南门's 5 号线 on B3: the core, then a second flight up to the hall.
      ['deep-up', '南门', -14, 0, 6.1, -1.571, 0.15],
      ['deep-mid', '南门', 7, 9, 6.1, -1.571, 0.1],
      ['deep-top', '南门', 13.6, 12, 6.1, 1.571, -0.3],
      ['mirror', '察院场', -17, 0, 6.1, -1.571, -0.02],
      // 乐桥's 4 号线 side platforms: across both tracks, each with its own
      // stair and back wall (B255).
      ['side-along', '乐桥', -22, 0, 3.4, -1.571, -0.05],
      ['side-across', '乐桥', -20, 0, 4, 0, -0.03, 'travel'],
      ['side-tracks', '乐桥', -20, 0, 2.2, 0.35, -0.35, 'travel'],
      ['side-wall', '乐桥', -20, 0, 4, 3.1416, -0.03],
      ['side-core', '乐桥', 14, 0, 3.4, 1.571, 0.05],
      ['side-far-core', '乐桥', 22, 0, -13.2, 1.571, 0.05],
      ['side-hall', '乐桥', 6, 6, -4.8, -1.571, -0.2],
      ['side-opening', '乐桥', -8, 6, -8, -1.04, -0.25],
    ]) {
      if (process.env.ONLY && !process.env.ONLY.split(',').some((k) => name.startsWith(k))) continue;
      if (!(await evaluate('stairShot(...' + JSON.stringify(args) + ')'))) throw Error('Missing draw ' + name);
      await sleep(150);
      const shot = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 92,
      });
      writeFileSync(join(OUT, 'check-stair-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
      console.log(name, await evaluate('errors.slice(-2)'));
    }
  } else if (process.argv.includes('--people')) {
    if (!(await evaluate('prepCast()'))) throw Error('Cannot prepare passenger rig ' + (await evaluate('errors.join(" ")')));
    await sleep(350);
    const sceneList = [
      ['standing', -18, 4, Math.PI, 0, -18.7, 2.05, 7.15, 2.1],
      ['portrait', -16, 4, 0.44, 0, -15.47, 1.62, 5.07, 3.35, 1.49],
      ['junction', -1, 32, -0.34, 1.48, -2.37, 7.84, 29.63, 5.23],
      ['ankles', -6, 6.7, Math.PI / 2, 0.88, -8.2, 3.64, 6.95, 8.42, 0.49],
      ['climb', -5.7, 6.7, Math.PI / 2, 0.88, -8.4, 3.82, 6.9, 8.77],
      ['belt', -6, 5.3, Math.PI / 2, 0, -8.9, 3.89, 5.75, 11.79],
      ['ride', 0, 0, -Math.PI / 2, 0, 2.05, 1.79, 0.08, 12.05, 1.23, true],
      ['sit', 0.31, -0.12, Math.PI, 0, 2.4, 1.36, -0.19, 14.3, 1.14, true],
    ];
    for (const [name, ...args] of sceneList) {
      if (!(await evaluate('castShot(...' + JSON.stringify(args) + ')')))
        throw Error('No cast ' + name + ' ' + (await evaluate('errors.join(" ")')));
      await sleep(120);
      const shot = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 96,
      });
      writeFileSync(join(OUT, 'check-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
      const messages = await evaluate('errors.slice(-3)');
      if (messages.length) throw Error(name + ' ' + messages.join(' '));
      console.log(name, 'OK');
    }
  } else if (process.env.BAKE_SECTIONS) {
    const raw = await evaluate('window.bakeSections()');
    writeFileSync(join(OUT, 'metro-sections.json'), raw);
    console.log(raw.length, 'bytes for Blender');
  } else {
    for (const [name, ...args] of [
      ['platform', 'dwell', 1, 0, 3.6, 1.05, -0.09, 4],
      ['leqiao', 'arrive', 0.8, 1, 3.6, -1.15, -0.16, 1],
      ['museum', 'dwell', 2, 0, 3.6, 0.58, 0.087, 6],
      // Both faces of the island, the stair core and a train entering opposite.
      ['island', 'dwell', 3, -19, 6.1, -1.571, -0.05, 4, 'arrive', 4.6],
      ['island-far', 'arrive', 3, 8, 4.2, 2.4, -0.06, 6, 'dwell', 2],
      ['island-head', 'depart', 2, 5.2, 6.1, 1.571, -0.05, 5, 'dwell', 2],
      ['train', 'travel', 10, -1.1, 0, -1.53, -0.08],
      ['door', 'travel', 9, 1.4, 0.3, 0.27, -0.065],
      ['arrival', 'arrive', 1.693, 4, 3.8, -0.85, -0.09],
      ['cab1', 'arrive', 2.65, -2, 3.8, -0.72, -0.12, 1],
      ['cab4', 'arrive', 1.915, -2, 3.8, -0.72, -0.12, 4],
      ['cab6', 'arrive', 1.915, -2, 3.8, -0.72, -0.12, 6],
      ['nose', 'arrive', 1.915, -2, 3.8, -0.72, -0.12],
      ['tunnel', 'travel', 11.4, 2.55, 0.2, 0.1, -0.075],
      ['station', 'dwell', 3, 6, 3.4, -2.07, -0.09],
    ]) {
      if (!(await evaluate('shot(...' + JSON.stringify(args) + ')'))) throw Error('Missing draw ' + name);
      await sleep(150);
      const shot = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 94,
      });
      writeFileSync(join(OUT, 'check-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
      const messages = await evaluate('errors.slice(-2)');
      if (messages.length) throw Error(name + ' ' + messages.join(' '));
      console.log(name, 'OK');
    }
    for (const [name, station, back] of [
      ['hall', '南门', false],
      ['college', '望星桥苏大', true],
      ['suzhou', '拙政园苏博', true],
      ['pagoda', '北寺塔', true],
      ['mosaic', '养育巷', false],
      ['silk', '察院场', true],
      ['bridge', '悬桥巷', false],
      ['xing', '相门', true],
      ['le', '乐桥', false],
      ['lin', '临顿路', false],
      ['san', '三元坊', true],
      ['park', '南园北路', true],
      ['rail-concourse', '苏州火车站', false],
    ]) {
      if (!(await evaluate('hallShot(' + JSON.stringify(station) + ',' + back + ')'))) throw Error('No hall ' + station);
      const shot = await send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 94,
      });
      writeFileSync(join(OUT, 'check-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
      const errors = await evaluate('errors.slice(-2)');
      if (errors.length) throw Error(station + ' ' + errors.join(' '));
      console.log(station, 'OK');
    }
    console.log(
      await evaluate(
        `(async()=>{const t=performance.now();for(let i=0;i<45;i++){shot("travel",9+i*.02,0,0,-1.32,-.1,5);await new Promise(requestAnimationFrame)}return (performance.now()-t)/45})()`,
      ),
    );
  }
  browser.close();
} finally {
  await closeChrome();
  await server?.close();
}
