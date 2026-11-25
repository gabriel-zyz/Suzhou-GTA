// 第 3 步验收的全城抽样看图：拍图这一半（ROADMAP「第 3 步怎么算做完」）。只拍，不看不判。
//
//   node scripts/sample-look.mjs [--seed=1] [--out=data/cache/looks/sample<种子>] [--reject=<机位>:<原因> ...] [--plan] [--stats]
//     --seed    固定种子（默认 1）。机位由种子决定，不由做活的人挑；换一轮就换种子。
//     --plan    只抽机位、写 spots.txt 和 key.json，不拍。
//     --stats   只打印各层在城界内的路长。
//     --reject  拍完看出是坏图（全黑、暂停菜单、拍进墙）的机位，写原因，这一层的随机数接着往下抽一个补上，别的不动；
//               记进 <out>/rejects.json，下次不用再写。只许写看得出的坏图，不许因为「不好看」「有毛病」换点。
//   要在沙箱外跑（shot.mjs 开 Chrome 调试端口，ISSUES T12），node 24（T15）；一次只开一个拍图进程。
//
// 抽法：城界（boundary）内的路按 5 m 一小段分到四层，每层按路长加权抽 15 个点，机位之间（跨层）至少隔 60 m。
//   层 1 大马路：s = 0（STD.MAIN）。
//   层 2 小马路：s = 1（STD.STREET）。
//   层 3 巷子：  s = 2（STD.LANE）、s = 5（STD.OLD_LANE），不在水边、不在桥上和桥头的段。
//   层 4 步行街和水边桥头：s = 3（STD.PEDESTRIAN）、s = 4（STD.STONE）全部；加上 s = 2、5 的巷子和 k = 4（步道，没有 s）
//         在水边（路边外 1.5 m 或 4 m 处是水）、在桥上（b）或离桥头 12 m 内的段。
//   大马路、小马路的桥段和水边段仍算层 1、2（本脚本定的口径；「大马路 15 个为 0」量的是 s 0 的路）。离水远的步道不抽。
// 站位：有人行道的路（walkWidth > 0）站在一侧人行道正中（路边外 walk/2，先随机挑一侧，站不上换另一侧；用游戏的
//   pavements.contains、不在中央隔离带和绿化带上核实；两侧正中都不是人行道时（路口、公交站、弯处）从路边往外每 0.25 m
//   找到人行道外 1.5 m，先找的那一侧在前；都没有就顺延）；没有人行道的巷子、步行街、步道站路中。
// 镜头：眼高 = 脚下地面（terrain.heightAt）+ 1.65 m；看沿路往前（点序方向）、往后各 35 m 处、同侧、地面上 1.3 m 的点。
// 顺延重抽：落在楼里、填空屋里、店里、水里、城界外，站不上人行道，或前后任一方向 shot.mjs 会报「视线 x m 处就是墙」
//   （scripts/lib/shotWall.mjs，和 shot.mjs 同一个判断）。
// 输出：<out>/img/s001.jpg… 打乱的 120 张（只把这个目录交给看图的人）；key.json 每张对应哪个机位；spots.txt 机位一览；
//   raw/ 按机位存的原图（名字带机位，别给看图的人）。

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REPO = resolve(new URL('..', import.meta.url).pathname);
process.chdir(REPO);
const arg = (k, d) => process.argv.slice(2).find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const SEED = +arg('seed', 1);
const OUT = resolve(arg('out', `data/cache/looks/sample${SEED}`));
const PLAN = process.argv.includes('--plan'), STATS = process.argv.includes('--stats');
const PER = 15, GAP = 60, PIECE = 5, EYE = 1.65, AIM = 1.3, AHEAD = 35, BRIDGE_HEAD = 12, BATCH = 30;
const LAYERS = ['大马路', '小马路', '巷子', '步行街和水边桥头'];

// Rejected spots (bad pictures), kept in the output directory.
mkdirSync(OUT, { recursive: true });
const rejFile = join(OUT, 'rejects.json');
const rejects = existsSync(rejFile) ? JSON.parse(readFileSync(rejFile, 'utf8')) : {};
for (const a of process.argv.slice(2).filter((a) => a.startsWith('--reject='))) {
  const [id, ...why] = a.slice(9).split(':');
  if (!why.join(':').trim()) throw new Error(`--reject 要写原因：${a}`);
  rejects[id] = why.join(':').trim();
}
writeFileSync(rejFile, JSON.stringify(rejects, null, 1));

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// The game's own geometry in Node (as plausibility.mjs, invariants.mjs).
globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
globalThis.document ??= any(); globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;
const { createServer } = await import(REPO + '/node_modules/vite/dist/node/index.js');
const { wallTester } = await import('./lib/shotWall.mjs');
const { pointInRing, unflat } = await import('./lib/geometry.mjs');
const MAP = readFileSync('public/data/suzhou-mini.json', 'utf8');
const wallAhead = wallTester(JSON.parse(MAP));
const raw = JSON.parse(MAP);
const names = raw.names;
const roads = JSON.parse(MAP).roads;
let G, walkWidth;
{
  const qi = console.info, ql = console.log; console.info = () => {};
  const vite = await createServer({ root: REPO, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    console.log = () => {};
    const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
    ({ walkWidth } = await vite.ssrLoadModule('/src/world/pavements.ts'));
    G = buildNodeWorld(raw);
  } finally { await vite.close(); console.log = ql; console.info = qi; }
}
const terrain = G.terrain, pv = G.pavements;
const inTown = (x, y) => !G.boundary || G.boundary.contains(x, y);
const wet = (x, y) => terrain.isOpenWater(x, y, 0) && !terrain.deckAt(x, y);
// (A pavement over a bridge deck counts: one stands on it.)
const onPave = (x, y) => pv.contains(x, y) && !pv.onMedian(x, y) && !G.belts.contains(x, y);
// Buildings (raw.buildings has the 填空屋 appended by buildNodeWorld) with their boxes.
const blds = G.world.buildings.map((b) => { const r = unflat(b.p); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { r, x0, y0, x1, y1, lf: b.lf }; });
const inBuilding = (x, y) => blds.some((b) => !b.lf && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && pointInRing([x, y], b.r));
const inShop = (x, y) => !!G.shops?.roomAt?.(x, y);

// Roads cut into 5 m pieces, each put in a layer (0-3) or none.
const bridgeEnds = [];
for (const r of roads) if (r.b) { const p = r.p; bridgeEnds.push([p[0], p[1]], [p[p.length - 2], p[p.length - 1]]); }
const nearBridgeHead = (x, y) => bridgeEnds.some(([bx, by]) => Math.hypot(bx - x, by - y) < BRIDGE_HEAD);
const pieces = [[], [], [], []];
for (let ri = 0; ri < roads.length; ri++) {
  const r = roads[ri], p = r.p, walk = walkWidth(r);
  const lane = r.s === 2 || r.s === 5, foot = r.k === 4 && r.s === undefined;
  if (!(r.s >= 0 && r.s <= 5) && !foot) continue;
  let along = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3], L = Math.hypot(bx - ax, by - ay);
    if (L < 0.01) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let t = 0; t < L; t += PIECE) {
      const len = Math.min(PIECE, L - t), mx = ax + ux * (t + len / 2), my = ay + uy * (t + len / 2);
      if (!inTown(mx, my)) continue;
      let layer;
      if (r.s === 3 || r.s === 4) layer = 3;
      else if (lane || foot) {
        const side = r.w / 2 + walk;
        const waterside = [1.5, 4].some((o) => wet(mx - uy * (side + o), my + ux * (side + o)) || wet(mx + uy * (side + o), my - ux * (side + o)));
        if (waterside || r.b || nearBridgeHead(mx, my)) layer = 3;
        else layer = foot ? -1 : 2;
      } else layer = r.s; // 0 大马路, 1 小马路
      if (layer >= 0) pieces[layer].push({ ri, i, t, len, along: along + t });
    }
    along += L;
  }
}
// Where to stand across a road with pavements: the pavement's middle (side by the roll first), else the first point on
// a pavement scanning out from the kerb to past the pavement's outer edge (by a junction, a bus stop, a bend). null: none.
function standOff(r, x, y, ux, uy, roll) {
  const walk = walkWidth(r), mid = r.w / 2 + walk / 2, sides = roll < 0.5 ? [1, -1] : [-1, 1];
  const tries = [...sides.map((g) => g * mid)];
  for (const g of sides) for (let o = r.w / 2 + 0.25; o <= r.w / 2 + walk + 1.5; o += 0.25) tries.push(g * o);
  return tries.find((o) => onPave(x - uy * o, y + ux * o)) ?? null;
}
const total = pieces.map((ps) => ps.reduce((s, q) => s + q.len, 0));
console.log('城界内路长（m）：' + LAYERS.map((n, i) => `${n} ${total[i].toFixed(0)}`).join('，'));
if (STATS) {
  const c4 = {};
  for (const q of pieces[3]) { const r = roads[q.ri], k = r.s === 3 || r.s === 4 ? `s${r.s}` : `${r.k === 4 ? '步道' : `s${r.s}`}${r.b ? '桥' : '水边或桥头'}`; c4[k] = (c4[k] ?? 0) + q.len; }
  console.log('层 4 分项：', Object.fromEntries(Object.entries(c4).map(([k, v]) => [k, Math.round(v)])));
  // How often the pavement's middle is a pavement (the stand test), per layer, both sides counted.
  for (let li = 0; li < 4; li++) {
    let n = 0, ok = 0;
    for (const q of pieces[li]) {
      const r = roads[q.ri], walk = walkWidth(r); if (!walk) continue;
      const p = r.p, L = Math.hypot(p[q.i + 2] - p[q.i], p[q.i + 3] - p[q.i + 1]), ux = (p[q.i + 2] - p[q.i]) / L, uy = (p[q.i + 3] - p[q.i + 1]) / L;
      const mx = p[q.i] + ux * (q.t + q.len / 2), my = p[q.i + 1] + uy * (q.t + q.len / 2);
      n++; if (standOff(r, mx, my, ux, uy, 0) !== null) ok++;
    }
    console.log(`${LAYERS[li]}：人行道站得上 ${ok}/${n}`);
  }
  process.exit(0);
}

// A point at distance d along road r's line (extended straight past its ends), with the unit direction there.
function along(r, d) {
  const p = r.p;
  let acc = 0, last;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (L < 0.01) continue;
    const ux = (p[i + 2] - p[i]) / L, uy = (p[i + 3] - p[i + 1]) / L;
    if (d < 0 && !last) return { x: p[i] + ux * d, y: p[i + 1] + uy * d, ux, uy };
    last = { i, L, ux, uy, acc };
    if (d <= acc + L) return { x: p[i] + ux * (d - acc), y: p[i + 1] + uy * (d - acc), ux, uy };
    acc += L;
  }
  const { i, L, ux, uy } = last;
  return { x: p[i] + ux * (d - acc + L), y: p[i + 1] + uy * (d - acc + L), ux, uy };
}

// Draw the spots, layer by layer, each layer its own random stream.
const spots = [], log = [];
for (let li = 0; li < 4; li++) {
  const rng = mulberry32(SEED * 1000 + li + 1), ps = pieces[li];
  const cum = []; let acc = 0; for (const q of ps) { acc += q.len; cum.push(acc); }
  let got = 0, n = 0;
  while (got < PER) {
    if (n > 5000) throw new Error(`${LAYERS[li]} 抽了 5000 次还不够 ${PER} 个`);
    const id = `${li + 1}-${String(++n).padStart(3, '0')}`;
    // Length-weighted: a uniform point along the layer's pieces.
    const u = rng() * acc;
    let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < u) lo = mid + 1; else hi = mid; }
    const q = ps[lo], r = roads[q.ri], d = q.along + q.len - (cum[lo] - u);
    const sideRoll = rng();
    const c = along(r, d), walk = walkWidth(r);
    const why = (() => {
      if (rejects[id]) return `看图坏：${rejects[id]}`;
      if (spots.some((s) => Math.hypot(s.eye[0] - c.x, s.eye[1] - c.y) < GAP)) return `离别的机位不到 ${GAP} m`;
      return null;
    })();
    if (why) { log.push(`${id} ${why}`); continue; }
    // Stand: on a pavement's middle (a random side first), or in the middle of the way.
    let off = null;
    if (walk > 0) {
      off = standOff(r, c.x, c.y, c.ux, c.uy, sideRoll);
      if (off === null) { log.push(`${id} 两侧人行道都站不上（${names[r.n] ?? '无名'} 路号 ${q.ri}）`); continue; }
    } else off = 0;
    const ex = c.x - c.uy * off, ey = c.y + c.ux * off;
    const bad = !inTown(ex, ey) ? '城界外' : wet(ex, ey) ? '水里' : inBuilding(ex, ey) ? '楼里' : inShop(ex, ey) ? '店里' : null;
    if (bad) { log.push(`${id} 落在${bad}（${names[r.n] ?? '无名'} 路号 ${q.ri}）`); continue; }
    const g0 = terrain.heightAt(ex, ey, 0), eye = [ex, ey, g0 + EYE];
    const views = [];
    for (const [dir, k] of [['前', 1], ['后', -1]]) {
      const a = along(r, d + k * AHEAD), tx = a.x - a.uy * off, ty = a.y + a.ux * off;
      views.push({ dir, at: [tx, ty, terrain.heightAt(tx, ty, g0) + AIM] });
    }
    const wall = views.map((v) => [v.dir, wallAhead(eye, v.at)]).find(([, w]) => w !== null);
    if (wall) { log.push(`${id} 往${wall[0]}看视线 ${wall[1]} m 处就是墙（${names[r.n] ?? '无名'} 路号 ${q.ri}）`); continue; }
    const r1 = (v) => Math.round(v * 100) / 100;
    spots.push({ id, layer: li + 1, layerName: LAYERS[li], road: q.ri, name: names[r.n] ?? '无名', s: r.s ?? null, k: r.k, bridge: !!r.b,
      stand: walk > 0 ? '人行道' : '路中', eye: eye.map(r1), views: views.map((v) => ({ dir: v.dir, at: v.at.map(r1) })) });
    got++;
  }
}

// Pictures: 120 names shuffled by their own stream.
const pics = spots.flatMap((s) => s.views.map((v) => ({ spot: s.id, dir: v.dir, raw: `${s.id}-${v.dir === '前' ? 'f' : 'b'}` })));
const order = pics.map((_, i) => i), srng = mulberry32(SEED * 1000 + 99);
for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(srng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
order.forEach((pi, k) => { pics[pi].file = `s${String(k + 1).padStart(3, '0')}.jpg`; });

const key = { seed: SEED, note: '眼 eye、看的点 at 都是 [x 东, y 北, h 高]（地图米，h 是绝对高度，眼 = 脚下地面 + 1.65，看的点 = 那里地面 + 1.3）。只把 img/ 交给看图的人。',
  layers: LAYERS, rejects, images: pics.slice().sort((a, b) => a.file.localeCompare(b.file)).map((p) => {
    const s = spots.find((q) => q.id === p.spot), v = s.views.find((w) => w.dir === p.dir);
    return { file: p.file, spot: s.id, layer: s.layer, layerName: s.layerName, road: s.road, name: s.name, s: s.s, k: s.k, bridge: s.bridge, stand: s.stand, dir: p.dir, eye: s.eye, at: v.at };
  }) };
writeFileSync(join(OUT, 'key.json'), JSON.stringify(key, null, 1));
const fileOf = (id, dir) => pics.find((p) => p.spot === id && p.dir === dir).file;
writeFileSync(join(OUT, 'spots.txt'), [
  `种子 ${SEED}，${spots.length} 个机位（每层 ${PER}），机位间至少 ${GAP} m。机位号 = 层-该层第几次抽。坐标 x 东 y 北 h 高（地图米）。`,
  ...LAYERS.map((n, i) => `层 ${i + 1} ${n}：城界内路长 ${total[i].toFixed(0)} m`),
  '',
  ...spots.map((s) => `${s.id}  ${s.layerName}  ${s.name}（路号 ${s.road}，s ${s.s ?? '-'} k ${s.k}${s.bridge ? ' 桥' : ''}，${s.stand}）  眼 ${s.eye.join(',')}  前→${s.views[0].at.join(',')} ${fileOf(s.id, '前')}  后→${s.views[1].at.join(',')} ${fileOf(s.id, '后')}`),
  '', '顺延（没要的候选和原因）：', ...log,
].join('\n') + '\n');
console.log(`${spots.length} 个机位，顺延 ${log.length} 次（${join(OUT, 'spots.txt')}）`);
if (PLAN) process.exit(0);

// Shoot what is not shot yet, in batches, one shot.mjs at a time.
const RAW = join(OUT, 'raw'), IMG = join(OUT, 'img'), SHOTS = join(REPO, 'data/cache/shots');
mkdirSync(RAW, { recursive: true });
const todo = pics.filter((p) => !existsSync(join(RAW, `${p.raw}.jpg`)));
console.log(`要拍 ${todo.length} 张`);
for (let b = 0; b < todo.length; b += BATCH) {
  const part = todo.slice(b, b + BATCH), args = ['scripts/shot.mjs'];
  for (const p of part) {
    const s = spots.find((q) => q.id === p.spot), v = s.views.find((w) => w.dir === p.dir);
    args.push(`look${SEED}-${p.raw}`, s.eye.join(','), v.at.join(','));
  }
  const res = spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf8', env: { ...process.env, SIZE: '1280x800', QUERY: 'lang=zh&time=11:00&timestop&weather=clear' }, timeout: 20 * 60e3 });
  if (/视线/.test(res.stderr ?? '')) throw new Error(`shot.mjs 报了墙，和本脚本的判断对不上：\n${res.stderr}`);
  if (res.status !== 0) throw new Error(`shot.mjs 出错：\n${res.stderr}`);
  for (const p of part) {
    const png = join(SHOTS, `look${SEED}-${p.raw}.png`);
    const cv = spawnSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', png, '--out', join(RAW, `${p.raw}.jpg`)], { encoding: 'utf8' });
    if (cv.status !== 0) throw new Error(`转 jpg 出错 ${png}：${cv.stderr}`);
    rmSync(png);
  }
  console.log(`拍完 ${Math.min(b + BATCH, todo.length)}/${todo.length}`);
}
// img/: exactly the 120 of this draw, under their shuffled names.
rmSync(IMG, { recursive: true, force: true });
mkdirSync(IMG);
for (const p of pics) copyFileSync(join(RAW, `${p.raw}.jpg`), join(IMG, p.file));
// Raw pictures of spots no longer drawn (rejected) are dropped.
const keep = new Set(pics.map((p) => `${p.raw}.jpg`));
for (const f of readdirSync(RAW)) if (!keep.has(f)) rmSync(join(RAW, f));
console.log(`${pics.length} 张 → ${IMG}`);
