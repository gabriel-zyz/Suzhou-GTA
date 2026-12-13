/**
 * Every key the game takes, grouped by what the player is doing (ISSUES P48): H brings up the
 * groups for the moment (hud.ts), the pause menu lists them all (pause.ts).
 */
import { L } from './lang';

export type ControlMode = 'foot' | 'metro' | 'swim' | 'drive' | 'cycle' | 'ride' | 'boat';

export interface ControlGroup {
  title: string;
  /** Who it's shown to by H. */
  modes: ControlMode[];
  /** The keys (each one a key cap; '/' between them is printed as or) and what they do. */
  rows: [string[], string][];
}

/** The groups, in the chosen language (lang.ts). */
export const controls = (mode?: ControlMode): ControlGroup[] => ([
  {
    title: '走路',
    modes: ['foot'],
    rows: [
      [['W', 'A', 'S', 'D'], '移动'],
      [['Shift'], '按住跑，连按两下冲刺（会累）'],
      [['空格'], '跳；对着矮墙、栏杆、花箱是翻过去'],
      [['左键', '/', 'R'], '挥拳（连按出组合拳）'],
      [['右键', '/', 'Q'], '推人'],
      [['F'], '上车、抢车，扶起倒地的单车电动车'],
      [['F'], '坐公交（走到前门上车）、上摆渡船'],
      [['G'], '抢公交：走到前门上车，把司机拽下来'],
      [['W', 'A', 'S', 'D'], '从地铁口沿楼梯走到站厅'],
      [['G'], '打出租车，直接到地图上标的目的地'],
    ],
  },
  {
    title: '地铁',
    modes: ['metro'],
    rows: [
      [['W', 'A', 'S', 'D'], '步行进出站、走过车门上下车'],
      [['Shift'], '按住加快脚步'],
      [['Q'], '在有双向列车的站台换方向'],
      [['F'], '车厢里在长凳空位坐下，再按起身'],
    ],
  },
  {
    title: '游泳',
    modes: ['swim'],
    rows: [
      [['W', 'A', 'S', 'D'], '游（会累）'],
      [['W'], '游到河埠头台阶或岸边爬梯，就上岸'],
    ],
  },
  {
    title: '开车',
    modes: ['drive'],
    rows: [
      [['W', '/', 'S'], '油门 / 刹车倒车'],
      [['A', '/', 'D'], '转向；车翻了按住晃回来'],
      [['空格'], '手刹'],
      [['F'], '下车（开着按是跳车）'],
      [['E'], '开执勤车时开关警灯'],
    ],
  },
  {
    title: '骑车',
    modes: ['cycle'],
    rows: [
      [['W', '/', 'S'], '蹬车 / 刹车；停着按住 S 脚撑地往后挪'],
      [['A', '/', 'D'], '转向'],
      [['Shift'], '骑单车站起来蹬（会累）'],
      [['空格'], '单车跳'],
      [['F'], '下车（骑着按是跳车）'],
    ],
  },
  {
    title: '坐车坐船',
    modes: ['ride', 'boat'],
    rows: [
      [['F'], '坐公交：叫师傅停车，开门下车；坐船：靠岸下船'],
      [['空格'], '直接到下一站、直接到对岸'],
      [['G'], '坐公交时抢方向盘'],
    ],
  },
  {
    title: '镜头和地图',
    modes: ['foot', 'metro', 'swim', 'drive', 'cycle', 'ride', 'boat'],
    rows: [
      [['鼠标'], '转视角（点一下画面锁定鼠标）'],
      [['滚轮'], '拉近拉远'],
      [['V'], '换视角：近、中、远，开车多一个车头'],
      [['C'], '按住往后看'],
      [['[', '/', ']'], '鼠标灵敏度调低 / 调高'],
      [['M'], '大地图（点一下标目的地）'],
      ...(mode === 'metro' ? [] : [[['T'], '传送到下一个景点']]),
    ],
  },
  {
    title: '其他',
    modes: ['foot', 'metro', 'swim', 'drive', 'cycle', 'ride', 'boat'],
    rows: [
      [['H'], '打开 / 收起操作说明'],
      [['Esc', '/', 'P'], '暂停'],
    ],
  },
] as ControlGroup[]).map((g) => ({ ...g, title: L(g.title, EN[g.title] ?? g.title), rows: g.rows.map(([keys, what]) => [keys.map((k) => L(k, KEYS[k] ?? k)), L(what, EN[what] ?? what)] as [string[], string]) }));

/** The keys with a name of their own in English. */
const KEYS: Record<string, string> = { 空格: 'Space', 左键: 'LMB', 右键: 'RMB', 鼠标: 'Mouse', 滚轮: 'Wheel' };

/** The groups' headings and what each key does, in English. */
const EN: Record<string, string> = {
  走路: 'On foot',
  地铁: 'Metro',
  '从地铁口沿楼梯走到站厅': 'Walk down the entrance stairs to the concourse',
  '步行进出站、走过车门上下车': 'Walk through entrances and open train doors',
  '按住加快脚步': 'Hold to move faster',
  '在有双向列车的站台换方向': 'Reverse on platforms with service in both directions',
  '车厢里在长凳空位坐下，再按起身': 'On a train, sit on a free bench place; again to stand',
  移动: 'Move',
  '按住跑，连按两下冲刺（会累）': 'Hold to run, double-tap to sprint (tiring)',
  '跳；对着矮墙、栏杆、花箱是翻过去': 'Jump; vault low walls, railings and planters',
  '挥拳（连按出组合拳）': 'Punch (keep pressing for a combo)',
  推人: 'Shove',
  '上车、抢车，扶起倒地的单车电动车': 'Get in or hijack; pick up a fallen bike or e-bike',
  '坐公交（走到前门上车）、上摆渡船': 'Board a bus (at the front door) or the ferry',
  '抢公交：走到前门上车，把司机拽下来': 'Hijack a bus: at the front door, pull the driver out',
  '打出租车，直接到地图上标的目的地': 'Take a taxi straight to the waypoint on the map',
  游泳: 'Swimming',
  '游（会累）': 'Swim (tiring)',
  '游到河埠头台阶或岸边爬梯，就上岸': 'Swim to waterside steps or a ladder to climb out',
  开车: 'Driving',
  '油门 / 刹车倒车': 'Throttle / brake and reverse',
  '转向；车翻了按住晃回来': 'Steer; hold to rock an overturned car back',
  手刹: 'Handbrake',
  '下车（开着按是跳车）': 'Get out (bail out while moving)',
  开执勤车时开关警灯: 'Sirens on or off in a duty vehicle',
  骑车: 'Cycling',
  '蹬车 / 刹车；停着按住 S 脚撑地往后挪': 'Pedal / brake; stopped, hold S to shuffle back',
  转向: 'Steer',
  '骑单车站起来蹬（会累）': 'Stand on the pedals (tiring)',
  单车跳: 'Bunny hop',
  '下车（骑着按是跳车）': 'Get off (bail out while moving)',
  坐车坐船: 'Bus and ferry',
  '坐公交：叫师傅停车，开门下车；坐船：靠岸下船': 'Bus: ask the driver to stop and get off; ferry: get off at the pier',
  '直接到下一站、直接到对岸': 'Skip to the next stop or the far pier',
  坐公交时抢方向盘: 'Grab the wheel on a bus',
  镜头和地图: 'Camera and map',
  '转视角（点一下画面锁定鼠标）': 'Look around (click the screen to lock the mouse)',
  拉近拉远: 'Zoom in and out',
  '换视角：近、中、远，开车多一个车头': 'Change view: near, mid, far, plus bonnet when driving',
  按住往后看: 'Hold to look behind',
  '鼠标灵敏度调低 / 调高': 'Mouse sensitivity down / up',
  '大地图（点一下标目的地）': 'Big map (click to set a waypoint)',
  传送到下一个景点: 'Teleport to the next sight',
  其他: 'Other',
  '打开 / 收起操作说明': 'Show / hide controls',
  暂停: 'Pause',
};

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);

/** One group as HTML: a heading, then a row a key. */
export function groupHtml(g: ControlGroup): string {
  const rows = g.rows.map(([keys, what]) => {
    const caps = keys.map((k) => (k === '/' ? '<i>/</i>' : `<kbd>${escape(k)}</kbd>`)).join('');
    return `<div class="keys-row"><span class="keys-caps">${caps}</span><span>${escape(what)}</span></div>`;
  });
  return `<section><b>${escape(g.title)}</b>${rows.join('')}</section>`;
}

/**
 * A hint or prompt with its keys as key caps (ISSUES P48): "按 F 上车" shows F on a cap, as do
 * "按住 A / D", "按 空格", "按 G" (and "Press F", "Hold A / D"); the rest is plain text.
 */
export function promptHtml(text: string): string {
  return escape(text).replace(/(按住?|Press|Hold|·|　) ?((?:[A-Z]|空格|Space|Shift|Esc)(?: \/ (?:[A-Z]))?)(?= |$|：|:)/g, (_, lead: string, keys: string) => {
    const caps = keys.split(' / ').map((k) => `<kbd>${k}</kbd>`).join('<i>/</i>');
    return `${lead} ${caps}`;
  });
}
