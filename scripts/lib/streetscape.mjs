// Street-level detail: which walls face a street, which of those are
// shopfronts, the signboards on them (real OSM shop names where we have
// them, plausible generic ones elsewhere), street trees and lamps.
import { BoxGrid, boxed, closestOnSegment, hash01, pointInRing, r1 } from './geometry.mjs';

export const STYLE = { TRADITIONAL: 0, MODERN: 1, TEMPLE: 2, PAGODA: 3, COMMERCIAL: 4 };
/** Front codes per wall: none, faces a street, shopfront. */
export const FRONT = { NONE: 0, STREET: 1, SHOP: 2 };
/** Parked vehicle types, mirrored in src/vehicles/models.ts. */
export const VEHICLE = { CAR: 0, EBIKE: 1 };
/** Signboard styles, mirrored in src/world/signs.ts. */
export const SIGN = { LACQUER: 0, WOOD: 1, RED: 2, WHITE: 3, BLUE: 4, GREEN: 5, DARK: 6, YELLOW: 7 };

const FOOTWAY = 4;
/** Chance that a street-facing wall is a shopfront, by road class. */
const SHOP_CHANCE = {
  [STYLE.TRADITIONAL]: [0.55, 0.7, 0.3, 0.95, 0],
  [STYLE.MODERN]: [0.6, 0.6, 0.2, 0.9, 0],
  [STYLE.COMMERCIAL]: [1, 1, 1, 1, 0],
};
const MAX_FRONT_GAP = 8; // m between wall and road edge
const SLOT_LENGTH = 6.5; // m of shopfront per signboard

// ---------- names ----------

const SURNAMES = '陆朱陈王张顾沈吴周徐蒋钱潘叶杨黄孙李'.split('');
const TRAD_PLACES = ['老', '吴门', '姑苏', '平江', '山塘', '阊门', '沧浪', '桃花坞', '十全', '观前', '葑门', '盘门', '双塔', '钮家巷', '胥江'];
const ELEGANT = ['听雨', '墨香', '清风', '松韵', '兰亭', '竹里', '云水', '拾翠', '秋水', '半园', '采芝', '稻香', '得月', '文魁', '馥香', '枕河', '临溪', '小桥'];
const TRAD_ITEMS = [
  ['糕团', 'food'], ['汤包', 'food'], ['生煎', 'food'], ['小笼', 'food'], ['馄饨', 'food'], ['苏式汤面', 'food'], ['焖肉面', 'food'],
  ['奥灶面', 'food'], ['酒酿饼', 'food'], ['梅花糕', 'food'], ['海棠糕', 'food'], ['蟹壳黄', 'food'], ['鲜肉月饼', 'food'],
  ['松子糖', 'food'], ['茶食', 'food'], ['卤菜', 'food'], ['酱鸭', 'food'], ['藕粉', 'food'], ['鸡头米', 'food'], ['酒家', 'food'],
  ['碧螺春', 'tea'], ['茶庄', 'tea'], ['茶馆', 'tea'], ['书场', 'tea'], ['茶点', 'tea'],
  ['苏绣', 'craft'], ['缂丝', 'craft'], ['宋锦', 'craft'], ['丝绸', 'craft'], ['旗袍', 'craft'], ['檀香扇', 'craft'], ['苏扇', 'craft'],
  ['玉雕', 'craft'], ['核雕', 'craft'], ['书画', 'craft'], ['笔墨', 'craft'], ['篆刻', 'craft'], ['古玩', 'craft'], ['年画', 'craft'],
  ['客栈', 'stay'], ['民宿', 'stay'], ['国药', 'craft'], ['香囊', 'craft'], ['桂花酒', 'food'], ['黄酒', 'food'],
];
const ELEGANT_SUFFIX = { food: ['楼', '居', '馆'], tea: ['轩', '阁', '居'], craft: ['斋', '坊', '堂'], stay: ['客栈', '小筑', '居'] };
const MODERN_PREFIX = ['好又多', '乐家', '万家', '佳佳', '新华', '幸福', '金牌', '阳光', '邻里', '星光', '美佳', '康乐', '鑫源', '天天', '百姓', '惠民', '街角', '苏城', '吴中', '人民路'];
const MODERN_ITEMS = [
  '便利店', '超市', '水果', '烟酒', '奶茶', '咖啡', '面包', '蛋糕', '大药房', '眼镜', '理发', '美发', '美甲', '足浴', '推拿', '干洗',
  '五金', '电器', '手机维修', '房产', '快递驿站', '彩票', '花店', '文具', '书店', '服饰', '鞋店', '童装', '母婴', '宠物', '口腔',
  '诊所', '早餐', '包子铺', '兰州拉面', '沙县小吃', '黄焖鸡米饭', '麻辣烫', '重庆小面', '饺子馆', '烧烤', '火锅', '炸鸡', '米线',
  '粥铺', '卤味', '熟食', '生鲜', '茶叶', '钟表', '照相馆', '打印复印', '健身', '棋牌室',
];

const pick = (list, r) => list[Math.floor(r * list.length) % list.length];

function generatedName(traditional, seed) {
  const r = (i) => hash01(seed * 7 + i);
  if (traditional) {
    const [item, kind] = pick(TRAD_ITEMS, r(1));
    const mode = r(2);
    if (mode < 0.3) return `${pick(TRAD_PLACES, r(3))}${item}`;
    if (mode < 0.55) return `${pick(SURNAMES, r(3))}记${item}`;
    if (mode < 0.7) return `阿${pick(['婆', '福', '三', '英', '毛', '宝'], r(3))}${item}`;
    if (mode < 0.9) return `${pick(ELEGANT, r(3))}${pick(ELEGANT_SUFFIX[kind], r(4))}`;
    return item;
  }
  const item = pick(MODERN_ITEMS, r(1));
  const mode = r(2);
  if (mode < 0.45) return `${pick(MODERN_PREFIX, r(3))}${item}`;
  if (mode < 0.7) return `${pick(SURNAMES, r(3))}记${item}`;
  return item;
}

/** Stable numeric hash of a string (FNV-1a). */
function hashText(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

// Generic names come from small fixed pools so the sign atlas stays small;
// repeats are realistic anyway (every street has a 便利店 and a 糕团店).
const uniq = (list) => [...new Set(list)];
const TRAD_POOL = uniq(Array.from({ length: 110 }, (_, i) => generatedName(true, i + 1)));
const MODERN_POOL = uniq(Array.from({ length: 90 }, (_, i) => generatedName(false, i + 1)));
/** Every generated shop name, to tell them apart from real OSM names in a built world. */
export const GENERATED_NAMES = new Set([...TRAD_POOL, ...MODERN_POOL]);

function generatedStyle(style, seed) {
  const r = hash01(seed * 13 + 5);
  if (style === STYLE.TRADITIONAL || style === STYLE.TEMPLE) {
    return r < 0.45 ? SIGN.LACQUER : r < 0.8 ? SIGN.WOOD : r < 0.9 ? SIGN.RED : SIGN.YELLOW;
  }
  if (style === STYLE.COMMERCIAL) return r < 0.5 ? SIGN.DARK : r < 0.8 ? SIGN.WHITE : SIGN.RED;
  return pick([SIGN.RED, SIGN.RED, SIGN.WHITE, SIGN.WHITE, SIGN.BLUE, SIGN.GREEN, SIGN.DARK, SIGN.DARK, SIGN.YELLOW], r);
}

function realStyle(shop, style) {
  const { name, t } = shop;
  const r = hash01(hashText(name));
  if (t.amenity === 'bank' || /银行/.test(name)) {
    if (/建设|交通|浦发|民生|兴业/.test(name)) return SIGN.BLUE;
    if (/农业|邮政|农商|农村/.test(name)) return SIGN.GREEN;
    return SIGN.RED;
  }
  const traditional = style === STYLE.TRADITIONAL || style === STYLE.TEMPLE;
  if (['restaurant', 'fast_food'].includes(t.amenity)) return traditional ? (r < 0.7 ? SIGN.LACQUER : SIGN.WOOD) : r < 0.5 ? SIGN.RED : SIGN.WHITE;
  if (t.amenity === 'cafe') return r < 0.6 ? SIGN.DARK : SIGN.WOOD;
  if (t.tourism) return traditional ? SIGN.WOOD : SIGN.DARK;
  if (t.shop === 'jewelry') return r < 0.5 ? SIGN.RED : SIGN.LACQUER;
  if (['convenience', 'supermarket'].includes(t.shop)) return pick([SIGN.WHITE, SIGN.GREEN, SIGN.BLUE, SIGN.RED], r);
  if (t.shop === 'tea') return SIGN.LACQUER;
  return generatedStyle(style, hashText(name));
}

/** Visual width of a string in "CJK characters" (Latin letters are narrower). */
function textUnits(s) {
  let u = 0;
  for (const ch of s) u += /[⺀-鿿＀-￯]/.test(ch) ? 1 : ch === ' ' ? 0.3 : 0.55;
  return u;
}

// ---------- main ----------

/**
 * @param buildings  [{ ring: [[x,y],...] (CCW outer), style, h, id }] — mutated: .fronts, .style
 * @param ctx        { roads, waterPolys, waterLines, green, rawElements, project, bounds }
 */
export function buildStreetscape(buildings, ctx) {
  const { roads, waterPolys, waterLines, green, rawElements, project } = ctx;

  // Road segments with half widths.
  const roadGrid = new BoxGrid(40);
  roads.forEach((r, ri) => {
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      const pad = r.w / 2 + MAX_FRONT_GAP + 6;
      roadGrid.add(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { ax, ay, bx, by, half: r.w / 2, k: r.k, ri });
    }
  });

  const buildingGrid = new BoxGrid(40);
  for (const b of buildings) {
    const bx = boxed(b.ring, { b });
    b.box = bx;
    buildingGrid.add(bx.minX, bx.minY, bx.maxX, bx.maxY, bx);
  }
  const insideBuilding = (x, y, except, margin = 0) => {
    for (const bx of buildingGrid.near(x, y, margin)) {
      if (bx.b === except) continue;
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
  const shops = [];
  for (const el of rawElements) {
    const t = el.tags ?? {};
    if (!(t.shop || t.craft || ['restaurant', 'cafe', 'fast_food', 'bank', 'pharmacy', 'bar', 'pub', 'ice_cream', 'clinic', 'post_office', 'marketplace', 'food_court'].includes(t.amenity) || ['hotel', 'guest_house', 'hostel'].includes(t.tourism))) continue;
    const name = (t['name:zh'] ?? t.name ?? '').trim();
    if (!name || name.includes(',') || textUnits(name) > 12) continue;
    let at;
    if (el.type === 'node') at = project(el);
    else if (el.geometry?.length) {
      const pts = el.geometry.map(project);
      at = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    } else if (el.members) {
      const pts = el.members.flatMap((m) => m.geometry ?? []).map(project);
      if (pts.length) at = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    }
    if (at) shops.push({ name, t, x: at[0], y: at[1], used: false });
  }
  const shopGrid = new BoxGrid(40);
  for (const s of shops) shopGrid.add(s.x, s.y, s.x, s.y, s);
  const shopsNear = (x, y, r) => [...shopGrid.near(x, y, r)].filter((s) => Math.hypot(s.x - x, s.y - y) <= r);

  // Modern buildings surrounded by named shops read as commercial blocks.
  for (const b of buildings) {
    if (b.style !== STYLE.MODERN) continue;
    const { minX, minY, maxX, maxY } = b.box;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const r = Math.max(maxX - minX, maxY - minY) / 2 + 12;
    if (shopsNear(cx, cy, r).length >= 2) b.style = STYLE.COMMERCIAL;
  }

  // ----- street-facing walls -----
  const slots = [];
  let frontCount = 0, shopEdgeCount = 0;
  for (const b of buildings) {
    const ring = b.ring;
    const n = ring.length;
    b.fronts = new Array(n).fill(FRONT.NONE);
    if (b.style === STYLE.PAGODA) continue;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % n];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 2.5) continue;
      const dx = (bx - ax) / len, dy = (by - ay) / len;
      const nx = dy, ny = -dx; // outward normal of a CCW ring
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      let best = null;
      for (const s of roadGrid.near(mx, my, 0)) {
        const [cx, cy, d] = closestOnSegment(mx, my, s.ax, s.ay, s.bx, s.by);
        const gap = d - s.half;
        if (gap > MAX_FRONT_GAP || (cx - mx) * nx + (cy - my) * ny <= 0.3) continue;
        const sl = Math.hypot(s.bx - s.ax, s.by - s.ay) || 1;
        if (Math.abs(((s.bx - s.ax) * dx + (s.by - s.ay) * dy) / sl) < 0.7) continue;
        if (!best || gap < best.gap) best = { gap, k: s.k };
      }
      if (!best) continue;
      // Another building between this wall and the street hides it.
      if (insideBuilding(mx + nx * 1.5, my + ny * 1.5, b)) continue;

      let code = FRONT.STREET;
      const chance = SHOP_CHANCE[b.style]?.[best.k] ?? 0;
      const realNearby = best.k !== FOOTWAY && shopsNear(mx, my, 18).some((s) => !s.used);
      if (chance > 0 && (realNearby || hash01(b.id * 31 + i) < chance)) code = FRONT.SHOP;
      b.fronts[i] = code;
      frontCount++;
      if (code !== FRONT.SHOP) continue;
      shopEdgeCount++;

      const count = Math.max(1, Math.round(len / SLOT_LENGTH));
      const slotLen = len / count;
      for (let k = 0; k < count; k++) {
        const t0 = k * slotLen, t1 = (k + 1) * slotLen;
        slots.push({
          x0: ax + dx * t0, y0: ay + dy * t0, x1: ax + dx * t1, y1: ay + dy * t1,
          nx, ny, len: slotLen, style: b.style, h: b.h, seed: b.id * 101 + i * 7 + k, real: null,
        });
      }
    }
  }

  // Real shops claim the nearest free slot.
  const slotGrid = new BoxGrid(40);
  for (const s of slots) slotGrid.add((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s);
  let realPlaced = 0;
  for (const shop of shops) {
    let best = null, bestD = 30;
    for (const s of slotGrid.near(shop.x, shop.y, 30)) {
      if (s.real) continue;
      const d = Math.hypot((s.x0 + s.x1) / 2 - shop.x, (s.y0 + s.y1) / 2 - shop.y);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best) { best.real = shop; shop.used = true; realPlaced++; }
  }

  // ----- signboards -----
  const signTexts = [];
  const textIndex = new Map();
  const textId = (s) => {
    if (!textIndex.has(s)) { textIndex.set(s, signTexts.length); signTexts.push(s); }
    return textIndex.get(s);
  };
  const signs = [];
  for (const s of slots) {
    if (!s.real && hash01(s.seed) < 0.12) continue; // a few shops without signs
    const traditional = s.style === STYLE.TRADITIONAL || s.style === STYLE.TEMPLE;
    const pool = traditional ? TRAD_POOL : MODERN_POOL;
    const text = s.real ? s.real.name : pool[Math.floor(hash01(s.seed * 3 + 1) * pool.length)];
    const style = s.real ? realStyle(s.real, s.style) : generatedStyle(s.style, hashText(text));
    // Board size: height by building type, width from the text length.
    const commercial = s.style === STYLE.COMMERCIAL;
    let height = traditional ? 0.72 : commercial ? 1.1 : 0.9;
    let width = textUnits(text) * height * 0.78 + height * 0.9;
    const room = s.len - 0.5;
    if (width > room) {
      const scale = room / width;
      if (scale < 0.45) continue;
      width *= scale;
      height *= scale;
    }
    const bottom = traditional ? 2.72 : commercial ? 3.55 : 2.78;
    if (bottom + height > s.h + 0.2) continue;
    const cx = (s.x0 + s.x1) / 2 + s.nx * 0.12, cy = (s.y0 + s.y1) / 2 + s.ny * 0.12;
    const ux = (s.x1 - s.x0) / s.len, uy = (s.y1 - s.y0) / s.len;
    // Endpoints ordered left-to-right as seen from the street (the wall
    // direction u runs to the viewer's right for a CCW ring).
    signs.push(
      r1(cx - ux * width / 2), r1(cy - uy * width / 2), r1(cx + ux * width / 2), r1(cy + uy * width / 2),
      r1(bottom), Math.round(height * 100) / 100, style, textId(text),
    );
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
  const plant = (x, y, seed) => {
    if (!clearSpot(x, y)) return;
    treeSources[treeSource] = (treeSources[treeSource] ?? 0) + 1;
    trees.push(r1(x), r1(y), Math.round((0.8 + hash01(seed) * 0.5) * 100) / 100);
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
          const s = seed * 31 + i * 7 + Math.round(t) * 3 + (side > 0 ? 1 : 0);
          if (hash01(s) < chance) onPoint(ax + dx * t - dy * offset * side, ay + dy * t + dx * offset * side, s, side, dx, dy);
        }
        carry = (carry - len) % spacing;
        if (carry < 0) carry += spacing;
      }
    }
  };

  treeSource = 'roads';
  roads.forEach((r, idx) => {
    if (r.k === 0) alongLine(r.p, r.w / 2 + 1.4, 10, 0.9, idx + 1, (x, y, s) => plant(x, y, s));
    else if (r.k === 1) alongLine(r.p, r.w / 2 + 1.4, 13, 0.7, idx + 1, (x, y, s) => plant(x, y, s));
    else if (r.k === 2) alongLine(r.p, r.w / 2 + 1.2, 14, 0.15, idx + 1, (x, y, s) => plant(x, y, s));
    if (r.k <= 1) {
      alongLine(r.p, r.w / 2 + 0.5, 30, 1, idx + 7777, (x, y, s, side, dx, dy) => {
        if (side < 0 || !clearSpot(x, y)) return;
        // Arm points back toward the carriageway.
        lamps.push(r1(x), r1(y), Math.round(Math.atan2(-dx, dy) * 1000) / 1000);
      });
    }
  });
  treeSource = 'canals';
  waterLines.forEach((w, idx) => alongLine(w.p, w.w / 2 + 1.3, 12, 0.5, idx + 50000, (x, y, s) => plant(x, y, s)));
  waterPolys.forEach((w, idx) => {
    // Plant just outside the canal bank (outer rings are CCW, so outward is to the right).
    const ring = w.ring;
    const flatRing = [...ring, ring[0]].flat();
    alongLine(flatRing, 1.4, 14, 0.4, idx + 90000, (x, y, s) => { if (!inWater(x, y)) plant(x, y, s); });
  });
  treeSource = 'green';
  green.forEach((g, idx) => {
    const bx = boxed(g.ring);
    const area = (bx.maxX - bx.minX) * (bx.maxY - bx.minY);
    const count = Math.min(120, Math.floor(area / (g.k === 1 ? 160 : 260)));
    for (let i = 0; i < count; i++) {
      const s = idx * 1000 + i + 200000;
      const x = bx.minX + hash01(s) * (bx.maxX - bx.minX);
      const y = bx.minY + hash01(s + 0.5) * (bx.maxY - bx.minY);
      if (pointInRing([x, y], g.ring)) plant(x, y, s);
    }
  });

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
    if (r.k < 1 || r.k > 2 || r.w < 5.5 || r.b) return;
    alongLine(r.p, r.w / 2 - 1.1, 6.5, 1, ri + 300000, (x, y, s, side, dx, dy) => {
      // Parking zones cover ~7% of the kerb; within a zone most bays are taken.
      if (hash01(Math.floor(s / 40) * 7 + side) > 0.07 || hash01(s + 0.25) > 0.6) return;
      if (!carSpotClear(x, y, ri) || !carSpotClear(x + dx * 2.2, y + dy * 2.2, ri) || !carSpotClear(x - dx * 2.2, y - dy * 2.2, ri)) return;
      const heading = side < 0 ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx);
      vehicles.push(r1(x), r1(y), Math.round(heading * 1000) / 1000, VEHICLE.CAR, Math.floor(hash01(s + 0.5) * 8));
    });
  });
  const carCount = vehicles.length / 5;
  for (const slot of slots) {
    if (hash01(slot.seed * 5 + 2) > 0.18) continue;
    const count = 1 + Math.floor(hash01(slot.seed * 5 + 3) * 3);
    const ux = (slot.x1 - slot.x0) / slot.len, uy = (slot.y1 - slot.y0) / slot.len;
    const mx = (slot.x0 + slot.x1) / 2 + slot.nx * 1.3, my = (slot.y0 + slot.y1) / 2 + slot.ny * 1.3;
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * 0.75 + (hash01(slot.seed + k) - 0.5) * 0.3;
      const x = mx + ux * off, y = my + uy * off;
      if (insideBuilding(x, y, null, 0.3) || inWater(x, y) || onRoad(x, y, -1.2)) continue;
      const heading = Math.atan2(-slot.ny, -slot.nx) + (hash01(slot.seed * 3 + k) - 0.5) * 0.35;
      vehicles.push(r1(x), r1(y), Math.round(heading * 1000) / 1000, VEHICLE.EBIKE, Math.floor(hash01(slot.seed * 7 + k) * 8));
    }
  }

  return {
    signs, signTexts, trees, lamps, vehicles,
    stats: {
      shops: shops.length, realPlaced, frontCount, shopEdgeCount, slots: slots.length, signs: signs.length / 8,
      trees: trees.length / 3, treeSources, lamps: lamps.length / 3, cars: carCount, ebikes: vehicles.length / 5 - carCount,
    },
  };
}
