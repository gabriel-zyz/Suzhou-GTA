// 现实表 (docs/sweep.md): a street's first row both sides as the panorama has it, docs/sweep/<cell>-<road>.tsv, read
// for frontage-check.mjs (which checks the compact map against it) and build-mini.mjs (which builds the frontage from
// it). UTF-8, tab-separated, '#' lines comments, the first other line the header
//   侧 x从 x到 类 层数 屋顶 朝向 沿街 墙 檐 退后m 依据 说明
// 檐 (B144, may be left out of an older table): a block's grey tiled pent eaves on its street fronts, any of 底层 (one over
// the ground floor) / 每层 (one at every floor line) / 顶 (one round the roof's edge) joined by 、, or 无; empty: not written.
// 侧 北/南 (a north–south street: 东/西, and x从/x到 are then y); x从/x到 real-map metres (data/suzhou-core.json).
// A comment '# 年份: 2022' says which year's panoramas it was written from; a row's 说明 '年 2020' its own year.

import { existsSync, readFileSync } from 'node:fs';
import { r1, ringsOverlap, unflat } from './geometry.mjs';

/**
 * 无名路 (T44): a street or lane OSM has without a name and Baidu's panoramas don't name either. Its tables are
 * docs/sweep/<cell>-无名<序号>.tsv and -路面.tsv like any street's; the number is the town's (one lane across two cells
 * keeps it), registered in UNNAMED_FILE with the OSM way ids it is made of. build-world gives those ways `sk`
 * ('无名3'), the key the tables find them by on the real map and on the compact one; the game shows no name for them
 * (names[n] stays -1). A lane Baidu does name goes into build-world's OSM_NAMES instead and is a named street.
 */
export const UNNAMED_RE = /^无名\d+$/;
export const UNNAMED_FILE = 'docs/sweep/无名路.tsv';
/** The key a table finds a way by: its 无名 number (r.sk), else its name. */
export const streetKey = (r, names) => r.sk ?? (r.n >= 0 ? names[r.n] : undefined);
/**
 * UNNAMED_FILE: '#' comments, a header 名 way 格 说明, a row per lane: 无名3, the OSM way ids (comma-separated; 'extra'
 * for a lane of data/extra-ways.json, which names its 无名 number itself), the cells it runs through, what it is.
 * → { lanes: Map(名 → { ways: [ids], cells, note, line }), byWay: Map(id → 名), errors }.
 */
export function readUnnamed(root) {
  const f = `${root}/${UNNAMED_FILE}`, lanes = new Map(), byWay = new Map(), errors = [];
  if (!existsSync(f)) return { lanes, byWay, errors };
  let header = null;
  readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const c = line.split('\t').map((x) => x.trim());
    if (!header) { header = c; return; }
    const get = (k) => c[header.indexOf(k)] ?? '';
    const name = get('名'), ways = get('way') === 'extra' ? [] : get('way').split(/[,，\s]+/).filter(Boolean).map(Number);
    if (!UNNAMED_RE.test(name)) { errors.push(`${UNNAMED_FILE} 第 ${i + 1} 行：名「${name}」不是 无名<序号>`); return; }
    if (lanes.has(name)) { errors.push(`${UNNAMED_FILE} 第 ${i + 1} 行：${name} 登记了两次`); return; }
    if (ways.some((w) => !Number.isInteger(w) || w <= 0)) { errors.push(`${UNNAMED_FILE} 第 ${i + 1} 行：way「${get('way')}」不是 OSM way id`); return; }
    for (const w of ways) { if (byWay.has(w)) errors.push(`${UNNAMED_FILE} 第 ${i + 1} 行：way ${w} 已经是 ${byWay.get(w)}`); else byWay.set(w, name); }
    lanes.set(name, { ways, cells: get('格'), note: get('说明'), line: i + 1 });
  });
  return { lanes, byWay, errors };
}

/**
 * A 现实表's file name in docs/sweep/, <cell>-<road>.tsv: m[1] the cell, m[2] the road. A 路面表 (<cell>-<road>-路面.tsv,
 * roadTable.mjs, sweep-plan 第 9 步) doesn't match: it is no street called 「<road>-路面」 to build a frontage from.
 */
export const FRONTAGE_TABLE_RE = /^([A-H]\d+)-(.+)(?<!-路面)\.tsv$/;
/** A 路面表's file name: m[1] the cell, m[2] the road. */
export const ROAD_TABLE_RE = /^([A-H]\d+)-(.+)-路面\.tsv$/;

/** A stretch with no panorama of today (阊门西街's latest are 2014–15): one row, nothing checked or built (sweep-plan 第 3 步). */
export const NO_DATA = '无资料';
/**
 * The street's things written into the table too (sweep-plan 第 7 步), one row each, x从 = x到 its place: not part of the
 * side's run of rows (no gaps or overlaps with them), built at the kerb on that side as SWEEP_FINDS (FIXTURE_FINDS), and
 * checked to be there. Only the newly swept streets have them.
 */
export const FIXTURES = ['电线杆', '路灯', '指路牌', '信号灯', '公交站', '自行车桩', '岗亭', '消防栓', '桩', '配电箱'];
export const KINDS = ['政府', '楼', '路口', '巷口', '树', '绿篱', '矮墙', '漏窗墙', '月洞门墙', '围挡', '停车场', '空地', '桥', '河岸', NO_DATA, ...FIXTURES];
/** What build-mini puts down for a fixture row: [SWEEP_FINDS kind, options]; null: the game lays it out itself (bus stops). */
export const FIXTURE_FINDS = {
  电线杆: ['pole', {}], 路灯: ['tallLamp', {}], 指路牌: ['guide', {}], 信号灯: ['signArm', { n: 1, reach: 4 }], 公交站: null,
  自行车桩: ['dock', {}], 岗亭: ['booth', { len: 1.8 }], 消防栓: ['hydrant', {}], 桩: ['bollards', {}], 配电箱: ['cabinet', {}],
};
export const COLS = ['侧', 'x从', 'x到', '类', '层数', '屋顶', '朝向', '沿街', '墙', '檐', '退后m', '依据', '说明'];
/** The 檐 column's parts (B144) and their bits in a house's ev. */
export const EAVES = { 底层: 1, 每层: 2, 顶: 4 };
/** A 檐 cell's bits: 0 for 无, null for something it can't read. */
export function eaveBits(v) {
  if (v === '无') return 0;
  let bits = 0;
  for (const p of v.split('、')) { if (!(p in EAVES)) return null; bits |= EAVES[p]; }
  return bits;
}
/** Side → [the axis x从/x到 run along, which way off the street's middle line]. */
export const SIDES = { 北: ['x', 1], 南: ['x', -1], 东: ['y', 1], 西: ['y', -1] };
/** How far off its street's real middle line a row's real points are taken. */
export const OFF = 14;

/**
 * Which year's panoramas a table was written from: a comment line '# 年份: 2022' in it (grid-sweep.mjs both takes the
 * capture nearest it, sweep-plan 第 7 步), or null.
 */
export function tableYear(file) {
  const m = readFileSync(file, 'utf8').match(/^#.*年份[:：]\s*((?:19|20)\d\d)/m);
  return m ? +m[1] : null;
}
/** A row's own year, written in its 说明 as '年 2020' (that stretch looked at in another year's panoramas), or null. */
export const rowYear = (r) => { const m = (r.说明 ?? '').match(/(?:^|[\s；;，,（(])年\s?((?:19|20)\d\d)(?!\d|-)/); return m ? +m[1] : null; };

/** The table's rows ({ line, 侧, x从, ... } as strings), its fixture rows apart, and what is wrong with it (an empty list when it reads). */
export function readFrontageTable(file) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  let header = null;
  const rows = [], errors = [];
  lines.forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const cells = line.split('\t').map((c) => c.trim());
    if (!header) { header = cells; return; }
    const r = { line: i + 1 };
    COLS.forEach((c) => { const k = header.indexOf(c); r[c] = k >= 0 ? cells[k] ?? '' : ''; });
    rows.push(r);
  });
  if (!header) errors.push('表是空的');
  else for (const c of COLS.slice(0, 4)) if (!header.includes(c)) errors.push(`表头缺「${c}」`);
  for (const r of rows) {
    if (!SIDES[r.侧]) errors.push(`第 ${r.line} 行：侧「${r.侧}」不是 北/南/东/西`);
    if (!KINDS.includes(r.类)) errors.push(`第 ${r.line} 行：类「${r.类}」不认识`);
    if (!Number.isFinite(+r.x从) || !Number.isFinite(+r.x到) || r.x从 === '' || r.x到 === '') errors.push(`第 ${r.line} 行：x从/x到 不是数`);
  }
  return { rows: rows.filter((r) => !FIXTURES.includes(r.类)), fixtures: rows.filter((r) => FIXTURES.includes(r.类)), errors };
}

/**
 * The real street's middle line (the mean of its carriageways) from the real map's roads of that name (or 无名 number,
 * streetKey); where lines of
 * different classes run side by side, only the main one's (lowest k): 廖家巷's old lane 10–20 m west of the new road
 * had pulled the middle line 10 m west (sweep-plan 第 3 步). A dual carriageway's two lines share their class.
 * { segs, realMid(axis, t), realPoint(axis, side, t) } — a row's real point is OFF metres off it on its side.
 * null when the real map has no such road.
 */
// (box [x0, y0, x1, y1], a table's cell: where two lines of one name cross t over 80 m apart — two separate stretches of
// a street, 环体路's west and east legs round the stadium — the middle line is the one in the cell, not the average
// between them, which fell in the stadium and found no road, E6 路面 8/9, B148.)
export function realStreet(core, road, { along = null, box = null } = {}) {
  let segs = [];
  for (const r of core.roads) {
    if (streetKey(r, core.names) !== road) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) segs.push(Object.assign(r.p.slice(i, i + 4), { k: r.k }));
  }
  if (!segs.length) return null;
  // (along 'x' or 'y': only the lines running that way, within 45°, so an L-shaped street's other leg doesn't pull the
  // middle line where it crosses t; a 路面表 with rows on both legs, T46.)
  if (along) {
    const A = along === 'x' ? 0 : 1, leg = segs.filter((s) => Math.abs(s[2 + A] - s[A]) >= Math.abs(s[3 - A] - s[1 - A]));
    if (leg.length) segs = leg;
  }
  /** The middle line's other coordinate at t along the axis ('x': y at x). */
  const hitsAt = (A, t) => {
    const B = 1 - A, hits = [];
    for (const s of segs) {
      const a = s[A], b = s[2 + A];
      if ((t - a) * (t - b) > 0 || a === b) continue;
      hits.push({ v: s[B] + ((s[2 + B] - s[B]) * (t - a)) / (b - a), k: s.k });
    }
    return hits;
  };
  const realMid = (axis, t) => {
    const A = axis === 'x' ? 0 : 1, B = 1 - A, hits = hitsAt(A, t);
    if (hits.length) {
      const k = Math.min(...hits.map((h) => h.k));
      let main = hits.filter((h) => h.k === k);
      if (box && main.length > 1 && Math.max(...main.map((h) => h.v)) - Math.min(...main.map((h) => h.v)) > 80) {
        const inBox = (h) => { const [x, y] = axis === 'x' ? [t, h.v] : [h.v, t]; return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]; };
        const mid = axis === 'x' ? (box[1] + box[3]) / 2 : (box[0] + box[2]) / 2;
        const own = main.filter(inBox);
        if (own.length) main = own;
        else { const near = Math.min(...main.map((h) => Math.abs(h.v - mid))); main = main.filter((h) => Math.abs(h.v - mid) - near < 40); }
        // (Two stretches both in the cell: the one the street runs on from, where nearby only one line crosses — 敬文里's
        // north–south leg at y 1195–1220, the 新村 lane 200 m west crossing there too, D3 48–51, B152.)
        if (Math.max(...main.map((h) => h.v)) - Math.min(...main.map((h) => h.v)) > 80) {
          let pick = null;
          for (let d = 5; d <= 150 && !pick; d += 5) for (const t2 of [t - d, t + d]) {
            const h2 = hitsAt(A, t2).filter((h) => h.k === k && inBox(h));
            if (h2.length && Math.max(...h2.map((h) => h.v)) - Math.min(...h2.map((h) => h.v)) <= 80) {
              const v2 = h2.reduce((p, q) => p + q.v, 0) / h2.length;
              pick = main.reduce((p, q) => (Math.abs(q.v - v2) < Math.abs(p.v - v2) ? q : p));
              break;
            }
          }
          main = [pick ?? main[0]];
        }
      }
      return main.reduce((p, q) => p + q.v, 0) / main.length;
    }
    // Past an end: the nearest end's.
    let best = null;
    for (const s of segs) for (const k of [0, 2]) if (!best || Math.abs(s[k + A] - t) < best.d) best = { d: Math.abs(s[k + A] - t), v: s[k + B] };
    return best.v;
  };
  const realPoint = (axis, side, t) => (axis === 'x' ? [t, realMid('x', t) + side * OFF] : [realMid('y', t) + side * OFF, t]);
  return { segs, realMid, realPoint };
}

/**
 * How much of a row's length (u0..u1 on its frame F, F.uw and F.w0 as frontage-check's) the segments [x0, y0, x1, y1]
 * cover, 0..1: the stretches of them within the row's band (w from 3 m in front of the pavement's back to w1 behind it).
 * A wall, a hedge or a hoarding row wants half of it at least (B3 spot-check 11-10: two short bits of hoarding had
 * passed for a 34 m row of it). Shared by frontage-check and build-mini.
 */
export function rowCover(F, u0, u1, segs, w1) {
  const iv = [];
  for (const [ax, ay, bx, by] of segs) {
    // (Only along the row, within 30°: short pieces set across a junction had passed for 桃花坞大街's hoarding row.)
    const [ua, wa] = F.uw(ax, ay), [ub, wb] = F.uw(bx, by);
    if (Math.abs(wb - wa) > Math.tan(Math.PI / 6) * Math.abs(ub - ua)) continue;
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k <= steps; k++) {
      const [u, w] = F.uw(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps);
      if (w - F.w0 < -3 || w - F.w0 > w1) continue;
      lo = Math.min(lo, u); hi = Math.max(hi, u);
    }
    if (hi > lo) iv.push([Math.max(lo, u0), Math.min(hi, u1)]);
  }
  iv.sort((p, q) => p[0] - q[0]);
  let sum = 0, end = -Infinity;
  for (const [a, b] of iv) { if (b <= end || b <= a) continue; sum += b - Math.max(a, end); end = b; }
  return u1 > u0 ? sum / (u1 - u0) : 0;
}

/**
 * «转角楼占了» (B150): of `houses` (flat footprints, each another table's corner house), the ones standing over a 楼 row's
 * middle where build-mini looks before it builds the row: u0..u1 on its frame F (F.at), less 1.5 m or a quarter at each
 * end, from `front` (the row's front line, w) 1.5 m back. A row nothing free is left of and such a house on it is that
 * house's (build-mini builds none); a row without a house of its own and such a house on it is the same for
 * frontage-check, one test for both (F6-无名17 北7, 凤凰街 36's corner house: build-mini built none, the check had judged
 * the corner house's share of the row).
 */
export function cornerHousesOn(F, u0, u1, front, houses) {
  const q4 = Math.min(1.5, (u1 - u0) / 4);
  const R = unflat([F.at(u0 + q4, front), F.at(u1 - q4, front), F.at(u1 - q4, front + 1.5), F.at(u0 + q4, front + 1.5)].flat().map(r1));
  return houses.filter((p) => ringsOverlap(R, unflat(p)));
}

/**
 * The 墙 a house's wall can have on its own (b.fw, B151), by code: FACE_WALLS[code - 1]; 0 the house's own. The same
 * list and order as src/world/types.ts FaceWall.
 */
export const FACE_WALLS = ['白新', '白一般', '白旧', '清水砖', '瓷砖', '玻璃', '水泥', '石材米', '石材灰', '石材红', '金属板'];
/**
 * How squarely edge e of a footprint (flat ring) faces back to the street of frame F (+w out from the street to the
 * houses): the cosine between its outward normal and -w; and its length.
 */
export function edgeFacing(F, ring, e) {
  const n = ring.length / 2, j = (e + 1) % n;
  let area = 0;
  for (let i = 0, k = n - 1; i < n; k = i++) area += ring[k * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[k * 2 + 1];
  const ax = ring[e * 2], ay = ring[e * 2 + 1], dx = ring[j * 2] - ax, dy = ring[j * 2 + 1] - ay, L = Math.hypot(dx, dy);
  if (L < 1e-6) return { facing: -1, L: 0 };
  // (Outward: right of the edge on a counter-clockwise ring, as frontage-check's frontOnStreet.)
  const nx = area > 0 ? dy / L : -dy / L, ny = area > 0 ? -dx / L : dx / L;
  return { facing: -(nx * -F.uy + ny * F.ux), L };
}
/**
 * A house's walls toward a 现实表 row's street (B151): the edges facing it within 60°, 1 m long at least; the main one
 * first (length × squareness). build-mini gives these that row's 墙 and 檐 when another street's row built the house,
 * frontage-check judges the row on the first.
 */
export function faceEdges(F, ring) {
  const out = [];
  for (let e = 0; e < ring.length / 2; e++) {
    const { facing, L } = edgeFacing(F, ring, e);
    if (facing > 0.5 && L >= 1) out.push({ e, facing, L });
  }
  return out.sort((p, q) => q.L * q.facing - p.L * p.facing);
}

/** A 楼 row's house depth by its storeys, a gable-on house deeper (build-mini lays it out so; frontage-check reads it). */
export function rowDepth(storeys, gableOn) {
  return [5.5, 5.5, 7, 8.5, 10][Math.min(Math.max(1, storeys || 1), 4)] + (gableOn ? 1.5 : 0);
}
/** Least room to the water before a house's back. */
export const WATER_GAP = 0.5;
/**
 * Metres from the pavement's back (F.w0) out to the water behind a row between u0 and u1 (wetAt(x, y)), less WATER_GAP,
 * every half metre along it: [u, room] pairs, room Infinity without water within 30 m. A canal can come in slantwise
 * at one end of a row (临顿路 东11 by the lane mouth, 干将东路 北10 at the bridge): the house then keeps off that end,
 * not off the whole row (B147).
 */
export function waterProfile(F, u0, u1, wetAt) {
  const e = Math.min(0.3, (u1 - u0) / 4), n = Math.max(3, Math.ceil((u1 - u0 - 2 * e) / 0.5) + 1), out = [];
  for (let k = 0; k < n; k++) {
    const u = u0 + e + ((u1 - u0 - 2 * e) * k) / (n - 1);
    let room = Infinity;
    for (let w = 0; w < 30; w += 0.25) if (wetAt(...F.at(u, F.w0 + w))) { room = w - WATER_GAP; break; }
    out.push([u, room]);
  }
  return out;
}
/** The least room in a profile between a and b: a house there stops short of it. */
export function roomOver(prof, a, b) {
  let m = Infinity;
  for (const [u, r] of prof) if (u >= a - 0.25 && u <= b + 0.25) m = Math.min(m, r);
  return m;
}
/** The row's room for its setback: the median along it (the ends a slanting canal takes are left to roomOver). */
export function waterRoom(prof) {
  const s = prof.map((p) => p[1]).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : Infinity;
}
/** Metres of the row where the water leaves under `need` behind the pavement's back. */
export function wetLength(prof, need) {
  if (prof.length < 2) return 0;
  const step = (prof[prof.length - 1][0] - prof[0][0]) / (prof.length - 1);
  return prof.filter((p) => p[1] < need).length * step;
}
/**
 * A 楼 row's 退后m where the compact map leaves less room to the water behind than the setback and its house's depth
 * (悬桥巷 南45's 12 m with the canal 11 m behind the pavement): both shrunk by one ratio, the house never put into the
 * water and the river not moved (user, 11-12; B147). Shared by build-mini and frontage-check.
 */
export function backByWater(back, depth, room) {
  if (back == null || !(room < back + depth)) return back;
  return Math.max(0, (back * Math.max(0, room)) / (back + depth));
}
/** Under this much room between the pavement's back and the water, a 楼 row's house is not built (B147). */
export const WATER_MIN_HOUSE = 1.5;

/** A 现实表 row's direction on the compact map, unit (its two ends warped), or null where they coincide (frameAt's `along`). */
export function rowAlong(warp, realPoint, axis, side, t0, t1) {
  const a = warp(...realPoint(axis, side, +t0)), b = warp(...realPoint(axis, side, +t1)), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return L > 0.5 ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : null;
}
