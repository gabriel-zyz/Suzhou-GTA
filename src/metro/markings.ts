import * as T from 'three';
import { interchangeAt, type Service } from './network';
import { MID, RAMP } from './path';

export const names: Record<string, string> = {
  养育巷: 'Yangyuxiang',
  乐桥: 'Leqiao',
  临顿路: 'Lindun Lu',
  相门: 'Xiangmen',
  苏州火车站: 'Suzhou Railway Station',
  北寺塔: 'Beisita',
  察院场: 'Chayuanchang',
  三元坊: 'Sanyuanfang',
  南门: 'Nanmen',
  南园北路: 'Nanyuan Beilu',
  拙政园苏博: 'Humble Administrator’s Garden · Suzhou Museum',
  悬桥巷: 'Xuanqiaoxiang',
  望星桥苏大: 'Wangxingqiao · Soochow University',
};
function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, lit = false) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  draw(g);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return lit ? new T.MeshBasicMaterial({ map }) : new T.MeshStandardMaterial({ map, roughness: 0.32, alphaTest: 0.4 });
}

function label(
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  ink = '#202834',
  width = 900,
) {
  g.fillStyle = ink;
  g.font = '600 ' + size + 'px "PingFang SC", sans-serif';
  g.fillText(s, x, y, width);
}

export function stationBoards(station: string, s: Service) {
  const column = paint(480, 520, (g) => {
    label(g, station, 240, 198, 129, '#101112', 416);
    label(g, names[station], 240, 311, 47, '#191e22', 407);
    g.fillStyle = s.line.color;
    g.fillRect(157, 383, 166, 6);
  });
  const strip = paint(
    2048,
    320,
    (g) => {
      g.fillStyle = '#f6f4ee';
      g.fillRect(0, 0, 2048, 320);
      g.fillStyle = s.line.color;
      g.fillRect(0, 302, 2048, 18);
      g.fillRect(55, 80, 136, 136);
      label(g, '' + s.line.id, 123, 153, 107, 'white');
      label(g, '号线', 268, 121, 50);
      label(g, 'Line ' + s.line.id, 268, 178, 34);
      label(g, station, 922, 122, 110, '#1b2025', 858);
      label(g, names[station], 922, 226, 46, '#1b2025', 885);
      label(g, '←  往 ' + s.destination, 1734, 132, 73, '#202834', 560);
      const next = s.line.stops[s.line.stops.indexOf(station) + s.direction];
      label(g, next ? '下一站  ' + next : '', 1734, 214, 40, '#363d46', 571);
    },
    true,
  );
  const info = paint(
    1024,
    512,
    (g) => {
      g.fillStyle = '#0a151c';
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = '#102632';
      g.fillRect(10, 13, 1004, 94);
      label(g, '苏州轨道交通   SUZHOU RAIL TRANSIT', 505, 61, 42, '#c9e0ec');
      label(g, '←   开往    ' + s.destination, 506, 210, 82, '#88efcf');
      label(g, '请先下后上    小心站台空隙', 512, 343, 54, '#ffd77e');
      label(g, 'Mind the gap between train and platform', 512, 430, 37, '#f3f5f6');
      g.fillStyle = '#00121a58';
      for (let y = 0; y < 512; y += 5) g.fillRect(0, y, 1024, 1);
    },
    true,
  );
  const path = paint(
    2048,
    320,
    (g) => {
      g.fillStyle = '#f4f3ee';
      g.fillRect(0, 0, 2048, 320);
      g.fillStyle = s.line.color;
      g.fillRect(0, 302, 2048, 18);
      g.fillRect(0, 222, 2048, 16);
      const order = s.direction > 0 ? s.line.stops : [...s.line.stops].reverse();
      order.forEach((stop, index) => {
        const x = ((index + 0.5) * 2048) / order.length;
        g.fillStyle = stop === station ? '#ed482f' : s.line.color;
        g.beginPath();
        g.arc(x, 230, 31, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(x, 230, 17, 0, Math.PI * 2);
        g.fill();
        label(g, stop, x, 114, 58, stop === station ? '#c12522' : '#162432', 379);
        label(g, names[stop], x, 169, 23, '#35464d', 337);
      });
    },
    true,
  );
  const group = new T.Group();
  const interchange = interchangeAt(station, s.line);
  const route = paint(
    1024,
    192,
    (g) => {
      g.fillStyle = '#13191c';
      g.fillRect(0, 0, 1024, 192);
      label(
        g,
        interchange ? '↑  出口  Exit    换乘 ' + interchange.id + ' 号线   ↗' : '↑   出口  Exit       无障碍电梯   ↗',
        512,
        98,
        56,
        '#ffe77c',
        963,
      );
    },
    true,
  );
  // The stair foot as this face sees it: face B looks at the island turned round.
  const foot = s.direction < 0 ? RAMP : -RAMP;
  const blank = new T.MeshBasicMaterial({ color: '#13191c' });
  for (let i = -4; i <= 4; i++)
    for (const side of [-1, 1]) {
      // No sign hangs beside the stair core: it would brush its wall.
      if ((i * 12 + 3 - foot) * Math.sign(-foot) > -0.5 && (i * 12 + 3 - foot) * Math.sign(-foot) < 15.5) continue;
      // Only the side met on the way to the stair carries the arrow.
      const sign = new T.Mesh(new T.PlaneGeometry(2.756, 0.481), side * (i * 12 + 3 - foot) > 0 ? route : blank);
      sign.position.set(i * 12 + 3 + side * 0.056, 2.94, 3.1);
      sign.rotation.y = (side * Math.PI) / 2;
      group.add(sign);
    }
  if (interchange) {
    const transfer = paint(2048, 384, (g) => {
      g.fillStyle = interchange.color;
      g.fillRect(0, 0, 2048, 384);
      g.strokeStyle = 'white';
      g.lineWidth = 5;
      g.strokeRect(13, 13, 2022, 358);
      label(g, '↑', 184, 173, 233, 'white');
      label(g, '换乘 ' + interchange.id + ' 号线', 925, 135, 147, 'white', 1036);
      label(g, 'Transfer to Line ' + interchange.id, 916, 272, 64, 'white');
      label(g, '↑', 1824, 173, 233, 'white');
    });
    for (let i = -3; i <= 3; i++) {
      const item = new T.Mesh(new T.PlaneGeometry(4.29, 0.81), transfer);
      item.position.set(13 * i, 0.013, 3.6);
      item.rotation.set(-Math.PI / 2, 0, 13 * i > foot ? Math.PI / 2 : -Math.PI / 2);
      group.add(item);
    }
  }
  for (let i = -11; i <= 11; i++) {
    if (i % 3 === 0) {
      for (const side of [-1, 1]) {
        const panel = new T.Mesh(new T.PlaneGeometry(1.3, 0.65), info);
        panel.position.set(i * 5 + 1.7 + side * 0.097, 2.81, 3.13);
        panel.rotation.y = (side * Math.PI) / 2;
        group.add(panel);
      }
    }
    for (const [material, w, h, x, y, z, a] of [
      [i % 2 === 0 ? strip : path, 4.99, 0.79, i * 5, 2.877, 1.708, 0],
      [column, 0.82, 0.89, i * 5 + 2.5, 1.595, MID - 0.442, Math.PI],
    ] as const) {
      // Column wraps only where a column stands, outside the stair core.
      if (material === column && x > RAMP - 1.6 && x < 5) continue;
      const item = new T.Mesh(new T.PlaneGeometry(w, h), material);
      item.position.set(x, y, z);
      item.rotation.y = a;
      group.add(item);
    }
  }
  return group;
}

export function stickers() {
  const call = paint(208, 512, (g) => {
    g.fillStyle = '#dfded9';
    g.fillRect(0, 0, 208, 512);
    g.fillStyle = '#a92225';
    g.fillRect(0, 0, 208, 104);
    label(g, '紧急通话', 104, 36, 37, 'white');
    label(g, 'INTERCOM', 104, 79, 22, 'white');
    g.fillStyle = '#484b4a';
    for (let i = 0; i < 11; i++)
      for (let j = 0; j < 9; j++) {
        g.beginPath();
        g.arc(43 + i * 12, 136 + j * 12, 3.5, 0, Math.PI * 2);
        g.fill();
      }
    label(g, '仅供紧急时使用', 104, 294, 22);
    for (const [r, fill] of [
      [48, '#757775'],
      [43, '#ded9d1'],
      [35, '#a51b21'],
    ] as const) {
      g.beginPath();
      g.arc(104, 386, r, 0, 6.29);
      g.fillStyle = fill;
      g.fill();
    }
    label(g, 'SOS', 104, 388, 25, 'white');
    for (const x of [16, 192])
      for (const y of [119, 492]) {
        g.fillStyle = '#787771';
        g.fillRect(x - 5, y, 10, 6);
      }
  });
  const notice = paint(356, 512, (g) => {
    g.fillStyle = '#eeeae5';
    g.fillRect(0, 0, 356, 512);
    g.fillStyle = '#ae2326';
    g.fillRect(0, 0, 356, 57);
    label(g, '乘 车 须 知', 178, 29, 33, 'white');
    const items = ['请先下后上', '站稳扶好', '请勿倚靠车门', '请勿在车厢内饮食', '爱护公共设施', '保持车厢整洁'];
    items.forEach((text, i) => {
      label(g, text, 179, 94 + i * 64, 25);
      g.fillStyle = '#929291';
      g.fillRect(25, 124 + i * 64, 306, 2);
    });
  });
  const caution = paint(768, 80, (g) => {
    g.fillStyle = '#f4c52e';
    g.fillRect(0, 0, 768, 80);
    label(g, '⚠  小心夹手    Mind the doors', 384, 42, 45);
  });
  const safety = paint(760, 140, (g) => {
    g.fillStyle = '#ae1e32';
    g.fillRect(0, 0, 760, 140);
    label(g, '⚠   请勿倚靠   DO NOT LEAN', 380, 73, 49, '#fff');
  });
  const edge = paint(48, 512, (g) => {
    g.fillStyle = '#eeb717';
    g.fillRect(0, 0, 48, 512);
    g.fillStyle = '#262321';
    for (let i = -1; i <= 8; i++) {
      g.beginPath();
      g.moveTo(0, i * 64);
      g.lineTo(48, i * 64 + 33);
      g.lineTo(48, i * 64 + 67);
      g.lineTo(0, i * 64 + 34);
      g.fill();
    }
  });
  const priority = paint(620, 148, (g) => {
    g.fillStyle = '#d1316c';
    g.fillRect(0, 0, 620, 148);
    label(g, '爱 心 专 座', 310, 51, 62, '#fff');
    label(g, 'PRIORITY SEATS', 310, 114, 32, '#fff');
  });
  const access = paint(
    512,
    512,
    (g) => {
      g.fillStyle = '#116661';
      g.fillRect(0, 0, 512, 512);
      label(g, '↑', 256, 172, 248, '#fff');
      label(g, '安全出口', 256, 346, 85, '#fff');
      label(g, 'EXIT', 256, 443, 65, '#fff');
    },
    true,
  );
  const ride = paint(460, 214, (g) => {
    g.fillStyle = '#efece6';
    g.fillRect(0, 0, 460, 214);
    label(g, '文明乘车', 230, 71, 67, '#92284b');
    label(g, '请站稳扶好', 230, 155, 49);
  });
  const warning = paint(780, 104, (g) => {
    g.fillStyle = '#16252b';
    g.fillRect(0, 0, 780, 104);
    label(g, '请注意站台空隙    MIND THE GAP', 390, 56, 41, '#f7c846');
  });
  return {
    call,
    notice,
    caution,
    safety,
    edge,
    priority,
    access,
    ride,
    warning,
  };
}
