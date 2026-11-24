// Lists of streetFurniture.mjs (a part of the build, scripts/gen/): data only, moved out of the part's code (generator-split.md
// 第一步第 5 条). The part imports them; they are part of the generator's code (meta.build.code) like any import.

export const POLE_STREETS = new Set([
  '北园路', '白塔东路', '西北街', '乌鹊桥路', '吉庆街', '相王路', '北仓街', '园林路', '民治路', '东二路', '西二路', '阊门西街',
  '专诸巷', '南石皮弄', '汤家巷', '吴趋坊', '星桥巷', '新春巷', '宝城桥街', '普福寺路', '带城桥下塘', '钮家巷', '古吴路', '前庙巷',
  '新桥巷', '建新巷', '阊门横街', '河沿街', '曹家巷', '侍其巷', '西善长巷', '曹胡徐巷', '史家巷', '庙堂巷', '瓣莲巷', '富郎中巷',
  '梵门桥弄', '盛家带', '潘儒巷', '宝林寺前', '天薇巷', '大石头巷', '长洲路', '马医科', '地方弄', '仓米巷', '包衙前', '闾邱坊巷',
  '西百花巷', '三茅观巷', '装驾桥巷', '养蚕里西弄', '宋仙洲巷', '大王家巷', '刘家浜', '传芳巷', '望星桥北堍', '养蚕里中弄', '桥湾街',
  '张思良巷', '韩衙庄', '由巷', '施林巷', '狮林寺巷', '元和路', '体育场路', '甲辰巷', '骆驼桥浜', '皇宫后', '高师巷', '沧浪亭街',
  '混堂巷', '马大箓巷', '寿宁弄', '东小桥弄', '张家巷', '东百花巷', '百步街', '小教场', '莲目巷', '幽兰巷', '大新巷', '花驳巷',
  '殿基巷', '桑叶弄', '巷门里', '长春巷', '狮子林巷', '花街巷', '皇废基', '洋环路', '西瓦爿弄',
]);

// (干将东路's pavements too between 宫巷 and 公园路, E6 sweep 全景 2021-22, B115.)
// (B116, the first ten cells again: 临顿路 2019, 中街路 2020, 干将西路 2021, 皮市街 2019, 旧学前 2019 too.)
export const LIGHTBOXES = [['十全街', 8, 85], ['景德路', 9, 55], ['凤凰街', 9, 55], ['干将东路', 9, 70], ['临顿路', 9, 60], ['中街路', 9, 70], ['干将西路', 9, 80], ['皮市街', 9, 90], ['旧学前', 9, 90]];

// The wooden box bins of 观前街 and the streets off it (pedestrian streets round 玄妙观), every 50 m down each side;
// and granite-and-timber benches every 40 m, staggered side to side, 1.6 m in from the shopfronts (观前街 2016 has
// rows of them down the middle band's edges: ISSUES B96).
export const GUANQIAN = new Set(['观前街', '太监弄', '宫巷', '大成坊', '北局', '东脚门', '西脚门', '第一天门', '碧凤坊']);
