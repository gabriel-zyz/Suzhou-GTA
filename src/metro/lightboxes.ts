import * as T from 'three';

// Original exhibits, printed to the backlit panels. All the photos are public domain.
const exhibits = [
  ['canal', '水巷', '沿河而行', 'CANALS OF SUZHOU', '水陆并行，河街相邻。', '平江路  ·  山塘街', '#173d48'],
  ['garden', '听雨', '拙政园', 'THE HUMBLE ADMINISTRATOR’S GARDEN', '留得枯荷听雨声。', '东北街 178 号', '#334d35'],
  ['museum', '光影', '苏州博物馆', 'SUZHOU MUSEUM', '让光线来做设计。', '东北街 204 号', '#2c3134'],
] as const;

export function exhibition() {
  return exhibits.map(([file, title, heading, en, poem, where, ink], index) => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 512;
    const g = canvas.getContext('2d')!;
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    const material = new T.MeshBasicMaterial({ map: t, color: new T.Color(1.53, 1.48, 1.41) });
    const image = new Image();
    const draw = () => {
      g.fillStyle = ink;
      g.fillRect(0, 0, 2048, 512);
      const left = index === 1 ? 0 : 1010;
      if (image.naturalWidth) {
        const h = (1038 * image.naturalHeight) / image.naturalWidth;
        g.save();
        g.beginPath();
        g.rect(left, 0, 1038, 512);
        g.clip();
        g.drawImage(image, left, (512 - h) * 0.45, 1038, h);
        g.restore();
      }
      g.save();
      g.translate(left ? 0 : 1038, 0);
      g.fillStyle = '#d6c9a9';
      g.font = '32px serif';
      g.fillText('苏 州    /    ' + title, 82, 91);
      g.fillRect(80, 126, 844, 1);
      g.fillStyle = '#fffaec';
      g.font = '600 112px "Songti SC",serif';
      g.fillText(heading, 73, 272);
      g.font = '500 28px sans-serif';
      g.fillText(en, 82, 326);
      g.fillStyle = '#e2d7c5';
      g.font = '36px "Songti SC",serif';
      g.fillText(poem, 80, 436);
      g.font = '25px sans-serif';
      g.textAlign = 'right';
      g.fillText(where, 924, 436);
      g.restore();
      const falloff = g.createLinearGradient(0, 0, 0, 512);
      for (const [p, a] of [
        [0, 0.44],
        [0.03, 0.1],
        [0.24, 0],
        [0.83, 0],
        [0.965, 0.12],
        [1, 0.43],
      ])
        falloff.addColorStop(p, 'rgba(0,0,0,' + a + ')');
      g.fillStyle = falloff;
      g.fillRect(0, 0, 2048, 512);
      t.needsUpdate = true;
    };
    draw();
    image.onload = draw;
    image.src = '/textures/metro/' + file + '.webp';
    return material;
  });
}
