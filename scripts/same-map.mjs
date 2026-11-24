// node scripts/same-map.mjs a.json b.json : two generated maps byte for byte, meta.build.code (the generator files' hashes) blanked in both (ISSUES T69).
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => readFileSync(f, 'utf8'));
const strip = (s) => { const j = JSON.parse(s); const code = j.meta?.build?.code; if (j.meta?.build) j.meta.build.code = null; const out = JSON.stringify(j); return { out, code, same: out.length }; };
const A = strip(a), B = strip(b);
// re-serialising must reproduce the file, else the comparison would hide differences
console.log('reserialise exact:', JSON.stringify(JSON.parse(a)) === a, JSON.stringify(JSON.parse(b)) === b);
console.log('raw bytes equal:', a === b, a.length, b.length);
console.log('equal with meta.build.code blanked:', A.out === B.out);
if (A.out !== B.out) { let i = 0; while (A.out[i] === B.out[i]) i++; console.log('first diff at', i, A.out.slice(i - 80, i + 80), '\n---\n', B.out.slice(i - 80, i + 80)); }
const fa = A.code?.files ?? {}, fb = B.code?.files ?? {};
console.log('code files changed:', [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter((k) => fa[k] !== fb[k]).join(' '));
