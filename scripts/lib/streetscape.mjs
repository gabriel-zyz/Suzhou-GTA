// Street-level detail: which walls face a street, which of those are
// shopfronts, the signboards on them (which shop each is: lib/shopAssign.mjs,
// by the 店面规范), street trees and lamps.
import { BoxGrid, boxed, closestOnSegment, hash01, pointInRing, positionSeed, r1, ringTester } from './geometry.mjs';
import { BANNED } from './shopfronts.mjs';
import { assignShops } from './shopAssign.mjs';
import { TWO_WHEEL_HALF, TWO_WHEEL_KERB, vehicleCorners } from './parkedCar.mjs';

/** Building styles, mirrored in src/world/types.ts (the last four only in the compact map). */
export const STYLE = { TRADITIONAL: 0, MODERN: 1, TEMPLE: 2, PAGODA: 3, COMMERCIAL: 4, MUSEUM: 5, STATION: 6, GARDEN: 7, PAVILION: 8, CIVIC: 9 };
/** Front codes per wall: none, faces a street, shopfront. */
export const FRONT = { NONE: 0, STREET: 1, SHOP: 2 };
/** Parked vehicle types, mirrored in src/vehicles/models.ts. */
export const VEHICLE = { CAR: 0, EBIKE: 1, BIKE: 3 };
/**
 * Tree and plant kinds, mirrored in src/world/props.ts. Trees are stored as
 * [x, y, scale, kind]: street trees are camphor (香樟) and plane trees (悬铃木),
 * willows (垂柳) line the canals, gardens add pines, maples, osmanthus and
 * bamboo; shrubs and potted plants are the small green at street level. 道前街's ginkgos
 * are in their autumn gold (GINKGO_GOLD; _STREET with the trunk whitewashed, in the pavement).
 */
export const TREE = { CAMPHOR: 0, PLANE: 1, WILLOW: 2, OSMANTHUS: 3, PINE: 4, BAMBOO: 5, MAPLE: 6, GINKGO: 7, SHRUB: 8, POT: 9, PLANTER: 12, GINKGO_GOLD: 13, GINKGO_GOLD_STREET: 14, CRAPE_MYRTLE: 15, PALM: 16, METASEQUOIA: 17, PLANE_STREET: 10, CAMPHOR_STREET: 11 };
export const TREE_STRIDE = 4;
/** The plain signboard looks 0-9 (LEGACY_LOOKS in lib/shopAssign.mjs); the shops' own looks follow them in signLooks. */
export const SIGN = { LACQUER: 0, WOOD: 1, RED: 2, WHITE: 3, BLUE: 4, GREEN: 5, DARK: 6, YELLOW: 7, STEEL: 8, RED_LETTERS: 9 };

const FOOTWAY = 4;
/** Chance that a street-facing wall is a shopfront, by road class. */
const SHOP_CHANCE = {
  [STYLE.TRADITIONAL]: [0.55, 0.7, 0.3, 0.95, 0],
  [STYLE.MODERN]: [0.6, 0.6, 0.2, 0.9, 0],
  [STYLE.COMMERCIAL]: [1, 1, 1, 1, 0],
};
const MAX_FRONT_GAP = 8; // m between wall and road edge
/** The same for a house the panorama has shops open in back across a forecourt (openShops: 桃花坞大街's car park, B3 现实表). */
// (24: 桃花桥路's shops 18 m back behind their forecourt, B3 现实表 11-08. 32: measured from the carriageway's edge, not
// the pavement's back, a 现实表 house set back 25 m behind a 4 m pavement is 29 m off — 干将东路 北13's #5888, F6, r9.)
const MAX_OPEN_GAP = 32;
const SLOT_LENGTH = 6.5; // m of shopfront per signboard
/** 精气旺座舞厅's board over its door (ISSUES B121): bottom, top, width (m); mirrored in src/world/danceHall.ts. */
const HALL_BOARD = [3.0, 3.85, 3.5];

/** Visual width of a string in "CJK characters" (Latin letters are narrower). */
function textUnits(s) {
  let u = 0;
  for (const ch of s) u += /[⺀-鿿＀-￯]/.test(ch) ? 1 : ch === ' ' ? 0.3 : 0.55;
  return u;
}

/** A board's width in board heights, from its look (src/world/signs.ts draws it): the name, a second line, a logo. */
function boardAspect(look, text) {
  const logo = look.logo && look.lay !== 'center' ? (look.logo[0] === 'round' || look.logo[0] === 'pill' ? 1.25 : 0.95) : 0;
  if (look.lay === 'logo') return 2.2;
  if (look.lay === 'circles') return [...text].length * 0.85 + 0.4;
  if (look.lay === 'latin' && look.en) return Math.max(textUnits(look.en) * 0.33, textUnits(text) * 0.2) + 0.5 + logo;
  const second = look.sub ? textUnits(look.sub) * 0.22 : look.en ? textUnits(look.en) * 0.17 : 0;
  return Math.max(textUnits(text) * (second ? 0.58 : 0.78), second) + 0.9 + logo;
}

// ---------- main ----------

/**
 * @param buildings  [{ ring: [[x,y],...] (CCW outer), style, h, id, noShops?, closed?, openShops?, ownStreet?, keepStyle?, lifted? }] — mutated: .fronts, .style
 * @param ctx        { roads, waterPolys, waterLines, green, rawElements, project, bounds }
 */
export function buildStreetscape(buildings, ctx) {
  const { roads, waterPolys, waterLines, green, rawElements, project } = ctx;
  const shopChance = ctx.shopChance ?? SHOP_CHANCE;

  // Road segments with half widths.
  const roadGrid = new BoxGrid(40);
  roads.forEach((r, ri) => {
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      const pad = r.w / 2 + MAX_OPEN_GAP + 6;
      // (A lane full of shops (`shopLanes`) counts as a street for its shopfronts.)
      const k = r.k === 2 && ctx.shopLanes?.has(ctx.streetName?.(r)) ? 1 : r.k;
      roadGrid.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, half: r.w / 2, k, ri });
    }
  });

  // The street walls (ctx.streetWalls: [x0, y0, x1, y1, colour] each), which no shop may open behind.
  const wallGrid = new BoxGrid(20);
  const sw = ctx.streetWalls ?? [];
  for (let i = 0; i + 4 < sw.length; i += 5) wallGrid.add(Math.min(sw[i], sw[i + 2]), Math.min(sw[i + 1], sw[i + 3]), Math.max(sw[i], sw[i + 2]), Math.max(sw[i + 1], sw[i + 3]), sw.slice(i, i + 4));
  // City walls (ctx.cityWalls: { p: line, reach } each): their thick foot.
  for (const { p, reach } of ctx.cityWalls ?? []) for (let i = 0; i + 3 < p.length; i += 2) wallGrid.add(Math.min(p[i], p[i + 2]) - reach, Math.min(p[i + 1], p[i + 3]) - reach, Math.max(p[i], p[i + 2]) + reach, Math.max(p[i + 1], p[i + 3]) + reach, [p[i], p[i + 1], p[i + 2], p[i + 3], reach]);
  const nearWall = (x, y, r) => [...wallGrid.near(x, y, r)].some(([ax, ay, bx, by, reach]) => closestOnSegment(x, y, ax, ay, bx, by)[2] < (reach ?? r));

  const buildingGrid = new BoxGrid(40);
  for (const b of buildings) {
    const bx = boxed(b.ring, { b });
    b.box = bx;
    buildingGrid.add(bx.minX, bx.minY, bx.maxX, bx.maxY, bx);
  }
  const insideBuilding = (x, y, except, margin = 0) => {
    for (const bx of buildingGrid.near(x, y, margin)) {
      // (A block over a lane on columns, lifted: the ground under it is open, shops along the lane under it, 九胜巷.)
      if (bx.b === except || bx.b.lifted) continue;
      if (x < bx.minX - margin || x > bx.maxX + margin || y < bx.minY - margin || y > bx.maxY + margin) continue;
      if (pointInRing([x, y], bx.ring)) return true;
      if (margin > 0) {
        const r = bx.ring;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          if (closestOnSegment(x, y, r[j][0], r[j][1], r[i][0], r[i][1])[2] < margin) return true;
        }
      }
    }
    return false;
  };

  // Real named shops from OSM.
  const realShops = [];
  for (const el of rawElements) {
    const t = el.tags ?? {};
    if (!(t.shop || t.craft || ['restaurant', 'cafe', 'fast_food', 'bank', 'pharmacy', 'bar', 'pub', 'ice_cream', 'clinic', 'post_office', 'marketplace', 'food_court'].includes(t.amenity) || ['hotel', 'guest_house', 'hostel'].includes(t.tourism))) continue;
    // Branch suffixes in brackets go; names with 中国, 华为 and government offices stay off the streets (shopfronts.mjs).
    const name = (t['name:zh'] ?? t.name ?? '').trim().replace(/\s*[(（][^()（）]*[)）]$/, '');
    if (!name || BANNED.test(name) || name.includes(',') || textUnits(name) > 12) continue;
    let at;
    if (el.type === 'node') at = project(el);
    else if (el.geometry?.length) {
      const pts = el.geometry.map(project);
      at = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    } else if (el.members) {
      const pts = el.members.flatMap((m) => m.geometry ?? []).map(project);
      if (pts.length) at = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    }
    if (at) realShops.push({ name, t, x: at[0], y: at[1], used: false });
  }
  const shopGrid = new BoxGrid(40);
  for (const s of realShops) shopGrid.add(s.x, s.y, s.x, s.y, s);
  const shopsNear = (x, y, r) => [...shopGrid.near(x, y, r)].filter((s) => Math.hypot(s.x - x, s.y - y) <= r);

  // Modern buildings surrounded by named shops read as commercial blocks.
  for (const b of buildings) {
    // (Not a house a 现实表 row built, keepStyle: the table has its walls, white tiles over shops, D5 观前.)
    if (b.style !== STYLE.MODERN || b.keepStyle) continue;
    const { minX, minY, maxX, maxY } = b.box;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const r = Math.max(maxX - minX, maxY - minY) / 2 + 12;
    if (shopsNear(cx, cy, r).length >= 2) b.style = STYLE.COMMERCIAL;
  }

  // Lane mouths: where a lane (class 2) meets a street or a pedestrian street. With `laneMouth` set, a lane's
  // walls only become shops that close to a mouth (ISSUES B36).
  const laneMouth = ctx.laneMouth ?? Infinity;
  const mouthGrid = new BoxGrid(40);
  if (Number.isFinite(laneMouth)) {
    const big = new Set();
    for (const r of roads) if (r.k <= 1 || r.k === 3) for (let i = 0; i < r.p.length; i += 2) big.add(`${r.p[i]},${r.p[i + 1]}`);
    for (const r of roads) if (r.k === 2) for (let i = 0; i < r.p.length; i += 2) if (big.has(`${r.p[i]},${r.p[i + 1]}`)) mouthGrid.add(r.p[i], r.p[i + 1], r.p[i], r.p[i + 1], [r.p[i], r.p[i + 1]]);
  }
  const nearMouth = (x, y) => [...mouthGrid.near(x, y, laneMouth)].some(([mx, my]) => Math.hypot(mx - x, my - y) <= laneMouth);

  // Water, for the walls that look over a canal at the street beyond it (平江河's west bank facing 平江路: R43).
  // (Each ring tested by its bands, ringTester, T69: the moat's and the canals' rings have thousands of corners.)
  const wetRings = waterPolys.map((w) => boxed(w.ring, { test: ringTester(w.ring) }));
  const wetGrid = new BoxGrid(60);
  for (const w of wetRings) wetGrid.add(w.minX, w.minY, w.maxX, w.maxY, w);
  const wetAt = (x, y) => {
    let res = false;
    for (const w of wetGrid.near(x, y, 0)) if (x >= w.minX && x <= w.maxX && y >= w.minY && y <= w.maxY && w.test(x, y)) { res = true; break; }
    return res;
  };

  // ----- street-facing walls -----
  // (Whether road ri is the street of a 现实表 house's table, b.ownStreet: by ctx.tableKey, which knows the unnamed lanes'
  // keys (无名35, RoadData.sk) the shop names' streetName doesn't; by name the houses of every 无名 table read their own
  // lane as a lane behind them, no shop opened and no door faced it, ISSUES B146.)
  const tableKey = ctx.tableKey ?? ctx.streetName;
  const ownStreetOf = (b, ri) => !!b.ownStreet && tableKey?.(roads[ri]) === b.ownStreet;
  const slots = [];
  // (A 现实表 house the panorama has shops open in, openShops, left with none: why, wall by wall — no street in reach,
  // the street another's, a lane behind, all its slots blocked — for build-mini's log.)
  const shutShops = [], blindHouses = [], ownOverLane = [];
  /** Whether road ri comes within its half width and half a metre of the line from (ax, ay) to (bx, by). */
  const laneBetween = (ax, ay, bx, by, ri) => {
    const r = roads[ri], reach = r.w / 2 + 0.5;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [px, py, qx, qy] = r.p.slice(i, i + 4);
      const d1x = bx - ax, d1y = by - ay, d2x = qx - px, d2y = qy - py, den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) > 1e-9) {
        const s1 = ((px - ax) * d2y - (py - ay) * d2x) / den, s2 = ((px - ax) * d1y - (py - ay) * d1x) / den;
        if (s1 >= 0 && s1 <= 1 && s2 >= 0 && s2 <= 1) return true;
      }
      if (closestOnSegment(px, py, ax, ay, bx, by)[2] < reach || closestOnSegment(qx, qy, ax, ay, bx, by)[2] < reach) return true;
      if (closestOnSegment(ax, ay, px, py, qx, qy)[2] < reach || closestOnSegment(bx, by, px, py, qx, qy)[2] < reach) return true;
    }
    return false;
  };
  let frontCount = 0, shopEdgeCount = 0, slotsBlocked = 0;
  let cornerPairs = 0;
  for (const b of buildings) {
    const ring = b.ring;
    const n = ring.length;
    b.fronts = new Array(n).fill(FRONT.NONE);
    // This house's shop slots by edge, to find the corner shops once every wall is done.
    const edgeSlots = new Map();
    const why = b.openShops || b.ownStreet ? [] : null;
    let ownFront = false;
    if (b.style === STYLE.PAGODA) continue;
    // (A blank street wall, 现实表 沿街 围墙: no fronts at all, B3 spot-check 11-10.)
    if (b.blank) continue;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % n];
      const len = Math.hypot(bx - ax, by - ay);
      // (2.5 m less rounding: a house laid out 2.5 m wide comes out 2.4999 after its corners are rounded to the cm, E4.
      // A 现实表 house's wall on its own street from 2 m, below: a door house only 2.6 m along its row, set a little
      // askew where the compact map turns, had a 2.43 m front and no door, 悬桥巷 北12, E4.)
      if (len < 2) continue;
      const dx = (bx - ax) / len, dy = (by - ay) / len;
      const nx = dy, ny = -dx; // outward normal of a CCW ring
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      let best = null, bestOwn = null;
      for (const s of roadGrid.near(mx, my, 0)) {
        const [cx, cy, d] = closestOnSegment(mx, my, s.ax, s.ay, s.bx, s.by);
        const gap = d - s.half;
        // (A 现实表 house set back on its own street, ownStreet: its windows face the street as far back as an open shop's
        // do; 桃花桥路 西49's three storeys 10 m back and 大营弄 北10–14's 8 m stood blank, B3 spot-check 11-10 evening.)
        const reach = b.openShops || ownStreetOf(b, s.ri) ? MAX_OPEN_GAP : MAX_FRONT_GAP;
        if (gap > reach || (cx - mx) * nx + (cy - my) * ny <= 0.3) continue;
        const sl = Math.hypot(s.bx - s.ax, s.by - s.ay) || 1;
        if (Math.abs(((s.bx - s.ax) * dx + (s.by - s.ay) * dy) / sl) < 0.7) continue;
        if (!best || gap < best.gap) best = { gap, k: s.k, ri: s.ri };
        if (ownStreetOf(b, s.ri) && (!bestOwn || gap < bestOwn.gap)) bestOwn = { gap, k: s.k, ri: s.ri, cx, cy };
      }
      // (A 现实表 house facing its own street across an unnamed way between — a service lane alongside the street, 西北街
      // 南33–43's behind its belt, E3: it faces its street, not a lane behind it. A named lane nearer stays its back, 平安坊.)
      if (best && bestOwn && best !== bestOwn && !tableKey?.(roads[best.ri])) best = bestOwn;
      // (Nor a named lane only off to one side, not between the wall and its own street: 景德路 南41's shops 15 m back
      // behind their square, 斑竹巷's end 0.5 m nearer than 景德路 off the wall's east end, read 斑竹巷 as the lane behind
      // and opened no shop, B149. A lane the line from the wall to its street crosses stays its back: 平安坊.)
      else if (best && bestOwn && best !== bestOwn && best.k === 2 && !laneBetween(mx, my, bestOwn.cx, bestOwn.cy, best.ri)) { best = bestOwn; ownOverLane.push(b.out?.tr ?? b.id); }
      if (!best) { why?.push(`${i}:无路`); continue; }
      if (len < 2.48 && !ownStreetOf(b, best.ri)) { why?.push(`${i}:短`); continue; }
      // Another building between this wall and the street hides it: all of it, five points along it. (Not its middle
      // alone: a neighbour standing before a third of the wall over its middle left the whole wall blank, no windows and
      // no shop — 565 table houses' walls in town, 无名35 东5, 丁家巷 西5, r9. Where only part of it is hidden, the
      // slots' blocked() below keeps the shops off that part.)
      if ([0.1, 0.3, 0.5, 0.7, 0.9].every((t) => insideBuilding(ax + (bx - ax) * t + nx * 1.5, ay + (by - ay) * t + ny * 1.5, b))) { why?.push(`${i}:挡`); continue; }

      let code = FRONT.STREET;
      if (ownStreetOf(b, best.ri)) ownFront = true;
      // (A 现实表 house, ownStreet its table's street: the table has only that street's side of it; its back on a lane
      // behind keeps plain windows, no shops by the dice or forced open. 平安坊's east row on the back lane, D5 11-10.)
      const back = b.ownStreet && best.k === 2 && !ownStreetOf(b, best.ri);
      // A school's or temple's hall (noShops) keeps its walls plain.
      const chance = back || b.noShops || (best.k === 2 && Number.isFinite(laneMouth) && !nearMouth(mx, my)) ? 0 : shopChance[b.style]?.[best.k] ?? 0;
      const realNearby = !back && !b.noShops && best.k !== FOOTWAY && shopsNear(mx, my, 18).some((s) => !s.used);
      // (By where the house stands, not its place in the list: B134.)
      if (chance > 0 && (realNearby || hash01((positionSeed(b.ring.flat()) % 30011) * 31 + i) < chance)) code = FRONT.SHOP;
      // (A house the panorama has a shop open in, whatever the dice say: openShops, build-mini's 现实表 frontages.)
      if (b.openShops && !back && best.k !== FOOTWAY) code = FRONT.SHOP;
      b.fronts[i] = code;
      frontCount++;
      // (B3 fifth re-sweep) A front of shops long shut behind their roller shutters (宝城桥街 2017-05 #3): a shop front on
      // the wall, but no shop let in it.
      if (b.closed && !back && best.k !== FOOTWAY) code = FRONT.SHOP;
      b.fronts[i] = code;
      if (code !== FRONT.SHOP || b.closed) { why?.push(`${i}:${back ? '背街' : best.k === FOOTWAY ? '步道' : '非店'}(${ctx.tableKey?.(roads[best.ri]) ?? best.ri})`); continue; }
      shopEdgeCount++;

      const count = Math.max(1, Math.round(len / SLOT_LENGTH));
      const slotLen = len / count;
      // A shop only where one can walk up to it: no other house, or the back of a house, within a stride and a half
      // of its front (48 shops in town had a neighbour's wall standing in their doorway: ISSUES R41 R43).
      // Nor where the water comes between it and the street: its back is on a canal (平江河's west bank, R43).
      const blocked = (t0, t1) => {
        for (let t = t0 + 0.4; t <= t1 - 0.4; t += 0.7) {
          // (0.1: a garden or yard wall along the front itself, its gate in the doorway: B135.)
          for (const o of [0.1, 0.5, 1.0, 1.5]) {
            const x = ax + dx * t + nx * o, y = ay + dy * t + ny * o;
            if (insideBuilding(x, y, b, 0.3) || nearWall(x, y, 0.35) || ctx.blockedAt?.(x, y)) return true;
          }
          for (let o = 0.5; o < best.gap + 0.5; o += 0.75) if (wetAt(ax + dx * t + nx * o, ay + dy * t + ny * o)) return true;
        }
        return false;
      };
      let open = 0;
      for (let k = 0; k < count; k++) {
        let t0 = k * slotLen, t1 = (k + 1) * slotLen;
        // (A house the panorama has shops open in, openShops: a neighbour's corner just at one end of the slot takes a
        // metre or two off that end, not the whole front, down to 2.5 m; 落瓜桥下塘 西11's 10 m front by 旧学前's corner
        // house, E4.)
        if (blocked(t0, t1) && b.openShops) {
          const cut = [[0.5, 0], [0, 0.5], [1, 0], [0, 1], [0.5, 0.5], [1.5, 0], [0, 1.5], [1, 1], [2, 0], [0, 2]].find(([ea, eb]) => t1 - eb - (t0 + ea) >= 2.5 && !blocked(t0 + ea, t1 - eb));
          if (cut) { t0 += cut[0]; t1 -= cut[1]; }
        }
        if (blocked(t0, t1)) { slotsBlocked++; continue; }
        open++;
        const slot = {
          x0: ax + dx * t0, y0: ay + dy * t0, x1: ax + dx * t1, y1: ay + dy * t1,
          nx, ny, len: t0 === k * slotLen && t1 === (k + 1) * slotLen ? slotLen : t1 - t0, style: b.style, h: b.h, bi: b.id, bseed: positionSeed(b.ring.flat()) % 30011, seed: (positionSeed(b.ring.flat()) % 30011) * 101 + i * 7 + k, real: null, k: best.k, ri: best.ri, ...(b.zone ? { zone: b.zone } : {}), ...(b.late ? { late: 1 } : {}),
        };
        slots.push(slot);
        if (!edgeSlots.has(i)) edgeSlots.set(i, { first: null, last: null, count });
        const es = edgeSlots.get(i);
        if (k === 0) es.first = slot;
        if (k === count - 1) es.last = slot;
      }
      // (None left on this wall: a plain street front.)
      if (!open) { b.fronts[i] = FRONT.STREET; shopEdgeCount--; why?.push(`${i}:堵${count}(${ctx.tableKey?.(roads[best.ri]) ?? best.ri})`); }
    }
    if (why && b.openShops && !b.fronts.includes(FRONT.SHOP)) shutShops.push(`${b.out?.tr ?? b.id} ${why.join(' ')}`);
    else if (why && !b.openShops && !b.blank && !ownFront) blindHouses.push(`${b.out?.tr ?? b.id} ${why.join(' ')}`);
    // A corner of the house with a shopfront either side is one shop round the corner, not two (ISSUES B130): the
    // last slot of a wall and the first of the next shop wall, across any short cut-off walls (< 2.5 m, none slotted)
    // at an outward corner of 30° or more. assignShops gives the pair one name.
    for (const [i, es] of edgeSlots) {
      if (!es.last) continue;
      let j = (i + 1) % n, cut = 0;
      while (j !== i && !edgeSlots.has(j) && cut < 3) {
        const [px, py] = ring[j], [qx, qy] = ring[(j + 1) % n];
        if (Math.hypot(qx - px, qy - py) >= 2.5) break;
        cut += Math.hypot(qx - px, qy - py);
        j = (j + 1) % n;
      }
      const other = edgeSlots.get(j);
      if (j === i || !other?.first) continue;
      const a = es.last, c = other.first;
      if (Math.hypot(c.x0 - a.x1, c.y0 - a.y1) > 3) continue;
      const ux = (a.x1 - a.x0) / a.len, uy = (a.y1 - a.y0) / a.len, vx = (c.x1 - c.x0) / c.len, vy = (c.y1 - c.y0) / c.len;
      // CCW ring: an outward corner turns left (positive cross).
      const turn = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      if (turn < Math.PI / 6) continue;
      a.roundCorner = c;
      cornerPairs++;
    }
  }

  // Real shops claim the nearest free slot.
  const slotGrid = new BoxGrid(40);
  for (const s of slots) slotGrid.add((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s);
  let realPlaced = 0;
  for (const shop of realShops) {
    let best = null, bestD = 30;
    for (const s of slotGrid.near(shop.x, shop.y, 30)) {
      if (s.real) continue;
      const d = Math.hypot((s.x0 + s.x1) / 2 - shop.x, (s.y0 + s.y1) / 2 - shop.y);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best) { best.real = shop; shop.used = true; realPlaced++; }
  }
  // 观前街's 稻香村 (ISSUES B233; 照片 gq_commons_04, 现实表 E5 北 252–262 第 21 行): its shops are the 老字号's own, both units
  // (named by its pun, 米香村, in shopAssign.mjs: the chain's look); daoxiang.ts skins its stone front over them.
  const daoxiang = buildings.find((b) => b.out?.tr === '观前街:21' && b.out?.tc === 'E5');
  let daoxiangSlots = 0;
  if (daoxiang) for (const s of slots) if (s.bi === daoxiang.id) { s.real = { name: '苏州稻香村', t: { shop: 'confectionery' }, x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2, used: true }; daoxiangSlots++; }
  console.log(`[streetscape] 观前街稻香村店面 ${daoxiangSlots} 间`);

  // ----- signboards -----
  const shops = assignShops(slots, ctx);
  // ---------- 平江路的门面 (ISSUES B234; landmarks.md 一级清单：平江路 第 9、10 项; 照片 pj_commons_05 _26 _28 _07 _04) ----------
  // White walls, black tiles and timber fronts: shop boards of timber (排门板) or timber lattice doors (木格门) in a light
  // to mid brown, timber boards with the name, red lanterns. Glass, neon and the lightboxes don't stand on it, nor the
  // chains' own fronts (their names stay; the chains' fronts elsewhere are untouched: these are looks of their own).
  // The rooms behind with neon walls (照相馆, KTV, 网吧) are 汉服 and tea rooms here. pingjiangFronts.ts dresses the
  // floor above; shopfronts.ts draws the 'plank' door.
  {
    const pjName = (r) => ctx.streetName?.(r) === '平江路';
    const pjIds = new Map(), done = new Set();
    const ROOM = { photo: 'silk', ktv: 'teahouse', netcafe: 'teahouse', gym: 'art', electronics: 'art', clinic: 'art', bank: 'art', office: 'art', lottery: 'snacks' };
    const KEEP_PROPS = new Set(['plants', 'tables', 'menu', 'steamer', 'mannequin', 'flag', 'lanterns']);
    // (No white boards: timber with ink, lacquer with gold, or a brown board with pale letters; B235.)
    const BOARDS = [['wood', '#2b1c12'], ['wood', '#2b1c12'], ['lacquer', 'gold'], ['#3a2a1c', 'gold'], ['#7a5636', '#f3e4c4']];
    let n = 0;
    for (const s of slots) {
      const shop = shops.shopFor(s);
      if (!shop || done.has(shop) || !pjName(roads[s.ri])) continue;
      done.add(shop);
      const v = Math.floor(hash01(s.seed * 29 + 11) * BOARDS.length), key = `${shop.look}:${v}`;
      if (!pjIds.has(key)) {
        const o = shops.looks[shop.look], [bg, ink] = BOARDS[v];
        const look = { bg, ink, font: hash01(s.seed * 31 + 3) < 0.6 ? 'kai' : 'brush', kind: ROOM[o.kind] ?? o.kind, trade: o.trade, pj: 1,
          door: o.door === 'window' || o.door === 'open' ? o.door : 'plank', wall: '#efece4', frame: '#8f6844', awn: 'tile',
          props: ['lanterns', ...(o.props ?? []).filter((p) => KEEP_PROPS.has(p) && p !== 'lanterns')] };
        if (o.sub) look.sub = o.sub;
        pjIds.set(key, shops.looks.push(look) - 1);
      }
      shop.look = pjIds.get(key);
      n++;
    }
    console.log(`[streetscape] 平江路木门面 ${n} 家 (B234)`);
  }
  const signTexts = [];
  const textIndex = new Map();
  const textId = (s) => {
    if (!textIndex.has(s)) { textIndex.set(s, signTexts.length); signTexts.push(s); }
    return textIndex.get(s);
  };
  const signs = [];
  for (const s of slots) {
    const shop = shops.shopFor(s);
    if (!shop) continue;
    const look = shops.looks[shop.look];
    const traditional = s.style === STYLE.TRADITIONAL || s.style === STYLE.TEMPLE;
    const commercial = s.style === STYLE.COMMERCIAL;
    // Board size: height by building type, width from the look. Letters straight on the wall are bigger.
    let height = look.bg === 'none' ? 1.1 : traditional ? 0.72 : commercial ? 1.1 : 0.8;
    let width = boardAspect(look, shop.text) * height;
    const room = s.len - 0.5;
    if (width > room) {
      const scale = room / width;
      if (scale < 0.45) continue;
      width *= scale;
      height *= scale;
    }
    // Old two-storey shops hang their board on the wall above the pent roof (披檐) over the shopfront;
    // walk-up shops put theirs over the door, above any canopy and below the first-floor balconies.
    // A shop up the stairs (an old dance hall) has its name up on its own floor, the third where there is one.
    const aboveEave = traditional && s.h >= 5.5;
    let bottom = aboveEave ? 3.45 : traditional ? 2.72 : commercial ? 3.55 : 2.38;
    if (look.door === 'stairs' && !look.hall) bottom = s.h >= 9.6 ? 6.75 : s.h >= 6.6 ? 3.55 : bottom;
    // 精气旺座舞厅's own front (ISSUES B121): its board over the stone-framed door, as wide as the frame.
    if (look.hall) [bottom, height, width] = [HALL_BOARD[0], HALL_BOARD[1] - HALL_BOARD[0], Math.min(HALL_BOARD[2], room)];
    if (bottom + height > s.h + 0.2) continue;
    const cx = (s.x0 + s.x1) / 2 + s.nx * 0.12, cy = (s.y0 + s.y1) / 2 + s.ny * 0.12;
    const ux = (s.x1 - s.x0) / s.len, uy = (s.y1 - s.y0) / s.len;
    // Endpoints ordered left-to-right as seen from the street (the wall
    // direction u runs to the viewer's right for a CCW ring).
    signs.push(
      r1(cx - ux * width / 2), r1(cy - uy * width / 2), r1(cx + ux * width / 2), r1(cy + uy * width / 2),
      r1(bottom), Math.round(height * 100) / 100, shop.look, textId(shop.text),
    );
  }

  // ----- blade signs and upstairs boards (ISSUES B96) -----
  // Along the pedestrian streets and the main roads (百度全景 观前街 2016, 干将路 2022: 采芝斋, 黄天源, the dentists and
  // tutors upstairs): every other shop or so hangs a lightbox out from the wall at its right-hand end, lettered
  // downwards, in its own colours; on the taller commercial blocks a board between the first-floor windows names a
  // business upstairs. Both are drawn in the near cells like the shop boards (signs.ts: `blade`, `up` in the look).
  {
    const UP_TRADES = ['英语培训', '口腔诊所', '美容美发', '婚纱摄影', '律师事务所', '会计服务', '琴行', '舞蹈教室', '瑜伽馆', '少儿编程',
      '书法国画', '眼镜验光', '推拿按摩', '茶室', '棋牌室', '美甲', '纹身', '台球俱乐部', '健身房', '雅思托福', '月子中心', '家政服务'];
    const UP_LOOKS = [
      { bg: '#f7f5ef', ink: '#c1262c', font: 'hei', lay: 'vertical', up: 1 },
      { bg: '#1d4f9b', ink: '#ffffff', font: 'hei', lay: 'vertical', up: 1 },
      { bg: '#f1c232', ink: '#1c1c1c', font: 'hei', lay: 'vertical', up: 1 },
      { bg: '#25282c', ink: '#f4f1ea', font: 'hei', lay: 'vertical', up: 1 },
    ];
    const upLookId = UP_LOOKS.map((l) => shops.looks.push(l) - 1);
    const bladeIds = new Map();
    const flat = (look) => (look.bg === 'none' ? null : look.bg === 'lacquer' ? '#1a1511' : look.bg === 'wood' ? '#bb8d57' : look.bg);
    const bladeLook = (id, look) => {
      if (!bladeIds.has(id)) {
        const bg = flat(look) ?? (look.ink[0] === '#' ? '#f7f5ef' : '#f1c232');
        bladeIds.set(id, shops.looks.push({ bg, ink: bg === '#f7f5ef' && look.ink[0] === '#' ? look.ink : look.ink, font: look.font ?? 'hei', lay: 'vertical', blade: 1 }) - 1);
      }
      return bladeIds.get(id);
    };
    let blades = 0, ups = 0;
    for (const s of slots) {
      const shop = shops.shopFor(s);
      if (!shop) continue;
      const road = roads[s.ri], std = road.s ?? (road.k === 0 ? 0 : 1);
      // The busy fronts only: pedestrian streets and the main roads.
      if (!(s.k === 3 || std === 0) || s.h < 5.5) continue;
      const look = shops.looks[shop.look];
      // (精气旺座舞厅: its name over the door only, nothing else on its front; the dance hall is the floor upstairs, ISSUES B121.)
      if (look.hall) continue;
      const ux = (s.x1 - s.x0) / s.len, uy = (s.y1 - s.y0) / s.len;
      if (hash01(s.seed * 13 + 5) < 0.42 && [...shop.text].length <= 6) {
        // A blade at the slot's right-hand end, 1.6 m tall from 2.9 m up (under the eave of a two-storey shop), 0.45 m
        // out from the wall; both faces are boards of their own, so each reads the right way round.
        const bottom = 2.9, height = Math.min(1.6, s.h - bottom - 0.35);
        if (height >= 1.0) {
          const ex = s.x1 - ux * 0.4, ey = s.y1 - uy * 0.4, lk = bladeLook(shop.look, look), t = textId(shop.text);
          const a = [r1(ex + s.nx * 0.06), r1(ey + s.ny * 0.06)], b = [r1(ex + s.nx * 0.51), r1(ey + s.ny * 0.51)];
          signs.push(a[0], a[1], b[0], b[1], r1(bottom), Math.round(height * 100) / 100, lk, t);
          signs.push(b[0], b[1], a[0], a[1], r1(bottom), Math.round(height * 100) / 100, lk, t);
          blades++;
        }
      }
      // Upstairs: a board lettered downwards between the first-floor windows, about one every 25 m of a three-storey
      // commercial block's front.
      if ((s.style === STYLE.COMMERCIAL || s.style === STYLE.MODERN) && s.h >= 9 && hash01(s.seed * 17 + 9) < s.len / 25) {
        const bottom = 4.4, height = Math.min(2.4, s.h - bottom - 0.5), width = 0.6;
        if (height >= 1.4) {
          const cx = (s.x0 + s.x1) / 2 + s.nx * 0.12, cy = (s.y0 + s.y1) / 2 + s.ny * 0.12;
          const i = Math.floor(hash01(s.seed * 19 + 3) * UP_TRADES.length), lk = upLookId[Math.floor(hash01(s.seed * 23 + 1) * UP_LOOKS.length)];
          signs.push(r1(cx - ux * width / 2), r1(cy - uy * width / 2), r1(cx + ux * width / 2), r1(cy + uy * width / 2), r1(bottom), Math.round(height * 100) / 100, lk, textId(UP_TRADES[i]));
          ups++;
        }
      }
    }
    console.log(`[streetscape] 侧招 ${blades} 块、楼上招牌 ${ups} 块 (B96)`);
  }

  // ----- rooftop names (ISSUES B101; gap 28) -----
  // The tall commercial blocks along the pedestrian streets and the main roads carry a company's name in big letters
  // along the roof's front edge (观前街 2016: 美罗, 人民商场, 长发; 人民路 2022: the banks and insurers). One per block,
  // about a third of those over five storeys, the department stores' names only round 观前街. Drawn flat, 1.6 m
  // letters, as the big names (signs.ts BIG; `roof` in the look keeps them out of the shops' own boards).
  {
    // Never the stores' own names (用户 12-05「商户不要用原名」, ISSUES B226): puns as the chains' (人民商场, 长发商厦, 第一百货,
    // 新华书店 → its chain's 新话书店, 观前商城 → 玄妙, the temple's, near it). 美罗's (美箩) is on its own corner drum, meiluo.ts;
    // 人民商场's (仁民商场) on its own canopy band, beiju.ts, and its block (b.rm, fillGaps.mjs) carries no other: 仁民商场 had
    // stood on a block across 人民路 and 新话书店 on 人民商场's own west front (ISSUES B244).
    const GUANQIAN = ['常发商厦', '头一百货', '新话书店', '玄妙商城'];
    const renmin = new Set(buildings.filter((b) => b.out?.rm).map((b) => b.id));
    const ROOF = ['苏州银行', '江苏银行', '东吴证券', '苏州农商银行', '姑苏保险', '吴中置业', '平江集团', '沧浪大厦', '金阊国际',
      '东吴大厦', '新港商务', '盛世置业', '苏纶纺织', '太湖证券', '姑苏文旅', '娄门电子', '吴门医药', '胥江物流', '苏城地产', '阊门商务'];
    const ROOF_LOOKS = [
      { bg: 'none', ink: '#c1262c', font: 'hei', roof: 1 },
      { bg: 'none', ink: '#1d4f9b', font: 'hei', roof: 1 },
      { bg: 'none', ink: '#d6a72b', font: 'hei', roof: 1 },
    ];
    const roofLookId = ROOF_LOOKS.map((l) => shops.looks.push(l) - 1);
    // The longest busy front of each tall block.
    const best = new Map();
    for (const s of slots) {
      const road = roads[s.ri], std = road.s ?? (road.k === 0 ? 0 : 1);
      if (!(s.k === 3 || std === 0) || s.h < 15 || !(s.style === STYLE.COMMERCIAL || (s.style === STYLE.MODERN && s.h >= 18))) continue;
      if (renmin.has(s.bi)) continue;
      const b = best.get(s.bi);
      if (!b || s.len > b.len) best.set(s.bi, s);
    }
    // Dice by where the block stands (bseed), not its id: one house more must not re-letter the town (ISSUES B268).
    const picked = [...best.values()].filter((s) => hash01(s.bseed * 31 + 7) < 0.36).sort((p, q) => q.h - p.h).slice(0, 160);
    let gq = 0, roofs = 0;
    for (const s of picked) {
      const nearGq = Math.hypot((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2 - 90) < 320;
      const text = nearGq && gq < GUANQIAN.length ? GUANQIAN[gq++] : ROOF[Math.floor(hash01(s.bseed * 37 + 11) * ROOF.length)];
      const height = 1.6, width = Math.min(s.len - 1.0, boardAspect({ bg: 'none', font: 'hei' }, text) * height);
      if (width < 3) continue;
      const cx = (s.x0 + s.x1) / 2 + s.nx * 0.15, cy = (s.y0 + s.y1) / 2 + s.ny * 0.15;
      const ux = (s.x1 - s.x0) / s.len, uy = (s.y1 - s.y0) / s.len;
      signs.push(r1(cx - ux * width / 2), r1(cy - uy * width / 2), r1(cx + ux * width / 2), r1(cy + uy * width / 2),
        r1(s.h + 0.35), height, roofLookId[Math.floor(hash01(s.bseed * 41 + 3) * ROOF_LOOKS.length)], textId(text));
      roofs++;
    }
    console.log(`[streetscape] 楼顶大字 ${roofs} 块 (B101)`);
  }

  // ----- street trees & lamps -----
  const waterRings = waterPolys.map((w) => boxed(w.ring));
  const waterGrid = new BoxGrid(60);
  for (const w of waterRings) waterGrid.add(w.minX, w.minY, w.maxX, w.maxY, w);
  const inWater = (x, y) => {
    for (const w of waterGrid.near(x, y, 0)) if (x >= w.minX && x <= w.maxX && y >= w.minY && y <= w.maxY && pointInRing([x, y], w.ring)) return true;
    return false;
  };
  const onRoad = (x, y, margin) => {
    for (const s of roadGrid.near(x, y, 0)) if (closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.half + margin) return true;
    return false;
  };
  const clearSpot = (x, y) => !insideBuilding(x, y, null, 1.2) && !inWater(x, y) && !onRoad(x, y, 0.4);

  const trees = [];
  const lamps = [];
  const treeSources = {};
  let treeSource = '';
  const plant = (x, y, seed, kind = TREE.CAMPHOR, clear = clearSpot) => {
    if (!clear(x, y)) return;
    treeSources[treeSource] = (treeSources[treeSource] ?? 0) + 1;
    trees.push(r1(x), r1(y), Math.round((0.8 + hash01(seed) * 0.5) * 100) / 100, kind);
  };
  const alongLine = (flatPts, offset, spacing, chance, seed, onPoint) => {
    for (const side of [1, -1]) {
      let carry = hash01(seed + side) * spacing;
      for (let i = 0; i + 3 < flatPts.length; i += 2) {
        const [ax, ay, bx, by] = flatPts.slice(i, i + 4);
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.01) continue;
        const dx = (bx - ax) / len, dy = (by - ay) / len;
        for (let t = carry; t < len; t += spacing) {
          // (By where the segment starts, not its index in the line: a vertex taken out up the line leaves the rest's
          // dice alone, B134 r11.)
          const s = seed * 31 + (positionSeed([ax, ay]) % 30011) * 7 + Math.round(t) * 3 + (side > 0 ? 1 : 0);
          if (hash01(s) < chance) onPoint(ax + dx * t - dy * offset * side, ay + dy * t + dx * offset * side, s, side, dx, dy);
        }
        carry = (carry - len) % spacing;
        if (carry < 0) carry += spacing;
      }
    }
  };

  treeSource = 'roads';
  /** A road's dice by where its ends are, not its place in the list: a road taken out or put in leaves the others' trees,
   * lamps, parked cars and bikes where they were (B134 for the street things, r11 diag A). */
  const roadSeed = (r) => positionSeed([r.p[0], r.p[1], r.p[r.p.length - 2], r.p[r.p.length - 1]]) % 30011;
  // A street keeps one kind of tree along its length, as Suzhou's do: plane
  // trees arch over 十全街 and 人民路, camphors line most others. Small streets
  // get a camphor or an osmanthus wherever the pavement allows; pedestrian
  // streets have the odd planter tree.
  const streetTree = (r, idx) => {
    const name = r.n >= 0 ? `${r.n}` : `${roadSeed(r)}`;
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return hash01(h) < 0.45 ? TREE.PLANE : hash01(h + 1) < 0.85 ? TREE.CAMPHOR : TREE.GINKGO;
  };
  // By road standard (lib/roadStandard.mjs) where the roads carry one, else by class: main roads and
  // streets in tree pits 0.7 m in from the kerb (the pit's middle, in the strip by the kerb the lamps, bins and
  // hydrants stand in), every 7 m; wide lanes the odd tree at the kerb; none in narrow lanes, nor along the stone
  // streets (their trees grow on the canal banks). (At 1.3 and 0.9 m the trunks stood on the line people walk, 1.1 m
  // out, and pushed them to the kerb and through the bins, 人民路 (-80,-304), r11 diag A, ISSUES R77.)
  const std = (r) => r.s ?? (r.k <= 2 ? r.k : r.k === 3 ? 3 : -1);
  roads.forEach((r, idx) => {
    // (pt -1: no trees in its pavements, build-mini's STREET_TREES; the lamps stand all the same.)
    const kind = r.pt ?? streetTree(r, idx), s = std(r);
    // On a one-way carriageway, none on its median side (left of travel: side r.o) where the carriageway the other
    // way runs within a few metres: a kerbed strip there carries a hedge at most, never a row of street trees
    // (南园北路, 带城桥路 at 十全街, 百度全景 2021-22; ISSUES R48). Wide medians (a river between) keep theirs.
    const street = (x, y, sd, side, dx, dy) => {
      if (r.o && side === r.o && onRoad(x - dy * side * 4, y + dx * side * 4, 0)) return;
      plant(x, y, sd, kind);
    };
    const t0 = trees.length;
    if (kind < 0) { /* no street trees */ } else if (s === 0) alongLine(r.p, r.w / 2 + 0.7, 7, 0.95, roadSeed(r) + 1, street);
    else if (s === 1) alongLine(r.p, r.w / 2 + 0.7, 7, 1, roadSeed(r) + 1, street);
    // Wide lanes whose pavements really carry a row of one kind (build-mini's LANE_TREES, ISSUES G9): that row.
    else if (s === 2 && r.w >= 5.5 && r.pt != null) alongLine(r.p, r.w / 2 + 0.5, 8, 0.85, roadSeed(r) + 1, (x, y, sd) => plant(x, y, sd, kind, (px, py) => !insideBuilding(px, py, null, 0.6) && !inWater(px, py) && !onRoad(px, py, 0.2)));
    else if (s === 2 && r.w >= 5.5) alongLine(r.p, r.w / 2 + 0.5, 10, 0.4, roadSeed(r) + 1, (x, y, sd) => plant(x, y, sd, hash01(sd + 0.3) < 0.5 ? TREE.OSMANTHUS : TREE.CAMPHOR, (px, py) => !insideBuilding(px, py, null, 0.6) && !inWater(px, py) && !onRoad(px, py, 0.2)));
    // A pedestrian street with a real row of street trees (宫巷, build-mini's STREET_TREES): that row, set in from its edges.
    else if (s === 3 && r.pt != null) alongLine(r.p, r.w / 2 - 1.2, 9, 0.9, roadSeed(r) + 1, (x, y, sd) => plant(x, y, sd, kind, (px, py) => !insideBuilding(px, py, null, 1.0) && !inWater(px, py)));
    else if (s === 3) alongLine(r.p, r.w / 2 - 0.9, 16, 0.25, roadSeed(r) + 1, (x, y, sd) => plant(x, y, sd, TREE.OSMANTHUS, (px, py) => !insideBuilding(px, py, null, 1.0) && !inWater(px, py)));
    if (s === 0 || s === 1) {
      // One side of the street; on a one-way carriageway the kerb side, right of travel (side 1 is left
      // of the point order), not the median, which is the other carriageway's edge (凤凰街, 百度全景 2022).
      const lampSide = r.o ? -r.o : 1;
      const l0 = lamps.length;
      alongLine(r.p, r.w / 2 + 0.5, 30, 1, roadSeed(r) + 7777, (x, y, s, side, dx, dy) => {
        if (side !== lampSide || !clearSpot(x, y)) return;
        // Arm points back toward the carriageway.
        lamps.push(r1(x), r1(y), Math.round(Math.atan2(-dx * side, dy * side) * 1000) / 1000);
      });
      // (A lamp and a tree in the one kerb strip, 0.2 m apart across it: the tree gives way, out of 1.2 m either side.)
      if (lamps.length > l0 && trees.length > t0) {
        const mine = trees.splice(t0);
        for (let i = 0; i + TREE_STRIDE - 1 < mine.length; i += TREE_STRIDE) {
          let near = false;
          for (let j = l0; j + 2 < lamps.length && !near; j += 3) near = Math.hypot(lamps[j] - mine[i], lamps[j + 1] - mine[i + 1]) < 1.2;
          if (near) treeSources.roads--; else trees.push(...mine.slice(i, i + TREE_STRIDE));
        }
      }
    }
  });
  treeSource = 'canals';
  // Mostly weeping willows by the water, with camphors between them.
  const bankTree = (s) => (hash01(s + 0.7) < 0.65 ? TREE.WILLOW : TREE.CAMPHOR);
  waterLines.forEach((w, idx) => alongLine(w.p, w.w / 2 + 1.3, 8, 0.75, idx + 50000, (x, y, s) => plant(x, y, s, bankTree(s))));
  waterPolys.forEach((w, idx) => {
    // Plant just outside the canal bank (outer rings are CCW, so outward is to the right).
    const ring = w.ring;
    const flatRing = [...ring, ring[0]].flat();
    alongLine(flatRing, 1.4, 9, 0.65, idx + 90000, (x, y, s) => { if (!inWater(x, y)) plant(x, y, s, bankTree(s)); });
  });
  treeSource = 'green';
  // Parks: a mixed wood with shrubs under it; the walled gardens get their own planting (build-mini).
  const PARK = [TREE.CAMPHOR, TREE.CAMPHOR, TREE.PLANE, TREE.OSMANTHUS, TREE.GINKGO, TREE.MAPLE, TREE.PINE, TREE.SHRUB, TREE.SHRUB, TREE.SHRUB];
  green.forEach((g, idx) => {
    const bx = boxed(g.ring);
    const area = (bx.maxX - bx.minX) * (bx.maxY - bx.minY);
    const count = Math.min(400, Math.floor(area / (g.k === 1 ? 70 : 90)));
    for (let i = 0; i < count; i++) {
      const s = idx * 1000 + i + 200000;
      const x = bx.minX + hash01(s) * (bx.maxX - bx.minX);
      const y = bx.minY + hash01(s + 0.5) * (bx.maxY - bx.minY);
      if (pointInRing([x, y], g.ring)) plant(x, y, s, PARK[Math.floor(hash01(s + 0.25) * PARK.length)]);
    }
  });
  treeSource = 'shops';
  // Potted plants (盆栽) either side of some shop doors, and the odd shrub in a planter.
  for (const slot of slots) {
    const r = hash01(slot.seed * 5 + 4);
    if (r > 0.22) continue;
    for (const end of [0.12, 0.88]) {
      if (r > 0.13 && end > 0.5) continue;
      const x = slot.x0 + (slot.x1 - slot.x0) * end + slot.nx * 0.55, y = slot.y0 + (slot.y1 - slot.y0) * end + slot.ny * 0.55;
      if (insideBuilding(x, y, null, 0.15) || inWater(x, y) || onRoad(x, y, 0.2)) continue;
      treeSources.shops = (treeSources.shops ?? 0) + 1;
      trees.push(r1(x), r1(y), Math.round((0.8 + hash01(slot.seed + end) * 0.4) * 100) / 100, TREE.POT);
    }
  }

  // ----- parked vehicles -----
  // Cars park in clusters along the kerb of medium and minor streets (China
  // drives on the right, so each side faces its direction of travel);
  // e-bikes stand in twos and threes outside shops, nose to the shopfront.
  const vehicles = [];
  const nearOtherRoad = (x, y, self) => {
    for (const s of roadGrid.near(x, y, 0)) {
      if (s.ri !== self && closestOnSegment(x, y, s.ax, s.ay, s.bx, s.by)[2] < s.half + 2) return true;
    }
    return false;
  };
  const carSpotClear = (x, y, ri) => !insideBuilding(x, y, null, 1.0) && !inWater(x, y) && !nearOtherRoad(x, y, ri);
  roads.forEach((r, ri) => {
    // Not in a fenced-off non-motor lane either.
    if (r.k < 1 || r.k > 2 || r.w < 5.5 || r.b || r.f) return;
    alongLine(r.p, r.w / 2 - 1.1, 6.5, 1, roadSeed(r) + 300000, (x, y, s, side, dx, dy) => {
      // Parking zones cover ~7% of the kerb; within a zone most bays are taken.
      if (hash01(Math.floor(s / 40) * 7 + side) > 0.07 || hash01(s + 0.25) > 0.6) return;
      if (!carSpotClear(x, y, ri) || !carSpotClear(x + dx * 2.2, y + dy * 2.2, ri) || !carSpotClear(x - dx * 2.2, y - dy * 2.2, ri)) return;
      const heading = side < 0 ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx);
      vehicles.push(r1(x), r1(y), Math.round(heading * 1000) / 1000, VEHICLE.CAR, Math.floor(hash01(s + 0.5) * 8));
    });
  });
  const carCount = vehicles.length / 5;
  // An e-bike's body (TWO_WHEEL_HALF) may reach at most TWO_WHEEL_KERB into a carriageway (R90: nose to the shopfront they
  // stood up to 2 m out into the lanes, 叶家弄 (620,-380) and 557 more, and cars turned on the spot behind them). Where
  // nose-in reaches further, they stand along the wall instead, clear of the shop's pots; failing that, not at all.
  const [bikeHl, bikeHw] = TWO_WHEEL_HALF;
  const bikeFits = (x, y, h) => vehicleCorners(x, y, h, VEHICLE.EBIKE).every(([px, py]) => !insideBuilding(px, py, null, 0.35) && !inWater(px, py) && !onRoad(px, py, -TWO_WHEEL_KERB));
  const ebikeTally = { noseIn: 0, along: 0, dropped: 0 };
  for (const slot of slots) {
    if (hash01(slot.seed * 5 + 2) > 0.18) continue;
    const count = 1 + Math.floor(hash01(slot.seed * 5 + 3) * 3);
    const ux = (slot.x1 - slot.x0) / slot.len, uy = (slot.y1 - slot.y0) / slot.len;
    const mx = (slot.x0 + slot.x1) / 2 + slot.nx * 1.3, my = (slot.y0 + slot.y1) / 2 + slot.ny * 1.3;
    // The pots the loop above stood at this shop's door (same dice).
    const pr = hash01(slot.seed * 5 + 4), pots = pr > 0.22 ? [] : [0.12, 0.88].filter((end) => !(pr > 0.13 && end > 0.5)).map((end) => (end - 0.5) * slot.len);
    const alongH = Math.atan2(uy, ux) + (hash01(slot.seed * 11) < 0.5 ? 0 : Math.PI);
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * 0.75 + (hash01(slot.seed + k) - 0.5) * 0.3;
      const x = mx + ux * off, y = my + uy * off;
      if (insideBuilding(x, y, null, 0.3) || inWater(x, y) || onRoad(x, y, -1.2)) continue;
      const heading = Math.atan2(-slot.ny, -slot.nx) + (hash01(slot.seed * 3 + k) - 0.5) * 0.35;
      const colour = Math.floor(hash01(slot.seed * 7 + k) * 8);
      if (bikeFits(x, y, heading)) {
        ebikeTally.noseIn++;
        vehicles.push(r1(x), r1(y), Math.round(heading * 1000) / 1000, VEHICLE.EBIKE, colour);
        continue;
      }
      // Along the wall, end to end 1.9 m apart, centred on the door.
      const aOff = (k - (count - 1) / 2) * 1.9, out = 0.45 + bikeHw;
      const ax = (slot.x0 + slot.x1) / 2 + slot.nx * out + ux * aOff, ay = (slot.y0 + slot.y1) / 2 + slot.ny * out + uy * aOff;
      if (Math.abs(aOff) + bikeHl < slot.len / 2 + 0.5 && pots.every((p) => Math.abs(p - aOff) > bikeHl + 0.4) && bikeFits(ax, ay, alongH)) {
        ebikeTally.along++;
        vehicles.push(r1(ax), r1(ay), Math.round(alongH * 1000) / 1000, VEHICLE.EBIKE, colour);
      } else ebikeTally.dropped++;
    }
  }

  const ebikeEnd = vehicles.length / 5;
  // Shared bikes (共享单车) stand in rows across the pavement of the main roads and streets, nose to
  // the kerb, in the strip the trees and lamps stand in: a row a few metres from most street
  // corners and the odd one along the way, each row mostly of one colour (one company's).
  const furniture = new BoxGrid(8);
  for (let i = 0; i + TREE_STRIDE - 1 < trees.length; i += TREE_STRIDE) furniture.add(trees[i], trees[i + 1], trees[i], trees[i + 1], [trees[i], trees[i + 1], 0.85]);
  for (let i = 0; i + 2 < lamps.length; i += 3) furniture.add(lamps[i], lamps[i + 1], lamps[i], lamps[i + 1], [lamps[i], lamps[i + 1], 0.45]);
  const bikeClear = (x, y, ri) => {
    if (insideBuilding(x, y, null, 0.9) || inWater(x, y) || nearOtherRoad(x, y, ri)) return false;
    for (const [fx, fy, r] of furniture.near(x, y, 1)) if (Math.hypot(fx - x, fy - y) < r) return false;
    return true;
  };
  roads.forEach((r, ri) => {
    const st = std(r);
    if ((st !== 0 && st !== 1) || r.b || r.w < 5.5 || r.p.length < 4) return;
    // Bike centre across the pavement (3.4 m on main roads, 2.6 m on streets).
    const across = r.w / 2 + (st === 0 ? 1.3 : 1.15);
    const cum = [0];
    for (let i = 0; i + 3 < r.p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]));
    const total = cum[cum.length - 1];
    if (total < 20) return;
    const zones = [];
    for (const [end, dir] of [[0, 1], [total, -1]]) {
      for (const side of [1, -1]) {
        const sd = roadSeed(r) * 17 + (end ? 5 : 0) + (side > 0 ? 1 : 0) + 400000;
        if (hash01(sd) > 0.5) continue;
        const from = end + dir * (7 + hash01(sd + 0.3) * 6), len = 3 + hash01(sd + 0.6) * 4;
        zones.push({ a: Math.min(from, from + dir * len), b: Math.max(from, from + dir * len), side, sd });
      }
    }
    for (let m = 60; m < total - 60; m += 90) {
      for (const side of [1, -1]) {
        const sd = roadSeed(r) * 131 + m + (side > 0 ? 1 : 0) + 500000;
        if (hash01(sd) < 0.2) zones.push({ a: m, b: m + 3 + hash01(sd + 0.5) * 3, side, sd });
      }
    }
    for (const z of zones) {
      const main = hash01(z.sd + 0.9) < 0.55 ? 0 : hash01(z.sd + 0.95) < 0.6 ? 2 : 3;
      for (let t = Math.max(0.5, z.a); t <= Math.min(total - 0.5, z.b); t += 0.62) {
        let i = 0;
        while (i + 2 < cum.length && cum[i + 1] < t) i++;
        const ax = r.p[i * 2], ay = r.p[i * 2 + 1], bx = r.p[i * 2 + 2], by = r.p[i * 2 + 3];
        const len = cum[i + 1] - cum[i] || 1, u = (t - cum[i]) / len;
        const dx = (bx - ax) / len, dy = (by - ay) / len;
        const nx = -dy * z.side, ny = dx * z.side;
        const x = ax + (bx - ax) * u + nx * across, y = ay + (by - ay) * u + ny * across;
        const k = Math.round(t * 10);
        if (hash01(z.sd + k * 0.01) < 0.12) continue;
        if (!bikeClear(x, y, ri) || !bikeClear(x + nx * 0.7, y + ny * 0.7, ri) || !bikeClear(x - nx * 0.7, y - ny * 0.7, ri)) continue;
        const heading = Math.atan2(-ny, -nx) + (hash01(z.sd + k * 0.013) - 0.5) * 0.25;
        const color = hash01(z.sd + k * 0.017) < 0.8 ? main : Math.floor(hash01(z.sd + k * 0.019) * 4);
        vehicles.push(r1(x), r1(y), Math.round(heading * 1000) / 1000, VEHICLE.BIKE, color);
      }
    }
  });

  return {
    signs, signTexts, signLooks: shops.looks, trees, lamps, vehicles,
    shutShops, blindHouses, ownOverLane,
    stats: {
      shops: realShops.length, realPlaced, assigned: shops.stats, frontCount, shopEdgeCount, slots: slots.length, slotsBlocked, cornerPairs, signs: signs.length / 8,
      trees: trees.length / TREE_STRIDE, treeSources, lamps: lamps.length / 3, cars: carCount, ebikes: ebikeEnd - carCount, ebikeTally, bikes: vehicles.length / 5 - ebikeEnd,
    },
  };
}
