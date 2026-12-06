import * as THREE from 'three';
import type { WorldData } from './types';
import { FrontBuilder, glyphAtlas, lampLit, panels, streetFront } from './frontKit';

// 观前街's white shop with the tiled pent eave (ISSUES B233; 一级清单第 5 项; 照片 gq_commons_13 2024-10). The house is the
// generator's (fillGaps.mjs, `g13`: two storeys, flat roof, no generated shop fronts); here its front and top: white piers
// down to the pavement with clear glass between, a band of pale cream stone over the shop with the name in raised letters,
// four big windows above, a pent eave of grey tiles across the front, and a set-back third storey under its own eave with a
// tall white pier at each end. The shop is not the real one's (用户 12-05「商户不要用原名」): a made-up name.

const NAME = '芯悦数码';
const WHITE = '#f1f0ec', STONE = '#ddd6c8', TILE = '#55585b', TILE_DARK = '#2e3134', FASCIA = '#e9e8e3', GLASS_C = '#cfe0da';
/** Heights above the pavement (m): the shop floor's top, the band's top, the windows, the eave, the top storey. */
const Z = { shop: 4.3, band: 5.5, win0: 5.75, win1: 7.9, eave0: 8.1, eave1: 9.3, top: 11.6 };

export function buildGuanqianTileShop(world: WorldData, heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'guanqianTileShop';
  const b = world.buildings.find((q) => q.g13);
  if (!b) { console.warn('[guanqianTileShop] no g13 house'); return group; }
  const f = streetFront(world, b, '观前街', heightAt);
  if (!f) { console.warn('[guanqianTileShop] no street front'); return group; }
  const { L } = f, kit = new FrontBuilder(f), box = kit.box.bind(kit);
  const bays = 4, PIER = 0.5, bw = (L - PIER) / bays;
  const piers = Array.from({ length: bays + 1 }, (_, i) => i * bw);
  // Piers: the two ends tall, up past the eave; the middle three down to the pavement under the band.
  piers.forEach((u, i) => {
    const end = i === 0 || i === bays;
    box(WHITE, u, u + PIER, 0, 0.45, 0, end ? Z.eave1 + 0.6 : Z.shop);
    kit.solid(u, u + PIER, 0, 0.45, Z.shop);
    if (end) box(FASCIA, u - 0.04, u + PIER + 0.04, -0.1, 0.5, Z.eave1 + 0.6, Z.eave1 + 0.72);
  });
  // The band of cream stone over the shop glass, the stone lintel under the windows above.
  box(STONE, PIER, L - PIER, 0, 0.42, Z.shop, Z.band);
  box(FASCIA, PIER, L - PIER, 0, 0.48, Z.band, Z.band + 0.14);
  // The upper floor: white piers between the four windows, the wall above them to the eave.
  for (const u of piers.slice(1, -1)) box(WHITE, u, u + PIER, 0, 0.3, Z.band + 0.14, Z.eave0);
  box(WHITE, PIER, L - PIER, 0, 0.3, Z.win1, Z.eave0);
  for (let i = 0; i < bays; i++) {
    const u0 = piers[i] + PIER, u1 = piers[i + 1];
    box(FASCIA, u0, u1, 0, 0.12, Z.win1 - 0.18, Z.win1);
  }
  // The pent eave: a white fascia along the front, the tiles sloping down to it from the wall.
  const out = 1.0;
  box(FASCIA, 0, L, out - 0.12, out, Z.eave0, Z.eave0 + 0.22);
  // Tiles in five courses stepping down and out from the wall to the fascia, each with a dark roll along its lip.
  const slope = (u0: number, u1: number, v0: number, v1: number, z0: number, z1: number) => {
    const k = 5;
    for (let i = 0; i < k; i++) {
      const a = v0 + ((v1 - v0) * i) / k, c = v0 + ((v1 - v0) * (i + 1)) / k, z = z1 - ((z1 - z0) * (i + 1)) / k;
      box(TILE, u0, u1, a, c + 0.04, z, z + (z1 - z0) / k + 0.1);
      box(TILE_DARK, u0, u1, c - 0.03, c + 0.06, z - 0.03, z + 0.06);
    }
  };
  slope(-0.1, L + 0.1, 0, out + 0.1, Z.eave0 + 0.22, Z.eave1);
  // The set-back top storey: a white box behind the eave, three windows, its own tiled eave and white end piers.
  const back = 1.6, deep = 4.2;
  box(WHITE, 0.9, L - 0.9, -back - deep, -back, Z.eave1 - 0.3, Z.top);
  box(FASCIA, 0.8, L - 0.8, -back - 0.08, -back + 0.5, Z.top, Z.top + 0.18);
  slope(0.7, L - 0.7, -back - 0.6, -back + 0.7, Z.top + 0.18, Z.top + 0.95);
  for (const u of [0.55, L - 0.95]) box(WHITE, u, u + 0.4, -back - 0.6, -back + 0.15, Z.eave1 - 0.3, Z.top + 1.1);
  kit.meshes(group);

  // Glass: the shop floor's clear, a bright inside (lit after dark); the upper windows pale green-white, blinds down.
  const shopGlass: Parameters<typeof panels>[1] = [], upper: Parameters<typeof panels>[1] = [], top: Parameters<typeof panels>[1] = [];
  for (let i = 0; i < bays; i++) {
    const u0 = piers[i] + PIER, u1 = piers[i + 1];
    shopGlass.push({ u0, u1, v: 0.08, z0: 0, z1: Z.shop });
    upper.push({ u0: u0 + 0.05, u1: u1 - 0.05, v: 0.06, z0: Z.win0, z1: Z.win1 - 0.18 });
  }
  const tw = (L - 2.6) / 3;
  for (let i = 0; i < 3; i++) top.push({ u0: 1.3 + i * tw + 0.15, u1: 1.3 + (i + 1) * tw - 0.15, v: -back + 0.01, z0: Z.eave1 + 0.35, z1: Z.top - 0.35 });
  const inside = shopInside();
  group.add(panels(f, shopGlass, lampLit(new THREE.MeshLambertMaterial({ map: inside, color: new THREE.Color('#d0d0d0'), emissiveMap: inside, emissive: new THREE.Color('#f2ecdc') }), 'gq13-shop')));
  group.add(panels(f, [...upper, ...top], lampLit(new THREE.MeshLambertMaterial({ color: new THREE.Color(GLASS_C), emissive: new THREE.Color('#2a2a22') }), 'gq13-win')));

  // The name in raised white-grey letters across the band.
  const chars = [...NAME], n = chars.length, s = 0.7, mid = L / 2;
  const letters: Parameters<typeof panels>[1] = chars.map((_, k) => ({ u0: mid + (k - n / 2) * s * 1.05, u1: mid + (k - n / 2) * s * 1.05 + s, v: 0.44, z0: (Z.shop + Z.band) / 2 - s / 2, z1: (Z.shop + Z.band) / 2 + s / 2, uv: [k / n, 0, (k + 1) / n, 1] }));
  group.add(panels(f, letters, new THREE.MeshLambertMaterial({ map: glyphAtlas(chars, '#c9ccd0', '600', '"PingFang SC", "Hiragino Sans GB", sans-serif'), transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -2 })));
  return group;
}

/** A shop floor seen through clear glass: dark inside going back, rows of ceiling lights, low white display tables,
 *  a bright back wall; a steel door frame and a sheen across. */
function shopInside(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 256;
  const g = cv.getContext('2d')!;
  const w = g.createLinearGradient(0, 0, 0, 256);
  w.addColorStop(0, '#77746c'); w.addColorStop(0.4, '#4f4d49'); w.addColorStop(1, '#3a3936');
  g.fillStyle = w; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#fffbe9';
  for (const [y, h] of [[10, 4], [26, 3], [38, 2], [47, 2]]) g.fillRect(10, y, 108, h);
  g.fillStyle = '#c9c5bb'; g.fillRect(0, 96, 128, 46);
  g.fillStyle = '#e9e6de';
  for (const [y, x0, x1] of [[176, 8, 58], [176, 70, 120], [204, 0, 52], [204, 76, 128]]) g.fillRect(x0, y, x1 - x0, 5);
  g.fillStyle = '#9a9790'; g.fillRect(62, 0, 4, 256);
  g.fillStyle = '#c4c6c8'; g.fillRect(54, 130, 3, 70); g.fillRect(71, 130, 3, 70);
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, 230); g.lineTo(90, 0); g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
