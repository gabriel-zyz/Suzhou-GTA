// Builds the compact old town (public/data/suzhou-mini.json) from the
// full-size world file. The moat shrinks to a bit over half its side length.
// Every street keeps its real compass bearing and stays straight, only
// shorter; main roads, pedestrian streets and canals keep their width (see
// lib/warp.mjs). Landmark patches are shrunk less than ordinary blocks: the
// smaller ones keep their real size, the big clusters about two thirds.
// Real buildings are kept wherever they still fit and the gaps are filled with
// small traditional houses; shopfronts (nearly every street-facing one),
// signs, bus stops, trees, lamps and parked vehicles are laid out again along
// the new streets. At 乐桥, 干将路 dives under 人民路 as it does in reality.
import { readdirSync, readFileSync } from 'node:fs';
import { ROAD_TABLE_RE } from './lib/frontageTable.mjs';
import { buildLock, generatorCode, writeAtomic } from './lib/buildStamp.mjs';
import { stageDumper } from './lib/stageDump.mjs';
import { setUp } from './gen/setUp.mjs';
import { warpTown } from './gen/warpTown.mjs';
import { waterAndGreen } from './gen/waterAndGreen.mjs';
import { roadNetwork } from './gen/roadNetwork.mjs';
import { leqiaoUnderpass } from './gen/leqiaoUnderpass.mjs';
import { roadJunctions } from './gen/roadJunctions.mjs';
import { roadStandards } from './gen/roadStandards.mjs';
import { moatCrossings } from './gen/moatCrossings.mjs';
import { keptBuildings } from './gen/keptBuildings.mjs';
import { cityWallsAndGates } from './gen/cityWallsAndGates.mjs';
import { guanqian } from './gen/guanqian.mjs';
import { gardenLandmarks } from './gen/gardenLandmarks.mjs';
import { renhengQuarter } from './gen/renhengQuarter.mjs';
import { lateLandmarks } from './gen/lateLandmarks.mjs';
import { backStreets } from './gen/backStreets.mjs';
import { scenicGatesAndCells } from './gen/scenicGatesAndCells.mjs';
import { tableFrontages } from './gen/tableFrontages.mjs';
import { tableHouses } from './gen/tableHouses.mjs';
import { fillGaps } from './gen/fillGaps.mjs';
import { buildingsOffStreets } from './gen/buildingsOffStreets.mjs';
import { civicBuildings } from './gen/civicBuildings.mjs';
import { osmGrounds } from './gen/osmGrounds.mjs';
import { streetscapeAndShops } from './gen/streetscapeAndShops.mjs';
import { yardWallsAndTrees } from './gen/yardWallsAndTrees.mjs';
import { streetFurniture } from './gen/streetFurniture.mjs';
import { sweepFinds } from './gen/sweepFinds.mjs';
import { serialise } from './gen/serialise.mjs';
import { stationSquareAndRoadTables } from './gen/stationSquareAndRoadTables.mjs';
import { finishMap } from './gen/finishMap.mjs';

// One generation at a time (data/cache/build.lock, build-world takes it too), T45.
// The real map must be newer than what build-world makes it from (R68: an edit to build-world.mjs not regenerated went
// unnoticed until another rename regenerated it, bringing others' changes along): refused, unless STALE_CORE=1.
{
  const { statSync } = await import('node:fs');
  const coreAt = statSync('data/suzhou-core.json').mtimeMs;
  const stale = ['scripts/build-world.mjs', 'data/extra-ways.json', 'docs/sweep/无名路.tsv'].filter((f) => { try { return statSync(f).mtimeMs > coreAt; } catch { return false; } });
  if (stale.length) {
    console.error(`[mini] ${stale.join('、')} 比 data/suzhou-core.json 新：先跑 node scripts/build-world.mjs 再生成缩小版（STALE_CORE=1 照旧生成）`);
    if (!process.env.STALE_CORE) process.exit(1);
  }
}
buildLock(process.cwd(), 'build-mini');
/** The generator's code as this run starts (meta.build.code): an edit made while it runs shows as a mismatch after. */
const BUILD_CODE = generatorCode(process.cwd());

/** What the parts of the build have made so far: each part reads what it needs from it and gives what it makes. */
const soFar = { BUILD_CODE };
/** Runs one part (scripts/gen/); what it gives goes on soFar, a name the later parts assign as the accessor the part gave. */
const dump = stageDumper();
let partNo = 0;
const run = async (part) => {
  const given = await part(soFar);
  Object.defineProperties(soFar, Object.getOwnPropertyDescriptors(given));
  dump?.(++partNo, part.name, given, soFar);
};
await run(setUp);
await run(warpTown);
await run(waterAndGreen);
await run(roadNetwork);
await run(leqiaoUnderpass);
await run(roadJunctions);
await run(roadStandards);
await run(moatCrossings);
await run(keptBuildings);
await run(cityWallsAndGates);
await run(guanqian);
await run(gardenLandmarks);
await run(renhengQuarter);
await run(lateLandmarks);
await run(backStreets);
await run(scenicGatesAndCells);
await run(tableFrontages);
await run(tableHouses);
await run(fillGaps);
await run(buildingsOffStreets);
await run(civicBuildings);
await run(osmGrounds);
await run(streetscapeAndShops);
await run(yardWallsAndTrees);
await run(streetFurniture);
await run(sweepFinds);
await run(serialise);
await run(stationSquareAndRoadTables);
await run(finishMap);
const { lap, world, log, R9, OUT, bounds, buildingsOut, infill, kept, pois, spawn, FRONTAGE_TABLES } = soFar;
// 沿街不留裸地 (scripts/lib/vergeFill.mjs, 用户 12-19): the bare ground in sight of the streets paved, planted or given
// a bench, last, on the map as it is written (as try-step ran it: on a copy through JSON, its verges, trees and
// amenities taken back). It starts a vite child for the pavements' true outline and ramps (paveFootprint.mjs; no
// Chrome, no lock), about a minute and a half in all. VERGE_FILL=0 leaves it out.
if (process.env.VERGE_FILL !== '0') {
  lap('沿街不留裸地');
  const { vergeFill } = await import('./lib/vergeFill.mjs');
  const copy = JSON.parse(JSON.stringify(world));
  vergeFill(copy, { log });
  world.verges = copy.verges; world.trees = copy.trees; world.amenities = copy.amenities;
}
lap('序列化写盘');
const json = JSON.stringify(world);
log(`[mini] R9 各类改动计数: ${JSON.stringify(R9)}`);
writeAtomic(OUT, json);
log(`[mini] bounds ${Math.round(bounds.maxX - bounds.minX)} x ${Math.round(bounds.maxY - bounds.minY)} m; buildings ${buildingsOut.length}, houses ${infill.length / 7}, roads ${kept.length}, pois ${pois.length}`);
log(`[mini] spawn ${JSON.stringify(spawn)}; wrote ${OUT} (${(json.length / 1024).toFixed(0)} KB)`);

// 不变量 (scripts/invariants.mjs, sweep-plan 第 2 步, ISSUES T34): checked on the map just written, a dozen seconds; every
// place not in scripts/known-spots.json printed. (NO_INVARIANTS=1 skips it, e.g. DICE_DROP runs.) On the map this run
// wrote, MINI_OUT's too: a try read public/data's, the last generation's, and said its ball was still there (red7 批五);
// a try's list is printed and compared, not kept as the last one.
lap('不变量');
if (!process.env.NO_INVARIANTS) {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('node', ['scripts/invariants.mjs', '--json', `--data=${OUT}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  let J = null;
  try { J = JSON.parse(r.stdout); } catch { /* reported below */ }
  if (!J) log(`[mini] 不变量没跑完：${(r.stderr || '').slice(-300)}`);
  else {
    // The whole list of places not in known-spots, written every run with the run before kept beside it, and what is
    // new and what has gone by place (category and rounded position) printed: no comparing logs by hand, whose ✗ lines
    // stop at 40 (R68).
    const { existsSync, mkdirSync, renameSync, writeFileSync } = await import('node:fs');
    const dir = 'data/cache/invariants', cur = `${dir}/last.json`, prev = `${dir}/prev.json`;
    mkdirSync(dir, { recursive: true });
    const before = existsSync(cur) ? JSON.parse(readFileSync(cur, 'utf8')) : null;
    const keep = !process.env.MINI_OUT;
    if (before && keep) renameSync(cur, prev);
    const spots = J.spots.filter((s) => !s.known).map((s) => ({ cat: s.cat, at: `(${Math.round(s.x)},${Math.round(s.y)})`, what: s.what ?? '' }));
    if (keep) writeFileSync(cur, JSON.stringify({ build: new Date().toISOString(), new: J.new, known: J.known, spots }, null, 1));
    for (const s of spots.slice(0, 40)) log(`[mini] ✗ ${s.cat} ${s.at} ${s.what}`.slice(0, 260));
    log(`[mini] 不变量：${J.new} 处新问题（白名单 ${J.known} 处），${(J.seconds ?? 0).toFixed?.(1) ?? J.seconds} 秒；全量清单 ${cur}`);
    if (before) {
      // (By category and place, a spot within 1.5 m of one before the same one: the rounding moves a fixture's metre
      // (456,742 → 456,741) and the summary categories list the others in their text. The text is printed only where it
      // says what stands there, not a list of places.)
      const { invariantDiff } = await import('./lib/invariantDiff.mjs');
      const { added, gone } = invariantDiff(before.spots, spots);
      const say = (s) => `${s.cat} ${s.at}${s.what && !s.what.startsWith('(') ? ` ${s.what}` : ''}`.slice(0, 120);
      log(`[mini] 不变量比上一次生成：新增 ${added.length} 处${added.length ? `：${added.map(say).join('；')}` : ''}；消失 ${gone.length} 处${gone.length ? `：${gone.map(say).join('；')}` : ''}`);
    }
  }
}

// 现实表核对 (lib/frontageCheck.mjs, sweep-plan 第 4 步): every table built above checked on the map just written, so a
// row the build couldn't lay out shows here, not at the gate a day later. (NO_FRONTAGE_CHECK=1 skips it.)
/** Each table's check on this run: '<cell>-<road>' and '<cell>-<road>-路面' → report, for the 回退 section below (T45). */
const tableReps = new Map();
lap('现实表核对及以后');
if (!process.env.NO_FRONTAGE_CHECK && FRONTAGE_TABLES.length) {
  const { checkTable } = await import('./lib/frontageCheck.mjs');
  // (新口径 T57: 不对 the rows with a hard problem, the old count beside; lib/rowGrade.mjs.)
  const { gradeReport } = await import('./lib/rowGrade.mjs');
  // (The real map as frontage-check reads it, not this script's copy, which the build may have changed.)
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const written = JSON.parse(json);
  let all = 0, hard = 0;
  for (const [cell, road] of FRONTAGE_TABLES) {
    const rep = checkTable(written, realCore, cell, road);
    if (rep.error) { log(`[mini] 现实表 ${cell}-${road}：读不了：${rep.error}`); continue; }
    gradeReport(rep, false, written, realCore);
    hard += rep.bad; all += rep.badAll;
    tableReps.set(`${cell}-${road}`, rep);
    log(`[mini] 现实表 ${cell}-${road}：对 ${rep.ok} 行、不对 ${rep.bad} 行（硬；旧口径不对 ${rep.badAll}）${rep.nodata ? `、无资料 ${rep.nodata} 行` : ''}`);
    for (const x of rep.results.filter((x) => !x.okAll).slice(0, 30)) log(`[mini]   第 ${x.line} 行 ${x.侧} ${x.x从}..${x.x到} ${x.类}：${x.problems.map((p) => `${p.项} 表「${p.表}」游戏「${p.游戏}」${p.硬 ? '（硬）' : '（软）'}`).join('；')}`);
  }
  log(`[mini] 现实表合计：不对 ${hard} 行（硬），旧口径不对 ${all} 行`);
  // 转角冲突 (T47): one house two tables' 楼 rows both stand over, written down differently; printed only (the whole
  // list: node scripts/table-conflicts.mjs).
  const { conflictLine, tableConflicts } = await import('./lib/tableConflicts.mjs');
  const clash = tableConflicts(written, tableReps);
  log(`[mini] 转角冲突（同一栋楼两张现实表记得不一样）：${clash.length} 处${clash.length ? '，前 10 处（全部：node scripts/table-conflicts.mjs）' : ''}`);
  for (const c of clash.slice(0, 10)) log(`[mini]   ${conflictLine(c)}`);
}
// 路面表核对 (lib/roadCheck.mjs, sweep-plan 第 9 步): every docs/sweep/<cell>-<road>-路面.tsv on the map just written. Not
// built from yet (第 9 步 第三项), so a row not right says what the road data lacks. (NO_FRONTAGE_CHECK=1 skips it too.)
const ROAD_TABLES = readdirSync('docs/sweep').map((f) => f.match(ROAD_TABLE_RE)).filter(Boolean).map((m) => [m[1], m[2]]);
if (!process.env.NO_FRONTAGE_CHECK && ROAD_TABLES.length) {
  const { checkRoadTable } = await import('./lib/roadCheck.mjs');
  const { gradeReport } = await import('./lib/rowGrade.mjs');
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const written = JSON.parse(json);
  let all = 0, hard = 0, ways = 0;
  for (const [cell, road] of ROAD_TABLES) {
    const rep = checkRoadTable(written, realCore, cell, road);
    if (rep.error) { log(`[mini] 路面表 ${cell}-${road}：读不了：${rep.error}`); continue; }
    gradeReport(rep, true, written, realCore);
    hard += rep.bad; all += rep.badAll; ways += rep.oneWays?.length ?? 0;
    for (const w of rep.oneWays ?? []) log(`[mini]   单行 ${w.from}..${w.to} 往${w.dir}：游戏${w.game}`);
    tableReps.set(`${cell}-${road}-路面`, rep);
    log(`[mini] 路面表 ${cell}-${road}：对 ${rep.ok} 行、不对 ${rep.bad} 行（硬；旧口径不对 ${rep.badAll}）${rep.nodata ? `、无资料 ${rep.nodata} 行` : ''}${rep.elsewhere ? `、见邻格 ${rep.elsewhere} 行` : ''}`);
    for (const x of rep.results.filter((x) => !x.okAll).slice(0, 30)) log(`[mini]   第 ${x.line} 行 ${x.类} ${x.x从}..${x.x到}：${x.problems.map((p) => `${p.项} 表「${p.表}」游戏「${p.游戏}」${p.硬 ? '（硬）' : '（软）'}`).join('；')}`);
  }
  log(`[mini] 路面表合计：不对 ${hard} 行（硬），单行不对 ${ways} 行，旧口径不对 ${all} 行`);
}
// 已过关格回退 (T45): the ✓ cells' tables against what they checked to at the gate (data/cache/sweep/<格>/gate-baseline.json),
// on this run's own map, warp and core. Printed only: npm run check's sweep-gate fails on them. Tables edited since take
// the baseline again; tables a stricter rule asks for (T44) are listed apart.
if (!process.env.NO_FRONTAGE_CHECK) {
  const { gateRegressions } = await import('./lib/sweepGate.mjs');
  const reg = gateRegressions(process.cwd(), { m: JSON.parse(json), reps: tableReps });
  if (reg.mixed) log(`[mini] 已过关格回退：没比，${reg.mixed}`);
  else if (reg.cells.length) {
    log(`[mini] 已过关格（${reg.cells.join('、')}）回退：${reg.regress.length} 行${reg.regress.length ? '（npm run check 的 sweep-gate 会拦）' : ''}`);
    for (const r of reg.regress.slice(0, 40)) log(`[mini]   回退 ${r}`);
    log(`[mini] 已过关格旧口径回退（只打印，T57）：${reg.regressAll.length} 行${reg.regressAll.length ? `：${reg.regressAll.slice(0, 20).join('；')}` : ''}`);
    for (const r of reg.rebased) log(`[mini]   ${r}`);
    if (reg.missing.length) log(`[mini] 已过关格缺表（规矩变严，T44，不算回退）${reg.missing.length} 条：${reg.missing.join('；')}`);
  }
}
lap('结束');
