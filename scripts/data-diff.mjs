// 两份缩小版数据比差别：一批改动生成之后，和改动前的数据（data/cache/baseline/<提交号>/mini.json）比，看楼、树、灯、
// 设施、栏杆、停车、路各变了多少、集中在哪，给「常理看图」取机位用（ISSUES T58）。
//
//   node scripts/data-diff.mjs <旧 mini.json> <新 mini.json>          每类少了几个、多了几个（分来源），变动最多的 10 处
//   node scripts/data-diff.mjs <旧> <新> --json                      同样的内容，JSON
//   node scripts/data-diff.mjs <旧> <新> --top=20 --bin=40            每类列几处、聚类格子多大（米，默认 50）
//   git 里的旧版本：git show <提交>:public/data/suzhou-mini.json > <临时目录>/old.json 再比（用完删掉，盘紧）。
//
// 怎么比：每样东西按它在数据里的整条记录（坐标、种类、朝向……一起）当键，两边按键数个数（不按下标，前面删一个后面不会
// 全算变）。挪了位置或改了样子 = 旧的少一个、新的多一个，两边都算进变动。位置：点状的取它的点；有两端的取中点；楼取轮廓
// 中心；路取这条路上「另一份数据里没有的点」的中心（只改了属性、点都没动的取路的中点）。
// 坐标是地图米（x 东、y 北），和 invariants.mjs 的 (x,y)、shot.mjs 的机位同一套；每处给一个现成的 shot.mjs 机位（南边
// 25 m、高 18 m 往北看）。meta 不比。
//
// 各类从哪来（src/world/types.ts）：
//   楼    buildings（轮廓）、infill（7 个数一组）
//   树    trees（4）
//   灯    lamps（3）、lanterns（3）
//   设施  amenities（5，去掉栏杆那几种）、busStops（6）、poles（4）、finds（7）、archways（5）、estateGates（6）、
//         compoundGates（5）、yardWalls（4）、streetWalls（5）、sites（7）
//   栏杆  amenities 里的花格栏、蓝白栏、矮管栏、白栏、绿栏（29 30 61 62 63，invariants.mjs RAIL_KINDS）；路上的栏杆字段
//         f fp fo m kp kx（路边钢栏、中线栏、花箱栏，laneFences 照这些画）
//   停车  vehicles（5）；路上的 pk（停车格）
//   路    roads 整条（含所有字段）、yellowBoxes（5）、paintMarks（6）
//   其他  别的顶层键（plazas、green、water、gardenWalls、signs、civic……）只比整个键变没变，列键名和条数，不聚类

import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const [A, B] = args.filter((a) => !a.startsWith('--'));
if (!A || !B) { console.error('用法：node scripts/data-diff.mjs <旧 mini.json> <新 mini.json> [--json] [--top=10] [--bin=50]'); process.exit(1); }
const JSON_OUT = args.includes('--json');
const TOP = +(args.find((a) => a.startsWith('--top='))?.slice(6) ?? 10);
const BIN = +(args.find((a) => a.startsWith('--bin='))?.slice(6) ?? 50);

const RAIL_KINDS = new Set([29, 30, 61, 62, 63]);
const RAIL_FIELDS = ['f', 'fp', 'fo', 'm', 'kp', 'kx'];
const CATS = ['楼', '树', '灯', '设施', '栏杆', '停车', '路'];

const centroid = (p) => { let x = 0, y = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / n, y / n]; };
const mid = (p) => { const i = Math.floor(p.length / 4) * 2; return [p[i], p[i + 1]]; };

/** Every item of map `m`: { cat, src, key, x, y, pts? } (pts: a road's points, to place it by the ones that moved). */
function items(m) {
  const out = [];
  const flat = (cat, src, arr, stride, pos = (a) => [a[0], a[1]], keep = () => true) => {
    for (let i = 0; i + stride <= (arr?.length ?? 0); i += stride) {
      const a = arr.slice(i, i + stride);
      if (!keep(a)) continue;
      const [x, y] = pos(a);
      out.push({ cat: typeof cat === 'function' ? cat(a) : cat, src, key: `${src}|${a.join(',')}`, x, y });
    }
  };
  for (const b of m.buildings ?? []) { const [x, y] = centroid(b.p); out.push({ cat: '楼', src: 'buildings', key: 'b|' + JSON.stringify(b), x, y }); }
  flat('楼', 'infill', m.infill, 7);
  flat('树', 'trees', m.trees, 4);
  flat('灯', 'lamps', m.lamps, 3);
  flat('灯', 'lanterns', m.lanterns, 3);
  flat((a) => (RAIL_KINDS.has(a[3]) ? '栏杆' : '设施'), 'amenities', m.amenities, 5);
  flat('设施', 'busStops', m.busStops, 6);
  flat('设施', 'poles', m.poles, 4);
  flat('设施', 'finds', m.finds, 7, (a) => [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2]);
  flat('设施', 'archways', m.archways, 5);
  flat('设施', 'estateGates', m.estateGates, 6);
  flat('设施', 'compoundGates', m.compoundGates, 5);
  flat('设施', 'yardWalls', m.yardWalls, 4, (a) => [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2]);
  flat('设施', 'streetWalls', m.streetWalls, 5, (a) => [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2]);
  flat('设施', 'sites', m.sites, 7, (a) => [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2]);
  flat('停车', 'vehicles', m.vehicles, 5);
  flat('路', 'yellowBoxes', m.yellowBoxes, 5);
  flat('路', 'paintMarks', m.paintMarks, 6, (a) => [a[1], a[2]]);
  for (const r of m.roads ?? []) {
    const [x, y] = mid(r.p), geo = r.p.join(',');
    out.push({ cat: '路', src: 'roads', key: 'r|' + JSON.stringify(r), x, y, pts: r.p });
    const rail = RAIL_FIELDS.filter((f) => r[f] != null).map((f) => `${f}=${JSON.stringify(r[f])}`).join(';');
    if (rail) out.push({ cat: '栏杆', src: 'roads.栏杆字段', key: `rf|${geo}|${rail}`, x, y, pts: r.p });
    if (r.pk) out.push({ cat: '停车', src: 'roads.pk', key: `rp|${geo}|${r.pk}`, x, y, pts: r.p });
  }
  return out;
}

const old = JSON.parse(readFileSync(A, 'utf8')), now = JSON.parse(readFileSync(B, 'utf8'));
const ia = items(old), ib = items(now);
/** The items of `xs` whose key `other` has fewer of (by count: two equal trees, one gone, is one gone). */
function minus(xs, ys) {
  const n = new Map();
  for (const y of ys) n.set(y.key, (n.get(y.key) ?? 0) + 1);
  const out = [];
  for (const x of xs) { const k = n.get(x.key) ?? 0; if (k) n.set(x.key, k - 1); else out.push(x); }
  return out;
}
const gone = minus(ia, ib), came = minus(ib, ia);
// A changed road (or its rail / parking fields) placed by its points the other map hasn't (where it moved).
const ptSet = (m) => { const s = new Set(); for (const r of m.roads ?? []) for (let i = 0; i < r.p.length; i += 2) s.add(`${r.p[i]},${r.p[i + 1]}`); return s; };
const pa = ptSet(old), pb = ptSet(now);
for (const [list, other] of [[gone, pb], [came, pa]]) for (const it of list) {
  if (!it.pts) continue;
  const own = [];
  for (let i = 0; i < it.pts.length; i += 2) if (!other.has(`${it.pts[i]},${it.pts[i + 1]}`)) own.push(it.pts[i], it.pts[i + 1]);
  if (own.length) [it.x, it.y] = centroid(own);
}

// 其他：七类没读的顶层键（meta 除外），整个键两边不一样的列出键名和条数（不聚类），免得改了铺装、园墙、水、招牌却报没变。
const USED = new Set(['meta', 'buildings', 'infill', 'trees', 'lamps', 'lanterns', 'amenities', 'busStops', 'poles', 'finds', 'archways', 'estateGates', 'compoundGates', 'yardWalls', 'streetWalls', 'sites', 'vehicles', 'yellowBoxes', 'paintMarks', 'roads']);
const size = (v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v == null ? 0 : 1);
const others = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((k) => !USED.has(k) && JSON.stringify(old[k]) !== JSON.stringify(now[k])).map((k) => ({ key: k, 旧: size(old[k]), 新: size(now[k]) }));
const report = { old: A, new: B, bin: BIN, cats: {}, 其他: others };
for (const cat of CATS) {
  const g = gone.filter((x) => x.cat === cat), c = came.filter((x) => x.cat === cat);
  const srcs = {};
  for (const x of ia) if (x.cat === cat) (srcs[x.src] ??= { 旧: 0, 新: 0, 少: 0, 多: 0 }).旧++;
  for (const x of ib) if (x.cat === cat) (srcs[x.src] ??= { 旧: 0, 新: 0, 少: 0, 多: 0 }).新++;
  for (const x of g) srcs[x.src].少++;
  for (const x of c) srcs[x.src].多++;
  const bins = new Map();
  for (const [x, sign] of [...g.map((x) => [x, '少']), ...c.map((x) => [x, '多'])]) {
    const k = `${Math.floor(x.x / BIN)},${Math.floor(x.y / BIN)}`;
    const b = bins.get(k) ?? bins.set(k, { n: 0, 少: 0, 多: 0, sx: 0, sy: 0, src: {} }).get(k);
    b.n++; b[sign]++; b.sx += x.x; b.sy += x.y; b.src[x.src] = (b.src[x.src] ?? 0) + 1;
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n).slice(0, TOP).map((b) => {
    const x = Math.round(b.sx / b.n), y = Math.round(b.sy / b.n);
    return { at: `(${x},${y})`, x, y, n: b.n, 少: b.少, 多: b.多, src: b.src, shot: `${x},${y - 25},18 ${x},${y},0` };
  });
  report.cats[cat] = { 少: g.length, 多: c.length, srcs, top };
}

if (JSON_OUT) console.log(JSON.stringify(report, null, 1));
else {
  console.log(`旧 ${A}\n新 ${B}\n（挪了或改了样子的算旧的少一个、新的多一个；聚类格子 ${BIN} m）`);
  for (const cat of CATS) {
    const r = report.cats[cat];
    console.log(`\n== ${cat}：少了 ${r.少}，多了 ${r.多}`);
    for (const [s, v] of Object.entries(r.srcs)) if (v.少 || v.多) console.log(`   ${s}：${v.旧} → ${v.新}（少 ${v.少}、多 ${v.多}）`);
    r.top.forEach((t, i) => console.log(`   ${String(i + 1).padStart(2)}. ${t.at.padEnd(12)} ${t.n} 处（少 ${t.少}、多 ${t.多}；${Object.entries(t.src).map(([k, v]) => `${k} ${v}`).join('、')}）  shot: ${t.shot}`));
  }
  console.log(`\n== 其他（上面七类没读的键，只比整键）：${others.length ? others.map((o) => `${o.key} ${o.旧} → ${o.新}`).join('、') : '都没变'}`);
}
