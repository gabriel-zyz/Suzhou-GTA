// 连锁店的整个门面 (docs/art-style.html「连锁店门面」, ISSUES B34, 2026-10-07).
//
// shopfronts.mjs gives each chain its signboard (colours, letters, logo, stripes) after the
// real shop's sign. This file gives the rest of the shopfront after the real shop: what the
// frontage is (all glass, a takeaway window, an old-style timber front...), what clads it,
// what is stuck on the glass, what the room inside looks like through it, and what stands
// outside. The design doc paints every chain from these; the game is to follow in phase 3.
//
// Real logos are still not copied: colours, materials, layout and the feel only. No
// portraits, mascots or slogans of the real brand; a mascot becomes a plain figure of our own.
//
// Fields (faceOf fills in the trade's defaults, then the chain's own):
//   form   glass   落地玻璃: glass from the plinth to the sign, a double door
//          kiosk   点单小店: counter wall, a takeaway window, menu lightboxes above it
//          shop    玻璃门加橱窗: windows on a low sill, the door to one side
//          open    敞开门面: shutter rolled up, goods out to the pavement
//          trad    苏式木门面: timber posts, lattice doors, tiled eave, a plaque
//          wall    实墙小门: a clad wall with one door and one lit display window
//          box     整面玻璃盒子: glass up to a plain band, no signboard, only the logo
//          bank    石材门面: granite piers, glass, a 24 h ATM room to one side
//          hotel   酒店门廊: a canopy over glass doors, the name above
//          arcade  骑楼: square white columns under a tiled pent roof
//   w      frontage in metres: 3.5 a stall, 4.5 small, 6.5 one bay (default), 9.75, 13 two bays
//   clad   what wraps the frontage (piers and the wall round the sign): a colour, or
//          'wood' (dark timber), 'stone' (grey granite), 'concrete'
//   top    a strip above the sign: ['stripes', c1, c2] upright stripes | ['band', c] | ['check', c] |
//          ['eave'] grey tiles
//   piers  ['stripes', c1, c2] upright stripes on the piers (丝芙兰)
//   sill   the sill under the glass, for form shop/kiosk
//   mull   window and door frames
//   glass  what is on the glass: clear | poster (big product posters) | film (a frosted band) |
//          listings (sheets of flats for sale) | menu (lit menu boxes inside, high up) |
//          dress (mannequins in the window) | stained (coloured panes, 岭南满洲窗) | comic (painted wall) |
//          arches (arched window heads)
//   room   the room seen through the glass: diner | fast | cafe | bar | tea | shelves | bakery |
//          clothes | shoes | gold | tables | office | dark | bikes | parcels | salon | lobby |
//          books | gym | class | hotpot
//   tone   the room's main colour
//   x      outside and on the facade: seats (tables and an umbrella) | stools | lanterns | neon |
//          cross (green cross lightbox) | atm | pylon (tall pole sign) | disc (round logo disc on a
//          bracket) | blade (upright lightbox on a pier) | aframe (sandwich board) | bikes | crates |
//          pole (barber's pole) | screens (menu screens inside) | statue (a fat figure by the door) |
//          queue (a rail for the queue) | carts | plants | banner (cloth banners) | grill |
//          steamer | window2 (a second small window: 甜品站)
//   look   what the real shop looks like, in the doc's words (Chinese)

const D = {
  restaurant: { form: 'glass', room: 'diner', tone: '#6a4a32', glass: 'clear', x: ['plants'] },
  hotpot: { form: 'glass', room: 'hotpot', tone: '#6e2a22', glass: 'clear', x: ['stools'] },
  bbq: { form: 'glass', room: 'diner', tone: '#4a3a2c', glass: 'poster', x: ['stools'] },
  noodle: { form: 'glass', room: 'diner', tone: '#cfc6b4', glass: 'poster' },
  fastfood: { form: 'glass', room: 'fast', tone: '#d8cbb6', glass: 'poster', w: 9.75 },
  deli: { form: 'kiosk', w: 4.5, room: 'shelves', tone: '#e2d8c6', glass: 'clear', sill: '#d9d4cb' },
  snacks: { form: 'kiosk', w: 4.5, room: 'fast', tone: '#e2d8c6', glass: 'menu' },
  cafe: { form: 'glass', room: 'cafe', tone: '#6a4a30', glass: 'clear', x: ['seats'] },
  teadrink: { form: 'kiosk', w: 4.5, room: 'tea', tone: '#f2efe8', glass: 'menu' },
  bakery: { form: 'glass', room: 'bakery', tone: '#d9c39a', glass: 'clear' },
  bar: { form: 'glass', room: 'bar', tone: '#2a1e1a', glass: 'clear', x: ['neon'] },
  teahouse: { form: 'trad', room: 'tea', tone: '#6a4a30', x: ['lanterns'] },
  convenience: { form: 'glass', room: 'shelves', tone: '#f1f0ea', glass: 'poster', x: ['aframe'] },
  market: { form: 'open', room: 'shelves', tone: '#d9d4c7', x: ['crates'] },
  clothing: { form: 'glass', room: 'clothes', tone: '#e9e6df', glass: 'dress', w: 9.75 },
  shoes: { form: 'glass', room: 'shoes', tone: '#e9e6df', glass: 'clear' },
  books: { form: 'glass', room: 'books', tone: '#8a6a48', glass: 'clear' },
  optician: { form: 'glass', room: 'shelves', tone: '#f4f3ef', glass: 'clear' },
  pharmacy: { form: 'glass', room: 'shelves', tone: '#f1f2ee', glass: 'film', x: ['cross'] },
  electronics: { form: 'glass', room: 'tables', tone: '#f2f2f0', glass: 'poster' },
  jewelry: { form: 'wall', room: 'gold', tone: '#f3e6c8', clad: '#8e1f1a' },
  silk: { form: 'arcade', room: 'clothes', tone: '#d8c6a8' },
  hardware: { form: 'open', room: 'bikes', tone: '#e6e4de', x: ['bikes'] },
  salon: { form: 'glass', room: 'salon', tone: '#efece6', glass: 'clear', x: ['pole'] },
  laundry: { form: 'glass', room: 'clothes', tone: '#eef2f2', glass: 'film' },
  parcel: { form: 'open', room: 'parcels', tone: '#d9d4c7', x: ['crates'] },
  photo: { form: 'glass', room: 'lobby', tone: '#e9e6df', glass: 'poster' },
  office: { form: 'glass', room: 'office', tone: '#efeee9', glass: 'listings' },
  pet: { form: 'glass', room: 'shelves', tone: '#f1f0ea', glass: 'poster' },
  bank: { form: 'bank', room: 'office', tone: '#e8e6df', clad: 'stone', x: ['atm'] },
  hotel: { form: 'hotel', room: 'lobby', tone: '#c9a77a', w: 9.75 },
  ktv: { form: 'wall', room: 'dark', tone: '#2a1830', clad: '#1c1622', x: ['neon'] },
  netcafe: { form: 'glass', room: 'dark', tone: '#1c2230', glass: 'film', x: ['neon'] },
  gym: { form: 'glass', room: 'gym', tone: '#2a2a2a', glass: 'poster' },
  classroom: { form: 'glass', room: 'class', tone: '#f3f2ee', glass: 'poster' },
};

/** 苏州老字号的通用做法 (没核到门头照片的也照这个). */
const OLD = { form: 'trad', top: ['eave'], clad: 'wood', x: ['lanterns'] };

const L = (form, clad, rest, look) => ({ form, ...(clad ? { clad } : {}), ...rest, look });

/** By the real chain's name (the `real` of shopfronts.mjs). */
export const FACES = {
  // ---------- 中餐馆 ----------
  松鹤楼: L('trad', 'wood', { w: 13, top: ['eave'], x: ['lanterns'] }, '观前街太监弄口的两三层仿古楼：黑底金字大匾挂在檐下，一楼一排木格长窗，红柱，檐下成排红灯笼'),
  得月楼: L('trad', 'wood', { w: 13, top: ['eave'], x: ['lanterns'] }, '太监弄里的仿古楼：深色木匾刻字，木格窗，二楼木栏杆'),
  新聚丰: L('glass', '#efede6', { room: 'diner', tone: '#6a4a32', mull: '#2a1f18' }, '白墙，黑底米白字横匾，落地玻璃里是红木桌椅'),
  吴门人家: L('trad', 'wood', { top: ['eave'], x: ['lanterns', 'plants'] }, '潘儒巷里园林式的门：灰砖门楼、白墙，木匾，门口两盆罗汉松'),
  王四酒家: { ...OLD, look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面，红灯笼' },
  外婆家: L('glass', '#2b2b2b', { room: 'diner', tone: '#7a5638', mull: '#1c1c1c', x: ['stools'] }, '炭灰门面加落地玻璃，店里暖黄灯、木桌；门口一排等位的凳子'),
  绿茶餐厅: L('glass', '#14231b', { room: 'diner', tone: '#5a4a30', mull: '#14231b', x: ['plants'] }, '黑绿门面，落地玻璃，店里一面绿植墙和成排吊灯'),
  新白鹿: L('glass', '#151515', { room: 'diner', tone: '#7a5638', mull: '#151515', x: ['lanterns'] }, '黑门面奶白大字，暖光，门口挂一两只红灯笼'),
  桂满陇: L('trad', '#eeeae2', { top: ['eave'], x: ['lanterns', 'plants'] }, '宋式：白墙黛瓦，深色木格门窗，黑匾白书法字，门口挂竹帘'),
  南京大牌档: L('trad', 'wood', { w: 9.75, top: ['eave'], x: ['lanterns', 'banner'] }, '老南京街市：深木红漆，满挂写字的灯笼，金字黑匾，门边竖着布幌子'),
  眉州东坡: L('trad', '#8a1d17', { top: ['eave'], x: ['lanterns'] }, '古建：红柱，黑匾金字，灰瓦檐，红灯笼'),
  费大厨辣椒炒肉: L('glass', '#0f5a3a', { room: 'diner', tone: '#2f6a4a', mull: '#0f5a3a' }, '整个门面墨绿，白字白圆标；落地玻璃里店也是一片绿，墙上挂辣椒'),
  农耕记: L('glass', 'wood', { room: 'diner', tone: '#6a4a2a', x: ['lanterns', 'neon'] }, '深色木门面，红色大字，门口红灯笼加霓虹，玻璃里堆着乡下杂货'),
  炊烟: L('glass', '#151515', { room: 'diner', tone: '#6a4a32', mull: '#151515' }, '黑门面，白色毛笔字，深色木框落地玻璃'),
  陶陶居: L('trad', 'wood', { glass: 'stained', top: ['eave'], x: ['lanterns'] }, '岭南深木雕花门面，黑底金字大匾，窗上一格格彩色玻璃（满洲窗）'),
  点都德: L('trad', '#7b231c', { glass: 'stained', x: ['lanterns'] }, '枣红门面，金色雕花匾，红灯笼，岭南木雕和彩色玻璃'),
  太兴: L('glass', '#f5f3ee', { room: 'diner', tone: '#e2dcd0', mull: '#1a1a1a' }, '白墙黑框极简，黑色毛笔字，店里白墙卡座'),
  翠华: L('glass', '#faf7ee', { room: 'diner', tone: '#e6dccb', mull: '#2a8a3e' }, '米白门面，翠绿字和绿框，店里卡座，玻璃上贴招牌菜'),
  西贝莜面村: L('glass', '#ffffff', { room: 'diner', tone: '#d8c8a8', top: ['check', '#d4001a'], mull: '#d4001a' }, '白门面红字，门头下一条红白格子，落地玻璃里明档厨房'),
  云海肴: L('glass', 'wood', { room: 'diner', tone: '#4a3a2a', mull: '#3a2a1c', x: ['plants'] }, '浅色木条门头，白书法字，店里深色，绿植'),
  太二酸菜鱼: L('glass', '#f2f0ea', { room: 'diner', tone: '#e6e2da', glass: 'comic', mull: '#111111' }, '黑门头白大字；白墙上画满黑白漫画和标语，玻璃小，店里黑白'),
  鱼你在一起: L('glass', '#f05a22', { room: 'fast', tone: '#f2d8c0', glass: 'poster', w: 6.5 }, '橙红门面，玻璃上贴酸菜鱼大图，店小、快餐样'),
  探鱼: L('glass', '#121212', { room: 'diner', tone: '#4a3a2c', mull: '#121212', x: ['neon'] }, '黑门面复古招牌，红圆标，店里旧铁皮、霓虹'),
  江边城外: L('glass', '#111111', { room: 'diner', tone: '#4a2a22', x: ['neon'] }, '黑门面，红色带白边大字，一圈红霓虹'),
  半天妖烤鱼: L('glass', '#0f4a4a', { room: 'diner', tone: '#3a4a44' }, '深青绿门面白字，店里深色'),

  // ---------- 火锅 ----------
  海底捞: L('glass', '#b8141d', { w: 13, room: 'hotpot', tone: '#6e2a22', x: ['stools', 'queue'] }, '商场里两开间大门面，红底白字；门口一排等位椅，玻璃里一桌桌锅冒着热气'),
  小龙坎: L('trad', 'wood', { x: ['lanterns'], room: 'hotpot' }, '深木门面，黑匾白毛笔字，老成都风，红灯笼'),
  大龙燚: L('trad', '#1a1511', { x: ['lanterns', 'banner'], room: 'hotpot' }, '黑底金字，雕花木门，红灯笼红幡'),
  蜀大侠: L('trad', '#1a1511', { x: ['lanterns'], room: 'hotpot' }, '黑底白毛笔字红边，满挂红灯笼，木门'),
  巴奴毛肚火锅: L('glass', '#a8321f', { room: 'hotpot', mull: '#2a2a2a' }, '砖红门面白大字，落地玻璃，店里亮'),
  八合里海记: L('glass', '#c8161d', { room: 'hotpot', tone: '#e6dccb' }, '红门面白黄字，店里白墙，一桌桌潮汕牛肉锅'),
  东来顺: L('trad', '#1a1511', { top: ['eave'], x: ['lanterns'], room: 'hotpot' }, '古建：黑匾金字，檐下彩画梁，红灯笼'),
  呷哺呷哺: L('glass', '#2a2a2a', { room: 'diner', tone: '#8a6a48' }, '炭黑门面白字白圆标，落地玻璃里是一圈木吧台和一人一锅'),
  马路边边: L('glass', '#3f8f86', { room: 'diner', tone: '#c8b890', glass: 'poster', x: ['neon', 'stools'] }, '80 年代成都街头：米白招牌手绘黑红字，蓝绿边框，玻璃上贴老海报，门口塑料凳'),

  // ---------- 烧烤 ----------
  很久以前羊肉串: L('glass', '#1a1a1a', { room: 'diner', tone: '#3a2e26', x: ['neon'] }, '黑门面，白字一个个装在圆圈里；工业风，铁皮、红砖墙，店里暗'),
  木屋烧烤: L('glass', 'wood', { room: 'diner', tone: '#5a3a26', x: ['stools'] }, '整个门面钉木板，棕红底白字，门口外摆塑料凳'),
  汉拿山: L('glass', '#151515', { room: 'diner', tone: '#5a4030' }, '黑门面白毛笔字，红字副标'),

  // ---------- 面馆 ----------
  朱鸿兴: L('trad', '#f2efe8', { top: ['eave'], mull: '#8e1f1a', room: 'diner' }, '白墙苏式楼，深棕木匾金字，红柱，木格窗里是方桌长凳'),
  同得兴: L('trad', '#f2efe8', { top: ['eave'], x: ['lanterns'], room: 'diner' }, '苏式楼，深木梁，黑匾金字，红灯笼，白墙灰瓦'),
  裕兴记: L('trad', '#f2efe8', { top: ['eave'], x: ['lanterns'], room: 'diner' }, '苏式，枣红匾白书法字，红灯笼'),
  观振兴: { ...OLD, room: 'diner', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },
  东吴面馆: L('glass', '#f2efe8', { room: 'diner', mull: '#6a2a1e' }, '白墙，深红匾金字，木框玻璃门，里面方桌'),
  马子禄: L('glass', 'wood', { room: 'diner', tone: '#6a4a32' }, '深色匾金色繁体字，木框，老店风'),
  陈香贵: L('glass', '#1a1a1a', { room: 'diner', tone: '#8a6a42' }, '黑门头金黄字，落地玻璃里木色暖光，明档拉面'),
  马记永: L('glass', '#1f2c4a', { room: 'diner', tone: '#c8b08a' }, '藏青门头白字圆标，店里浅木，明档拉面'),
  张拉拉: L('glass', '#1a1a1a', { room: 'diner', tone: '#d8cab0' }, '黑门头白字方框标，店小，玻璃上贴面的大图'),
  味千拉面: L('glass', '#c8161d', { room: 'diner', tone: '#e2d6c0', glass: 'poster' }, '红门面白字，玻璃上贴拉面大图'),
  一风堂: L('glass', '#141414', { room: 'diner', tone: '#5a3a26', glass: 'film', mull: '#141414' }, '黑门面，白色毛笔圆标，红点缀，木格栅'),
  和府捞面: L('glass', '#141414', { room: 'books', tone: '#6a4a30', mull: '#141414' }, '黑门面白色大毛笔字；店里书房风，一面墙的书架，暖光'),
  康师傅私房牛肉面: L('glass', '#c8161d', { room: 'diner', glass: 'poster' }, '红门面白毛笔字，玻璃上贴牛肉面大图'),
  李先生: L('glass', '#c8161d', { room: 'fast', tone: '#e6dccb', glass: 'poster' }, '红门面白字白圆标（这里不画人像），快餐样'),
  遇见小面: L('glass', '#e2554a', { room: 'diner', tone: '#e6dccb' }, '珊瑚红门面白字，店里白墙浅木'),
  蒙自源: L('glass', '#2f8a3e', { room: 'diner', glass: 'poster' }, '绿门面白字叶形标，玻璃上贴米线大图'),
  阿香米线: L('glass', '#1a1a1a', { room: 'diner', tone: '#d8cab0', glass: 'poster' }, '黑门头白字红方标，玻璃上贴米线大图'),
  霸蛮: L('glass', '#c8161d', { room: 'diner', tone: '#b8322a' }, '红门面白毛笔字，店里也是红墙'),
  杨国福: L('glass', '#d22a1e', { room: 'shelves', tone: '#efe8dc', glass: 'clear' }, '朱红门头白色繁体毛笔字；玻璃里一排冷柜摆满麻辣烫的菜，拿夹子自己挑'),
  张亮麻辣烫: L('glass', '#d22a1e', { room: 'shelves', tone: '#efe8dc', top: ['band', '#1f4fa0'] }, '红门头白色斜体字，下面一道蓝条；店里冷柜摆菜'),

  // ---------- 快餐 ----------
  老娘舅: L('glass', '#1a1a1a', { room: 'fast', tone: '#e6dccb', glass: 'poster' }, '黑门头黄椭圆标，玻璃上贴套餐大图，店里亮'),
  老乡鸡: L('glass', '#ffffff', { room: 'fast', tone: '#d8c8a8', mull: '#2f8a3e', glass: 'poster' }, '绿门头白字白鸡标，白墙浅木，玻璃上贴套餐'),
  乡村基: L('glass', '#c8161d', { room: 'fast', glass: 'poster' }, '红门头白字，快餐店的样子'),
  大米先生: L('glass', '#ffffff', { room: 'fast', tone: '#e6dccb', mull: '#3aa33a' }, '亮绿门头白字，白墙，店里打菜的玻璃柜台'),
  永和大王: L('glass', '#c8161d', { room: 'fast', glass: 'poster' }, '红门头白字红黄圆标，玻璃上贴豆浆油条'),
  真功夫: L('glass', '#141414', { room: 'fast', tone: '#e6dccb', top: ['band', '#c8161d'], glass: 'poster' }, '黑门头白毛笔字，下面一条红带，玻璃上贴蒸饭大图'),
  杨铭宇黄焖鸡米饭: L('glass', '#ffd400', { room: 'fast', tone: '#efe6d0', glass: 'poster', w: 4.5 }, '亮黄门头黑字红毛笔副标，小店，玻璃上贴黄焖鸡大图'),
  喜家德: L('glass', '#c8161d', { room: 'fast', tone: '#efe8dc' }, '红门头白字白圆标，玻璃里明档包饺子'),
  袁记云饺: L('glass', '#3aa33a', { room: 'shelves', tone: '#efeee8', w: 4.5 }, '亮绿门头白字，小店，冷柜里摆生饺子卖'),
  吉祥馄饨: L('glass', '#c8161d', { room: 'fast', tone: '#efe8dc', glass: 'poster', w: 4.5 }, '红门头白字白框标，小店，玻璃上贴馄饨大图'),
  船歌鱼水饺: L('glass', 'wood', { room: 'diner', tone: '#6a4a32' }, '深色木板门头，白毛笔字，红鱼标，海边小馆的样子'),
  绿杨馄饨: { ...OLD, room: 'diner', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },
  巴比馒头: L('kiosk', '#f7a21b', { w: 3.5, glass: 'menu', room: 'bakery', tone: '#f2e6c8', x: ['steamer'] }, '橙黄门头红字，一个窗口卖包子，红雨棚，窗口里一摞蒸笼冒热气'),
  甘其食: L('kiosk', '#f3ece0', { w: 3.5, glass: 'menu', room: 'bakery', x: ['steamer'] }, '米白门头红印章字，窗口卖包子'),
  小杨生煎: L('glass', '#e0457b', { room: 'fast', tone: '#f2e2e6', glass: 'poster', w: 4.5 }, '玫红门头白字，粉色圆标，小店，玻璃上贴生煎大图'),
  大壶春: L('glass', '#1a1511', { room: 'diner', tone: '#8a6a48', w: 4.5 }, '黑漆匾金字，老上海门面，窗口里煎锅'),
  哑巴生煎: L('open', '#f2efe8', { w: 4.5, room: 'diner', x: ['grill'] }, '临顿路的苏州老店：红匾白字，门口一口大平底锅现煎，门口排队'),
  老鸿兴: { ...OLD, room: 'diner', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },
  熙盛源: { ...OLD, room: 'diner', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },
  魏家凉皮: L('glass', '#2a1f18', { room: 'fast', tone: '#e6dccb' }, '深棕黑门头白字印章标，店里浅木'),
  西少爷: L('glass', '#c8161d', { room: 'fast', w: 4.5 }, '红门头白字，小店'),
  正新鸡排: L('kiosk', '#d7141f', { w: 3.5, glass: 'menu', room: 'fast', tone: '#f2e2c0' }, '红门头白字黄边，一个窗口卖炸鸡排，上面一排炸鸡灯箱'),
  周黑鸭: L('kiosk', '#141414', { w: 3.5, top: ['band', '#ffd400'], room: 'shelves', tone: '#f2efe8', glass: 'clear' }, '黑门头金黄描边大字，门头下一条亮黄带；一排冷柜，卤味装在盒子里'),
  绝味鸭脖: L('kiosk', '#d7141f', { w: 3.5, room: 'shelves', tone: '#f2efe8', glass: 'clear' }, '红门头白色粗体大字，玻璃柜台临街'),
  煌上煌: L('kiosk', '#f39a1e', { w: 3.5, room: 'shelves', tone: '#f2efe8', glass: 'clear' }, '橙黄门头白字，玻璃柜台临街'),
  紫燕百味鸡: L('kiosk', '#7b2a24', { w: 3.5, room: 'shelves', tone: '#f2efe8', glass: 'clear' }, '酱红门头白字，玻璃柜台临街，里面切鸡'),
  久久丫: L('kiosk', '#ffd400', { w: 3.5, room: 'shelves', tone: '#f2efe8', glass: 'clear' }, '亮黄门头红色圆胖字，玻璃柜台'),
  陆稿荐: L('trad', 'wood', { form: 'open', room: 'shelves', tone: '#d8c8a8' }, '古建，黑匾金字，深木；熟食柜台直接临街'),

  // ---------- 西式快餐 ----------
  肯德基: L('glass', '#ece9e3', { w: 9.75, mull: '#3a3c40', glass: 'poster', room: 'fast', tone: '#e6d6c0' },
    '门头一整条红色灯箱，左头一个白方框（真店是老人头像，这里换成字），白色粗字；门面四周白瓷砖，整面落地玻璃，深灰窗框，玻璃上贴新品大海报；店里红色店名灯箱、一排亮着的菜单屏（百度全景 2019 邵磨针巷，没有红白竖条）'),
  麦当劳: L('glass', '#3b3a38', { w: 9.75, mull: '#1c1c1c', glass: 'clear', room: 'fast', tone: '#c8b08a' },
    '新形象：门头炭灰铝板，白色英文字母一个个分开；二楼一块深色木条格栅上一个大黄标（双拱倒过来成 W）；整面落地玻璃，黑窗框，店里暖光（百度全景 2019 建新巷口）'),
  汉堡王: L('glass', '#f3e9d8', { w: 9.75, mull: '#5a3a26', glass: 'poster', room: 'fast', tone: '#c8925a' }, '新形象：米色门面，面包形圆标，棕红字；玻璃上贴汉堡大图，店里橙棕色'),
  华莱士: L('glass', '#ffffff', { mull: '#c8161d', glass: 'poster', room: 'fast', tone: '#efe2d0' }, '红门头白字白框红标，白墙，玻璃上贴套餐大图，店小、亮'),
  德克士: L('glass', '#1f3a2c', { mull: '#1c1c1c', glass: 'poster', room: 'fast', tone: '#d8c8a8' }, '新形象：墨绿门面白字绿标，玻璃上贴炸鸡大图'),
  必胜客: L('glass', '#6a2e24', { w: 9.75, mull: '#2a1a14', room: 'diner', tone: '#8a5a3a' }, '红门头白字红屋顶标，门面砖红深棕，落地玻璃，店里暖光餐厅'),
  达美乐: L('glass', '#ffffff', { mull: '#0b5aa8', glass: 'poster', room: 'fast', tone: '#e8e0d0', x: ['bikes'] }, '蓝门头白字红蓝骨牌标，白墙；门口停一排送外卖的电瓶车'),
  棒约翰: L('glass', '#f3f0e8', { mull: '#2f6a3a', room: 'diner', tone: '#c8a878' }, '白门头红字绿细条，店里暖光'),
  尊宝比萨: L('kiosk', '#c8161d', { w: 4.5, glass: 'poster', room: 'fast' }, '红门头白字，外卖小店，窗口里烤炉'),
  豪客来: L('glass', '#141414', { room: 'diner', tone: '#6a4a32' }, '黑门头金字黄 H 标，店里暗红卡座'),
  萨莉亚: L('glass', '#efe6d4', { room: 'diner', tone: '#e6d8bc', mull: '#1f4a2c' }, '墨绿门头白字，米色墙，店里意式小画和卡座'),
  赛百味: L('glass', '#ffffff', { mull: '#0b6a3a', glass: 'poster', room: 'fast', tone: '#d8c8a8' }, '绿门头黄白字，玻璃上贴三明治大图，店里一条做三明治的玻璃柜台'),
  吉野家: L('glass', '#f39a1e', { room: 'fast', tone: '#e6d6c0', glass: 'poster' }, '橙门头棕黑字，玻璃上贴牛肉饭'),
  食其家: L('glass', '#c8161d', { room: 'fast', tone: '#e6d6c0', glass: 'poster' }, '红门头白字，玻璃上贴牛肉饭'),
  争鲜: L('glass', '#141414', { room: 'diner', tone: '#c8b08a' }, '黑门头白大字红白英文，店里回转寿司台'),
  元气寿司: L('glass', '#f3ece0', { room: 'diner', tone: '#c8a878', glass: 'film' }, '米白门头黄圆标红点缀，木格栅，店里回转寿司台'),

  // ---------- 咖啡 ----------
  星巴克: L('glass', '#1e1f1d', { mull: '#1c1c1c', room: 'cafe', tone: '#6a4a30', x: ['disc', 'seats'] },
    '深色门面（黑铁框或深色木），门头白字，墙上伸出一块绿色圆形标（这里圆里写猩，不画人鱼）；整面落地玻璃，店里木头和暖黄吊灯；门口两三张外摆桌'),
  瑞幸咖啡: L('glass', '#ffffff', { w: 4.5, mull: '#0a2f8c', room: 'tea', tone: '#f2f2ee', x: ['screens'] },
    '小店：白墙，门头深蓝底白鹿头标（这里换成写字的圆）；一面玻璃，看得到白色吧台、点单屏和取餐架，几乎没座位'),
  库迪咖啡: L('glass', '#141414', { w: 4.5, mull: '#141414', room: 'tea', tone: '#e6e2da', x: ['screens'] }, '小店：黑门头白字红圆标，一面玻璃，看得到吧台和点单屏'),
  Manner: L('kiosk', '#e9e8e4', { w: 3.5, glass: 'clear', room: 'tea', tone: '#e9e8e4' }, '极小的窗口店：浅灰白墙，黑色英文，窗口直接是吧台'),
  Tims: L('glass', '#c8161d', { mull: '#2a2a2a', room: 'cafe', tone: '#8a5a3a' }, '红门头白字，店里木色，柜台上一排甜甜圈'),
  'M Stand': L('glass', 'concrete', { mull: '#1c1c1c', room: 'cafe', tone: '#7a7874' }, '水泥灰工业风，黑框玻璃，店里水泥墙、黑铁吧台'),
  '%Arabica': L('box', '#f4f3ef', { w: 6.5, room: 'cafe', tone: '#e9e4da' }, '白色极简：整面玻璃，白墙上只有一个黑色 % 标，店里浅木吧台'),
  Costa: L('glass', '#6d1a2a', { mull: '#2a1a1a', room: 'cafe', tone: '#8a5a3a', x: ['seats'] }, '酒红门头白字，店里暖光沙发'),
  幸运咖: L('kiosk', '#c8161d', { w: 3.5, glass: 'menu', room: 'tea', tone: '#f2e8e0' }, '红门头白字红白圆标，窗口小店，上面一排饮品灯箱'),
  "Peet's": L('glass', '#3a2418', { mull: '#2a1a12', room: 'cafe', tone: '#6a4a30' }, '深棕门头白字，店里深木'),

  // ---------- 茶饮 ----------
  蜜雪冰城: L('kiosk', '#e60012', { w: 4.5, glass: 'menu', room: 'tea', tone: '#f6e8e8', x: ['statue'] },
    '整个门面刷红：门头红底白字，点单窗口上面一排亮着的饮品照片灯箱，窗口下面红色台面；门口常立一个大玩偶（这里换成举冰淇淋的白色胖人，不仿雪王）'),
  古茗: L('kiosk', '#141414', { w: 4.5, glass: 'menu', room: 'tea', tone: '#f2efe8' }, '黑门头白字白圆标，点单窗口上一排饮品灯箱'),
  沪上阿姨: L('kiosk', '#ffffff', { w: 4.5, glass: 'menu', room: 'tea', tone: '#eef2ee', sill: '#2f5a44' }, '新店白门头，墨绿圆形剪影标黑字，窗口下墨绿台面'),
  茶百道: L('kiosk', '#ffffff', { w: 4.5, glass: 'menu', room: 'tea', tone: '#eef0f4', sill: '#1f3a6a' }, '新形象：白门头藏蓝字，蓝色圆形熊猫标，窗口下藏蓝台面'),
  一点点: L('kiosk', '#1f4a2c', { w: 3.5, glass: 'menu', room: 'tea', tone: '#f2efe8' }, '墨绿门头，白色大「1」加字，小窗口，玻璃上贴价目表'),
  CoCo都可: L('kiosk', '#f39a1e', { w: 3.5, glass: 'menu', room: 'tea', tone: '#f2efe8' }, '橙门头白字，小窗口，上面饮品灯箱'),
  书亦烧仙草: L('kiosk', '#ffffff', { w: 4.5, glass: 'menu', room: 'tea', tone: '#f2efe8', sill: '#c8161d' }, '白门头红黑字红圆标，窗口下红台面'),
  益禾堂: L('kiosk', '#1f4a2c', { w: 4.5, glass: 'menu', room: 'tea', tone: '#f2efe8' }, '深绿门头白字，窗口上饮品灯箱'),
  喜茶: L('glass', '#e9e7e2', { mull: '#9a9a96', room: 'tea', tone: '#e9e7e2', x: ['screens'] }, '极简：浅灰白墙，白门头黑字和灰色喝茶小人（这里换成写字的圆），店里浅灰大吧台、自助点单屏'),
  奈雪的茶: L('glass', '#f2ece0', { mull: '#c8a878', room: 'bakery', tone: '#e6d6b8', x: ['seats'] }, '白和浅木，绿色英文绿方标，店里一半卖面包，长木桌'),
  霸王茶姬: L('glass', '#f2eee4', { mull: '#1c1c1c', room: 'tea', tone: '#e6dccb', x: ['screens'] }, '米白门面黑框，黑色英文加红色圆形戏曲人物标（这里换成字），店里米白浅木、黑吧台'),
  茶颜悦色: L('trad', 'wood', { glass: 'clear', room: 'tea', tone: '#6a4a30', w: 4.5 }, '深棕木格门面，白毛笔字，红色圆标（不画仕女），窗口点单'),
  柠季: L('kiosk', '#a6d23a', { w: 3.5, glass: 'menu', room: 'tea', tone: '#f2f6e8' }, '亮青柠绿门头白字，小窗口'),
  '7分甜': L('kiosk', '#ffd400', { w: 4.5, glass: 'menu', room: 'tea', tone: '#fff8e0' }, '亮黄门头黑字和一个巨大的「7」，窗口上一排芒果饮品灯箱'),
  DQ: L('kiosk', '#ffffff', { w: 3.5, glass: 'menu', room: 'tea', tone: '#f6f2f2', sill: '#c8161d' }, '白门头红色椭圆标蓝字，冰淇淋窗口'),
  哈根达斯: L('glass', '#5a1424', { mull: '#2a0a12', room: 'cafe', tone: '#8a3a3a' }, '酒红门头金字，店里暗红丝绒和冰淇淋柜'),

  // ---------- 烘焙 ----------
  '85度C': L('glass', '#f2ece0', { room: 'bakery', tone: '#d9c39a', mull: '#7a1a2a' }, '米白门头酒红圆标英文，玻璃里一排排面包架，夹子托盘自取'),
  好利来: L('glass', '#f2f2f0', { room: 'bakery', tone: '#efe8dc', mull: '#bcbcb8' }, '白/浅灰现代门面红字，店里白，蛋糕柜亮着'),
  克莉丝汀: L('glass', '#4a2a6a', { room: 'bakery', tone: '#d9c39a' }, '紫色门头白金字，店里面包架'),
  巴黎贝甜: L('glass', '#1f2c4a', { room: 'bakery', tone: '#d9c39a', x: ['seats'] }, '藏青门头白字，店里面包架和几张小桌'),
  鲍师傅: L('kiosk', '#e8b83a', { w: 4.5, glass: 'clear', room: 'bakery', x: ['queue'] }, '金黄门头深棕毛笔字，柜台临街卖肉松小贝，门口排队的栏杆'),
  泸溪河: L('glass', '#1f4a2c', { room: 'bakery', tone: '#c8a878', mull: '#1f4a2c' }, '墨绿门头金色书法字，中式木格，柜台上一盘盘桃酥'),
  采芝斋: L('trad', 'wood', { top: ['eave'], x: ['lanterns'], room: 'shelves', tone: '#d8c8a8', w: 9.75 }, '观前街老楼：黑漆匾金字，红灯笼，柜台上一盒盒苏式糖果'),
  // (2024 照片 gq_commons_04, 观前街 72 号：2020 改造后是玻璃门面，上面黑匾金字，店里亮的糕点柜；原来的木门面老式柜台已没有，ISSUES B233。)
  苏州稻香村: L('glass', '#1b1d1c', { room: 'bakery', tone: '#d9c39a', mull: '#1b1d1c' }, '玻璃门面，上面黑匾金字，店里糕点柜亮着'),
  叶受和: L('trad', 'wood', { top: ['eave'], x: ['lanterns'], room: 'bakery' }, '观前街老楼，黑匾白字，红灯笼'),
  黄天源: L('trad', 'wood', { top: ['eave'], x: ['lanterns'], room: 'bakery' }, '枣红匾金字，木门面，红灯笼，柜台上一笼笼糕团'),
  乾生元: { ...OLD, room: 'bakery', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },
  满记甜品: L('glass', '#3a2418', { room: 'cafe', tone: '#d8c8a8' }, '深棕门头米黄字，店里浅色卡座'),
  海伦司小酒馆: L('glass', '#141414', { room: 'bar', tone: '#3a2418', x: ['neon', 'seats'] }, '黑门面，红色霓虹手写英文，店里暗、长木桌，门口外摆'),
  三万昌: L('trad', '#f2efe8', { top: ['eave'], glass: 'stained', room: 'tea', w: 9.75 }, '玄妙观对面白墙两层老楼，红格子窗，黑匾白字'),
  品芳: { ...OLD, room: 'tea', look: '平江路上的老茶馆，照苏州老字号的通用样子：黑漆金字匾，木门面' },

  // ---------- 便利店、超市 ----------
  全家: L('glass', '#ffffff', { mull: '#9a9c9e', glass: 'clear', room: 'shelves', tone: '#f4f3ee' },
    '门头上沿一道粗绿条、下沿一道蓝条，中间白底，蓝色店名不大、偏一边；整面玻璃，店里白光最亮，货架、冷柜一眼看到底；门口一个冰淇淋筒模型（百度全景 2022 人民路、2019 白塔东路）'),
  '7-Eleven': L('glass', '#ffffff', { mull: '#9a9c9e', glass: 'poster', room: 'shelves', tone: '#f4f3ee' }, '门头白底，橙绿红三道横条，整面玻璃，店里白光、货架'),
  罗森: L('glass', '#ffffff', { mull: '#0063b2', glass: 'poster', room: 'shelves', tone: '#f4f3ee', top: ['band', '#0063b2'] }, '蓝门头白字牛奶罐标（换成字），蓝白条，玻璃里货架'),
  好德: L('glass', '#ffffff', { mull: '#1f4fa0', glass: 'poster', room: 'shelves', tone: '#f4f3ee' }, '蓝白横条门头，蓝底白字红英文，玻璃上贴海报'),
  可的: L('glass', '#ffffff', { mull: '#0a8a3a', glass: 'poster', room: 'shelves', tone: '#f4f3ee' }, '白门头带绿横条，玻璃里货架'),
  美宜佳: L('glass', '#ffffff', { mull: '#c8161d', glass: 'poster', room: 'shelves', tone: '#f4f3ee' }, '红门头白字白圆 M 标，小便利店'),
  华润万家: L('glass', '#ffffff', { w: 13, mull: '#1f4a2c', room: 'shelves', x: ['carts'] }, '墨绿门头白字彩色标，宽大的玻璃门面，门口一排购物车'),
  永辉超市: L('glass', '#f2f0ea', { w: 13, mull: '#c8161d', room: 'shelves', x: ['carts'] }, '红门头白字红圆标，宽门面，门口购物车'),
  大润发: L('glass', '#ffffff', { w: 13, room: 'shelves', x: ['carts'] }, '白门头红字红标，宽门面，门口购物车'),
  家乐福: L('glass', '#ffffff', { w: 13, mull: '#0b4aa8', room: 'shelves', x: ['carts'] }, '白门头蓝字红蓝箭头标，宽门面'),
  盒马鲜生: L('glass', '#0a5ac8', { w: 13, mull: '#0a5ac8', room: 'shelves', tone: '#eef2f6' }, '蓝门面白字河马标（换成字），玻璃里海鲜水箱和货架'),
  苏果超市: L('glass', '#ffffff', { w: 9.75, room: 'shelves' }, '红门头白字绿红标，社区超市'),
  世纪联华: L('glass', '#ffffff', { w: 9.75, room: 'shelves' }, '红门头白字（没核到图）'),
  美罗超市: L('glass', '#ffffff', { w: 9.75, room: 'shelves' }, '苏州本地商场里的超市（没核到图）'),
  钱大妈: L('open', '#ffffff', { room: 'shelves', tone: '#f2efe8', x: ['crates'] }, '红门头白字「不卖隔夜肉」，敞开门面，肉柜和菜筐摆到门口'),
  百果园: L('open', '#ffffff', { room: 'shelves', tone: '#f2efe8', x: ['crates'] }, '绿门头白字果形标，水果一筐筐摆到门口'),
  鲜丰水果: L('open', '#ffffff', { room: 'shelves', tone: '#f2efe8', x: ['crates'] }, '亮绿门头白字笑脸标，水果一筐筐摆到门口'),
  零食很忙: L('glass', '#ffd400', { mull: '#141414', room: 'shelves', tone: '#fff6d0' }, '整个门面亮黄，黑字；店里黄白、货架堆满零食'),
  赵一鸣零食: L('glass', '#ffffff', { mull: '#c8161d', room: 'shelves', tone: '#fdf2ee' }, '红门头白字，店里亮、货架堆满零食'),
  良品铺子: L('glass', '#ffffff', { room: 'shelves', tone: '#f6eee8' }, '红门头白字英文，店里一格格零食'),
  三只松鼠: L('glass', 'wood', { room: 'shelves', tone: '#d8b890' }, '棕色木门头，橙白字，松鼠卡通（这里不画）'),
  来伊份: L('glass', '#ffffff', { room: 'shelves', tone: '#f6eee8' }, '橙红门头白字英文，店里零食柜'),

  // ---------- 百货 ----------
  名创优品: L('glass', '#ffffff', { w: 9.75, mull: '#c8161d', room: 'shelves', tone: '#f8f6f2', glass: 'poster' }, '红门头白字英文加中文，白框整面玻璃，店里最亮，货架白色'),
  无印良品: L('glass', '#ece6da', { w: 9.75, mull: '#6a5040', room: 'shelves', tone: '#c8b090' }, '酒红方块白字，门面浅木和米白，店里原木货架'),
  KKV: L('glass', '#ffd400', { w: 9.75, mull: '#141414', room: 'shelves', tone: '#fff2b8' }, '亮黄门面黑色大字母，店里一整面墙彩色商品'),
  屈臣氏: L('glass', '#ffffff', { mull: '#00a19a', room: 'shelves', tone: '#f2f6f4', glass: 'poster' }, '青绿门头白字，玻璃上贴化妆品海报'),
  丝芙兰: L('glass', '#141414', { piers: ['stripes', '#141414', '#ffffff'], room: 'shelves', tone: '#2a2a2a' }, '黑白竖条门框，黑门头白字，店里黑底灯光亮'),
  调色师: L('glass', '#ffffff', { mull: '#f07a6a', room: 'shelves', tone: '#fbeeee' }, '珊瑚粉门头白字，店里一格格彩妆'),
  孩子王: L('glass', '#ffffff', { w: 9.75, room: 'shelves', tone: '#f6f6ee' }, '白门头，绿粉英文加中文，店里彩色货架（门面不画小孩）'),
  晨光文具: L('glass', '#ffffff', { mull: '#c8161d', room: 'shelves', tone: '#f6f2ee' }, '红门头白字 M&G，店里一排排文具'),
  新华书店: L('glass', '#ffffff', { w: 9.75, mull: '#8e1f1a', room: 'books', tone: '#c8a878' }, '红门头白字英文（不仿原来的题字字体），店里书架'),
  西西弗书店: L('glass', '#5a1414', { glass: 'arches', mull: '#5a1414', room: 'books', tone: '#6a4a30' }, '深红门面，拱形窗深红框，金白欧式字，店里木书架、暖光'),
  古吴轩书店: L('glass', '#f2efe8', { room: 'books', tone: '#8a6a48' }, '观前街本地老书店（没核到图）'),
  宝岛眼镜: L('glass', '#ffffff', { room: 'shelves', tone: '#f6f6f2' }, '白门头红色粗宋红方标，店里白、一排镜架'),
  吴良材眼镜: L('glass', '#1f2c4a', { room: 'shelves', tone: '#f2f0ea' }, '藏青门头白字，店里镜架'),
  老百姓大药房: L('glass', '#ffffff', { mull: '#1f4fa0', room: 'shelves', x: ['cross'] }, '蓝门头白字（是蓝不是绿），玻璃上贴药品广告，门口绿十字灯箱'),
  益丰大药房: L('glass', '#ffffff', { mull: '#2f8a3e', room: 'shelves', x: ['cross'] }, '绿门头白字英文绿十字'),
  大参林: L('glass', '#ffffff', { mull: '#2f8a3e', room: 'shelves', x: ['cross'] }, '绿门头白黄字白十字'),
  一心堂: L('glass', '#ffffff', { room: 'shelves', top: ['band', '#2f8a3e'], x: ['cross'] }, '白门头红字，底部一道绿条'),
  海王星辰: L('glass', '#ffffff', { mull: '#1f4fa0', room: 'shelves', x: ['cross'] }, '蓝门头白字加黄色块「健康药房」'),
  雷允上: L('trad', '#f2efe8', { top: ['eave'], room: 'shelves', tone: '#a07a50' }, '苏州老字号：白墙老楼，黑匾金字，深木药柜'),
  迪卡侬: L('glass', '#ffffff', { w: 13, mull: '#0b5aa8', room: 'clothes', tone: '#e8eef4', glass: 'dress' }, '蓝门头白字，宽大门面，玻璃里自行车、帐篷'),
  苹果: L('box', '#d8d8d6', { w: 13, room: 'tables', tone: '#efece6', glass: 'clear' }, '整面落地大玻璃，没有招牌，玻璃上方一道浅灰石材，只有一个发光的标（这里换成梨）；店里浅木长桌一排排摆着手机电脑'),
  小米之家: L('glass', '#ffffff', { w: 9.75, mull: '#bcbcb8', room: 'tables', tone: '#f2f2f0' }, '白门头橙色方圆标，整面玻璃，店里白、长桌摆手机家电'),
  OPPO: L('glass', '#ffffff', { mull: '#bcbcb8', room: 'tables', tone: '#f2f2f0', glass: 'poster' }, '绿门头白字，玻璃上贴手机大海报，店里白桌'),
  vivo: L('glass', '#ffffff', { mull: '#bcbcb8', room: 'tables', tone: '#f2f2f0', glass: 'poster' }, '蓝门头白字，玻璃上贴手机大海报'),
  荣耀: L('glass', '#ffffff', { mull: '#1c1c1c', room: 'tables', tone: '#f2f2f0', glass: 'poster' }, '黑门头白字，店里白桌'),
  三星: L('glass', '#ffffff', { mull: '#1c1c1c', room: 'tables', tone: '#f2f2f0' }, '蓝门头白字，店里白桌'),
  苏宁易购: L('glass', '#1f2c5a', { w: 13, room: 'tables', tone: '#eef0f2' }, '藏蓝门面白黄字，黄色狮子标（换成字），宽门面'),
  国美电器: L('glass', '#141414', { w: 13, room: 'tables', tone: '#eef0f2' }, '黑门头白字红标，宽门面'),

  // ---------- 服装 ----------
  优衣库: L('glass', '#f6f5f2', { w: 13, mull: '#bcbcb8', room: 'clothes', tone: '#f2f0ea', glass: 'dress' }, '白墙，左上两块红方块（写字的红方块，不仿原标），整面落地玻璃，橱窗里站着几个白色模特'),
  ZARA: L('glass', '#d8d0c0', { w: 13, mull: '#2a2a2a', room: 'clothes', tone: '#e8e2d8', glass: 'dress' }, '米色石材门面，黑色衬线字母，大橱窗里一排模特'),
  'H&M': L('glass', '#ffffff', { w: 13, mull: '#bcbcb8', room: 'clothes', tone: '#f2f0ea', glass: 'dress' }, '白门面红色手写字母，大橱窗'),
  GAP: L('glass', '#ffffff', { w: 9.75, room: 'clothes', glass: 'dress' }, '藏青方块白字，白门面'),
  UR: L('glass', '#141414', { w: 9.75, room: 'clothes', glass: 'dress' }, '黑门头白字，大橱窗'),
  美特斯邦威: L('glass', '#ffffff', { room: 'clothes', glass: 'dress' }, '藏青门头白字英文'),
  森马: L('glass', '#ffffff', { room: 'clothes', glass: 'dress' }, '黑门头白字（也有白底黑字）'),
  以纯: L('glass', '#2a2a2a', { room: 'clothes', glass: 'dress' }, '深灰黑门头白字，极简'),
  真维斯: L('glass', '#ffffff', { room: 'clothes', glass: 'dress' }, '宝蓝门头白字蓝框标'),
  太平鸟: L('glass', '#141414', { room: 'clothes', glass: 'dress' }, '黑门头白字，极简'),
  班尼路: L('glass', '#ece9e3', { room: 'clothes', glass: 'dress' }, '白/浅灰门头，红框白字标'),
  海澜之家: L('glass', '#1f2c4a', { room: 'clothes', glass: 'dress', tone: '#e8e0d0' }, '藏青门面金黄字，店里一格格叠好的衬衫'),
  雅戈尔: L('glass', '#2a1f18', { room: 'clothes', glass: 'dress' }, '深棕黑门头金白字'),
  七匹狼: L('glass', '#141414', { room: 'clothes', glass: 'dress' }, '黑门头白色狼标加字'),
  劲霸男装: L('glass', '#2a2a2a', { room: 'clothes', glass: 'dress' }, '黑灰门头白字红 X'),
  巴拉巴拉: L('glass', '#ffd400', { room: 'clothes', tone: '#fff6d0' }, '亮黄门面藏青字（门面不画小孩）'),
  红豆居家: L('glass', '#ffffff', { room: 'clothes' }, '白门头红字'),
  都市丽人: L('glass', '#ffffff', { room: 'clothes', tone: '#fbeef2' }, '玫粉门头白字花标'),
  波司登: L('glass', '#1f2c4a', { room: 'clothes', glass: 'dress' }, '藏青黑门头白毛笔字英文'),
  恒源祥: L('glass', '#ffffff', { room: 'clothes' }, '白底红字或红底白字'),
  鸭鸭: L('glass', '#ffffff', { room: 'clothes' }, '没核到图'),
  耐克: L('glass', '#141414', { w: 9.75, room: 'shoes', tone: '#2a2a2a', glass: 'dress' }, '黑门面白色对勾（换成字），店里黑、一面墙的鞋'),
  阿迪达斯: L('glass', '#141414', { w: 9.75, room: 'shoes', tone: '#2a2a2a', glass: 'dress' }, '黑门面白色三道杠（换成字），一面墙的鞋'),
  李宁: L('glass', '#ece9e3', { w: 9.75, room: 'shoes', tone: '#e8e6e0', glass: 'dress' }, '白/浅灰门头红字红标（不学「中国李宁」），店里白'),
  安踏: L('glass', '#141414', { room: 'shoes', glass: 'dress' }, '黑或白门头红标，极简'),
  特步: L('glass', '#141414', { room: 'shoes' }, '黑门头红 X 白字'),
  鸿星尔克: L('glass', '#141414', { room: 'shoes' }, '黑门头白字红白标'),
  '361°': L('glass', '#ffffff', { room: 'shoes' }, '橙门头白字'),
  斐乐: L('glass', '#1f2c4a', { room: 'clothes', glass: 'dress' }, '藏青门头白字红点缀'),
  百丽: L('glass', '#f2ece0', { room: 'shoes', tone: '#efe8dc' }, '米白门头红框标，店里一排女鞋'),
  回力: L('glass', '#ffffff', { room: 'shoes' }, '红门头白字加 1927，店里一墙白球鞋'),
  飞跃: L('glass', '#ffffff', { room: 'shoes' }, '白门头蓝红标'),
  红蜻蜓: L('glass', '#ffffff', { room: 'shoes' }, '酱红门头白字英文'),
  斯凯奇: L('glass', '#ffffff', { room: 'shoes' }, '藏青门头白字'),
  达芙妮: L('glass', '#ffffff', { room: 'shoes' }, '没核到图（这几年多数关了）'),

  // ---------- 金店 ----------
  周大福: L('wall', '#7a1414', { room: 'gold' }, '深红门面白金字英文，一扇玻璃门，橱窗和柜台金光闪闪'),
  老凤祥: L('wall', '#5a1414', { room: 'gold', w: 9.75 }, '酱红/黑门头金字凤凰标，金碧辉煌，柜台一排'),
  周生生: L('wall', '#ece6da', { room: 'gold' }, '米白浅灰门面深红字，简洁'),
  六福珠宝: L('wall', '#2a1f18', { room: 'gold' }, '深棕黑门头白金字英文'),
  老庙黄金: L('wall', '#7a1414', { room: 'gold' }, '深红门头金字圆标'),
  周大生: L('wall', '#7a1414', { room: 'gold' }, '酱红门头白字英文'),
  谢瑞麟: L('wall', '#4a4440', { room: 'gold' }, '深灰棕门头白字，极简'),
  潮宏基: L('wall', '#5a3a24', { room: 'gold' }, '深棕古铜门头白金字，米色店内'),
  恒孚银楼: L('wall', '#7a1414', { room: 'gold', w: 9.75 }, '观前街口的老银楼：酱红门面金字'),
  金至尊: L('wall', '#141414', { room: 'gold' }, '黑门头金字英文'),
  亨得利: L('wall', '#3a3a3a', { room: 'gold', tone: '#e8e6e0' }, '观前街：深灰门头金白字英文，玻璃柜台里摆手表'),
  乾泰祥: L('arcade', '#f2efe8', { w: 13, room: 'clothes', tone: '#d8c6a8' }, '观前街：青瓦披檐和白方柱的两层骑楼，柱子后面是绸布柜台'),
  张小泉: { ...OLD, room: 'shelves', look: '老字号，照苏州老字号的通用样子：黑漆金字匾，木门面' },

  // ---------- 电动车、汽修 ----------
  雅迪: L('open', '#141414', { w: 9.75, room: 'bikes', x: ['bikes'] }, '黑门头白字橙金 Y 标，卷帘门拉起，一排电瓶车摆到门口'),
  爱玛: L('open', '#ffffff', { w: 9.75, room: 'bikes', x: ['bikes'] }, '白门头品红字，电瓶车摆到门口'),
  小牛电动: L('glass', '#c8161d', { room: 'bikes', tone: '#eeeeec' }, '红门头白字，玻璃店面，里面电动车像手机店一样摆'),
  九号: L('glass', '#ffffff', { room: 'bikes', tone: '#eeeeec' }, '白门头红黑字，玻璃店面'),
  台铃: L('open', '#ffffff', { room: 'bikes', x: ['bikes'] }, '红门头白字 T 标，电瓶车摆到门口'),
  绿源: L('open', '#1f2a1f', { room: 'bikes', x: ['bikes'] }, '墨绿门头绿字绿标，电瓶车摆到门口'),
  途虎养车: L('open', '#ffffff', { w: 9.75, room: 'bikes', tone: '#d8d8d4' }, '红门头白字虎标，两扇大卷帘门，里面举升机'),

  // ---------- 生活服务 ----------
  永琪美容美发: L('glass', '#f2f0ea', { room: 'salon', x: ['pole'] }, '白/浅灰门头红毛笔字，玻璃里一排镜子和椅子，门口转灯'),
  福奈特: L('glass', '#ffffff', { room: 'clothes', tone: '#eef4f6', glass: 'film' }, '青蓝门头白字橙色 O，玻璃里挂着一排洗好的衣服'),
  菜鸟驿站: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '中蓝门头白字鸟标（换成字），店里一排排货架堆满快递，门口也堆'),
  顺丰速运: L('glass', '#141414', { room: 'parcels', tone: '#e8e6e0' }, '黑门头白字 SF 标，店里柜台和纸箱'),
  中通快递: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '宝蓝门头白字，快递堆到门口'),
  圆通速递: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '紫门头白字橙标，快递堆到门口'),
  韵达快递: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '黄门头黑字黑星标'),
  申通快递: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '橙门头白字灰条'),
  极兔速递: L('open', '#ffffff', { room: 'parcels', x: ['crates'] }, '红门头白字'),
  海马体照相馆: L('glass', '#ffffff', { room: 'lobby', tone: '#eef0ee', glass: 'poster' }, '深青门头白字英文，店里白、一排化妆镜，玻璃上贴证件照样片'),
  链家: L('glass', '#ffffff', { mull: '#0a8a3a', room: 'office', glass: 'listings' }, '绿门头白字，玻璃上贴满一张张房源，里面一排桌子电脑'),
  我爱我家: L('glass', '#ffffff', { mull: '#ffd400', room: 'office', glass: 'listings' }, '黄门头蓝字蓝房子标，玻璃上贴房源'),
  德佑: L('glass', '#ffffff', { mull: '#c8161d', room: 'office', glass: 'listings' }, '红门头白字，玻璃上贴房源'),
  中原地产: L('glass', '#ffffff', { mull: '#c8161d', room: 'office', glass: 'listings' }, '红门头白字，玻璃上贴房源'),
  瑞鹏宠物医院: L('glass', '#ffffff', { room: 'lobby', tone: '#eef4ee', glass: 'poster' }, '绿门头白黄字，店里白，前台和候诊椅'),

  // ---------- 银行 ----------
  招商银行: L('bank', 'stone', { x: ['atm'] }, '红门头白字标，灰色石材柱子，玻璃门，旁边一间 24 小时自助银行'),
  交通银行: L('bank', 'stone', { x: ['atm'] }, '宝蓝门头白色书法字英文和标，石材门面'),
  兴业银行: L('bank', 'stone', { x: ['atm'] }, '白/浅灰门头藏蓝字蓝标'),
  浦发银行: L('bank', 'stone', { x: ['atm'] }, '藏青门头白字红白标'),
  平安银行: L('bank', 'stone', { x: ['atm'] }, '橙门头白字（只写银行名）'),
  苏州银行: L('bank', 'stone', { x: ['atm'] }, '白/浅灰门头绿色书法字绿标'),
  江苏银行: L('bank', 'stone', { x: ['atm'] }, '白/浅灰门头蓝色书法字蓝标'),
  南京银行: L('bank', 'stone', { x: ['atm'] }, '白门头红字红花标'),
  宁波银行: L('bank', 'stone', { x: ['atm'] }, '白门头橙金字橙标'),
  广发银行: L('bank', 'stone', { x: ['atm'] }, '白门头红字红三角标'),
  苏州农商银行: L('bank', 'stone', { x: ['atm'] }, '白门头红字红标'),

  // ---------- 酒店 ----------
  如家酒店: L('hotel', '#1f2c4a', {}, '新形象：藏青黑门头白字，玻璃门进去是小前台'),
  汉庭酒店: L('hotel', '#ece9e3', {}, '蓝门头白字标，白墙，小门廊'),
  '7天酒店': L('hotel', '#f7c600', {}, '整栋楼刷亮黄，蓝字蓝方黄「7」标'),
  锦江之星: L('hotel', '#2a2a2a', {}, '黑/深灰门头白字英文'),
  格林豪泰: L('hotel', '#1f3a2c', {}, '墨绿门头白字英文'),
  全季酒店: L('hotel', 'wood', { tone: '#8a6a48' }, '深棕黑门头白字，暖木中式门廊'),
  亚朵酒店: L('hotel', '#141414', { tone: '#8a6a48' }, '黑门头白字英文，暖木大堂'),
  桔子酒店: L('hotel', '#1f2c4a', {}, '黑/藏青门头橙字'),
  维也纳酒店: L('hotel', '#a8844a', { tone: '#c8a46a' }, '金棕欧式门面，金字皇冠标，门口罗马柱'),
  丽枫酒店: L('hotel', '#3a2a4a', {}, '深紫门头薰衣草紫字'),

  // ---------- 文娱、教育 ----------
  好乐迪KTV: L('wall', '#1c1622', { x: ['neon'] }, '深色门面，红黄霓虹英文加中文'),
  钱柜KTV: L('wall', '#2a1830', { x: ['neon'] }, '紫黑门面，金色和彩色霓虹'),
  唱吧麦颂KTV: L('glass', '#ffffff', { room: 'dark', x: ['neon'] }, '红门头白字，小门店，玻璃里是走廊和包房门'),
  网鱼网咖: L('glass', '#141414', { room: 'dark', glass: 'film' }, '黑门头白字蓝白鱼标，玻璃贴膜，里面一排排发蓝光的屏'),
  万达影城: L('wall', '#141414', { room: 'dark', x: ['neon'] }, '黑门头金字英文，蓝色 IMAX 字样，门口海报灯箱'),
  大玩家: L('glass', '#ff4fa3', { room: 'dark', x: ['neon'] }, '五彩卡通门头，玻璃里一排排发亮的机台和娃娃机'),
  乐刻健身: L('glass', '#141414', { room: 'gym', glass: 'clear' }, '黑/白门头，橙红字加紫色闪电标，玻璃里跑步机'),
  超级猩猩: L('glass', '#141414', { room: 'gym', tone: '#ffd400' }, '黑门头黄白字，玻璃里店内一片亮黄'),
  新东方: L('glass', '#ffffff', { room: 'class', glass: 'poster' }, '墨绿青绿门头白字，玻璃上贴招生海报'),
  学而思: L('glass', '#ffffff', { room: 'class', glass: 'poster' }, '白门头红字彩色点标'),
};

/** The whole shopfront of one chain (an item of allShopfronts()): the trade's defaults, then the chain's own. */
export function faceOf(d) {
  const base = D[d.kind] ?? D.restaurant;
  const own = FACES[d.real];
  const trad = d.door === 'lattice' || (d.awn === 'tile' && !own);
  const f = { w: 6.5, glass: 'clear', x: [], ...(trad ? { ...base, ...OLD, room: base.room } : base), ...(own ?? {}) };
  if (!f.mull) f.mull = d.frame ?? '#3a3a3a';
  if (!f.clad) f.clad = d.wall ?? '#d9d4cb';
  if (!f.tone) f.tone = '#d9d4cb';
  // The chain's sign props (lanterns, neon, umbrella…) show on its face too.
  const fromSign = { lanterns: 'lanterns', neon: 'neon', stools: 'stools', umbrella: 'seats', tables: 'seats', plants: 'plants', cross: 'cross', atm: 'atm', bikes: 'bikes', pole: 'pole', crates: 'crates', steamer: 'steamer', grill: 'grill', lightbox: 'aframe' };
  f.x = [...new Set([...(f.x ?? []), ...(d.props ?? []).map((p) => fromSign[p]).filter(Boolean)])];
  f.own = !!own;
  return f;
}
