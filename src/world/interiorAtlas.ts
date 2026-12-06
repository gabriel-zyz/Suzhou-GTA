import * as THREE from 'three';
import { releaseCanvasAfterUpload } from './meshBuilder';

// The texture atlas for shop interiors: floors, walls and the stocked
// shelves, menus, mirrors and display cases that tell one shop from the
// next. Painted on a canvas at startup like the facade atlas. 8 x 8 tiles;
// surfaces pick a tile (see the `aTile` attribute in shopLayouts.ts) and may
// repeat it.

export const TILE_COLS = 8;
/** Rows of tiles: the eight of the shop insides, a ninth for the shopfronts (door panels, posters), a tenth for the lights and later additions. */
export const TILE_ROWS = 10;
const S = 256;

export const Tile = {
  White: 0, FloorTile: 1, FloorWood: 2, FloorTerrazzo: 3, FloorStone: 4, FloorCheck: 5, FloorRed: 6, Ceiling: 7,
  WallPlaster: 8, WallWood: 9, WallKitchen: 10, WallBrick: 11, WallPaper: 12, WallRed: 13, CeilingWood: 14, Shutter: 15,
  ShelfSnacks: 16, Fridge: 17, ShelfMedicine: 18, ShelfTea: 19, ShelfBooks: 20, ShelfBread: 21, Pegboard: 22, ShelfParcels: 23,
  MenuNoodle: 24, MenuFast: 25, MenuTea: 26, MenuCafe: 27, Kitchen: 28, Bottles: 29, Mirror: 30, Clothes: 31,
  Shoes: 32, Glasses: 33, GoldWall: 34, PhonePoster: 35, Silk: 36, Scrolls: 37, BankWall: 38, HotelWall: 39,
  Fruit: 40, Flowers: 41, GoldCase: 42, PhoneCase: 43, Mahjong: 44, Screen: 45, Whiteboard: 46, Listings: 47,
  Lottery: 48, FishTank: 49, StageScreen: 50, GymWall: 51, ClinicWall: 52, Deli: 53, Fans: 54, Neon: 55,
  ShutterRent: 56, MenuRed: 57, CounterWood: 58, GlassCase: 59, PetWall: 60, Bagua: 61, Jars: 62, Plug: 63,
  Lattice: 64, Posters: 65, PosterPink: 66, FoodPoster: 67, Stained: 68, Comic: 69, Atm: 70, Tube: 71,
  Shuchang: 72, QrStand: 73, PjLattice: 74, PjBoards: 75,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

const HEI = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const KAI = '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", "SimSun", serif';

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(list: T[], r: Rng): T => list[Math.floor(r() * list.length) % list.length];

function fill(g: Ctx, c: string, x = 0, y = 0, w = S, h = S): void {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}

function text(g: Ctx, s: string, x: number, y: number, size: number, color: string, font = HEI, weight = '700', align: CanvasTextAlign = 'center'): void {
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

function noise(g: Ctx, r: Rng, amount = 0.06, count = 700, x = 0, y = 0, w = S, h = S): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = r() < 0.6 ? `rgba(30,25,20,${r() * amount})` : `rgba(255,255,250,${r() * amount})`;
    g.fillRect(x + r() * w, y + r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

function vgrad(g: Ctx, x: number, y: number, w: number, h: number, a: string, b: string): void {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, a);
  gr.addColorStop(1, b);
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
}

/** Soft dark patches: dirt trodden in, damp, grease (art-style「店里面」blotch). */
function blotch(g: Ctx, r: Rng, count: number, color: string, size: [number, number], alpha: [number, number]): void {
  for (let i = 0; i < count; i++) {
    const x = r() * S, y = r() * S, rad = size[0] + r() * (size[1] - size[0]);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, color.replace('A', String(alpha[0] + r() * (alpha[1] - alpha[0]))));
    gr.addColorStop(1, color.replace('A', '0'));
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** Smoke and years yellowing a wall from the ceiling down (art-style shopWallMat). */
function smoke(g: Ctx, r: Rng, depth = 0.24): void {
  vgrad(g, 0, 0, S, S * depth, 'rgba(160,130,80,0.25)', 'rgba(160,130,80,0)');
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(168,154,128,${0.1 + r() * 0.12})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
}

function tiles(g: Ctx, n: number, base: [number, number, number], vary: number, grout: string, lw: number, r: Rng): void {
  const s = S / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const k = (r() - 0.5) * vary;
      g.fillStyle = `rgb(${base[0] + k},${base[1] + k},${base[2] + k})`;
      g.fillRect(i * s, j * s, s, s);
    }
  }
  g.strokeStyle = grout;
  g.lineWidth = lw;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * s); g.lineTo(S, i * s); g.stroke();
  }
}

/** Shelf boards across the tile, calling `item` for each slot along each shelf. */
function shelves(g: Ctx, rows: number, board: string, back: string, r: Rng, item: (x: number, y: number, w: number, h: number, r: Rng) => number): void {
  fill(g, back);
  const rh = S / rows;
  for (let i = 0; i < rows; i++) {
    const y0 = i * rh, base = y0 + rh - 7;
    let x = 4;
    while (x < S - 6) x += item(x, base, S - 4 - x, rh - 14, r) + 2;
    fill(g, board, 0, base, S, 7);
    fill(g, 'rgba(0,0,0,0.25)', 0, base + 7, S, 2);
  }
}

const BRIGHT = ['#d8322b', '#f0b429', '#2e7dd1', '#3aa655', '#e46aa0', '#ff8c2a', '#7a4cc2', '#f4f1e6', '#20a6a6', '#c9d93a'];

const MENUS = {
  noodle: [['焖肉面', '18'], ['爆鱼面', '22'], ['虾仁面', '38'], ['大排面', '20'], ['小馄饨', '12'], ['生煎包', '15'], ['蟹粉面', '58']],
  red: ['松鼠桂鱼', '响油鳝糊', '碧螺虾仁', '樱桃肉', '莼菜汤', '蟹粉豆腐'],
};

// ---------- painters, one per tile ----------

type Painter = (g: Ctx, r: Rng) => void;

const PAINT: Record<number, Painter> = {
  [Tile.White]: (g) => fill(g, '#ffffff'),
  // 60 cm tiles, grey-beige, the joints gone dark, trodden dirt in patches (art-style floorTileMat).
  [Tile.FloorTile]: (g, r) => { tiles(g, 4, [217, 212, 200], 8, 'rgba(60,56,48,0.45)', 2.5, r); noise(g, r, 0.06, 500); blotch(g, r, 7, 'rgba(122,116,104,A)', [20, 60], [0.06, 0.14]); },
  [Tile.FloorWood]: (g, r) => {
    const rows = 8, h = S / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 120;
      while (x < S) {
        const w = 90 + r() * 80, k = (r() - 0.5) * 26;
        g.fillStyle = `rgb(${158 + k},${110 + k},${70 + k * 0.6})`;
        g.fillRect(x, i * h, w, h);
        g.strokeStyle = 'rgba(70,40,20,0.18)';
        for (let l = 0; l < 4; l++) { g.beginPath(); g.moveTo(x, i * h + 4 + l * 7 + r() * 3); g.lineTo(x + w, i * h + 4 + l * 7 + r() * 3); g.stroke(); }
        fill(g, 'rgba(50,28,12,0.5)', x, i * h, 2, h);
        x += w;
      }
      fill(g, 'rgba(50,28,12,0.45)', 0, i * h, S, 2);
    }
  },
  [Tile.FloorTerrazzo]: (g, r) => {
    fill(g, '#d6d0c3');
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = pick(['#8f8a80', '#3e3b38', '#f3efe6', '#a65b45', '#6f7f6a', '#b9b2a4'], r);
      const s = 1 + r() * 4;
      g.fillRect(r() * S, r() * S, s, s * (0.6 + r() * 0.8));
    }
    g.strokeStyle = '#b89a5c'; g.lineWidth = 2;
    g.strokeRect(1, 1, S - 2, S - 2);
    g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
  },
  [Tile.FloorStone]: (g, r) => { tiles(g, 4, [118, 115, 108], 16, '#4c4943', 3, r); noise(g, r, 0.08, 900); blotch(g, r, 6, 'rgba(50,46,40,A)', [20, 60], [0.08, 0.16]); },
  [Tile.FloorCheck]: (g) => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) fill(g, (i + j) % 2 ? '#1f1f22' : '#efece4', i * 32, j * 32, 32, 32);
  },
  [Tile.FloorRed]: (g, r) => { tiles(g, 4, [150, 72, 48], 18, '#5e2c1c', 3, r); noise(g, r, 0.07, 600); blotch(g, r, 6, 'rgba(60,30,20,A)', [20, 60], [0.08, 0.16]); },
  // A plain plastered ceiling, greyed and stained (the tube lights are their own boxes: shopLayouts.ts shell).
  [Tile.Ceiling]: (g, r) => {
    fill(g, '#e8e6e0'); noise(g, r, 0.05, 500);
    blotch(g, r, 5, 'rgba(150,130,90,A)', [24, 70], [0.06, 0.14]);
  },
  [Tile.WallPlaster]: (g, r) => { fill(g, '#efece4'); noise(g, r, 0.05, 600); smoke(g, r); vgrad(g, 0, S * 0.94, S, S * 0.06, '#8d877c', '#6e695f'); },
  [Tile.WallWood]: (g, r) => {
    fill(g, '#f0ece2'); noise(g, r, 0.04, 400, 0, 0, S, S * 0.45);
    // Dado of framed timber panels below a rail.
    fill(g, '#5b3826', 0, S * 0.45, S, S * 0.55);
    for (let i = 0; i < 2; i++) {
      g.strokeStyle = '#3c2216'; g.lineWidth = 6;
      g.strokeRect(i * 128 + 14, S * 0.5, 100, S * 0.42);
      fill(g, '#6a432e', i * 128 + 20, S * 0.5 + 6, 88, S * 0.42 - 12);
    }
    fill(g, '#3c2216', 0, S * 0.43, S, 9);
  },
  // 面馆、小吃店: white tiles 1.2 m up to a blue-grey trim, whitewash above yellowed by the steam and smoke.
  [Tile.WallKitchen]: (g, r) => {
    fill(g, '#efece4'); smoke(g, r, 0.35);
    const y0 = Math.round(S * (1 - 1.2 / 3.2));
    fill(g, '#f6f6f2', 0, y0, S, S - y0);
    g.strokeStyle = 'rgba(120,120,110,0.4)'; g.lineWidth = 1.5;
    for (let y = y0; y < S; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let x = 0; x < S; x += 16) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, S); g.stroke(); }
    fill(g, '#7a8a9a', 0, y0 - 4, S, 4);
    blotch(g, r, 4, 'rgba(150,120,70,A)', [10, 30], [0.05, 0.12]);
  },
  [Tile.WallBrick]: (g, r) => {
    fill(g, '#9a9184');
    const bh = 16, bw = 48;
    for (let row = 0; row < S / bh; row++) {
      for (let x = (row % 2) * -bw / 2; x < S; x += bw) {
        const k = (r() - 0.5) * 30;
        g.fillStyle = `rgb(${150 + k},${78 + k * 0.6},${58 + k * 0.4})`;
        g.fillRect(x + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
    noise(g, r, 0.1, 800);
  },
  [Tile.WallPaper]: (g, r) => {
    fill(g, '#e7e3d0');
    g.fillStyle = '#b9b38f';
    for (let y = 0; y < S; y += 32) for (let x = (y / 32) % 2 * 16; x < S; x += 32) {
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.fill();
    }
    noise(g, r, 0.03, 300);
    smoke(g, r, 0.18);
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#7a6a52', '#5a4c38');
  },
  [Tile.WallRed]: (g) => {
    vgrad(g, 0, 0, S, S, '#a3191c', '#7c1013');
    g.strokeStyle = '#d6aa4a'; g.lineWidth = 4;
    g.strokeRect(14, 14, S - 28, S - 28);
    g.lineWidth = 1.5;
    g.strokeRect(22, 22, S - 44, S - 44);
  },
  [Tile.CeilingWood]: (g, r) => {
    fill(g, '#8a6a4a');
    for (let x = 0; x < S; x += 16) fill(g, `rgba(40,25,10,${0.1 + r() * 0.15})`, x, 0, 1.5, S);
    for (const y of [40, 168]) { fill(g, '#3d2617', 0, y, S, 26); fill(g, 'rgba(255,230,180,0.15)', 0, y, S, 4); }
  },
  [Tile.Shutter]: (g, r) => {
    for (let y = 0; y < S; y += 8) { vgrad(g, 0, y, S, 8, '#b9bcbd', '#8a8e90'); }
    noise(g, r, 0.08, 500);
    fill(g, '#6c7072', 0, S - 14, S, 14);
    fill(g, '#3a3d3f', S / 2 - 10, S - 26, 20, 12);
  },
  [Tile.ShelfSnacks]: (g, r) => shelves(g, 5, '#f4f4f0', '#dcdcd6', r, (x, y, _w, h) => {
    const w = 12 + r() * 16, hh = h * (0.55 + r() * 0.4), c = pick(BRIGHT, r);
    fill(g, c, x, y - hh, w, hh);
    fill(g, 'rgba(255,255,255,0.55)', x + 2, y - hh * 0.7, w - 4, hh * 0.25);
    fill(g, r() < 0.3 ? '#e8322f' : '#f5d33b', x, y - 2, 8, 6);
    return w;
  }),
  [Tile.Fridge]: (g, r) => {
    fill(g, '#2b2f33');
    for (let d = 0; d < 2; d++) {
      const x0 = d * 128 + 8;
      vgrad(g, x0, 8, 112, S - 16, '#eef6fa', '#c6d6dc');
      for (let s = 0; s < 5; s++) {
        const base = 8 + (s + 1) * ((S - 16) / 5) - 4;
        const c = pick(['#d8322b', '#2e9a4b', '#3e8fd8', '#f0a020', '#e9eef0', '#8a2b6c'], r);
        for (let x = x0 + 4; x < x0 + 106; x += 12) {
          fill(g, c, x, base - 34, 9, 34);
          fill(g, c, x + 3, base - 42, 3, 8);
          fill(g, 'rgba(255,255,255,0.5)', x + 1, base - 30, 2, 22);
        }
        fill(g, '#9aa4a8', x0, base, 112, 3);
      }
      fill(g, '#9aa1a5', x0 + 100, S / 2 - 30, 5, 60);
    }
  },
  [Tile.ShelfMedicine]: (g, r) => shelves(g, 6, '#ffffff', '#e7eff0', r, (x, y, _w, h) => {
    const w = 14 + r() * 10, hh = h * (0.5 + r() * 0.35);
    fill(g, '#fbfbf8', x, y - hh, w, hh);
    fill(g, pick(['#1f6fbf', '#2ea05a', '#d23a32', '#f0a020', '#7a4cc2'], r), x, y - hh * 0.6, w, hh * 0.25);
    return w;
  }),
  [Tile.ShelfTea]: (g, r) => shelves(g, 4, '#5b3826', '#7a5236', r, (x, y, _w, h) => {
    const w = 22 + r() * 8, hh = h * (0.6 + r() * 0.3), c = pick(['#9e1b1b', '#c79b2e', '#2e6a3c', '#1f3f6e', '#e8d9b0'], r);
    fill(g, c, x, y - hh, w, hh);
    fill(g, 'rgba(0,0,0,0.25)', x, y - hh, w, 3);
    fill(g, '#f3e2a8', x + 4, y - hh * 0.7, w - 8, hh * 0.35);
    text(g, pick(['茶', '春', '红', '绿', '龙井'], r), x + w / 2, y - hh * 0.52, 9, '#5a1a10', KAI, '800');
    return w;
  }),
  [Tile.ShelfBooks]: (g, r) => shelves(g, 5, '#7b5434', '#3b2a1e', r, (x, y, _w, h) => {
    const w = 5 + r() * 9, hh = h * (0.7 + r() * 0.28);
    fill(g, pick(['#8a2b2b', '#2b4a8a', '#2b7a4a', '#d8c9a8', '#3a3a3a', '#c4772b', '#f2efe6', '#5a2b6a'], r), x, y - hh, w, hh);
    fill(g, 'rgba(255,240,200,0.5)', x, y - hh * 0.8, w, 2);
    return w;
  }),
  [Tile.ShelfBread]: (g, r) => shelves(g, 4, '#b4875a', '#e9dcc4', r, (x, y, _w, h) => {
    const w = 26 + r() * 12, hh = h * (0.35 + r() * 0.25);
    g.fillStyle = pick(['#c98a3e', '#b06a2a', '#e0a95a', '#8a4a20', '#f0d9a8'], r);
    g.beginPath(); g.ellipse(x + w / 2, y - hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,240,200,0.4)';
    g.beginPath(); g.ellipse(x + w / 2, y - hh * 0.65, w / 3, hh / 6, 0, 0, Math.PI * 2); g.fill();
    return w;
  }),
  [Tile.Pegboard]: (g, r) => {
    fill(g, '#b08a5a');
    g.fillStyle = 'rgba(60,40,20,0.5)';
    for (let y = 8; y < S; y += 14) for (let x = 8; x < S; x += 14) g.fillRect(x, y, 2.5, 2.5);
    for (let i = 0; i < 22; i++) {
      const x = 10 + r() * 230, y = 10 + r() * 150, c = pick(['#d8322b', '#2b2b2b', '#c0c4c6', '#f0b429', '#2e6ad1'], r);
      fill(g, c, x, y, 5, 20 + r() * 30);
      fill(g, c, x - 5, y, 15, 6);
    }
    for (let x = 0; x < S; x += 40) fill(g, pick(['#c4a06a', '#a07a4a', '#8a6a4a'], r), x + 2, 190, 36, 60);
  },
  [Tile.ShelfParcels]: (g, r) => shelves(g, 4, '#5f6a73', '#e4e2dc', r, (x, y, _w, h) => {
    const w = 24 + r() * 26, hh = h * (0.45 + r() * 0.5);
    const bag = r() < 0.35;
    fill(g, bag ? pick(['#d8d4cc', '#2b2b2b', '#e8c23a'], r) : `rgb(${190 + r() * 20},${150 + r() * 15},${100 + r() * 15})`, x, y - hh, w, hh);
    fill(g, '#ffffff', x + 4, y - hh + 4, Math.min(16, w - 8), 9);
    text(g, `${Math.floor(r() * 9)}-${Math.floor(r() * 99)}`, x + 10, y - hh + 9, 6, '#222', HEI, '700');
    return w;
  }),
  // 价目牌 over the till, red with white letters: the toppings and their prices (art-style menuBoard).
  [Tile.MenuNoodle]: (g, r) => {
    fill(g, '#efe9dc'); noise(g, r, 0.04, 300);
    fill(g, '#a8262a', 16, 20, S - 32, 190);
    fill(g, 'rgba(0,0,0,0.12)', 16, 196, S - 32, 14);
    text(g, '本店面点', S / 2, 42, 22, '#f6f0e0', KAI, '800');
    MENUS.noodle.slice(0, 6).forEach(([n, p], i) => {
      const x = i < 3 ? 36 : 140, y = 80 + (i % 3) * 40;
      text(g, n, x, y, 19, '#f6f0e0', HEI, '700', 'left');
      text(g, p, x + 92, y, 17, '#f6f0e0', HEI, '800', 'right');
    });
    vgrad(g, 0, S * 0.92, S, S * 0.08, '#8d877c', '#6e695f');
  },
  [Tile.MenuFast]: (g) => {
    fill(g, '#2b2b2e');
    fill(g, '#d22b26', 0, 0, S, 46);
    text(g, '超值套餐', S / 2, 24, 24, '#ffd23a', HEI, '900');
    for (let i = 0; i < 3; i++) {
      const x = 8 + i * 83;
      vgrad(g, x, 54, 78, 120, '#fff3d6', '#f7d08a');
      g.fillStyle = '#c47a2a'; g.beginPath(); g.ellipse(x + 39, 100, 26, 12, 0, Math.PI, 0); g.fill();
      fill(g, '#3a8a2a', x + 13, 100, 52, 5); fill(g, '#7a3a1a', x + 13, 105, 52, 8); fill(g, '#d89a4a', x + 13, 113, 52, 6);
      fill(g, '#d22b26', x + 50, 125, 22, 34); for (let k = 0; k < 4; k++) fill(g, '#f5c13a', x + 52 + k * 5, 115, 3, 14);
      text(g, `¥${[25, 32, 39][i]}`, x + 39, 162, 18, '#d22b26', HEI, '900');
    }
    fill(g, '#efe9dc', 0, 180, S, 76);
    vgrad(g, 0, S * 0.92, S, S * 0.08, '#8d877c', '#6e695f');
  },
  [Tile.MenuTea]: (g) => {
    fill(g, '#fdf6ea');
    fill(g, '#f3a6b8', 0, 0, S, 40);
    text(g, '人气饮品', S / 2, 21, 22, '#ffffff', HEI, '900');
    const cups = ['#c99a6a', '#f2b8c8', '#9ed67a', '#ffcf5a', '#8a5a3a', '#f7f0e0'];
    cups.forEach((c, i) => {
      const x = 22 + (i % 3) * 80, y = 56 + Math.floor(i / 3) * 86;
      fill(g, 'rgba(255,255,255,0.9)', x - 4, y - 4, 60, 76);
      g.fillStyle = c; g.beginPath(); g.moveTo(x + 8, y + 10); g.lineTo(x + 44, y + 10); g.lineTo(x + 40, y + 52); g.lineTo(x + 12, y + 52); g.fill();
      for (let k = 0; k < 6; k++) { g.fillStyle = '#2a1a10'; g.beginPath(); g.arc(x + 16 + (k % 3) * 9, y + 45 - Math.floor(k / 3) * 6, 2.5, 0, 7); g.fill(); }
      fill(g, '#e2e2e2', x + 6, y + 4, 40, 6);
      text(g, `${12 + i * 3}`, x + 26, y + 63, 13, '#e8506a', HEI, '900');
    });
    vgrad(g, 0, S * 0.92, S, S * 0.08, '#c9b9a5', '#a9998a');
  },
  [Tile.MenuCafe]: (g, r) => {
    fill(g, '#efe9dc'); noise(g, r, 0.03, 200);
    fill(g, '#2b302c', 18, 18, S - 36, 180);
    g.strokeStyle = '#8a6a4a'; g.lineWidth = 8; g.strokeRect(18, 18, S - 36, 180);
    text(g, 'COFFEE', S / 2, 44, 24, '#f4f1e6', 'Georgia, serif', '700');
    [['美式', '22'], ['拿铁', '28'], ['澳白', '30'], ['碧螺春拿铁', '32']].forEach(([n, p], i) => {
      text(g, n, 40, 82 + i * 28, 16, '#e9e6dc', HEI, '500', 'left');
      text(g, p, 214, 82 + i * 28, 16, '#f0c87a', HEI, '700', 'right');
    });
    vgrad(g, 0, S * 0.92, S, S * 0.08, '#6e5a46', '#4e3e2e');
  },
  [Tile.Kitchen]: (g, r) => {
    tiles(g, 10, [238, 239, 235], 5, '#c9cbc6', 1.5, r);
    vgrad(g, 0, 0, S, 70, '#c9cdd0', '#9aa0a4');
    fill(g, '#7a8084', 0, 66, S, 6);
    fill(g, '#a9aeb2', 0, 168, S, 88);
    fill(g, '#d9dcde', 0, 166, S, 6);
    for (let i = 0; i < 4; i++) {
      const x = 14 + i * 62;
      vgrad(g, x, 118, 44, 50, '#d9dde0', '#8a9094');
      fill(g, '#5a5f63', x - 2, 116, 48, 4);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(x + 22 + (r() - 0.5) * 16, 100 - k * 14, 12, 8, 0, 0, 7); g.fill(); }
    }
  },
  [Tile.Bottles]: (g, r) => {
    vgrad(g, 0, 0, S, S, '#3a2618', '#24170e');
    for (let s = 0; s < 3; s++) {
      const base = 70 + s * 75;
      fill(g, 'rgba(255,190,90,0.35)', 0, base - 66, S, 60);
      for (let x = 6; x < S - 10; x += 14 + r() * 4) {
        const c = pick(['#5a7a2a', '#8a3a1a', '#c9a24a', '#e9e2cf', '#2a4a6a', '#6a1a2a'], r), h = 36 + r() * 18;
        fill(g, c, x, base - h, 10, h);
        fill(g, c, x + 3, base - h - 12, 4, 12);
        fill(g, 'rgba(255,255,255,0.35)', x + 2, base - h + 4, 2, h - 8);
      }
      fill(g, '#6a4a2a', 0, base, S, 5);
    }
  },
  [Tile.Mirror]: (g) => {
    fill(g, '#f3efe8');
    fill(g, '#2b2b2b', 30, 18, 196, 160);
    vgrad(g, 36, 24, 184, 148, '#cfdde4', '#97aab3');
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath(); g.moveTo(60, 24); g.lineTo(110, 24); g.lineTo(70, 172); g.lineTo(36, 172); g.fill();
    for (let i = 0; i < 6; i++) { g.fillStyle = '#fff9e0'; g.beginPath(); g.arc(50 + i * 31, 12, 6, 0, 7); g.fill(); }
    fill(g, '#ffffff', 40, 186, 176, 10);
    ['#2e7dd1', '#e46aa0', '#3aa655', '#f0b429'].forEach((c, i) => fill(g, c, 60 + i * 36, 166, 12, 20));
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#8d877c', '#6e695f');
  },
  [Tile.Clothes]: (g, r) => {
    fill(g, '#f2efe8');
    fill(g, '#c9c4ba', 0, 36, S, 6);
    for (let x = 6; x < S; x += 24) {
      const c = pick(['#2b3a5a', '#e9e6dc', '#8a2b2b', '#5a6a3a', '#d8a9b0', '#3a3a3a', '#c9a46a', '#6a8ab0'], r);
      fill(g, '#888', x + 9, 38, 2, 8);
      g.fillStyle = c;
      g.beginPath(); g.moveTo(x, 50); g.lineTo(x + 20, 50); g.lineTo(x + 22, 130 + r() * 20); g.lineTo(x - 2, 130 + r() * 20); g.fill();
      fill(g, 'rgba(0,0,0,0.15)', x + 18, 50, 3, 80);
    }
    fill(g, '#d8d2c6', 0, 168, S, 4);
    for (let x = 8; x < S; x += 40) for (let k = 0; k < 4; k++) fill(g, pick(['#2b3a5a', '#e9e6dc', '#8a2b2b', '#c9a46a', '#3a3a3a'], r), x, 210 - k * 9, 32, 8);
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#8d877c', '#6e695f');
  },
  [Tile.Shoes]: (g, r) => shelves(g, 6, '#ffffff', '#ecebe6', r, (x, y, _w, h) => {
    const w = 30, c = pick(['#f4f4f0', '#2b2b2b', '#d8322b', '#2e7dd1', '#8a5a3a', '#e8c23a'], r);
    g.fillStyle = c;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 28, y); g.lineTo(x + 27, y - h * 0.35); g.lineTo(x + 14, y - h * 0.45); g.lineTo(x + 3, y - h * 0.8); g.lineTo(x, y - h * 0.75); g.fill();
    fill(g, '#ffffff', x, y - 4, 28, 4);
    return w + 6;
  }),
  [Tile.Glasses]: (g, r) => {
    fill(g, '#e8dcc6'); noise(g, r, 0.04, 300);
    for (let row = 0; row < 7; row++) {
      fill(g, '#f8f4ec', 0, 18 + row * 32, S, 3);
      for (let x = 10; x < S - 30; x += 40) {
        g.strokeStyle = pick(['#222', '#8a4a2a', '#c0c0c0', '#c9a24a', '#2b4a8a'], r); g.lineWidth = 2.5;
        g.beginPath(); g.ellipse(x + 8, 10 + row * 32, 8, 6, 0, 0, 7); g.ellipse(x + 26, 10 + row * 32, 8, 6, 0, 0, 7); g.stroke();
      }
    }
  },
  [Tile.GoldWall]: (g) => {
    vgrad(g, 0, 0, S, S, '#9c1418', '#6e0c10');
    g.strokeStyle = '#e2b84a'; g.lineWidth = 3; g.strokeRect(12, 12, S - 24, S - 24);
    text(g, '黄金', S / 2, 66, 54, '#f5cf62', KAI, '900');
    for (let i = 0; i < 3; i++) {
      fill(g, '#3a0a0a', 24 + i * 72, 120, 64, 90);
      vgrad(g, 28 + i * 72, 124, 56, 82, '#4a1010', '#2a0606');
      g.strokeStyle = '#f2c94c'; g.lineWidth = 2;
      g.beginPath(); g.arc(56 + i * 72, 150, 14, 0.2, Math.PI - 0.2); g.stroke();
      fill(g, '#f2c94c', 48 + i * 72, 180, 16, 8);
    }
  },
  [Tile.PhonePoster]: (g) => {
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#1b2a5a'); gr.addColorStop(1, '#6a2a8a');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    fill(g, '#111', 140, 40, 70, 140);
    const sg = g.createLinearGradient(140, 40, 210, 180); sg.addColorStop(0, '#5ad1ff'); sg.addColorStop(1, '#ff5ab8');
    g.fillStyle = sg; g.fillRect(144, 46, 62, 128);
    text(g, '新品上市', 72, 80, 28, '#ffffff', HEI, '900');
    text(g, '影像旗舰', 72, 116, 18, '#cfd8ff', HEI, '500');
    fill(g, '#f2f2f2', 0, 200, S, 56);
  },
  [Tile.Silk]: (g, r) => shelves(g, 5, '#5b3826', '#efe6d4', r, (x, y, _w, h) => {
    const d = Math.min(h * 0.8, 30), c = pick(['#c8202a', '#e8b4c8', '#2a6aa8', '#f2d27a', '#3a8a5a', '#f4efe2', '#7a2a6a'], r);
    g.fillStyle = c; g.beginPath(); g.arc(x + d / 2, y - d / 2, d / 2, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.arc(x + d / 2, y - d / 2, d / 4, 0, 7); g.stroke();
    return d;
  }),
  [Tile.Scrolls]: (g, r) => {
    fill(g, '#efe9db'); noise(g, r, 0.04, 300);
    for (let i = 0; i < 3; i++) {
      const x = 14 + i * 82;
      fill(g, '#5a3a22', x - 4, 14, 66, 6);
      fill(g, '#d8c9a2', x, 20, 58, 180);
      fill(g, '#f3ecd8', x + 5, 28, 48, 164);
      if (i === 1) {
        for (let k = 0; k < 4; k++) text(g, '山水清音'[k], x + 29, 50 + k * 36, 26, '#2a2420', KAI, '800');
      } else {
        // Ink-wash hills fading into mist, layer over layer, a boat on the water below.
        for (let k = 0; k < 3; k++) {
          const by = 70 + k * 34, a = 0.25 + k * 0.22;
          g.fillStyle = `rgba(50,55,52,${a})`;
          g.beginPath(); g.moveTo(x + 5, by + 40);
          g.quadraticCurveTo(x + 12 + r() * 8, by - 18 - r() * 16, x + 24 + r() * 6, by + 6);
          g.quadraticCurveTo(x + 36 + r() * 6, by - 26 - r() * 10, x + 53, by + 14);
          g.lineTo(x + 53, by + 40); g.closePath(); g.fill();
        }
        fill(g, 'rgba(60,60,60,0.7)', x + 22, 178, 14, 3);
      }
      fill(g, '#c0302a', x + 38, 176, 9, 9);
      fill(g, '#5a3a22', x - 4, 198, 66, 7);
    }
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#7a6a52', '#5a4c38');
  },
  [Tile.BankWall]: (g) => {
    fill(g, '#eceae4');
    fill(g, '#b4161d', 0, 0, S, 70);
    g.strokeStyle = '#ffffff'; g.lineWidth = 6;
    g.beginPath(); g.arc(46, 35, 20, 0, 7); g.stroke(); g.strokeRect(38, 27, 16, 16);
    text(g, '欢迎光临', 150, 36, 26, '#ffffff', HEI, '800');
    fill(g, '#141414', 20, 92, S - 40, 96);
    ['美元 6.81', '欧元 7.42', '日元 4.63', '港币 0.87'].forEach((t, i) => text(g, t, 40 + (i % 2) * 104, 116 + Math.floor(i / 2) * 44, 16, '#ff3a2a', HEI, '700', 'left'));
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#8d877c', '#6e695f');
  },
  [Tile.HotelWall]: (g) => {
    fill(g, '#5b4030');
    for (let x = 0; x < S; x += 32) fill(g, 'rgba(0,0,0,0.18)', x, 0, 2, S);
    ['北京', '东京', '伦敦', '纽约'].forEach((c, i) => {
      const x = 34 + i * 63;
      g.fillStyle = '#f4efe2'; g.beginPath(); g.arc(x, 60, 20, 0, 7); g.fill();
      g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 60); g.lineTo(x + Math.sin(i * 1.7) * 14, 60 - Math.cos(i * 1.7) * 14); g.moveTo(x, 60); g.lineTo(x + 9, 60); g.stroke();
      text(g, c, x, 96, 13, '#e9dcc0', HEI, '600');
    });
    fill(g, '#c9a45a', 40, 128, 176, 44);
    text(g, 'WELCOME', S / 2, 151, 24, '#3b2a1a', 'Georgia, serif', '700');
  },
  [Tile.Fruit]: (g, r) => {
    fill(g, '#6a4a2a');
    for (let i = 0; i < 4; i++) {
      const c = pick(['#f08a1a', '#d8261e', '#8ac83a', '#6a2a7a', '#f2d23a', '#e85a4a'], r);
      const y0 = i * 64;
      fill(g, '#8a6a3a', 0, y0, S, 64);
      for (let k = 0; k < 60; k++) {
        g.fillStyle = c; g.beginPath(); g.arc(8 + r() * 240, y0 + 8 + r() * 48, 9 + r() * 3, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(4 + r() * 240, y0 + 6 + r() * 48, 2.5, 0, 7); g.fill();
      }
      fill(g, '#3e2a16', 0, y0 + 60, S, 4);
    }
  },
  [Tile.Flowers]: (g, r) => {
    fill(g, '#2e5a2a');
    for (let k = 0; k < 260; k++) {
      g.fillStyle = r() < 0.25 ? '#4a8a3a' : pick(['#d8263a', '#f2f2ea', '#f5c23a', '#f08ab0', '#8a4ac8', '#ff7a3a'], r);
      g.beginPath(); g.arc(r() * S, r() * S, 5 + r() * 6, 0, 7); g.fill();
    }
  },
  [Tile.GoldCase]: (g, r) => {
    vgrad(g, 0, 0, S, S, '#8a1418', '#5a0a0c');
    for (let k = 0; k < 18; k++) {
      const x = 20 + r() * 210, y = 20 + r() * 210;
      g.strokeStyle = '#f2c94c'; g.lineWidth = 2 + r() * 2;
      if (r() < 0.5) { g.beginPath(); g.ellipse(x, y, 14 + r() * 10, 9 + r() * 6, r(), 0, 7); g.stroke(); }
      else { fill(g, '#f2c94c', x, y, 18, 10); fill(g, '#fff0b0', x + 2, y + 2, 14, 2); }
    }
    fill(g, 'rgba(255,255,255,0.12)', 0, 0, S, S * 0.3);
  },
  [Tile.PhoneCase]: (g, r) => {
    fill(g, '#d8c4a4');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const x = 16 + i * 60, y = 30 + j * 110;
      fill(g, '#1a1a1a', x, y, 36, 72);
      const sg = g.createLinearGradient(x, y, x + 36, y + 72); sg.addColorStop(0, pick(['#4a9aff', '#ff6ab0', '#6aff9a', '#ffd04a'], r)); sg.addColorStop(1, '#2a2a6a');
      g.fillStyle = sg; g.fillRect(x + 3, y + 4, 30, 64);
      fill(g, '#f4f4f4', x - 4, y + 78, 44, 12);
    }
  },
  [Tile.Mahjong]: (g) => {
    fill(g, '#1f7a4a');
    for (let side = 0; side < 4; side++) {
      g.save(); g.translate(S / 2, S / 2); g.rotate((side * Math.PI) / 2);
      for (let k = 0; k < 9; k++) {
        fill(g, '#f4efdc', -90 + k * 20, 92, 17, 22);
        fill(g, '#2a8a5a', -90 + k * 20, 110, 17, 4);
      }
      g.restore();
    }
    for (let k = 0; k < 6; k++) fill(g, '#f4efdc', 96 + (k % 3) * 22, 108 + Math.floor(k / 3) * 26, 18, 22);
  },
  [Tile.Screen]: (g, r) => {
    fill(g, '#141618');
    const sg = g.createLinearGradient(0, 16, 0, 200); sg.addColorStop(0, '#2a6ad8'); sg.addColorStop(1, '#3ad18a');
    g.fillStyle = sg; g.fillRect(12, 12, S - 24, 190);
    for (let k = 0; k < 12; k++) fill(g, pick(['#ffd23a', '#ff4a6a', '#ffffff', '#2a2a2a'], r), 20 + r() * 200, 30 + r() * 150, 8 + r() * 30, 6 + r() * 20);
    fill(g, '#2a2d30', 0, 210, S, 46);
  },
  [Tile.Whiteboard]: (g) => {
    fill(g, '#ece9e2');
    fill(g, '#9aa0a4', 10, 14, S - 20, 170);
    fill(g, '#fbfbf8', 16, 20, S - 32, 158);
    text(g, '期末冲刺', 70, 44, 22, '#c8202a', HEI, '800');
    text(g, 'x²+2x+1=0', 90, 92, 22, '#1f3f9e', 'Georgia, serif', '600');
    text(g, '∴ x = −1', 86, 132, 20, '#1f3f9e', 'Georgia, serif', '600');
    text(g, '必考!!', 200, 150, 18, '#c8202a', HEI, '900');
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#8d877c', '#6e695f');
  },
  [Tile.Listings]: (g, r) => {
    fill(g, '#eceae4');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const x = 10 + i * 61, y = 10 + j * 70;
      fill(g, '#ffffff', x, y, 56, 64);
      fill(g, pick(['#9ab8d0', '#c4b49a', '#a9c49a'], r), x + 4, y + 4, 48, 32);
      fill(g, '#d8d4cc', x + 12, y + 14, 24, 22);
      text(g, `${80 + Math.floor(r() * 300)}万`, x + 28, y + 48, 13, '#c8202a', HEI, '800');
    }
  },
  [Tile.Lottery]: (g, r) => {
    fill(g, '#141414');
    text(g, '开奖公告', S / 2, 26, 22, '#ffd23a', HEI, '900');
    for (let row = 0; row < 6; row++) for (let k = 0; k < 7; k++) {
      g.fillStyle = k < 5 ? '#d82a2a' : '#2a6ad8'; g.beginPath(); g.arc(28 + k * 33, 66 + row * 32, 12, 0, 7); g.fill();
      text(g, `${1 + Math.floor(r() * 35)}`, 28 + k * 33, 67 + row * 32, 12, '#ffffff', HEI, '800');
    }
  },
  [Tile.FishTank]: (g, r) => {
    vgrad(g, 0, 0, S, S, '#5ab8d8', '#1f5a8a');
    fill(g, '#c9b48a', 0, S - 30, S, 30);
    for (let k = 0; k < 14; k++) {
      const x = 20 + r() * 210, y = 30 + r() * 170, c = pick(['#f08a2a', '#e9e2cf', '#d8322b', '#8a9aa4'], r);
      g.fillStyle = c; g.beginPath(); g.ellipse(x, y, 14, 6, 0, 0, 7); g.fill();
      g.beginPath(); g.moveTo(x + 12, y); g.lineTo(x + 22, y - 6); g.lineTo(x + 22, y + 6); g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (let k = 0; k < 30; k++) { g.beginPath(); g.arc(200 + r() * 20, r() * S, 2 + r() * 2, 0, 7); g.fill(); }
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 8; g.strokeRect(0, 0, S, S);
  },
  [Tile.StageScreen]: (g) => {
    vgrad(g, 0, 0, S, S, '#8a1418', '#5a0a0c');
    for (let x = 0; x < S; x += 18) fill(g, 'rgba(0,0,0,0.18)', x, 0, 7, S);
    fill(g, '#e2b84a', 0, 0, S, 18);
  },
  [Tile.GymWall]: (g) => {
    vgrad(g, 0, 0, S, 170, '#cfdde4', '#97aab3');
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.moveTo(40, 0); g.lineTo(90, 0); g.lineTo(50, 170); g.lineTo(0, 170); g.fill();
    fill(g, '#2b2b2b', 0, 170, S, 86);
    text(g, 'NO PAIN NO GAIN', S / 2, 192, 20, '#f0c419', HEI, '900');
    for (let i = 0; i < 6; i++) { fill(g, '#555', 20 + i * 38, 222, 30, 8); fill(g, '#111', 18 + i * 38, 216, 8, 20); fill(g, '#111', 42 + i * 38, 216, 8, 20); }
  },
  [Tile.ClinicWall]: (g) => {
    fill(g, '#eef4f6');
    fill(g, '#2a8ac8', 0, 0, S, 14);
    fill(g, '#ffffff', 40, 40, 110, 140);
    g.fillStyle = '#f4f4f4'; g.strokeStyle = '#7ab8d8'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(70, 70); g.quadraticCurveTo(95, 55, 120, 70); g.lineTo(115, 140); g.lineTo(105, 140); g.lineTo(95, 105); g.lineTo(85, 140); g.lineTo(75, 140); g.closePath(); g.fill(); g.stroke();
    text(g, '爱牙护齿', 95, 164, 16, '#2a8ac8', HEI, '800');
    fill(g, '#d8e4e8', 170, 60, 70, 120);
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#9aa8ac', '#7a888c');
  },
  [Tile.Deli]: (g, r) => {
    vgrad(g, 0, 0, S, S, '#f4f1ea', '#d8d2c6');
    for (let i = 0; i < 3; i++) {
      const y = 20 + i * 80;
      fill(g, '#e9e6de', 10, y + 40, S - 20, 10);
      for (let k = 0; k < 16; k++) {
        g.fillStyle = pick(['#7a3418', '#9a4a1e', '#5a2410', '#c2702e', '#8a2a1a'], r);
        g.beginPath(); g.ellipse(18 + r() * 220, y + 26 + r() * 14, 12 + r() * 10, 8 + r() * 4, r(), 0, 7); g.fill();
      }
    }
    fill(g, 'rgba(255,255,255,0.18)', 0, 0, S, S * 0.25);
  },
  [Tile.Fans]: (g, r) => {
    fill(g, '#efe6d2'); noise(g, r, 0.04, 300);
    for (let i = 0; i < 6; i++) {
      const x = 46 + (i % 3) * 82, y = 90 + Math.floor(i / 3) * 96;
      g.fillStyle = '#5a3a22'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 40, Math.PI * 1.1, Math.PI * 1.9); g.fill();
      g.fillStyle = pick(['#f4ecd8', '#f2d8d8', '#d8e8f2'], r); g.beginPath(); g.moveTo(x, y); g.arc(x, y, 37, Math.PI * 1.12, Math.PI * 1.88); g.fill();
      g.fillStyle = '#efe6d2'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 14, Math.PI * 1.1, Math.PI * 1.9); g.fill();
      g.fillStyle = pick(['#c8202a', '#2a5a3a', '#2a2a2a'], r); g.beginPath(); g.arc(x - 6 + r() * 12, y - 26, 4, 0, 7); g.fill();
    }
  },
  [Tile.Neon]: (g) => {
    fill(g, '#1b0f2e');
    g.shadowBlur = 12;
    for (const [s, x, y, c, size] of [['K歌之王', 128, 70, '#ff4ad8', 36], ['GAME ON', 128, 150, '#3af0ff', 30]] as [string, number, number, string, number][]) {
      g.shadowColor = c; text(g, s, x, y, size, c, HEI, '900');
    }
    g.shadowBlur = 0;
    fill(g, '#ff4ad8', 20, 200, S - 40, 3); fill(g, '#3af0ff', 20, 210, S - 40, 3);
  },
  [Tile.ShutterRent]: (g, r) => {
    PAINT[Tile.Shutter](g, r);
    fill(g, '#c8202a', 64, 70, 128, 80);
    text(g, '旺铺招租', 128, 98, 26, '#ffe8a0', HEI, '900');
    text(g, '138xxxx8888', 128, 132, 15, '#ffffff', HEI, '700');
  },
  [Tile.MenuRed]: (g, r) => {
    fill(g, '#efe9dc'); noise(g, r, 0.03, 200);
    fill(g, '#8a1418', 20, 16, S - 40, 196);
    g.strokeStyle = '#d6aa4a'; g.lineWidth = 4; g.strokeRect(26, 22, S - 52, 184);
    MENUS.red.forEach((n, i) => {
      const x = S - 54 - i * 30;
      [...n].forEach((ch, k) => text(g, ch, x, 46 + k * 34, 24, '#f5cf62', KAI, '800'));
    });
    vgrad(g, 0, S * 0.94, S, S * 0.06, '#7a6a52', '#5a4c38');
  },
  [Tile.CounterWood]: (g, r) => {
    fill(g, '#7a4e30');
    for (let x = 0; x < S; x += 32) { fill(g, `rgba(40,20,10,${0.15 + r() * 0.1})`, x, 0, 2, S); }
    g.strokeStyle = '#4a2c18'; g.lineWidth = 8; g.strokeRect(4, 4, S - 8, S - 8);
    noise(g, r, 0.08, 400);
  },
  [Tile.GlassCase]: (g) => {
    fill(g, '#9aa0a4');
    vgrad(g, 6, 6, S - 12, S * 0.62, '#e4eef2', '#b8c8cf');
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.moveTo(30, 6); g.lineTo(70, 6); g.lineTo(40, S * 0.62); g.lineTo(6, S * 0.62); g.fill();
    fill(g, '#9aa4a8', 6, S * 0.36, S - 12, 3);
    fill(g, '#f2f0ea', 6, S * 0.66, S - 12, S * 0.31);
  },
  [Tile.PetWall]: (g, r) => {
    fill(g, '#f0ead8');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      const x = 8 + i * 62, y = 10 + j * 76;
      fill(g, '#ffffff', x, y, 56, 68);
      g.fillStyle = pick(['#d8a05a', '#f4f0e6', '#3a3a3a', '#a07a5a'], r);
      g.beginPath(); g.ellipse(x + 28, y + 48, 16, 11, 0, 0, 7); g.fill();
      g.beginPath(); g.arc(x + 28, y + 30, 10, 0, 7); g.fill();
      g.strokeStyle = '#9aa4a8'; g.lineWidth = 2;
      for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(x + k * 9.3, y); g.lineTo(x + k * 9.3, y + 68); g.stroke(); }
    }
  },
  [Tile.Bagua]: (g) => {
    fill(g, '#e8c23a');
    g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(S / 2, 110, 46, 0, 7); g.fill();
    g.fillStyle = '#f4efdc'; g.beginPath(); g.arc(S / 2, 110, 46, -Math.PI / 2, Math.PI / 2); g.fill();
    g.beginPath(); g.arc(S / 2, 87, 23, 0, 7); g.fill();
    g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(S / 2, 133, 23, 0, 7); g.fill();
    for (let k = 0; k < 8; k++) {
      g.save(); g.translate(S / 2, 110); g.rotate((k * Math.PI) / 4);
      for (let l = 0; l < 3; l++) fill(g, '#1a1a1a', -14, -66 - l * 7, 28, 4);
      g.restore();
    }
    text(g, '神机妙算', S / 2, 214, 30, '#8a1418', KAI, '900');
  },
  [Tile.Jars]: (g, r) => shelves(g, 3, '#5b3826', '#d8c9a8', r, (x, y, _w, h) => {
    const w = 34 + r() * 10, hh = h * (0.7 + r() * 0.25);
    g.fillStyle = pick(['#6a3a1a', '#4a2a14', '#8a5a2a'], r);
    g.beginPath(); g.ellipse(x + w / 2, y - hh / 2, w / 2, hh / 2, 0, 0, 7); g.fill();
    fill(g, '#c8202a', x + w / 2 - 9, y - hh * 0.7, 18, 18);
    text(g, '酒', x + w / 2, y - hh * 0.7 + 9, 12, '#1a1a1a', KAI, '900');
    return w;
  }),
  [Tile.Plug]: (g, r) => {
    vgrad(g, 0, 0, S, S, '#f6ecd6', '#8a7a62');
    for (let k = 0; k < 10; k++) fill(g, `rgba(60,40,25,${0.2 + r() * 0.3})`, r() * 220, 90 + r() * 60, 20 + r() * 40, 60 + r() * 90);
    fill(g, 'rgba(255,255,240,0.8)', 30, 10, 196, 10);
  },
  // 木格门: one leaf of an old shop's timber doors, a lattice over paper above, a plain panel below.
  [Tile.Lattice]: (g, r) => {
    fill(g, '#5a3520');
    const x0 = 16, x1 = S - 16, y0 = 14, y1 = Math.round(S * 0.64);
    fill(g, '#e2d3b2', x0, y0, x1 - x0, y1 - y0);
    noise(g, r, 0.05, 160);
    g.fillStyle = '#5a3520';
    for (let k = 1; k < 5; k++) g.fillRect(x0 + ((x1 - x0) / 5) * k - 2.5, y0, 5, y1 - y0);
    for (let k = 1; k < 8; k++) g.fillRect(x0, y0 + ((y1 - y0) / 8) * k - 2.5, x1 - x0, 5);
    fill(g, '#4a2a18', x0, y1 + 14, x1 - x0, S - y1 - 30);
    g.strokeStyle = '#6a4228'; g.lineWidth = 4; g.strokeRect(x0 + 12, y1 + 26, x1 - x0 - 24, S - y1 - 54);
  },
  // 平江路's timber doors (ISSUES B234; pj_commons_05 _26 _28): a light to mid brown 木格门, 步步锦 lattice over dark glass
  // above, a plain panel (裙板) below.
  [Tile.PjLattice]: (g, r) => {
    fill(g, '#ab8460');
    noise(g, r, 0.06, 160);
    const x0 = 18, x1 = S - 18, y0 = 16, y1 = Math.round(S * 0.62);
    fill(g, '#7a6a5a', x0, y0, x1 - x0, y1 - y0);
    vgrad(g, x0, y0, x1 - x0, y1 - y0, 'rgba(255,250,235,0.25)', 'rgba(40,30,20,0.25)');
    g.fillStyle = '#c0976a';
    for (let k = 1; k < 3; k++) g.fillRect(x0 + ((x1 - x0) / 3) * k - 4, y0, 8, y1 - y0);
    for (let k = 1; k < 6; k++) g.fillRect(x0, y0 + ((y1 - y0) / 6) * k - 4, x1 - x0, 8);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) {
      const cx = x0 + ((x1 - x0) * (i + 0.5)) / 3, cy = y0 + ((y1 - y0) * (j + 0.5)) / 6;
      if ((i + j) % 2) g.fillRect(cx - 18, cy - 3, 36, 6); else g.fillRect(cx - 3, cy - 9, 6, 18);
    }
    fill(g, '#9c7652', x0, y1 + 12, x1 - x0, S - y1 - 28);
    g.strokeStyle = '#b08660'; g.lineWidth = 5; g.strokeRect(x0 + 14, y1 + 26, x1 - x0 - 28, S - y1 - 56);
  },
  // 排门板: an old shop's boards standing in its opening, planks up and down, two battens across.
  [Tile.PjBoards]: (g, r) => {
    fill(g, '#9e7a54');
    for (let k = 0; k < 4; k++) {
      fill(g, k % 2 ? '#98734f' : '#a6825c', k * 64 + 2, 0, 60, S);
      fill(g, 'rgba(40,25,15,0.55)', k * 64, 0, 3, S);
    }
    noise(g, r, 0.08, 160);
    fill(g, '#7f5d3e', 0, 40, S, 14);
    fill(g, '#7f5d3e', 0, S - 56, S, 14);
  },
  // Posters stuck on a shop's glass: promotions, a KTV's singers, a flat to let.
  [Tile.Posters]: (g, r) => {
    fill(g, '#f4f2ec');
    const colors = ['#f1c40f', '#e74c3c', '#3498db', '#2ecc71', '#e67e22', '#9b59b6'];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = 10 + i * 124, y = 10 + j * 124, c = colors[Math.floor(r() * colors.length)];
      fill(g, c, x, y, 112, 112);
      fill(g, '#ffffff', x + 10, y + 12, 92, 16);
      fill(g, 'rgba(255,255,255,0.85)', x + 10, y + 36, 60, 10);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.arc(x + 70, y + 78, 22, 0, 7); g.fill();
      text(g, pick(['特价', '新品', '招租', '开业', '优惠', '会员'], r), x + 56, y + 20, 13, c);
    }
  },
  // A dance hall's posters either side of its stair door: pink, a couple dancing.
  [Tile.PosterPink]: (g, r) => {
    fill(g, '#fde7ef');
    g.strokeStyle = '#c2185b'; g.lineWidth = 8; g.strokeRect(6, 6, S - 12, S - 12);
    fill(g, '#c2185b', 26, 26, S - 52, 40);
    text(g, '交谊舞 · 国标', S / 2, 46, 22, '#ffffff');
    fill(g, '#f2a8c4', 26, 82, S - 52, 120);
    g.fillStyle = '#7a1040';
    for (const [x, d] of [[S / 2 - 26, 1], [S / 2 + 26, -1]]) {
      g.beginPath(); g.arc(x, 112, 11, 0, 7); g.fill();
      g.beginPath(); g.moveTo(x - 14, 126); g.lineTo(x + 14, 126); g.lineTo(x + 8 + d * 6, 196); g.lineTo(x - 8 + d * 6, 196); g.fill();
    }
    noise(g, r, 0.03, 120);
    text(g, '每晚 19:00', S / 2, 224, 20, '#c2185b');
  },
  // A chain's new-product posters on its glass (art-style「连锁店门面」cfPoster): a bright ground, the food in the middle, one line of big letters.
  [Tile.FoodPoster]: (g, r) => {
    const grounds = ['#d7141f', '#f2a81d', '#1f6fb2', '#2a8a3e', '#e8541e'];
    for (let i = 0; i < 2; i++) {
      const x = i * 128, c = grounds[Math.floor(r() * grounds.length)];
      fill(g, '#f2f0ea', x, 0, 128, S);
      fill(g, c, x + 6, 6, 116, S - 12);
      fill(g, 'rgba(255,255,255,0.14)', x + 6, 6, 116, 90);
      g.fillStyle = pick(['#e8a640', '#c8742a', '#f2d46a', '#a8522a'], r);
      g.beginPath(); g.ellipse(x + 64, 140, 42, 30, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(x + 52, 130, 14, 7, -0.3, 0, 7); g.fill();
      text(g, pick(['新品', '超值', '尝鲜', '限时', '人气'], r), x + 64, 52, 34, '#ffffff', HEI, '900');
      fill(g, '#ffffff', x + 24, 196, 80, 12);
      text(g, pick(['¥19.9', '¥9.9', '¥29', '第二份半价'], r), x + 64, 228, 20, '#ffffff');
    }
  },
  // 满洲窗: coloured panes in a dark timber grid (陶陶居, 点都德).
  [Tile.Stained]: (g, r) => {
    fill(g, '#3a2414');
    const colors = ['#c8402a', '#2f7a4a', '#2a5a9a', '#e0b030', '#e8e0c8', '#8a3a7a'];
    const n = 4, cell = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      fill(g, colors[(i * 3 + j * 5 + Math.floor(r() * 2)) % colors.length], i * cell + 6, j * cell + 6, cell - 12, cell - 12);
      fill(g, 'rgba(255,255,255,0.18)', i * cell + 6, j * cell + 6, cell - 12, 10);
    }
    g.strokeStyle = '#d6a72b'; g.lineWidth = 3; g.strokeRect(S / 2 - 30, S / 2 - 30, 60, 60);
  },
  // 太二's white wall drawn over in black: faces, speech bubbles, a fish, slogans in rough letters.
  [Tile.Comic]: (g, r) => {
    fill(g, '#f2f0ea');
    g.strokeStyle = '#111111'; g.fillStyle = '#111111'; g.lineWidth = 5;
    for (let k = 0; k < 3; k++) {
      const x = 40 + k * 88, y = 70 + (k % 2) * 90;
      g.beginPath(); g.arc(x, y, 26, 0, 7); g.stroke();
      g.fillRect(x - 12, y - 6, 6, 6); g.fillRect(x + 6, y - 6, 6, 6);
      g.beginPath(); g.arc(x, y + 6, 12, 0.2, Math.PI - 0.2); g.stroke();
    }
    g.beginPath(); g.ellipse(170, 40, 60, 26, 0, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(140, 62); g.lineTo(128, 84); g.lineTo(156, 64); g.stroke();
    text(g, pick(['酸菜比鱼好吃', '不加位', '超过四人不接待'], r), 170, 40, 15, '#111111', HEI, '900');
    g.beginPath(); g.ellipse(100, 220, 46, 18, 0, 0, 7); g.moveTo(146, 220); g.lineTo(170, 204); g.lineTo(170, 236); g.closePath(); g.stroke();
    text(g, '鱼', 210, 210, 40, '#111111', HEI, '900');
  },
  // 日光灯管: a white diffuser, lit (the interior shader lets it glow at full strength).
  [Tile.Tube]: (g) => { fill(g, '#f4f6ff'); vgrad(g, 0, S * 0.8, S, S * 0.2, '#f4f6ff', '#d8dce6'); },
  // 书场 plaque over the stage: black lacquer, gilt letters and edge.
  [Tile.Shuchang]: (g, r) => {
    fill(g, '#1a1511'); noise(g, r, 0.05, 200);
    g.strokeStyle = '#d6a72b'; g.lineWidth = 8; g.strokeRect(8, 60, S - 16, S - 120);
    text(g, '书 场', S / 2, S / 2, 78, '#e8c25a', KAI, '900');
  },
  // 扫码牌 on the till: a stand, a QR code, the two pay apps' colours.
  [Tile.QrStand]: (g, r) => {
    fill(g, '#ffffff');
    fill(g, '#1aad19', 0, 0, S / 2, 40); fill(g, '#1677ff', S / 2, 0, S / 2, 40);
    text(g, '扫码付款', S / 2, 20, 22, '#ffffff');
    fill(g, '#f4f4f4', 48, 56, 160, 160);
    for (let i = 0; i < 21; i++) for (let j = 0; j < 21; j++) if (r() < 0.5) fill(g, '#111111', 54 + i * 7.1, 62 + j * 7.1, 7, 7);
    for (const [x, y] of [[54, 62], [160, 62], [54, 168]]) { fill(g, '#111111', x, y, 42, 42); fill(g, '#ffffff', x + 6, y + 6, 30, 30); fill(g, '#111111', x + 12, y + 12, 18, 18); }
  },
  // 自动取款机: a steel fascia, a lit screen, the keypad and card slot below.
  [Tile.Atm]: (g, r) => {
    fill(g, '#b8bcc0');
    fill(g, '#2a6aa8', 0, 0, S, 46);
    text(g, '24小时自助服务', S / 2, 23, 22, '#ffffff');
    fill(g, '#404448', 52, 66, 152, 104);
    fill(g, '#5aa0d8', 60, 74, 136, 88);
    text(g, '请插卡', 128, 118, 22, '#ffffff');
    fill(g, '#8a8e92', 70, 184, 116, 56);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) fill(g, '#e8e8e8', 80 + j * 30, 190 + i * 12, 22, 8);
    fill(g, '#2a2a2a', 196, 196, 40, 6);
    noise(g, r, 0.04, 200);
  },
};

let atlasTexture: THREE.CanvasTexture | null = null;

/** The interior atlas, painted on first use. */
export function interiorAtlas(anisotropy: number): THREE.CanvasTexture {
  if (atlasTexture) return atlasTexture;
  const canvas = document.createElement('canvas');
  canvas.width = S * TILE_COLS;
  canvas.height = S * TILE_ROWS;
  const g = canvas.getContext('2d')!;
  for (const [key, paint] of Object.entries(PAINT)) {
    const i = Number(key);
    const x = (i % TILE_COLS) * S, y = Math.floor(i / TILE_COLS) * S;
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    paint(g, mulberry32(i * 7919 + 13));
    g.restore();
  }
  atlasTexture = releaseCanvasAfterUpload(new THREE.CanvasTexture(canvas));
  atlasTexture.colorSpace = THREE.SRGBColorSpace;
  atlasTexture.anisotropy = anisotropy;
  atlasTexture.generateMipmaps = true;
  atlasTexture.minFilter = THREE.LinearMipmapLinearFilter;
  return atlasTexture;
}
