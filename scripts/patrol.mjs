// 中午巡检 (ISSUES T74, 用户 12-17「做精简版，可以中午跑，这个时候我都在用 mac」): once a day (launchd, scripts/patrol.plist),
// only when there are commits since the last patrol, without Claude: the whole `npm run check`, the verify-game journeys
// (walk, ride the scooter, map and pause, teleport) and the frame rate of a walk, written to data/cache/patrol/<date>.md
// and latest.md, what got worse than the last patrol first. The first thing to read at the start of a session.
//
//   node scripts/patrol.mjs [--force]   (--force: run even with no new commit)
//
// Skips, saying why in latest.md: no new commit; a generation running (data/cache/build.lock: its data is half
// written). Waits its turn for the machine's one headless Chrome (lib/chrome.mjs's lock), as every shooter does.

import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lockHolder } from './lib/buildStamp.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DIR = join(ROOT, 'data/cache/patrol');
mkdirSync(DIR, { recursive: true });
const STATE = join(DIR, 'state.json');
const force = process.argv.includes('--force');
const now = new Date(), pad = (n) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const head = git('rev-parse', '--short', 'HEAD');
const prev = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null;
const latest = join(DIR, 'latest.md');

const skip = (why) => {
  const text = `# 巡检 ${day} ${clock}：没跑\n\n${why}\n\n上一次巡检：${prev ? `${prev.day} ${prev.clock}（${prev.head}），报告 data/cache/patrol/${prev.day}.md` : '还没有'}\n`;
  writeFileSync(latest, text);
  console.log(text);
  process.exit(0);
};
if (!force && prev?.head === head) skip(`上次巡检（${prev.day}）以来没有新提交（${head}）。`);
const holder = lockHolder(ROOT);
if (holder) skip(`有生成在跑（pid ${holder.pid}，${holder.script}，${holder.since} 起），数据写到一半，这次不巡检，明天中午照常再试。`);

const commits = prev ? git('log', '--oneline', `${prev.head}..HEAD`).split('\n').filter(Boolean) : git('log', '--oneline', '-5').split('\n');
const dirty = git('status', '--short').split('\n').filter(Boolean).length;
const t0 = Date.now();
const run = (label, cmd, args, env = {}) => {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 256 << 20, timeout: 3 * 3600_000 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  writeFileSync(join(DIR, `${day}-${label}.log`), out);
  console.log(`[patrol] ${label}：退出 ${r.status}，${Math.round((Date.now() - t) / 1000)} s`);
  return { status: r.status, out, secs: Math.round((Date.now() - t) / 1000) };
};

// ----- 1. the whole check -----
const check = run('check', process.execPath, ['scripts/check.mjs']);
const worse = check.out.split('\n').filter((l) => /\t(变差|出错)\s*$/.test(l) || /\s(变差|出错)$/.test(l)).map((l) => l.replace(/\s+/g, ' ').trim());
const tail = check.out.split('\n').find((l) => /全部不比基线差|项变差或出错/.test(l))?.trim() ?? `没找到总结行（退出 ${check.status}）`;

// ----- 2. the journeys: a player's walk, ride, map and pause, teleport -----
const JOURNEYS = ['walk', 'ride-ebike', 'map-and-pause', 'teleport'];
const journeys = JOURNEYS.map((j) => {
  const name = `patrol-${day}-${j}`;
  const r = run(`journey-${j}`, process.execPath, ['.claude/skills/verify-game/drive.mjs', 'run', name, `.claude/skills/verify-game/features/journeys/${j}.json`]);
  let log = null;
  try { log = JSON.parse(readFileSync(join(ROOT, 'data/cache/verify', name, 'log.json'), 'utf8')); } catch {}
  const errors = log?.errors?.length ?? log?.pageErrors?.length ?? null;
  const verdict = log?.result ?? log?.verdict ?? (r.status === 0 ? 'PASS' : 'FAIL');
  return { j, ok: r.status === 0 && /PASS/.test(String(verdict)) && !errors, verdict, errors, dir: `data/cache/verify/${name}/` };
});

// ----- 3. frame rate of a walk (fps-compare ours, one run) -----
const fps = run('fps', process.execPath, ['scripts/fps-compare.mjs', 'ours', '1']);
let frame = null;
for (const l of fps.out.split('\n')) { try { const o = JSON.parse(l); if (o && typeof o === 'object') frame = o; } catch {} }
const pick = (o, ...ks) => { for (const k of ks) if (o?.[k] != null) return o[k]; return null; };
const fpsNow = { fps: pick(frame, 'fps'), p95: pick(frame, 'p95', 'p95ms'), p99: pick(frame, 'p99', 'p99ms'), hitches: pick(frame, 'over33', 'hitches') };

// ----- the report: what got worse first -----
const bad = [];
if (worse.length) bad.push(`check 变差或出错 ${worse.length} 项：\n${worse.map((l) => `  - ${l}`).join('\n')}`);
for (const j of journeys) if (!j.ok) bad.push(`玩法 ${j.j} 没过（${j.verdict}，页面错误 ${j.errors ?? '?'}）：${j.dir}`);
if (prev?.fps?.fps && fpsNow.fps && fpsNow.fps < prev.fps.fps * 0.9) bad.push(`帧率掉了：${prev.fps.fps} → ${fpsNow.fps}`);
if (fpsNow.fps == null) bad.push(`帧率没量出来：见 data/cache/patrol/${day}-fps.log`);
const report = `# 巡检 ${day} ${clock}（${head}${dirty ? `，工作区有 ${dirty} 个没提交的改动` : ''}）

${bad.length ? `## 变差的\n\n${bad.map((b) => `- ${b}`).join('\n')}\n` : '## 变差的\n\n没有。\n'}
## 这次巡检的提交

${commits.map((c) => `- ${c}`).join('\n') || '- （无）'}

## 结果

- check：${check.secs} s，${tail}（全文 data/cache/patrol/${day}-check.log）
- 玩法：${journeys.map((j) => `${j.j} ${j.ok ? '过' : '没过'}`).join('，')}（证据 data/cache/verify/patrol-${day}-*/）
- 帧率（走路，fps-compare）：${fpsNow.fps ?? '?'} fps，p95 ${fpsNow.p95 ?? '?'} ms，p99 ${fpsNow.p99 ?? '?'} ms，超 33 ms ${fpsNow.hitches ?? '?'} 帧${prev?.fps?.fps ? `（上次 ${prev.fps.fps} fps）` : ''}
- 一共 ${Math.round((Date.now() - t0) / 60000)} 分钟
`;
writeFileSync(join(DIR, `${day}.md`), report);
writeFileSync(latest, report);
writeFileSync(STATE, JSON.stringify({ head, day, clock, fps: fpsNow }, null, 1));
console.log(report);
