// 地标分级 (用户 11-16, ISSUES T57, docs/landmarks.md): where the game must look like the real place, by tier.
//   一级 ≥90%、二级约 75%、三级约 60%：范围里现实表、路面表的每一项都硬查（rowGrade.mjs）。
//   四级约 45–50%（公共设施，街坊认得的）：只是名单，核对同非地标（只硬查空地和路的事实）。
// 非地标只要大致像，硬性的只有「有房子不能是空地」和路的事实（单行、车道数、步行街、路面类型）。
// Positions are the compact map's (the game's x, y), from the 11-16 survey (地标分级草案). Not in the 600 tables: a
// column there would change every table's hash and stale every verdict (口径改法 §2).
// Left out: 山塘街 (一级，在可玩范围外，待办①), 十全街 and 道前街 (三级待定), 老字号 (not landmarks, 用户 11-16), and the
// 21 places with no position (待查, 待办③).
// The generator reads it too since 丁1c (B170): the lane walls (laneWalls.mjs) stay out of the ranges. A change to the
// list or the reaches is a change to the generator (buildStamp.mjs), and the map has to be made again.

import { streetKey } from './frontageTable.mjs';

/** How far a range reaches, m on the compact map — fixed before any row was looked at (T57). */
export const REACH = {
  // A street: from its middle line — its pavements, the first row both sides and the first ~15 m of each lane mouth.
  street: 25,
  // A compound with an outline (a named green, a courtyard): its walls, gate and the street in front to the far pavement.
  outline: 25,
  // A city wall: the wall, its foot and the walk along it.
  wall: 15,
};
// Circles (at: [x, y, r]): a compound without an outline r 50 round its middle and r 30 round its gate; a tower, gate,
// bridge or single building r 30.

/**
 * Tiers 1–3 with ranges: { name, tier, street?: [names], green?: [names], poly?: [[x, y]...], at?: [[x, y, r]...],
 * walls?: true, where?: text (no range: listed only) }.
 */
export const LANDMARKS = [
  // 一级（用户 11-16 点名；山塘街暂缓，待办①）
  { name: '观前街', tier: 1, street: ['观前街'] },
  { name: '平江路', tier: 1, street: ['平江路'] },
  { name: '苏州博物馆', tier: 1, at: [[137, 881, 50], [158, 826, 30]] },
  { name: '拙政园', tier: 1, green: ['拙政园'], at: [[240, 849, 30]] },
  { name: '狮子林', tier: 1, green: ['狮子林'], at: [[270, 688, 30]] },
  { name: '玄妙观', tier: 1, poly: [[62, 115], [111, 122], [102, 182], [53, 175]], at: [[86, 113, 30]] },
  { name: '北寺塔', tier: 1, at: [[-261, 817, 50], [-248, 754, 30]] },
  { name: '盘门景区', tier: 1, green: ['盘门景区'], at: [[-430, -1325, 30], [-272, -1193, 30], [-248, -1195, 30], [-395, -1378, 32]] },
  // 二级
  { name: '沧浪亭', tier: 2, green: ['沧浪亭'], at: [[49, -864, 30]] },
  { name: '网师园', tier: 2, green: ['网师园'], at: [[513, -755, 30]] },
  { name: '怡园', tier: 2, green: ['怡园'], at: [[-145, -94, 30]] },
  { name: '耦园', tier: 2, green: ['耦园'] },
  { name: '环秀山庄', tier: 2, green: ['环秀山庄'] },
  { name: '艺圃', tier: 2, green: ['艺圃'] },
  { name: '双塔', tier: 2, green: ['双塔'], at: [[471, -273, 30]] },
  { name: '苏州文庙', tier: 2, at: [[-66, -828, 50], [-45, -806, 30]] },
  { name: '太平天国忠王府', tier: 2, green: ['太平天国忠王府'] },
  { name: '阊门', tier: 2, at: [[-986, 354, 30]] },
  { name: '相门', tier: 2, at: [[808, 113, 30]] },
  { name: '太监弄、北局（人民商场、开明大戏院）', tier: 2, street: ['太监弄', '北局'] },
  { name: '宫巷（乐群社会堂、宫巷牌坊）', tier: 2, street: ['宫巷'] },
  { name: '苏州站南广场', tier: 2, at: [[-655, 1136, 80]] },
  // 三级
  { name: '金门', tier: 3, at: [[-936, 56, 30]] },
  { name: '平门', tier: 3, at: [[-644, 1025, 30]] },
  { name: '胥门', tier: 3, at: [[-622, -723, 30]] },
  { name: '娄门', tier: 3, at: [[747, 972, 30]] },
  { name: '城墙', tier: 3, walls: true },
  { name: '环古城河风貌带', tier: 3, where: '外城河两岸绿带（范围没法从数据直接取，先只列名）' },
  { name: '万年桥', tier: 3, at: [[-713, -655, 30]] },
  { name: '蟠龙桥', tier: 3, where: '外城河（数据里没有位置）' },
  { name: '人民桥廊桥', tier: 3, where: '外城河（数据里没有位置）' },
  { name: '方塔', tier: 3, at: [[765, -210, 30]] },
  { name: '甲辰巷砖塔', tier: 3, at: [[679, -137, 30]] },
  { name: '开元寺无梁殿', tier: 3, at: [[-349, -962, 30]] },
  { name: '城隍庙', tier: 3, at: [[-314, 161, 50]] },
  { name: '全晋会馆（中国昆曲博物馆）', tier: 3, at: [[549, 253, 50]] },
  { name: '评弹博物馆', tier: 3, at: [[527, 241, 50]] },
  { name: '圣约翰堂', tier: 3, at: [[707, -373, 30]] },
  { name: '使徒堂', tier: 3, at: [[-346, -363, 30]] },
  { name: '救世堂', tier: 3, at: [[-446, -51, 30]] },
  { name: '天主堂（杨家桥）', tier: 3, at: [[39, 366, 30]] },
  { name: '东吴大学旧址', tier: 3, at: [[820, -423, 50]] },
  { name: '织造署旧址', tier: 3, green: ['织造署旧址'], at: [[495, -551, 50]] },
  { name: '定慧寺', tier: 3, at: [[417, -248, 50]] },
  { name: '江苏巡抚衙门旧址', tier: 3, at: [[-160, -712, 50]] },
  { name: '可园', tier: 3, green: ['可园'] },
  { name: '五峰园', tier: 3, green: ['五峰园'] },
  { name: '柴园', tier: 3, green: ['柴园·苏州教育博物馆'] },
  { name: '朴园', tier: 3, green: ['朴园'] },
  { name: '詹氏花园', tier: 3, where: 'D4（数据里没有位置）' },
  { name: '苏州民俗博物馆', tier: 3, at: [[254, 744, 50]] },
  { name: '苏州园林博物馆', tier: 3, at: [[285, 877, 50]] },
];

/**
 * 四级：公共设施和街坊都认得的地方（地标分级草案第七节，去掉老字号和 21 处待查）。核对同非地标，这里只是名单：
 * { name, kind, at?: [x, y] (compact map), cell?, where? }.
 */
export const TIER4 = [
  { name: '苏州图书馆', kind: '图书馆', at: [-24, -535], cell: 'D7' },
  { name: '江苏省苏州中学', kind: '学校和校门', at: [-53, -746], cell: 'D8' },
  { name: '江苏省苏州第一中学（含苏州国际预科学校）', kind: '学校和校门', at: [272, -255], cell: 'E6' },
  { name: '草桥实验小学', kind: '学校和校门', at: [172, -238], cell: 'E6' },
  { name: '苏州市第三中学', kind: '学校和校门', at: [89, 607], cell: 'E3' },
  { name: '苏州敬文实验小学', kind: '学校和校门', at: [-122, 646], cell: 'D3' },
  { name: '姑苏区老年大学（庆元坊）', kind: '学校和校门', at: [-308, -21], cell: 'D5' },
  { name: '景范中学', kind: '学校和校门', at: [-338, 267], cell: 'C5' },
  { name: '景范中学西校区', kind: '学校和校门', at: [-411, 264], cell: 'C5' },
  { name: '苏州中学东校区', kind: '学校和校门', at: [69, -762], cell: 'E8' },
  { name: '苏州市第一初级中学', kind: '学校和校门', at: [323, 296], cell: 'F4' },
  { name: '姑苏区佩哲学校', kind: '学校和校门', at: [119, 379], cell: 'E4' },
  { name: '金阊培智学校', kind: '学校和校门', at: [-382, -9], cell: 'C5' },
  { name: '大儒中心小学', kind: '学校和校门', at: [419, 275], cell: 'F4' },
  { name: '第二十四中学', kind: '学校和校门', at: [-526, 555], cell: 'B3' },
  { name: '第二十四中学东校区', kind: '学校和校门', at: [-459, 581], cell: 'C3' },
  { name: '城东中心小学', kind: '学校和校门', at: [443, 696], cell: 'F3' },
  { name: '草桥实验小学分部', kind: '学校和校门', at: [614, -270], cell: 'G6' },
  { name: '平江实验学校', kind: '学校和校门', at: [574, 22], cell: 'G5' },
  { name: '东中市实验小学', kind: '学校和校门', at: [-556, 383], cell: 'B4' },
  { name: '桃坞中心小学', kind: '学校和校门', at: [-933, 706], cell: 'A3' },
  { name: '第四中学', kind: '学校和校门', at: [-858, 664], cell: 'A3' },
  { name: '苏州中新学校', kind: '学校和校门', at: [-874, 209], cell: 'A5' },
  { name: '学士中心小学', kind: '学校和校门', at: [-740, -53], cell: 'B6' },
  { name: '第十六中学', kind: '学校和校门', at: [-513, -75], cell: 'B6' },
  { name: '沧浪培智学校', kind: '学校和校门', at: [-557, -435], cell: 'B7' },
  { name: '平直实验小学', kind: '学校和校门', at: [107, -509], cell: 'E7' },
  { name: '平直实验小学（竹辉）', kind: '学校和校门', at: [330, -1020], cell: 'F9' },
  { name: '沧浪实验小学', kind: '学校和校门', at: [443, -483], cell: 'F7' },
  { name: '振华中学', kind: '学校和校门', at: [836, -713], cell: 'H8' },
  { name: '东大街小学', kind: '学校和校门', at: [-224, -957], cell: 'C9' },
  { name: '江苏省苏州艺术高级中学', kind: '学校和校门', at: [440, 956], cell: 'F2' },
  { name: '苏州卫生职业技术学院书院校区', kind: '学校和校门', at: [-153, -639], cell: 'D8' },
  { name: '姑苏区老年大学东区', kind: '学校和校门', at: [-253, -407], cell: 'D7' },
  { name: '苏州市老年体育大学', kind: '学校和校门', at: [57, -425], cell: 'E7' },
  { name: '苏大附一院（十梓街）', kind: '医院', at: [498, -404], cell: 'F7' },
  { name: '苏州市立医院本部', kind: '医院', at: [-163, -473], cell: 'D7' },
  { name: '苏州市立医院东区（白塔西路，表里叫北区门诊）', kind: '医院', at: [80, 538], cell: 'E3' },
  { name: '苏大附属儿童医院（景德路）', kind: '医院', at: [-549, 4], cell: 'B5' },
  { name: '苏州市第五人民医院', kind: '医院', at: [-158, -1207], cell: 'D10' },
  { name: '护理院（廖家巷）', kind: '医院', at: [-621, 780], cell: 'B3' },
  { name: '苏州口腔医院', kind: '医院', at: [-240, 279], cell: 'D5' },
  { name: '苏州市眼视光医院', kind: '医院', at: [-117, -688], cell: 'D8' },
  { name: '解放军第一〇〇医院', kind: '医院', at: [152, -825], cell: 'E8' },
  { name: '观前派出所（皮市街）', kind: '派出所、交警、消防站', at: [-33, 477], cell: 'D4' },
  { name: '沧浪派出所（大石头巷）', kind: '派出所、交警、消防站', at: [-217, -364], cell: 'D7' },
  { name: '因果巷消防站（现实表记作苏州市消防医院）', kind: '派出所、交警、消防站', at: [-128, 292], cell: 'D5' },
  { name: '桃花坞派出所（桃花坞大街）', kind: '派出所、交警、消防站', cell: 'B3', where: 'B3，表 x -1114..-1096' },
  { name: '交通警察大队（人民路）', kind: '派出所、交警、消防站', cell: 'D6', where: 'D6，表 y -507..-468' },
  { name: '平江派出所', kind: '派出所、交警、消防站', where: '百家巷 / F 列' },
  { name: '双塔派出所', kind: '派出所、交警、消防站', where: '相王弄 / G 列' },
  { name: '税务局（养育巷、花街巷两面）', kind: '政府机关', cell: 'C6', where: 'C6' },
  { name: '苏州市人才服务中心', kind: '政府机关', cell: 'C6', where: 'C6 干将西路' },
  { name: '平江街道为民服务中心（人民路）', kind: '政府机关', cell: 'D3/D4', where: 'D3、D4' },
  { name: '体育局（张果老巷）', kind: '政府机关', cell: 'D6', where: 'D6' },
  { name: '棚改办（金太史巷口）', kind: '政府机关', cell: 'D6', where: 'D6' },
  { name: '住建局（锦帆路、干将路口）', kind: '政府机关', cell: 'D6', where: 'D6' },
  { name: '城建档案馆、防震中心（锦帆路）', kind: '政府机关', cell: 'D6', where: 'D6' },
  { name: '住房保障管理中心（旧学前）', kind: '政府机关', cell: 'E4', where: 'E4' },
  { name: '妇联、侨联、台办大院（五卅路）', kind: '政府机关', cell: 'E6', where: 'E6' },
  { name: '体育总会大院（五卅路）', kind: '政府机关', cell: 'E6', where: 'E6' },
  { name: '人防办（公园路）', kind: '政府机关', cell: 'E6', where: 'E6' },
  { name: '浦发银行（人民路）', kind: '银行、邮政', at: [-173, 253], cell: 'D5' },
  { name: '中国银行（人民路察院场）', kind: '银行、邮政', at: [-160, 181], cell: 'D5' },
  { name: '中国工商银行（人民路）', kind: '银行、邮政', at: [-87, 70], cell: 'D5' },
  { name: '中国建设银行', kind: '银行、邮政', at: [-226, 642], cell: 'D3' },
  { name: '中国银行', kind: '银行、邮政', at: [-287, 734], cell: 'D3' },
  { name: '中国建设银行', kind: '银行、邮政', at: [-298, 725], cell: 'C3' },
  { name: '中国农业银行', kind: '银行、邮政', at: [209, 527], cell: 'E3' },
  { name: '中国工商银行', kind: '银行、邮政', at: [58, 751], cell: 'E3' },
  { name: '中国银行', kind: '银行、邮政', at: [246, 555], cell: 'E3' },
  { name: '华夏银行', kind: '银行、邮政', at: [168, 348], cell: 'E4' },
  { name: '江苏银行（临顿路）', kind: '银行、邮政', at: [276, 166], cell: 'F5' },
  { name: '中国民生银行', kind: '银行、邮政', at: [483, -131], cell: 'F6' },
  { name: '中国农业银行', kind: '银行、邮政', at: [-53, -435], cell: 'D7' },
  { name: '中国工商银行', kind: '银行、邮政', at: [-51, -459], cell: 'D7' },
  { name: '中国银行', kind: '银行、邮政', at: [606, -90], cell: 'G5' },
  { name: '中国银行', kind: '银行、邮政', at: [369, -615], cell: 'F8' },
  { name: '中国银行', kind: '银行、邮政', at: [158, -977], cell: 'E9' },
  { name: '中国建设银行', kind: '银行、邮政', at: [-286, -1045], cell: 'C9' },
  { name: '中国建设银行', kind: '银行、邮政', at: [-4, -1176], cell: 'D10' },
  { name: '中国邮政大楼（白塔西路、皮市街口）', kind: '银行、邮政', cell: 'D4/E4', where: 'D4、E4' },
  { name: '养育巷（1 号线）', kind: '地铁站口', cell: 'C6', where: 'C6 干将西路两侧' },
  { name: '乐桥（1、4 号线）', kind: '地铁站口', cell: 'D6', where: 'D6 人民路、憩桥巷' },
  { name: '察院场（4 号线）', kind: '地铁站口', cell: 'D5', where: 'D5 人民路、乔司空巷口' },
  { name: '临顿路（1 号线）', kind: '地铁站口', cell: 'F6', where: 'F6 临顿路、干将东路' },
  { name: '马医科菜场', kind: '菜场和市场', cell: 'C6', where: 'C6 新春巷、永定寺弄' },
  { name: '香花桥菜场', kind: '菜场和市场', cell: 'C3', where: 'C3 官库巷' },
  { name: '朝阳菜场', kind: '菜场和市场', cell: 'D4', where: 'D4 白塔西路' },
  { name: '桃花坞菜场', kind: '菜场和市场', cell: 'B3', where: 'B3 宝城桥街' },
  { name: '坤元市集（表里 2019 叫苏州艺都古玩花鸟市场）', kind: '菜场和市场', at: [-245, 295], cell: 'D4' },
  { name: '苏州南门市场', kind: '菜场和市场', at: [-160, -1159], cell: 'D10' },
  { name: '美罗百货（观前街口）', kind: '商场百货', cell: 'D5', where: 'D5' },
  { name: '第一百货（人民路、景德路口）', kind: '商场百货', cell: 'D5', where: 'D5' },
  { name: '长发商厦（临顿路）', kind: '商场百货', at: [275, 221], cell: 'F5' },
  { name: '和基广场', kind: '商场百货', cell: 'F5/F6', where: 'F5、F6 丁家巷、临顿路' },
  { name: '苏州文物商店大楼（人民路）', kind: '商场百货', cell: 'D6', where: 'D6' },
  { name: '泰华商城（南门，游戏里叫「太滑商城」）', kind: '商场百货', cell: 'D10', where: 'D10' },
  { name: '竹辉商厦', kind: '商场百货', cell: 'G9', where: 'G9' },
  { name: '苏州市歌舞剧院（庆元坊）', kind: '影剧院、书场', cell: 'D6', where: 'D6' },
  { name: '中国电影资料馆江南分馆', kind: '影剧院、书场', at: [-938, -10], cell: 'A5' },
  { name: '苏州丝绸博物馆', kind: '博物馆、纪念馆、文化宫', at: [-366, 871], cell: 'C2' },
  { name: '苏州美术馆（公共文化中心）', kind: '博物馆、纪念馆、文化宫', at: [-438, 917], cell: 'C2' },
  { name: '苏州工艺美术博物馆', kind: '博物馆、纪念馆、文化宫', at: [-26, 832], cell: 'D2' },
  { name: '苏州市工人文化宫', kind: '博物馆、纪念馆、文化宫', at: [25, -990], cell: 'D9' },
  { name: '苏州状元博物馆（潘世恩故居）', kind: '博物馆、纪念馆、文化宫', at: [311, 60], cell: 'F5' },
  { name: '王小慧艺术馆', kind: '博物馆、纪念馆、文化宫', at: [468, 210], cell: 'F5' },
  { name: '苏州民族乐器博物馆', kind: '博物馆、纪念馆、文化宫', at: [-747, -121], cell: 'B6' },
  { name: '司前街看守所旧址', kind: '博物馆、纪念馆、文化宫', at: [-390, -576], cell: 'C7' },
  { name: '苏州吴宫泛太平洋', kind: '宾馆饭店', at: [-379, -1101], cell: 'C10' },
  { name: '乐乡饭店（大井巷、干将路口）', kind: '宾馆饭店', cell: 'D6', where: 'D6' },
  { name: '竹辉饭店', kind: '宾馆饭店', at: [660, -888], cell: 'G9' },
  { name: '雅戈尔富宫大酒店', kind: '宾馆饭店', at: [88, -17], cell: 'E5' },
  { name: '苏州温德姆花园酒店', kind: '宾馆饭店', at: [80, -132], cell: 'E6' },
  { name: '江南宾馆（人民路）', kind: '宾馆饭店', cell: 'D3/D4', where: 'D3、D4' },
  { name: '南林饭店', kind: '宾馆饭店', at: [297, -559], cell: 'F8' },
  { name: '南园宾馆', kind: '宾馆饭店', at: [327, -725], cell: 'F8' },
  { name: '凯莱大酒店（Gloria Plaza）', kind: '宾馆饭店', at: [379, -163], cell: 'F6' },
  { name: '苏州市体育场', kind: '体育场馆、公园', at: [56, -371], cell: 'E7' },
  { name: '苏州公园', kind: '体育场馆、公园', at: [179, -339], cell: 'E6' },
  { name: '苏州市全民健身体育馆', kind: '体育场馆、公园', at: [162, -415], cell: 'E7' },
  { name: '苏州市游泳池', kind: '体育场馆、公园', at: [8, -304], cell: 'D6' },
  { name: '东园', kind: '体育场馆、公园', at: [723, 654], cell: 'G3' },
  { name: '白塔公园', kind: '体育场馆、公园', at: [-20, 490], cell: 'D4' },
  { name: '百花洲公园', kind: '体育场馆、公园', at: [-631, -809], cell: 'B8' },
  { name: '桂花公园', kind: '体育场馆、公园', at: [955, -1035], cell: 'H9' },
  { name: '万寿宫', kind: '体育场馆、公园', at: [296, -332], cell: 'F6' },
  { name: '曲园（俞樾旧居）', kind: '故居、纪念物', cell: 'C5', where: 'C5 马医科北侧' },
  { name: '邓邦述故居', kind: '故居、纪念物', at: [-410, -733], cell: 'C8' },
  { name: '沈德潜故居（含昆剧传习所旧址）', kind: '故居、纪念物', at: [419, -741], cell: 'F8' },
  { name: '张士诚纪功碑', kind: '故居、纪念物', at: [-249, 862], cell: 'D2' },
  { name: '五卅路纪念碑', kind: '故居、纪念物', at: [121, -372], cell: 'E7' },
  { name: '相云峰', kind: '故居、纪念物', at: [818, -752], cell: 'H8' },
  { name: '南新桥（金门路过护城河）', kind: '桥', at: [-1019, 58], cell: 'A5' },];

/** 待查：名字按常识列的，数据里没有位置（待办③）。 */
export const UNPLACED = ['相门地铁站口', '北寺塔地铁站口', '三元坊地铁站口', '南门地铁站口', '苏州昆剧院', '光裕书厅', '苏州饭店', '章太炎故居', '顾颉刚故居', '洪钧故居', '叶圣陶故居', '报国寺', '乌鹊桥', '带城桥', '饮马桥', '醋坊桥', '望星桥', '吉利桥', '香花桥', '桃花桥', '皋桥'];

const segDist = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)); return Math.hypot(ax + dx * t - x, ay + dy * t - y); };
const inRing = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
const nearRing = (x, y, p, R) => { if (inRing(x, y, p)) return true; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (segDist(x, y, p[j], p[j + 1], p[i], p[i + 1]) <= R) return true; return false; };
const nearLine = (x, y, p, R) => { for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= R) return true; return false; };

const cache = new WeakMap();
/**
 * The ranges of tiers 1–3 on the compact map `m` (`list`, default LANDMARKS: the selftests hand their own): a function
 * (x, y) -> { tier, name } of the highest tier (lowest number) whose range holds the point, or null.
 */
export function landmarkAt(m, list = LANDMARKS) {
  if (list === LANDMARKS && cache.has(m)) return cache.get(m);
  const shapes = [];
  for (const L of list) {
    const tests = [];
    for (const name of L.street ?? []) for (const r of m.roads) if (streetKey(r, m.names) === name) tests.push((x, y) => nearLine(x, y, r.p, REACH.street));
    for (const name of L.green ?? []) for (const g of m.green ?? []) if (g.n != null && m.names[g.n] === name) tests.push((x, y) => nearRing(x, y, g.p, REACH.outline));
    if (L.poly) { const p = L.poly.flat(); tests.push((x, y) => nearRing(x, y, p, REACH.outline)); }
    for (const [cx, cy, r] of L.at ?? []) tests.push((x, y) => Math.hypot(x - cx, y - cy) <= r);
    if (L.walls) for (const w of m.cityWalls ?? []) { const p = Array.isArray(w) ? w : w.p; if (Array.isArray(p)) tests.push((x, y) => nearLine(x, y, p, REACH.wall)); }
    if (tests.length) shapes.push({ L, tests });
  }
  shapes.sort((a, b) => a.L.tier - b.L.tier);
  const at = (x, y) => { for (const { L, tests } of shapes) if (tests.some((t) => t(x, y))) return { tier: L.tier, name: L.name }; return null; };
  if (list === LANDMARKS) cache.set(m, at);
  return at;
}
