/**
 * The interface's language (ISSUES P52): Chinese or English, chosen on the title (and in the
 * settings), kept on this machine. Only the interface changes: menus, keys, prompts, toasts, the
 * place names on the HUD and the maps. Shop signs and everything written in the town stay Chinese.
 */
export type Lang = 'zh' | 'en';

const STORE = 'suzhou-gta-lang';
const listeners: (() => void)[] = [];

function initial(): Lang {
  const params = new URLSearchParams(location.search);
  // (The checks read the prompts in Chinese.)
  if (params.has('check')) return 'zh';
  const asked = params.get('lang');
  if (asked === 'zh' || asked === 'en') return asked;
  try {
    const saved = localStorage.getItem(STORE);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch { /* no storage: the browser's own language */ }
  return /^zh\b/i.test(navigator.language || 'zh') ? 'zh' : 'en';
}

export let lang: Lang = initial();
document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hans';

/** The Chinese or the English, whichever is chosen. */
export const L = (zh: string, en: string): string => (lang === 'en' ? en : zh);

/** Switches the language; everything showing is redrawn by its listener (onLang). */
export function setLang(l: Lang): void {
  if (l === lang) return;
  lang = l;
  document.documentElement.lang = l === 'en' ? 'en' : 'zh-Hans';
  try { localStorage.setItem(STORE, l); } catch { /* not kept */ }
  if (l === 'en') void loadPinyin().then(() => listeners.forEach((f) => f()));
  listeners.forEach((f) => f());
}

/** `f` runs on every switch (and again once the place names can be spelt). */
export function onLang(f: () => void): void {
  listeners.push(f);
}

// ---------- place names ----------

/** The sights and places with an English name of their own. */
const PLACES: Record<string, string> = {
  苏州古城: 'Suzhou Old Town',
  苏州观前街: 'Guanqian Street',
  观前街: 'Guanqian Street',
  平江路: 'Pingjiang Road',
  山塘街: 'Shantang Street',
  拙政园: "Humble Administrator's Garden",
  狮子林: 'Lion Grove Garden',
  网师园: 'Master of the Nets Garden',
  沧浪亭: 'Canglang Pavilion',
  怡园: 'Garden of Pleasance',
  耦园: "Couple's Retreat Garden",
  环秀山庄: 'Mountain Villa with Embracing Beauty',
  可园: 'Ke Garden',
  柴园: 'Chai Garden',
  '柴园·苏州教育博物馆': 'Chai Garden · Suzhou Education Museum',
  '拙政园·苏州博物馆·狮子林': "Humble Administrator's Garden · Suzhou Museum · Lion Grove",
  北寺塔: 'North Temple Pagoda',
  双塔: 'Twin Pagodas',
  瑞光塔: 'Ruiguang Pagoda',
  甲辰巷砖塔: 'Jiachen Lane Brick Pagoda',
  玄妙观: 'Xuanmiao Taoist Temple',
  城隍庙: 'City God Temple',
  定慧寺: 'Dinghui Temple',
  开元寺无梁殿: 'Kaiyuan Temple Beamless Hall',
  苏州文庙: 'Suzhou Confucian Temple',
  泮池: 'Pan Pool',
  府学碑: 'Prefectural School Stele',
  相云峰: 'Xiangyun Rock',
  盘门: 'Pan Gate',
  盘门景区: 'Pan Gate Scenic Area',
  阊门: 'Chang Gate',
  胥门: 'Xu Gate',
  金门: 'Jin Gate',
  平门: 'Ping Gate',
  娄门: 'Lou Gate',
  相门: 'Xiang Gate',
  齐门: 'Qi Gate',
  葑门: 'Feng Gate',
  南门: 'South Gate',
  相门古城墙: 'Xiang Gate City Wall',
  万年桥: 'Wannian Bridge',
  南新桥: 'Nanxin Bridge',
  苏州博物馆: 'Suzhou Museum',
  苏州园林博物馆: 'Suzhou Garden Museum',
  苏州民俗博物馆: 'Suzhou Folk Custom Museum',
  苏州丝绸博物馆: 'Suzhou Silk Museum',
  苏州工艺美术博物馆: 'Suzhou Arts and Crafts Museum',
  苏州状元博物馆: 'Suzhou Zhuangyuan Museum',
  苏州城墙博物馆: 'Suzhou City Wall Museum',
  苏州民族乐器博物馆: 'Suzhou Folk Instrument Museum',
  中国昆曲博物馆: 'China Kunqu Opera Museum',
  评弹博物馆: 'Pingtan Museum',
  王小慧艺术馆: 'Wang Xiaohui Art Museum',
  过云楼陈列馆: 'Guoyun Tower Gallery',
  太平天国忠王府: 'Taiping Loyal Prince Mansion',
  江苏巡抚衙门旧址: 'Former Jiangsu Governor’s Office',
  司前街看守所旧址: 'Former Siqian Street Jail',
  东吴大学旧址: 'Former Soochow University',
  织造署旧址: 'Former Imperial Silk Office',
  邓邦述故居: 'Former Home of Deng Bangshu',
  沈德潜故居: 'Former Home of Shen Deqian',
  张士诚纪功碑: 'Zhang Shicheng Stele',
  五卅路纪念碑: 'Wusa Road Memorial',
  智德之门: 'Gate of Wisdom and Virtue',
  苏州公共文化中心: 'Suzhou Culture Centre',
  苏州市工人文化宫: "Suzhou Workers' Cultural Palace",
  工人文化宫: "Workers' Cultural Palace",
  苏州图书馆: 'Suzhou Library',
  苏州市体育场: 'Suzhou Stadium',
  苏州公园: 'Suzhou Park',
  苏州吴宫泛太平洋酒店: 'Pan Pacific Suzhou',
  苏州大学附属第一医院: 'First Affiliated Hospital of Soochow University',
  苏州市立医院: 'Suzhou Municipal Hospital',
  苏州市立医院东区: 'Suzhou Municipal Hospital (East)',
  苏州大学附属儿童医院: "Children's Hospital of Soochow University",
  苏州市第五人民医院: "Suzhou Fifth People's Hospital",
  观前派出所: 'Guanqian Police Station',
  沧浪派出所: 'Canglang Police Station',
  因果巷消防站: 'Yinguo Lane Fire Station',
  苏州站: 'Suzhou Railway Station',
  苏州火车站: 'Suzhou Railway Station',
  苏州站南广场: 'Suzhou Station South Square',
  南广场: 'South Square',
  南广场码头: 'South Square Pier',
  平门码头: 'Ping Gate Pier',
  外城河: 'Outer Moat',
  苏州: 'Suzhou',
};

/** What a name's last character makes it, in English (its pinyin before it). */
const KINDS: Record<string, string> = {
  路: 'Road', 街: 'Street', 巷: 'Lane', 弄: 'Alley', 桥: 'Bridge', 门: 'Gate', 塔: 'Pagoda', 园: 'Garden',
  寺: 'Temple', 庙: 'Temple', 河: 'River', 浜: 'Creek',
};
const LONG_KINDS: [string, string][] = [
  ['博物馆', 'Museum'], ['派出所', 'Police Station'], ['消防站', 'Fire Station'], ['医院', 'Hospital'], ['码头', 'Pier'],
  ['广场', 'Square'], ['公园', 'Park'], ['花园', 'Garden'], ['饭店', 'Hotel'], ['酒店', 'Hotel'], ['花苑', 'Garden Estate'], ['新村', 'Estate'],
  ['故居', 'Former Home'], ['旧址', 'Former Site'],
];
const SIDES: Record<string, string> = { 东: 'East', 西: 'West', 南: 'South', 北: 'North' };

type Spell = (s: string) => string;
let spell: Spell | null = null;
let loading: Promise<void> | null = null;

/** Fetches the pinyin table (only for English: it's a few hundred KB). */
export function loadPinyin(): Promise<void> {
  loading ??= import('pinyin-pro').then(({ pinyin }) => {
    spell = (s) => {
      const syl = pinyin(s, { toneType: 'none', type: 'array' }).join('');
      return syl.charAt(0).toUpperCase() + syl.slice(1);
    };
  }).catch(() => { loading = null; });
  return loading;
}
if (lang === 'en') void loadPinyin();

const memo = new Map<string, string>();

/** A place's name in the chosen language: as it is in Chinese; in English its own name, or pinyin with what it is. */
export function place(name: string): string {
  if (lang === 'zh' || !name || !/[一-鿿]/.test(name)) return name;
  const known = PLACES[name];
  if (known) return known;
  if (!spell) return name;
  let out = memo.get(name);
  if (out === undefined) memo.set(name, (out = english(name)));
  return out;
}

function english(name: string): string {
  if (PLACES[name]) return PLACES[name];
  // 网师园西, 乐桥北: the place, then the side of it.
  const side = SIDES[name.slice(-1)];
  if (side && name.length > 2) return `${english(name.slice(0, -1))} ${side}`;
  // 干将东路, 阊门西街: the road, then its side.
  const part = /^(.{2,})([东西南北])([路街])$/.exec(name);
  if (part) return `${english(part[1] + part[3])} ${SIDES[part[2]]}`;
  for (const [zh, en] of LONG_KINDS) if (name.length > zh.length && name.endsWith(zh)) return `${english(name.slice(0, -zh.length))} ${en}`;
  // Two names run together (察院场观前街, 竹辉路养蚕里中弄): split after a road's word.
  const cut = name.slice(0, -1).search(/[路街巷弄桥场院](?![路街巷弄桥场院])(?=.{2,})/);
  if (cut > 0) return `${english(name.slice(0, cut + 1))} / ${english(name.slice(cut + 1))}`;
  const kind = KINDS[name.slice(-1)];
  // (One character and its kind is said as one: 乐桥 Leqiao.)
  if (kind && name.length > 2) return `${spell!(name.slice(0, -1))} ${kind}`;
  return spell!(name);
}

/** A bus route's name: 2 路, 游 1 (tourist), 夜 1 (night). */
export function route(r: string): string {
  if (lang === 'zh') return `${r} 路`;
  return r.startsWith('游') ? `Tourist ${r.slice(1)}` : r.startsWith('夜') ? `Night ${r.slice(1)}` : `Bus ${r}`;
}
