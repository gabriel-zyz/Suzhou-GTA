import * as T from 'three';
import fixtures from './railway-parts.json';

const faces = new Map<string, T.MeshBasicMaterial>();
const white = '#fcfaf3',
  yellow = '#ffcd46',
  ink = '#131b28';
const dynamic: ((minute: number) => void)[] = [];
let now = 600;
const clockText = (minutes: number) => {
  const n = ((minutes % 1440) + 1440) % 1440;
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
};
export function railMinute(t: number) {
  if (Math.floor(t) === now) return;
  now = Math.floor(t);
  for (const paint of dynamic) paint(now);
}
// Simulated service information. Distinct lateral displays use the same
// departures as the overhead boards, including during a change of game day.
function rowsAt(t: number) {
  const routes = [
    ['G7535', '温州南', '2'],
    ['G7056', '南京', '4'],
    ['G7239', '上海', '2'],
    ['G8255', '上海', '1'],
    ['G7024', '南京', '3'],
    ['D3014', '汉口', '3'],
    ['G7122', '南京', '4'],
    ['G7491', '上海', '1'],
    ['G7021', '上海', '2'],
    ['G7267', '上海', '2'],
    ['G7726', '合肥南', '3'],
    ['D2211', '上海南', '2'],
  ];
  const idx = Math.ceil((t + 1) / 6);
  return Array.from({ length: 8 }, (_, i) => {
    const [id, name, gate] = routes[(idx + i) % routes.length];
    const at = (idx + i) * 6;
    return [
      id,
      name,
      clockText(at),
      gate + 'A   ' + gate + 'B',
      at - t <= 2 ? '停止检票' : at - t <= 11 ? '正在检票' : '候车',
    ];
  });
}
const galleries = [
  ['canal', '小桥流水', 'WATERSIDE LANES', '#d3edee'],
  ['garden', '拙政园', 'GARDENS OF SUZHOU', '#efe1bc'],
  ['museum', '苏州博物馆', 'SUZHOU MUSEUM', '#eff7fa'],
];
function face(kind: string, extra: string, w: number, h: number) {
  if (kind === 'departures') extra = '';
  const key = kind + '/' + extra + '/' + (w / h).toFixed(1);
  const cached = faces.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  const W = (c.width =
    kind === 'name' || w > 12
      ? 2048
      : kind === 'departures'
        ? 1536
        : w >= 7 || kind === 'display'
          ? 1024
          : kind === 'postcard' || kind === 'clock' || kind === 'machine' || kind === 'time'
            ? 512
            : 768);
  const H = (c.height = Math.max(64, Math.round((W * h) / w)));
  const g = c.getContext('2d')!;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  function rect(x: number, y: number, b: number, d: number, color: string) {
    g.fillStyle = color;
    g.fillRect(W * x, H * y, b * W, d * H);
  }
  function type(text: string, x: number, y: number, size: number, color = white, limit = 0.97, weight = 600, serif = false) {
    g.font =
      weight +
      ' ' +
      Math.round(H * size) +
      'px ' +
      (serif ? '"Songti SC","STSong",serif' : '"PingFang SC","Microsoft YaHei",sans-serif');
    g.fillStyle = color;
    g.fillText(text, x * W, y * H, W * limit);
  }
  const south = extra === '南';
  const animated = (paint: (minutes: number) => void) => {
    paint(now);
    dynamic.push((t) => {
      paint(t);
      map.needsUpdate = true;
    });
  };
  const legend = (cn: string, en: string, color = white) => {
    type(cn, 0.5, 0.36, 0.51, color);
    type(en, 0.5, 0.785, 0.236, white, 0.94, 500);
  };
  rect(0, 0, 1, 1, ink);
  switch (kind) {
    case 'name': {
      const gold = g.createLinearGradient(0, 0, 0, H);
      gold.addColorStop(0, '#986129');
      gold.addColorStop(0.18, '#dca34e');
      gold.addColorStop(0.59, '#efc67d');
      gold.addColorStop(1, '#b17736');
      g.fillStyle = gold;
      g.fillRect(0, 0, W, H);
      rect(0.006, 0.028, 0.988, 0.031, '#664725');
      rect(0.006, 0.943, 0.988, 0.021, '#fff1af');
      const font = '900 ' + Math.round(H * 0.87) + 'px "Kaiti SC","STKaiti","STSong",serif';
      for (let i = 0; i < 3; i++) {
        const x = W * (0.5 + 0.237 * (i - 1));
        g.font = font;
        g.save();
        g.shadowBlur = H * 0.039;
        g.shadowColor = '#542c20';
        g.shadowOffsetX = H * 0.026;
        g.shadowOffsetY = H * 0.046;
        g.fillStyle = '#461d0d';
        g.fillText('苏州站'[i], x, H * 0.54, W * 0.193);
        g.restore();
        g.fillStyle = south ? '#321c18' : '#ab1d14';
        g.lineWidth = 0.025 * H;
        g.strokeStyle = g.fillStyle;
        g.lineJoin = 'round';
        g.strokeText('苏州站'[i], x, H * 0.515, W * 0.193);
        g.fillText('苏州站'[i], x, H * 0.515, W * 0.193);
      }
      break;
    }
    case 'banks':
      rect(0, 0, 1, 1, '#142332');
      type('检票口   1' + extra + ' — 5' + extra, 0.25, 0.38, 0.456, yellow, 0.459);
      type('Ticket Gates', 0.25, 0.817, 0.207, white, 0.44, 400);
      type('候车大厅      旅客服务中心', 0.739, 0.38, 0.415, white, 0.455);
      type('Waiting Hall     /     Information', 0.737, 0.808, 0.211, white, 0.46, 400);
      break;
    case 'southway':
      rect(0, 0, 1, 1, '#172a47');
      legend(extra === '东' ? '←  南进站口' : '南进站口  →', 'South Entrance');
      break;
    case 'notice': {
      rect(0, 0, 1, 1, '#dfdfd6');
      rect(0.034, 0.026, 0.932, 0.942, '#f7f6ed');
      rect(0.034, 0.026, 0.932, 0.158, '#163e78');
      type('旅客出行指南', 0.5, 0.091, 0.073, white, 0.8);
      type('TRAVEL INFORMATION', 0.5, 0.151, 0.025, white, 0.88, 500);
      for (const [i, text] of ['高架候车厅', '进站大厅', '地铁换乘'].entries()) {
        const y = 0.239 + i * 0.244;
        rect(0.086, y, 0.142, 0.076, '#155493');
        type(['2F', '1F', 'B1'][i], 0.157, y + 0.042, 0.039, white, 0.119);
        type(text, 0.543, y + 0.043, 0.054, ink, 0.571);
        type(['Waiting Hall', 'Railway Entrance', 'Metro Lines 2 & 4'][i], 0.511, y + 0.118, 0.032, '#3c566e', 0.582);
        rect(0.084, y + 0.191, 0.828, 0.003, '#87909b');
      }
      break;
    }
    case 'time':
      animated((t) => {
        rect(0, 0, 1, 1, '#0b1423');
        type(clockText(t), 0.5, 0.52, 0.64, '#f9dd75', 0.92, 500);
      });
      break;
    case 'clock':
      animated((t) => {
        rect(0, 0, 1, 1, '#172335');
        g.save();
        g.translate(W * 0.5, H * 0.5);
        g.fillStyle = '#fffce3';
        g.beginPath();
        g.arc(0, 0, W * 0.474, 0, Math.PI * 2);
        g.fill();
        for (let i = 0; i < 60; i++) {
          g.fillStyle = ink;
          g.fillRect(-W * (i % 5 ? 0.002 : 0.009), -H * 0.454, W * (i % 5 ? 0.004 : 0.018), H * (i % 5 ? 0.022 : 0.069));
          g.rotate(Math.PI / 30);
        }
        for (const [period, length, fat] of [
          [720, 0.283, 0.037],
          [60, 0.382, 0.019],
        ]) {
          g.save();
          g.rotate((t * Math.PI * 2) / period);
          g.fillRect((-W * fat) / 2, -H * length, W * fat, H * (length + 0.046));
          g.restore();
        }
        g.fillStyle = '#b51e24';
        g.beginPath();
        g.arc(0, 0, 0.022 * W, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
      break;
    case 'departures':
    case 'gate': {
      const gate = kind === 'gate';
      animated((t) => {
        rect(0, 0, 1, 1, '#051834');
        if (gate) {
          type(extra, 0.126, 0.21, 0.245, yellow, 0.212);
          type('检票口', 0.126, 0.524, 0.159, yellow, 0.231);
          type('Check in', 0.126, 0.76, 0.075, yellow, 0.211);
        }
        g.save();
        if (gate) {
          g.translate(0.25 * W, 0);
          g.scale(0.75, 1);
        }
        rect(0, 0, 1, 0.148, '#155494');
        type('苏州站   列车检票信息   DEPARTURES', 0.424, 0.078, 0.084, white, 0.832);
        type(clockText(t), 0.915, 0.08, 0.086, yellow, 0.151, 500);
        const xs = [0.09, 0.288, 0.517, 0.72, 0.91];
        ['车次', '开往', '开车时间', '检票口', '状态'].forEach((t, i) => type(t, xs[i], 0.212, 0.065, yellow, 0.18));
        rowsAt(t).forEach((items, i) => {
          const row = 0.305 + 0.091 * i;
          if (!(i % 2)) rect(0.004, row - 0.045, 0.992, 0.09, '#164582');
          const col = items[4] === '正在检票' ? '#54ff8f' : items[4] === '候车' ? white : '#ff846e';
          items.forEach((word, j) => type(word, xs[j], row, 0.058, col, 0.165, 500));
        });
        for (let y = 0; y < H; y += 3) {
          g.fillStyle = 'rgba(0,0,0,.17)';
          g.fillRect(0, y, W, 1);
        }
        g.restore();
      });
      break;
    }
    case 'display':
    case 'postcard': {
      const img = new Image(),
        [name, cn, en, paper] = galleries[+extra];
      const portrait = kind === 'postcard';
      img.onload = () => {
        const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
        const w = img.naturalWidth * scale,
          h = img.naturalHeight * scale;
        g.drawImage(img, (W - w) * 0.5, (H - h) * 0.4, w, h);
        const grad = g.createLinearGradient(0, 0, portrait ? 0 : 0.73 * W, portrait ? H : 0);
        grad.addColorStop(0, 'rgba(10,36,52,.94)');
        grad.addColorStop(1, 'rgba(6,32,42,.01)');
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);
        if (portrait) {
          type('苏   州', 0.5, 0.094, 0.056, paper, 0.8, 500, true);
          type(cn, 0.5, 0.238, 0.104, white, 0.89, 700, true);
          type(en, 0.5, 0.336, 0.041, paper, 0.86, 400);
        } else {
          type('苏   州     /     S U Z H O U', 0.255, 0.212, 0.069, paper, 0.423, 500);
          type(cn, 0.255, 0.496, 0.227, white, 0.412, 700, true);
          type(en, 0.255, 0.75, 0.067, paper, 0.418, 500);
        }
        map.needsUpdate = true;
      };
      img.src = import.meta.env.BASE_URL + 'textures/metro/' + name + '.webp';
      break;
    }
    case 'entry': {
      const tone = g.createLinearGradient(0, 0, 0, H);
      tone.addColorStop(0, '#3b5478');
      tone.addColorStop(0.67, '#28466d');
      tone.addColorStop(1, '#1f3558');
      g.fillStyle = tone;
      g.fillRect(0, 0, W, H);
      for (let i = 1; i < 8; i++) rect(i * 0.125, 0, 0.0005, 1, 'rgba(15,26,44,.53)');
      const center = south ? 0.522 : 0.434;
      type(extra + ' 进 站 口', center, 0.358, 0.562, white, 0.31);
      type((south ? 'South' : 'North') + ' Entrance', center, 0.801, 0.211, white, 0.235, 500);
      const x = (center - 0.081) * W;
      g.save();
      g.translate(x, 0.5 * H);
      g.scale(H, H);
      g.fillStyle = white;
      g.beginPath();
      g.roundRect(-0.376, -0.376, 0.752, 0.752, 0.06);
      g.fill();
      g.fillStyle = ink;
      g.beginPath();
      g.roundRect(-0.233, -0.256, 0.466, 0.427, 0.066);
      g.fill();
      g.fillStyle = white;
      g.fillRect(-0.181, -0.172, 0.362, 0.158);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.arc(s * 0.121, 0.077, 0.043, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = ink;
        g.lineWidth = 0.05;
        g.beginPath();
        g.moveTo(s * 0.101, 0.152);
        g.lineTo(s * 0.171, 0.296);
        g.stroke();
      }
      g.restore();
      if (!south) {
        type('北站自动售票处   ↑', 0.822, 0.361, 0.452, white, 0.273);
        type('North Automatic Ticketing', 0.813, 0.778, 0.197, white, 0.281, 500);
      }
      break;
    }
    case 'plaza':
      legend(
        south ? '↑   南广场     ·     游船码头' : '北广场方向   ·   开放区边界',
        south ? 'South Square    ·    Ferry pier' : 'North Square   ·   Map limit',
      );
      break;
    case 'down':
      legend(
        '↓  ' + (south ? '南广场   ·   地铁 2 / 4 号线' : '北站房   ·   地铁 2 / 4 号线'),
        (south ? 'South Square' : 'North Hall') + '    /    Metro Lines 2 & 4',
        yellow,
      );
      break;
    case 'ticket':
      rect(0, 0, 1, 1, '#194e87');
      legend('人工售票    ·    退改签    ·    综合服务', 'Tickets     /     Refunds and Changes     /     Customer Service');
      break;
    case 'kiosk':
      rect(0, 0, 1, 1, '#15569d');
      legend('自助售票', 'Ticket Machine');
      break;
    case 'machine':
      rect(0, 0, 1, 1, '#e4f1fa');
      rect(0, 0, 1, 0.216, '#08478a');
      type('苏州站     自助服务', 0.5, 0.118, 0.127);
      ['购票', '查询', '改签', '退票'].forEach((t, i) => {
        const a = i % 2,
          b = Math.floor(i * 0.5);
        rect(0.053 + 0.47 * a, 0.26 + 0.312 * b, 0.422, 0.263, i ? '#367fbb' : '#db7425');
        type(t, 0.264 + 0.47 * a, 0.393 + 0.312 * b, 0.148);
      });
      break;
    case 'info':
      rect(0, 0, 1, 1, '#184684');
      legend('问  询', 'Information');
      break;
    case 'lobby':
      legend('↓   ' + extra + '进站口     ·     地铁', south ? 'South Entrance   /   Metro' : 'North Entrance   /   Metro');
      break;
    case 'arrive':
      legend('↓   铁路到达大厅', 'Arrivals   ·   B1', yellow);
      break;
    case 'platforms':
      rect(0, 0, 1, 1, '#194e87');
      legend('↑   高架候车厅     检票口', 'Waiting Hall   /   Ticket Gates');
      break;
    case 'metro':
      for (let i = 0; i < 2; i++) {
        rect(0.022 + i * 0.138, 0.152, 0.127, 0.69, i ? '#027fba' : '#cd332c');
        type(i ? '4' : '2', 0.085 + i * 0.138, 0.507, 0.514, white, 0.12, 700);
      }
      type('地铁', 0.467, 0.36, 0.463);
      type('Metro', 0.467, 0.778, 0.244);
      type(extra === '3' ? '3  仅进站' : extra + '   号口', 0.79, 0.496, 0.485, white, 0.34);
      break;
    case 'up':
      legend('↑  铁路进站', 'Rail Departures', yellow);
      break;
    case 'arrivalGate':
      legend('铁路到达     出站口 ' + extra, 'Arrivals    Exit ' + extra);
      break;
    case 'menu': {
      const i = +extra;
      const items = [
        ['苏式汤面', '焖肉面', '爆鱼面', '虾仁面'],
        ['碧螺春', '桂花乌龙', '茉莉花茶', '龙井'],
        ['矿泉水', '饮料', '零食', '点心'],
        ['行李寄存', '咨询', '失物招领', '便民服务'],
      ];
      rect(0, 0, 1, 1, ['#40160c', '#143526', '#12305c', '#153641'][i]);
      items[i].forEach((s, j) => type(s, 0.126 + 0.25 * j, 0.517, 0.408, '#fff4c6', 0.219));
      break;
    }
    case 'service':
      rect(0, 0, 1, 1, ['#932819', '#1e533d', '#184d9f', '#24616b'][+extra - 1]);
      legend(
        ['苏式面馆', '姑苏茶社', '便 利 店', '旅客服务'][+extra - 1],
        ['Noodles', 'Tea House', 'Convenience Store', 'Passenger Services'][+extra - 1],
      );
      break;
    case 'way':
      legend(
        '↑   ' + extra + (south ? '广场     游船码头     铁路进站' : '站房     铁路进站'),
        south ? 'South Square   /   Ferry   /   Departures' : 'North Hall   /   Departures',
        yellow,
      );
      break;
    case 'subway':
      legend('↑  地铁 2 / 4 号线      ' + (south ? '3、4 号口' : '1a、2a 号口'), 'Metro Lines 2 & 4');
      break;
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const glow = kind === 'gate' || kind === 'departures' || kind === 'display' ? 1.68 : 1.2;
  const m = new T.MeshBasicMaterial({ map, color: new T.Color(glow, glow, glow * 0.988) });
  faces.set(key, m);
  return m;
}

export function mountRailSigns(street: T.Group, underground: T.Group) {
  for (const [i, data] of fixtures.signs.entries()) {
    const [section, kind, u, v, h, width, height, angle, extra] = data as [
      string,
      string,
      number,
      number,
      number,
      number,
      number,
      number,
      string,
    ];
    const mesh = new T.Mesh(new T.PlaneGeometry(width, height), face(kind, extra, width, height));
    mesh.name = 'Railway ' + kind;
    mesh.userData.faceIndex = i;
    mesh.position.set(u + 0.074 * Math.sin(angle), h, -v + 0.074 * Math.cos(angle));
    mesh.rotation.y = angle;
    (section.startsWith('B1') ? underground : street).add(mesh);
  }
  for (const s of [-1, 1]) {
    const paint = paintedDirections(s > 0);
    const stripe = new T.Mesh(new T.PlaneGeometry(35.78, 3.44), paint);
    stripe.name = s > 0 ? '南广场地面导向' : '北站房地面导向';
    stripe.position.set(s * 48, 12.012, 32);
    stripe.rotation.set(-Math.PI / 2, s > 0 ? 0 : Math.PI, 0, 'YXZ');
    underground.add(stripe);
  }
}

function paintedDirections(south: boolean) {
  const canvas = document.createElement('canvas');
  const w = (canvas.width = 4096);
  canvas.height = 392;
  const ctx = canvas.getContext('2d')!;
  const ways = south
    ? [
        ['#71ab36', '游船码头', 'Boat Pier'],
        ['#dd652b', '网约车（南广场）', 'Ride Service (South)'],
        ['#3c6daf', 'P1 / P2   停车场', 'Parking'],
        ['#eab434', '出租车（南广场）', 'Taxi (South)'],
      ]
    : [
        ['#edb228', '出租车（北广场）', 'Taxi (North)'],
        ['#6576c0', 'P3 / P4   停车场', 'Parking'],
        ['#835aa9', '公交枢纽', 'Bus Terminal'],
        ['#a82d4c', '长途汽车', 'Coach Terminal'],
      ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ways.reverse().forEach(([color, cn, en], j) => {
    const y = 98 * j;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, w, 86);
    ctx.fillStyle = white;
    for (let i = 0; i < 4; i++) {
      const x = i * 1024;
      ctx.font = '600 40px "PingFang SC",sans-serif';
      ctx.fillText(cn, x + 224, y + 28, 395);
      ctx.font = '500 24px sans-serif';
      ctx.fillText(en, x + 224, y + 65, 394);
      for (let k = 0; k < 3; k++) {
        ctx.save();
        ctx.translate(x + 496 + 202 * k, y + 43);
        ctx.beginPath();
        ctx.moveTo(-26, -32);
        ctx.lineTo(0, -32);
        ctx.lineTo(29, 0);
        ctx.lineTo(0, 32);
        ctx.lineTo(-26, 32);
        ctx.lineTo(2, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  });
  const t = new T.CanvasTexture(canvas);
  t.anisotropy = 8;
  t.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map: t, alphaTest: 0.38, roughness: 0.43, metalness: 0.049 });
}
