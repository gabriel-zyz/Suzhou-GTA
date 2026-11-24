// 看图录制（ISSUES V45「第 3 步甲批」，从全城看图普查 data/cache/looks/census 的录制脚本整理来）：在真游戏里
// （无头 Chrome，实时跑，不步进）按机位站好，录 SECS 秒的车表和人表，拍几张图，给看图的人和对照前后用。
//
//   node scripts/look-rec.mjs <输出目录> <机位id> ...
//   node scripts/look-rec.mjs data/cache/looks/新的 S3-108 S2-056
//   ROOT=<vite 根> SPOTS=<机位文件> SECS=60 REC_R=80 REC_DT=1 node scripts/look-rec.mjs ...
//     机位：默认 scripts/look-spots.json（普查 110 个机位：x 东 y 北，look 是镜头看的点，见文件里的 note）。
//     ROOT：默认仓库本身；对照旧版时另建一个目录，index.html、public、node_modules、package.json、tsconfig.json
//       链到仓库，src 复制一份，把要比的文件换成 `git show HEAD:src/...`（同 traffic-rec.mjs）。
//     REC_DT：车表、人表每隔几秒记一行（默认 1；看原地转、甩尾用 0.25，V45 转弯续项）。
//     OBL=20,12,6 斜俯视的机位往后、往上、往旁边几米（默认 38,32,12）。
//     FIX_S3_108=x,y 给某个机位指定站点（原点落在车道、水里、屋里时）。
//   每个机位一个目录：a-front.jpg（开录 1 s）、b-back.jpg、c-oblique.jpg（斜上方俯视）、d-front60.jpg（录完），
//   veh.csv、ped.csv（REC_R m 内每秒一行；车表带 ending、离出城点多远、在不在画面里），meta.json（站点、镜头、
//   附近的城界施工围挡 hoardings 和跨城界的路 crossings，量「穿围挡」「桥头当面消失」用）。
// 一次只开一个浏览器（ISSUES V45：并发开会丢显卡上下文、游戏卡死）。开之前先 `pgrep -f headless` 看有没有别的在跑。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const REPO = resolve(new URL('..', import.meta.url).pathname);
const { createServer } = await import(REPO + '/node_modules/vite/dist/node/index.js');
const { CHROME, gpuFlags } = await import(REPO + '/scripts/lib/chrome.mjs');
const [outDir, ...ids] = process.argv.slice(2);
if (!outDir || !ids.length) { console.error('用法见文件头：node scripts/look-rec.mjs <输出目录> <机位id> ...'); process.exit(2); }
const SECS = +(process.env.SECS ?? 60), REC_R = +(process.env.REC_R ?? 80), REC_DT = +(process.env.REC_DT ?? 1);
// OBL=<back>,<up>,<side>: the oblique camera this far behind, up and aside (m; default 38,32,12; 丁2 拍 12 m 斜俯视用 20,12,6).
const OBL = (process.env.OBL ?? '38,32,12').split(',').map(Number);
const all = JSON.parse(readFileSync(process.env.SPOTS ?? join(REPO, 'scripts/look-spots.json'), 'utf8')).spots;
const spots = ids.map((id) => all.find((s) => s.id === id) ?? console.error('没有这个机位', id)).filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 1024, H = 640;
async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  return { send: (method, params = {}, sessionId) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }), close: () => ws.close() };
}
const server = await createServer({ root: resolve(process.env.ROOT ?? REPO), server: { port: 5700 + Math.floor(Math.random() * 200), strictPort: false, hmr: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const profile = mkdtempSync(join(tmpdir(), 'suzhou-look-'));
const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore', detached: true });
const kill = () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch { try { chrome.kill('SIGKILL'); } catch {} } };
process.on('SIGINT', () => { kill(); process.exit(1); });
// Page-side helpers.
const PAGE = `(() => {
  const g = window.__game;
  g.view.update = () => {};
  g.camera.fov = 55; g.camera.updateProjectionMatrix();
  const V = g.camera.position.constructor, v = new V();
  window.__hide = () => { const cv = document.querySelector('canvas'); document.body.querySelectorAll('*').forEach((e) => { if (e !== cv && !e.contains(cv) && e.tagName !== 'SCRIPT') e.style.visibility = 'hidden'; }); }; __hide();
  const ip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  window.__lr = {
    cam(ex, ey, eh, tx, ty, th) { const c = g.camera; c.position.set(ex, eh, -ey); c.lookAt(tx, th, -ty); c.updateMatrixWorld(); },
    place(x, y) { g.player.teleport(x, y); g.traffic.reset(); g.crowd.reset(); g.boats?.reset?.(); g.animals?.reset?.(); },
    // In the camera's view (frustum only, not occlusion).
    seen(x, y, z) { v.set(x, z + 1, -y).project(g.camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1 ? 1 : 0; },
    stand(x, y) {
      const p = g.player.position, px = p.x, py = -p.z;
      const inB = g.boundary ? g.boundary.contains(px, py) : true;
      const t = g.terrain, water = t.inWater(px, py) && !(t.deckAt && t.deckAt(px, py));
      const q = { x: px, y: py }; g.walls.resolveCircle(q, 0.4, p.y); const pushed = Math.hypot(q.x - px, q.y - py);
      const inBldg = (g.world.buildings || []).some((b) => ip(px, py, b.p));
      return { px: +px.toFixed(1), py: +py.toFixed(1), h: +p.y.toFixed(2), moved: +Math.hypot(px - x, py - y).toFixed(2), inB, water, swim: !!g.player.swim, pushed: +pushed.toFixed(2), inBldg };
    },
    async edge(x, y, r) {
      const near = (c) => Math.hypot(c.x - x, c.y - y) < r;
      const B = g.boundary ? await import('/src/world/boundary.ts') : null;
      return { crossings: g.boundary ? g.boundary.roadCrossings(g.world, g.terrain.elevated).filter(near).map((c) => ({ x: +c.x.toFixed(1), y: +c.y.toFixed(1), dx: +c.dx.toFixed(3), dy: +c.dy.toFixed(3), w: c.w })) : [],
        hoardings: (B && B.hoardings ? B.hoardings(g.boundary, g.world, g.terrain) : []).filter((h) => Math.hypot((h.ax + h.bx) / 2 - x, (h.ay + h.by) / 2 - y) < r) };
    },
    startRec(px, py, secs, R) {
      const ids = new Map(); let next = 1; const last = new Map();
      const out = { v: [], p: [], t0: performance.now() };
      window.__rec = out;
      let n = 0;
      const tick = () => {
        const t = +((performance.now() - out.t0) / 1000).toFixed(2);
        for (const a of g.traffic.agents) { if (Math.hypot(a.x - px, a.y - py) > R) continue; out.v.push([n, t, a.id, a.type, +a.x.toFixed(2), +a.y.toFixed(2), +(a.heading * 57.2958).toFixed(0), +a.speed.toFixed(2), a.ghost > 0 ? 1 : 0, a.red ? 1 : 0, a.blocker ?? '', a.out ? 1 : 0, a.stunned ? 1 : 0, a.ending ? 1 : 0, Number.isFinite(a.outFrom) && a.path ? +(Math.max(0, a.outFrom) - a.d).toFixed(1) : '', +(a.wait ?? 0).toFixed(1), this.seen(a.x, a.y, a.z ?? 0)]); }
        for (const p of g.crowd.peds) { if (Math.hypot(p.x - px, p.y - py) > R) continue; let id = ids.get(p); if (!id) { id = next++; ids.set(p, id); } const L = last.get(p); let sp = ''; if (L) sp = +(Math.hypot(p.x - L[1], p.y - L[2]) / Math.max(0.01, t - L[0])).toFixed(2); last.set(p, [t, p.x, p.y]); const tr = g.terrain; out.p.push([n, t, id, +p.x.toFixed(2), +p.y.toFixed(2), +(p.heading * 57.2958).toFixed(0), sp, +p.speed.toFixed(2), p.state, p.look?.sex ?? '', p.party ? (ids.get(p.party) ?? 0) : 0, tr.inWater(p.x, p.y) && !(tr.deckAt && tr.deckAt(p.x, p.y)) ? 1 : 0, this.seen(p.x, p.y, p.z ?? 0)]); }
        n++;
      };
      tick();
      out.timer = setInterval(tick, ${Math.round(REC_DT * 1000)});
      setTimeout(() => clearInterval(out.timer), secs * 1000 + 300);
      return true;
    },
    frames() { return g.renderer.info.render.frame; },
  };
  return true;
})()`;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); const f = join(profile, 'DevToolsActivePort'); if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0]; }
  if (!port) throw new Error('Chrome 没有打开调试端口');
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await cdp(webSocketDebuggerUrl);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
  await send('Page.navigate', { url: `${base}?force&lang=zh&time=11:00&timestop` });
  for (let i = 0; i < 400 && !(await evaluate('!!(window.__game && window.__game.traffic && window.__game.crowd)').catch(() => false)); i++) await sleep(500);
  await sleep(3000);
  await evaluate(PAGE);
  const shot = async (file) => { await evaluate('__hide()'); const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 62 }); writeFileSync(file, Buffer.from(data, 'base64')); };
  for (const s of spots) {
    const dir = join(outDir, s.id); mkdirSync(dir, { recursive: true });
    // The spot itself, else the nearest of rings round it that is in town, dry, not in a house and not pushed.
    const tries = [[s.x, s.y]]; for (const r of [4, 8, 14, 22, 32, 45]) for (let k = 0; k < 8; k++) tries.push([+(s.x + r * Math.cos(k * Math.PI / 4)).toFixed(1), +(s.y + r * Math.sin(k * Math.PI / 4)).toFixed(1)]);
    const fix = process.env[`FIX_${s.id.replace('-', '_')}`]; if (fix) tries.unshift(fix.split(',').map(Number));
    let st = null, at = null;
    for (const [x, y] of tries) {
      await evaluate(`__lr.place(${x}, ${y})`); await sleep(at ? 900 : 2500);
      st = await evaluate(`__lr.stand(${x}, ${y})`); at = [x, y];
      st.ok = st.inB && !st.water && !st.swim && !st.inBldg && st.moved < 1 && st.pushed < 0.05; if (st.ok) break;
    }
    // No try stood: say so and skip the spot rather than record wherever the last try left the player (丙5 R92:
    // two spots off the town's edge were recorded at the spot before).
    if (!st.ok) { console.error(`[look-rec] ${s.id}：周围 ${tries.length} 个点都站不住，没录`); process.exitCode = 1; continue; }
    const [x, y] = [st.px, st.py];
    const [lx, ly] = [s.look[0] + (x - s.x), s.look[1] + (y - s.y)]; const L = Math.hypot(lx - x, ly - y) || 1, ux = (lx - x) / L, uy = (ly - y) / L;
    const front = `__lr.cam(${x + ux * 1.2}, ${y + uy * 1.2}, ${st.h + 1.65}, ${x + ux * 40}, ${y + uy * 40}, ${st.h + 1.3})`;
    const back = `__lr.cam(${x - ux * 1.2}, ${y - uy * 1.2}, ${st.h + 1.65}, ${x - ux * 40}, ${y - uy * 40}, ${st.h + 1.3})`;
    const obl = `__lr.cam(${x - ux * OBL[0] + uy * OBL[2]}, ${y - uy * OBL[0] - ux * OBL[2]}, ${st.h + OBL[1]}, ${x + ux * 10}, ${y + uy * 10}, ${st.h})`;
    await evaluate(front); await sleep(5000); // streaming in
    const f0 = await evaluate('__lr.frames()');
    const edge = await evaluate(`__lr.edge(${x}, ${y}, 200)`);
    await evaluate(`__lr.startRec(${x}, ${y}, ${SECS}, ${REC_R})`);
    const t0 = Date.now();
    await sleep(1000); await shot(join(dir, 'a-front.jpg'));
    await evaluate(back); await sleep(1200); await shot(join(dir, 'b-back.jpg'));
    await evaluate(obl); await sleep(1500); await shot(join(dir, 'c-oblique.jpg'));
    await evaluate(front);
    const away = [1, (Date.now() - t0) / 1000]; // seconds the camera wasn't on the front view (the seen column)
    while (Date.now() - t0 < SECS * 1000 + 600) await sleep(500);
    await shot(join(dir, 'd-front60.jpg'));
    const f1 = await evaluate('__lr.frames()');
    const rec = await evaluate('({ v: __rec.v, p: __rec.p })');
    const meta = { spot: s, tried: at, stand: st, frames: f1 - f0, secs: (Date.now() - t0) / 1000, cam: { front, back, obl }, notFront: away, ...edge };
    writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
    writeFileSync(join(dir, 'veh.csv'), 'n,t,id,type(0车1电瓶2公交3自行车),x(东),y(北),heading_deg(前进方向=(sin h,-cos h)：0朝南 90朝东 180朝北),speed,ghost,red,blocker,out,stunned,ending,to_out(离出城点米),wait,seen(在画面里)\n' + rec.v.map((r) => r.join(',')).join('\n') + '\n');
    writeFileSync(join(dir, 'ped.csv'), 'n,t,id,x(东),y(北),heading_deg(同车表),speed_by_pos,speed_field,state(0走1倒2逃3躲),sex,party,water(水里且不在桥面),seen\n' + rec.p.map((r) => r.join(',')).join('\n') + '\n');
    console.log(s.id, JSON.stringify(st), 'fps', ((f1 - f0) / meta.secs).toFixed(1), 'veh rows', rec.v.length, 'ped rows', rec.p.length, 'hoardings', edge.hoardings.length);
  }
  browser.close();
} finally {
  kill();
  await server.close();
  await sleep(1000);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(0);
