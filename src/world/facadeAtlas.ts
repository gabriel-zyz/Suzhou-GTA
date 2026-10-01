import * as THREE from 'three';

/**
 * Procedurally painted facade atlas: a grid of tiles, one "bay" wide and one
 * storey tall each, 4 variants per row. Painted on a canvas at startup so no
 * image assets need downloading.
 */

export const Facade = {
  None: 0,
  TradSide: 1, // 粉墙: blank whitewashed side/back walls
  TradHouse: 2, // street-facing house: doors, lattice windows
  TradShop: 3, // old-street shophouse: wooden shopfront, lattice upper floor
  Residential: 4, // 1980s-90s tiled walk-up: grilles, AC units, laundry
  ResidentialShop: 5, // walk-up with shops on the ground floor
  Commercial: 6, // glass / stone commercial block
  TempleFront: 7,
  TempleSide: 8,
  Roof: 9, // 小青瓦 roof tiles
  Stone: 10, // 条石: granite ashlar of canal embankments (驳岸) and bridges
  Paving: 11, // 青石板: granite slabs of bridge decks
  GardenFront: 12, // garden halls: chestnut lattice doors (格扇) between dark columns
} as const;

const TILE = 256;
const COLS = 4;
const Row = {
  TradBlankUpper: 0,
  TradBlankGround: 1,
  TradHouseGround: 2,
  TradHouseUpper: 3,
  TradShopGround: 4,
  TradShopUpper: 5,
  ResUpper: 6,
  ShopGround: 7,
  CommercialUpper: 8,
  TempleFront: 9,
  TempleWall: 10,
  Roof: 11,
  ResGround: 12,
  Stone: 13,
  Paving: 14,
  GardenFront: 15,
} as const;
export const FACADE_ROWS = 16;

interface Layout {
  /** Bay width in meters (one tile across). */
  bay: number;
  /** Ground floor height and upper floor height in meters. */
  ground: number;
  upper: number;
  rowGround: number;
  rowUpper: number;
}

export const FACADE_LAYOUT: Record<number, Layout> = {
  [Facade.TradSide]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradBlankGround, rowUpper: Row.TradBlankUpper },
  [Facade.TradHouse]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradHouseGround, rowUpper: Row.TradHouseUpper },
  [Facade.TradShop]: { bay: 3.6, ground: 3.4, upper: 3.0, rowGround: Row.TradShopGround, rowUpper: Row.TradShopUpper },
  [Facade.Residential]: { bay: 3.3, ground: 3.2, upper: 3.0, rowGround: Row.ResGround, rowUpper: Row.ResUpper },
  [Facade.ResidentialShop]: { bay: 3.4, ground: 3.6, upper: 3.0, rowGround: Row.ShopGround, rowUpper: Row.ResUpper },
  [Facade.Commercial]: { bay: 4.2, ground: 4.5, upper: 4.0, rowGround: Row.ShopGround, rowUpper: Row.CommercialUpper },
  [Facade.TempleFront]: { bay: 3.8, ground: 4.8, upper: 4.0, rowGround: Row.TempleFront, rowUpper: Row.TempleWall },
  [Facade.TempleSide]: { bay: 3.8, ground: 4.8, upper: 4.0, rowGround: Row.TempleWall, rowUpper: Row.TempleWall },
  [Facade.Roof]: { bay: 2, ground: 2, upper: 2, rowGround: Row.Roof, rowUpper: Row.Roof },
  [Facade.Stone]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Stone, rowUpper: Row.Stone },
  [Facade.Paving]: { bay: 1.2, ground: 1.2, upper: 1.2, rowGround: Row.Paving, rowUpper: Row.Paving },
  [Facade.GardenFront]: { bay: 3.4, ground: 3.4, upper: 3.0, rowGround: Row.GardenFront, rowUpper: Row.GardenFront },
};

// ---------- painting helpers ----------

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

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

function speckle(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, amount = 0.05, count = 900): void {
  for (let i = 0; i < count; i++) {
    const dark = rng() < 0.6;
    g.fillStyle = dark ? `rgba(40,40,35,${rng() * amount})` : `rgba(255,255,250,${rng() * amount})`;
    g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 2.5, 1 + rng() * 2.5);
  }
}

/** Whitewash with rain streaks from the eaves and damp creeping up from the ground. */
function plaster(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, dirt: number, base = '#f1eee7'): void {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  speckle(g, x, y, w, h, rng, 0.06);
  const streaks = Math.floor(2 + dirt * 8);
  for (let i = 0; i < streaks; i++) {
    const sx = x + rng() * w, sw = 4 + rng() * 22, sh = h * (0.2 + rng() * 0.6);
    const grad = g.createLinearGradient(0, y, 0, y + sh);
    grad.addColorStop(0, `rgba(70,72,70,${0.05 + dirt * 0.14})`);
    grad.addColorStop(1, 'rgba(70,72,70,0)');
    g.fillStyle = grad;
    g.fillRect(sx, y, sw, sh);
  }
  const damp = g.createLinearGradient(0, y + h, 0, y + h - h * 0.35);
  damp.addColorStop(0, `rgba(88,96,84,${0.06 + dirt * 0.16})`);
  damp.addColorStop(1, 'rgba(88,96,84,0)');
  g.fillStyle = damp;
  g.fillRect(x, y + h * 0.65, w, h * 0.35);
}

/** Grey brick plinth (勒脚) along the bottom of a wall. */
function plinth(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  g.fillStyle = '#7f7d77';
  g.fillRect(x, y, w, h);
  const bh = 8, bw = 24;
  for (let row = 0; row * bh < h; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let bx = -off; bx < w; bx += bw) {
      const shade = 110 + Math.floor(rng() * 30);
      g.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
      g.fillRect(x + bx + 1, y + row * bh + 1, bw - 2, bh - 2);
    }
  }
  speckle(g, x, y, w, h, rng, 0.12, 200);
}

function wood(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, color = '#5d3f29', vertical = true): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(20,10,5,0.25)';
  g.lineWidth = 1;
  const lines = Math.floor((vertical ? w : h) / 4);
  for (let i = 0; i < lines; i++) {
    g.beginPath();
    if (vertical) {
      const lx = x + rng() * w;
      g.moveTo(lx, y);
      g.lineTo(lx + (rng() - 0.5) * 3, y + h);
    } else {
      const ly = y + rng() * h;
      g.moveTo(x, ly);
      g.lineTo(x + w, ly + (rng() - 0.5) * 3);
    }
    g.stroke();
  }
}

/** Timber-framed window with a lattice (花格) pattern over dark glazing/paper. */
function latticeWindow(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, pattern: 'grid' | 'nested' | 'diamond' = 'grid'): void {
  const f = Math.max(4, Math.round(w * 0.06));
  wood(g, x - f, y - f, w + f * 2, h + f * 2, rng, '#3e2a1c');
  const glass = g.createLinearGradient(x, y, x + w, y + h);
  glass.addColorStop(0, '#4d575d');
  glass.addColorStop(0.5, '#343c42');
  glass.addColorStop(1, '#262c31');
  g.fillStyle = glass;
  g.fillRect(x, y, w, h);
  g.strokeStyle = '#8c6445';
  g.lineWidth = 3.2;
  g.beginPath();
  if (pattern === 'grid') {
    const step = Math.max(9, w / 7);
    for (let lx = x + step; lx < x + w - 2; lx += step) { g.moveTo(lx, y); g.lineTo(lx, y + h); }
    for (let ly = y + step; ly < y + h - 2; ly += step) { g.moveTo(x, ly); g.lineTo(x + w, ly); }
  } else if (pattern === 'nested') {
    // 步步锦-style nested rectangles.
    for (let i = 1; i <= 3; i++) {
      const ix = (w / 8) * i, iy = (h / 8) * i;
      g.rect(x + ix, y + iy, w - ix * 2, h - iy * 2);
    }
    g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h / 8 * 3);
    g.moveTo(x + w / 2, y + h); g.lineTo(x + w / 2, y + h - h / 8 * 3);
  } else {
    const step = Math.max(10, w / 6);
    for (let d = -h; d < w; d += step) {
      g.moveTo(x + d, y); g.lineTo(x + d + h, y + h);
      g.moveTo(x + d + h, y); g.lineTo(x + d, y + h);
    }
  }
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.stroke();
  g.restore();
  // Sill shadow.
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - f, y + h + f, w + f * 2, 3);
}

function blackDoor(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  // Stone frame (石库门框) around a black-lacquered double door.
  g.fillStyle = '#9a968d';
  g.fillRect(x - 8, y - 8, w + 16, h + 8);
  speckle(g, x - 8, y - 8, w + 16, h + 8, rng, 0.15, 150);
  wood(g, x, y, w, h, rng, '#1f1b19');
  g.fillStyle = '#141110';
  g.fillRect(x + w / 2 - 1, y, 2, h);
  g.fillStyle = '#b08a3e';
  for (const cx of [x + w / 2 - 9, x + w / 2 + 9]) {
    g.beginPath();
    g.arc(cx, y + h * 0.5, 3.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#8c8880';
  g.fillRect(x - 10, y + h - 4, w + 20, 6);
}

function glassPane(g: Ctx, x: number, y: number, w: number, h: number, tint = ['#8fa6b3', '#4d6270', '#2f3d47']): void {
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, tint[0]);
  grad.addColorStop(0.55, tint[1]);
  grad.addColorStop(1, tint[2]);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.moveTo(x + w * 0.1, y);
  g.lineTo(x + w * 0.35, y);
  g.lineTo(x + w * 0.05, y + h);
  g.lineTo(x - w * 0.2, y + h);
  g.closePath();
  g.fill();
}

/** Lit shop interior seen through an opening. */
function interior(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, warm: boolean): void {
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, warm ? '#f3d39a' : '#eef2f2');
  grad.addColorStop(1, warm ? '#9c6a3a' : '#9aa6aa');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  // Shelves with goods.
  for (let sy = y + h * 0.18; sy < y + h * 0.75; sy += h * 0.17) {
    g.fillStyle = 'rgba(60,40,25,0.55)';
    g.fillRect(x + 4, sy, w - 8, 3);
    for (let gx = x + 6; gx < x + w - 10; gx += 6 + rng() * 10) {
      const hue = Math.floor(rng() * 360);
      g.fillStyle = `hsl(${hue},${40 + rng() * 40}%,${40 + rng() * 25}%)`;
      const gh = 6 + rng() * 12;
      g.fillRect(gx, sy - gh, 4 + rng() * 6, gh);
    }
  }
}

/** Small eatery interior: menu plaques on the back wall, tables and stools. */
function eateryInterior(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng): void {
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, '#f0cf93');
  grad.addColorStop(1, '#8e5f33');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  // Menu plaques (水牌) with dark lettering strokes.
  const plaques = Math.max(2, Math.floor(w / 40));
  for (let i = 0; i < plaques; i++) {
    const px = x + 8 + i * ((w - 16) / plaques);
    g.fillStyle = i % 3 === 0 ? '#b3261e' : '#e9dcc0';
    g.fillRect(px + 3, y + 14, (w - 16) / plaques - 6, 40);
    g.fillStyle = i % 3 === 0 ? '#f6e3a8' : '#3a2616';
    for (let k = 0; k < 3; k++) g.fillRect(px + 10, y + 20 + k * 11, (w - 16) / plaques - 20, 4);
  }
  // Tables and stools.
  for (let tx = x + 18; tx < x + w - 40; tx += 62 + rng() * 10) {
    g.fillStyle = '#4a2f1b';
    g.fillRect(tx, y + h * 0.62, 44, 6);
    g.fillRect(tx + 4, y + h * 0.62, 4, h * 0.3);
    g.fillRect(tx + 36, y + h * 0.62, 4, h * 0.3);
    g.fillStyle = '#6d4526';
    g.fillRect(tx - 12, y + h * 0.75, 12, 5);
    g.fillRect(tx + 44, y + h * 0.75, 12, 5);
  }
}

function acUnit(g: Ctx, x: number, y: number, w: number, h: number): void {
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x + 3, y + 3, w, h);
  g.fillStyle = '#e9e9e4';
  g.fillRect(x, y, w, h);
  g.strokeStyle = '#a9aaa6';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(x + w * 0.62, y + h / 2, h * 0.36, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(x + 4, y + 5 + i * (h - 10) / 4);
    g.lineTo(x + w * 0.35, y + 5 + i * (h - 10) / 4);
    g.stroke();
  }
  g.fillStyle = '#7a7b77';
  g.fillRect(x - 3, y + h, w + 6, 3);
}

/** Protruding steel security grille (防盗窗) over a window. */
function grille(g: Ctx, x: number, y: number, w: number, h: number): void {
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(x + 4, y + h, w, 5);
  g.strokeStyle = '#8d9194';
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.4;
  g.beginPath();
  for (let lx = x + 9; lx < x + w; lx += 9) { g.moveTo(lx, y); g.lineTo(lx, y + h); }
  g.moveTo(x, y + h * 0.5); g.lineTo(x + w, y + h * 0.5);
  g.stroke();
}

function laundry(g: Ctx, x: number, y: number, w: number, rng: Rng): void {
  g.strokeStyle = '#9b8a62';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w, y);
  g.stroke();
  for (let cx = x + 4; cx < x + w - 12; cx += 10 + rng() * 14) {
    const cw = 9 + rng() * 14, ch = 16 + rng() * 26;
    g.fillStyle = `hsl(${Math.floor(rng() * 360)},${30 + rng() * 50}%,${45 + rng() * 35}%)`;
    g.fillRect(cx, y + 1, cw, ch);
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(cx, y + 1, cw, 3);
  }
}

function lantern(g: Ctx, x: number, y: number, r: number): void {
  g.strokeStyle = '#2b1d12';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, y - r * 2.2);
  g.lineTo(x, y - r);
  g.stroke();
  const grad = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
  grad.addColorStop(0, '#ff5a3c');
  grad.addColorStop(1, '#a8181c');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(x, y, r * 0.9, r, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#d8a93c';
  g.fillRect(x - r * 0.4, y - r - 2, r * 0.8, 3);
  g.fillRect(x - r * 0.4, y + r - 1, r * 0.8, 3);
  g.fillStyle = '#c0392b';
  g.fillRect(x - 1, y + r + 2, 2, r * 0.8);
}

function tiles(g: Ctx, x: number, y: number, w: number, h: number, rng: Rng, base = '#dcd9d2'): void {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.07)';
  g.lineWidth = 1;
  g.beginPath();
  for (let lx = x; lx < x + w; lx += 7) { g.moveTo(lx + 0.5, y); g.lineTo(lx + 0.5, y + h); }
  for (let ly = y; ly < y + h; ly += 7) { g.moveTo(x, ly + 0.5); g.lineTo(x + w, ly + 0.5); }
  g.stroke();
  speckle(g, x, y, w, h, rng, 0.05, 500);
  // Rust/grime streaks under windows.
  for (let i = 0; i < 3; i++) {
    const sx = x + rng() * w;
    const grad = g.createLinearGradient(0, y + h * 0.5, 0, y + h);
    grad.addColorStop(0, 'rgba(90,80,65,0.12)');
    grad.addColorStop(1, 'rgba(90,80,65,0)');
    g.fillStyle = grad;
    g.fillRect(sx, y + h * 0.5, 3 + rng() * 8, h * 0.5);
  }
}

function aluminiumWindow(g: Ctx, x: number, y: number, w: number, h: number): void {
  g.fillStyle = '#c3c7c9';
  g.fillRect(x - 4, y - 4, w + 8, h + 8);
  glassPane(g, x, y, w, h, ['#7d97a5', '#3f5561', '#2a3a44']);
  g.fillStyle = '#c3c7c9';
  g.fillRect(x + w / 2 - 2, y, 4, h);
  g.fillRect(x, y + h * 0.3, w, 3);
}

// ---------- rows ----------

type Painter = (g: Ctx, x: number, y: number, v: number, rng: Rng) => void;

const S = TILE;
const PAINTERS: Record<number, Painter> = {
  [Row.TradBlankUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, v === 1 ? 0.8 : 0.3);
    if (v === 2) latticeWindow(g, x + 92, y + 70, 72, 80, rng, 'grid');
    if (v === 3) {
      latticeWindow(g, x + 40, y + 80, 50, 56, rng, 'diamond');
      g.fillStyle = '#8d8e8a';
      g.fillRect(x + 214, y, 8, S);
    }
  },
  [Row.TradBlankGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, v === 1 ? 0.9 : 0.4);
    if (v === 2) latticeWindow(g, x + 100, y + 60, 56, 50, rng, 'grid');
    if (v === 3) {
      wood(g, x + 92, y + 90, 72, 160, rng, '#4a3526');
      g.fillStyle = '#8c8880';
      g.fillRect(x + 84, y + 84, 88, 6);
    }
    plinth(g, x, y + S - 44, S, 44, rng);
  },
  [Row.TradHouseGround]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.35);
    // Small tiled eave (腰檐) between storeys.
    g.fillStyle = '#3c4046';
    g.fillRect(x, y, S, 10);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x, y + 10, S, 8);
    plinth(g, x, y + S - 40, S, 40, rng);
    if (v === 0) blackDoor(g, x + 78, y + 76, 100, 180, rng);
    if (v === 1) latticeWindow(g, x + 50, y + 70, 156, 90, rng, 'nested');
    if (v === 3) {
      wood(g, x + 26, y + 90, 70, 166, rng, '#5a3b25');
      latticeWindow(g, x + 140, y + 82, 80, 76, rng, 'grid');
    }
  },
  [Row.TradHouseUpper]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.35);
    if (v === 0) latticeWindow(g, x + 42, y + 50, 172, 118, rng, 'nested');
    if (v === 1) {
      latticeWindow(g, x + 28, y + 56, 76, 104, rng, 'grid');
      latticeWindow(g, x + 152, y + 56, 76, 104, rng, 'grid');
    }
    if (v === 2) {
      latticeWindow(g, x + 50, y + 44, 156, 100, rng, 'diamond');
      laundry(g, x - 4, y + 168, S + 8, rng);
    }
    if (v === 3) latticeWindow(g, x + 96, y + 70, 64, 70, rng, 'grid');
  },
  [Row.TradShopGround]: (g, x, y, v, rng) => {
    // Timber frame: posts, a fascia beam where the signboard hangs, stone sill.
    wood(g, x, y, S, 54, rng, '#3b281b', false);
    g.fillStyle = '#34383e';
    g.fillRect(x, y, S, 9);
    const top = y + 54, bottom = y + S - 10, inner = bottom - top;
    if (v === 0) {
      eateryInterior(g, x + 10, top, S - 20, inner, rng);
    } else if (v === 3) {
      eateryInterior(g, x + 10, top, S - 20, inner, rng);
      // Counter.
      wood(g, x + 10, bottom - 62, S - 20, 62, rng, '#6b4629');
      if (v === 3) {
        // Stacked bamboo steamers (蒸笼) on the counter.
        for (let i = 0; i < 3; i++) {
          for (let k = 0; k < 3 - (i % 2); k++) {
            const cx = x + 50 + i * 70, cy = bottom - 70 - k * 14;
            g.fillStyle = k % 2 ? '#c9a46a' : '#b58f55';
            g.beginPath();
            g.ellipse(cx, cy, 26, 8, 0, 0, Math.PI * 2);
            g.fill();
            g.fillRect(cx - 26, cy, 52, 10);
          }
        }
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(x + 40, top + 20, 150, 30);
      }
    } else if (v === 1) {
      // Removable plank shutters (排门板): half up, half taken down.
      interior(g, x + 10, top, S - 20, inner, rng, true);
      wood(g, x + 10, top, 118, inner, rng, '#7a5230');
      g.strokeStyle = 'rgba(30,15,5,0.6)';
      g.lineWidth = 2;
      for (let px = x + 10; px < x + 128; px += 19) {
        g.beginPath(); g.moveTo(px, top); g.lineTo(px, bottom); g.stroke();
      }
    } else {
      // Glazed doors in a timber frame.
      interior(g, x + 10, top, S - 20, inner, rng, true);
      g.fillStyle = 'rgba(255,245,220,0.18)';
      g.fillRect(x + 10, top, S - 20, inner);
      g.fillStyle = '#4a321f';
      for (let px = x + 10; px <= x + S - 10; px += (S - 20) / 4) g.fillRect(px - 3, top, 6, inner);
      g.fillRect(x + 10, top + inner * 0.35, S - 20, 5);
    }
    wood(g, x, y, 12, S, rng, '#3b281b');
    wood(g, x + S - 12, y, 12, S, rng, '#3b281b');
    g.fillStyle = '#8e8a82';
    g.fillRect(x, bottom, S, 10);
  },
  [Row.TradShopUpper]: (g, x, y, v, rng) => {
    if (v === 1) {
      plaster(g, x, y, S, S, rng, 0.4);
      latticeWindow(g, x + 40, y + 52, 176, 116, rng, 'nested');
    } else {
      wood(g, x, y, S, S, rng, '#5b3d27');
      if (v === 3) {
        g.strokeStyle = 'rgba(25,12,5,0.5)';
        g.lineWidth = 2;
        for (let px = x; px < x + S; px += 22) { g.beginPath(); g.moveTo(px, y); g.lineTo(px, y + S); g.stroke(); }
        latticeWindow(g, x + 88, y + 60, 80, 90, rng, 'grid');
      } else {
        latticeWindow(g, x + 16, y + 40, S - 32, 140, rng, v === 2 ? 'diamond' : 'grid');
      }
      // Balustrade rail below the windows.
      g.fillStyle = '#3f2a1b';
      g.fillRect(x, y + 196, S, 8);
      for (let px = x + 6; px < x + S; px += 14) g.fillRect(px, y + 204, 4, 40);
    }
    if (v === 2) {
      lantern(g, x + 64, y + 222, 16);
      lantern(g, x + 192, y + 222, 16);
    }
  },
  [Row.ResUpper]: (g, x, y, v, rng) => {
    tiles(g, x, y, S, S, rng);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, y + S - 6, S, 6);
    if (v === 2) {
      // Balcony with laundry.
      glassPane(g, x + 30, y + 40, 196, 170, ['#6b7f8a', '#34444e', '#252f36']);
      g.fillStyle = '#d2cfc8';
      g.fillRect(x + 18, y + 150, 220, 90);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x + 18, y + 150, 220, 6);
      laundry(g, x + 24, y + 60, 208, rng);
      return;
    }
    aluminiumWindow(g, x + 64, y + 56, 128, 124);
    if (v === 0 || v === 1) grille(g, x + 56, y + 48, 144, 142);
    if (v === 1) acUnit(g, x + 190, y + 190, 58, 40);
    if (v === 3) acUnit(g, x + 8, y + 150, 50, 36);
  },
  [Row.ResGround]: (g, x, y, v, rng) => {
    tiles(g, x, y, S, S, rng, '#cfcbc3');
    g.fillStyle = '#9d9a93';
    g.fillRect(x, y + S - 30, S, 30);
    if (v === 1) {
      // Stairwell entrance (单元门).
      g.fillStyle = '#8f9396';
      g.fillRect(x + 76, y + 62, 104, 164);
      g.fillStyle = '#35503f';
      g.fillRect(x + 84, y + 70, 88, 156);
      g.fillStyle = '#c9cccd';
      g.fillRect(x + 156, y + 130, 8, 18);
    } else if (v !== 2) {
      aluminiumWindow(g, x + 72, y + 70, 112, 96);
      grille(g, x + 64, y + 62, 128, 112);
    } else {
      g.fillStyle = '#8b8e90';
      g.fillRect(x + 200, y, 8, S);
    }
  },
  [Row.ShopGround]: (g, x, y, v, rng) => {
    // Fascia band for the signboard.
    g.fillStyle = '#3a3d42';
    g.fillRect(x, y, S, 58);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(x, y + 50, S, 4);
    const top = y + 58, bottom = y + S - 8, inner = bottom - top;
    if (v === 1) {
      // Roller shutter (卷帘门), half open.
      interior(g, x + 8, top, S - 16, inner, rng, false);
      g.fillStyle = '#a4a7a8';
      g.fillRect(x + 8, top, S - 16, inner * 0.55);
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      for (let ly = top; ly < top + inner * 0.55; ly += 5) { g.beginPath(); g.moveTo(x + 8, ly); g.lineTo(x + S - 8, ly); g.stroke(); }
    } else {
      interior(g, x + 8, top, S - 16, inner, rng, v === 2);
      g.fillStyle = 'rgba(200,225,235,0.18)';
      g.fillRect(x + 8, top, S - 16, inner);
      g.fillStyle = '#2d3034';
      g.fillRect(x + 8, top, S - 16, 5);
      if (v !== 3) g.fillRect(x + S / 2 - 3, top, 6, inner);
      if (v === 2) {
        for (let i = 0; i < 2; i++) {
          g.fillStyle = `hsl(${Math.floor(rng() * 360)},60%,55%)`;
          g.fillRect(x + 30 + i * 130, top + 40, 60, 80);
        }
      }
    }
    g.fillStyle = '#2d3034';
    g.fillRect(x, y, 8, S);
    g.fillRect(x + S - 8, y, 8, S);
    g.fillStyle = '#8e8b85';
    g.fillRect(x, bottom, S, 8);
  },
  [Row.CommercialUpper]: (g, x, y, v, rng) => {
    if (v === 1 || v === 3) {
      g.fillStyle = '#d8d0c2';
      g.fillRect(x, y, S, S);
      speckle(g, x, y, S, S, rng, 0.08, 600);
      g.strokeStyle = 'rgba(0,0,0,0.1)';
      g.strokeRect(x + 0.5, y + 0.5, S / 2, S / 2);
      g.strokeRect(x + S / 2 + 0.5, y + S / 2 + 0.5, S / 2 - 1, S / 2 - 1);
      if (v === 1) glassPane(g, x + 96, y + 20, 64, 216);
      else glassPane(g, x + 56, y + 60, 144, 120);
    } else {
      glassPane(g, x, y, S, S, v === 0 ? ['#9fb6c4', '#56707f', '#34454f'] : ['#9fc1b9', '#517368', '#34504a']);
      g.fillStyle = '#6b7378';
      for (let lx = 0; lx <= S; lx += 64) g.fillRect(x + lx - 2, y, 4, S);
      g.fillRect(x, y + S - 12, S, 12);
    }
  },
  [Row.TempleFront]: (g, x, y, v, rng) => {
    // Lattice leaf doors (格扇) between red lacquered columns, under a painted beam.
    g.fillStyle = '#7a2b1e';
    g.fillRect(x, y, S, S);
    const beam = g.createLinearGradient(0, y, 0, y + 40);
    beam.addColorStop(0, '#2f5a55');
    beam.addColorStop(0.5, '#b8963e');
    beam.addColorStop(1, '#5b1f16');
    g.fillStyle = beam;
    g.fillRect(x, y, S, 40);
    const leaves = 4, lw = (S - 56) / leaves;
    for (let i = 0; i < leaves; i++) {
      const lx = x + 28 + i * lw;
      g.fillStyle = '#6a2418';
      g.fillRect(lx + 2, y + 44, lw - 4, S - 70);
      latticeWindow(g, lx + 10, y + 56, lw - 20, 110, rng, v % 2 ? 'diamond' : 'grid');
      g.fillStyle = '#58201a';
      g.fillRect(lx + 10, y + 180, lw - 20, 50);
    }
    for (const cx of [x, x + S - 28]) {
      const col = g.createLinearGradient(cx, 0, cx + 28, 0);
      col.addColorStop(0, '#8c1f18');
      col.addColorStop(0.45, '#c1392b');
      col.addColorStop(1, '#6d1812');
      g.fillStyle = col;
      g.fillRect(cx, y + 40, 28, S - 40);
    }
    g.fillStyle = '#9a958b';
    g.fillRect(x, y + S - 22, S, 22);
  },
  [Row.GardenFront]: (g, x, y, v, rng) => {
    // Garden hall bay: chestnut lattice leaves (长窗) between dark columns, under a plain beam, on a stone sill.
    g.fillStyle = '#3a2a20';
    g.fillRect(x, y, S, S);
    g.fillStyle = '#2b1f18';
    g.fillRect(x, y, S, 30);
    const leaves = v === 3 ? 2 : 4, lw = (S - 44) / leaves;
    for (let i = 0; i < leaves; i++) {
      const lx = x + 22 + i * lw;
      g.fillStyle = '#5b412f';
      g.fillRect(lx + 2, y + 34, lw - 4, S - 58);
      g.fillStyle = 'rgba(236,228,206,0.85)';
      g.fillRect(lx + 9, y + 44, lw - 18, 118);
      latticeWindow(g, lx + 9, y + 44, lw - 18, 118, rng, v % 2 ? 'nested' : 'grid');
      g.fillStyle = '#4a3426';
      g.fillRect(lx + 9, y + 172, lw - 18, 52);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.strokeRect(lx + 14, y + 178, lw - 28, 40);
    }
    for (const cx of [x, x + S - 22]) {
      g.fillStyle = '#2a1e17';
      g.fillRect(cx, y + 30, 22, S - 30);
    }
    g.fillStyle = '#8d897f';
    g.fillRect(x, y + S - 22, S, 22);
  },
  [Row.TempleWall]: (g, x, y, v, rng) => {
    plaster(g, x, y, S, S, rng, 0.3 + v * 0.15, '#caa04e');
    g.fillStyle = 'rgba(120,40,20,0.35)';
    g.fillRect(x, y, S, 6);
  },
  [Row.Roof]: (g, x, y, v, rng) => {
    // 小青瓦: alternating concave pan tiles and convex cover-tile ridges running down the slope.
    const base = [58, 62, 68][v % 3];
    g.fillStyle = `rgb(${base},${base + 3},${base + 8})`;
    g.fillRect(x, y, S, S);
    const ch = 32;
    for (let cx = 0; cx < S; cx += ch) {
      const grad = g.createLinearGradient(x + cx, 0, x + cx + ch, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.35)');
      grad.addColorStop(0.3, 'rgba(255,255,255,0.10)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.18)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = grad;
      g.fillRect(x + cx, y, ch, S);
    }
    g.strokeStyle = 'rgba(0,0,0,0.22)';
    g.lineWidth = 1.5;
    for (let ly = 0; ly < S; ly += 22) {
      g.beginPath();
      for (let cx = 0; cx < S; cx += ch) {
        g.moveTo(x + cx, y + ly);
        g.quadraticCurveTo(x + cx + ch / 2, y + ly + 5, x + cx + ch, y + ly);
      }
      g.stroke();
    }
    if (v === 3) {
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(80,100,60,${rng() * 0.35})`;
        g.fillRect(x + rng() * S, y + rng() * S, 4 + rng() * 10, 2 + rng() * 6);
      }
    }
    speckle(g, x, y, S, S, rng, 0.1, 500);
  },
  [Row.Stone]: (g, x, y, v, rng) => {
    // 条石驳岸: courses of granite blocks. Every course has a joint at the tile
    // edges, so randomly mixed variants still line up.
    g.fillStyle = '#6a675f';
    g.fillRect(x, y, S, S);
    const courses = 3, ch = S / courses;
    for (let c = 0; c < courses; c++) {
      const cy = y + c * ch;
      const joints = [0, 56 + rng() * 90];
      if (joints[1] < 130 && rng() < 0.6) joints.push(joints[1] + 60 + rng() * 40);
      joints.push(S);
      for (let b = 0; b + 1 < joints.length; b++) {
        const bx0 = x + joints[b] + 2, bx1 = x + joints[b + 1] - 2;
        const shade = 168 + rng() * 34 - v * 5;
        g.fillStyle = `rgb(${shade | 0},${(shade - 4) | 0},${(shade - 12) | 0})`;
        g.fillRect(bx0, cy + 2, bx1 - bx0, ch - 4);
        g.fillStyle = 'rgba(255,255,250,0.12)';
        g.fillRect(bx0, cy + 2, bx1 - bx0, 3);
        g.fillStyle = 'rgba(30,28,24,0.16)';
        g.fillRect(bx0, cy + ch - 7, bx1 - bx0, 5);
      }
    }
    speckle(g, x, y, S, S, rng, 0.16, 1500);
    if (v === 3) {
      // Lichen and damp in the joints.
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(70,92,58,${0.12 + rng() * 0.2})`;
        g.fillRect(x + rng() * S, y + rng() * S, 6 + rng() * 26, 3 + rng() * 8);
      }
    }
  },
  [Row.Paving]: (g, x, y, v, rng) => {
    // 青石板: blue-grey slabs laid across the deck, polished in the middle by feet.
    g.fillStyle = '#4f5254';
    g.fillRect(x, y, S, S);
    const rows = 3, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const shade = 118 + rng() * 34 + v * 3;
      g.fillStyle = `rgb(${(shade - 6) | 0},${shade | 0},${(shade + 5) | 0})`;
      g.fillRect(x + 2, y + r * rh + 2, S - 4, rh - 4);
      const worn = g.createLinearGradient(x, 0, x + S, 0);
      worn.addColorStop(0, 'rgba(255,255,255,0)');
      worn.addColorStop(0.5, `rgba(255,255,255,${0.06 + rng() * 0.06})`);
      worn.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = worn;
      g.fillRect(x + 2, y + r * rh + 2, S - 4, rh - 4);
      if (rng() < 0.35) {
        g.strokeStyle = 'rgba(30,32,34,0.35)';
        g.lineWidth = 1.5;
        g.beginPath();
        const cx = x + 20 + rng() * (S - 40);
        g.moveTo(cx, y + r * rh + 3);
        g.lineTo(cx + (rng() - 0.5) * 30, y + (r + 1) * rh - 3);
        g.stroke();
      }
    }
    speckle(g, x, y, S, S, rng, 0.12, 1100);
  },
};

export function createFacadeAtlas(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * COLS;
  canvas.height = TILE * FACADE_ROWS;
  const g = canvas.getContext('2d')!;
  for (let row = 0; row < FACADE_ROWS; row++) {
    for (let v = 0; v < COLS; v++) {
      const x = v * TILE, y = row * TILE;
      g.save();
      g.beginPath();
      g.rect(x, y, TILE, TILE);
      g.clip();
      PAINTERS[row](g, x, y, v, mulberry32(row * 131 + v * 17 + 7));
      g.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

/** Shader uniform table: per facade kind [groundHeight, upperHeight, rowGround, rowUpper]. */
export function facadeLayoutUniform(): THREE.Vector4[] {
  const out: THREE.Vector4[] = [];
  for (let k = 0; k < 16; k++) {
    const l = FACADE_LAYOUT[k];
    out.push(l ? new THREE.Vector4(l.ground, l.upper, l.rowGround, l.rowUpper) : new THREE.Vector4(1, 1, 0, 0));
  }
  return out;
}

export const FACADE_COLS = COLS;
