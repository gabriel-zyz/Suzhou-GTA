// 删一栋楼别处不变（ISSUES B134）：比两份 suzhou-mini.json，逐个字段列出 B 里有、A 里没有的条目数。
//   node scripts/build-mini.mjs && cp public/data/suzhou-mini.json /tmp/a.json
//   DICE_DROP=-560,700 node scripts/build-mini.mjs           （删 (-560,700) 最近的一栋普通楼，日志里有坐标）
//   node scripts/dice-stable.mjs /tmp/a.json public/data/suzhou-mini.json
// 应只有 buildings 少一栋、删掉那块地上补的一两棵树。楼的骰子（坡顶、白墙、卷帘、木墙）不在数据里，由 buildings.ts
// 摇：11-08 前按最终数组序号，删一栋全城 26929 栋重摇、最远 2.8 km，这份数据比不出来，由 `npm run check` 的
// dice-by-position 拦（要按 positionSeed）。exit 1 当 buildings、trees 以外有字段变了，或这两个变了超过 MAX 条。
import { readFileSync } from 'node:fs';

const [A, B] = process.argv.slice(2);
const MAX = 20;
const a = JSON.parse(readFileSync(A, 'utf8')), b = JSON.parse(readFileSync(B, 'utf8'));
let bad = 0;
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const x = a[k], y = b[k];
  if (JSON.stringify(x) === JSON.stringify(y)) continue;
  let fresh = '?', gone = '?';
  if (Array.isArray(x) && Array.isArray(y)) {
    const sx = new Set(x.map((v) => JSON.stringify(v))), sy = new Set(y.map((v) => JSON.stringify(v)));
    fresh = y.filter((v) => !sx.has(JSON.stringify(v))).length;
    gone = x.filter((v) => !sy.has(JSON.stringify(v))).length;
  }
  const ok = (k === 'buildings' || k === 'trees') && fresh !== '?' && fresh + gone <= MAX;
  if (!ok) bad++;
  console.log(`${ok ? '  ' : '✗ '}${k}：多 ${fresh}、少 ${gone}`);
}
console.log(bad ? `${bad} 个字段被带动` : '别处没变');
process.exit(bad ? 1 : 0);
