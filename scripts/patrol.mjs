// 中午巡检 (ISSUES T74, 用户 12-17「做精简版，可以中午跑，这个时候我都在用 mac」): once a day (launchd, scripts/patrol.plist),
// only when there are commits since the last patrol, without Claude: the whole `npm run check`, the verify-game journeys
// (walk, ride the scooter, map and pause, teleport) and the frame rate of a walk, written to data/cache/patrol/<date>.md
// and latest.md, what got worse than the last patrol first. The first thing to read at the start of a session.
//
//   node scripts/patrol.mjs [--force] [--audit]   (--force: run even with no new commit; --audit: the 审关 part on any day)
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
  // (PATROL_REUSE=1: today's logs read back instead of running again, to try the report.)
  const reuse = join(DIR, `${day}-${label}.log`);
  if (process.env.PATROL_REUSE && existsSync(reuse)) { const out = readFileSync(reuse, 'utf8'); return { status: /项变差或出错/.test(out) ? 1 : 0, out, secs: 0 }; }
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

// ----- 审关 (T48, 用户 12-17): every check item's verdict kept by day; on Mondays, what each caught in the last week and
// which have caught nothing (never 变差 or 出错) in the last four weeks of patrols, for the user to decide on -----
const HIST = join(DIR, 'history.json');
const hist = existsSync(HIST) ? JSON.parse(readFileSync(HIST, 'utf8')) : {};
const items = {};
for (const l of check.out.split('\n')) {
  const m = l.match(/^\d+\s+(.+?)\s*(-?[\d.]+|NaN|—)\s+(-?[\d.]+|NaN|—)?\s*(通过|变差|出错|记录)\s*$/);
  if (m) items[m[1].slice(0, 48)] = [m[2], m[4]];
}
hist[day] = items;
writeFileSync(HIST, JSON.stringify(hist, null, 1));
let audit = '';
if (now.getDay() === 1 || process.argv.includes('--audit')) {
  const since = (d) => { const t = new Date(now); t.setDate(t.getDate() - d); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
  const days = Object.keys(hist).sort(), week = days.filter((d) => d >= since(7)), month = days.filter((d) => d >= since(28));
  const caught = (d, k) => ['变差', '出错'].includes(hist[d][k]?.[1]);
  const names = [...new Set(month.flatMap((d) => Object.keys(hist[d])))];
  const hits = names.map((k) => [k, week.filter((d) => caught(d, k))]).filter(([, w]) => w.length);
  const quiet = names.filter((k) => hist[day][k]?.[1] !== '记录' && !month.some((d) => caught(d, k)));
  const full = days.length && days[0] <= since(28);
  audit = `\n## 审关（每周一）\n\n- 过去一周报过变差或出错的关：${hits.length ? hits.map(([k, w]) => `${k}（${w.join('、')}）`).join('；') : '没有'}\n`
    + `- ${full ? '四周' : `巡检记录还不满四周（从 ${days[0]} 起）`}一次都没报过的关 ${quiet.length} 道${full ? '，交用户定删不删或降成只打印' : '，满四周再列给用户'}：${quiet.slice(0, 60).join('；')}${quiet.length > 60 ? '……' : ''}\n`;
}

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
${audit}`;
writeFileSync(join(DIR, `${day}.md`), report);
writeFileSync(latest, report);
writeFileSync(STATE, JSON.stringify({ head, day, clock, fps: fpsNow }, null, 1));
console.log(report);
