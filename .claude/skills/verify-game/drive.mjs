#!/usr/bin/env node
// Drive 地上苏E like a player and keep the proof: starts its own vite, opens the game in its own
// headless Chrome (real GPU on the Mac, scripts/lib/chrome.mjs), runs a list of steps (keys, clicks,
// waits, reads, screenshots) and writes everything under data/cache/verify/<run>/.
//
//   node .claude/skills/verify-game/drive.mjs doctor
//   node .claude/skills/verify-game/drive.mjs run <run-name> <steps.json>
//   node .claude/skills/verify-game/drive.mjs cleanup
//
// Env: QUERY (URL params, default "force"; "title" for the title menu), SIZE (default 1280x800),
// URL (drive this address instead of starting vite). Must run outside the Claude Code sandbox (ISSUES T12).
//
// Steps (JSON array, run in order; any failing step stops the run with exit code 1):
//   {"key": "KeyW", "hold": 1500}      hold a key (KeyboardEvent.code) for ms; no hold = tap (80 ms)
//   {"keys": ["KeyW","ShiftLeft"], "hold": 2000}   hold several at once
//   {"click": "css selector"}          real mouse click at the element's centre
//   {"wait": 1000}                     let the game run ms
//   {"until": "js expr", "timeout": 10000, "label": "..."}   wait until expr is truthy, else fail
//   {"read": "js expr", "label": "..."}   record the value (window.__game is the game, g for short)
//   {"expect": "js expr", "label": "..."} record the value and fail if it is falsy
//   {"shot": "name"}                   screenshot -> <run>/<nn>-name.png
// In expressions `g` is window.__game.

import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('../../..', import.meta.url).pathname);
const { CHROME, gpuFlags } = await import(join(ROOT, 'scripts/lib/chrome.mjs'));
const PROFILE_PREFIX = 'suzhou-verify-';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [cmd, runName, stepsFile] = process.argv.slice(2);

function doctor() {
  const out = [];
  const ok = (name, pass, detail) => out.push({ name, pass, detail });
  const major = +process.versions.node.split('.')[0];
  ok('node 22/24', major === 22 || major === 24, process.versions.node);
  ok('chrome present', existsSync(CHROME), CHROME);
  ok('vite installed', existsSync(join(ROOT, 'node_modules/vite/package.json')), 'node_modules/vite');
  const data = join(ROOT, 'public/data');
  const json = existsSync(data) ? readdirSync(data).filter((f) => f.endsWith('.json')) : [];
  ok('world data built', json.length > 0, `${json.length} json in public/data`);
  let rev = '?';
  try { rev = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim() + (execSync('git status --porcelain', { cwd: ROOT }).toString().trim() ? '+dirty' : ''); } catch { /* not a repo */ }
  ok('revision', true, rev);
  const stale = readdirSync(tmpdir()).filter((f) => f.startsWith(PROFILE_PREFIX));
  ok('no stale verify profiles', stale.length === 0, stale.length ? `${stale.length} left; run cleanup` : 'none');
  for (const r of out) console.log(`${r.pass ? 'OK  ' : 'FAIL'} ${r.name}: ${r.detail}`);
  return out.every((r) => r.pass);
}

function cleanup() {
  // Only what this script started: Chrome processes whose profile is one of ours, and those profiles.
  try { execSync(`pkill -f -- '--user-data-dir=${tmpdir().replace(/\/$/, '')}/${PROFILE_PREFIX}'`); console.log('killed leftover verify Chrome'); } catch { /* none */ }
  for (const f of readdirSync(tmpdir()).filter((n) => n.startsWith(PROFILE_PREFIX))) {
    rmSync(join(tmpdir(), f), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    console.log(`removed ${f}`);
  }
  console.log(`evidence kept in ${join(ROOT, 'data/cache/verify')}`);
}

async function cdp(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) listeners.forEach((l) => l(msg));
  };
  return {
    send: (method, params = {}, sessionId) => new Promise((res, rej) => {
      pending.set(++id, { res, rej });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    }),
    on: (l) => listeners.push(l),
    close: () => ws.close(),
  };
}

// KeyboardEvent.code -> key / keyCode, enough for the game's keys.
function keyInfo(code) {
  if (/^Key[A-Z]$/.test(code)) return { key: code[3].toLowerCase(), keyCode: code.charCodeAt(3) };
  if (/^Digit\d$/.test(code)) return { key: code[5], keyCode: code.charCodeAt(5) };
  const table = { Space: [' ', 32], Escape: ['Escape', 27], Enter: ['Enter', 13], ShiftLeft: ['Shift', 16], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], BracketLeft: ['[', 219], BracketRight: [']', 221], Tab: ['Tab', 9] };
  const [key, keyCode] = table[code] ?? [code, 0];
  return { key, keyCode };
}

async function run() {
  if (!runName || !stepsFile) throw new Error('usage: drive.mjs run <run-name> <steps.json>');
  const steps = JSON.parse(readFileSync(resolve(stepsFile), 'utf8'));
  const OUT = join(ROOT, 'data/cache/verify', runName);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const log = { run: runName, query: process.env.QUERY ?? 'force', started: new Date().toISOString(), steps: [], console: [], errors: [] };
  try { log.revision = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim() + (execSync('git status --porcelain', { cwd: ROOT }).toString().trim() ? '+dirty' : ''); } catch { /* not a repo */ }
  const save = () => writeFileSync(join(OUT, 'log.json'), JSON.stringify(log, null, 2));
  const [W, H] = (process.env.SIZE ?? '1280x800').split('x').map(Number);

  const { createServer } = await import(join(ROOT, 'node_modules/vite/dist/node/index.js'));
  const server = process.env.URL ? null : await createServer({ root: ROOT, server: { port: 5195, strictPort: false }, logLevel: 'error', clearScreen: false });
  await server?.listen();
  const base = process.env.URL ?? server.resolvedUrls.local[0];
  log.url = `${base}?${log.query}`;
  const profile = mkdtempSync(join(tmpdir(), PROFILE_PREFIX));
  const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', ...gpuFlags(), `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
  let failed = null;
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(100);
      const f = join(profile, 'DevToolsActivePort');
      if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0];
    }
    if (!port) throw new Error('Chrome 没有打开调试端口（在沙箱里？见 ISSUES T12；或 $TMPDIR 残留太多，见 T16）');
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const browser = await cdp(webSocketDebuggerUrl);
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    browser.on((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.console.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`.slice(0, 500));
      if (m.method === 'Runtime.exceptionThrown') log.errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 800));
    });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression: `(async () => { const g = window.__game; return (${expression}); })()`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    // The game pauses when the document is hidden (main.ts visibilitychange); headless can report hidden when the Mac sleeps (ISSUES B102).
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(document, 'hidden', { get: () => false }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });" });
    await send('Page.navigate', { url: log.url });
    // Ready = the town is built and traffic is running, not just the page answering.
    const t0 = Date.now();
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) { await sleep(500); ready = await evaluate('!!(g && g.traffic && g.player)').catch(() => false); }
    if (!ready) throw new Error('游戏 120 秒内没载入好（window.__game.traffic 没出现）');
    log.loadSeconds = +((Date.now() - t0) / 1000).toFixed(1);
    await sleep(1500);
    console.log(`ready in ${log.loadSeconds}s at ${log.url}`);

    const key = async (codes, hold) => {
      for (const code of codes) await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, ...keyInfo(code), windowsVirtualKeyCode: keyInfo(code).keyCode });
      await sleep(hold);
      for (const code of codes) await send('Input.dispatchKeyEvent', { type: 'keyUp', code, ...keyInfo(code), windowsVirtualKeyCode: keyInfo(code).keyCode });
    };
    let n = 0;
    for (const step of steps) {
      const entry = { step };
      log.steps.push(entry);
      try {
        if (step.key || step.keys) await key(step.keys ?? [step.key], step.hold ?? 80);
        else if (step.click) {
          const at = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(step.click)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
          if (!at) throw new Error(`no element ${step.click}`);
          for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
        } else if (step.wait) await sleep(step.wait);
        else if (step.until) {
          const end = Date.now() + (step.timeout ?? 10000);
          let v;
          while (!(v = await evaluate(step.until)) && Date.now() < end) await sleep(200);
          entry.value = v;
          if (!v) throw new Error(`timed out waiting for ${step.label ?? step.until}`);
        } else if (step.read || step.expect) {
          entry.value = await evaluate(step.read ?? step.expect);
          if (step.expect && !entry.value) throw new Error(`expectation failed: ${step.label ?? step.expect}`);
        } else if (step.shot) {
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          const file = join(OUT, `${String(++n).padStart(2, '0')}-${step.shot}.png`);
          writeFileSync(file, Buffer.from(data, 'base64'));
          entry.file = file;
        } else throw new Error(`unknown step ${JSON.stringify(step)}`);
        entry.ok = true;
        console.log(`ok   ${step.label ?? JSON.stringify(step)}${entry.value !== undefined ? ` -> ${JSON.stringify(entry.value)}` : ''}`);
      } catch (err) {
        entry.ok = false;
        entry.error = String(err.message ?? err);
        failed = entry.error;
        console.log(`FAIL ${step.label ?? JSON.stringify(step)}: ${entry.error}`);
        const { data } = await send('Page.captureScreenshot', { format: 'png' }).catch(() => ({}));
        if (data) writeFileSync(join(OUT, 'failure.png'), Buffer.from(data, 'base64'));
        break;
      }
      save();
    }
    browser.close();
  } catch (err) {
    failed = String(err.message ?? err);
  } finally {
    log.finished = new Date().toISOString();
    log.result = failed ? `FAIL: ${failed}` : 'PASS';
    save();
    chrome.kill();
    await server?.close();
    if (chrome.exitCode === null) await new Promise((r) => { chrome.once('exit', r); setTimeout(r, 3000); });
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`${log.result}  (${log.errors.length} page errors)  evidence: ${OUT}`);
  process.exit(failed ? 1 : 0);
}

if (cmd === 'doctor') process.exit(doctor() ? 0 : 1);
else if (cmd === 'cleanup') cleanup();
else if (cmd === 'run') await run();
else { console.log('usage: drive.mjs doctor | run <run-name> <steps.json> | cleanup'); process.exit(2); }
