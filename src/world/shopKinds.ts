// What kind of shop a signboard belongs to, and how that kind of shop is
// fitted out inside (see shopLayouts.ts). The world data says it (each
// trade of the 店面规范 has its kind, carried in signLooks); data built
// before that is read from the shop's name.

export type ShopKind =
  | 'convenience' | 'pharmacy' | 'snacks' | 'wine' | 'teashop' | 'books' | 'hardware' | 'parcel' | 'adult' | 'market' | 'florist'
  | 'bakery' | 'deli' | 'jewelry' | 'electronics' | 'optician'
  | 'noodle' | 'restaurant' | 'hotpot' | 'bbq' | 'fastfood' | 'cafe' | 'teadrink' | 'bar' | 'teahouse'
  | 'clothing' | 'shoes' | 'silk' | 'fans' | 'art' | 'laundry'
  | 'salon' | 'nails' | 'massage' | 'clinic' | 'bank' | 'office' | 'classroom' | 'netcafe' | 'ktv' | 'mahjong' | 'gym'
  | 'photo' | 'hotel' | 'lottery' | 'fortune' | 'pet' | 'idle';

/** Every kind, for checking the kinds the world data names (signLooks). */
export const SHOP_KINDS = new Set<ShopKind>([
  'convenience', 'pharmacy', 'snacks', 'wine', 'teashop', 'books', 'hardware', 'parcel', 'adult', 'market', 'florist',
  'bakery', 'deli', 'jewelry', 'electronics', 'optician',
  'noodle', 'restaurant', 'hotpot', 'bbq', 'fastfood', 'cafe', 'teadrink', 'bar', 'teahouse',
  'clothing', 'shoes', 'silk', 'fans', 'art', 'laundry',
  'salon', 'nails', 'massage', 'clinic', 'bank', 'office', 'classroom', 'netcafe', 'ktv', 'mahjong', 'gym',
  'photo', 'hotel', 'lottery', 'fortune', 'pet', 'idle',
]);

/** Name patterns in order, for data without signLooks: the first that matches decides. */
const RULES: [RegExp, ShopKind][] = [
  [/银行|硬行|赢行|农行/, 'bank'],
  [/银楼|珠宝|黄金|钟生生|金至装|金店|吟楼|宏机|戒不掉/, 'jewelry'],
  [/酒店|客栈|民宿|小筑|钟点房/, 'hotel'],
  [/咖啡|拿铁|美式|社畜充电站|Toms|Mammer|Casto|鸭咖|猫咪不在店|!Arabia|不幸咖/, 'cafe'],
  [/茶馆|茶社|书场|茶室|评弹|昆曲|水磨调|吴侬软语|livehouse/, 'teahouse'],
  [/奶茶|茶饮|嘻茶|奈何的茶|茶颜观色|霸王茶妞|茶千道|差一点点|古名|蜜雪|烧仙草|KoKo|柠檬|3分苦|一盒糖|哈哈茶|没礼|阿伯手作|奶奶也泡茶|沪上大妈|酸奶|雪糕/, 'teadrink'],
  [/碧螺春|茶庄|茶叶|吓煞人/, 'teashop'],
  [/药|要房|猩辰/, 'pharmacy'],
  [/剪刀|五金|开锁/, 'hardware'],
  [/面包|蛋糕|糕|饼|甜品|月饼|茶食|茶点|叶受禾|踩芝斋|稻香|盗香村|乾生圆|86度C|驴角巷|热量不存在|粽子|黄天圆/, 'bakery'],
  [/松子糖|四只松鼠|狗粮铺|凉品铺子|名创悠品|苏州旅游尚店|老字号/, 'snacks'],
  [/海底捞|火锅|瞎扑/, 'hotpot'],
  [/捞不着/, 'noodle'],
  [/烧烤|炸串|烤肠|鸡排|五花肉|臭豆腐|锅盔/, 'bbq'],
  [/啃得鸡|麦当捞|憨堡王|汉堡|必剩客|比萨|吉野加|食其价|华来事|老娘救|假功夫/, 'fastfood'],
  [/卤|酱鸭|酱汁肉|熟食|鸭脖|白鸭|决胃|陆搞荐/, 'deli'],
  [/面|馄饨|汤包|生煎|小笼|粥|米线|饺子|麻辣烫|大吃|早餐|包子|豆浆|米饭|凉皮|肉夹馍|饭团|螺蛳粉|嘻盛源|深夜食堂|羊肉/, 'noodle'],
  [/酒馆|Bar|精酿|微醺|酒驾|冬酿/, 'bar'],
  [/桂花酒|黄酒|烟酒/, 'wine'],
  [/大闸蟹|洗澡蟹|鸡头米|水果|生鲜|菜市场|横街/, 'market'],
  [/花店/, 'florist'],
  [/便利|超市|万家|连花|美啰|好得多|曲臣氏/, 'convenience'],
  [/眼镜/, 'optician'],
  [/鞋|回力|飞跃|百丽|达芙妮|耐磕|阿笛达斯|安踏|特步|李宁/, 'shoes'],
  [/手机|电器|平果|小迷/, 'electronics'],
  [/苏绣|缂丝|宋锦|丝绸|旗袍|绸布|香囊|绣/, 'silk'],
  [/扇/, 'fans'],
  [/书画|古玩|玉雕|核雕|篆刻|笔墨|年画/, 'art'],
  [/书店/, 'books'],
  [/服饰|男装|女装|童装|内衣|羽绒|毛衫|优衣|H&N|炸啦|海拦|杰克|森牛|板尼路|波士顿|ZALA|美特斯|真维|以纯|波司登|雅戈|七匹|劲爸|太平鸟|GAB|无印|UR不UR|古痴|尚场|商厦|中古|汉服/, 'clothing'],
  [/干洗/, 'laundry'],
  [/美甲/, 'nails'],
  [/理发|美发|发廊|发型|造型|长发及腰/, 'salon'],
  // (A tattoo parlour's red couch: the massage room's bed, B45.)
  [/足浴|推拿|按摩|足够爽|纹身/, 'massage'],
  [/口腔|诊所|牙/, 'clinic'],
  [/地产|律所|婚介|典当/, 'office'],
  [/快递|驿站/, 'parcel'],
  [/补习班|新东方|学而死/, 'classroom'],
  [/网吧/, 'netcafe'],
  [/KTV|剧本杀/, 'ktv'],
  [/棋牌/, 'mahjong'],
  [/健身/, 'gym'],
  [/照相|打卡点|网红墙/, 'photo'],
  [/彩票/, 'lottery'],
  [/算命/, 'fortune'],
  [/宠物|汪星人/, 'pet'],
  [/计生|男人加油站/, 'adult'],
  [/不营业/, 'idle'],
  // Generated "elegant" names: 楼/馆/居 eat, 轩/阁 drink tea, 斋/坊/堂 sell crafts.
  [/楼$|搂$|漏$|酒家|饭店|酒楼|假宴|府$|三白|桂鱼|人家|苏帮菜|不正兴|糖宫|摇橹|馆$/, 'restaurant'],
  [/轩$|阁$/, 'teahouse'],
];
const CRAFTS: ShopKind[] = ['art', 'silk', 'fans', 'art', 'teashop'];
const HOMES: ShopKind[] = ['restaurant', 'teahouse', 'hotel'];
const GENERIC: ShopKind[] = ['convenience', 'snacks', 'hardware', 'clothing', 'noodle', 'electronics'];

/** Names whose shop is shut (the board stays up). */
export const CLOSED_NAMES = /跑路|不想上班/;

export function classify(name: string, seed: number): ShopKind {
  for (const [re, kind] of RULES) if (re.test(name)) return kind;
  const r = (((seed + 1) * 2654435761) >>> 0) / 4294967296;
  if (/[斋坊堂]$/.test(name)) return CRAFTS[Math.floor(r * CRAFTS.length)];
  if (/居$/.test(name)) return HOMES[Math.floor(r * HOMES.length)];
  return GENERIC[Math.floor(r * GENERIC.length)];
}

/** How deep a room each kind wants (m, inside the wall); restaurants go deepest. */
export function maxDepth(kind: ShopKind): number {
  switch (kind) {
    case 'restaurant': case 'hotpot': case 'noodle': case 'teahouse': case 'bank': case 'netcafe': case 'mahjong': case 'classroom': case 'fastfood':
      return 7.5;
    case 'teadrink': case 'lottery': case 'parcel': case 'fortune': case 'optician':
      return 4.8;
    default:
      return 6;
  }
}
