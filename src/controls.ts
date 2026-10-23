/**
 * Every key the game takes, grouped by what the player is doing (ISSUES P48): H brings up the
 * groups for the moment (hud.ts), the pause menu lists them all (pause.ts).
 */
export type ControlMode = 'foot' | 'swim' | 'drive' | 'cycle' | 'ride' | 'boat';

export interface ControlGroup {
  title: string;
  /** Who it's shown to by H. */
  modes: ControlMode[];
  /** The keys (each one a key cap; '/' between them is printed as or) and what they do. */
  rows: [string[], string][];
}

export const CONTROLS: ControlGroup[] = [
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
      [['G'], '打出租车，直接到地图上标的目的地'],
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
    modes: ['foot', 'swim', 'drive', 'cycle', 'ride', 'boat'],
    rows: [
      [['鼠标'], '转视角（点一下画面锁定鼠标）'],
      [['滚轮'], '拉近拉远'],
      [['V'], '换视角：近、中、远，开车多一个车头'],
      [['C'], '按住往后看'],
      [['[', '/', ']'], '鼠标灵敏度调低 / 调高'],
      [['M'], '大地图（点一下标目的地）'],
      [['T'], '传送到下一个景点'],
    ],
  },
  {
    title: '其他',
    modes: ['foot', 'swim', 'drive', 'cycle', 'ride', 'boat'],
    rows: [
      [['H'], '打开 / 收起操作说明'],
      [['Esc', '/', 'P'], '暂停'],
    ],
  },
];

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
 * "按住 A / D", "按 空格", "按 G"; the rest is plain text.
 */
export function promptHtml(text: string): string {
  return escape(text).replace(/(按住?|·|　) ?((?:[A-Z]|空格|Shift|Esc)(?: \/ (?:[A-Z]))?)(?= |$|：)/g, (_, lead: string, keys: string) => {
    const caps = keys.split(' / ').map((k) => `<kbd>${k}</kbd>`).join('<i>/</i>');
    return `${lead} ${caps}`;
  });
}
