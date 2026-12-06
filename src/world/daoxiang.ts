import * as THREE from 'three';
import type { WorldData } from './types';
import { FrontBuilder, glyphAtlas, lampLit, panels, streetFront } from './frontKit';

// 观前街's 稻香村 (ISSUES B233; 一级清单第 5 项; 照片 gq_commons_04 2024-10, 现实表 E5 北 252–262 第 21 行): the 2020
// renovation's cream stone front — fluted pilasters, two rows of steel-framed windows with the name in gold between, a long
// stone balcony over the shops, a fluted parapet on piers with a stepped gable over the west bays, the name down a panel
// between two tall windows. The house itself is the table's (3 storeys, flat roof); here its street front is skinned over.
// The photo's five bays and more are pressed into the row's 9 m: tall window, name panel, tall window, three bays.
// Not the shop's own name (用户 12-05「商户不要用原名」): 米香村, the chain's pun (shopfronts.mjs).

const NAME = '米香村';
const STONE = '#d6cfc0', RIB = '#e3ddd0', BALUSTER = '#ddd6c8', GOLD = '#c8a24e', BOARD = '#1a1c1b';
/** How far the stone skin stands proud of the house's wall; the windows sit back in it. */
const SKIN = 0.3, GLASS = 0.12;
/** Heights above the pavement (m). */
const Z = { skin0: 3.45, board0: 3.65, board1: 4.3, slab0: 4.3, slab1: 4.5, rail: 5.4, cornice0: 10.9, cornice1: 11.45 };

export function buildDaoxiang(world: WorldData, heightAt: (x: number, y: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'daoxiang';
  const b = world.buildings.find((q) => q.tr === '观前街:21' && q.tc === 'E5');
  if (!b) { console.warn('[daoxiang] 观前街:21 (E5) not found'); return group; }
  const f = streetFront(world, b, '观前街', heightAt);
  if (!f) { console.warn('[daoxiang] no street front'); return group; }
  const { L, P } = f, top = b.h;
  const kit = new FrontBuilder(f), box = kit.box.bind(kit), quad = kit.quad.bind(kit);

  // Bays between pilasters: tall window, the name panel, tall window, then three bays of two windows with a gold glyph between.
  const widths = [1.55, 1.2, 1.55, 1.55, 1.55, 1.6], total = widths.reduce((s, w) => s + w, 0), k = L / total;
  const cuts = [0];
  for (const w of widths) cuts.push(cuts[cuts.length - 1] + w * k);
  const PIL = 0.3;
  type Win = [number, number];
  const tall: Win[] = [[5.6, 10.5]], pair: Win[] = [[5.6, 7.15], [8.55, 10.5]];
  const glass: { u0: number; u1: number; z0: number; z1: number }[] = [];
  for (let i = 0; i < widths.length; i++) {
    const u0 = cuts[i] + PIL / 2 * (i > 0 ? 1 : 2), u1 = cuts[i + 1] - PIL / 2 * (i < widths.length - 1 ? 1 : 2);
    const wins = i === 1 ? [] : i === 0 || i === 2 ? tall : pair;
    const m = 0.2;
    const wu0 = u0 + m, wu1 = u1 - m;
    // The skin, cut round the windows.
    let z = Z.skin0;
    for (const [w0, w1] of wins) {
      quad(STONE, P(u0, SKIN, z), P(u1, SKIN, z), P(u1, SKIN, w0), P(u0, SKIN, w0));
      quad(STONE, P(u0, SKIN, w0), P(wu0, SKIN, w0), P(wu0, SKIN, w1), P(u0, SKIN, w1));
      quad(STONE, P(wu1, SKIN, w0), P(u1, SKIN, w0), P(u1, SKIN, w1), P(wu1, SKIN, w1));
      // Reveals back to the glass, and a sill.
      quad(RIB, P(wu0, GLASS, w0), P(wu0, SKIN, w0), P(wu0, SKIN, w1), P(wu0, GLASS, w1));
      quad(RIB, P(wu1, SKIN, w0), P(wu1, GLASS, w0), P(wu1, GLASS, w1), P(wu1, SKIN, w1));
      quad(RIB, P(wu0, SKIN, w1), P(wu1, SKIN, w1), P(wu1, GLASS, w1), P(wu0, GLASS, w1));
      box(RIB, wu0 - 0.05, wu1 + 0.05, GLASS, SKIN + 0.06, w0 - 0.08, w0);
      glass.push({ u0: wu0, u1: wu1, z0: w0, z1: w1 });
      z = w1;
    }
    quad(STONE, P(u0, SKIN, z), P(u1, SKIN, z), P(u1, SKIN, Z.cornice0), P(u0, SKIN, Z.cornice0));
    // A recessed frame round each bay's stone between the windows (the photo's panels).
    if (i >= 3) box(RIB, wu0, wu1, SKIN, SKIN + 0.03, 7.3, 7.32), box(RIB, wu0, wu1, SKIN, SKIN + 0.03, 8.38, 8.4);
  }
  // Pilasters, fluted: a pier with four ribs proud of it, from the balcony to the cornice; the two ends turn back to the wall.
  const pier = (i: number): [number, number] => (i === 0 ? [0, PIL] : i === widths.length ? [L - PIL, L] : [cuts[i] - PIL / 2, cuts[i] + PIL / 2]);
  for (let i = 0; i <= widths.length; i++) {
    const [a, d] = pier(i);
    box(STONE, a, d, 0, SKIN + 0.08, Z.slab1, Z.cornice0);
    for (let r = 0; r < 4; r++) {
      const r0 = a + (d - a) * (0.1 + r * 0.22), r1 = r0 + (d - a) * 0.12;
      box(RIB, r0, r1, SKIN + 0.08, SKIN + 0.13, Z.slab1 + 0.1, Z.cornice0 - 0.2);
    }
  }
  // The cornice: two steps out.
  box(STONE, 0, L, 0, SKIN + 0.28, Z.cornice0, Z.cornice0 + 0.25);
  box(RIB, -0.05, L + 0.05, 0, SKIN + 0.4, Z.cornice0 + 0.25, Z.cornice1);
  // The parapet: a wall with fine vertical flutes, piers over the pilasters rising above it, a stepped gable over the name panel;
  // turned back along both sides so it reads as a wall, not a sheet.
  const P0 = Z.cornice1, P1 = Math.max(top + 0.6, P0 + 1.3), back = 1.6;
  box(STONE, 0, L, SKIN - 0.05, SKIN + 0.15, P0, P1);
  box(STONE, -0.0, 0.2, -back, SKIN + 0.15, P0, P1);
  box(STONE, L - 0.2, L, -back, SKIN + 0.15, P0, P1);
  for (let u = 0.15; u < L - 0.15; u += 0.13) box(RIB, u, u + 0.05, SKIN + 0.15, SKIN + 0.2, P0 + 0.15, P1 - 0.12);
  box(RIB, -0.05, L + 0.05, SKIN - 0.08, SKIN + 0.24, P1 - 0.12, P1);
  for (let i = 0; i <= widths.length; i++) {
    const [c0, c1] = pier(i);
    box(STONE, c0, c1, SKIN - 0.1, SKIN + 0.3, P0, P1 + 0.45);
    box(RIB, c0 - 0.03, c1 + 0.03, SKIN - 0.12, SKIN + 0.33, P1 + 0.45, P1 + 0.55);
  }
  // The gable over the panel and its two windows: three steps up to the middle.
  const gu0 = cuts[0] + PIL / 2, gu1 = cuts[3] - PIL / 2, gm = (gu0 + gu1) / 2;
  for (const [half, dz] of [[0.5, 0.45], [0.33, 0.95], [0.16, 1.45]] as const) {
    const w = (gu1 - gu0) * half;
    box(STONE, gm - w, gm + w, SKIN - 0.05, SKIN + 0.17, P1, P1 + dz);
    box(RIB, gm - w - 0.03, gm + w + 0.03, SKIN - 0.07, SKIN + 0.22, P1 + dz - 0.08, P1 + dz);
  }
  // The balcony over the shops: a slab out on the stone, a balustrade along its edge and ends.
  const BO = SKIN + 0.85;
  box(STONE, -0.1, L + 0.1, 0, BO, Z.slab0, Z.slab1);
  box(RIB, -0.12, L + 0.12, BO - 0.02, BO + 0.06, Z.slab0 + 0.04, Z.slab1 - 0.02);
  const railTop = Z.rail, railOut = BO - 0.12;
  box(BALUSTER, -0.1, L + 0.1, railOut - 0.08, railOut + 0.08, railTop - 0.1, railTop);
  box(BALUSTER, -0.1, L + 0.1, railOut - 0.07, railOut + 0.07, Z.slab1, Z.slab1 + 0.1);
  for (let u = 0.12; u < L - 0.05; u += 0.17) {
    box(BALUSTER, u - 0.035, u + 0.035, railOut - 0.035, railOut + 0.035, Z.slab1 + 0.1, railTop - 0.1);
    box(BALUSTER, u - 0.055, u + 0.055, railOut - 0.055, railOut + 0.055, Z.slab1 + 0.32, Z.slab1 + 0.5);
  }
  for (const u of [-0.1, L + 0.1]) {
    const s = u < 0 ? 1 : -1;
    box(BALUSTER, Math.min(u, u + s * 0.16), Math.max(u, u + s * 0.16), SKIN, BO, railTop - 0.1, railTop);
    for (let v = SKIN + 0.12; v < railOut - 0.1; v += 0.17) box(BALUSTER, u + s * 0.05 - 0.035, u + s * 0.05 + 0.035, v - 0.035, v + 0.035, Z.slab1 + 0.1, railTop - 0.1);
  }
  // Piers at the balcony's ends, standing out of the shop front up to the slab.
  // (Not one in the middle: it stood in front of the shop's own sign, B233 blind look.)
  for (const u of [0, L]) {
    const u0 = Math.max(0, u - 0.25), u1 = Math.min(L, u + 0.25);
    box(STONE, u0, u1, 0, SKIN + 0.1, 0.0, Z.slab0);
    kit.solid(u0, u1, 0, SKIN + 0.14, Z.slab0);
    for (let r = 0; r < 3; r++) box(RIB, u0 + 0.06 + r * 0.14, u0 + 0.12 + r * 0.14, SKIN + 0.1, SKIN + 0.14, 0.4, Z.slab0 - 0.3);
  }
  // Under the balcony: the stone band above the shop glass, and two black boards with the name in gold.
  box(STONE, 0, L, 0, SKIN, Z.skin0, Z.slab0);
  const boards: [number, number][] = [[0.45, L / 2 - 0.45], [L / 2 + 0.45, L - 0.45]];
  for (const [u0, u1] of boards) box(BOARD, u0, u1, SKIN, SKIN + 0.06, Z.board0, Z.board1 - 0.05);

  // The blade signs at the two ends (photo: dark green on the west, navy on the east), the name down them in roundels.
  const blades: [number, string][] = [[-0.35, '#24453a'], [L + 0.35, '#1f2d4a']];
  for (const [u, c] of blades) {
    box(c, u - 0.08, u + 0.08, SKIN, SKIN + 0.95, 5.7, 9.2);
    box('#c9c3b5', u - 0.1, u + 0.1, SKIN, SKIN + 0.08, 5.65, 9.25);
  }
  kit.meshes(group);

  // The windows: dark glass with steel glazing bars; lit from inside after dark with the street lamps.
  const pane = paneTexture();
  group.add(panels(f, glass.map((w) => ({ ...w, v: GLASS, uv: [0, 0, 3, Math.max(2, Math.round((w.z1 - w.z0) / 0.45))] as [number, number, number, number] })),
    lampLit(new THREE.MeshLambertMaterial({ map: pane, emissive: new THREE.Color('#3a2e1c') }), 'daoxiang-glass')));

  // The name in gold: down the panel, one glyph to each east bay between its windows, on both boards, and down both blades
  // (each side of them: seen from either way along the street).
  const chars = [...NAME], n = chars.length;
  const list: Parameters<typeof panels>[1] = [];
  const glyph = (k: number, uc: number, zc: number, s: number, v: number) => list.push({ u0: uc - s / 2, u1: uc + s / 2, v, z0: zc - s / 2, z1: zc + s / 2, uv: [k / n, 0, (k + 1) / n, 1] });
  const pu = (cuts[1] + cuts[2]) / 2;
  chars.forEach((_, k) => glyph(k, pu, 9.6 - k * 1.45, 0.95, SKIN + 0.02));
  chars.forEach((_, k) => glyph(k, (cuts[3 + k] + cuts[4 + k]) / 2, 7.85, 0.8, SKIN + 0.02));
  for (const [u0, u1] of boards) chars.forEach((_, k) => glyph(k, u0 + ((u1 - u0) * (k + 0.5)) / 3, (Z.board0 + Z.board1 - 0.05) / 2, 0.42, SKIN + 0.065));
  const gold = new THREE.MeshLambertMaterial({ map: glyphAtlas(chars, GOLD, '700', '"Kaiti SC", "STKaiti", "KaiTi", "PingFang SC", serif'), transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, emissive: new THREE.Color('#2a2010') });
  group.add(panels(f, list, gold));
  // Down the blades: glyphs on both broad faces, which face along the street.
  for (const [u] of blades) {
    const side: number[] = [];
    const suv: number[] = [];
    chars.forEach((_, k) => {
      const zc = 8.6 - k * 1.05, h = 0.36;
      for (const s0 of [-1, 1]) {
        const uu = u + s0 * 0.085, v0 = SKIN + 0.475 - h, v1 = SKIN + 0.475 + h;
        const q = s0 > 0 ? [f.P(uu, v1, zc - h), f.P(uu, v0, zc - h), f.P(uu, v0, zc + h), f.P(uu, v1, zc + h)] : [f.P(uu, v0, zc - h), f.P(uu, v1, zc - h), f.P(uu, v1, zc + h), f.P(uu, v0, zc + h)];
        for (const p of [q[0], q[1], q[2], q[0], q[2], q[3]]) side.push(p[0], p[2], -p[1]);
        const a = k / n, c = (k + 1) / n;
        suv.push(a, 0, c, 0, c, 1, a, 0, c, 1, a, 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(side, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, gold));
  }
  return group;
}
/** One pane of glazing: dark glass, a thin steel bar round it (repeated across the window by its uv). */
function paneTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 64);
  sky.addColorStop(0, '#5d6a74');
  sky.addColorStop(1, '#2c3238');
  g.fillStyle = sky;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#3d4247';
  g.lineWidth = 5;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
