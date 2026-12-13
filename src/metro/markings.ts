import * as T from 'three';
import { bandOrder, interchangeAt, platformForm, serving, twinIslands, type Service } from './network';
import { MID, RAMP, hasColumn } from './path';
import { TRANSFER_X, TWIN_X, byTwin, nearTransfer } from './island';
import { chip, paintBoard, pinyin } from './wayfinding';

export const names = pinyin;

// Column and interchange decals are the only non-instanced alpha-tested
// boards. Disposing the last one also evicts its two GPU programs. Reuse
// the materials, releasing the much larger canvases on every station change.
const spareDecals: T.MeshStandardMaterial[] = [];
export function releaseBoard(material: T.MeshStandardMaterial | T.MeshBasicMaterial) {
  material.map?.dispose();
  if (material instanceof T.MeshStandardMaterial) {
    material.map = null;
    spareDecals.push(material);
  } else material.dispose();
}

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
  if (lit) return new T.MeshBasicMaterial({ map });
  const material = spareDecals.pop() ?? new T.MeshStandardMaterial({ roughness: 0.32, alphaTest: 0.4 });
  material.map = map;
  material.needsUpdate = true;
  return material;
}

function label(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, ink = '#202834', width = 900) {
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
      // The band over the screen doors (南门 4 号线, 2025): white enamel,
      // the line colour along its lower edge, the station in black on the
      // left and the direction in the line colour on the right.
      g.fillStyle = '#f5f5f2';
      g.fillRect(0, 0, 2048, 320);
      g.fillStyle = s.line.color;
      g.fillRect(0, 286, 2048, 34);
      g.textAlign = 'left';
      label(g, station, 70, 118, 118, '#141518', 760);
      label(g, names[station], 70, 222, 44, '#2b2d31', 760);
      const arrowX = 1040;
      g.fillStyle = s.line.color;
      g.font = '700 150px "PingFang SC", sans-serif';
      g.fillText('←', arrowX, 150);
      label(g, '往' + s.destination, arrowX + 175, 118, 84, s.line.color, 560);
      label(g, 'To ' + (pinyin[s.destination] ?? s.destination), arrowX + 178, 202, 38, s.line.color, 560);
      chip(g, s.line.id, 1830, 150, 120);
      g.textAlign = 'center';
      const next = s.line.stops[s.line.stops.indexOf(station) + s.direction];
      label(g, next ? '下一站 ' + next + '  Next ' + names[next] : '', 1430, 262, 26, '#3a3d42', 900);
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
      const order = bandOrder(s.line.stops, s.direction);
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
  // 乐桥 line 1: two stair cores, each to one direction of line 4 (B256).
  const twin =
    twinIslands[station]?.line === s.line.id ? serving(station).find((l) => l.id === twinIslands[station].to) : undefined;
  const board = (text: string) =>
    paint(
      1024,
      192,
      // Hanging board as on the 南门 platform: line, then the exit in yellow.
      (g) => paintBoard(g, text, 1024, 192),
      true,
    );
  // 乐桥 line 4's side platforms: line 1 through the back door, not the stair.
  const over = Object.entries(twinIslands).find(([k, t]) => k === station && t.to === s.line.id)?.[1];
  const routes = twin
    ? twin.ends.map((end) => board('↑  ' + twin.id + ' 号线  往' + end + '   出站  Exit'))
    : over
      ? [board('↑   出站  Exit   ·   无障碍电梯   ↗'), board('↑  ' + over.line + ' 号线   换乘  Transfer')]
      : [board(interchange ? '↑  ' + interchange.id + ' 号线   出站  Exit   ↗' : '↑   出站  Exit   ·   无障碍电梯   ↗')];
  // Face B of an island looks at it turned round; a side platform is a
  // face A of its own. `o` takes face A x to this face's and back.
  const turned = s.direction > 0 && platformForm(station, s.line) !== 'side';
  const o = (x: number) => (turned ? -x : x);
  // Each stair core as this face sees it: its foot, and the way it climbs.
  const cores = [{ foot: o(RAMP), up: o(1) }, ...(twin ? [{ foot: o(TWIN_X - RAMP), up: o(-1) }] : [])];
  // Where the hanging boards point: each core's foot, and a side
  // platform's transfer door (at -x on face A, +x on face B).
  const goals = [...cores.map((c) => c.foot), ...(over ? [s.direction > 0 ? TRANSFER_X : -TRANSFER_X] : [])];
  const nearest = (x: number) => goals.reduce((a, f, k) => (Math.abs(x - f) < Math.abs(x - goals[a]) ? k : a), 0);
  const sided = platformForm(station, s.line) === 'side';
  /** A column stands at this face's x (B256: none by 乐桥's transfer doors or second core). */
  const columnAt = (x: number) => hasColumn(o(x)) && !(sided && nearTransfer(o(x), 1)) && !(twin && byTwin(o(x)));
  const blank = new T.MeshBasicMaterial({ color: '#25272d' });
  for (let i = -4; i <= 4; i++)
    for (const side of [-1, 1]) {
      const x = i * 12 + 3;
      // No sign hangs beside a stair core: it would brush its wall.
      if (cores.some((c) => (x - c.foot) * c.up > -0.5 && (x - c.foot) * c.up < 15.5)) continue;
      // Only the side met on the way to the nearest stair carries its arrow.
      const k = nearest(x);
      const sign = new T.Mesh(new T.PlaneGeometry(2.756, 0.481), side * (x - goals[k]) > 0 ? routes[k] : blank);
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
      item.rotation.set(
        -Math.PI / 2,
        0,
        13 * i > (over ? goals.at(-1)! : goals[nearest(13 * i)]) ? Math.PI / 2 : -Math.PI / 2,
      );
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
      if (material === column && !columnAt(x)) continue;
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
