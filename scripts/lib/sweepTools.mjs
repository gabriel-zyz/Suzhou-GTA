// 扫街拍图的锁和清场、镜头对应的现实表行（sweep-plan 第 4 步第 4、6 项），grid-sweep.mjs 用。
//
// 拍图锁 data/cache/sweep/.shooting：写着拍图进程的 pid。第二个拍图进程按 pid 等（kill -0，最多 20 分钟），持锁的进程
// 死了就接过来。每次拍图起的无头 Chrome 记在 data/cache/sweep/.chrome-<node pid>.json（Chrome 的 pid、它的进程组、
// 用户目录）；doctor 按这些文件清：记它的 node 进程已经不在了，就杀掉那一组 Chrome、删掉用户目录。不用 pkill -f
// （T33：-f 比整条命令行，会连自己和别的会话一起杀或一起找到）。

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFrontageTable, realStreet, SIDES } from './frontageTable.mjs';

const alive = (pid) => { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 拿拍图锁；别的活着的进程拿着就等（最多 waitMin 分钟），等不到抛错。返回放锁的函数（进程退出时也放）。 */
export async function shootLock(sweepDir, { waitMin = 20, log = console.log } = {}) {
  const f = join(sweepDir, '.shooting');
  const t0 = Date.now();
  for (let said = false; ; ) {
    const holder = existsSync(f) ? +readFileSync(f, 'utf8').trim() : 0;
    if (!holder || holder === process.pid || !alive(holder)) break;
    if (Date.now() - t0 > waitMin * 60e3) throw new Error(`拍图锁 ${f} 被进程 ${holder} 拿着，等了 ${waitMin} 分钟还没放（它真在拍就再等；不在就跑 grid-sweep.mjs <格> doctor）`);
    if (!said) { log(`进程 ${holder} 在拍图，等它拍完（最多 ${waitMin} 分钟）……`); said = true; }
    await sleep(5000);
  }
  writeFileSync(f, String(process.pid));
  const release = () => { try { if (+readFileSync(f, 'utf8').trim() === process.pid) rmSync(f); } catch { /* gone */ } };
  process.once('exit', release);
  return release;
}

/** 记下这次拍图起的 Chrome（detached，自成一个进程组）：退出时杀整组，doctor 也认得。 */
export function trackChrome(sweepDir, chrome, profile) {
  const f = join(sweepDir, `.chrome-${process.pid}.json`);
  writeFileSync(f, JSON.stringify({ owner: process.pid, pid: chrome.pid, pgid: chrome.pid, profile, at: new Date().toISOString() }));
  const kill = () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* gone */ } try { rmSync(f); } catch { /* gone */ } };
  process.once('exit', kill);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => { kill(); process.exit(130); });
  return { file: f, kill };
}

/**
 * 清场：持锁进程死了就删锁；记 Chrome 的 node 进程死了就杀那组 Chrome、删用户目录；没人认领的 suzhou-shot-* 目录删掉；
 * 报出 T33 那种 `until grep` / `until ! pgrep` 等待循环（fix 时 kill 掉）；确认拍图起的 vite 关了 HMR。返回 { fixed, found }。
 */
export function doctor(sweepDir, { fix = true, gridSweepSrc = '' } = {}) {
  const fixed = [], found = [];
  const lock = join(sweepDir, '.shooting');
  if (existsSync(lock)) {
    const pid = +readFileSync(lock, 'utf8').trim();
    if (!alive(pid)) { if (fix) rmSync(lock); fixed.push(`拍图锁的进程 ${pid} 已经不在，删了锁`); }
    else if (pid !== process.pid) found.push(`进程 ${pid} 正拿着拍图锁（在拍图）`);
  }
  const claimed = new Set();
  for (const f of readdirSync(sweepDir).filter((f) => /^\.chrome-\d+\.json$/.test(f))) {
    let rec;
    try { rec = JSON.parse(readFileSync(join(sweepDir, f), 'utf8')); } catch { rmSync(join(sweepDir, f)); continue; }
    if (alive(rec.owner)) { claimed.add(rec.profile); continue; }
    if (fix) {
      try { process.kill(-rec.pgid, 'SIGKILL'); fixed.push(`杀了残留的 Chrome 进程组 ${rec.pgid}（拍图进程 ${rec.owner} 已不在）`); } catch { /* already gone */ }
      rmSync(rec.profile, { recursive: true, force: true });
      rmSync(join(sweepDir, f));
    } else found.push(`残留的 Chrome 进程组 ${rec.pgid}`);
  }
  // 没人认领、10 分钟没动的拍图用户目录（老版本没记 pid 的也在这里收）。
  for (const d of readdirSync(tmpdir()).filter((d) => d.startsWith('suzhou-shot-'))) {
    const p = join(tmpdir(), d);
    if (claimed.has(p)) continue;
    let age = 0;
    try { age = Date.now() - statSync(p).mtimeMs; } catch { continue; }
    if (age < 10 * 60e3) { found.push(`${p} 刚用过、没人认领，先不删`); continue; }
    if (fix) rmSync(p, { recursive: true, force: true });
    fixed.push(`删了残留的拍图目录 ${p}`);
  }
  // T33 的等待循环：命令行里有 `until grep` / `until ! pgrep` 的 shell。
  let ps = '';
  try { ps = execFileSync('ps', ['-axo', 'pid=,etime=,command='], { encoding: 'utf8' }); } catch { /* no ps */ }
  for (const line of ps.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/);
    if (!m || +m[1] === process.pid || !/until\s+(grep|!\s*pgrep)\b/.test(m[3])) continue;
    // (Only ones over half an hour: a short wait someone is running right now is left alone.)
    const [d, rest] = m[2].includes('-') ? m[2].split('-') : ['0', m[2]];
    const secs = +d * 86400 + rest.split(':').reduce((t, x) => t * 60 + +x, 0);
    if (fix && secs > 1800) { try { process.kill(+m[1], 'SIGTERM'); fixed.push(`kill 了空转的等待循环 ${m[1]}（跑了 ${m[2]}）：${m[3].slice(0, 80)}`); } catch { found.push(`等待循环 ${m[1]} kill 不掉`); } }
    else found.push(`等待循环 ${m[1]}（跑了 ${m[2]}${secs > 1800 ? '，像是空转' : ''}）：${m[3].slice(0, 80)}`);
  }
  if (gridSweepSrc && !/hmr:\s*false/.test(gridSweepSrc)) found.push('grid-sweep.mjs 拍图起的 vite 没关 HMR（createServer 要 hmr: false）');
  return { fixed, found };
}

/** 一点一方向镜头近处（30 m 内、左右各 60° 内）看得到的现实表行，按左右分：'左:桃花坞大街北12-14 右:桃花坞大街南50'。 */
export function rowsInView(core, tables, p, turn, { near = 30, half = 60 } = {}) {
  const h = ((p.bearing + turn) * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h);
  const seen = { 左: new Map(), 右: new Map() };
  for (const t of tables) for (const r of t.rows) {
    let side = null;
    for (const [x, y] of r.samples) {
      const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
      if (d > near || d < 0.5) continue;
      const ahead = (dx * fx + dy * fy) / d;
      if (ahead < Math.cos((half * Math.PI) / 180)) continue;
      side = dx * fy - dy * fx > 0 ? '右' : '左';
      break;
    }
    if (!side) continue;
    const key = `${t.road}${r.侧}`;
    if (!seen[side].has(key)) seen[side].set(key, []);
    seen[side].get(key).push(r.line);
  }
  const ranges = (ns) => {
    ns = [...new Set(ns)].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < ns.length; ) { let j = i; while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++; out.push(j > i ? `${ns[i]}-${ns[j]}` : `${ns[i]}`); i = j + 1; }
    return out.join(',');
  };
  return ['左', '右'].filter((s) => seen[s].size).map((s) => `${s}:${[...seen[s]].map(([k, ns]) => k + ranges(ns)).join(' ')}`).join(' ');
}

/** 一格的现实表，每行沿它那一侧取的现实点（离街中线 OFF，每 2 m 一个），给 rowsInView 用。 */
export function tablesForRows(core, files) {
  const out = [];
  for (const { road, file } of files) {
    const { rows, errors } = readFrontageTable(file);
    const real = realStreet(core, road);
    if (errors.length || !real) continue;
    for (const r of rows) {
      const [axis, side] = SIDES[r.侧], a = Math.min(+r.x从, +r.x到), b = Math.max(+r.x从, +r.x到);
      r.samples = [];
      for (let t = a; t <= b + 1e-6; t += Math.max(0.5, Math.min(2, (b - a) / 2))) r.samples.push(real.realPoint(axis, side, t));
      if (!r.samples.length) r.samples.push(real.realPoint(axis, side, a));
    }
    out.push({ road, rows });
  }
  return out;
}
