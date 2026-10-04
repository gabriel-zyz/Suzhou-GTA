// Street-level detail: which walls face a street, which of those are
// shopfronts, the signboards on them (real OSM shop names where we have
// them, plausible generic ones elsewhere), street trees and lamps.
import { BoxGrid, boxed, closestOnSegment, hash01, pointInRing, r1 } from './geometry.mjs';
import { BANNED } from './shopfronts.mjs';

/** Building styles, mirrored in src/world/types.ts (the last four only in the compact map). */
export const STYLE = { TRADITIONAL: 0, MODERN: 1, TEMPLE: 2, PAGODA: 3, COMMERCIAL: 4, MUSEUM: 5, STATION: 6, GARDEN: 7, PAVILION: 8 };
/** Front codes per wall: none, faces a street, shopfront. */
export const FRONT = { NONE: 0, STREET: 1, SHOP: 2 };
/** Parked vehicle types, mirrored in src/vehicles/models.ts. */
export const VEHICLE = { CAR: 0, EBIKE: 1 };
/**
 * Tree and plant kinds, mirrored in src/world/props.ts. Trees are stored as
 * [x, y, scale, kind]: street trees are camphor (香樟) and plane trees (悬铃木),
 * willows (垂柳) line the canals, gardens add pines, maples, osmanthus and
 * bamboo; shrubs and potted plants are the small green at street level.
 */
export const TREE = { CAMPHOR: 0, PLANE: 1, WILLOW: 2, OSMANTHUS: 3, PINE: 4, BAMBOO: 5, MAPLE: 6, GINKGO: 7, SHRUB: 8, POT: 9, PLANTER: 12 };
export const TREE_STRIDE = 4;
/** Signboard styles, mirrored in src/world/signs.ts. */
export const SIGN = { LACQUER: 0, WOOD: 1, RED: 2, WHITE: 3, BLUE: 4, GREEN: 5, DARK: 6, YELLOW: 7, STEEL: 8, RED_LETTERS: 9 };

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

// Shop names are parodies, GTA style: chain brands bent into puns (some of
// them rude), Suzhou's old brands likewise, and plain local trades in the
// old town's manner. Real OSM shops become the parody of their brand where
// there is one.
const PARODY_MODERN = [
  // coffee, tea, cakes
  '猩巴克咖啡', '睡醒咖啡', '裤迪咖啡', '嘻茶', '奈何的茶', '蜜雪冰橙', '霸王别茶', '茶言观色', '差一点点', '古名茶饮',
  '茶白道', '输了烧仙草', '波霸奶茶', '渣男奶茶', '86度C', '好离来蛋糕', '包师傅糕点', '驴角巷', 'KoKo都行',
  // fast food and eating out
  '啃得鸡', '麦当捞', '必剩客', '憨堡王', '华来事汉堡', '达没乐比萨', '吉野加', '食其价', '真新鸡排',
  '沙县大吃', '兰洲拉面', '黄焖机米饭', '羊国福麻辣烫', '张靓麻辣烫', '和府捞不着', '味欠拉面', '老娘救', '康帅傅牛肉面',
  '海底捞不着', '瞎扑瞎扑', '小龙砍火锅', '西北又面村', '周白鸭', '决胃鸭脖', '喂家凉皮', '永不和豆浆', '假功夫',
  '妻管严火锅', '前任火锅', '老婆不在家烧烤', '壮腰烧烤', '深夜食堂', '单身狗粮铺',
  // shops
  '全家桶便利', '8-12便利店', '罗生便利', '可得便利', '好得多超市', '滑润万家', '世纪连花', '美啰超市', '名窗优品',
  '曲臣氏', '凉品铺子', '四只松鼠', '老百姓大要房', '益疯大药房', '海王猩辰', '周大幅珠宝', '老奉想银楼', '老妙黄金',
  '海拦之家', '优衣酷', '李宁可', '耐磕', '阿弟达斯', '安踏实', '特步行', '杰克穷斯', '平果旗舰店', '小迷之家',
  '酥宁电器', '过美电器', '找钱银行',
  // places to stay and play
  '如假酒店', '汗庭酒店', '全挤酒店', '亚躲酒店', '7夜酒店钟点房', '好乐滴KTV', '缺柜KTV', '网瘾少年网吧', '夜猫子网吧',
  // services
  'Tony老师造型', '从头再来发廊', '剪爱发型', '长发及腰', '足够爽足浴', '正规按摩真的', '猛男推拿', '隔壁老王五金',
  '老王开锁', '持久战计生用品', '肚累死计生用品', '男人加油站', '翘臀健身', '胸有成竹内衣', '单身贵族婚介', '好聚好散律所',
  '疯巢快递柜', '菜狗驿站', '连家地产', '学而死补习班', '新东方不败', '汪星人宠物', '牙好胃口好口腔', '宝倒眼镜',
  '一夜暴富彩票', '当了不赎典当行', '苏州考死书店',
];
const PARODY_TRAD = [
  // the old brands
  '松鹤搂', '得月漏', '黄天圆糕团', '踩芝斋', '盗香村', '叶受喝', '陆搞荐', '猪鸿兴面馆', '铜得兴面馆', '绿羊馄饨',
  '哑吧生煎', '老轰兴汤包', '品方茶社', '嘻盛源', '无门人家', '东无面馆', '三万藏茶馆', '钱太祥绸布', '累允上国药',
  '姑苏假宴', '贪花府', '古无轩书店', '人民尚场',
  // Suzhou things, with a wink
  '阳澄湖洗澡蟹', '吓煞人香茶庄', '碧螺春东山隔壁', '奥造面', '焖肉面肥而不腻', '松鼠桂鱼别跑', '鸡头米论斤卖',
  '藏书羊肉不藏书', '糖粥小辰光', '评弹书场不唱rap', '昆曲水磨调', '绣色可餐苏绣', '扇你一夏苏扇', '核雕小题大做',
  '吴侬软语茶馆', '蟹黄面比金贵', '太湖三白', '园林茶室借景', '算命不准不要钱', '先开窗后喝汤汤包',
  '船娘摇橹', '枫桥夜泊客栈', '钟声客栈',
];
// The two shopping streets each have their own character. 观前街: the old
// brands, gold and silver shops (银楼), and big-name clothing.
const GUANQIAN = [
  // 老字号
  '踩芝斋', '黄天圆糕团', '盗香村', '叶受喝', '乾生圆', '松鹤搂', '得月漏', '猪鸿兴面馆', '观镇兴面馆', '五芳摘粽子',
  '张小全剪刀', '累允上国药', '木太山国药', '钱太祥绸布', '亨得离钟表', '新话书店', '古无轩书店', '人民尚场', '王四酒驾',
  '黄天圆本店', '踩芝斋总店', '新开的老字号', '苏州旅游尚店', '不是那个稻香村',
  // 银楼, 金店
  '老奉想银楼', '恒富银楼', '周大幅珠宝', '周省省珠宝', '六服珠宝', '老妙黄金', '金至装', '谢瑞淋珠宝',
  '周六不上班珠宝', '潮宏机', '吟楼', '金不换金店', '戒不掉珠宝',
  // 品牌服饰
  '优衣酷', '炸啦服饰', 'H&N', '李宁可', '安踏实', '耐磕', '阿弟达斯', '太平鸟人', '森码', '美特斯帮会', '真维死',
  '以纯洁', '波司登山', '海拦之家', '红逗内衣', '雅戈耳', '七匹狠', '劲爸男装', '恒源翔羊毛衫', '鸭鸭乱叫羽绒服',
  'GAB', '无印两品', '回力不从心', '飞跃不了', '百丽丽', '达芙妮可', '不是优衣库', 'UR不UR',
];
// 太监弄: the food street behind 观前街, the old restaurants (松鹤楼, 得月楼, 王四酒家) and snack shops.
const TAIJIAN = [
  '松鹤搂', '得月漏', '王四酒驾', '五芳摘', '黄天圆糕团', '猪鸿兴面馆', '新聚疯菜馆', '老不正兴', '功德林素斋', '哑吧生煎',
  '三品黑压', '绿羊馄饨', '同德兴面馆', '正宗苏帮菜', '响油鳝糊', '松鼠桂鱼别跑', '蟹黄面比金贵', '糖粥小辰光', '鸡头米论斤卖',
  '酱汁肉本帮', '卤菜熟食', '奥造面', '太监弄小吃城', '观前美食广场', '太湖三白', '姑苏假宴', '洗澡大闸蟹', '桂花糖藕',
];
// 十全街: young, cafés, tea drinks and snacks, and the sillier the better.
const SHIQUAN = [
  // coffee
  '猩巴克咖啡', '睡醒咖啡', '裤迪咖啡', '慢呢咖啡', '提姆不累', '翘翘板咖啡', '站着咖啡', '皮爹咖啡', '%啊拉比卡', '挪娃咖啡',
  '不幸咖', '加班续命咖啡', '早八人咖啡', '摸鱼咖啡', '社畜充电站', '精神状态咖啡', 'emo咖啡', '躺平美式', '冰美式不加冰',
  '碧螺春拿铁', '社恐扫码咖啡', 'i人咖啡', '退休才开的咖啡馆',
  // tea drinks
  '嘻茶', '奈何的茶', '茶言观色', '霸王别茶', '古名茶饮', '沪上大姨', '茶白道', '差一点点', '输了烧仙草', '蜜雪冰橙',
  '拧鸡柠檬茶', '3分苦', '一盒糖', '哈哈茶', 'KoKo都行', '没礼奶白', '阿伯手作', '柠檬精手打柠檬茶', '暴揍柠檬茶',
  '奶奶也泡茶', '我在苏州很想你奶茶', '失恋博物馆奶茶', '评弹奶茶',
  // snacks and eating out
  '螺蛳粉臭到隔壁', '淄博烧烤苏州分舵', '炸串之王', '脆皮五花肉', '研究僧酸奶', '西老爷肉夹馍', '摇摇棚汉堡',
  '阿甘锅盔', '臭豆腐不臭', '鸡排哥', '前男友烤肠', '分手快乐面馆', '恋爱脑麻辣烫', '考研上岸酸奶', '胖了算我的甜品店',
  '热量不存在', '绝望的甜品', '多巴胺饭团', '鸡头米雪糕', '苏式汤面加班版', '老板跑路了', '今天不想上班', '不营业也开门',
  // bars, shops, things to do
  '十全小酒馆', '微醺不醉', '喝不醉精酿', 'Bar不得', 'e人小酒馆', '躺平小酒馆', '桂花冬酿酒馆', '猫咪不在店', '鸭咖真的有鸭',
  '发疯文学书店', '小红书同款打卡点', '网红墙拍照收费', '汉服租赁包拍照', '园林剧本杀', '评弹livehouse', '中古店很贵',
];
// Real OSM names (as they appear in the data) and their parody.
const REAL_PARODY = {
  '全家': '全家桶便利', FamilyMart: '全家桶便利', '肯德基': '啃得鸡', '苏州人民商场': '人民尚场', '周大福': '周大幅珠宝',
  '味千拉面': '味欠拉面', '星巴克': '猩巴克咖啡', '星巴克（苏州十全街店）': '猩巴克咖啡', '瑞幸咖啡': '睡醒咖啡',
  '必胜客': '必剩客', '屈臣氏': '曲臣氏', '老娘舅': '老娘救', '蜜雪冰城': '蜜雪冰橙',
  '和府捞面': '和府捞不着', 'Hefu Noodle': '和府捞不着', '绿杨馄饨店': '绿羊馄饨', '绿杨馄饨': '绿羊馄饨',
  '海澜之家': '海拦之家', '老庙黄金': '老妙黄金', '松鹤楼': '松鹤搂', '魏家凉皮': '喂家凉皮', '食其家': '食其价',
  '康师傅私房牛肉面': '康帅傅牛肉面', '老凤祥银楼': '老奉想银楼', '达美乐比萨': '达没乐比萨', '苹果旗舰店': '平果旗舰店',
  '国美电器': '过美电器', '可的': '可得便利', '好利来': '好离来蛋糕', '汉堡王': '憨堡王', '麦当劳': '麦当捞',
  '江苏银行': '江苏赢行', 'CoCo都可': 'KoKo都行', '陆稿荐': '陆搞荐', '世纪联华': '世纪连花', '时代联华': '时代连花',
  '7-Eleven': '8-12便利店', '全季酒店': '全挤酒店', '正新鸡排': '真新鸡排', '亚朵酒店': '亚躲酒店', 
  '华润万家': '滑润万家', '上海浦东发展银行': '浦东发财银行',
  '东吴面馆': '东无面馆', '吴门人家': '无门人家', '老鸿兴汤包馆': '老轰兴汤包', '85度C': '86度C',
  'Home Inn': '如假酒店', '鹿角巷': '驴角巷', Suning: '酥宁电器', '熙盛源': '嘻盛源', '品芳': '品方茶社', 'TongDe Xing': '铜得兴面馆',
  '长发商厦': '长发及腰商厦', '姑苏家宴': '姑苏假宴', '探花府': '贪花府', '唐宫': '糖宫', '珍珠饭店': '珍猪饭店',
  '大鸿运酒楼': '大红运酒楼', Zara: '炸啦服饰', Gucci: '古痴', '特步': '特步行', '恒孚银楼': '恒富银楼', '美罗超市': '美啰超市',
  '古吴轩书店(观前店)': '古无轩书店', '古吴轩书店': '古无轩书店', '苏州考试书店': '苏州考死书店',
  // Places rather than brands keep their names.
  '苏帮菜博物馆西中市馆': '苏帮菜博物馆西中市馆', '葑门横街': '葑门横街', '新民桥菜市场': '新民桥菜市场',
};
/** The parody shown for a real shop name, or null to let a generated name take the slot. */
export function parodyName(name) {
  return REAL_PARODY[name] ?? null;
}

// Generated names come from small fixed pools so the sign atlas stays small;
// repeats are realistic anyway (every street has a 便利店 and a 糕团店).
const uniq = (list) => [...new Set(list)];
const TRAD_POOL = uniq([...PARODY_TRAD, ...Array.from({ length: 40 }, (_, i) => generatedName(true, i + 1))]);
const MODERN_POOL = uniq([...PARODY_MODERN, ...Array.from({ length: 16 }, (_, i) => generatedName(false, i + 1))]);
/** Shop-name pools for streets with a character of their own (see buildStreetscape's ctx.poolFor). */
export const STREET_POOLS = { guanqian: uniq(GUANQIAN), taijian: uniq(TAIJIAN), shiquan: uniq(SHIQUAN) };
/** Every generated shop name, to tell them apart from real OSM names in a built world. */
export const GENERATED_NAMES = new Set([...TRAD_POOL, ...MODERN_POOL, ...GUANQIAN, ...TAIJIAN, ...SHIQUAN, ...Object.values(REAL_PARODY)]);
/** Old names generated before the parody pools, for telling them apart in data built earlier. */
const LEGACY_POOLS = [Array.from({ length: 110 }, (_, i) => generatedName(true, i + 1)), Array.from({ length: 90 }, (_, i) => generatedName(false, i + 1))];
for (const list of LEGACY_POOLS) for (const n of list) GENERATED_NAMES.add(n);

function generatedStyle(style, seed) {
  const r = hash01(seed * 13 + 5);
  if (style === STYLE.TRADITIONAL || style === STYLE.TEMPLE) {
    return r < 0.45 ? SIGN.LACQUER : r < 0.8 ? SIGN.WOOD : r < 0.9 ? SIGN.RED : SIGN.YELLOW;
  }
  if (style === STYLE.COMMERCIAL) return r < 0.5 ? SIGN.DARK : r < 0.8 ? SIGN.WHITE : SIGN.RED;
  return pick([SIGN.RED, SIGN.RED, SIGN.WHITE, SIGN.WHITE, SIGN.BLUE, SIGN.GREEN, SIGN.DARK, SIGN.DARK, SIGN.YELLOW], r);
}

/** Board colours on the shopping streets: gold shops in red and lacquer, the old brands in lacquer and wood, clothing dark or white; 十全街 is bright. */
function poolStyle(pool, text, style) {
  const r = hash01(hashText(text));
  if (pool === STREET_POOLS.guanqian) {
    if (/银楼|珠宝|黄金|金店|慌金|金至尊|吟楼|宏机/.test(text)) return r < 0.6 ? SIGN.RED : SIGN.LACQUER;
    if (GUANQIAN.indexOf(text) < GUANQIAN.indexOf('老奉想银楼')) return r < 0.6 ? SIGN.LACQUER : SIGN.WOOD;
    return r < 0.55 ? SIGN.DARK : r < 0.85 ? SIGN.WHITE : SIGN.RED;
  }
  // 太监弄's restaurants: gold on black lacquer, carved wood, the odd red board.
  if (pool === STREET_POOLS.taijian) return r < 0.5 ? SIGN.LACQUER : r < 0.8 ? SIGN.WOOD : SIGN.RED;
  if (style === STYLE.TRADITIONAL && r < 0.25) return SIGN.WOOD;
  return pick([SIGN.WHITE, SIGN.YELLOW, SIGN.GREEN, SIGN.DARK, SIGN.BLUE, SIGN.RED, SIGN.WHITE, SIGN.YELLOW], r);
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
 * @param buildings  [{ ring: [[x,y],...] (CCW outer), style, h, id, noShops? }] — mutated: .fronts, .style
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
        if (!best || gap < best.gap) best = { gap, k: s.k, ri: s.ri };
      }
      if (!best) continue;
      // Another building between this wall and the street hides it.
      if (insideBuilding(mx + nx * 1.5, my + ny * 1.5, b)) continue;

      let code = FRONT.STREET;
      // A school's or temple's hall (noShops) keeps its walls plain.
      const chance = b.noShops ? 0 : shopChance[b.style]?.[best.k] ?? 0;
      const realNearby = !b.noShops && best.k !== FOOTWAY && shopsNear(mx, my, 18).some((s) => !s.used);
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
          nx, ny, len: slotLen, style: b.style, h: b.h, seed: b.id * 101 + i * 7 + k, real: null, k: best.k, ri: best.ri,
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
    // A few shops without signs, but none on the streets with a character of their own (观前街's are all open).
    const own = ctx.poolFor?.(roads[s.ri]);
    if (!s.real && !own && hash01(s.seed) < 0.12) continue;
    const traditional = s.style === STYLE.TRADITIONAL || s.style === STYLE.TEMPLE;
    // Chain stores fill the old town's traditional shopfronts too; the
    // pedestrian and historic streets keep more of the local trades.
    const tradShare = traditional ? [0.35, 0.4, 0.55, 0.7, 0.5][s.k] ?? 0.5 : 0.1;
    // Streets with a character of their own draw (nearly) all their names from their own pool.
    const pool = own && hash01(s.seed * 5 + 11) < 0.92 ? own : hash01(s.seed * 5 + 9) < tradShare ? TRAD_POOL : MODERN_POOL;
    const text = s.real ? s.real.name : pool[Math.floor(hash01(s.seed * 3 + 1) * pool.length)];
    const style = s.real ? realStyle(s.real, s.style) : pool === own ? poolStyle(own, text, s.style) : generatedStyle(s.style, hashText(text));
    // Board size: height by building type, width from the text length.
    const commercial = s.style === STYLE.COMMERCIAL;
    // Old two-storey shops hang their board on the wall above the pent roof (披檐) over the shopfront;
    // walk-up shops put theirs over the door, above any canopy and below the first-floor balconies.
    const aboveEave = traditional && s.h >= 5.5;
    let height = traditional ? 0.72 : commercial ? 1.1 : 0.8;
    let width = textUnits(text) * height * 0.78 + height * 0.9;
    const room = s.len - 0.5;
    if (width > room) {
      const scale = room / width;
      if (scale < 0.45) continue;
      width *= scale;
      height *= scale;
    }
    const bottom = aboveEave ? 3.45 : traditional ? 2.72 : commercial ? 3.55 : 2.38;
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
          const s = seed * 31 + i * 7 + Math.round(t) * 3 + (side > 0 ? 1 : 0);
          if (hash01(s) < chance) onPoint(ax + dx * t - dy * offset * side, ay + dy * t + dx * offset * side, s, side, dx, dy);
        }
        carry = (carry - len) % spacing;
        if (carry < 0) carry += spacing;
      }
    }
  };

  treeSource = 'roads';
  // A street keeps one kind of tree along its length, as Suzhou's do: plane
  // trees arch over 十全街 and 人民路, camphors line most others. Small streets
  // get a camphor or an osmanthus wherever the pavement allows; pedestrian
  // streets have the odd planter tree.
  const streetTree = (r, idx) => {
    const name = r.n >= 0 ? `${r.n}` : `${idx}`;
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return hash01(h) < 0.45 ? TREE.PLANE : hash01(h + 1) < 0.85 ? TREE.CAMPHOR : TREE.GINKGO;
  };
  // By road standard (lib/roadStandard.mjs) where the roads carry one, else by class: main roads
  // 1.3 m in from the kerb every 7 m; streets in tree pits 0.9 m in, every 7 m without a gap; wide
  // lanes the odd tree at the kerb; none in narrow lanes, nor along the stone streets (their trees
  // grow on the canal banks).
  const std = (r) => r.s ?? (r.k <= 2 ? r.k : r.k === 3 ? 3 : -1);
  roads.forEach((r, idx) => {
    const kind = streetTree(r, idx), s = std(r);
    if (s === 0) alongLine(r.p, r.w / 2 + 1.3, 7, 0.95, idx + 1, (x, y, sd) => plant(x, y, sd, kind));
    else if (s === 1) alongLine(r.p, r.w / 2 + 0.9, 7, 1, idx + 1, (x, y, sd) => plant(x, y, sd, kind));
    else if (s === 2 && r.w >= 5.5) alongLine(r.p, r.w / 2 + 0.5, 10, 0.4, idx + 1, (x, y, sd) => plant(x, y, sd, hash01(sd + 0.3) < 0.5 ? TREE.OSMANTHUS : TREE.CAMPHOR, (px, py) => !insideBuilding(px, py, null, 0.6) && !inWater(px, py) && !onRoad(px, py, 0.2)));
    else if (s === 3) alongLine(r.p, r.w / 2 - 0.9, 16, 0.25, idx + 1, (x, y, sd) => plant(x, y, sd, TREE.OSMANTHUS, (px, py) => !insideBuilding(px, py, null, 1.0) && !inWater(px, py)));
    if (s === 0 || s === 1) {
      alongLine(r.p, r.w / 2 + 0.5, 30, 1, idx + 7777, (x, y, s, side, dx, dy) => {
        if (side < 0 || !clearSpot(x, y)) return;
        // Arm points back toward the carriageway.
        lamps.push(r1(x), r1(y), Math.round(Math.atan2(-dx, dy) * 1000) / 1000);
      });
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
      trees: trees.length / TREE_STRIDE, treeSources, lamps: lamps.length / 3, cars: carCount, ebikes: vehicles.length / 5 - carCount,
    },
  };
}
