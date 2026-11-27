// Builds docs/shopfront-standard.html, the illustrated 店面规范, from
// scripts/lib/shopfronts.mjs. Each shopfront is drawn in the page as an SVG
// elevation of one 6.5 m shop bay (the streetscape's SLOT_LENGTH).
//
//   node scripts/build-shopfront-doc.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { faceOf } from './lib/chainFaces.mjs';
import { CATEGORIES, GROUPS, EXCLUDED, REMOVED, RENAMED, SOFTENED, NAME_PARTS, FIXED_SHOPS, ZONES, TIERS, OLD_BRANDS, BANNED, allShopfronts } from './lib/shopfronts.mjs';
import { LOCAL_NAMES, TYPES, SUZHOU_FOOD, DIALECT_MARKS, REPEATABLE, MAX_REPEAT, USER_NAMES, DIALECT, NOT_SUZHOU, PLACES } from './lib/shopNames.mjs';

const OUT = new URL('../docs/shopfront-standard.html', import.meta.url);
const ART = new URL('../docs/art-style.html', import.meta.url);

const KIND = {
  restaurant: '酒楼饭馆', hotpot: '火锅店', bbq: '烧烤小吃', noodle: '面馆小吃', fastfood: '快餐店', snacks: '零食店', deli: '卤味熟食',
  bar: '酒吧', cafe: '咖啡馆', teadrink: '奶茶店', bakery: '糕点面包', wine: '烟酒店', teahouse: '茶馆', convenience: '便利超市',
  market: '菜场水果', teashop: '茶叶店', clothing: '服装店', books: '书店', optician: '眼镜店', pharmacy: '药店', florist: '花店',
  pet: '宠物店', adult: '成人用品', hardware: '五金维修', classroom: '教室', shoes: '鞋店', electronics: '数码店', silk: '丝绸刺绣',
  jewelry: '金店', fans: '扇庄', art: '书画古玩', salon: '理发店', nails: '美甲店', massage: '按摩足浴', laundry: '洗衣店',
  parcel: '快递驿站', photo: '照相馆', office: '办公门店', lottery: '彩票站', fortune: '算命馆', clinic: '诊所', bank: '银行',
  hotel: '酒店前台', ktv: 'KTV', netcafe: '网吧', mahjong: '棋牌室', gym: '健身房',
};
const DOOR = { glass: '落地玻璃门', fold: '折叠门', shutter: '卷帘门 (白天拉起)', lattice: '木格门', window: '点单窗口', open: '敞开门面加柜台', stairs: '窄门洞上楼梯 (店在楼上)' };
const PROP = {
  lanterns: '红灯笼', stools: '塑料凳', tables: '外摆桌', grill: '炭烤炉', steamer: '蒸笼', fridge: '饮料冰柜', menu: '菜单水牌', plants: '绿植',
  lightbox: '立式灯箱', crates: '货箱摆摊', tank: '海鲜水箱', pole: '三色灯柱', cross: '绿十字灯箱', bikes: '门口停车', neon: '霓虹',
  umbrella: '遮阳伞外摆', atm: '取款机', mannequin: '橱窗模特', balloons: '气球拱门', flag: '布幌子', shelves: '货架', posters: '玻璃上贴海报',
};
const FONT = { hei: '黑体', song: '宋体', kai: '楷体', brush: '毛笔字', round: '圆体', latin: '英文无衬线', serif: '衬线体' };

// A few example names for the independents' patterns, the same every build.
function examples(tpl, seed) {
  const pick = (list, k) => list[(seed * 7 + k * 13) % list.length];
  return tpl.slice(0, 4).map((t, i) => t.replace('{姓}', pick(NAME_PARTS.姓, i)).replace('{地}', pick(NAME_PARTS.地, i + 3)).replace('{字}', pick(NAME_PARTS.字, i + 5)));
}

const all = allShopfronts();

// The name pool's rules: 店名 + 店类型, each name once, not already a shop, a chain
// or a pattern's output, nothing banned, no brackets, no Shanghainese, and no
// dialect for eating places other than Suzhou's own food (the user's names excepted).
const typeOf = (trade, n) => (TYPES[trade] ?? []).filter((t) => n.endsWith(t) && [...n].length - [...t].length >= 2).sort((a, b) => b.length - a.length)[0];
{
  const trades = new Set(CATEGORIES.flatMap((c) => c.subs.map((s) => s.name)));
  const foodCats = new Set(GROUPS.find(([g]) => g === '餐饮')[1]);
  const foodTrades = new Set(CATEGORIES.filter((c) => foodCats.has(c.name)).flatMap((c) => c.subs.map((s) => s.name)));
  const given = new Set([...USER_NAMES, ...FIXED_SHOPS.map((f) => f.n)]);
  const taken = new Set(all.map((d) => d.n));
  for (const d of all) for (const t of d.tpl ?? []) for (const a of NAME_PARTS.姓) for (const b of NAME_PARTS.地) for (const c of NAME_PARTS.字) taken.add(t.replace('{姓}', a).replace('{地}', b).replace('{字}', c));
  const seen = new Set(), errors = [];
  for (const [trade, names] of Object.entries(LOCAL_NAMES)) {
    if (!trades.has(trade)) errors.push(`no trade ${trade}`);
    for (const n of names) {
      if (seen.has(n)) errors.push(`${n} twice`);
      if (taken.has(n)) errors.push(`${n} is already a shop name`);
      if (BANNED.test(n) || /[()（）]/.test(n) || NOT_SUZHOU.some((w) => n.includes(w))) errors.push(`${n} breaks the naming rules`);
      if (!typeOf(trade, n)) errors.push(`${n} does not end with a shop type of ${trade}`);
      if (foodTrades.has(trade) && !SUZHOU_FOOD.includes(trade) && !given.has(n) && DIALECT_MARKS.test(n)) errors.push(`${n}: dialect outside Suzhou food`);
      seen.add(n);
    }
  }
  for (const n of REPEATABLE) if (!seen.has(n)) errors.push(`repeatable ${n} missing from the pool`);
  for (const f of FIXED_SHOPS) if (!seen.has(f.n) || !trades.has(f.trade)) errors.push(`fixed shop ${f.n} missing from the pool or its trade`);
  if (errors.length) throw new Error(`[shopfronts] name pool: ${errors.join('; ')}`);
}
const tierOf = new Map(TIERS.flatMap((t) => t.brands.map((b) => [b, t])));
const TIER_C = TIERS.find((t) => t.key === 'C');
const data = all.map((d, i) => {
  const out = { ...d, ex: d.tpl ? examples(d.tpl, i) : undefined };
  if (!d.chain) out.names = (LOCAL_NAMES[d.trade] ?? []).length;
  else if (OLD_BRANDS[d.real]) Object.assign(out, { tierKey: 'E', tier: `老字号 · 古城 ${OLD_BRANDS[d.real][0]} 家` });
  else { const t = tierOf.get(d.real) ?? TIER_C; Object.assign(out, { tierKey: t.key, tier: t.name }); }
  return out;
});
// The user's placed shops, drawn with their trade's shopfront.
const fixed = FIXED_SHOPS.map((f) => ({ ...data.find((d) => !d.chain && d.trade === f.trade), ...f.look, n: f.n, ex: undefined, names: undefined, fixed: true, fresh: !!f.fresh, own: !!f.look, where: f.where }));
const count = (f) => data.filter(f).length;
const nNames = Object.values(LOCAL_NAMES).reduce((s, l) => s + l.length, 0);
const fixedNames = new Set(FIXED_SHOPS.map((f) => f.n));
const parodyOf = new Map(data.filter((d) => d.chain).map((d) => [d.real, d.n]));
const subs = CATEGORIES.reduce((s, c) => s + c.subs.length, 0);

// ---------- the page's renderer (runs in the browser) ----------

function renderAll(DATA, LABEL) {
  const W = 300, H = 214, GY = 196;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const CJK = /[⺀-鿿＀-￯]/;
  const units = (s) => { let u = 0; for (const ch of s) u += CJK.test(ch) ? 1 : ch === ' ' ? 0.3 : /[A-Z0-9%&@°]/.test(ch) ? 0.68 : 0.56; return u; };
  const shade = (hex, k) => {
    if (!hex || hex[0] !== '#') return hex;
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)));
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('');
  };
  const R = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`;
  let uid = 0;

  function text(str, x, y, size, cls, fill, maxW, extra = '') {
    const est = units(str) * size;
    let fit = '';
    if (est > maxW) fit = ` textLength="${maxW.toFixed(1)}" lengthAdjust="spacingAndGlyphs"`;
    else if (/^[⺀-鿿]+$/.test(str) && str.length > 1 && str.length <= 6 && est < maxW * 0.6) fit = ` textLength="${Math.min(maxW * 0.8, est * 1.5).toFixed(1)}" lengthAdjust="spacing"`;
    return `<text x="${x}" y="${y}" font-size="${size.toFixed(1)}" class="${cls}" fill="${fill}" text-anchor="middle" dominant-baseline="central"${fit}${extra}>${esc(str)}</text>`;
  }

  function logo(l, cx, cy, s, boardFill) {
    const [shape, fill, ink, glyph] = l;
    const edge = fill === boardFill ? ` stroke="${ink}" stroke-width="1.3"` : '';
    let g = '';
    switch (shape) {
      case 'ring': g = `<circle cx="${cx}" cy="${cy}" r="${s}" fill="${fill}"${edge}/><circle cx="${cx}" cy="${cy}" r="${s - 3}" fill="none" stroke="${ink}" stroke-width="1.2"/>`; break;
      case 'square': g = R(cx - s, cy - s, 2 * s, 2 * s, fill, ` rx="2"${edge}`); break;
      case 'round': g = R(cx - s * 1.15, cy - s * 0.9, 2.3 * s, 1.8 * s, fill, ` rx="${s * 0.8}"${edge}`); break;
      case 'diamond': g = `<polygon points="${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}" fill="${fill}"${edge}/>`; break;
      case 'shield': g = `<path d="M${cx - s},${cy - s} h${2 * s} v${s * 0.9} q0,${s * 0.75} -${s},${s * 1.1} q-${s},-${s * 0.35} -${s},-${s * 1.1} z" fill="${fill}"${edge}/>`; break;
      case 'pill': g = R(cx - s * 1.35, cy - s * 0.75, 2.7 * s, 1.5 * s, fill, ` rx="${s * 0.75}"${edge}`); break;
      case 'cross': g = R(cx - s, cy - s, 2 * s, 2 * s, fill, ` rx="3"${edge}`) + R(cx - s * 0.25, cy - s * 0.72, s * 0.5, s * 1.44, ink) + R(cx - s * 0.72, cy - s * 0.25, s * 1.44, s * 0.5, ink); break;
      case 'clam': {
        // An open clam hinged on the left, a pearl inside.
        const hx = cx - s, hy = cy + s * 0.15, rx = cx + s, ry = cy + s * 0.15, tx = cx + s * 0.7, ty = cy - s * 0.85;
        const shell = (d) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="1.2" stroke-linejoin="round"/>`;
        g = shell(`M${hx},${hy} Q${cx},${cy + s * 1.3} ${rx},${ry} Q${cx},${cy + s * 0.02} ${hx},${hy} Z`);
        g += shell(`M${hx},${hy} Q${cx - s * 0.5},${cy - s * 1.05} ${tx},${ty} Q${cx + s * 0.25},${cy + s * 0.05} ${hx},${hy} Z`);
        // Ribs fan out from the hinge to just short of each shell's rim.
        const q = (t, a, b, c) => (1 - t) * (1 - t) * a + 2 * t * (1 - t) * b + t * t * c;
        const rib = (t, cxq, cyq, ex, ey) => {
          const px = q(t, hx, cxq, ex), py = q(t, hy, cyq, ey);
          return `<line x1="${hx}" y1="${hy}" x2="${hx + (px - hx) * 0.88}" y2="${hy + (py - hy) * 0.88}" stroke="${ink}" stroke-width=".8" opacity=".7"/>`;
        };
        for (const t of [0.35, 0.55, 0.75]) g += rib(t, cx, cy + s * 1.3, rx, ry) + rib(t, cx - s * 0.5, cy - s * 1.05, tx, ty);
        g += `<circle cx="${cx + s * 0.12}" cy="${cy + s * 0.02}" r="${s * 0.22}" fill="#ffffff" stroke="${ink}" stroke-width=".8"/>`;
        return g;
      }
      default: g = `<circle cx="${cx}" cy="${cy}" r="${s}" fill="${fill}"${edge}/>`;
    }
    if (glyph) {
      const n = [...glyph].length, cjk = CJK.test(glyph);
      const size = s * (n === 1 ? (cjk ? 1.15 : 1.3) : n === 2 ? (cjk ? 0.78 : 0.95) : 0.62);
      g += `<text x="${cx}" y="${cy + (shape === 'shield' ? -s * 0.1 : 0)}" font-size="${size.toFixed(1)}" class="f-hei" font-weight="700" fill="${ink}" text-anchor="middle" dominant-baseline="central">${esc(glyph)}</text>`;
    }
    return g;
  }

  function board(d, x, y, w, h, id) {
    const out = [];
    let fill = d.bg;
    if (d.bg === 'lacquer') fill = '#1a1511';
    if (d.bg === 'wood') fill = `url(#wood${id})`;
    if (d.bg !== 'none') {
      out.push(R(x, y, w, h, fill));
      if (d.bg === 'wood') for (let i = 1; i < 6; i++) out.push(`<path d="M${x},${y + (h / 6) * i} q${w / 3},-3 ${w / 2},1 t${w / 2},-1" stroke="rgba(80,45,15,.2)" fill="none"/>`);
      if (d.bg === 'lacquer' || d.bg === 'wood') out.push(R(x + 3, y + 3, w - 6, h - 6, 'none', ` stroke="${d.bg === 'wood' ? '#6b4424' : '#b8923e'}" stroke-width="1.6"`));
      else out.push(R(x, y, w, h, 'none', ' stroke="rgba(0,0,0,.18)"'));
    }
    const ink = d.ink === 'gold' ? `url(#gold${id})` : d.ink;
    const ink2 = d.ink2 || (d.ink === 'gold' ? `url(#gold${id})` : d.ink);
    const cls = 'f-' + (d.font || 'hei');
    const flat = d.bg === 'lacquer' ? '#1a1511' : d.bg;
    const cx = x + w / 2, cy = y + h / 2;
    if (d.lay === 'logo' && d.logo) { out.push(logo(d.logo, cx, cy, h * 0.36, flat)); return out.join(''); }
    if (d.lay === 'dance') {
      // 精气旺座舞厅 (ISSUES B121, the game's signPaint.ts): a sunk panel, gold letters edged dark red, 舞 a big red brush stroke.
      out.push(R(x + h * 0.09, y + h * 0.09, w - h * 0.18, h - h * 0.18, '#c4a463'));
      const chars = [...d.n], step = (w - 16) / chars.length;
      chars.forEach((c, i) => {
        const big = c === '舞';
        out.push(text(c, x + 8 + step * (i + 0.5), cy, big ? h * 0.9 : h * 0.58, big ? 'f-brush' : cls, big ? '#d8161d' : '#f4cf2c', step * 1.3,
          big ? ' stroke="#5a0a06" stroke-width=".8" font-weight="700"' : ' stroke="#8c1d12" stroke-width="1.6" paint-order="stroke" font-weight="900"'));
      });
      return out.join('');
    }
    if (d.lay === 'circles') {
      const chars = [...d.n], r = h * 0.34, step = Math.min(r * 2.5, (w - 16) / chars.length), x0 = cx - (step * (chars.length - 1)) / 2;
      chars.forEach((c, i) => out.push(`<circle cx="${x0 + i * step}" cy="${cy}" r="${r}" fill="#f4f1ea"/>` + text(c, x0 + i * step, cy, r * 1.15, cls, ink, r * 2)));
      return out.join('');
    }
    let left = x + 10, right = x + w - 10;
    if (d.logo && d.lay !== 'center') {
      const s = h * (d.logo[0] === 'clam' ? 0.44 : 0.34);
      out.push(logo(d.logo, left + s + (d.logo[0] === 'round' || d.logo[0] === 'pill' ? s * 0.35 : 0), cy, s, flat));
      left += s * 2 + (d.logo[0] === 'round' || d.logo[0] === 'pill' ? s * 0.7 : 0) + 8;
    }
    const tx = (left + right) / 2, tw = right - left;
    if (d.lay === 'latin' && d.en) {
      out.push(text(d.en, tx, y + h * 0.4, h * 0.44, 'f-' + (d.font === 'serif' ? 'serif' : 'latin'), ink, tw, ' font-weight="700"'));
      out.push(text(d.n, tx, y + h * 0.8, h * 0.2, 'f-hei', ink2, tw));
      return out.join('');
    }
    if (d.lay === 'center' && d.logo) {
      const chars = [...d.n], half = Math.ceil(chars.length / 2), s = h * 0.34, size = h * 0.5;
      out.push(logo(d.logo, cx, cy, s, flat));
      out.push(text(chars.slice(0, half).join(''), cx - s - 8 - size * half * 0.75, cy, size, cls, ink, (w / 2) - s - 20, ' font-weight="700"'));
      out.push(text(chars.slice(half).join(''), cx + s + 8 + size * (chars.length - half) * 0.75, cy, size, cls, ink, (w / 2) - s - 20, ' font-weight="700"'));
      return out.join('');
    }
    const second = d.sub || d.en;
    if (second) {
      out.push(text(d.n, tx, y + h * 0.4, h * 0.42, cls, ink, tw, ' font-weight="700"'));
      out.push(text(second, tx, y + h * 0.8, h * 0.19, d.sub ? 'f-hei' : 'f-latin', ink2, tw * 0.9, ' font-weight="600"'));
    } else out.push(text(d.n, tx, cy, h * 0.54, cls, ink, tw, ' font-weight="700"'));
    return out.join('');
  }

  function interior(x, y, w, h, id) {
    let s = R(x, y, w, h, `url(#room${id})`);
    // shelves and a counter in silhouette
    s += R(x + 6, y + h * 0.28, w * 0.3, 3, 'rgba(90,60,30,.35)') + R(x + w * 0.62, y + h * 0.28, w * 0.32, 3, 'rgba(90,60,30,.35)');
    s += R(x + w * 0.3, y + h * 0.62, w * 0.4, h * 0.38, 'rgba(120,85,50,.28)');
    for (let i = 0; i < 5; i++) s += `<circle cx="${x + 18 + i * 9}" cy="${y + h * 0.28 - 4}" r="3" fill="rgba(160,60,40,.35)"/>`;
    return s;
  }

  function door(d, x, y, w, h, frame, id) {
    const s = [];
    const glass = (gx, gy, gw, gh) => R(gx, gy, gw, gh, `url(#glass${id})`, ' opacity=".55"');
    switch (d.door) {
      case 'fold': {
        s.push(interior(x, y, w, h, id));
        const n = 8, pw = w / n;
        for (let i = 0; i < n; i++) {
          const px = x + i * pw;
          s.push(R(px + 1, y, pw - 2, h, 'none', ` stroke="${frame}" stroke-width="3"`), glass(px + 3, y + 3, pw - 6, h * 0.62));
          s.push(R(px + 2, y + h * 0.66, pw - 4, h * 0.34 - 2, frame));
        }
        break;
      }
      case 'shutter': {
        s.push(R(x, y, w, h, '#efe6d6'));
        const colors = ['#c0392b', '#2e86c1', '#f1c40f', '#27ae60', '#8e44ad', '#e67e22'];
        for (let r = 0; r < 3; r++) {
          s.push(R(x + 4, y + 20 + r * 26, w - 8, 3, '#8a7a66'));
          for (let i = 0; i < 22; i++) s.push(R(x + 8 + i * 11.6, y + 8 + r * 26, 8, 12, colors[(i * 7 + r * 3) % colors.length], ' opacity=".8"'));
        }
        s.push(R(x - 2, y, w + 4, 10, '#9aa0a6'));
        for (let i = 0; i < 4; i++) s.push(R(x - 2, y + 2 + i * 2.2, w + 4, 0.8, '#7d838a'));
        s.push(R(x, y + 10, 3, h - 10, '#8d9399'), R(x + w - 3, y + 10, 3, h - 10, '#8d9399'));
        break;
      }
      case 'lattice': {
        s.push(interior(x, y, w, h, id));
        const n = 6, pw = w / n;
        for (let i = 0; i < n; i++) {
          if (i === 2 || i === 3) continue;
          const px = x + i * pw;
          s.push(R(px + 1, y, pw - 2, h, '#5a3520'), R(px + 4, y + 4, pw - 8, h * 0.6, '#d9c7a4'));
          for (let k = 1; k < 5; k++) s.push(R(px + 4 + ((pw - 8) / 5) * k, y + 4, 1.4, h * 0.6, '#5a3520'));
          for (let k = 1; k < 8; k++) s.push(R(px + 4, y + 4 + (h * 0.6 / 8) * k, pw - 8, 1.4, '#5a3520'));
          s.push(R(px + 4, y + h * 0.68, pw - 8, h * 0.3 - 4, '#4a2a18'));
        }
        s.push(R(x + 2 * pw - 2, y, 3, h, '#3a2010'), R(x + 4 * pw - 1, y, 3, h, '#3a2010'));
        break;
      }
      case 'window': {
        const wall = d.wall && d.wall[0] === '#' ? shade(d.wall, -0.12) : '#cfc9bf';
        s.push(R(x, y, w, h, wall));
        const wx = x + w * 0.18, ww = w * 0.52, wy = y + h * 0.3, wh = h * 0.36;
        s.push(interior(wx, wy, ww, wh, id), glass(wx, wy, ww * 0.5, wh));
        s.push(R(wx - 4, wy + wh, ww + 8, 6, frame));
        for (let i = 0; i < 3; i++) s.push(R(wx + i * (ww / 3) + 2, y + 6, ww / 3 - 4, h * 0.18, '#fbfaf5', ' stroke="#bbb"'), R(wx + i * (ww / 3) + 6, y + 9, ww / 3 - 12, h * 0.1, ['#e8a33d', '#c0392b', '#7fb069'][i], ' opacity=".7"'));
        const dx = x + w * 0.78, dw = w * 0.18;
        s.push(interior(dx, y + 8, dw, h - 8, id), glass(dx, y + 8, dw, h - 8), R(dx, y + 8, dw, h - 8, 'none', ` stroke="${frame}" stroke-width="3"`));
        break;
      }
      case 'stairs': {
        // Upstairs venue: a plain wall, a narrow doorway with steps going up, posters either side.
        s.push(R(x, y, w, h, d.wall && d.wall[0] === '#' ? shade(d.wall, -0.05) : '#d9d4cb'));
        const dx = x + w * 0.38, dw = w * 0.24;
        s.push(R(dx, y + 8, dw, h - 8, '#1d1717'));
        for (let i = 0; i < 8; i++) { const inset = i * 2.2; s.push(R(dx + 4 + inset, y + h - 6 - i * 9, dw - 8 - 2 * inset, 2.2, '#6a5656')); }
        s.push(R(dx - 4, y + 3, dw + 8, 6, frame));
        for (let i = 0; i < 9; i++) s.push(`<circle cx="${dx - 2 + i * ((dw + 4) / 8)}" cy="${y + 6}" r="1.6" fill="${['#ff5a8a', '#ffd84a', '#5ad1ff'][i % 3]}"/>`);
        for (const px of [x + w * 0.07, x + w * 0.73]) s.push(R(px, y + h * 0.22, w * 0.2, h * 0.46, '#fde7ef', ' stroke="#c2185b" stroke-width="1.5"'), R(px + 6, y + h * 0.3, w * 0.2 - 12, h * 0.08, '#c2185b', ' opacity=".7"'), R(px + 6, y + h * 0.44, w * 0.2 - 12, h * 0.16, '#f2a8c4', ' opacity=".7"'));
        break;
      }
      case 'open': {
        s.push(interior(x, y, w, h, id));
        const cy = y + h * 0.62;
        s.push(R(x + 6, cy, w - 12, h - (cy - y), d.bg && d.bg[0] === '#' ? shade(d.bg, -0.15) : '#7a5236'));
        s.push(R(x + 6, cy - 4, w - 12, 5, '#d9d4cb'));
        for (let i = 0; i < 16; i++) s.push(`<ellipse cx="${x + 16 + i * 15.5}" cy="${cy - 8}" rx="6" ry="4" fill="${['#f2d16b', '#e8e2d2', '#c0392b', '#7fb069'][i % 4]}"/>`);
        break;
      }
      default: {
        s.push(interior(x, y, w, h, id), glass(x, y, w, h));
        const q = w / 4;
        for (const k of [1, 2, 3]) s.push(R(x + q * k - 1.5, y, 3, h, frame));
        s.push(R(x, y + 16, w, 3, frame), R(x, y + h - 6, w, 6, frame));
        s.push(R(x + q * 2 - 9, y + h * 0.5, 2.5, 18, '#d8d8d8'), R(x + q * 2 + 6.5, y + h * 0.5, 2.5, 18, '#d8d8d8'));
      }
    }
    s.push(R(x, y, w, h, 'none', ` stroke="${frame}" stroke-width="3"`));
    return s.join('');
  }

  function lantern(x, y) {
    return `<line x1="${x}" y1="${y - 8}" x2="${x}" y2="${y - 2}" stroke="#333"/>` + R(x - 4, y - 2, 8, 2.5, '#c9a227') + `<ellipse cx="${x}" cy="${y + 8}" rx="7.5" ry="9" fill="#d12a1e"/>` +
      `<path d="M${x - 4},${y + 1} q4,7 0,14 M${x + 4},${y + 1} q-4,7 0,14" stroke="rgba(0,0,0,.18)" fill="none"/>` + R(x - 4, y + 16, 8, 2.5, '#c9a227') + `<line x1="${x}" y1="${y + 18}" x2="${x}" y2="${y + 25}" stroke="#d6a72b" stroke-width="2"/>`;
  }

  function props(d, oy, id) {
    const p = new Set(d.props || []);
    const s = [];
    const slots = { left: [26, 64], right: [272, 236] };
    const take = (side) => slots[side].shift() ?? slots[side === 'left' ? 'right' : 'left'].shift() ?? 150;
    if (p.has('crates')) for (let i = 0; i < 6; i++) {
      const cx = 30 + i * 42;
      s.push(R(cx - 18, GY - 18, 36, 18, '#b0784a'), R(cx - 18, GY - 18, 36, 3, '#8a5a34'));
      for (let k = 0; k < 4; k++) s.push(`<circle cx="${cx - 12 + k * 8}" cy="${GY - 22}" r="4.2" fill="${['#e74c3c', '#f39c12', '#f1c40f', '#27ae60', '#e67e22', '#8e44ad'][(i + k) % 6]}"/>`);
    }
    if (p.has('bikes')) for (const bx of [70, 150, 230]) s.push(`<circle cx="${bx - 18}" cy="${GY - 9}" r="8" fill="none" stroke="#222" stroke-width="3"/><circle cx="${bx + 18}" cy="${GY - 9}" r="8" fill="none" stroke="#222" stroke-width="3"/>` + `<path d="M${bx - 18},${GY - 9} L${bx - 6},${GY - 22} L${bx + 12},${GY - 22} L${bx + 18},${GY - 9}" fill="#e8e8e8" stroke="#555"/>` + R(bx - 10, GY - 30, 14, 5, '#333', ' rx="2"') + `<line x1="${bx + 10}" y1="${GY - 22}" x2="${bx + 14}" y2="${GY - 36}" stroke="#333" stroke-width="2"/>`);
    if (p.has('fridge')) { const x = take('left'); s.push(R(x - 13, GY - 54, 26, 54, '#f4f4f4', ' stroke="#bbb"'), R(x - 10, GY - 50, 20, 40, '#bfe3f2'), ...[0, 1, 2, 3].map((k) => R(x - 8, GY - 46 + k * 10, 16, 6, ['#c0392b', '#f39c12', '#2e86c1', '#27ae60'][k], ' opacity=".8"')), R(x - 13, GY - 60, 26, 7, '#d7141f')); }
    if (p.has('steamer')) { const x = take('left'); s.push(R(x - 16, GY - 22, 32, 22, '#7d6b55')); for (let k = 0; k < 4; k++) s.push(R(x - 14, GY - 34 - k * 9, 28, 9, '#d9b77a', ' stroke="#9a7a45"')); s.push(`<path d="M${x - 6},${GY - 72} q-5,-8 0,-14 M${x + 4},${GY - 72} q5,-8 0,-14" stroke="rgba(255,255,255,.85)" stroke-width="3" fill="none"/>`); }
    if (p.has('tank')) { const x = take('left'); s.push(R(x - 18, GY - 40, 36, 40, '#5aa9d6', ' opacity=".75" stroke="#2c6e91"'), `<ellipse cx="${x - 5}" cy="${GY - 18}" rx="7" ry="3" fill="#d35400"/><ellipse cx="${x + 7}" cy="${GY - 28}" rx="6" ry="3" fill="#c0392b"/>`); }
    if (p.has('umbrella')) { const x = take('left'); s.push(`<line x1="${x}" y1="${GY - 66}" x2="${x}" y2="${GY}" stroke="#555" stroke-width="2"/><path d="M${x - 26},${GY - 60} q26,-20 52,0 z" fill="#efe6d2" stroke="#b5a68a"/>`, R(x - 12, GY - 22, 24, 3, '#6b4f3a'), R(x - 2, GY - 22, 4, 22, '#6b4f3a')); }
    if (p.has('stools')) { const x = take('left'); s.push(R(x - 16, GY - 14, 32, 4, '#3a6ea5'), R(x - 14, GY - 10, 3, 10, '#3a6ea5'), R(x + 11, GY - 10, 3, 10, '#3a6ea5')); for (const [k, c] of [[-22, '#d0312d'], [20, '#d0312d']]) s.push(R(x + k - 6, GY - 10, 12, 3, c), R(x + k - 5, GY - 7, 2, 7, c), R(x + k + 3, GY - 7, 2, 7, c)); }
    if (p.has('tables')) { const x = take('right'); s.push(R(x - 16, GY - 20, 32, 4, '#c8c2b5'), R(x - 1, GY - 16, 3, 16, '#999')); }
    if (p.has('menu')) { const x = take('left'); s.push(`<polygon points="${x - 10},${GY} ${x - 6},${GY - 38} ${x + 6},${GY - 38} ${x + 10},${GY}" fill="#2b2b2b" stroke="#6b4f3a" stroke-width="2"/>`, ...[0, 1, 2, 3].map((k) => R(x - 5, GY - 32 + k * 7, 10, 1.6, '#f4f1ea'))); }
    if (p.has('grill')) { const x = take('right'); s.push(R(x - 24, GY - 26, 48, 10, '#555'), R(x - 22, GY - 16, 3, 16, '#444'), R(x + 19, GY - 16, 3, 16, '#444'), R(x - 22, GY - 28, 44, 3, '#e8632b'), `<path d="M${x - 10},${GY - 32} q-6,-10 2,-18 M${x + 8},${GY - 32} q6,-10 -2,-18" stroke="rgba(220,220,220,.8)" stroke-width="4" fill="none"/>`); }
    if (p.has('lightbox')) { const x = take('right'); const c = d.bg && d.bg[0] === '#' ? d.bg : '#d7141f'; s.push(R(x - 11, GY - 50, 22, 46, c, ' stroke="rgba(0,0,0,.25)"'), R(x - 9, GY - 4, 18, 4, '#333')); const t = [...d.n].filter((ch) => CJK.test(ch)).slice(0, 3); t.forEach((ch, k) => s.push(`<text x="${x}" y="${GY - 41 + k * 13}" font-size="10" class="f-hei" font-weight="700" fill="${d.ink === 'gold' ? '#f3d98b' : d.ink}" text-anchor="middle" dominant-baseline="central">${esc(ch)}</text>`)); }
    if (p.has('plants')) for (const x of [16, 284]) s.push(R(x - 7, GY - 14, 14, 14, '#8a5a34'), `<circle cx="${x}" cy="${GY - 22}" r="10" fill="#4f8a3a"/><circle cx="${x - 5}" cy="${GY - 28}" r="6" fill="#5f9e46"/>`);
    if (p.has('atm')) s.push(R(30, oy + 24, 34, GY - oy - 30, '#cfd4d9', ' stroke="#888"'), R(36, oy + 32, 22, 16, '#2c3e50'), R(38, oy + 54, 18, 10, '#95a5a6'));
    if (p.has('mannequin')) for (const x of [56, 244]) s.push(`<circle cx="${x}" cy="${oy + 26}" r="6" fill="#e8e2d8"/>`, `<path d="M${x - 12},${oy + 36} h24 l-4,40 h-16 z" fill="${['#c0392b', '#34495e'][x > 150 ? 1 : 0]}"/>`, R(x - 1, oy + 76, 2, GY - oy - 82, '#777'));
    if (p.has('shelves') && d.door !== 'shutter') for (let r = 0; r < 3; r++) s.push(R(24, oy + 20 + r * 24, 60, 3, '#8a7a66'), R(216, oy + 20 + r * 24, 60, 3, '#8a7a66'), ...[0, 1, 2, 3, 4].map((k) => R(28 + k * 11, oy + 9 + r * 24, 9, 11, '#c8a779')), ...[0, 1, 2, 3, 4].map((k) => R(220 + k * 11, oy + 9 + r * 24, 9, 11, '#c8a779')));
    if (p.has('posters')) for (const [x, c] of [[40, '#f1c40f'], [92, '#e74c3c'], [212, '#3498db'], [252, '#f1c40f']]) s.push(R(x, oy + 24, 30, 38, c, ' opacity=".85"'), R(x + 4, oy + 30, 22, 4, '#fff'), R(x + 4, oy + 38, 16, 3, '#fff'));
    if (p.has('balloons')) for (let i = 0; i <= 12; i++) { const a = Math.PI * (i / 12); s.push(`<circle cx="${150 - Math.cos(a) * 92}" cy="${oy + 70 - Math.sin(a) * 62}" r="6" fill="${['#e74c3c', '#f1c40f', '#3498db', '#2ecc71'][i % 4]}"/>`); }
    if (p.has('pole')) { s.push(R(9, oy + 8, 8, 46, '#fff', ' rx="3"')); for (let k = 0; k < 6; k++) s.push(`<path d="M9,${oy + 12 + k * 8} l8,-5 v3 l-8,5 z" fill="${k % 2 ? '#1f4fa0' : '#d7141f'}"/>`); }
    return s.join('');
  }

  function svgFor(d) {
    const id = ++uid;
    const trad = d.awn === 'tile';
    const wall = d.wall || '#d9d4cb';
    const frame = d.frame || shade(wall, -0.5);
    const s = [];
    s.push(`<defs><linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6df98"/><stop offset="1" stop-color="#b8892f"/></linearGradient>`
      + `<linearGradient id="wood${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d2a56c"/><stop offset="1" stop-color="#a87a45"/></linearGradient>`
      + `<linearGradient id="glass${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8f3f8"/><stop offset=".45" stop-color="#b9d3df"/><stop offset=".5" stop-color="#e3eff5"/><stop offset="1" stop-color="#a9c6d4"/></linearGradient>`
      + `<linearGradient id="room${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2d6"/><stop offset="1" stop-color="#d8b98d"/></linearGradient></defs>`);
    s.push(R(0, 0, W, GY, wall));
    // The floor above: timber lattice windows over an old shop, glass and an air conditioner elsewhere.
    if (trad) for (const x of [36, 196]) s.push(R(x, 6, 68, 26, '#5a3520'), ...[1, 2, 3, 4, 5].map((k) => R(x + k * 11.3, 6, 1.5, 26, '#c9b48e')), R(x, 18, 68, 1.5, '#c9b48e'));
    else for (const x of [34, 196]) s.push(R(x, 6, 70, 28, shade(wall, -0.25)), R(x + 3, 9, 64, 22, '#a9bccb'), R(x + 34, 9, 2, 22, shade(wall, -0.25)));
    if (!trad && d.bg !== 'lacquer') s.push(R(124, 12, 30, 18, '#ecebe6', ' stroke="#aaa"'), ...[0, 1, 2, 3].map((k) => R(127, 15 + k * 4, 24, 1.2, '#bbb')));
    if (d.blade) s.push(R(266, 2, 22, 40, d.blade, ' stroke="rgba(0,0,0,.25)"'));
    // The board: a plaque above the pent roof on an old shop, the full width elsewhere.
    const bx = trad ? 44 : 8, bw = trad ? 212 : 284, by = trad ? 38 : 40, bh = trad ? 40 : 44;
    s.push(board(d, bx, by, bw, bh, id));
    let oy = trad ? 102 : 92;
    if (d.band) {
      const bandY = by + bh;
      d.band.forEach((c, i) => s.push(R(bx, bandY + i * 3, bw, 3, c)));
      if (!trad) oy += Math.max(0, d.band.length * 3 - 4);
    }
    if (d.props && d.props.includes('neon')) s.push(R(bx - 2, by - 2, bw + 4, bh + 4, 'none', ` stroke="${d.ink === 'gold' ? '#ffd76a' : d.ink}" stroke-width="2" opacity=".75" filter="url(#glow${id})"`));
    // Pilasters, then the shopfront itself.
    s.push(R(4, oy, 14, GY - oy, shade(wall, -0.08)), R(282, oy, 14, GY - oy, shade(wall, -0.08)));
    s.push(door(d, 18, oy, 264, GY - oy, frame, id));
    if (d.props && d.props.includes('flag')) s.push(R(20, oy + 4, 14, 52, '#f2efe6', ' stroke="#b33"'), `<text x="27" y="${oy + 30}" font-size="11" class="f-kai" fill="#b3211d" text-anchor="middle" dominant-baseline="central" writing-mode="tb">${esc([...d.n][0])}</text>`);
    if (trad) {
      s.push(`<polygon points="-4,${oy} 304,${oy} 300,${oy - 20} 0,${oy - 20}" fill="#5d6166"/>`);
      for (let x = 2; x < W; x += 6) s.push(R(x, oy - 20, 1.2, 20, '#474b50'));
      s.push(R(-4, oy - 22, 308, 3, '#3e4246'), R(-4, oy - 1, 308, 2, '#2f3236'));
    } else if (Array.isArray(d.awn)) {
      const [c, st] = d.awn;
      s.push(`<polygon points="8,${oy - 2} 292,${oy - 2} 298,${oy + 16} 2,${oy + 16}" fill="${c}"/>`);
      if (st) for (let x = 8; x < 292; x += 24) s.push(`<polygon points="${x},${oy - 2} ${x + 12},${oy - 2} ${x + 12.5},${oy + 16} ${x + 0.5},${oy + 16}" fill="${st}"/>`);
      for (let x = 2; x < 298; x += 12) s.push(`<path d="M${x},${oy + 16} q6,8 12,0" fill="${c}"/>`);
    }
    if (d.props && d.props.includes('lanterns')) for (const x of [34, 112, 188, 266]) s.push(lantern(x, oy + (trad ? 2 : 6)));
    if (d.props && d.props.includes('cross')) s.push(R(262, 2, 30, 30, '#1f8a3a', ' rx="3"'), R(273, 6, 8, 22, '#ffffff'), R(266, 13, 22, 8, '#ffffff'));
    s.push(props(d, oy, id));
    s.push(R(0, GY, W, H - GY, '#c9c2b6'), R(0, GY, W, 2, '#a59d90'));
    for (let x = 0; x < W; x += 25) s.push(R(x, GY + 2, 1, H - GY, '#b5ad9f'));
    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(d.n)}门头"><filter id="glow${id}"><feGaussianBlur stdDeviation="1.6"/></filter>${s.join('')}</svg>`;
  }

  const chip = (c) => (c && c[0] === '#' ? `<span class="chip" style="background:${c}"></span>${c}` : c === 'gold' ? '<span class="chip" style="background:linear-gradient(#f6df98,#b8892f)"></span>金字' : c === 'lacquer' ? '<span class="chip" style="background:#1a1511"></span>黑漆金边' : c === 'wood' ? '<span class="chip" style="background:linear-gradient(#d2a56c,#a87a45)"></span>原木' : c === 'none' ? '无底板 (字直接写在墙上)' : c || '');
  function card(d) {
    const tags = d.fixed ? `<span class="b fix">指定位置</span><span class="real">${esc(d.trade)}</span>${d.own ? '<span class="b chain">专门设计的门面</span>' : d.fresh ? '<span class="b chain">新做的门面</span>' : '<span class="b gen">用小类通用门面</span>'}`
      : d.chain ? `<span class="b chain">连锁</span><span class="real">原型 ${esc(d.real)}</span>${d.chk === 1 ? '<span class="b ok">已核图</span>' : d.chk === 2 ? '<span class="b soft">未核图 (把握大)</span>' : '<span class="b warn">没核到图</span>'}<span class="b tier t${d.tierKey}">${esc(d.tier)}</span>`
      : '<span class="b gen">非连锁通用</span>';
    const rows = [
      ...(d.where ? [['位置', esc(d.where)]] : []),
      ['招牌', `${chip(d.bg)}${d.bg === 'none' ? '' : ' 底'}, ${chip(d.ink)} ${LABEL.font[d.font] || ''}${d.sub ? `, 副标「${esc(d.sub)}」` : ''}${d.en ? `, 英文 ${esc(d.en)}` : ''}${d.logo ? `, ${d.logo[0] === 'cross' ? '十字' : d.logo[0] === 'clam' ? '张开的蛤蜊' : '圆/方'}标` : ''}${d.band ? ', 门头下色条' : ''}`],
      ['门脸', `${LABEL.door[d.door] || ''}${d.awn === 'tile' ? ', 青瓦披檐' : Array.isArray(d.awn) ? ', 雨棚' : ''}`],
      ...(d.props && d.props.length ? [['外摆', d.props.map((p) => LABEL.prop[p]).join('、')]] : []),
      ['室内', LABEL.kind[d.kind] || d.kind],
      ...(d.ex ? [['店名', `${d.names ? `店名库 ${d.names} 个 (见下), 用完再按模板: ` : '按模板: '}${d.ex.map(esc).join('、')} …`]] : []),
      ['现实', esc(d.note || '')],
    ];
    return `<div class="card ${d.chain ? 'is-chain' : 'is-gen'}" data-q="${esc([d.n, d.real, d.trade, d.cat].join(' '))}">${svgFor(d)}<div class="t"><div class="nm">${esc(d.n)}</div><div class="tags">${tags}</div><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></div></div>`;
  }

  document.querySelectorAll('[data-sub]').forEach((el) => {
    const list = DATA.filter((d) => !d.fixed && d.trade === el.dataset.sub && d.cat === el.dataset.cat);
    el.innerHTML = list.map(card).join('');
  });
  document.querySelectorAll('[data-fixed]').forEach((el) => { el.innerHTML = DATA.filter((d) => d.fixed).map(card).join(''); });

  // Filters: all / chains / independents, and a search box.
  const q = document.getElementById('q');
  let mode = 'all';
  const apply = () => {
    const term = q.value.trim();
    document.querySelectorAll('.card').forEach((c) => {
      const okMode = mode === 'all' || (mode === 'chain' ? c.classList.contains('is-chain') : c.classList.contains('is-gen'));
      c.style.display = okMode && (!term || c.dataset.q.includes(term)) ? '' : 'none';
    });
    // A name in a trade's pool brings up the trade's shared shopfront.
    document.querySelectorAll('.sub').forEach((s) => {
      let hit = false;
      s.querySelectorAll('.nc').forEach((n) => { const h = !!term && n.textContent.includes(term); n.classList.toggle('hit', h); hit = hit || h; });
      const box = s.querySelector('.names');
      if (box) box.style.display = mode === 'chain' ? 'none' : '';
      if (hit && mode !== 'chain') s.querySelectorAll('.card.is-gen').forEach((c) => { c.style.display = ''; });
      s.style.display = [...s.querySelectorAll('.card')].some((c) => c.style.display !== 'none') ? '' : 'none';
    });
  };
  q.addEventListener('input', apply);
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    apply();
  }));
}

// ---------- page ----------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const catByName = new Map(CATEGORIES.map((c) => [c.name, c]));
const body = GROUPS.map(([group, cats], gi) => {
  const inner = cats.map((name) => {
    const cat = catByName.get(name);
    const subsHtml = cat.subs.map((sub) => {
      const nChain = sub.chains.length, nGen = [].concat(sub.generic).length, names = LOCAL_NAMES[sub.name] ?? [];
      const chip = (n) => { const t = typeOf(sub.name, n); return `<span class="nc${fixedNames.has(n) ? ' fx' : ''}${USER_NAMES.includes(n) ? ' us' : ''}${REPEATABLE.includes(n) ? ' rp' : ''}"><b>${esc(n.slice(0, n.length - t.length))}</b>${esc(t)}</span>`; };
      const chips = names.length ? `<div class="names"><span class="lab">店名库</span>${names.map(chip).join('')}</div>` : '';
      return `<section class="sub"><h4>${esc(sub.name)} <span class="badge">非连锁 ${nGen}</span>${nChain ? `<span class="badge">连锁 ${nChain}</span>` : ''}${names.length ? `<span class="badge">店名 ${names.length}</span>` : ''}</h4><div class="cards" data-cat="${esc(cat.name)}" data-sub="${esc(sub.name)}"></div>${chips}</section>`;
    }).join('');
    return `<h3 id="c-${esc(name)}">${esc(name)}</h3>${subsHtml}`;
  }).join('');
  const nSubs = cats.reduce((s, n) => s + catByName.get(n).subs.length, 0);
  return `<h2 id="g${gi}">${esc(group)} <span class="badge">${cats.length} 中类 · ${nSubs} 小类</span></h2><div class="toc">${cats.map((n) => `<a href="#c-${esc(n)}">${esc(n)}</a>`).join('')}</div>${inner}`;
}).join('\n');

const excluded = EXCLUDED.map((g) => `<tr><th>${esc(g.group)}</th><td>${g.items.map(esc).join('；')}</td></tr>`).join('');
const removed = REMOVED.map((r) => `<li><b>${esc(r.name)}</b> ${esc(r.why)}</li>`).join('');
// Where shops gather: a stacked bar of the 20-shop mix per area.
const SEG = ['#8a5a2b', '#c0843d', '#3f6b35', '#6c8f4a', '#2f5d8a', '#5f86b3', '#8a3b5c', '#b46a87', '#6d6a63', '#9a968c', '#4a7d7a', '#a8a29a'];
const zoneRows = ZONES.map((z) => `<tr><th>${esc(z.area)}<div class="meta">${esc(z.streets)}</div></th><td>${esc(z.look)}<div class="zbar">${z.mix.map(([k, n], i) => `<span style="flex:${n};background:${SEG[i % SEG.length]}" title="${esc(k)} ${n}"></span>`).join('')}</div><div class="zmix">${z.mix.map(([k, n], i) => `<span><i style="background:${SEG[i % SEG.length]}"></i>${esc(k)} ${n}</span>`).join('')}</div></td><td class="num">${esc(z.chain)}</td><td class="num">${esc(z.old)}</td><td class="meta">${esc(z.basis)}</td></tr>`).join('');
const tierRows = TIERS.filter((t) => t.key !== 'E').map((t) => {
  const list = t.key === 'C' ? `其余 ${count((d) => d.tierKey === 'C')} 家 (卡片上标「商圈和大马路」)` : t.brands.map((b) => `${esc(parodyOf.get(b) ?? b)}<span class="meta">(${esc(b)})</span>`).join('、');
  return `<tr><th>${esc(t.name)}</th><td class="num">${t.weight}</td><td>${esc(t.desc)}</td><td>${list}</td></tr>`;
}).join('');
const oldRows = Object.entries(OLD_BRANDS).map(([b, [n, where]]) => `<tr><td>${esc(parodyOf.get(b) ?? b)} <span class="meta">(${esc(b)})</span></td><td class="num">${n}</td><td>${esc(where)}</td></tr>`).join('');
const dialect = DIALECT.map(([w, m]) => `<div><b>${esc(w)}</b> ${esc(m)}</div>`).join('');

const softened = Object.entries(SOFTENED).map(([a, b]) => `${esc(a)} → <b>${esc(b)}</b>`).join('、');
const renamed = Object.entries(RENAMED).map(([a, b]) => `<li>${esc(a)} → ${b ? `<b>${esc(b)}</b>` : '删掉 (和「恒富银楼」重复)'}</li>`).join('');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>地上苏E店面规范</title>
<style>
:root { --bg: #f6f4ef; --card: #ffffff; --ink: #24272b; --soft: #5d6168; --line: #e2ded5; --accent: #8a5a2b; --tag: #efe9dd; --warn: #b4441f; --ok: #3f6b35; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.7 "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif; }
main { max-width: 1240px; margin: 0 auto; padding: 28px 16px 80px; }
h1 { font-size: 28px; margin: 0 0 4px; letter-spacing: 1px; }
h2 { font-size: 22px; margin: 48px 0 8px; padding-bottom: 6px; border-bottom: 2px solid var(--ink); scroll-margin-top: 70px; }
h3 { font-size: 18px; margin: 30px 0 6px; padding-left: 10px; border-left: 4px solid var(--accent); scroll-margin-top: 70px; }
h4 { font-size: 15px; margin: 18px 0 8px; }
p { margin: 6px 0; }
.meta { color: var(--soft); font-size: 13px; }
.lead { font-size: 16px; margin-top: 14px; }
nav { position: sticky; top: 0; z-index: 5; background: var(--bg); padding: 8px 0; margin: 18px 0 0; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; border-bottom: 1px solid var(--line); }
nav a, nav button { text-decoration: none; color: var(--ink); background: var(--tag); padding: 3px 10px; border-radius: 14px; font-size: 13px; border: 0; cursor: pointer; font-family: inherit; }
nav button.on { background: var(--ink); color: #fff; }
nav input { margin-left: auto; padding: 4px 10px; border: 1px solid var(--line); border-radius: 14px; font: inherit; font-size: 13px; width: 180px; background: #fff; }
.toc { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 4px; }
.toc a { font-size: 13px; color: var(--accent); }
.badge { font-size: 12px; font-weight: 500; background: var(--tag); padding: 1px 8px; border-radius: 10px; color: var(--soft); margin-left: 6px; vertical-align: 2px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 12px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.card.is-gen { border-top: 3px solid var(--soft); }
.card.is-chain { border-top: 3px solid var(--accent); }
.card svg { display: block; width: 100%; height: auto; background: #e9e5dc; }
.card .t { padding: 8px 11px 10px; }
.nm { font-size: 17px; font-weight: 700; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin: 2px 0 6px; font-size: 12px; }
.b { padding: 0 7px; border-radius: 8px; font-size: 11.5px; }
.b.chain { background: #f3e3d0; color: var(--accent); } .b.gen { background: #e7e7e7; color: #444; }
.b.ok { background: #e2efdc; color: var(--ok); } .b.soft { background: #eef0f3; color: #556; } .b.warn { background: #fde7dc; color: var(--warn); }
.real { color: var(--soft); }
.card table { border-collapse: collapse; font-size: 12.5px; line-height: 1.55; width: 100%; }
.card td { padding: 1px 0; vertical-align: top; }
.card td:first-child { color: var(--soft); white-space: nowrap; width: 34px; padding-right: 6px; }
.chip { display: inline-block; width: 11px; height: 11px; border-radius: 3px; border: 1px solid #0003; vertical-align: -1px; margin-right: 2px; }
.rules { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin: 12px 0; }
.box { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 16px; }
.box h3 { margin-top: 2px; border: 0; padding: 0; }
.box ul { margin: 4px 0; padding-left: 18px; font-size: 14px; } .box li { margin: 2px 0; }
table.ex { border-collapse: collapse; width: 100%; background: var(--card); font-size: 14px; }
table.ex th, table.ex td { border: 1px solid var(--line); padding: 7px 9px; text-align: left; vertical-align: top; }
table.ex th { background: #f0ece3; white-space: nowrap; }
code { font: 12.5px Menlo, Consolas, monospace; background: #f0ece3; padding: 0 4px; border-radius: 3px; }
.f-hei { font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif; }
.f-song { font-family: "Songti SC", "STSong", "SimSun", "Noto Serif SC", serif; font-weight: 900; }
.f-kai { font-family: "Kaiti SC", "STKaiti", "KaiTi", "BiauKai", serif; }
.f-brush { font-family: "Xingkai SC", "STXingkai", "Hannotate SC", "Kaiti SC", "STKaiti", "KaiTi", serif; }
.f-round { font-family: "Yuanti SC", "STYuanti", "Hiragino Maru Gothic ProN", "PingFang SC", sans-serif; }
.f-latin { font-family: "Helvetica Neue", Helvetica, Arial, "PingFang SC", sans-serif; }
.f-serif { font-family: Didot, "Bodoni 72", "Times New Roman", "Songti SC", serif; }
table.ex td.num { white-space: nowrap; text-align: center; }
table.ex th .meta { font-weight: 400; white-space: normal; }
.zbar { display: flex; height: 12px; border-radius: 3px; overflow: hidden; margin: 6px 0 4px; }
.zmix { display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 12.5px; color: var(--soft); }
.zmix i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 3px; vertical-align: 0; }
.names { display: flex; flex-wrap: wrap; gap: 5px; margin: 8px 0 2px; align-items: center; }
.names .lab { font-size: 12px; color: var(--soft); margin-right: 2px; }
.nc { font-size: 13px; background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 0 9px; }
.nc.fx { border-color: var(--warn); color: var(--warn); } .nc.fx::before { content: "📍"; font-size: 11px; margin-right: 2px; }
.nc b { font-weight: 600; } .nc { color: var(--soft); } .nc b { color: var(--ink); }
.nc.us { border-color: var(--ok); } .nc.us b { color: var(--ok); }
.nc.rp::after { content: "×${MAX_REPEAT}"; font-size: 10.5px; color: var(--warn); margin-left: 3px; }
.nc.hit { background: #ffe9a8; border-color: #c9a227; }
.b.fix { background: #fde7dc; color: var(--warn); }
.b.tier { background: #eef0f3; color: #445; } .b.tA { background: #2f5d8a; color: #fff; } .b.tB { background: #dce8f5; color: #2f5d8a; } .b.tE { background: #3b2416; color: #f3d98b; }
.dia { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 4px 16px; font-size: 13.5px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 16px; }
.dia b { color: var(--accent); }
@media (max-width: 600px) { nav { flex-wrap: nowrap; overflow-x: auto; } nav a, nav button { white-space: nowrap; } nav input { width: 120px; } }
</style>
</head>
<body>
<main>
<h1>地上苏E · 店面规范</h1>
<div class="meta">2026-10-04 · ${GROUPS.length} 大类 · ${CATEGORIES.length} 中类 · ${subs} 小类 · 非连锁 ${count((d) => !d.chain)} 套 · 连锁 ${count((d) => d.chain)} 套 (其中按照片核对过 ${count((d) => d.chain && d.chk === 1)} 套) · 非连锁店名库 ${nNames} 个 · 指定位置的店 ${fixed.length} 家 · 数据在 <code>scripts/lib/shopfronts.mjs</code>, 本页由 <code>node scripts/build-shopfront-doc.mjs</code> 生成</div>

<p class="lead">店铺先分大类 (餐饮、零售……), 再分中类 (火锅、烧烤……) 和小类 (川渝火锅、潮汕牛肉火锅……)。每个小类有一套<b>非连锁通用门面</b>, 同类的独立小店都用它, 只换店名; 小类里有名的连锁, 各照真实门头出一套, 店名换成谐音。每张图是一间 6.5 m 宽的店面 (游戏里一块招牌的宽度)。</p>

<nav>
${GROUPS.map(([g], i) => `<a href="#g${i}">${esc(g)}</a>`).join('')}
<a href="#rules">规则与把关</a><a href="#zones">分布与比例</a><a href="#fixed">指定位置的店</a><a href="#dialect">苏州话</a>
<button data-mode="all" class="on">全部</button><button data-mode="chain">只看连锁</button><button data-mode="gen">只看非连锁</button>
<input id="q" placeholder="搜店名或原型">
</nav>

<h2 id="rules">规则与把关</h2>
<div class="rules">
<div class="box"><h3>店名</h3><ul>
<li>连锁: 谐音或改一个字, 可以带梗, 但<b>不加括号后缀</b>; 现实里有的店<b>不改成说它坏的名字</b>, 改同义词或近义的字 (平安银行 → 如意银行, 不是不平安银行; 稻香村 → 米香村, 不是盗香村)。</li>
<li>店名带苏州本地地名 (${PLACES.map((p) => esc(p.w)).join('、')}) 的, 店只开在那个地方附近: 带路名的在那条路 150 m 以内, 带园林、城门的在几百米以内; 虎丘、枫桥、石路、园区在古城外, 古城里不出现。苏州、姑苏、吴门、东吴这类全城的叫法和藏书羊肉、太湖、东山、碧螺春这类土产产地不算。</li>
<li>非连锁: 先用小类的<b>店名库</b> (手写, 共 ${nNames} 个), 格式是<b>「店名 + 店类型」</b>, 如乡屋宁 + 烧烤, 店类型限本小类的几个词; <b>每个名字全城只用一次</b>, 用户挑的 ${REPEATABLE.length} 个好笑名字 (标 ×${MAX_REPEAT}) 最多出现 ${MAX_REPEAT} 次。店名库用完再按模板生成 ({姓} 姓氏, {地} 苏州地名, {字} 吉利字眼), 生成的也不重名。</li>
<li>苏州话只用在苏州本地的店: 餐饮里只有苏州菜 (苏帮菜、苏式汤面、生煎汤包、馄饨、早点、卤菜熟食、糕团、糖粥、羊肉汤、冬酿酒、茶馆、书场) 用苏州话起名, 其他菜系和咖啡奶茶西餐用普通话, 一样无厘头; 零售、服务、住宿、文娱都用苏州话。苏州话不是上海话: 用「伲、倷、俚」, 不用「阿拉、侬、伊」, 见 <a href="#dialect">苏州话</a> 一节。</li>
<li>真实品牌的标志不照搬, 只学配色、版式和字体感觉; 标志里的图形换成一个字。</li>
</ul></div>
<div class="box"><h3>门头照什么做</h3><ul>
<li>连锁门头按 Bing 图片搜索「品牌 门头/门店」的照片 (2026-10-04) 核对, 卡片上标「已核图」。</li>
<li>星巴克、肯德基、优衣库这类一眼认得的没逐家搜图, 标「未核图 (把握大)」; 没核图的 (多是苏州本地老店) 标「没核到图」, 按苏州老字号的通用样子。</li>
<li>观前街的几家 (松鹤楼、乾泰祥、恒孚银楼、三万昌) 另按 B12 的百度全景。</li>
</ul></div>
<div class="box"><h3>图例</h3><ul>
<li>门脸: 落地玻璃门、折叠门、卷帘门、木格门、点单窗口、敞开门面加柜台。</li>
<li>老房子 (青瓦披檐) 招牌挂在披檐上方, 新房子招牌占满门头, 和游戏里一致。</li>
<li>转角的店面是<b>一家店</b>: 房子外凸的转角两边都是店面时, 转角两边的门面是同一家店, 两面挂同一块招牌 (2026-11-06, 用户)。</li>
<li>「室内」是进店后的布置, 沿用 <code>src/world/shopKinds.ts</code> 现有的类型。</li>
</ul></div>
</div>

<h3>不进街景的店 (把关)</h3>
<p class="meta">用户定的规则: 带「中国」字眼的店、华为、政府机关都不进街景 (新华书店可以)。下面是照这个规则扫出来的名单。</p>
<div style="overflow-x:auto"><table class="ex">${excluded}</table></div>

<div class="rules">
<div class="box"><h3>游戏里这次删掉的店名</h3><ul>${removed}</ul></div>
<div class="box"><h3>去掉括号后缀改名</h3><ul>${renamed}</ul></div>
<div class="box"><h3>说真店坏话的连锁名改掉 (2026-10-07)</h3><p>${softened}</p></div>
</div>

<h2 id="zones">店铺分布和连锁比例</h2>
<p>每个片区主打什么店, 一段典型街面上 20 家店大概怎么配; 「连锁」是连锁店 (不算老字号) 的占比。照下面的依据估的, 新闻和全景里没有店数的地方是估计。</p>
<div style="overflow-x:auto"><table class="ex"><tr><th>片区</th><th>主打, 每 20 家店怎么配</th><th>连锁</th><th>老字号</th><th>依据</th></tr>${zoneRows}</table></div>

<h3>连锁的常见度</h3>
<p>同一条街上排连锁时按「权重」抽: 满街都是的牌子出现的机会是全城一两家的 8 倍。档次按 OSM 里古城的真实店数 (全家 15 家、肯德基 11、星巴克 8、麦当劳 6、蜜雪冰城 6、华润万家 4、好利来 3、瑞幸 3、松鹤楼 1) 和品牌的全国门店规模定; 百度地图的门店搜索要过验证码, 没有用。</p>
<div style="overflow-x:auto"><table class="ex"><tr><th>常见度</th><th>权重</th><th>说明</th><th>牌子</th></tr>${tierRows}</table></div>

<h3>老字号: 按真实位置和店数放</h3>
<p>老字号不随机撒, 古城里有几家就放几家。比如松鹤楼全城只有观前街太监弄口一家, 而全家光 OSM 里就有 15 家。总店位置照 B12 的全景和 OSM, 分店数是估的。</p>
<div style="overflow-x:auto"><table class="ex"><tr><th>老字号</th><th>古城几家</th><th>在哪</th></tr>${oldRows}</table></div>
<p class="meta">依据: <a href="https://m.winshang.com/news711020.html">赢商网 · 十全街</a>、<a href="https://m.thepaper.cn/newsDetail_forward_31139512">澎湃 · 十全街</a>、<a href="https://m.bendibao.com/show603540.html">本地宝 · 苏州美食街</a>、<a href="https://www.thepaper.cn/newsDetail_forward_5529825">澎湃 · 双塔市集</a>, 百度全景 (B12 和这次看的五卅路、凤凰街、十梓街、十全街、学士街、皮市街、北园路、人民路南门、干将东路)。</p>

<h2 id="fixed">指定位置的店</h2>
<p>用户指定开在某条街上的店, 做进游戏时放在这里, 只放这一家。原来有合适小类的用那个小类的通用门面; 没有的新做了小类: 潮牌·买手店、广告·标识、小额贷款·信贷、安徽面馆·板面、舞厅。小金刚和花瓣联盟同属潮牌, 按规矩用同一套门面, 只换店名。醉蛤酒吧 (招牌照用户说的画张开的蛤蜊, 下面一排 Drunken Clam) 和精气旺座舞厅 (照用户给的门口照片: 一楼石材门套, 门上土黄底金字招牌、「舞」是大红毛笔字, 蓝色灯带, 木门敞开, 里面红墙裙过道和楼梯) 是专门设计的门面。</p>
<div class="cards" data-fixed></div>

<h2 id="dialect">苏州话店名</h2>
<p>店名库里的名字都是「店名 + 店类型」, 卡片下面黑字是店名、灰字是店类型。绿框是用户给的名字, 📍 是指定位置的店, ×${MAX_REPEAT} 是可以出现 ${MAX_REPEAT} 次的好笑名字: ${REPEATABLE.map(esc).join('、')}。</p>
<p>苏州话只用在苏州菜和零售、服务、住宿、文娱的店名里, 其他菜系用普通话。下面是用到的苏州话; <b>不用上海话</b>: ${NOT_SUZHOU.map(esc).join('、')}。</p>
<div class="dia">${dialect}</div>

${body}

<h2>给之后改代码的人</h2>
<ul>
<li>门面数据只在 <code>scripts/lib/shopfronts.mjs</code> 定: 新增小类或连锁时改那里, 再跑 <code>node scripts/build-shopfront-doc.mjs</code> 重新生成本页。</li>
<li>名字规则和不进街景的名单也在同一个文件 (<code>EXCLUDED</code>、<code>BANNED</code>); OSM 里的真实店名进游戏前也用 <code>BANNED</code> 过滤。</li>
<li>非连锁店名库在 <code>scripts/lib/shopNames.mjs</code> (<code>LOCAL_NAMES</code>, 按小类); 加名字时不能和已有的店名、连锁名、模板生成的名字重复, 也不能用上海话 (<code>NOT_SUZHOU</code>)。</li>
<li>游戏里每个门面卖什么、叫什么由 <code>scripts/lib/shopAssign.mjs</code> 决定: 先放指定位置的店 (<code>FIXED_SHOPS</code>, 按 <code>street</code> 和经纬度找最近的门面), 再放 OSM 里的真实店 (连锁换成仿名, 老字号计入 <code>OLD_BRANDS</code> 的店数), 再按 <code>OLD_BRANDS</code> 给的街补齐老字号, 其余按片区 (<code>ZONES</code> 的 <code>roads</code>、<code>near</code>、<code>share</code> 和每项配比后面的小类) 抽连锁 (按 <code>TIERS</code> 加权, 同一连锁隔开、每条街限几家) 或非连锁。</li>
<li>非连锁先用店名库, 主要街道先用; 用完了用小类的模板和「陆记面馆、老顾理发店、十梓街面馆」这类普通名字补, 全城不重名。改了这里或店名库要重跑 <code>node scripts/build-world.mjs</code> 和 <code>node scripts/build-mini.mjs</code>。</li>
<li>招牌按本页的样子画 (<code>src/world/signs.ts</code>): 底色、字色、字体、第二行、标志和排版都照规范; 新楼里的店门脸用规范的 <code>wall</code> 颜色 (<code>src/world/buildings.ts</code>), 老房子保留木门脸; 店里的布置按小类的 <code>kind</code>。</li>
<li><b>拟真画面下招牌的颜色和新旧 (2026-11-27/28, 用户, ISSUES B193)</b>: 本页的底色是「刚挂上去」的颜色。游戏默认画面里招牌会按位置摇新旧、降饱和、做旧 (<code>src/world/signWear.ts</code>, <code>?rsign=0</code> 关): 越艳越旧压得越多, 白黑灰不动, 目标是照百度全景量的真街招牌色度; 雨棚、门头条纹、门面墙色一起压。连锁店的颜色不再硬照真店的纯色。精气旺座的板不动, 木板漆板只轻压。<b>一家店只挂一块横招牌</b>: 墙上不挂侧招、楼上竖牌和幌子, 门口地上的落地灯箱留着 (店名 7 字以内写全, 更长写品类)。</li>
<li>门的样式、雨棚和门口摆设 (<code>door</code>、<code>awn</code>、<code>props</code>) 在 <code>src/world/shopfronts.ts</code>: 玻璃门只留中间的门洞能进, 木格门卸下中间两扇, 点单窗口一面墙上开窗、右边一扇小门, 敞开门面的柜台伸到人行道上, 舞厅是墙上一个窄门洞、里面楼梯上楼。门口摆设只摆在人行道上行人走的线以内 (没有人行道的小巷不摆), 避开门洞、树、停着的车、路灯和公交站, 都有碰撞; 电动车行门口的车是真的停车, 能骑走。雨棚 (<code>src/world/buildings.ts</code>): 规范写了 <code>tile</code> 的在新楼上做小青瓦檐, 写了颜色的做帆布棚, 没写的照旧约一半新楼店面有普通雨棚。规范里的取款机、橱窗模特、货架由店里的布置画 (<code>src/world/shopLayouts.ts</code>)。</li>
</ul>
</main>
<script>
const DATA = ${JSON.stringify([...data, ...fixed])};
const LABEL = ${JSON.stringify({ kind: KIND, door: DOOR, prop: PROP, font: FONT })};
(${renderAll.toString()})(DATA, LABEL);
</script>
</body>
</html>
`;

writeFileSync(OUT, html);
console.log(`[shopfronts] ${data.length} shopfronts (${count((d) => d.chain)} chains) in ${subs} trades → docs/shopfront-standard.html (${(html.length / 1024).toFixed(0)} KB)`);

// The chains' whole shopfronts (chainFaces.mjs) go into the art style doc's 连锁店门面 section,
// between its chaindata markers.
const KEEP = ['n', 'real', 'chk', 'cat', 'trade', 'kind', 'tier', 'note', 'bg', 'ink', 'ink2', 'font', 'sub', 'en', 'lay', 'logo', 'band', 'awn', 'props'];
const chains = data.filter((d) => d.chain).map((d) => ({ ...Object.fromEntries(KEEP.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])), face: faceOf(d) }));
const groups = GROUPS.map(([g, cats]) => [g, cats]);
const art = readFileSync(ART, 'utf8');
const re = /(<script type="application\/json" id="chaindata">)[\s\S]*?(<\/script>)/;
if (!re.test(art)) throw new Error('[shopfronts] docs/art-style.html has no chaindata block');
writeFileSync(ART, art.replace(re, (_, a, b) => `${a}${JSON.stringify({ groups, chains }).replace(/</g, '\\u003c')}${b}`));
console.log(`[shopfronts] ${chains.length} chain shopfronts → docs/art-style.html`);
