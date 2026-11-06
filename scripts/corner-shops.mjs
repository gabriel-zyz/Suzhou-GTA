// 转角店扫描（ISSUES B130）：每栋房子外凸的转角两边都是店面时，两面的招牌应该是同一家店。
// 用法：node scripts/corner-shops.mjs [data/xxx.json]（默认 public/data/suzhou-mini.json）
// 输出两面招牌不同的转角数和前几处位置。
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'public/data/suzhou-mini.json';
const w = JSON.parse(readFileSync(file, 'utf8'));
const SHOP = 2, SLOT = 6.5;
const s = w.signs ?? [];
const grid = new Map();
const key = (x, y) => `${Math.floor(x / 8)},${Math.floor(y / 8)}`;
for (let i = 0; i + 7 < s.length; i += 8) {
  const look = w.signLooks?.[s[i + 6]];
  if (look?.blade || look?.up || look?.roof) continue;
  const k = key((s[i] + s[i + 2]) / 2, (s[i + 1] + s[i + 3]) / 2);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(i);
}
const signAt = (x, y) => {
  let best = -1, bd = 0.6;
  for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
    for (const i of grid.get(key(x + gx * 8, y + gy * 8)) ?? []) {
      const d = Math.hypot((s[i] + s[i + 2]) / 2 - x, (s[i + 1] + s[i + 3]) / 2 - y);
      if (d < bd) { bd = d; best = i; }
    }
  }
  return best < 0 ? null : w.signTexts[s[best + 7]];
};
let corners = 0, signed = 0, differ = 0;
const where = [];
for (const b of w.buildings) {
  const fr = b.fr ?? [], n = b.p.length / 2;
  const shopEdge = new Set();
  for (let k = 0; k + 1 < fr.length; k += 2) if (fr[k + 1] === SHOP) shopEdge.add(fr[k]);
  const P = (i) => [b.p[(i % n) * 2], b.p[(i % n) * 2 + 1]];
  const slotMid = (e, last) => {
    const [ax, ay] = P(e), [bx, by] = P(e + 1), len = Math.hypot(bx - ax, by - ay);
    const count = Math.max(1, Math.round(len / SLOT));
    const t = (last ? count - 0.5 : 0.5) / count;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    return [ax + (bx - ax) * t + uy * 0.12, ay + (by - ay) * t - ux * 0.12, ux, uy];
  };
  for (const i of shopEdge) {
    let j = (i + 1) % n, cut = 0;
    while (j !== i && !shopEdge.has(j) && cut < 3) {
      const [px, py] = P(j), [qx, qy] = P(j + 1), l = Math.hypot(qx - px, qy - py);
      if (l >= 2.5) break;
      cut += l; j = (j + 1) % n;
    }
    if (j === i || !shopEdge.has(j)) continue;
    const a = slotMid(i, true), c = slotMid(j, false);
    const turn = Math.atan2(a[2] * c[3] - a[3] * c[2], a[2] * c[2] + a[3] * c[3]);
    if (turn < Math.PI / 6) continue;
    corners++;
    const ta = signAt(a[0], a[1]), tc = signAt(c[0], c[1]);
    if (!ta || !tc) continue;
    signed++;
    if (ta !== tc) { differ++; if (where.length < 10) where.push(`(${Math.round(P(i + 1)[0])},${Math.round(P(i + 1)[1])}) ${ta} / ${tc}`); }
  }
}
console.log(`外凸转角两边都是店面 ${corners} 处，两面都有招牌 ${signed} 处，招牌不同 ${differ} 处`);
for (const l of where) console.log('  ' + l);
