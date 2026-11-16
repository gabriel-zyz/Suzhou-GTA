// 路缘带排位在现在的 src 上还对得上盘上的数据吗（ISSUES T61）：build-mini 的最后一步 lib/kerbBand.mjs 经 Vite 跑
// src/dev/nodeWorld.ts 的几何来挪树、去停车、开栏杆口，可 gen-code 的哈希只算 scripts/ 的 import 闭包，看不到这条路。
// 这里在缩小版上用现在的 src 把排位再跑一遍：一处都不动（车、树、设施和盘上逐项一样，计数空）就是 0；动了就列出来，
// 说明 src 改动会改生成的数据，要重新生成。
//
//   node scripts/kerb-band-src.mjs [--json]      约 15 秒，不写 public/data，结果写 data/cache/kerbBand-src/
//   node scripts/kerb-band-src.mjs --selftest     能失败：在一条大马路车道正中加一辆停着的车，排位该把它去掉、报 ≥ 1
//
// 局限：生成时排位的输入（排位前的世界）没留下，这里拿排位后的数据当输入，证明的是「不动点」，不是「从同一输入排出一样的
// 结果」。下一次生成起 kerbBand.mjs 留下输入再比（待办，T61）。

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'data/cache/kerbBand-src', inF = join(dir, 'in.json'), outF = join(dir, 'out.json');
mkdirSync(dir, { recursive: true });
const t0 = Date.now();
const W = JSON.parse(readFileSync('public/data/suzhou-mini.json', 'utf8'));
if (process.argv.includes('--selftest')) {
  // A car parked square across the middle of a 大马路's carriageway, half way along its first segment.
  const r = W.roads.find((e) => e.k <= 1 && e.w >= 6 && e.p.length >= 4), [x0, y0, x1, y1] = r.p;
  W.vehicles.push(Math.round(((x0 + x1) / 2) * 10) / 10, Math.round(((y0 + y1) / 2) * 10) / 10, Math.atan2(x1 - x0, -(y1 - y0)), 0, 2);
}
writeFileSync(inF, JSON.stringify(W));
const r = spawnSync(process.execPath, ['scripts/lib/kerbBand.mjs', inF, outF], { encoding: 'utf8', maxBuffer: 1 << 28 });
if (r.status !== 0) {
  console.error(`kerbBand 没跑完：${(r.stderr || r.stdout).slice(-1200)}`);
  process.exit(2);
}
const res = JSON.parse(readFileSync(outF, 'utf8'));
const diffs = [];
for (const k of ['vehicles', 'trees', 'amenities']) {
  const a = W[k] ?? [], b = res[k] ?? [];
  if (JSON.stringify(a) === JSON.stringify(b)) continue;
  let first = -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { first = i; break; }
  diffs.push(`${k}：盘上 ${a.length} 个数、重跑 ${b.length} 个数，第 ${first} 个起不一样`);
}
const counts = res.counts ?? {}, moved = Object.values(counts).reduce((s, n) => s + n, 0);
const out = { seconds: (Date.now() - t0) / 1000, value: diffs.length ? Math.max(moved, diffs.length) : moved, counts, diffs, log: (res.log ?? []).slice(0, 40) };
writeFileSync(join(dir, 'result.json'), JSON.stringify(out, null, 1));
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else {
  console.log(`路缘带排位用现在的 src 重跑：动了 ${moved} 处，和盘上不一样的类 ${diffs.length}（${out.seconds.toFixed(1)} 秒）`);
  for (const d of [...diffs, ...out.log]) console.log(`  ${d}`);
}
