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
import { downTo, outThrough, planTrip, planWalker } from './lib/metro-plan-trip.mjs';
const hub = process.argv.includes('--hub');
// --ends and --plan --side start at 乐桥 (B254, B255).
const leqiao = process.argv.includes('--ends') || process.argv.includes('--side');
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
      "window.metroTestErrors=[];window.addEventListener('unhandledrejection',e=>metroTestErrors.push(String(e.reason)));window.addEventListener('error',e=>metroTestErrors.push(e.message));const realError=console.error;console.error=(...a)=>{if(a[0] instanceof Error || String(a[0]).includes('Program')||String(a[0]).includes('WebGL'))metroTestErrors.push(a.join(' '));realError(...a)};Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });",
  });
  const spawn =
    process.env.ENTRY ??
    (hub ? '苏州火车站4口' : lift ? '南门站4口' : access ? '北寺塔站3口' : leqiao ? '乐桥站1口' : '南门站1口');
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
    const shot = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 90,
    });
    writeFileSync(join(OUT, 'metro-' + name + '.jpg'), Buffer.from(shot.data, 'base64'));
    // Every state check can pass while the lens sits inside a wall (one flat
    // colour) or outside the station box (solid black void). Judge the upper
    // 70% of the frame, clear of the HUD: luminance spread, and how many
    // 80 px cells of a 16 x 7 grid are entirely black. Normal shots: spread
    // >= 24, at most 8 black cells; a lens in a wall 4.6, one on the roof 18.
    const view = await evaluate(`(async()=>{
      const img=await createImageBitmap(await (await fetch('data:image/jpeg;base64,${shot.data}')).blob());
      const w=img.width,h=Math.round(img.height*.7),c=new OffscreenCanvas(w,h),g=c.getContext('2d');
      g.drawImage(img,0,0);
      const d=g.getImageData(0,0,w,h).data,cells=new Array(112).fill(0);
      let s=0,s2=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y*w+x)*4,v=.299*d[k]+.587*d[k+1]+.114*d[k+2];
        s+=v;s2+=v*v;if(v<10)cells[Math.floor(y*7/h)*16+Math.floor(x*16/w)]++;}
      const n=w*h,mean=s/n,cell=n/112;
      return {spread:Math.sqrt(s2/n-mean*mean),black:cells.filter(k=>k>.97*cell).length};})()`);
    if (!(view?.spread >= 12) || !(view.black < 13)) {
      const at = await evaluate(
        // On the street the metro frame is stale: give map metres (x east, y north, h up) instead.
        '(()=>{const g=__game,m=g.metro,p=g.player.position,c=g.view.camera.position;return m.service?' +
          '{x:m.x,z:m.z,faceB:m.faceB,feet:m.feet,lens:m.model.camera.position}:' +
          '{street:true,feet:[p.x,-p.z,p.y].map(v=>+v.toFixed(2)),lens:[c.x,-c.z,c.y].map(v=>+v.toFixed(2))}})()',
      );
      throw Error(
        `metro-${name}.jpg 画面不对（亮度方差 ${view?.spread?.toFixed(1)}，纯黑格 ${view?.black}）` + JSON.stringify(at),
      );
    }
    console.log(name, 'spread', view.spread.toFixed(1), 'black cells', view.black);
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
  // Crossing into the second line's frame or onto the other face of an island
  // turns the frame under the walker: distances and the target stay in the
  // frame the walk started in.
  const walk = async (yaw, axis, end) => {
    const ok = await evaluate(`(()=>{const g=__game,m=g.metro;m.yaw=${yaw};
    const back=(r,f)=>{let x=m.x,z=m.z;if(m.faceB!==f){x=-x;z=12.2-z;}if(m.reverse!==r){x=-x;z=64-z;}return {x,z};};
    const r0=m.reverse,f0=m.faceB;
    const distance=Math.abs(m.${axis}-(${end}));
    try{g.input.down.add("KeyW");
    let path=0;
    for(let step=0;path<distance-.008&&m.service&&step<1800;step++){
      const old=m.${axis},reverse=m.reverse,face=m.faceB;
      m.update(Math.min(.035,(distance-path)/2.25),g.input);
      const delta=back(reverse,face).${axis}-old;
      if(Math.abs(delta)<.000001)break;
      path+=Math.abs(delta);
    }
    }finally{g.input.down.clear();}
    const at=back(r0,f0);
    return [at.x,at.z,m.yaw,m.service?.station,m.service?.line.id,m.service?.aboard,m.faceB];})()`);
    console.log(ok);
    if (!Array.isArray(ok) || Math.abs(ok[axis === 'x' ? 0 : 1] - end) > 0.095)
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
  } else if (process.argv.includes('--ends')) {
    // B254. At 乐桥 Line 1 runs west-east and Line 4 north-south in reality.
    // Whatever exit we came in by, the map frame on each platform must agree
    // with that geography (not with the arithmetic in axisAngle), and both
    // ends of the Line 1 island must be walkable with the 4-car train in.
    await run('g.input.down.add("KeyW")');
    for (let i = 0; i < 100 && !(await evaluate('!!__game.metro.service')); i++) await sleep(100);
    await run('g.input.down.clear()');
    await check('!!m.service && m.service.station==="乐桥"');
    // -x of the occupied frame on the map: east = -cos, north = -sin.
    const along = (east, north) => `(()=>{const a=m.frameAngle;return -Math.cos(a)*${east}-Math.sin(a)*${north}})()>0.9`;
    // Line 1 (B3 island), face A: trains to 木渎 (west), so -x points west.
    await run('m.debugBoard(1);return [m.service.line.id,m.service.direction]');
    await sleep(2500);
    await check('m.service.line.id===1 && m.service.direction===-1');
    await check(along(-1, 0));
    // Both ends of the line 1 island, with a train at the platform.
    await run('m.service.phase="dwell";m.service.time=0;m.x=-55;m.z=3;m.yaw=Math.PI/2+0.4');
    await sleep(600);
    await snap('ends-l1-west');
    await run('m.service.phase="dwell";m.service.time=0;m.x=30;m.z=3;m.yaw=-Math.PI/2-0.5');
    await sleep(600);
    await snap('ends-l1-door30');
    await check('m.allows(30,0.3) && !m.allows(45,0.3)');
    await run('m.service.phase="dwell";m.service.time=0;m.x=55;m.z=3;m.yaw=-Math.PI/2-0.4');
    await sleep(600);
    await snap('ends-l1-east');
    // Line 4 (B2 side platforms, B255): face A trains run to 龙道浜, so -x
    // points at the next station; the other side runs the other way.
    await run('m.debugBoard(4,true);return [m.service.line.id,m.service.direction,m.faceB]');
    await sleep(2500);
    await check('m.service.line.id===4 && m.faceB && m.sf.deck.side');
    await check(
      '(()=>{const a=m.frameAngle,c=m.guide.centre(m.service.station),n=m.guide.centre(m.service.next);' +
        'const vx=n.x-c.x,vy=n.y-c.y;return (-Math.cos(a)*vx-Math.sin(a)*vy)/Math.hypot(vx,vy)>0.995})()',
    );
    await snap('ends-l4-across');
    await run('m.debugBoard(4);return [m.service.line.id,m.service.direction,m.faceB]');
    await sleep(2500);
    await check('m.service.line.id===4 && m.service.direction===-1');
    await check(along(0, 1));
  } else if (process.argv.includes('--plan')) {
    await planTrip({ evaluate, run, check, snap, sleep }, process.argv.includes('--side'));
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
    // Down the planned hall (B255) to 5 号线, then onto the face whose
    // trains run to 南园北路, past the end of the stair core.
    if (lift) {
      // Ride the cabin down first (B255: the lift opens into the planned hall).
      await run('g.input.down.add("KeyW");for(let i=0;i<57;i++)m.update(.04,g.input);g.input.down.clear()');
      await run('for(let i=0;i<200&&m.lift.busy;i++)m.update(.04,g.input);return [m.lift.y,m.lift.busy]');
      await check('!m.lift.busy && m.lift.y===6');
    }
    await downTo({ evaluate, check }, '南门', lift ? '4' : '1', 5);
    await snap('down');
    const walkTo = planWalker(evaluate);
    if ((await evaluate('__game.metro.service.direction')) !== 1) {
      await walkTo([{ x: -30, z: 2.95 }], 'past-core');
      await walk(P, 'z', 9.2);
    }
    await check('m.service.line.id===5 && m.service.direction===1');
    await walkTo([(await evaluate('__game.metro.faceB')) ? { x: 20, z: 8.2 } : { x: -20, z: 4 }], 'aisle');
    await check('g.crowd.tick>' + before[0] + ' && g.clock.minutes!==' + before[1]);
    // The map frame follows the line: -x is where this face's trains go,
    // east to 南园北路 on 5 号线 (B254). Before, it followed the exit used.
    await sleep(2500);
    await check(
      '(()=>{const a=m.frameAngle,c=m.guide.centre(m.service.station),n=m.guide.centre(m.service.next);' +
        'const vx=n.x-c.x,vy=n.y-c.y;return (-Math.cos(a)*vx-Math.sin(a)*vy)/Math.hypot(vx,vy)>0.995})()',
    );
    // Both ends of the island are open up to the end walls (B254).
    await walk(P / 2, 'x', -57);
    await run('m.yaw=Math.PI/2+0.25');
    await snap('platform-west-end');
    await walk(-P / 2, 'x', 57);
    await run('m.yaw=-Math.PI/2-0.25');
    await snap('platform-east-end');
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
    // Face the screen doors and look along the platform, not into the
    // white cheek of the stair core a step behind the walker.
    await run('m.yaw=-0.5;return m.yaw');
    await snap('left');
    // Back past the axis to the escalator at the foot of the same flight.
    await walk(-P / 2, 'x', 12.5);
    await walk(P, 'z', 6.9);
    await check('!m.faceB');
    await walk(-P / 2, 'x', -11.5);
    await run('for(let j=0;j<240;j++)m.update(.05,g.input);return [m.x,m.z]');
    await check('m.x>-8&&m.x<-3');
    await snap('escalator');
    await run('for(let j=0;j<330;j++)m.update(.05,g.input);return [m.x,m.z,m.upper]');
    await check('m.x>=0.66&&m.x<0.72&&m.upper');
    await snap('up');
    // Up to the planned hall and out through 南园北路 2 (B255).
    await outThrough({ evaluate, run, check, sleep }, '南园北路', '2');
    await snap('returned');
  }
  browser.close();
} finally {
  await closeChrome();
  await server?.close();
}
