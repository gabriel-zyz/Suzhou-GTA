// 生成试跑 (ISSUES T72, 用户 12-17): one generator step tried on the map as it is, shot old and new from the same
// cameras, in a minute or two instead of a 40-minute build-mini. For the trial rounds of a change (does it look right,
// which of two ways); the change still goes in through a full build, its invariants, check and blind review.
//
//   node scripts/try-step.mjs <module> <export> <spots> [--base=<map.json>] [--tag=<name>] [--keep-old] [--args=<json>]
//     <module>: a file under scripts/ (e.g. scripts/lib/moatLawn.mjs) whose <export> is a step `fn(world, { log, ...args })`
//       that changes the map in place, as finishMap's steps do.
//     <spots>: shot.mjs's "name x,y,h tx,ty,th ..." as one string, or a file holding it.
//     --base: the map to start from (default public/data/suzhou-mini.json; e.g. a copy saved before the step went in).
//     --keep-old: reuse the old shots of the last try with this tag (same spots), shoot only the new.
//   -> data/cache/try/<tag>/: map.json (the base with the step), old/ new/ (shots), pairs/<name>.jpg (old | new) and
//      all.jpg. public/ is never written: the shots are taken with shot.mjs's MAP.
//
// What it does not do: the steps after this one in finishMap (trees out of houses, …), invariants, the table checks.
// A step already in the base map is not undone: give --base a map from before it (or a map built without it).

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
if (pos.length < 3) {
  console.error('用法：node scripts/try-step.mjs <模块> <导出名> <机位> [--base=地图] [--tag=名] [--keep-old] [--args=json]');
  process.exit(2);
}
const [modPath, exportName, spotsArg] = pos;
const spotsText = existsSync(spotsArg) ? readFileSync(spotsArg, 'utf8') : spotsArg;
const tok = spotsText.trim().split(/\s+/);
if (tok.length % 3) { console.error('[try] 机位要三个一组：名 x,y,h tx,ty,th'); process.exit(2); }
const spots = [];
for (let i = 0; i < tok.length; i += 3) spots.push(tok.slice(i, i + 3));
const tag = String(opt.tag ?? basename(modPath).replace(/\.m?js$/, ''));
const base = resolve(String(opt.base ?? join(ROOT, 'public/data/suzhou-mini.json')));
const dir = join(ROOT, 'data/cache/try', tag);
mkdirSync(dir, { recursive: true });

// ----- the step -----
const t0 = Date.now();
const world = JSON.parse(readFileSync(base, 'utf8'));
const mod = await import(pathToFileURL(resolve(modPath)).href);
const fn = mod[exportName];
if (typeof fn !== 'function') { console.error(`[try] ${modPath} 里没有函数 ${exportName}`); process.exit(2); }
const before = { buildings: world.buildings.length, infill: world.infill.length / 7, trees: world.trees.length / 4, green: world.green.length, roads: world.roads.length };
await fn(world, { log: (s) => console.log(s), ...(opt.args ? JSON.parse(String(opt.args)) : {}) });
const after = { buildings: world.buildings.length, infill: world.infill.length / 7, trees: world.trees.length / 4, green: world.green.length, roads: world.roads.length };
const mapOut = join(dir, 'map.json');
writeFileSync(mapOut, JSON.stringify(world));
const diff = Object.keys(before).filter((k) => before[k] !== after[k]).map((k) => `${k} ${before[k]} → ${after[k]}`);
console.log(`[try] ${exportName} 跑了 ${((Date.now() - t0) / 1000).toFixed(1)} s；${diff.join('，') || '数量没变'}`);

// ----- the shots: old (the base) and new (the base with the step), one game load each -----
const shoot = (which, map) => {
  const named = spots.map(([n, a, b]) => `try-${tag}-${which}-${n} ${a} ${b}`).join(' ');
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/shot.mjs'), named], { cwd: ROOT, env: { ...process.env, MAP: map }, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) { console.error(`[try] 拍${which === 'old' ? '旧' : '新'}图没拍完（退出 ${r.status}）`); process.exit(1); }
  const out = join(dir, which);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [n] of spots) {
    const f = join(ROOT, 'data/cache/shots', `try-${tag}-${which}-${n}.png`);
    if (existsSync(f)) { cpSync(f, join(out, `${n}.png`)); rmSync(f); }
  }
};
const haveOld = opt['keep-old'] && spots.every(([n]) => existsSync(join(dir, 'old', `${n}.png`)));
if (opt['keep-old'] && !haveOld) console.log('[try] 上次没有这些机位的旧图，重拍');
if (!haveOld) shoot('old', base);
shoot('new', mapOut);

// ----- old | new side by side -----
const magick = spawnSync('magick', ['-version']).status === 0;
if (magick) {
  const pairs = join(dir, 'pairs');
  rmSync(pairs, { recursive: true, force: true });
  mkdirSync(pairs, { recursive: true });
  const made = [];
  for (const [n] of spots) {
    const o = join(dir, 'old', `${n}.png`), w = join(dir, 'new', `${n}.png`), p = join(pairs, `${n}.jpg`);
    if (!existsSync(o) || !existsSync(w)) continue;
    spawnSync('magick', [o, w, '+append', '-resize', '1600x', '-quality', '85', p]);
    made.push(p);
  }
  if (made.length) spawnSync('magick', [...made, '-append', '-resize', '1600x', '-quality', '80', join(dir, 'all.jpg')]);
  console.log(`[try] 新旧对比（左旧右新）：${join(dir, 'pairs')}/，合起来 ${join(dir, 'all.jpg')}`);
} else console.log(`[try] 没有 magick，新旧图在 ${dir}/old 和 new`);
console.log(`[try] 一共 ${((Date.now() - t0) / 1000).toFixed(0)} s。这只是试看：定下来还要整图生成、不变量、check、盲看`);
