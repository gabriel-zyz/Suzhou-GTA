// 删一栋楼别处不变（ISSUES B134）：比两份 suzhou-mini.json，逐个字段列出 B 里有、A 里没有的条目数。
//   node scripts/build-mini.mjs && cp public/data/suzhou-mini.json /tmp/a.json
//   DICE_DROP=-560,700 node scripts/build-mini.mjs           （删 (-560,700) 最近的一栋普通楼，日志里有坐标）
//   node scripts/dice-stable.mjs /tmp/a.json public/data/suzhou-mini.json
// 应只有 buildings 少一栋、删掉那块地上补的一两棵树。楼的骰子（坡顶、白墙、卷帘、木墙）不在数据里，由 buildings.ts
// 摇：11-08 前按最终数组序号，删一栋全城 26929 栋重摇、最远 2.8 km，这份数据比不出来，由 `npm run check` 的
// dice-by-position 拦（要按 positionSeed）。exit 1 当 buildings、trees 以外有字段变了，或这两个变了超过 MAX 条。
//
// 扰动测试（generator-split.md 第二步）：加 --at=x,y（改动的地方），逐个字段数离那里 100 m 以外多了、少了几条，
// 目标是 0。平铺的数字表按游戏的步长（src/world/types.ts）切成条；名字、招牌字、招牌样子按内容比，不按序号比，
// 名单里插进一个名字不算别处变了。只打印，不拦。
import { readFileSync } from 'node:fs';

const [A, B] = process.argv.slice(2);
const at = process.argv.find((a) => a.startsWith('--at='))?.slice(5).split(',').map(Number);
const MAX = 20;
const a = JSON.parse(readFileSync(A, 'utf8')), b = JSON.parse(readFileSync(B, 'utf8'));

if (at) {
  const FAR = 100;
  /** Numbers per entry of the flat lists, and where its x, y are (src/world/types.ts). */
  const STRIDE = { infill: 7, signs: 8, trees: 4, lamps: 3, vehicles: 5, busStops: 6, gardenGates: 6, yardWalls: 4, yardGates: 4,
    amenities: 5, poles: 4, finds: 7, sites: 7, streetWalls: 5, compoundGates: 5, estateGates: 6, yellowBoxes: 5,
    paintMarks: [6, 1], scenicGates: 7, rockeries: 5, mounds: 6, lanterns: 3, bridgeWalks: 5 };
  const entries = (m, k) => {
    const v = m[k];
    if (!Array.isArray(v)) return null;
    const st = STRIDE[k];
    if (st) {
      const [n, o] = Array.isArray(st) ? st : [st, 0];
      const out = [];
      for (let i = 0; i + n - 1 < v.length; i += n) {
        const e = v.slice(i, i + n);
        if (k === 'signs') { e[6] = JSON.stringify(m.signLooks?.[e[6]] ?? e[6]); e[7] = m.signTexts?.[e[7]] ?? e[7]; }
        out.push([JSON.stringify(e), [e[o], e[o + 1]]]);
      }
      return out;
    }
    if (typeof v[0] === 'number' || typeof v[0] === 'string') return null; // a flat list of unknown stride, or a name list: whole
    return v.map((x) => {
      const y = x && typeof x === 'object' && !Array.isArray(x) && typeof x.n === 'number' ? { ...x, n: m.names?.[x.n] ?? x.n } : x;
      let p = y?.x !== undefined ? [y.x, y.y] : y?.c ?? y?.p ?? (Array.isArray(y) ? y : null);
      while (Array.isArray(p?.[0])) p = p[0];
      return [JSON.stringify(y), Array.isArray(p) && typeof p[0] === 'number' ? [p[0], p[1]] : null];
    });
  };
  const SKIP = new Set(['meta', 'names', 'signTexts', 'signLooks', 'kitTexts']);
  let far = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP.has(k) || JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    const ea = entries(a, k), eb = entries(b, k);
    if (!ea || !eb) { console.log(`? ${k}：整个字段变了（不按条比）`); continue; }
    const count = (l) => { const m = new Map(); for (const [s, p] of l) (m.get(s) ?? m.set(s, []).get(s)).push(p); return m; };
    const ma = count(ea), mb = count(eb);
    const extra = (p, q) => { const out = []; for (const [s, ps] of p) for (let i = q.get(s)?.length ?? 0; i < ps.length; i++) out.push(ps[i]); return out; };
    const fresh = extra(mb, ma), gone = extra(ma, mb);
    const isFar = (p) => !p || Math.hypot(p[0] - at[0], p[1] - at[1]) > FAR;
    const ff = fresh.filter(isFar), fg = gone.filter(isFar);
    const dist = [...ff, ...fg].filter(Boolean).map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]));
    far += ff.length + fg.length;
    if (!fresh.length && !gone.length) { console.log(`  ${k}：条目一样，次序变了`); continue; }
    console.log(`${ff.length + fg.length ? '✗' : ' '} ${k}：多 ${fresh.length}、少 ${gone.length}；${FAR} m 以外多 ${ff.length}、少 ${fg.length}${dist.length ? `，最远 ${Math.round(Math.max(...dist))} m` : ''}`);
  }
  console.log(far ? `${FAR} m 以外共变了 ${far} 条` : `${FAR} m 以外没变`);
  process.exit(0);
}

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
