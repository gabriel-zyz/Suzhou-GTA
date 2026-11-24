// Lists of setUp.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

// Landmark patches, shrunk less than ordinary blocks (see patchScale). Rects are in full-size map metres.
export const PATCHES = [
  { id: 'zzy', name: '拙政园·苏州博物馆·狮子林', members: ['拙政园', '太平天国忠王府', '苏州博物馆', '苏州园林博物馆', '狮子林', '苏州民俗博物馆'], pad: 20 },
  { id: 'oy', name: '耦园', members: ['耦园'], pad: 35 },
  { id: 'gq', name: '玄妙观', rect: [30, 230, 240, 470] },
  { id: 'bst', name: '北寺塔', members: ['北寺塔', '苏州丝绸博物馆', '张士诚纪功碑'], pad: 45 },
  { id: 'cm', name: '阊门', members: ['阊门'], pad: 60 },
  { id: 'yp', name: '艺圃', members: ['艺圃'], pad: 30 },
  { id: 'wfy', name: '五峰园', members: ['五峰园'], pad: 25 },
  { id: 'hx', name: '环秀山庄', members: ['环秀山庄'], pad: 30 },
  { id: 'yy', name: '怡园·过云楼', members: ['怡园', '过云楼陈列馆'], pad: 30 },
  { id: 'st', name: '双塔', members: ['双塔'], pad: 25 },
  { id: 'ws', name: '网师园', members: ['网师园'], pad: 30 },
  { id: 'cl', name: '沧浪亭·可园·文庙', members: ['沧浪亭', '可园', '苏州文庙', '府学碑', '泮池'], pad: 40 },
  { id: 'wl', name: '开元寺无梁殿', members: ['开元寺无梁殿'], pad: 40 },
  { id: 'pm', name: '盘门·瑞光塔·吴门桥', members: ['盘门', '瑞光塔'], pad: 50 },
  { id: 'xm', name: '胥门·万年桥', members: ['胥门', '万年桥'], pad: 60 },
  { id: 'xc', name: '相门·城墙博物馆', rect: [1430, 140, 1600, 340] },
];

// Historic streets kept whatever the spacing filter says.
export const KEY_STREETS = new Set([
  '平江路', '观前街', '十全街', '桃花坞大街', '山塘街', '临顿路', '仓街', '大儒巷', '钮家巷', '悬桥巷', '中张家巷', '醋库巷',
  '东北街', '西北街', '学士街', '景德路', '东中市', '西中市', '道前街', '十梓街', '凤凰街', '养育巷', '公园路', '五卅路',
  '东大街', '西大街', '白塔东路', '白塔西路', '干将东路', '干将西路', '人民路', '齐门路', '北园路', '南门路', '宫巷', '皮市街',
  // 人民商场's street on its west side, from 观前街 down past 北局 (百度全景 2016, 2019).
  '邵磨针巷',
]);
