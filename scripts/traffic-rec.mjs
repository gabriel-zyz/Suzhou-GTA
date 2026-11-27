// 车流人流对照录制（ISSUES V45「第二次看图」，T58）：同一位置、同一种子，在真游戏里（无头 Chrome，有路边停车和行人）
// 把车流同步步进 WARM+SECS 秒（Math.random 按种子，像 checks.ts），逐车逐人记事件，用来比较一处改动前后。
//
//   node scripts/traffic-rec.mjs <根目录> <out.json> <名字:px,py,lx,ly> ...
//   node scripts/traffic-rec.mjs . data/cache/rec/new.json $(cat scripts/traffic-rec-spots.txt)
//     根目录：vite 的根。仓库本身就是现在的代码；对照旧版时另建一个目录，index.html、public、node_modules、
//       package.json、tsconfig.json 链到仓库，src 复制一份，把要比的文件换成 `git show HEAD:src/...`。
//     px,py 玩家站点，lx,ly 镜头看的点（地图米，x 东 y 北）。环境变量 SEEDS=1,2,3 WARM=20 SECS=90。
//   每个位置每个种子打一行事件计数；out.json 里 ev 是事件明细（id、位置、腿和车道偏移、ghost、挡它的），rows 是
//   80 m 内每秒一行车表，peds 是行人原地打转（6 s 里走了 3 m 以上、没出 2.5 m）的人数、人秒和位置。
//   事件：叠车（车身叠 >0.5 m 持续 ≥5 s）、顶牛（迎面都停、相贴 ≥5 s）、靠左 / 逆单行（≥2 s，离路口 12 m 外）、
//   绕回（开了 80 m 以上又回到 6 m 内同向）、原地转（慢于 1 m/s，2 s 里转过 137°）、甩头（1 s 偏 35° 以上再回正）、
//   急刹（1 s 里掉 8 m/s 以上）、无故停（不是红灯、前面没东西停 8 s）。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const REPO = resolve(new URL('..', import.meta.url).pathname);
const { createServer } = await import(REPO + '/node_modules/vite/dist/node/index.js');
const { gpuFlags, launchChrome } = await import(REPO + '/scripts/lib/chrome.mjs');
const [root, outFile, ...spots] = process.argv.slice(2);
const SEEDS = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const WARM = +(process.env.WARM ?? 20), SECS = +(process.env.SECS ?? 90);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  return { send: (method, params = {}, sessionId) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }), close: () => ws.close() };
}
const server = await createServer({ root: resolve(root), server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false }, logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
// (launchChrome removes the temp profile however the run ends, ^C and kill included; this file never removed it
// and its copies left 88 dirs behind, ISSUES T16. Copy this, not a bare mkdtempSync + spawn.)
const { profile, close: closeChrome } = launchChrome('suzhou-rec-', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), '--window-size=800,500', 'about:blank']);
const SIM = `async (spot, seed, WARM, SECS) => {
  const g = window.__game, T = g.traffic, graph = g.graph, signals = g.signals, cam = g.camera;
  const [px, py, lx, ly] = spot;
  g.player.teleport(px, py); T.reset(); g.crowd.reset();
  await new Promise((r) => setTimeout(r, 4000));
  const random = Math.random;
  let s0 = (seed * 7919) >>> 0; Math.random = () => { s0 = (s0 + 0x6D2B79F5) >>> 0; let t = s0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ev = [], rows = [];
  // (Out here, not in the try: the return below reads them; ISSUES V45 第二次看图, T58.)
  let pedSecs = 0; const pedSpots = [];
  try {
    T.reset(); g.crowd.reset(); signals.time = 0;
    cam.position.set(px, 1.7, -py); cam.lookAt(lx, 1.5, -ly); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const who = { x: px, y: py, z: 0, speed: 0, vehicle: null };
    const DT = 1 / 30, tmp = [0, 0, 0, 0];
    const st = new Map(), pairs = new Map(), pst = new Map();
    const motor = (a) => a.type === 0 || a.type === 2;
    const ang = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
    const legOf = (a) => a.legs?.[0] ? a.legs[0].leg.edge.id + ':' + a.legs[0].leg.dir + ' o' + a.legs[0].offset.toFixed(1) : '';
    const push = (kind, a, extra) => ev.push({ kind, t: +time.toFixed(1), id: a.id, type: a.type, x: +a.x.toFixed(1), y: +a.y.toFixed(1), v: +a.speed.toFixed(1), d: +Math.hypot(a.x - px, a.y - py).toFixed(0), leg: legOf(a), ...extra });
    const pen = (a, b) => {
      const ax = [Math.sin(a.heading), -Math.cos(a.heading)], bx = [Math.sin(b.heading), -Math.cos(b.heading)];
      const axes = [ax, [-ax[1], ax[0]], bx, [-bx[1], bx[0]]];
      const dx = b.x - a.x, dy = b.y - a.y; let m = Infinity;
      for (const [ux, uy] of axes) {
        const ra = a.spec.hl * Math.abs(ux * ax[0] + uy * ax[1]) + a.spec.hw * Math.abs(-ux * ax[1] + uy * ax[0]);
        const rb = b.spec.hl * Math.abs(ux * bx[0] + uy * bx[1]) + b.spec.hw * Math.abs(-ux * bx[1] + uy * bx[0]);
        m = Math.min(m, ra + rb - Math.abs(dx * ux + dy * uy));
      }
      return m;
    };
    let time = -WARM;
    const steps = (WARM + SECS) * 30;
    for (let step = 0; step < steps; step++) {
      time += DT; signals.update(DT); g.figures.begin(cam.position, time); T.update(DT, cam, who); g.crowd.update(DT, cam, who); g.figures.end();
      if (time < 0) continue;
      const as = T.agents;
      for (const a of as) {
        let w = st.get(a.id);
        if (!w) { w = { run: 0, x: a.x, y: a.y, h: a.heading, hist: [], spin: [], wrong: 0, wrongW: 0, still: 0, loops: 0, lastLoop: -99, slew: 0, brake: 0 }; st.set(a.id, w); }
        const free = !a.stunned && !a.out && Math.abs(a.yaw ?? 0) < 0.01 && Math.abs(a.spin ?? 0) < 0.01;
        const mv = Math.hypot(a.x - w.x, a.y - w.y); w.run += mv;
        const turn = Math.abs(ang(a.heading, w.h));
        // turning on the spot: heading change while moving under 1 m/s, summed over 2 s
        w.spin.push([time, a.speed < 1 && free ? turn : 0]); while (w.spin.length && w.spin[0][0] < time - 2) w.spin.shift();
        const spun = w.spin.reduce((s, q) => s + q[1], 0);
        if (spun > 2.4 && time - (w.spinT ?? -99) > 3) { w.spinT = time; push('原地转', a, { deg: Math.round(spun * 57.3) }); }
        w.x = a.x; w.y = a.y; w.h = a.heading;
        if (step % 10 === 0) {
          // per third of a second history
          w.hist.push([time, a.x, a.y, a.heading, a.speed, w.run]);
          if (w.hist.length > 400) w.hist.shift();
          const H = w.hist, n = H.length;
          // slew: >35 deg off the heading 1 s before and back within 15 deg of it 1 s later, moving > 4
          if (n >= 7 && free) {
            const p0 = H[n - 7], p1 = H[n - 4], p2 = H[n - 1];
            if (p1[4] > 4 && Math.abs(ang(p1[3], p0[3])) > 0.61 && Math.abs(ang(p2[3], p0[3])) < 0.26 && time - (w.slewT ?? -99) > 2) { w.slewT = time; push('甩头', a, { deg: Math.round(ang(p1[3], p0[3]) * 57.3) }); }
            const pb = H[n - 4];
            if (pb[4] - a.speed > 8 && time - (w.brakeT ?? -99) > 2) { w.brakeT = time; push('急刹', a, { from: +pb[4].toFixed(1) }); }
          }
          // came back round: within 6 m of a point it passed 80+ m of driving ago, facing the same way
          for (let i = 0; i < n - 1; i++) {
            const q = H[i];
            if (w.run - q[5] < 80) break;
            if (Math.hypot(a.x - q[1], a.y - q[2]) < 6 && Math.cos(ang(a.heading, q[3])) > 0.7 && time - w.lastLoop > 10) { w.lastLoop = time; w.loops++; push('绕回', a, { after: +(w.run - q[5]).toFixed(0), since: +(time - q[0]).toFixed(0) }); break; }
          }
          // wrong side / against a one-way, motor vehicles moving
          if (motor(a) && a.speed > 2 && free) {
            let best = null;
            graph.forEachNear(a.x, a.y, 12, (e, s2, d) => {
              if (d > e.w / 2 + 0.3) return;
              const L = e.line.length; if (s2 < 12 || s2 > L - 12) return;
              graph.point({ edge: e, dir: 1 }, s2, 0, tmp);
              const c = tmp[2] * Math.sin(a.heading) + tmp[3] * -Math.cos(a.heading);
              if (Math.abs(c) < 0.9) return;
              const k = c < 0 ? -1 : 1, r = (a.x - tmp[0]) * tmp[3] * k - (a.y - tmp[1]) * tmp[2] * k;
              if (!best || d < best.d) best = { e, d, k, r };
            });
            let bad = '';
            if (best) {
              if (best.e.oneway && best.e.oneway !== best.k) bad = '逆单行';
              else if (!best.e.oneway && best.r < -0.6) bad = '靠左';
            }
            if (bad) { w.wrong += 1 / 3; if (w.wrong >= 2 && !w.wrongDone) { w.wrongDone = true; push(bad, a, { edge: best.e.id, r: +best.r.toFixed(1), w: best.e.w, ghost: a.ghost > 0 }); } }
            else w.wrong = 0;
          }
          // long stop, nothing ahead, no light
          if (a.speed < 0.1 && !a.red && a.blocker === 0 && motor(a)) { w.still += 1 / 3; if (w.still >= 8 && !w.stillDone) { w.stillDone = true; push('无故停', a, { wait: +a.wait.toFixed(0) }); } } else { w.still = 0; w.stillDone = false; }
        }
      }
      if (step % 10 === 0) {
        for (const p of g.crowd.peds) {
          if (Math.abs(p.x - px) > 80 || Math.abs(p.y - py) > 80) continue;
          let q = pst.get(p); if (!q) { q = { h: [], flagged: false }; pst.set(p, q); }
          q.h.push([time, p.x, p.y]); while (q.h.length && q.h[0][0] < time - 6) q.h.shift();
          if (q.h.length >= 17) {
            let walked = 0, spread = 0; const f = q.h[0];
            for (let i = 1; i < q.h.length; i++) { walked += Math.hypot(q.h[i][1] - q.h[i - 1][1], q.h[i][2] - q.h[i - 1][2]); spread = Math.max(spread, Math.hypot(q.h[i][1] - f[1], q.h[i][2] - f[2])); }
            if (walked > 3 && spread < 2.5) { pedSecs += 1 / 3; if (!q.flagged) { q.flagged = true; pedSpots.push([+p.x.toFixed(0), +p.y.toFixed(0)]); } }
          }
        }
        const ms = as.filter(motor);
        for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
          const a = ms[i], b = ms[j];
          if (Math.abs(a.x - b.x) > 15 || Math.abs(a.y - b.y) > 15) continue;
          const key = a.id < b.id ? a.id + '-' + b.id : b.id + '-' + a.id;
          const p = pen(a, b), c = Math.cos(a.heading - b.heading);
          const dx = b.x - a.x, dy = b.y - a.y, fx = Math.sin(a.heading), fy = -Math.cos(a.heading);
          const lat = Math.abs(dx * fy - dy * fx), lon = Math.abs(dx * fx + dy * fy);
          const head = c < -0.8 && a.speed < 0.3 && b.speed < 0.3 && lat < a.spec.hw + b.spec.hw + 0.3 && lon < a.spec.hl + b.spec.hl + 2.5;
          const P = pairs.get(key) ?? { ov: 0, hd: 0, max: 0, ovDone: false, hdDone: false };
          if (p > 0.5) { P.ov += 1 / 3; P.max = Math.max(P.max, p); } else P.ov = 0;
          if (head) P.hd += 1 / 3; else P.hd = 0;
          if (P.ov >= 5 && !P.ovDone) { P.ovDone = true; push('叠车', a, { other: b.id, otype: b.type, pen: +P.max.toFixed(2), cos: +c.toFixed(2), ghost: [a.ghost > 0, b.ghost > 0], oleg: legOf(b), blk: [a.blocker, b.blocker] }); }
          if (P.hd >= 5 && !P.hdDone) { P.hdDone = true; push('顶牛', a, { other: b.id, otype: b.type, pen: +p.toFixed(2), oleg: legOf(b), blk: [a.blocker, b.blocker], wait: [+a.wait.toFixed(0), +b.wait.toFixed(0)] }); }
          pairs.set(key, P);
        }
        if (step % 30 === 0) for (const a of as) if (Math.hypot(a.x - px, a.y - py) < 80) rows.push([+time.toFixed(0), a.id, a.type, +a.x.toFixed(1), +a.y.toFixed(1), +(a.heading * 57.3).toFixed(0), +a.speed.toFixed(1), legOf(a), a.blocker, +a.wait.toFixed(0), a.red ? 1 : 0, a.ghost > 0 ? 1 : 0]);
      }
    }
    // the ones that came round 2+ times
    for (const [id, w] of st) if (w.loops >= 2) ev.push({ kind: '绕回多次', id, loops: w.loops });
  } finally { Math.random = random; }
  return { ev, rows, peds: { n: pedSpots.length, secs: Math.round(pedSecs), spots: pedSpots.slice(0, 12) } };
}`;
const results = {};
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); const f = join(profile, 'DevToolsActivePort'); if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0]; }
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await cdp(webSocketDebuggerUrl);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800)); return r.result.value; };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
  await send('Page.navigate', { url: `${base}?force&time=11:00&timestop` });
  for (let i = 0; i < 400 && !(await evaluate('!!(window.__game && window.__game.traffic && window.__game.figures)').catch(() => false)); i++) await sleep(500);
  await sleep(3000);
  for (const sp of spots) {
    const [name, coords] = sp.split(':');
    const c = coords.split(',').map(Number);
    for (const seed of SEEDS) {
      const r = await evaluate(`(${SIM})(${JSON.stringify(c)}, ${seed}, ${WARM}, ${SECS})`);
      results[`${name}#${seed}`] = r;
      const counts = {};
      for (const e of r.ev) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      console.log(name, seed, JSON.stringify(counts), r.peds ? 'peds ' + r.peds.n + ' ' + r.peds.secs + 's' : '');
      writeFileSync(outFile, JSON.stringify(results));
    }
  }
  browser.close();
} finally {
  await closeChrome();
  await server.close();
}
process.exit(0);
