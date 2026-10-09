// Real bus stops in the old town, with the routes that call there, from
// published route listings (2023–2025):
// - route 1 (人民路):           苏州市人民政府 route-change notice (Sept 2023), icauto.com.cn, Moovit
// - route 2, 游2, 游5:          苏州本地宝 bus pages, 百度百科
// - route 202:                  icauto.com.cn, 百度百科
// - route 529 (now part of 5):  cncn.com, 苏州市交通运输局 notice (Sept 2024)
// - 游1:                        zuzuche.com, cncn.com
// - 乐桥, 相门, 平江路 stops:     苏州本地宝 transfer guides
// - 竹辉饭店:                    miaoso.com stop page
// - 吉利桥 (道前街):              the stop's own sign (百度全景 2022-09), route 9007 change notice (sina.cn)
// Positions are approximate: each stop is tied to its street and to a
// landmark, a cross street or the street's end, and the build puts it at the
// nearest place on that street where a shelter fits (one per direction).
//
// `at` forms: { poi }, { cross } (junction with that street), { end: 'N'|'S'|'E'|'W', inset },
// { from, to, t } (a fraction of the way between two other anchors). `reach`: how far from it the shelter may
// stand (default 90 m); `clear`: how far it keeps from junctions (default 12 m).

const 南端 = { end: 'S', inset: 70 };
const 北端 = { end: 'N', inset: 60 };

export const REAL_STOPS = [
  // 人民路, south to north (routes 1 and 202; 游2 between 南门 and 三元坊)
  { name: '南门', street: '人民路', at: 南端, routes: ['1', '202'] },
  { name: '工人文化宫', street: '人民路', at: { from: 南端, to: { poi: '苏州文庙' }, t: 0.45 }, routes: ['1', '游2'] },
  { name: '三元坊', street: '人民路', at: { poi: '苏州文庙' }, routes: ['1', '游2'] },
  { name: '苏州图书馆', street: '人民路', at: { from: { poi: '苏州文庙' }, to: { cross: '十梓街' }, t: 0.55 }, routes: ['1'] },
  { name: '饮马桥', street: '人民路', at: { cross: '十梓街' }, routes: ['1'] },
  { name: '乐桥北', street: '人民路', at: { from: { cross: '干将东路' }, to: { cross: '景德路' }, t: 0.3 }, routes: ['1', '202'] },
  { name: '察院场观前街西', street: '人民路', at: { cross: '景德路' }, routes: ['1', '202', '游1'] },
  { name: '接驾桥', street: '人民路', at: { from: { cross: '景德路' }, to: { poi: '北寺塔' }, t: 0.5 }, routes: ['1', '202'] },
  { name: '北寺塔', street: '人民路', at: { poi: '北寺塔' }, routes: ['1', '202'] },
  { name: '平门', street: '人民路', at: 北端, routes: ['1', '202'] },
  // 干将路, west to east (routes 2 and 5/529; the 乐桥 list from the transfer guide)
  { name: '养育巷', street: '干将西路', at: { cross: '养育巷' }, routes: ['2', '5'] },
  // Just outside the dip under 人民路.
  { name: '乐桥', street: '干将西路', at: { end: 'E', inset: 0 }, reach: 240, routes: ['2', '5', '9', '60', '68', '112', '146', '307', '800', '900', '923'] },
  { name: '乐桥', street: '干将东路', at: { end: 'W', inset: 0 }, reach: 240, routes: ['2', '5', '9', '60', '68', '112', '146', '307', '800', '900', '923'] },
  { name: '市一中', street: '干将东路', at: { from: { end: 'W', inset: 0 }, to: { end: 'E', inset: 80 }, t: 0.4 }, routes: ['2', '5'] },
  { name: '相门', street: '干将东路', at: { end: 'E', inset: 80 }, routes: ['2', '9', '60', '112', '514', '900', '游5'] },
  // 十全街, 十梓街, 凤凰街 (游2, 202, 5/529)
  { name: '南林饭店', street: '十全街', at: { from: { end: 'W', inset: 0 }, to: { poi: '网师园' }, t: 0.35 }, routes: ['游2'] },
  { name: '网师园西', street: '十全街', at: { from: { end: 'W', inset: 0 }, to: { poi: '网师园' }, t: 0.8 }, routes: ['游2', '202', '55'] },
  { name: '网师园', street: '十全街', at: { poi: '网师园' }, routes: ['55', '202', '811', '931'] },
  { name: '苏大附一院十梓街院区西', street: '十梓街', at: { from: { cross: '凤凰街' }, to: { end: 'E', inset: 0 }, t: 0.3 }, routes: ['202', '游2', '5'] },
  { name: '双塔', street: '凤凰街', at: { cross: '定慧寺巷' }, routes: ['202', '游2', '5'] },
  // 临顿路, 东北街, 齐门路, 平齐路 (游1, 游2, 游5)
  { name: '醋坊桥观前街东', street: '临顿路', at: { cross: '观前街' }, routes: ['游2', '游5'] },
  { name: '市立医院东区东', street: '临顿路', at: { from: { cross: '观前街' }, to: { cross: '东北街' }, t: 0.65 }, routes: ['游1', '游2', '游5'] },
  // 东北街 is pedestrian in front of the museum and 拙政园; the stop is round the corner on 齐门路.
  // (Clear of the crossing, which is wide where 临顿路 carries on into 齐门路: ISSUES R42.)
  { name: '苏州博物馆', sub: '拙政园 狮子林', street: '齐门路', at: { cross: '东北街' }, reach: 120, clear: 30, routes: ['游1', '游2', '游5'] },
  { name: '齐门', street: '齐门路', at: { end: 'N', inset: 50 }, routes: ['游2', '游5'] },
  { name: '平门东', street: '平齐路', at: { end: 'W', inset: 60 }, routes: ['游1'] },
  { name: '平齐花苑', street: '平齐路', at: { from: { end: 'W', inset: 0 }, to: { end: 'E', inset: 0 }, t: 0.55 }, routes: ['游1'] },
  // 景德路, 白塔东路, 竹辉路, 新市路
  { name: '察院场', street: '景德路', at: { end: 'E', inset: 50 }, routes: ['游1'] },
  { name: '儿童医院景德路院区', street: '景德路', at: { from: { end: 'E', inset: 0 }, to: { end: 'W', inset: 0 }, t: 0.5 }, routes: ['游1'] },
  { name: '平江路', street: '白塔东路', at: { cross: '平江路' }, routes: [] },
  { name: '竹辉饭店', street: '竹辉路', at: { from: { end: 'W', inset: 0 }, to: { end: 'E', inset: 0 }, t: 0.55 }, routes: ['60', '900', '游5'] },
  { name: '盘门景区北', street: '新市路', at: { poi: '盘门' }, routes: ['游2'] },
  // 道前街: a 苏式 shelter on the north pavement just short of 西支家巷 (a third of the way from 东支家巷; the compact map's
  // junctions are closer, so a quarter of the way to 吉庆街 keeps it clear of 东支家巷's).
  { name: '吉利桥', street: '道前街', at: { from: { cross: '东支家巷' }, to: { cross: '吉庆街' }, t: 0.25 }, routes: ['9007'] },
];
