// Which part of the build a change first shows in (generator-split.md 第一步第 4 条): two runs' stage files compared.
//   STAGES=items STAGES_DIR=/tmp/a node scripts/build-mini.mjs           (before)
//   STAGES=items STAGES_DIR=/tmp/b MINI_OUT=/tmp/b.json node scripts/build-mini.mjs   (with the change)
//   node scripts/stage-diff.mjs /tmp/a /tmp/b [--at=x,y]
// Prints, part by part, the names it gave and the shared lists (lib/stageDump.mjs SHARED) that differ; for a list saved
// with items, how many entries came and went, and with --at how many of them lie more than 100 m from there.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [A, B] = process.argv.slice(2);
const at = process.argv.find((a) => a.startsWith('--at='))?.slice(5).split(',').map(Number);
const FAR = 100;
const files = (d) => readdirSync(d).filter((f) => /^\d\d-.*\.json$/.test(f)).sort();
// Parts paired by name, not number: a part added or taken out between the two runs (丁3 osmGrounds) is said, and the
// rest still compared.
const byName = (d) => new Map(files(d).map((f) => [f.slice(3), f]));
const na = byName(A), nb = byName(B);
for (const [n] of na) if (!nb.has(n)) console.log(`只有前一次有的段 ${n}`);
for (const [n] of nb) if (!na.has(n)) console.log(`只有后一次有的段 ${n}（不比）`);
let first = null;
for (const [n, fA] of na) {
  const fB = nb.get(n), f = fA;
  if (!fB) continue;
  const a = JSON.parse(readFileSync(join(A, fA), 'utf8')), b = JSON.parse(readFileSync(join(B, fB), 'utf8'));
  const lines = [];
  for (const k of new Set([...Object.keys(a.given), ...Object.keys(b.given)])) if (a.given[k] !== b.given[k]) lines.push(`给出的 ${k}`);
  for (const k of new Set([...Object.keys(a.shared), ...Object.keys(b.shared)])) {
    const x = a.shared[k], y = b.shared[k];
    if (x?.hash === y?.hash) continue;
    let s = `共享的 ${k}`;
    if (x?.items && y?.items) {
      // (entries as a multiset by hash: what B has more of is new, what A has more of is gone)
      const count = (l) => { const m = new Map(); for (const e of l) { const q = m.get(e[0]) ?? []; q.push(e[1]); m.set(e[0], q); } return m; };
      const ma = count(x.items), mb = count(y.items);
      const extra = (p, q) => { const out = []; for (const [h, ps] of p) { const n = ps.length - (q.get(h)?.length ?? 0); for (let i = 0; i < n; i++) out.push(ps[i]); } return out; };
      const fresh = extra(mb, ma), gone = extra(ma, mb);
      s += `：多 ${fresh.length}、少 ${gone.length}`;
      if (at) {
        const far = (l) => l.filter((p) => !p || Math.hypot(p[0] - at[0], p[1] - at[1]) > FAR);
        const ff = far(fresh), fg = far(gone);
        s += `；${FAR} m 以外多 ${ff.length}、少 ${fg.length}`;
        const where = [...ff, ...fg].filter(Boolean).slice(0, 6).map((p) => `(${p})`).join(' ');
        if (where) s += `，如 ${where}`;
      }
    } else if (x?.length !== undefined) s += `：${x.length} → ${y?.length}`;
    lines.push(s);
  }
  if (!lines.length) continue;
  first ??= a.part;
  console.log(`${f.slice(0, 2)} ${a.part}`);
  for (const l of lines) console.log(`  ${l}`);
}
console.log(first ? `最早在 ${first} 不一样` : '每一段都一样');
