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
import { downTo, outThrough, planTrip, planWalker, transferTrip } from './lib/metro-plan-trip.mjs';
const hub = process.argv.includes('--hub');
// --ends and --plan --side start at 乐桥 (B254, B255).
const leqiao = ['--transitions', '--ends', '--side', '--perf', '--transfer'].some((a) => process.argv.includes(a));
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
  const cold = process.argv.includes('--cold') && process.argv.includes('--transitions');
  const spawn =
    process.env.ENTRY ??
    (hub ? '苏州火车站4口' : lift ? '南门站4口' : access ? '北寺塔站3口' : leqiao && !cold ? '乐桥站1口' : '南门站1口');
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
    // B256: in every shot no passenger stands inside the player, on a flight or in a gallery as
    // much as on the platform (hall walkers against an upper player, platform ones below).
    const overlap =
      await evaluate(`(()=>{const m=__game.metro;if(!m.service||m.service.aboard)return null;const a=m.crowd.drawn;let best=9,w;
      for(let i=0;i<a.length;i+=6){if(a[i+4]!==(m.upper?0:1))continue;const d=Math.hypot(a[i]-m.x,a[i+1]-m.z);if(d<best){best=d;w=a.slice(i,i+6)}}return best<0.3?[best,w,m.x,m.z]:null})()`);
    if (overlap) throw Error(`metro-${name}.jpg 乘客和主角叠在一起 ` + JSON.stringify(overlap));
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
  if (process.argv.includes('--pits')) {
    // B258: street walkers stepped into entrance mouths and walked on air above
    // the flights (察院场 2口 under the 观前街 arcade). Stand at every entrance
    // in turn, let the crowd fill in, and count anyone inside a mouth.
    // PITS_OFF=1 measures the walkers without the B258 guard, for the record.
    if (process.env.PITS_OFF) await run('g.crowd.pits=null');
    const names = await evaluate('__game.metro.entries.filter(e=>!e.hub).map(e=>e.station+e.number)');
    const bad = [];
    for (let i = 0; i < names.length; i++) {
      await run(`const e=m.entries.filter(e=>!e.hub)[${i}];g.player.teleport(e.x+9*Math.sin(e.angle),e.y-9*Math.cos(e.angle),e.angle+Math.PI,e.z);g.view.yaw=e.angle;g.view.cut();`);
      // The reported mouth gets 30 s for the crowd to fill in and wander; the rest 3 s each.
      for (let k = 0; k < (names[i] === '察院场2' ? 30 : 3); k++) {
        await sleep(1000);
        const n = await evaluate(
          `(()=>{const g=__game,es=g.metro.entries;return g.crowd.peds.filter(p=>!p.dead&&g.metro.floors.opening(p.x,p.y,0)).map(p=>{
            const e=es.reduce((a,b)=>Math.hypot(b.x-p.x,b.y-p.y)<Math.hypot(a.x-p.x,a.y-p.y)?b:a);return e.station+e.number})})()`,
        );
        for (const mouth of n) bad.push(mouth);
      }
      if (names[i] === '察院场2') {
        await snap('pit-chayuanchang2');
        // Kept out, they must still get past: nobody stands held up at its rim.
        const held = await evaluate(
          `(()=>{const g=__game;return g.crowd.peds.filter(p=>!p.dead&&p.speed<0.15&&g.metro.floors.opening(p.x,p.y,1.2)).length})()`,
        );
        console.log('held at 察院场2 rim', held);
        if (process.env.PROBE)
          for (let k = 0; k < 6; k++) {
            console.log('probe', JSON.stringify(await evaluate(`(()=>{const g=__game;return g.crowd.peds.filter(p=>!p.dead&&g.metro.floors.opening(p.x,p.y,1.5)).map(p=>({x:+p.x.toFixed(1),y:+p.y.toFixed(1),h:+p.heading.toFixed(2),v:+p.speed.toFixed(2),st:p.state,r:p.route.length,w:p.route[0]&&[+p.route[0].x.toFixed(1),+p.route[0].y.toFixed(1)],veer:+p.veer.toFixed(2),stuck:+p.stuck.toFixed(1),leg:p.leg&&{e:p.leg.edge?.id,dir:p.leg.dir,s:+(p.leg.s??0).toFixed(1)},off:+p.offset.toFixed(2),q:!!p.queue,hall:!!p.hall,watch:!!p.watch}))})()`)));
            await sleep(700);
          }
        if (held > 4) throw Error('察院场 2 口边上堵住 ' + held + ' 人');
      }
    }
    const by = {};
    for (const mouth of bad) by[mouth] = (by[mouth] ?? 0) + 1;
    console.log('pits', names.length, 'entrances, walker-seconds inside a mouth:', bad.length ? JSON.stringify(by) : 'none');
    if (bad.length) throw Error('地铁口里有行人 ' + bad.length);
  } else if (process.argv.includes('--transitions')) {
    const { transitions } = await import('./lib/metro-transitions.mjs');
    if (cold) {
      // The loader saw 南门. Start outside the 乐桥 preview radius so that
      // the first sight of the station and its first shaders are timed.
      await run(`const e=m.entries.find(e=>e.station==='乐桥'&&e.number==='1');
        g.view.yaw=e.angle;
        g.player.teleport(e.x+15*Math.sin(e.angle),e.y-15*Math.cos(e.angle),e.angle+Math.PI,e.z);
        g.view.cut();`);
    }
    await sleep(3500);
    if (cold) await check('!m.visible && !m.service');
    // TRACE=1 also records a Chrome trace (GPU process, GC, frame marks) for the stalls the frame laps miss.
    const trace = process.env.TRACE && [];
    if (trace) {
      browser.on((msg) => msg.method === 'Tracing.dataCollected' && trace.push(...msg.params.value));
      await browser.send('Tracing.start', {
        transferMode: 'ReportEvents',
        traceConfig: {
          includedCategories: ['toplevel', 'v8.gc', 'gpu', 'disabled-by-default-gpu.service', 'blink.user_timing', 'devtools.timeline', 'viz'],
        },
      });
    }
    try {
      await transitions(evaluate, (r) => writeFileSync(join(OUT, 'metro-transitions.json'), JSON.stringify(r)));
    } finally {
      if (trace) {
        const done = new Promise((r) => browser.on((msg) => msg.method === 'Tracing.tracingComplete' && r()));
        await browser.send('Tracing.end');
        await done;
        writeFileSync(join(OUT, 'metro-transitions-trace.json'), JSON.stringify(trace));
      }
    }
  } else if (process.argv.includes('--perf')) {
    // B256: underground frames drew the whole train fleet three times over (6-7 M triangles).
    // Per stop: 3 s of live frames (ms only printed; QUERY=prof adds the per-part laps), and the heaviest of
    // twelve frames counted, whose triangle total must stay under the budget.
    const passes = async (tag, budget) => {
      // A fixed 40 ms interval can contain zero, one, or three frames.
      // Collect complete frames even on high-refresh and throttled screens.
      const each = await evaluate(`new Promise(resolve=>{
        const {renderer:r,input}=__game, draw=r.render, end=input.endFrame;
        let frame=[], samples=[];
        r.render=function(...args){draw.apply(this,args);frame.push(r.info.render.triangles)};
        input.endFrame=function(...args){
          end.apply(this,args);
          samples.push(frame);frame=[];
          if(samples.length===12){
            r.render=draw;input.endFrame=end;
            const total=a=>a.reduce((s,v)=>s+v,0);
            resolve(samples.sort((a,b)=>total(b)-total(a))[0]);
          }
        };
      })`);
      const frame = (await evaluate('window.__prof?.read()')) ?? {};
      await sleep(3000);
      const laps = (await evaluate('window.__prof?.read()')) ?? {};
      const total = each.reduce((a, b) => a + b, 0);
      console.log(
        'PERF',
        tag,
        `${(total / 1e6).toFixed(2)} M triangles`,
        JSON.stringify({
          main: laps['main thread'],
          gpu: laps['gpu (reflection + drawing)'],
          frames: laps.frames,
          programs: await evaluate('__game.renderer.info.programs.length'),
        }),
      );
      void frame;
      if (budget && total > budget) throw Error(`${tag} 一帧 ${(total / 1e6).toFixed(2)} M 三角形，超过 ${budget / 1e6} M`);
    };
    const walkTo = planWalker(evaluate);
    const pts = await evaluate('__game.metro.debugWalk("乐桥","1",false)');
    const hall = pts.findIndex((p, i) => i > 0 && p.y < pts[0].y - 5);
    await passes('street');
    await run('g.input.down.add("KeyW")');
    for (let i = 0; i < 100 && !(await evaluate('!!__game.metro.service')); i++) await sleep(100);
    await run('g.input.down.clear()');
    await check('!!m.service');
    // The walk runs street → corridor → hall → platform (B256): sample each level on the way.
    let last = hall;
    while (last + 1 < pts.length && Math.abs(pts[last + 1].y - pts[hall].y) < 1) last++;
    // The foot of the street flight: the corridor's own frame, the street no longer drawn.
    await walkTo(pts.slice(1, hall + 1), 'perf-in');
    // Passengers in view swing it 0.8–1.6 M (B256); before the fix 6–7 M.
    await passes('corridor', 2e6);
    await walkTo(pts.slice(hall + 1, last + 1), 'perf-hall');
    await check('m.upper');
    await passes('hall', 4e6);
    await walkTo(pts.slice(last + 1), 'perf-down');
    await check('!m.upper && Math.abs(m.y)<0.1');
    await passes('platform', 4.5e6);
    await run('m.debugBoard(m.service.line.id);m.service.phase="dwell";m.service.time=2');
    await passes('train', 4.5e6);
    if (process.env.LIGHTS) {
      console.log(
        'LIGHTS',
        JSON.stringify(
          await evaluate(
            '(()=>{const out={};__game.metro.model.scene.traverseVisible(o=>{if(o.isLight)out[o.type]=(out[o.type]||0)+1});return out})()',
          ),
        ),
      );
      await run('m.debugBoard(m.service.line.id);m.x=-6;m.z=3;m.service.phase="dwell";m.service.time=2');
      await passes('platform-again');
      await evaluate('(()=>{__game.metro.model.scene.traverse(o=>{if(o.isPointLight&&o.distance<10)o.visible=false})})()');
      await passes('platform-no-car-lamps');
    }
  } else if (process.argv.includes('--transfer')) {
    await transferTrip({ evaluate, run, check, snap, sleep });
  } else if (process.argv.includes('--seam')) {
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
    // B256: passengers step round, or wait behind, a player standing in their way; none walks through them.
    // Placed on this face only (z < 5.6, short of the island's axis at 6.1): past it the player took on the
    // other face, whose trains leave the play area, and the map check below failed now and then (B259).
    // Stand 1.2 m ahead of a walking passenger, three times (car doors first, z < 2.2), and watch 3 s of live frames each.
    for (let tries = 0, done = 0; done < 3 && tries < 40; tries++) {
      const placed = await evaluate(`(()=>{const m=__game.metro,a=m.crowd.drawn;
        for(let i=0;i<a.length;i+=6){if(a[i+3]<0.3||(${tries < 20 ? 1 : 0}&&a[i+1]>2.2))continue;const x=a[i]+1.2*Math.sin(a[i+2]),z=a[i+1]+1.2*Math.cos(a[i+2]);
          if(z<1.2||z>5.6||!m.allows(x,z))continue;m.x=x;m.z=z;m.yaw=a[i+2]+Math.PI;return [x,z];}return null})()`);
      if (!placed) {
        await sleep(500);
        continue;
      }
      let closest = Infinity;
      for (let k = 0; k < 30; k++) {
        await sleep(100);
        closest = Math.min(
          closest,
          await evaluate(
            '(()=>{const m=__game.metro,a=m.crowd.drawn;let best=Infinity,w;for(let i=0;i<a.length;i+=6){const d=Math.hypot(a[i]-m.x,a[i+1]-m.z);if(d<best){best=d;w=a.slice(i,i+6)}}if(best<0.5)window.__near=[w,m.x,m.z];return best})()',
          ),
        );
      }
      console.log('in the way at', placed.map((v) => v.toFixed(1)).join(','), 'closest passenger', closest.toFixed(2), 'm');
      if (closest < 0.35)
        throw Error(
          '乘客和主角叠在一起，最近 ' + closest.toFixed(2) + ' m ' + JSON.stringify(await evaluate('window.__near')),
        );
      done++;
    }
    await walkTo([(await evaluate('__game.metro.faceB')) ? { x: 20, z: 8.2 } : { x: -20, z: 4 }], 'aisle-back');
    // The map frame follows the line: -x is where this face's trains go,
    // east to 南园北路 on 5 号线 (B254). Before, it followed the exit used.
    await sleep(2500);
    console.log(
      'map frame',
      await evaluate(
        '(()=>{const m=__game.metro,s=m.service;try{const a=m.frameAngle,c=m.guide.centre(s.station),n=m.guide.centre(s.next);const vx=n.x-c.x,vy=n.y-c.y;return [(-Math.cos(a)*vx-Math.sin(a)*vy)/Math.hypot(vx,vy),m.x,m.z,m.faceB,m.upper,s.station,s.next]}catch(e){return {err:String(e),x:m.x,z:m.z,faceB:m.faceB,upper:m.upper,s:s&&{station:s.station,next:s.next,phase:s.phase,aboard:s.aboard,line:s.line.id,dir:s.direction}}}})()',
      ),
    );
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
    // B259: F sits on the nearest free bench place, never on a seated passenger,
    // and F again stands back into the aisle. Start beside a sitter's knees on
    // the platform side, the doors open: sitting there must not hold the train.
    const back = await evaluate('[__game.metro.x,__game.metro.z]');
    await run(
      'const tr=m.model.activeTrain.position.x;m.x=tr+1.63;m.z=0.4;m.yaw=Math.PI/2;m.service.phase="dwell";m.service.time=2;g.input.pressed.add("KeyF")',
    );
    await sleep(1500);
    const seat = await evaluate(`(()=>{const m=__game.metro,tr=m.model.activeTrain.position.x;
      return {k:m.sitting?.k,x:+(m.x-tr).toFixed(2),z:+m.z.toFixed(2),phase:m.service.phase}})()`);
    console.log('sit', JSON.stringify(seat));
    if (seat.k !== 1 || Math.abs(seat.z) < 1) throw Error('没坐下 ' + JSON.stringify(seat));
    for (const [x, side] of [
      [1.63, 1],
      [3.34, 1],
      [1.63, -1],
      [3.34, -1],
    ])
      if (Math.sign(seat.z) === side && Math.abs(seat.x - x) < 0.45) throw Error('坐到别人腿上 ' + JSON.stringify(seat));
    // Seated, every way of looking keeps the lens off the walker's head.
    for (const [yaw, tag] of [
      [0, 'wall'],
      [P / 2 + 0.5, 'along'],
      [P, 'aisle'],
    ]) {
      await run(`m.yaw=${yaw}`);
      await sleep(1200);
      const v = await evaluate(`(()=>{const m=__game.metro,c=m.model.camera.position,f=m.feet;
        return {back:+Math.hypot(c.x-f.x,c.z-f.z).toFixed(2),up:+(c.y-f.y).toFixed(2),yaw:+m.view.yaw.toFixed(2),lensZ:+c.z.toFixed(2)}})()`);
      console.log('seated lens', tag, JSON.stringify(v));
      if (tag === 'along') await snap('car-seated');
      if (v.back < 0.9) throw Error('坐着时镜头离人太近 ' + tag + ' ' + JSON.stringify(v));
      // Out over the aisle, clear of the wall that curves in above the bench.
      if (Math.abs(v.lensZ) > 0.6) throw Error('坐着时镜头贴到车厢壁 ' + tag + ' ' + JSON.stringify(v));
    }
    for (let i = 0; i < 160 && (await evaluate('__game.metro.service.phase==="dwell"')); i++) await sleep(100);
    await check('m.service.phase!=="dwell" && m.service.aboard && !!m.sitting');
    await run('g.input.pressed.add("KeyF")');
    await sleep(1500);
    const up = await evaluate(`(()=>{const m=__game.metro;return {sitting:!!m.sitting,z:+m.z.toFixed(2),aboard:m.service.aboard}})()`);
    console.log('stand', JSON.stringify(up));
    if (up.sitting || Math.abs(up.z) > 0.51 || !up.aboard) throw Error('没站起来 ' + JSON.stringify(up));
    await run(`m.x=${back[0]};m.z=${back[1]};g.view.cut()`);
    // Standing as the train pulls away, the walker sways a little over the ankles
    // (B259, user: some reaction, not overdone), and is upright again at speed.
    let sway = 0;
    for (let i = 0; i < 30; i++) {
      sway = Math.max(sway, Math.abs(await evaluate('__game.metro.carPull.lean')));
      await sleep(100);
    }
    console.log('sway', sway.toFixed(3), 'phase', await evaluate('__game.metro.service.phase'));
    if (!(sway > 0.02 && sway <= 0.16)) throw Error('起步时站着的人没晃或晃太大 ' + sway);
    await run('m.yaw=-Math.PI/2');
    await snap('train');
    // B259: aboard, the lens hung over the walker's head. Along and across the
    // car, the lens stands back from the walker and the figure is in view.
    for (const [yaw, tag] of [
      [-P / 2, 'aisle'],
      [P / 2, 'aisle-back'],
      [0, 'across'],
      [P, 'across-back'],
    ]) {
      await run(`m.yaw=${yaw}`);
      await sleep(700);
      const v = await evaluate(`(()=>{const m=__game.metro,c=m.model.camera.position,f=m.feet;
        return {back:+Math.hypot(c.x-f.x,c.z-f.z).toFixed(2),boom:+Math.hypot(c.x-f.x,c.z-f.z,c.y-f.y-1.57).toFixed(2),up:+(c.y-f.y).toFixed(2),x:+m.x.toFixed(2),z:+m.z.toFixed(2),along:Math.abs(Math.sin(m.view.yaw))>0.7,lensZ:+c.z.toFixed(2)}})()`);
      console.log('car lens', tag, JSON.stringify(v));
      await snap('car-' + tag);
      // Along the aisle the full 2.05 m boom; across, the 2.4 m wide car leaves about one metre.
      // A lens out through the car wall would stand further back than the car allows.
      // Judged by where the lens actually looks: left standing, it drifts round behind the walker.
      // The car's side walls stand 1.41 m from its middle; the lens keeps inside them.
      if (Math.abs(v.lensZ) > 1.2) throw Error('镜头穿出车厢 ' + tag + ' ' + JSON.stringify(v));
      // The boom from the head; looking down steeply, the 2.14 m ceiling holds the lens lower and the boom
      // comes to about 1.75 m, still well behind the walker (the bug left it at 0).
      if (v.boom < (v.along ? 1.6 : 0.9)) throw Error('车厢里镜头离人太近 ' + tag + ' ' + JSON.stringify(v));
    }
    await run('m.yaw=-Math.PI/2');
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
