// Browser walkthrough. The state clock is advanced to sample each phase.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'data/cache/shots');
mkdirSync(OUT, { recursive: true });
import { accessTrip } from './lib/metro-access.mjs';
import { auditEntrances } from './lib/metro-audit.mjs';
import { seamTrip } from './lib/metro-seam.mjs';
const access = process.argv.includes('--access');
const lift = process.argv.includes('--lift');
import { hubTrip } from './lib/metro-hub.mjs';
const hub = process.argv.includes('--hub');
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
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  // The page always counts as visible: the game pauses itself when the document is hidden (main.ts visibilitychange),
  // which headless Chrome reports when the Mac's screen locks or sleeps mid-run (a whole set of pause menus, ISSUES B102).
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "window.metroTestErrors=[];window.addEventListener('unhandledrejection',e=>metroTestErrors.push(String(e.reason)));window.addEventListener('error',e=>metroTestErrors.push(e.message));const realError=console.error;console.error=(...a)=>{if(a[0] instanceof Error || String(a[0]).includes('Program')||String(a[0]).includes('WebGL'))metroTestErrors.push(a.join(' '));realError(...a)};Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });",
  });
  const spawn = process.env.ENTRY ?? (hub ? '苏州火车站4口' : lift ? '南门站4口' : access ? '北寺塔站3口' : '南门站1口');
  await send('Page.navigate', {
    url: `${base}?spawn=${encodeURIComponent(spawn)}&lang=zh${process.env.QUERY ? `&${process.env.QUERY}` : ''}`,
  });
  for (let i = 0; i < 460 && !(await evaluate('!!(window.__game && window.__game.traffic)').catch(() => false)); i++) {
    if (i % 12 === 10) {
      const msg = await evaluate('window.metroTestErrors?.slice(-2)');
      if (msg?.length) throw Error(msg.join(' '));
    }
    await sleep(500);
  }
  if (!(await evaluate('!!window.__game')))
    throw Error('World did not start: ' + (await evaluate('document.body.innerText.slice(-450)')));
  const run = async (code) =>
    console.log(await evaluate('(()=>{try{const g=window.__game,m=g.metro;' + code + '}catch(e){return e.stack}})()'));
  const snap = async (name) => {
    await sleep(450);
    const errors = await evaluate('window.metroTestErrors.slice(-3)');
    if (errors?.length) throw Error(name + ' ' + errors.join(' '));
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
    writeFileSync(join(OUT, 'metro-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
    await run('return [g.hud.promptText,document.getElementById("street").innerText]');
  };
  const check = async (expr) => {
    if (!(await evaluate('(()=>{const g=__game,m=g.metro;return ' + expr + '})()'))) throw Error(expr);
  };
  const expected = ['exits', 'passage-exits'].flatMap((k) =>
    Object.entries(JSON.parse(readFileSync(join(ROOT, 'src/metro/' + k + '.json'), 'utf8'))).flatMap(([s, points]) =>
      Object.keys(points).map((n) => s + n),
    ),
  );
  await check('m.entries.every(p=>m.near(p.x,p.y,p.z)===p)');
  await check(
    'JSON.stringify(m.entries.filter(p=>!p.hub).map(e=>e.station+e.number).sort())===' +
      JSON.stringify(JSON.stringify(expected.sort())),
  );
  await run('return m.entries.filter(e=>!e.hub&&!e.curbGap).map(e=>e.station+e.number)');
  const entries = await evaluate('__game.metro.entries');
  writeFileSync(join(OUT, 'metro-placements.json'), JSON.stringify(entries, null, 2));
  await check('m.entries.every(e=>e.hub||e.curbGap>=1.64*(e.widthScale??1))');
  // Advance by small simulated WASD steps between live rendered frames, stopping on contact.
  const walk = async (yaw, axis, end) => {
    const ok = await evaluate(`(()=>{const g=__game,m=g.metro;m.yaw=${yaw};
    const distance=Math.abs(m.${axis}-(${end}));
    try{g.input.down.add("KeyW");
    let path=0;
    for(let step=0;path<distance-.008&&m.service&&step<1800;step++){
      const old=m.${axis},reverse=m.reverse;
      m.update(Math.min(.035,(distance-path)/2.25),g.input);
      const now=reverse===m.reverse?m.${axis}:(${axis === 'x' ? '0' : '64'}-m.${axis});
      const delta=now-old;
      if(Math.abs(delta)<.000001)break;
      path+=Math.abs(delta);
    }
    }finally{g.input.down.clear();}
    return [m.x,m.z,m.yaw,m.service?.station,m.service?.line.id,m.service?.aboard];})()`);
    console.log(ok);
    if (!Array.isArray(ok) || Math.abs(ok[axis === 'x' ? 0 : 1] - (end === 40.15 ? 64 - end : end)) > 0.095)
      throw Error('Path blocked ' + axis + ' ' + end);
  };
  if (process.argv.includes('--seam')) {
    await seamTrip({ evaluate, OUT });
    if (process.argv.includes('--repeat')) {
      // Immediately turn on the pavement and walk back to the same
      // entrance. No reload or position write between the two trips.
      writeFileSync(join(OUT, 'metro-seam-first.json'), readFileSync(join(OUT, 'metro-seam.json')));
      await seamTrip({ evaluate, OUT, repeat: true });
    }
  } else if (process.argv.includes('--audit')) {
    await auditEntrances({ entries, evaluate, snap, OUT });
  } else if (access) {
    await accessTrip({ evaluate, run, check, snap, sleep, walk });
  } else if (hub) {
    await hubTrip({ evaluate, run, check, snap, sleep, walk });
  } else {
    await snap('street');
    await run(
      'g.input.down.add("KeyW");return [g.player.position,g.view.yaw,m.entries.find(e=>e.station==="南门"&&e.number==="1")]',
    );
    for (let i = 0; i < 100 && !(await evaluate('!!__game.metro.service')); i++) await sleep(100);
    await run('g.input.down.clear();return [m.x,m.z,m.yaw,g.player.position,m.service]');
    await check('!!m.service');
    const before = await evaluate('[__game.crowd.tick,__game.clock.minutes]');
    await snap('door');
    const P = Math.PI;
    await walk(P / 2, 'x', 21);
    await snap('stairs');
    await walk(P / 2, 'x', -2);
    await snap('hall');
    await walk(0, 'z', 32);
    await check('g.crowd.tick>' + before[0] + ' && g.clock.minutes!==' + before[1]);
    await walk(P, 'z', 36);
    await snap('gates');
    await walk(P, 'z', 39.8);
    await walk(P, 'z', 40.15);
    await check('m.service.line.id===5');
    await walk(0, 'z', 15);
    await snap('down');
    await walk(0, 'z', 4);
    await walk(P / 2, 'x', 0);
    await run('m.yaw=0;m.service.phase="open";m.service.time=.999');
    await snap('platform');
    await walk(0, 'z', 0.12);
    await check('m.service.aboard');
    await run('m.yaw=-Math.PI/2');
    await snap('train');
    await run('m.service.tick(7);m.service.tick(1);m.service.time=10');
    await snap('tunnel');
    await run('m.service.time=21.9999');
    for (let i = 0; i < 100 && !(await evaluate('__game.metro.service.phase==="dwell"')); i++) await sleep(100);
    await run('m.service.time=100;m.yaw=Math.PI');
    await snap('held');
    await check('m.service.aboard && m.service.station==="南园北路" && m.service.phase==="dwell"');
    await walk(P, 'z', 4);
    for (let i = 0; i < 100 && !(await evaluate('__game.metro.service.phase==="depart"')); i++) await sleep(100);
    await check('!m.service.aboard && m.service.phase==="depart"');
    await snap('left');
    await walk(-P / 2, 'x', 2.85);
    await walk(P, 'z', 10.02);
    await run('for(let j=0;j<240;j++)m.update(.05,g.input);return [m.x,m.z]');
    await check('m.z>15&&m.z<18');
    await snap('escalator');
    await run('for(let j=0;j<330;j++)m.update(.05,g.input);return [m.x,m.z]');
    await check('m.z>=22.17&&m.z<22.21');
    await walk(P, 'z', 23.6);
    await walk(P / 2, 'x', 2);
    await walk(P, 'z', 39.5);
    await walk(-P / 2, 'x', 25);
    await snap('up');
    // Let main.ts consume the return value at the threshold and resume surface physics.
    await run('g.input.down.add("KeyW")');
    for (let i = 0; i < 120; i++) {
      if (
        await evaluate(
          '(()=>{const g=__game,m=g.metro,e=m.entries.find(e=>e.station==="南园北路"&&e.number==="2");return !m.service&&Math.hypot(g.player.position.x-e.x,-g.player.position.z-e.y)<.5})()',
        )
      )
        break;
      await sleep(50);
    }
    await run('g.input.down.clear();return [m.service,g.player.position,g.view.yaw]');
    await sleep(400);
    await check('!m.service && m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="2"');
    await snap('returned');
  }
  browser.close();
} finally {
  await closeChrome();
  await server?.close();
}
