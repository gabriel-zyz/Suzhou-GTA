// Regenerate after node scripts/metro-smoke.mjs --audit. The reference
// pins and the actual traversable thresholds share the mini-map frame.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
const file = (p) => new URL('../' + p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(file(p), 'utf8'));
const pins = {
  ...json('src/metro/exits.json'),
  ...json('src/metro/passage-exits.json'),
};
const active = json('data/cache/shots/metro-placements.json');
const rows = active
  .filter((e) => !e.hub)
  .map((e) => {
    const [x, y, id] = pins[e.station][e.number];
    assert.equal(e.estimated, !id, e.station + e.number);
    assert.ok(e.curbGap > 0, e.station + e.number);
    return { ...e, x0: x, y0: y, id, shift: Math.hypot(x - e.x, y - e.y) };
  })
  .sort((a, b) => b.shift - a.shift);
const known = Object.entries(pins).flatMap(([station, ns]) => Object.keys(ns).map((n) => station + n));
assert.deepEqual(rows.map((e) => e.station + e.number).sort(), known.sort());
// The bearing in porches.json is the surveyed one. A porch the street has no
// room for at that bearing is listed here with the reason, nowhere else (B253).
const porches = json('src/metro/porches.json');
const turned = {
  乐桥7: '人民路东侧人行道九米内放不下朝东的口（能放的地方在院子里）',
  临顿路1: '同上，干将东路北侧，能放的地方在围墙里',
  相门3: '同上，仓街西侧',
  南门2: '同上，人民路东侧',
  南园北路2: '同上；这个口的朝向也没有实景（exits-real.md 判不了）',
  拙政园苏博2: '同上，东北街；朝向没有实景',
  拙政园苏博3: '同上，齐门路西侧；朝向没有实景',
};
const off = (e) => {
  const placed = ((((-e.angle * 180) / Math.PI) % 360) + 360) % 360;
  return Math.abs(((placed - porches[e.station + e.number][1] + 540) % 360) - 180);
};
const stray = rows.filter((e) => off(e) > 46).map((e) => e.station + e.number + ' ' + Math.round(off(e)) + '°');
assert.deepEqual(
  stray.map((t) => t.split(' ')[0]).sort(),
  Object.keys(turned).sort(),
  'Exits turned away from their bearing: ' + stray,
);
const doors = active.filter((e) => e.hub);
assert.deepEqual(doors.map((e) => e.number).sort(), ['1b', '2b', '3', '4']);
const median = rows[Math.floor(rows.length / 2)].shift;
const f = (n) => n.toFixed(1);
const location = (x, y) => f(x) + ', ' + f(y);
const style = {
  wave: '波形顶',
  basin: '下沉式',
  bay: '沿街开间',
  lift: '电梯',
  brick: '砖墙',
  cut: '敞口',
  mall: '沿街附建',
  stone: '石材门廊',
  court: '院墙格栅',
  skylight: '采光顶',
};
const guide = [
  '# 地铁入口偏移核查',
  '',
  '坐标为缩小地图的东向、北向米数。' +
    rows.length +
    ' 个地面入口中，' +
    rows.filter((e) => e.id).length +
    ' 个有 OSM 节点，其余按公开资料估位。按投影点到游戏门槛中心的距离排序，中位数为 ' +
    f(median) +
    ' 米。此值只反映场景内避让道路和建筑造成的移动。所有出入口的位置、方向和开放情况仍需实地核实。',
  '',
  '原点见 `src/metro/exits.json` 和 `src/metro/passage-exits.json`。节点数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL 1.0。估位依据见[站口参考](metro-refs.md)。运行 `node scripts/metro-smoke.mjs --audit` 再运行 `node scripts/metro-placements.mjs` 可按实际落点重新生成本表。',
  '',
  '| 站口 | OSM 节点 | 原始投影 | 游戏门槛 | 偏移 | 入口 |',
  '| --- | --- | --- | --- | ---: | --- |',
  ...rows.map((e) =>
    [
      '',
      e.station + ' ' + e.number,
      e.id || '估位',
      location(e.x0, e.y0),
      location(e.x, e.y),
      f(e.shift),
      (style[e.architecture] ?? e.architecture) + (e.belts ? ' · 扶梯 × ' + e.belts : ''),
      '',
    ]
      .join(' | ')
      .trim(),
  ),
  '',
  '## 苏州站站房',
  '',
  '四个上层入口跟随站房局部坐标设置，未用道路节点估算。1a 和 2a 在北到达厅内，不另计地面入口。3 号口按单向进地铁处理。',
  '',
  '| 站口 | 站房 | 游戏门槛 |',
  '| --- | --- | --- |',
  ...doors.map(
    (e) =>
      '| ' +
      e.station +
      ' ' +
      e.number +
      ' | ' +
      (e.number.endsWith('b') ? '北' : '南') +
      ' | ' +
      location(e.x, e.y) +
      ' |',
  ),
  '',
];
writeFileSync(file('docs/metro-placements.md'), guide.join('\n'));
console.log(rows.length, 'street entrances,', doors.length, 'rail doors, median shift', f(median), 'm.');
