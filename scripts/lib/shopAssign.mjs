// Which shop each shopfront slot is, by the 店面规范 (shopfronts.mjs) and the
// name pool (shopNames.mjs):
//
// 1. The shops the user placed (FIXED_SHOPS) take the slot on their street
//    nearest to where they are.
// 2. Real shops from OSM keep their place: chains and 老字号 become their
//    parody, markets keep their names, the rest become an independent of
//    the same trade.
// 3. The 老字号 OSM lacks go on the streets OLD_BRANDS gives, as many as there
//    really are.
// 4. Every other slot draws from its area's mix (ZONES): a chain, weighted by
//    how common it is (TIERS) and kept apart from its own kind, or an
//    independent.
//
// Independents take the hand-written names first, each once (the user's funny
// ones in REPEATABLE up to MAX_REPEAT times), the main streets first so the names
// are where people go; when a trade's run out, plain names from its patterns
// and the usual Suzhou forms (陆记面馆, 老顾理发店, 十梓街面馆), each once too.
// A name with a Suzhou place in it (虎丘, 拙政, 观前) only goes near that place (PLACES).
import { CATEGORIES, FIXED_SHOPS, ZONES, TIERS, OLD_BRANDS, BANNED, NAME_PARTS, allShopfronts } from './shopfronts.mjs';
import { LOCAL_NAMES, TYPES, REPEATABLE, MAX_REPEAT, placesIn } from './shopNames.mjs';
import { BoxGrid, hash01 } from './geometry.mjs';
import { FACES, faceOf } from './chainFaces.mjs';

/** Signboard looks 0-9: the plain boards of the old styles, still used for the malls', museum's and station's names. */
export const LEGACY_LOOKS = [
  { bg: 'lacquer', ink: 'gold', font: 'kai' },
  { bg: 'wood', ink: '#3a2110', font: 'song' },
  { bg: '#b3211d', ink: '#ffe7a3', font: 'hei' },
  { bg: '#f7f5ef', ink: '#c1262c', font: 'hei' },
  { bg: '#1d4f9b', ink: '#ffffff', font: 'hei' },
  { bg: '#1b7a45', ink: '#ffffff', font: 'hei' },
  { bg: '#25282c', ink: '#f4f1ea', font: 'hei' },
  { bg: '#f1c232', ink: '#1c1c1c', font: 'hei' },
  { bg: 'none', ink: 'steel', font: 'hei' },
  { bg: 'none', ink: '#d42a2c', font: 'hei' },
];

/** OSM names that differ from the chain's name in the catalogue. */
const ALIASES = {
  FamilyMart: '全家', 'Hefu Noodle': '和府捞面', 'TongDe Xing': '同得兴', Suning: '苏宁易购', 'Home Inn': '如家酒店', 'McCafé': '麦当劳',
  'Dairy Queen': 'DQ', Subway: '赛百味', Feiyue: '飞跃', Zara: 'ZARA', '上海浦东发展银行': '浦发银行', '苹果旗舰店': '苹果',
  '老凤祥银楼': '老凤祥', '达美乐比萨': '达美乐', '绿杨馄饨店': '绿杨馄饨', '老鸿兴汤包馆': '老鸿兴', '时代联华': '世纪联华',
};
/** Names that only look like a chain's. */
const NOT_CHAINS = /大酒店|富宫/;
/** Real places that keep their names, with the trade whose shopfront they use. */
const KEEP = { '苏帮菜博物馆西中市馆': '苏帮菜馆', '葑门横街': '菜市场', '新民桥菜市场': '菜市场', '胥江菜市场': '菜市场', '苏州南门市场': '菜市场' };
/** A real independent's trade, from its name. */
const REAL_TRADES = [
  [/青年旅舍|hostel/i, '青年旅舍'], [/酒店|宾馆|饭店$|hotel/i, '中档酒店'], [/客栈|民宿|小驿/, '民宿·客栈'],
  [/柠檬茶/, '柠檬茶'], [/咖啡|coffee|caf[eé]/i, '咖啡'], [/酒吧|啤酒|brewery|\bbar\b/i, '小酒馆·清吧'], [/茶馆|茶社|茶事|tea ?house/i, '茶馆'],
  [/汤包|生煎|烧卖/, '生煎·汤包'], [/馄饨|水饺|饺/, '饺子·馄饨'], [/米线/, '米线'], [/河粉|越南/, '泰餐·东南亚'], [/格拉条|牛肉汤|板面/, '安徽面馆·板面'],
  [/牛肉面|拉面/, '兰州牛肉面'], [/面/, '苏式汤面'], [/包子|豆浆|点心/, '包子·早餐'], [/素/, '素斋'], [/火锅/, '川渝火锅'], [/羊肉/, '藏书羊肉·羊肉汤'],
  [/牛排/, '牛排·西式简餐'], [/食堂|饮食店|小吃/, '中式快餐'], [/酒楼|家宴|府$|宫$/, '苏帮菜馆'], [/私厨/, '家常菜·小炒'], [/婚纱/, '婚纱摄影'],
  [/画廊|镜框|艺术品/, '书画·装裱·笔墨'], [/金店|银楼|黄金/, '金店·珠宝'], [/书店/, '书店'], [/自行车/, '自行车·修车'], [/massage|足/i, '足浴·按摩'],
];
/** …or from its OSM tags. */
const TAG_TRADES = {
  amenity: { restaurant: '家常菜·小炒', fast_food: '中式快餐', cafe: '咖啡', bar: '小酒馆·清吧', pub: '小酒馆·清吧', ice_cream: '冰淇淋·酸奶', pharmacy: '药店', clinic: '诊所', food_court: '中式快餐' },
  tourism: { hotel: '中档酒店', guest_house: '民宿·客栈', hostel: '青年旅舍' },
  shop: {
    clothes: '女装', shoes: '鞋店', jewelry: '金店·珠宝', convenience: '便利店', supermarket: '超市', bakery: '面包·蛋糕', tea: '茶叶店', books: '书店',
    stationery: '文具', gift: '文创·纪念品', art: '书画·装裱·笔墨', bicycle: '自行车·修车', florist: '花店', optician: '眼镜', hairdresser: '理发店',
    beauty: '美容·SPA', massage: '足浴·按摩', mobile_phone: '手机店', electronics: '电脑·数码配件', medical_supply: '助听器·医疗器械', alcohol: '烟酒店',
    greengrocer: '水果店', butcher: '生鲜社区店', seafood: '大闸蟹·水产', confectionery: '零食店', antiques: '古玩', craft: '文创·纪念品', fabric: '丝绸·宋锦',
  },
};

/** More surnames, places and words for the plain names (NAME_PARTS keeps the shorter lists the catalogue's examples use). */
const MORE = {
  姓: '金邹俞姚费范屠程马胡高郭何宋汪浦许蔡袁谢邵薛严彭贝施唐宣尤华秦盛'.split(''),
  地: ['临顿', '齐门', '娄门', '相门', '胥门', '南园', '北园', '狮林', '拙政', '网师', '定慧', '石路', '学士', '养育', '中街', '东吴', '苏城', '金阊', '枫桥', '虎丘', '城南', '城北', '小巷', '弄堂'],
  字: ['兴旺', '顺发', '吉祥', '如意', '和顺', '鸿运', '万福', '大福', '新新', '惠民', '百姓', '邻里', '天天', '美佳', '佳佳', '永兴', '同福', '久久', '利民', '恒丰'],
};
const PLAIN_FORMS = [(s, t) => `${s}记${t}`, (s, t) => `老${s}${t}`, (s, t) => `小${s}${t}`, (s, t) => `${s}师傅${t}`, (s, t) => `${s}家${t}`];

const TIER_WEIGHT = { A: 8, B: 4, C: 2, D: 1, F: 4 };
/**
 * Where a tier's chains may open, how many each at most, how far from another of the same
 * chain, and how many on one street per km of it (at least one).
 */
const TIER_RULES = {
  A: { zones: null, cap: Infinity, apart: 200, perKm: 1.2 },
  B: { zones: null, cap: Infinity, apart: 350, perKm: 0.6 },
  C: { zones: new Set(['观前街', '大马路', '十全街', '凤凰街']), cap: 6, apart: 500, perKm: 0.5 },
  D: { zones: new Set(['观前街', '大马路']), cap: 2, apart: 800, perKm: 0.5 },
  // 仁恒仓街's houses: each brand one shop there and nowhere else (ISSUES R43).
  F: { zones: new Set(['仁恒仓街']), cap: 1, apart: 0, perKm: Infinity },
};
/** How near one of its streets a shop named after a street-place (观前, 十全) stands. */
const STREET_NEAR = 150;
/** How far apart the copies of a repeatable name stay. */
const REPEAT_APART = 350;
/** Share of the slots on ordinary streets left without a sign (shut, or between tenants). */
const UNSIGNED = 0.12;
/** Named areas first: the hand-written names go where people go. */
const RANK = { 仁恒仓街: 0, 观前街: 0, 太监弄: 0, 平江路: 0, 十全街: 0, 凤凰街: 0, 山塘街: 0, '五卅路·公园路': 0, 葑门横街: 0, 苏大周边: 0, 医院周边: 0, 大马路: 1, 老城生活街: 2 };

function hashText(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}
const rnd = (seed, salt) => hash01(seed * 31 + hashText(String(salt)) % 100003);

function weighted(items, weightOf, r) {
  const total = items.reduce((s, it) => s + weightOf(it), 0);
  let x = r * total;
  for (const it of items) if ((x -= weightOf(it)) < 0) return it;
  return items[items.length - 1];
}

function shuffled(list, seed) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(hash01(seed + i * 7919) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The fields the game's signboards, rooms and shopfronts read from a catalogue entry. */
function lookOf(d, extra = {}) {
  const out = { bg: d.bg, ink: d.ink, font: d.font ?? 'hei', kind: d.kind, trade: d.trade };
  for (const k of ['ink2', 'sub', 'en', 'lay', 'logo', 'band', 'door', 'awn', 'wall', 'frame', 'props', 'hall']) if (d[k] != null) out[k] = d[k];
  return Object.assign(out, extra);
}

/** What clads a chain's front (chainFaces.mjs `clad`) as a colour. */
const CLAD = { wood: '#4a2e1e', stone: '#8e8b85', concrete: '#a29f99' };
/** The door each form of front takes, unless the signboard's door already fits it. */
const FORM_DOORS = {
  glass: ['glass', 'fold'], box: ['glass'], bank: ['glass'], hotel: ['glass'], shop: ['glass', 'fold'],
  kiosk: ['window', 'open'], open: ['open', 'shutter'], trad: ['lattice', 'fold', 'open'], wall: ['wall'],
};
/**
 * The room a chain really has, where its trade's room (the game's ShopKind) is a different one (chainFaces.mjs
 * `room`, ISSUES B56): takeaway coffee counters, 必胜客's sit-down room, the steamed-bun counters, dessert
 * cafés, sports shops' clothes rails. By `${kind}>${room}`.
 */
const ROOM_KINDS = {
  'bakery>cafe': 'cafe', 'bakery>shelves': 'snacks', 'bbq>fast': 'fastfood', 'cafe>tea': 'teadrink',
  'fastfood>diner': 'restaurant', 'noodle>bakery': 'deli', 'noodle>fast': 'fastfood', 'restaurant>fast': 'fastfood',
  'teadrink>cafe': 'cafe', 'shoes>clothes': 'clothing',
};
/** chainFaces.mjs's things outside, as the game's props (shopfronts.ts). */
const FACE_PROPS = { aframe: 'menu', seats: 'tables', banner: 'flag', lanterns: 'lanterns', plants: 'plants', crates: 'crates', stools: 'stools', bikes: 'bikes', cross: 'cross', grill: 'grill', steamer: 'steamer', pole: 'pole', neon: 'neon', atm: 'atm', screens: 'screens', carts: 'carts', queue: 'queue', statue: 'statue' };

/**
 * A chain's whole shopfront after the real shop (chainFaces.mjs, art-style「连锁店门面」, ISSUES B34): the
 * cladding and frames in the look's wall and frame, the door its form takes, the things outside in its
 * props, and in `face` what the game draws only for chains: f the form, t the strip above the board,
 * p the piers' stripes, s the sill under the glass, g what is on the glass, o the room's colour.
 */
function chainFace(look, d) {
  const f = faceOf(d);
  look.wall = CLAD[f.clad] ?? f.clad;
  look.frame = f.mull;
  look.kind = ROOM_KINDS[`${d.kind}>${f.room}`] ?? look.kind;
  // A glass box (苹果, %Arabica) has no signboard, only its mark on the wall over the glass.
  if (f.form === 'box' && look.logo) { look.lay = 'logo'; look.bg = 'none'; }
  const doors = FORM_DOORS[f.form];
  if (doors && !doors.includes(look.door)) look.door = doors[0];
  const props = new Set(look.props ?? []);
  for (const x of f.x) if (FACE_PROPS[x]) props.add(FACE_PROPS[x]);
  if (props.has('umbrella')) props.delete('tables');
  if (props.size) look.props = [...props];
  const face = { f: f.form };
  if (f.top) face.t = f.top;
  if (f.piers) face.p = f.piers;
  if (f.sill) face.s = f.sill;
  if (f.glass && f.glass !== 'clear') face.g = f.glass;
  // The room's own colour where the chain has one (超级猩猩's yellow, 费大厨's green); else its trade's room.
  if (FACES[d.real]?.tone) face.o = FACES[d.real].tone;
  look.face = face;
  return look;
}

/**
 * @param slots  shopfront slots from buildStreetscape: { x0, y0, x1, y1, seed, ri, real }
 * @param ctx    { roads, streetName(road) → name or null, locate([lon, lat]) → [x, y], scale? (of distances, the compact map's < 1),
 *                 playable?(x, y) (where the player can go; the compact map ends at the moat) }
 * @returns { looks, shopFor(slot) → { text, look } or null, stats }
 */
export function assignShops(slots, ctx) {
  const { roads, streetName, locate } = ctx;
  const scale = ctx.scale ?? 1;
  const catalogue = allShopfronts();
  const trades = new Map();
  for (const cat of CATEGORIES) for (const sub of cat.subs) trades.set(sub.name, { name: sub.name, cat: cat.name, chains: [], generic: null });
  for (const d of catalogue) {
    const t = trades.get(d.trade);
    if (d.chain) t.chains.push(d);
    else t.generic = d;
  }
  const tierOf = new Map(TIERS.flatMap((t) => t.brands.map((b) => [b, t.key])));
  const chainByReal = new Map(catalogue.filter((d) => d.chain).map((d) => [d.real, d]));
  const tier = (d) => (OLD_BRANDS[d.real] ? 'E' : tierOf.get(d.real) ?? 'C');
  const tradesOf = (names) => (names === '*' ? [...trades.keys()] : names.flatMap((n) => {
    const cat = CATEGORIES.find((c) => c.name === n);
    if (cat) return cat.subs.map((s) => s.name);
    if (!trades.has(n)) throw new Error(`[shops] ZONES names no trade or category ${n}`);
    return [n];
  }));
  const zones = ZONES.map((z) => ({
    ...z,
    picks: z.mix.map(([label, n, names, chance]) => ({ label, n, trades: tradesOf(names ?? '*'), chance })),
    circles: (z.near ?? []).map(([lon, lat, r]) => [...locate([lon, lat]), r * scale]),
  }));
  const zoneByName = new Map(zones.map((z) => [z.area, z]));
  const zoneByRoad = new Map(zones.flatMap((z) => z.roads.map((r) => [r, z])));

  // ----- looks -----
  const looks = LEGACY_LOOKS.slice();
  const lookIds = new Map();
  const lookFor = (key, make) => {
    if (!lookIds.has(key)) { lookIds.set(key, looks.length); looks.push(make()); }
    return lookIds.get(key);
  };
  const chainLook = (d) => lookFor(`chain:${d.real}`, () => chainFace(lookOf(d, { real: d.real }), d));
  const tradeLook = (trade) => lookFor(`trade:${trade}`, () => lookOf(trades.get(trade).generic));

  // ----- the slots, with their street and area -----
  const info = slots.map((s) => {
    const x = (s.x0 + s.x1) / 2, y = (s.y0 + s.y1) / 2;
    const road = roads[s.ri];
    const street = streetName(road) ?? null;
    // (A slot can say its area: 仁恒仓街's houses, whatever lane they face.)
    let zone = (s.zone && zoneByName.get(s.zone)) || zones.find((z) => z.circles.some(([cx, cy, r]) => Math.hypot(cx - x, cy - y) < r)) || zoneByRoad.get(street);
    const named = !!zone;
    if (!zone) zone = zoneByName.get((road.s ?? (road.k === 0 ? 0 : 1)) === 0 ? '大马路' : '老城生活街');
    return { s, x, y, street, zone, named, shop: null };
  });
  const byStreet = new Map();
  for (const it of info) {
    if (!it.street) continue;
    if (!byStreet.has(it.street)) byStreet.set(it.street, []);
    byStreet.get(it.street).push(it);
  }
  // Streets' lengths (km; the two carriageways of a divided road, one-way each, count once), for the chains per street.
  const streetKm = new Map();
  for (const r of roads) {
    const n = streetName(r);
    if (!n) continue;
    let len = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
    streetKm.set(n, (streetKm.get(n) ?? 0) + len / 1000 / (r.o ? 2 : 1));
  }
  const free = (it) => !it.shop;

  // Where a name with a place in it may go: near the place's point, or its streets.
  const segsOf = new Map();
  for (const r of roads) {
    const n = streetName(r);
    if (!n) continue;
    if (!segsOf.has(n)) segsOf.set(n, []);
    for (let i = 0; i + 3 < r.p.length; i += 2) segsOf.get(n).push([r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]]);
  }
  const segDist = (x, y, [ax, ay, bx, by]) => {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return Math.hypot(ax + t * dx - x, ay + t * dy - y);
  };
  const placeAt = new Map();
  const nearPlace = (p, it) => {
    if (!placeAt.has(p)) placeAt.set(p, p.at ? locate(p.at) : null);
    const pt = placeAt.get(p);
    if (pt && Math.hypot(pt[0] - it.x, pt[1] - it.y) < p.r * scale) return true;
    if (!p.streets) return false;
    if (p.streets.includes(it.street)) return true;
    return p.streets.some((n) => (segsOf.get(n) ?? []).some((sg) => segDist(it.x, it.y, sg) < STREET_NEAR * scale));
  };
  const placesOf = new Map();
  const fitsHere = (n, it) => {
    if (!placesOf.has(n)) placesOf.set(n, placesIn(n));
    return placesOf.get(n).every((p) => nearPlace(p, it));
  };

  // Chains placed so far, to keep each apart from its own kind.
  const placed = new Map();
  const placeChain = (it, d) => {
    if (!placed.has(d.real)) placed.set(d.real, { grid: new BoxGrid(200), n: 0, streets: new Map() });
    const p = placed.get(d.real);
    p.grid.add(it.x, it.y, it.x, it.y, [it.x, it.y]);
    p.n++;
    if (it.street) p.streets.set(it.street, (p.streets.get(it.street) ?? 0) + 1);
    it.shop = { text: d.n, look: chainLook(d), chain: d.real };
  };
  const chainFits = (it, d) => {
    const rule = TIER_RULES[tier(d)];
    if (!rule) return false;
    if (rule.zones && !rule.zones.has(it.zone.area)) return false;
    const p = placed.get(d.real);
    if (!p) return true;
    if (p.n >= rule.cap) return false;
    if (it.street && (p.streets.get(it.street) ?? 0) >= Math.max(1, Math.floor(rule.perKm * (streetKm.get(it.street) ?? 0) / scale))) return false;
    const apart = rule.apart * scale;
    for (const [x, y] of p.grid.near(it.x, it.y, apart)) if (Math.hypot(x - it.x, y - it.y) < apart) return false;
    return true;
  };

  // ----- names for the independents -----
  const used = new Map();
  const reserved = new Set([...Object.values(LOCAL_NAMES).flat(), ...catalogue.filter((d) => d.chain).map((d) => d.n), ...FIXED_SHOPS.map((f) => f.n)]);
  const repeatAt = new Map();
  const plain = new Map();
  const stats = { fixed: 0, real: 0, kept: 0, old: 0, chains: 0, pool: 0, plain: 0, streetNamed: 0, unsigned: 0, repeats: 0 };
  const plainNames = (trade) => {
    if (plain.has(trade)) return plain.get(trade);
    const types = TYPES[trade] ?? [];
    const out = [];
    const parts = { 姓: [...NAME_PARTS.姓, ...MORE.姓], 地: [...NAME_PARTS.地, ...MORE.地], 字: [...NAME_PARTS.字, ...MORE.字] };
    for (const tpl of trades.get(trade).generic?.tpl ?? []) {
      const key = ['姓', '地', '字'].find((k) => tpl.includes(`{${k}}`));
      if (key) for (const v of parts[key]) out.push(tpl.replace(`{${key}}`, v));
    }
    for (const t of types) {
      for (const s of parts.姓) for (const f of PLAIN_FORMS) out.push(f(s, t));
      for (const v of [...parts.地, ...parts.字]) out.push(`${v}${t}`);
    }
    const list = shuffled([...new Set(out)].filter((n) => !reserved.has(n) && !BANNED.test(n)), hashText(trade));
    const state = { list, next: 0 };
    plain.set(trade, state);
    return state;
  };
  const nameFor = (it, trade) => {
    // The hand-written names, each once; the repeatable ones up to MAX_REPEAT times, well apart.
    for (const n of LOCAL_NAMES[trade] ?? []) {
      const k = used.get(n) ?? 0;
      if (k === 0 && fitsHere(n, it)) { used.set(n, 1); repeatAt.set(n, [[it.x, it.y]]); stats.pool++; return n; }
    }
    for (const n of LOCAL_NAMES[trade] ?? []) {
      if (!REPEATABLE.includes(n) || !used.has(n) || used.get(n) >= MAX_REPEAT) continue;
      if (repeatAt.get(n).some(([x, y]) => Math.hypot(x - it.x, y - it.y) < REPEAT_APART * scale)) continue;
      used.set(n, used.get(n) + 1);
      repeatAt.get(n).push([it.x, it.y]);
      stats.repeats++;
      return n;
    }
    // Now and then a shop named after its street: 十梓街面馆.
    const types = TYPES[trade] ?? [];
    if (it.street && [...it.street].length <= 4 && types.length && rnd(it.s.seed, 'street') < 0.1) {
      const n = `${it.street}${types[Math.floor(rnd(it.s.seed, 'type') * types.length)]}`;
      if (!used.has(n) && !reserved.has(n) && !BANNED.test(n)) { used.set(n, 1); stats.streetNamed++; return n; }
    }
    // In their shuffled order, passing over (not using up) the ones whose place is elsewhere.
    const state = plainNames(trade);
    while (state.next < state.list.length && used.has(state.list[state.next])) state.next++;
    for (let i = state.next; i < state.list.length; i++) {
      const n = state.list[i];
      if (!used.has(n) && fitsHere(n, it)) { used.set(n, 1); stats.plain++; return n; }
    }
    return null;
  };
  const independent = (it, trade) => {
    const text = nameFor(it, trade);
    if (!text) return false;
    it.shop = { text, look: tradeLook(trade), plain: !LOCAL_NAMES[trade]?.includes(text) };
    return true;
  };

  // ----- 1. the user's shops -----
  for (const f of FIXED_SHOPS) {
    const [fx, fy] = locate(f.at);
    const d = (it) => Math.hypot(it.x - fx, it.y - fy);
    // Only where the player can get to (the compact map's edge runs along the moat).
    const reach = (it) => !ctx.playable || ctx.playable(it.x + it.s.nx * 2, it.y + it.s.ny * 2);
    const near = (list, r) => list.filter((it) => free(it) && reach(it) && d(it) < r * Math.max(scale, 0.5)).sort((a, b) => d(a) - d(b))[0];
    // Its street's shopfront nearest the place; where the street has none close by (人民桥's end of
    // 人民路 is all moat bank and roads), the nearest shopfront on it, or any nearby.
    const it = near(byStreet.get(f.street) ?? [], 220) ?? near(byStreet.get(f.street) ?? [], 700) ?? near(info, 80);
    if (!it) { console.warn(`[shops] no shopfront for ${f.n} on ${f.street}`); continue; }
    const look = lookFor(`fixed:${f.n}`, () => lookOf({ ...trades.get(f.trade).generic, ...f.look, trade: f.trade }, { fixed: 1 }));
    it.shop = { text: f.n, look, fixed: true };
    used.set(f.n, 1);
    stats.fixed++;
  }

  // ----- 2. real shops -----
  const oldLeft = new Map(Object.entries(OLD_BRANDS).map(([b, [n, , streets]]) => [b, streets.slice(0, n)]));
  const matchChain = (name) => {
    if (NOT_CHAINS.test(name)) return null;
    const real = ALIASES[name] ?? name;
    if (chainByReal.has(real)) return chainByReal.get(real);
    let best = null;
    for (const r of chainByReal.keys()) if ((real.startsWith(r) || real.toLowerCase().startsWith(r.toLowerCase())) && (!best || r.length > best.length)) best = r;
    return best ? chainByReal.get(best) : null;
  };
  const realIndies = [];
  for (const it of info) {
    const real = it.s.real;
    if (!real || !free(it)) continue;
    const d = matchChain(real.name);
    if (d) {
      placeChain(it, d);
      stats.real++;
      // A real 老字号 stands for the one on its street in OLD_BRANDS, else for one of the '*'.
      const left = oldLeft.get(d.real);
      if (left?.length) {
        const k = left.indexOf(it.street) >= 0 ? left.indexOf(it.street) : left.indexOf('*');
        left.splice(k >= 0 ? k : 0, 1);
      }
      continue;
    }
    if (KEEP[real.name]) {
      it.shop = { text: real.name, look: tradeLook(KEEP[real.name]) };
      stats.kept++;
      continue;
    }
    const t = real.t ?? {};
    const trade = REAL_TRADES.find(([re]) => re.test(real.name))?.[1] ?? TAG_TRADES.amenity[t.amenity] ?? TAG_TRADES.tourism[t.tourism] ?? TAG_TRADES.shop[t.shop];
    if (trade && TYPES[trade]) { it.realTrade = trade; realIndies.push(it); }
  }

  // ----- 3. the 老字号 OSM lacks, on their streets -----
  const anyLocal = info.filter((it) => it.zone.area === '老城生活街');
  for (const [brand, streets] of oldLeft) {
    const d = chainByReal.get(brand);
    if (!d) continue;
    streets.forEach((st, i) => {
      const pool = (st !== '*' && byStreet.get(st)?.some(free) ? byStreet.get(st) : anyLocal).filter((it) => free(it) && !it.realTrade && !it.s.late && chainFitsOld(it, d));
      if (!pool.length) return;
      const it = pool[Math.floor(rnd(hashText(brand), i) * pool.length)];
      placeChain(it, d);
      stats.old++;
    });
  }
  function chainFitsOld(it, d) {
    const p = placed.get(d.real);
    if (!p) return true;
    for (const [x, y] of p.grid.near(it.x, it.y, 250 * scale)) if (Math.hypot(x - it.x, y - it.y) < 250 * scale) return false;
    return true;
  }

  // ----- 4. everything else, by area, the named areas first -----
  const rest = info.filter((it) => free(it));
  const rank = (it) => (it.named ? RANK[it.zone.area] ?? 2 : it.zone.area === '大马路' ? 3 : 4);
  // (A slot marked late, on a part the 现实表's clearing kept (丁2 ①, build-mini d2cut), last: the names come off one pool
  // per trade in this order, and the new slots taken in among the rest had renamed about 3500 shops all over town.)
  rest.sort((a, b) => (a.s.late ?? 0) - (b.s.late ?? 0) || rank(a) - rank(b) || hash01(a.s.seed) - hash01(b.s.seed));
  for (const it of rest) {
    const seed = it.s.seed;
    if (it.realTrade) {
      if (independent(it, it.realTrade)) continue;
    }
    // Some shops on the ordinary streets have no sign; every one in the named areas has.
    if (!it.named && !it.s.real && hash01(seed) < UNSIGNED) { stats.unsigned++; continue; }
    const z = it.zone;
    for (let attempt = 0; attempt < 4 && !it.shop; attempt++) {
      const pick = weighted(z.picks, (p) => p.n, rnd(seed, `mix${attempt}`));
      const chance = pick.chance ?? z.share;
      if (rnd(seed, `chain${attempt}`) < chance) {
        const options = pick.trades.flatMap((t) => trades.get(t).chains).filter((d) => tier(d) !== 'E' && chainFits(it, d));
        if (options.length) {
          placeChain(it, weighted(options, (d) => TIER_WEIGHT[tier(d)], rnd(seed, `brand${attempt}`)));
          stats.chains++;
          break;
        }
        if (pick.chance === 1) continue;
      }
      const options = pick.trades.filter((t) => TYPES[t]);
      if (!options.length) continue;
      const trade = weighted(options, (t) => Math.max(1, (LOCAL_NAMES[t] ?? []).length), rnd(seed, `trade${attempt}`));
      independent(it, trade);
    }
  }

  // ----- 5. the user's funny names up to MAX_REPEAT each -----
  // A trade with few shops (彩票, 卫浴) runs out of slots before its funny name has its copies:
  // they take over plain-named shops on the ordinary streets, well apart.
  const tradeOfName = new Map(Object.entries(LOCAL_NAMES).flatMap(([t, ns]) => ns.map((n) => [n, t])));
  const plainSlots = info.filter((it) => it.shop?.plain && !it.named && !it.realTrade).sort((a, b) => (a.s.late ?? 0) - (b.s.late ?? 0) || hash01(a.s.seed * 7 + 3) - hash01(b.s.seed * 7 + 3));
  for (const n of REPEATABLE) {
    const trade = tradeOfName.get(n);
    if (!trade || !used.has(n)) continue;
    for (const it of plainSlots) {
      if (used.get(n) >= MAX_REPEAT) break;
      if (!it.shop.plain || repeatAt.get(n).some(([x, y]) => Math.hypot(x - it.x, y - it.y) < REPEAT_APART * scale)) continue;
      it.shop = { text: n, look: tradeLook(trade) };
      used.set(n, used.get(n) + 1);
      repeatAt.get(n).push([it.x, it.y]);
      stats.repeats++;
    }
  }

  // ----- 6. one shop round each corner (ISSUES B130) -----
  // streetscape marks a house's last slot on one wall and its first on the next wall round an outward corner
  // (s.roundCorner): one shop with its door on both streets, so both faces carry the same sign. The pair keeps the
  // weightier of the two: the user's, then a real shop, then a chain, then a hand-written name, then any.
  const itOf = new Map(info.map((it) => [it.s, it]));
  const parent = new Map();
  const root = (it) => { while (parent.get(it) !== it) it = parent.get(it); return it; };
  for (const it of info) parent.set(it, it);
  for (const it of info) {
    const next = it.s.roundCorner && itOf.get(it.s.roundCorner);
    if (next) parent.set(root(next), root(it));
  }
  const groups = new Map();
  for (const it of info) {
    const r = root(it);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(it);
  }
  const weight = (it) => {
    const sh = it.shop;
    if (!sh) return 0;
    if (sh.fixed) return 6;
    if (it.s.real && sh.chain) return 5;
    if (it.s.real || it.realTrade) return 4;
    if (sh.chain) return 3;
    return sh.plain ? 1 : 2;
  };
  stats.corners = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // (Two of the user's own shops on the one corner: both stay, as placed.)
    if (group.filter((it) => it.shop?.fixed).length > 1) { console.warn(`[shops] two fixed shops round one corner at ${Math.round(group[0].x)},${Math.round(group[0].y)}`); continue; }
    const best = group.reduce((a, b) => (weight(b) > weight(a) ? b : a));
    for (const it of group) it.shop = best.shop;
    stats.corners++;
  }

  const bySlot = new Map(info.map((it) => [it.s, it.shop]));
  return { looks, shopFor: (s) => bySlot.get(s) ?? null, stats: { ...stats, brands: placed.size } };
}
