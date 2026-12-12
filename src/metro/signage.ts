import * as T from 'three';
import { interchangeAt, type Service } from './network';

const themes: Record<string, [string, string]> = {
  养育巷: ['#567062', '干将西路'],
  乐桥: ['#a37a3b', '怡园'],
  临顿路: ['#597f93', '凤凰街'],
  相门: ['#75675d', '相门城墙'],
  苏州火车站: ['#985342', '铁路苏州站'],
  北寺塔: ['#995a38', '报恩寺'],
  察院场: ['#8a544b', '观前街'],
  三元坊: ['#615c4a', '苏州文庙'],
  南门: ['#895558', '人民路'],
  南园北路: ['#65485c', '竹辉路'],
  拙政园苏博: ['#48575a', '苏州博物馆'],
  悬桥巷: ['#33776f', '临顿路'],
  望星桥苏大: ['#9b4331', '苏州大学'],
};

export const theme = (station: string) => themes[station];

function panel(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 256;
  paint(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }));
}

export function lineDiagram(s: Service) {
  const stops = [...s.line.stops];
  if (s.direction < 0) stops.reverse();
  return panel(1.56, 0.26, (g) => {
    g.fillStyle = '#f4f3e8';
    g.fillRect(0, 0, 1536, 256);
    g.fillStyle = s.line.color;
    g.fillRect(0, 0, 1536, 69);
    g.fillStyle = 'white';
    g.font = 'bold 44px sans-serif';
    g.fillText(s.line.id + ' 号线   LINE ' + s.line.id + '     往 ' + s.destination + '  →', 36, 51);
    g.fillStyle = s.line.color;
    g.fillRect(0, 126, 1536, 16);
    g.textAlign = 'center';
    stops.forEach((station, i) => {
      const x = ((i + 0.5) * 1536) / stops.length;
      g.fillStyle = s.line.color;
      g.beginPath();
      g.arc(x, 134, 24, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = station === s.station ? '#ee471b' : 'white';
      g.beginPath();
      g.arc(x, 134, 14, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#182434';
      g.fillText(station, x, 218, 270);
      const other = interchangeAt(station, s.line);
      if (other) {
        g.fillStyle = other.color;
        g.fillRect(x + 38, 79, 52, 48);
        g.fillStyle = 'white';
        g.fillText(String(other.id), x + 64, 119);
      }
    });
  });
}

export function stationPanel(station: string) {
  const [ink, landmark] = theme(station);
  return panel(5.9, 0.98, (g) => {
    const bg = g.createLinearGradient(0, 0, 1536, 230);
    bg.addColorStop(0, '#eee8d9');
    bg.addColorStop(1, '#f9faf5');
    g.fillStyle = bg;
    g.fillRect(0, 0, 1536, 256);
    g.fillStyle = ink;
    g.fillRect(0, 236, 1536, 20);
    g.font = 'bold 95px serif';
    g.fillText(station, 70, 121);
    g.font = '44px sans-serif';
    g.fillText('↑  ' + landmark, 73, 202);
    g.beginPath();
    g.arc(1160, 162, 139, 0, Math.PI * 2);
    g.strokeStyle = ink;
    g.lineWidth = 6;
    g.stroke();
    g.clip();
    for (let i = 0; i < 4; i++) {
      g.globalAlpha = 0.12 + i * 0.16;
      g.beginPath();
      g.moveTo(950, 260);
      for (let x = 950; x < 1400; x += 6)
        g.lineTo(x, 110 + i * 31 + 24 * Math.sin(x * 0.024 + i) + 7 * Math.cos(0.12 * x + i));
      g.lineTo(1400, 260);
      g.fill();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 3; i++) {
      const x = 1095 + 61 * i,
        y = 125 + i * 20;
      g.fillStyle = '#f8f6ef';
      g.fillRect(x, y, 65, 85);
      g.fillStyle = ink;
      g.fillRect(x + 26, y + 22, 16, 33);
      g.beginPath();
      g.moveTo(x - 16, y);
      g.lineTo(x + 26, y - 27);
      g.lineTo(x + 83, y);
      g.closePath();
      g.fill();
    }
  });
}
