import * as THREE from 'three';
import { canglangBankKind, canglangPads, canglangRubbleAt, canglangUnderLanding, drawRubbleRun, canglangRail } from './canglang';
import { CLOUD, RAIN } from './weather';
import { FINE_RIPPLE_GLSL, FX, FX_ON, RAIN_RIPPLE_GLSL, WATER_KNOB, WIND } from './waterFx';
import { PBR } from './shading';

/** The boats' wakes for the water (boats.ts writes them): map x, y, heading, speed; at most WAKE_MAX. */
export const WAKE_MAX = 8;
export const WAKES = { value: Array.from({ length: WAKE_MAX }, () => new THREE.Vector4()) };
import { BuildingStyle, Parapet, type WorldData } from './types';
import { MeshBuilder, addFlatPolygon, addRibbon, v3, type Surface } from './meshBuilder';
import { BoxGrid } from './boxGrid';
import { FACADE_LAYOUT, Facade } from './facadeAtlas';
import { BUILD_KNOB } from './buildLook';
import { DECK_LIP } from './surfaceLevels';
import {
  ARCH_SPRING, BANK_TOP, CUT_WALL, DECK_BASE, DECK_SKIN, DECK_SLAB, MOAT_KERB, MOAT_SLAB, PJ_RISERS, SKIRT, WATER_LEVEL, archUnderside, deckHeight, deckRamp, sampleAt, stoneDeck, type Arch, type BankRun, type Deck, type Terrain,
} from './terrain';

// Sunken canals: the ground and street surfaces skip every pixel where the
// street plane (y = 0) lies over water, via a stencil mask drawn first. What
// shows through the hole is a water plane 1.5 m down and the stone
// embankment walls (石驳岸) that line each canal. Bridges are built over the
// crossings Terrain found.

/** Stencil value marking pixels where the street plane lies over water. */
export const WATER_STENCIL = 1;
/** How far in behind 沧浪亭's rubble bank's line the ground is cut (under its top stones, canglang.ts drawRubble: 0.43); under the gate's landing all of it. */
const CL_MASK_BACK = 0.42;
/** Stencil bit set (with WATER_STENCIL's) over an underpass cutting: no street there, and no water either. */
export const CUT_STENCIL = 2;
const STONE_BAY = FACADE_LAYOUT[Facade.Stone].bay;
const PAVING_BAY = FACADE_LAYOUT[Facade.Paving].bay;
const SIDEWALK_BAY = FACADE_LAYOUT[Facade.Sidewalk].bay;
/** Keeps facade v coordinates positive below street level. */
const V0 = 3;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

// Near-white tints over the stone atlas tiles.
const TINT = {
  wall: new THREE.Color('#ece8df'),
  damp: new THREE.Color('#a3aa93'), // moss and water marks near the waterline
  coping: new THREE.Color('#f7f4ec'),
  deck: new THREE.Color('#ffffff'),
  parapet: new THREE.Color('#f3f0e8'),
  ring: new THREE.Color('#fffcf4'), // arch ring stones (券石)
  barrel: new THREE.Color('#bdb9ae'), // the shaded vault
  // Flat road bridges carry the street's own tarmac (as ground.ts colours it); markings.ts paints its lines.
  asphalt: ['#55585c', '#5e6064', '#6a6b6d'].map((c) => new THREE.Color(c)),
  iron: new THREE.Color('#2a2c2f'),
  // 齐门大桥's arches are painted a dark green.
  arch: new THREE.Color('#3f6a52'),
  fascia: new THREE.Color('#e4e0d6'),
  // The lines and pavements on the moat bridges, in markings.ts's and pavements.ts's colours.
  white: new THREE.Color('#e6e6df'),
  yellow: new THREE.Color('#dcae35'),
  kerb: new THREE.Color('#f4f2ec'),
  face: new THREE.Color('#d9d6cd'),
  paving: new THREE.Color('#ffffff'),
};
/**
 * The moat bridges' parapets (百度全景, 2019-22), heights above the deck: granite posts with carved
 * panels between them (景德桥, 新市桥, 姑胥桥), or granite posts on a low plinth with black iron
 * lattice between (干将桥, 竹辉桥, 南园桥).
 */
const MOAT_PARAPETS = {
  [Parapet.Stone]: { wall: 0.95, post: 1.22, postHalf: 0.15, spacing: 2.2 },
  [Parapet.Lattice]: { wall: 0.32, post: 1.15, postHalf: 0.16, spacing: 2.6 },
};
/** A moat bridge's spans between its piers (m), about. */
const MOAT_SPAN = 16;

function stone(u0: number, u1: number, y0: number, y1: number, seed: number): Surface {
  return { kind: Facade.Stone, seed, uv: [[u0, y0 + V0], [u1, y0 + V0], [u1, y1 + V0], [u0, y1 + V0]] };
}

const GARDEN_BANK_DAMP = new THREE.Color('#42453b');
const GARDEN_BANK_CORE = new THREE.Color('#6c6456');
const GARDEN_BANK_LIP = new THREE.Color('#716955');

/** A low, uneven backing behind the fitted lake stones, with no ashlar courses or raised coping. */
function addGardenBank(b: MeshBuilder, r: BankRun): void {
  const { ax, ay, bx, by, nx, ny } = r, steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.75));
  const P = (t: number, level: 'foot' | 'damp' | 'top' | 'land') => {
    const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    const ripple = 0.5 + 0.5 * Math.sin(x * 0.81 + y * 2.41) * Math.cos(x * 2.1 - y * 1.77);
    switch (level) {
      case 'foot': return v3(x, y, WATER_LEVEL - 0.35);
      case 'damp': return v3(x, y, WATER_LEVEL + 0.49 + ripple * 0.17);
      case 'top': return v3(x, y, ripple * 0.085);
      case 'land': return v3(x - nx * (0.17 + ripple * 0.19), y - ny * (0.17 + ripple * 0.19), 0.011);
    }
  };
  const front = v3(nx, ny);
  for (let i = 0; i < steps; i++) {
    const a = i / steps, c = (i + 1) / steps;
    b.quad(P(a, 'foot'), P(c, 'foot'), P(c, 'damp'), P(a, 'damp'), GARDEN_BANK_DAMP, front);
    b.quad(P(a, 'damp'), P(c, 'damp'), P(c, 'top'), P(a, 'top'), GARDEN_BANK_CORE, front);
    b.quad(P(a, 'top'), P(c, 'top'), P(c, 'land'), P(a, 'land'), GARDEN_BANK_LIP, UP);
  }
}

/** The bank's wet foot, its damp band over it, the waterline (B271 ④, ?rbank=0 the old single TINT.damp band). */
const BANK_WET = new THREE.Color('#79806d'), BANK_DAMP = new THREE.Color('#b4b6a4'), BANK_LINE = new THREE.Color('#3c4035');

/** Rim of a canal: the wall down to below the water, and coping stones along the top. */
function addBank(b: MeshBuilder, r: BankRun, seed: number, u0: number): void {
  const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
  const u1 = u0 + len / STONE_BAY;
  const facing = v3(r.nx, r.ny);
  const top = r.underDeck ? 0 : BANK_TOP;
  const damp = WATER_LEVEL + (FX_ON.bank ? 0.6 : 0.45), foot = WATER_LEVEL - 0.35;
  const A = (y: number, o = 0) => v3(r.ax - r.nx * o, r.ay - r.ny * o, y);
  const B = (y: number, o = 0) => v3(r.bx - r.nx * o, r.by - r.ny * o, y);
  if (FX_ON.bank) {
    // (B271 ④: the stone wet and green with moss up to a hand or two over the water, fading up into the dry stone, and
    // a dark line where the water laps (pj_commons_37, 平江河 by 胡厢使桥); the old band was a shade off the wall's.)
    // (Bands of the one wall face, not a strip laid over it: no flicker between the two on a long view.)
    const line = WATER_LEVEL + 0.07, mid = WATER_LEVEL + 0.28;
    b.quad(A(foot), B(foot), B(line), A(line), BANK_LINE, facing, stone(u0, u1, foot, line, seed));
    b.quad(A(line), B(line), B(mid), A(mid), BANK_WET, facing, stone(u0, u1, line, mid, seed));
    b.quad(A(mid), B(mid), B(damp), A(damp), BANK_DAMP, facing, stone(u0, u1, mid, damp, seed));
  } else b.quad(A(foot), B(foot), B(damp), A(damp), TINT.damp, facing, stone(u0, u1, foot, damp, seed));
  b.quad(A(damp), B(damp), B(top), A(top), TINT.wall, facing, stone(u0, u1, damp, top, seed));
  if (r.underDeck) return;
  // Coping stones, chamfered down to the street on the land side.
  const w = 0.45;
  b.quad(A(top), B(top), B(0.02, w), A(0.02, w), TINT.coping, UP, stone(u0, u1, 0, w, seed + 1));
}

/** Box standing on the deck frame at (cx, cy), with its length along (tx, ty). */
function addBox(
  b: MeshBuilder, cx: number, cy: number, tx: number, ty: number, halfAlong: number, halfAcross: number,
  y0: number, y1: number, color: THREE.Color, seed: number, plain = false,
): void {
  const nx = -ty, ny = tx;
  const P = (a: number, l: number, y: number) => v3(cx + tx * a + nx * l, cy + ty * a + ny * l, y);
  const a = halfAlong, l = halfAcross;
  const ua = (2 * a) / STONE_BAY, ul = (2 * l) / STONE_BAY;
  const gb = STONE_BAY / GRANITE_BAY_C;
  const st = (u0: number, u1: number, v0: number, v1: number, sd: number) => (plain ? slabSurface(sd, u0 * gb, u1 * gb, v0, v1) : stone(u0, u1, v0, v1, sd));
  if (plain) color = slabTint(color);
  b.quad(P(-a, -l, y0), P(a, -l, y0), P(a, -l, y1), P(-a, -l, y1), color, v3(-nx, -ny), st(0, ua, y0, y1, seed));
  b.quad(P(a, -l, y0), P(a, l, y0), P(a, l, y1), P(a, -l, y1), color, v3(tx, ty), st(0, ul, y0, y1, seed));
  b.quad(P(a, l, y0), P(-a, l, y0), P(-a, l, y1), P(a, l, y1), color, v3(nx, ny), st(0, ua, y0, y1, seed));
  b.quad(P(-a, l, y0), P(-a, -l, y0), P(-a, -l, y1), P(-a, l, y1), color, v3(-tx, -ty), st(0, ul, y0, y1, seed));
  b.quad(P(-a, -l, y1), P(a, -l, y1), P(a, l, y1), P(-a, l, y1), color, UP, st(0, ua, 0, 2 * l, seed));
}

/** Arched bridges' posts with a head (B274); `?rpostcap=0` plain boxes as before. */
const POST_CAP = typeof location === 'undefined' || new URLSearchParams(location.search).get('rpostcap') !== '0';
/** A post's head on top of it at `y`: a 6 cm collar 2 cm proud all round, then a hipped top rising 9 cm to a ridge point. */
function addPostCap(b: MeshBuilder, cx: number, cy: number, tx: number, ty: number, ha: number, hl: number, y: number, color: THREE.Color, seed: number): void {
  addBox(b, cx, cy, tx, ty, ha + 0.02, hl + 0.02, y, y + 0.06, color, seed, true);
  const nx = -ty, ny = tx, top = y + 0.06, peak = top + 0.09, a = ha + 0.02, l = hl + 0.02, k = 0.25;
  const P = (pa: number, pl: number, z: number) => v3(cx + tx * pa + nx * pl, cy + ty * pa + ny * pl, z);
  const c = [P(-a, -l, top), P(a, -l, top), P(a, l, top), P(-a, l, top)];
  const t = [P(-a * k, -l * k, peak), P(a * k, -l * k, peak), P(a * k, l * k, peak), P(-a * k, l * k, peak)];
  const slope = (fx: number, fy: number) => v3(fx, fy).add(v3(0, 0, 0.6)).normalize();
  b.quad(c[0], c[1], t[1], t[0], color, slope(-nx, -ny), slabSurface(seed));
  b.quad(c[1], c[2], t[2], t[1], color, slope(tx, ty), slabSurface(seed));
  b.quad(c[2], c[3], t[3], t[2], color, slope(nx, ny), slabSurface(seed));
  b.quad(c[3], c[0], t[0], t[3], color, slope(-tx, -ty), slabSurface(seed));
  b.quad(t[0], t[1], t[2], t[3], color, UP, slabSurface(seed));
}

/** A level footbridge's steps (平江河's lanes, B129): riser height. */
const RISER = 0.16;
/** A deck's riser: 平江河's half-metre slab bridges rise in PJ_RISERS even steps (B238). */
const riserOf = (d: Deck): number => (d.plateau && d.rise < 1 ? d.rise / PJ_RISERS : RISER);
/** Where the deck is drawn in steps: a level footbridge's flights on land; 吴门桥's (Deck.flights, B204) all the way up. */
function stepped(d: Deck, s: number): boolean {
  if (d.flights !== undefined) return Math.abs(s - d.crest) > d.flights;
  return !!d.plateau && (s < d.s0 || s > d.s1);
}
/** Where a footbridge's flights rise a step (walking height crossing a multiple of RISER). */
function riserStations(d: Deck): number[] {
  const out: number[] = [];
  const L = d.line.length, step = 0.02;
  const riser = riserOf(d);
  let prev = Math.floor((deckHeight(d, 0) - DECK_BASE) / riser + 1e-6);
  for (let s = step; s <= L; s += step) {
    const k = Math.floor((deckHeight(d, s) - DECK_BASE) / riser + 1e-6);
    if (k !== prev && stepped(d, s)) out.push(s);
    prev = k;
  }
  return out;
}
/** The deck's top as drawn: a footbridge's flights in square steps (its walking height stays a smooth slope). */
function drawnHeight(d: Deck, s: number): number {
  const h = deckHeight(d, s);
  if (!stepped(d, s)) return h;
  const riser = riserOf(d);
  // (The last riser's top is the slab's own height, not a hair short of it.)
  return Math.min(DECK_BASE + d.rise, DECK_BASE + riser * Math.floor((h - DECK_BASE) / riser + 1e-4));
}

/** Distances along a deck where geometry needs a vertex. */
function deckStations(d: Deck): number[] {
  const L = d.line.length;
  const st = [0, L, d.s0, d.s1, ...d.line.cum];
  const step = d.arched ? Math.min(1.5, L / 12) : d.plateau ? 1 : 3;
  for (let s = step; s < L; s += step) st.push(s);
  // Denser near the springings, where the arch curve is steep.
  for (const a of d.arches) {
    const steps = Math.min(Math.max(Math.round(a.half * 1.6), 6), 12);
    for (let k = 0; k <= steps; k++) st.push(a.m - a.half * Math.cos((k / steps) * Math.PI));
  }
  for (const r of d.rails) st.push(...r);
  // A level deck sloped to the street at its ends (Deck.ends): a vertex at each slope's top.
  if (d.ends) st.push(deckRamp(d), L - deckRamp(d));
  // A level footbridge's flights (B129): a station each side of every riser, so the steps stand square.
  if (d.plateau || d.flights !== undefined) for (const s of riserStations(d)) st.push(s - 0.01, s + 0.01);
  if (d.flights !== undefined) st.push(d.crest - d.flights, d.crest + d.flights);
  st.sort((a, b) => a - b);
  const out: number[] = [];
  for (const s of st) {
    const c = Math.min(Math.max(s, 0), L);
    if (!out.length || c - out[out.length - 1] > 0.02) out.push(c);
  }
  return out;
}

/**
 * A bridge over one deck: paving on top, stone side walls with the arch
 * openings cut out, the vaults under them, and parapets with posts (望柱).
 * Flat decks get a slab on piers and low rails instead.
 */
// ---- 小飞虹 (拙政园, ISSUES B219): its rails are the garden model's red-brown timber lattice (zhuozheng_garden.py)
// on a low stone kerb, not the town's stone parapet and posts (zz_ylj_04; zz q14, both judges read a dry stone
// crossing). Known by passing its road line's middle; collision keeps d.rail, the timber rail's height.
const XIAOFEIHONG = [193.6, 918.5];
const XIAOFEIHONG_KERB = 0.1;
function timberRailed(d: Deck): boolean {
  if (!d.arched) return false;
  const t = [0, 0, 0, 0];
  for (let s = 0; s <= d.line.length; s += 0.5) {
    sampleAt(d.line, s, t);
    if (Math.hypot(t[0] - XIAOFEIHONG[0], t[1] - XIAOFEIHONG[1]) < 1) return true;
  }
  return false;
}

/**
 * B271 复修（评审第 5 条）: where a road bridge's tarmac goes instead of the bank works' chunks, when set (main.ts): drawn
 * with the street's own asphalt material (surfaceDetail.ts groundDetail), it darkens, shines and holds puddles in the
 * rain as the street either side does; in the chunks' stone material it stayed a dry dark band across 人民路 (rain-rmbridge).
 * ?rdeckwet=0 the old way. The checks (nodeWorld.ts) never set it.
 */
let deckTarmac: MeshBuilder | null = null;
export const DECK_WET = typeof location === 'undefined' || new URLSearchParams(location.search).get('rdeckwet') !== '0';
export function collectDeckTarmac(b: MeshBuilder | null): void { deckTarmac = DECK_WET ? b : null; }

function addDeck(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck, seed: number): void {
  const L = d.line.length;
  const timber = timberRailed(d);
  // 平江河's lanes' slab bridges (B129; B234 一级清单第 7 项, pj_commons_18 _19, pj_pano_钮家巷口): a thin slab, a low
  // solid parapet of old grey granite, no pier in the water.
  const pjLow = (!!d.plateau && d.rise < 1) || !!d.pjSlab;
  // (苏军桥 and 潘家桥, its two arches with flights of steps as 吴门桥's but under 2 m tall: the same grey granite.)
  const pjStone = pjLow || (d.flights !== undefined && d.rise < 3);
  const T = pjStone ? { ...TINT, wall: PJ_STONE.wall, parapet: PJ_STONE.parapet, ring: PJ_STONE.parapet } : TINT;
  // (Their blocks smaller than the town's dressed stone, the joints fine: pj_commons_14 _20, B235.)
  const stn = pjStone ? (u0: number, u1: number, y0: number, y1: number, sd: number) => stone(u0 * 2.3, u1 * 2.3, y0 * 2.3, y1 * 2.3, sd) : stone;
  const st = deckStations(d);
  const n = st.length;
  const px: number[] = [], py: number[] = [], tx: number[] = [], ty: number[] = [], top: number[] = [];
  // (The parapet's top runs smooth over the steps: 吴门桥's, B204.)
  const smooth: number[] = [];
  const t0 = [0, 0, 0, 0], t1 = [0, 0, 0, 0];
  for (const s of st) {
    sampleAt(d.line, s, t0);
    // Average the tangents either side so walls don't crack at polyline bends.
    sampleAt(d.line, Math.max(0, s - 0.05), t1);
    let ax = t0[2] + t1[2], ay = t0[3] + t1[3];
    sampleAt(d.line, Math.min(L, s + 0.05), t1);
    ax += t1[2];
    ay += t1[3];
    const al = Math.hypot(ax, ay) || 1;
    px.push(t0[0]);
    py.push(t0[1]);
    tx.push(ax / al);
    ty.push(ay / al);
    top.push(drawnHeight(d, s) + DECK_SKIN);
    smooth.push(deckHeight(d, s) + DECK_SKIN);
  }
  // Left normal is (-ty, tx); `lat` > 0 is to the left of the deck direction.
  const P = (i: number, lat: number, y: number) => v3(px[i] - ty[i] * lat, py[i] + tx[i] * lat, y);
  const style = d.parapet !== undefined ? MOAT_PARAPETS[d.parapet] : null;
  // (B236: thinner, long slabs 0.18 m thick, as the brief's 盲看 and pj_commons_18 _19.)
  const thick = d.arched ? 0.26 : style ? 0.24 : 0.18;
  // (Over an underpass too: 人民路 runs on across 乐桥 in its own tarmac. An old lane's bridges are stone.)
  const road = !stoneDeck(d);
  const outer = d.hw + thick, inner = d.hw - 0.02;
  // A moat bridge's deck is a deep girder, its face clad in pale stone.
  // (平江路's own slab over a side canal's mouth a deep granite beam, not a thin board over the water: 判官 12-07 第 8 项, B240.)
  const slab = style ? MOAT_SLAB : d.pjSlab && !d.plateau ? 0.55 : pjLow ? 0.3 : DECK_SLAB;
  const inRail = (side: number, s: number) => {
    const r = d.rails[side];
    for (let i = 0; i < r.length; i += 2) if (s > r[i] && s < r[i + 1]) return true;
    return false;
  };
  const archAt = (s: number): Arch | undefined => d.arches.find((a) => Math.abs(s - a.m) < a.half);
  const wet = (s: number) => s > d.s0 && s < d.s1;
  const bottom = (s: number, arch: Arch | undefined, i: number) => {
    if (arch) return archUnderside(arch, st[i]) ?? ARCH_SPRING;
    if (!wet(s)) return -0.3;
    return d.arched ? ARCH_SPRING : top[i] - slab;
  };

  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    // Each piece goes in the chunk it stands in, so long decks don't bloat one chunk's bounds.
    const b = chunkAt((px[i] + px[j]) / 2, (py[i] + py[j]) / 2);
    const sa = st[i], sb = st[j], sm = (sa + sb) / 2;
    const arch = d.arched ? archAt(sm) : undefined;
    const ua = sa / STONE_BAY, ub = sb / STONE_BAY;
    if (pjLow && sb - sa < 0.05 && Math.abs(top[j] - top[i]) > 0.03) {
      // A riser of a 平江河 slab bridge's flight (B238): a face of stone looking down the flight, not paving lit from above
      // (the risers were drawn as paving facing up, the flight shaded all one and read as a slope, 判官 12-07 第 7 项).
      const down = top[i] > top[j] ? 1 : -1;
      b.quad(P(i, outer, top[i]), P(i, -outer, top[i]), P(j, -outer, top[j]), P(j, outer, top[j]), PJ_STONE.wall, v3(tx[i] * down, ty[i] * down), stn(-outer / STONE_BAY, outer / STONE_BAY, Math.min(top[i], top[j]), Math.max(top[i], top[j]), seed + 8));
    } else if (road) {
      // Tarmac (the street's lines are painted on by markings.ts).
      (deckTarmac ?? b).quad(P(i, outer, top[i]), P(i, -outer, top[i]), P(j, -outer, top[j]), P(j, outer, top[j]), TINT.asphalt[d.tone ?? Math.min(d.k, 2)], UP);
    } else {
      // Paving slabs laid across the deck; a bridge's terrace (d.lift) in the pavements' grey brick.
      if (d.lift) b.quad(P(i, outer, top[i]), P(i, -outer, top[i]), P(j, -outer, top[j]), P(j, outer, top[j]), TINT.paving, UP, {
        kind: Facade.Sidewalk, seed: seed + 9, uv: [[sa / SIDEWALK_BAY, outer], [sa / SIDEWALK_BAY, -outer], [sb / SIDEWALK_BAY, -outer], [sb / SIDEWALK_BAY, outer]],
      });
      else b.quad(P(i, outer, top[i]), P(i, -outer, top[i]), P(j, -outer, top[j]), P(j, outer, top[j]), TINT.deck, UP, {
        kind: Facade.Paving, seed, uv: [[outer / PAVING_BAY, sa], [-outer / PAVING_BAY, sa], [-outer / PAVING_BAY, sb], [outer / PAVING_BAY, sb]],
      });
    }
    const ya = bottom(sm, arch, i), yb = bottom(sm, arch, j);
    for (const side of [0, 1]) {
      const sg = side === 0 ? 1 : -1;
      // (A moat bridge's parapet is panels or a plinth here; its posts and lattice come below.)
      // (平江河's low slab parapets are drawn apart below, a slab on blocks: B238.)
      const rail = inRail(side, sm) && !pjLow ? (style ? style.wall : timber ? XIAOFEIHONG_KERB : d.rail) : 0;
      const [ra0, rb0] = d.flights !== undefined ? [smooth[i], smooth[j]] : [top[i], top[j]];
      const ta = ra0 + rail, tb = rb0 + rail;
      const out = v3(-ty[i] * sg, tx[i] * sg);
      if (style && wet(sm)) {
        // The girder's face, then the parapet above it.
        const ga = top[i] - slab, gb = top[j] - slab;
        b.quad(P(i, sg * outer, ga), P(j, sg * outer, gb), P(j, sg * outer, top[j]), P(i, sg * outer, top[i]), TINT.fascia, out, stn(ua, ub, ga, top[i], seed + 7));
        if (rail) b.quad(P(i, sg * outer, top[i]), P(j, sg * outer, top[j]), P(j, sg * outer, tb), P(i, sg * outer, ta), T.parapet, out, stn(ua, ub, top[i], ta, seed + 3));
      } else if (arch) {
        // A band of lighter ring stones around the opening.
        const ra = Math.min(ya + 0.35, top[i]), rb = Math.min(yb + 0.35, top[j]);
        b.quad(P(i, sg * outer, ya), P(j, sg * outer, yb), P(j, sg * outer, rb), P(i, sg * outer, ra), T.ring, out, stn(ua, ub, ya, ra, seed + 2));
        b.quad(P(i, sg * outer, ra), P(j, sg * outer, rb), P(j, sg * outer, tb), P(i, sg * outer, ta), T.wall, out, stn(ua, ub, ra, ta, seed));
      } else {
        b.quad(P(i, sg * outer, ya), P(j, sg * outer, yb), P(j, sg * outer, tb), P(i, sg * outer, ta), T.wall, out, stn(ua, ub, ya, ta, seed));
      }
      if (!rail && d.arched && !(pjStone && !pjLow)) {
        // Past the parapets, the low ends of the hump slope down to the street at the sides (not beside 苏军桥's and
        // 潘家桥's bottom steps, square-sided as their flights: B236).
        const up = out.clone().add(UP);
        // In the bridge's own grey stone, as the abutment sloping into the ground: in light paving it read as white
        // triangles floating over the grass (ISSUES B267).
        b.quad(P(i, sg * outer, top[i]), P(j, sg * outer, top[j]), P(j, sg * (d.hw + SKIRT), 0.03), P(i, sg * (d.hw + SKIRT), 0.03), T.wall, up,
          stn(ua, ub, 0, Math.max(top[i], top[j]), seed));
      }
      if (rail) {
        const inward = out.clone().negate();
        b.quad(P(i, sg * inner, top[i]), P(j, sg * inner, top[j]), P(j, sg * inner, tb), P(i, sg * inner, ta), T.parapet, inward, stn(ua, ub, top[i], ta, seed + 3));
        b.quad(P(i, sg * inner, ta), P(j, sg * inner, tb), P(j, sg * outer, tb), P(i, sg * outer, ta), T.parapet, UP, stn(ua, ub, 0, thick, seed + 3));
      }
    }
    if (arch) {
      // The vault, facing into the opening.
      const toward = v3(tx[i] * (arch.m - sm), ty[i] * (arch.m - sm), ARCH_SPRING - (ya + yb) / 2);
      b.quad(P(i, outer, ya), P(i, -outer, ya), P(j, -outer, yb), P(j, outer, yb), TINT.barrel, toward, stn(-outer / STONE_BAY, outer / STONE_BAY, sa, sb, seed + 4));
    } else if (!d.arched && wet(sm)) {
      b.quad(P(i, outer, ya), P(i, -outer, ya), P(j, -outer, yb), P(j, outer, yb), TINT.barrel, DOWN);
    }
  }

  // Ends of the deck where it meets the street.
  for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
    const facing = v3(tx[i] * dir, ty[i] * dir);
    // Sloped down to the street (Deck.ends, 修A R93): only a hair (DECK_LIP) stands above the road, closed in the
    // deck's own colour and lit as if facing up, so it reads as road, not a stone kerb or a dark line across the
    // carriageway. Left open, the hair shows the bright ground under the deck as a light line.
    // (B272 ⑩, R93 复发: a road bridge whose ends were not sloped (an arched or raised deck, which rampDeckEnds leaves
    // alone) showed its stone end face across the carriageway, a hard black line in the sun's shade on 人民路. Closed in
    // the road's tarmac and lit as facing up, as the sloped ends are; ?rdeck=0 as before.)
    if ((d.ends && d.ends[dir < 0 ? 0 : 1] !== DECK_BASE) || (road && BUILD_KNOB.deck))
      chunkAt(px[i], py[i]).quad(P(i, outer, -0.3), P(i, -outer, -0.3), P(i, -outer, top[i]), P(i, outer, top[i]), road ? TINT.asphalt[d.tone ?? Math.min(d.k, 2)] : TINT.deck, UP);
    else chunkAt(px[i], py[i]).quad(P(i, outer, -0.3), P(i, -outer, -0.3), P(i, -outer, top[i]), P(i, outer, top[i]), T.wall, facing, stn(0, (2 * outer) / STONE_BAY, -0.3, top[i], seed));
    // (B272 ⑩: the deck's tarmac carried on 0.6 m past its end, a hair under its own top, over the seam where the
    // street's surface stops short of the bank: 人民路's bridge showed the dark under the deck there as a black line
    // straight across the carriageway, by day and by night.)
    // (A ramp from the deck's top at its end down to 4 mm under the street's surface 0.6 m out, going under the road some
    // 0.45 m out, not a sheet held level a centimetre over the road, which floated over it; laid 3 mm over the road at its
    // outer edge it still fought the road for depth from 40 m off and left a thin dark line across: B272 评审. Only where the end is
    // sloped down to the street: a raised deck's end stands over bare ground or a ramp, where a sheet would float.)
    if (road && BUILD_KNOB.deck && BUILD_KNOB.deckStrip && d.ends && d.ends[dir < 0 ? 0 : 1] !== DECK_BASE) {
      const ex = tx[i] * dir * 0.6, ey = ty[i] * dir * 0.6, y = top[i], yo = top[i] - DECK_LIP - 0.004;
      const ax = px[i] - ty[i] * outer, ay = py[i] + tx[i] * outer, bx = px[i] + ty[i] * outer, by = py[i] - tx[i] * outer;
      (deckTarmac ?? chunkAt(px[i], py[i])).quad(v3(ax, ay, y), v3(bx, by, y), v3(bx + ex, by + ey, yo), v3(ax + ex, ay + ey, yo), TINT.asphalt[d.tone ?? Math.min(d.k, 2)], UP);
    }
  }

  // Parapet ends and posts (望柱); on the moat bridges with lattice, iron lattice between the posts.
  const tmp = [0, 0, 0, 0], tmp2 = [0, 0, 0, 0];
  const postHalf = style ? style.postHalf : d.arched ? 0.18 : 0.12;
  const postHeight = style ? style.post : d.rail + (d.arched ? 0.26 : 0.12);
  for (const side of [0, 1]) {
    const sg = side === 0 ? 1 : -1;
    const r = d.rails[side];
    const lat = (sg * (inner + outer)) / 2;
    // (吴门桥's parapet is plain solid stone, no posts: pm_commons_65, B204. 小飞虹's posts are the model's timber.)
    // (平江河's slab parapets are long granite slabs, no posts: B237.)
    if (d.flights !== undefined || timber || pjLow) continue;
    for (let k = 0; k < r.length; k += 2) {
      const ra = r[k], rb = r[k + 1];
      if (rb - ra < 0.4) continue;
      const count = Math.max(2, Math.round((rb - ra) / (style ? style.spacing : d.arched ? 3 : pjLow ? 2.6 : 2.5)) + 1);
      let last = -1;
      for (let c = 0; c < count; c++) {
        const s = ra + postHalf + ((rb - ra - 2 * postHalf) * c) / (count - 1);
        sampleAt(d.line, s, tmp);
        const h = deckHeight(d, s) + DECK_SKIN;
        addBox(chunkAt(tmp[0], tmp[1]), tmp[0] - tmp[3] * lat, tmp[1] + tmp[2] * lat, tmp[2], tmp[3], postHalf, (outer - inner) / 2 + 0.03, h - 0.05, h + postHeight, T.parapet, seed + 5);
        // (B274: an arched stone bridge's 望柱 ends in a head (pj_commons_12, the town's hump bridges): a collar a little
        // proud of the post and a hipped top over it, not a plain box. Within the post's own column, so it touches
        // nothing else. ?rpostcap=0 as before.)
        if (POST_CAP && d.arched && !style) addPostCap(chunkAt(tmp[0], tmp[1]), tmp[0] - tmp[3] * lat, tmp[1] + tmp[2] * lat, tmp[2], tmp[3], postHalf, (outer - inner) / 2 + 0.03, h + postHeight, T.parapet, seed + 5);
        if (d.parapet === Parapet.Lattice && last >= 0) addLattice(chunkAt(tmp[0], tmp[1]), d, last + postHalf, s - postHalf, lat, style!.wall, style!.post - 0.1, tmp2);
        last = s;
      }
    }
  }

  if (pjLow) addPjParapets(chunkAt, d, inner, outer, T.parapet, seed);

  // Flat slabs over water rest on stone piers (an overpass spans its cutting); a moat bridge's on
  // a few broad piers, a span apart.
  if (!d.arched && !d.overpass && d.s1 - d.s0 > 5) {
    const n = style ? Math.max(1, Math.round((d.s1 - d.s0) / MOAT_SPAN)) : 0;
    const at = style ? Array.from({ length: n - 1 }, (_, k) => d.s0 + ((d.s1 - d.s0) * (k + 1)) / n) : [];
    // (A tall level footbridge, 阊门 north: stone piers some 8 m apart, R43.)
    if (!style && !(pjLow && d.s1 - d.s0 < 9)) for (let s = d.s0 + 2; s < d.s1 - 1.5; s += d.plateau ? 8 : 4) at.push(s);
    for (const s of at) {
      sampleAt(d.line, s, tmp);
      addBox(chunkAt(tmp[0], tmp[1]), tmp[0], tmp[1], tmp[2], tmp[3], style ? 0.7 : d.plateau ? 0.45 : 0.25, outer - (style ? 1.2 : 0.15), ARCH_SPRING, DECK_SKIN + deckHeight(d, s) - slab, T.wall, seed + 6);
    }
  }
  if (d.tied) addTiedArches(chunkAt, d, seed);
  if (d.lanes) addMoatFurniture(chunkAt, d);
  if (d.flights !== undefined) addWumenWeathering(chunkAt, d, outer, seed);
}

/**
 * 平江河's slab bridges' parapets (B238; pj_commons_18 寿安桥, _19 建新巷, pj_pano_钮家巷口): a long granite slab laid on
 * short square blocks, open between them, and a squat square post at each end; not a solid wall of blocks (判官 12-07 第 7
 * 项「实心矮墙」). As high as the deck's `rail` (the collider's), the slab its top 0.2 m.
 */
const PJ_PARAPET = { slab: 0.2, block: 0.13, bay: 1.25, post: 0.17, postUp: 0.16 };
function addPjParapets(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck, inner: number, outer: number, color: THREE.Color, seed: number): void {
  const t = [0, 0, 0, 0], u = [0, 0, 0, 0];
  const half = (outer - inner) / 2;
  for (const side of [0, 1]) {
    const sg = side === 0 ? 1 : -1, lat = (sg * (inner + outer)) / 2, r = d.rails[side];
    for (let k = 0; k + 1 < r.length; k += 2) {
      const ra = r[k], rb = r[k + 1];
      if (rb - ra < 0.6) continue;
      // The slab in pieces about a bay long, each straight between its ends, on blocks at the joints.
      const n = Math.max(1, Math.round((rb - ra) / PJ_PARAPET.bay));
      for (let i = 0; i < n; i++) {
        const sa = ra + ((rb - ra) * i) / n, sb = ra + ((rb - ra) * (i + 1)) / n;
        sampleAt(d.line, sa, t); sampleAt(d.line, sb, u);
        const ax = t[0] - t[3] * lat, ay = t[1] + t[2] * lat, bx = u[0] - u[3] * lat, by = u[1] + u[2] * lat;
        const len = Math.hypot(bx - ax, by - ay) || 1, cx = (ax + bx) / 2, cy = (ay + by) / 2;
        const h = Math.min(deckHeight(d, sa), deckHeight(d, sb)) + DECK_SKIN;
        addBox(chunkAt(cx, cy), cx, cy, (bx - ax) / len, (by - ay) / len, len / 2 + 0.005, half, h + d.rail - PJ_PARAPET.slab, h + d.rail, color, seed + 11 + i);
      }
      for (let i = 0; i <= n; i++) {
        const s = ra + ((rb - ra) * i) / n;
        sampleAt(d.line, s, t);
        const cx = t[0] - t[3] * lat, cy = t[1] + t[2] * lat, h = deckHeight(d, s) + DECK_SKIN;
        const end = i === 0 || i === n;
        // The end posts stand a little proud of the slab, on the deck's edge (the slab's ends butt into them).
        const along = end ? PJ_PARAPET.post : PJ_PARAPET.block / 2, top = end ? h + d.rail + PJ_PARAPET.postUp : h + d.rail - PJ_PARAPET.slab;
        const at = end ? s + (i === 0 ? along : -along) : s;
        sampleAt(d.line, at, t);
        addBox(chunkAt(cx, cy), t[0] - t[3] * lat, t[1] + t[2] * lat, t[2], t[3], along, end ? half + 0.03 : half - 0.02, h - 0.02, top, color, seed + 31 + i);
      }
    }
  }
}

// ---------- 吴门桥 (B204 盲判第一轮后, landmarks.md 一级清单：盘门景区 第 16 项; pm_commons_55) ----------
const WUMEN_DAMP = new THREE.Color('#77786b');
const WUMEN_STREAK = new THREE.Color('#c2beb3');
const WUMEN_GRASS = ['#5f7a37', '#738b42', '#4f6a2e', '#86984c'].map((c) => new THREE.Color(c));

/**
 * The old granite of its side walls: blackened from the waterline up, dark streaks run down from under the parapet,
 * tufts of grass in the joints. (The name slab on the north flight is a board: landmarkGates.ts buildGateSigns.)
 */
function addWumenWeathering(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck, outer: number, seed: number): void {
  let a = (seed * 2654435761 + 977) >>> 0;
  const rnd = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0), a / 4294967296);
  const L = d.line.length, t = [0, 0, 0, 0];
  const Q = (s: number, lat: number, y: number) => {
    sampleAt(d.line, s, t);
    return v3(t[0] - t[3] * lat, t[1] + t[2] * lat, y);
  };
  const archAt = (s: number) => d.arches.find((r) => Math.abs(s - r.m) < r.half + 0.4);
  const wet = (s: number) => s > d.s0 && s < d.s1;
  // How low the wall goes at s: the arch's ring, the water, or the ground.
  const low = (s: number) => {
    const r = archAt(s);
    if (r) return (archUnderside(r, Math.min(Math.max(s, r.m - r.half + 0.01), r.m + r.half - 0.01)) ?? ARCH_SPRING) + 0.5;
    return wet(s) ? WATER_LEVEL : 0.05;
  };
  const railAt = (side: number, s: number) => {
    const r = d.rails[side];
    for (let i = 0; i < r.length; i += 2) if (s > r[i] && s < r[i + 1]) return d.rail;
    return 0;
  };
  const uv = (s: number, y: number): [number, number] => [s / STONE_BAY, y + V0];
  const chunk = (s: number) => (sampleAt(d.line, s, t), chunkAt(t[0], t[1]));
  for (const side of [0, 1]) {
    const sg = side === 0 ? 1 : -1, lat = sg * (outer + 0.012);
    const out = (s: number) => (sampleAt(d.line, s, t), v3(-t[3] * sg, t[2] * sg));
    // The dark band from the water up, ragged along its top.
    const step = 0.8, ph = rnd() * 6;
    for (let s = d.s0; s < d.s1 - 0.01; s += step) {
      const s1 = Math.min(s + step, d.s1);
      if (archAt(s) || archAt(s1)) continue;
      const h0 = WATER_LEVEL + 0.45 + 0.25 * Math.sin(s * 0.9 + ph) + 0.12 * Math.sin(s * 3.1), h1 = WATER_LEVEL + 0.45 + 0.25 * Math.sin(s1 * 0.9 + ph) + 0.12 * Math.sin(s1 * 3.1);
      const b = chunk(s);
      b.quad(Q(s, lat, WATER_LEVEL - 0.1), Q(s1, lat, WATER_LEVEL - 0.1), Q(s1, lat, h1), Q(s, lat, h0), WUMEN_DAMP, out(s),
        { kind: Facade.Stone, seed, uv: [uv(s, WATER_LEVEL - 0.1), uv(s1, WATER_LEVEL - 0.1), uv(s1, h1), uv(s, h0)] });
    }
    // Streaks down from under the parapet's coping.
    for (let k = 0, m = Math.round(L / 1.4); k < m; k++) {
      const c = 0.8 + rnd() * (L - 1.6), wd = 0.2 + rnd() * 0.45, sa = c - wd / 2, sb = c + wd / 2;
      const ta = deckHeight(d, sa) + DECK_SKIN + railAt(side, sa) * 0.7, tb = deckHeight(d, sb) + DECK_SKIN + railAt(side, sb) * 0.7;
      const bot = Math.max(low(c) + 0.1, Math.min(ta, tb) - (0.8 + rnd() * 3.2));
      if (Math.min(ta, tb) - bot < 0.5 || Math.max(low(sa), low(sb)) > bot - 0.05) continue;
      const ba = c - wd * (0.1 + 0.2 * rnd()), bb = c + wd * (0.1 + 0.2 * rnd());
      const b = chunk(c);
      b.quad(Q(sa, lat, ta), Q(sb, lat, tb), Q(bb, lat, bot), Q(ba, lat, bot), WUMEN_STREAK.clone().multiplyScalar(0.9 + 0.15 * rnd()), out(c),
        { kind: Facade.Stone, seed, uv: [uv(sa, ta), uv(sb, tb), uv(bb, bot), uv(ba, bot)] });
    }
    // Grass in the joints: a few blades fanned out from a crack.
    for (let k = 0, m = Math.round(L / 2.2); k < m; k++) {
      const c = 0.6 + rnd() * (L - 1.2), lo = low(c) + 0.15, hi = deckHeight(d, c) + DECK_SKIN + railAt(side, c) - 0.05;
      if (hi - lo < 0.3) continue;
      const y = lo + rnd() * (hi - lo), b = chunk(c);
      const n = out(c), size = 0.14 + rnd() * 0.18;
      for (let j = 0; j < 5; j++) {
        const ang = -1.0 + (j / 4) * 2.0 + (rnd() - 0.5) * 0.3, len = size * (0.6 + 0.6 * rnd());
        // (Close to the wall's plane, so they take the light as it does: sticking straight out they came out black slits.)
        const tip = Q(c + Math.sin(ang) * len * 0.8, sg * (outer + 0.012 + len * 0.18), y + Math.cos(ang) * len);
        b.tri(Q(c - 0.02, lat, y), Q(c + 0.02, lat, y), tip, WUMEN_GRASS[Math.floor(rnd() * WUMEN_GRASS.length)], n);
      }
    }
  }
}

/** Lane lines: 2 m painted, 4 m gap (markings.ts); a 小马路's non-motor lane is painted off 2.25 m in from 10.5 m wide. */
const DASH = 2, GAP = 4, BIKE_LANE = 2.25, BIKE_LANES_FROM = 10.5;

/**
 * What a moat bridge carries on its deck itself, past the town's edge where the road network
 * stops: raised pavements along both parapets and the lines of its carriageways (as markings.ts
 * paints a street's). Its railings are laneFences.ts's, laid along the deck.
 */
function addMoatFurniture(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck): void {
  const L = d.line.length, lanes = d.lanes!;
  const tmp = [0, 0, 0, 0];
  const st: number[] = [];
  for (let s = 0; s < L - 0.3; s += 2) st.push(s);
  st.push(L);
  const pts = st.map((s) => {
    sampleAt(d.line, s, tmp);
    return { s, x: tmp[0], y: tmp[1], tx: tmp[2], ty: tmp[3], h: deckHeight(d, s) + DECK_SKIN };
  });
  // Lateral offsets are right of the line's direction, as in the bridge's data.
  const P = (i: number, lat: number, y: number) => { const p = pts[i]; return v3(p.x + p.ty * lat, p.y - p.tx * lat, p.h + y); };
  const at = (s: number, lat: number, y: number) => { sampleAt(d.line, s, tmp); return v3(tmp[0] + tmp[3] * lat, tmp[1] - tmp[2] * lat, deckHeight(d, s) + DECK_SKIN + y); };
  const chunk = (i: number) => chunkAt(pts[i].x, pts[i].y);
  const PAINT = 0.012, LINE = 0.15;
  /** A flat band between lateral offsets l0 and l1, `y` up, from station i to i+1. */
  const band = (i: number, l0: number, l1: number, y: number, color: THREE.Color) =>
    chunk(i).quad(P(i, l0, y), P(i + 1, l0, y), P(i + 1, l1, y), P(i, l1, y), color, UP);
  const line = (o: number, color: THREE.Color) => { for (let i = 0; i + 1 < pts.length; i++) band(i, o - LINE / 2, o + LINE / 2, PAINT, color); };
  const dashed = (o: number) => {
    for (let s = GAP / 2; s + 0.5 < L; s += DASH + GAP) {
      const s1 = Math.min(s + DASH, L);
      chunkAt(...xyAt(d, s)).quad(at(s, o - LINE / 2, PAINT), at(s1, o - LINE / 2, PAINT), at(s1, o + LINE / 2, PAINT), at(s, o + LINE / 2, PAINT), TINT.white, UP);
    }
  };

  // Pavements: a kerb up from the tarmac, granite paving out to the parapet.
  const walk = d.walk ?? 0;
  if (walk) {
    for (const sg of [1, -1]) {
      const k0 = sg * (d.hw - walk), k1 = sg * (d.hw - walk + 0.24), o = sg * (d.hw - 0.02);
      for (let i = 0; i + 1 < pts.length; i++) {
        const b = chunk(i), u0 = pts[i].s / SIDEWALK_BAY, u1 = pts[i + 1].s / SIDEWALK_BAY;
        b.quad(P(i, k0, 0), P(i + 1, k0, 0), P(i + 1, k0, MOAT_KERB), P(i, k0, MOAT_KERB), TINT.face, v3(-pts[i].ty * sg, pts[i].tx * sg));
        b.quad(P(i, k0, MOAT_KERB), P(i + 1, k0, MOAT_KERB), P(i + 1, k1, MOAT_KERB), P(i, k1, MOAT_KERB), TINT.kerb, UP, stone(u0, u1, 0, 0.24, 7));
        b.quad(P(i, k1, MOAT_KERB), P(i + 1, k1, MOAT_KERB), P(i + 1, o, MOAT_KERB), P(i, o, MOAT_KERB), TINT.paving, UP,
          { kind: Facade.Sidewalk, seed: 3, uv: [[u0, 0], [u1, 0], [u1, walk], [u0, walk]] });
      }
      // The pavement's ends, where the deck meets the street.
      for (const [i, dir] of [[0, -1], [pts.length - 1, 1]]) chunk(i).quad(P(i, k0, -0.05), P(i, o, -0.05), P(i, o, MOAT_KERB), P(i, k0, MOAT_KERB), TINT.face, v3(pts[i].tx * dir, pts[i].ty * dir));
    }
  }

  // Each carriageway's lines.
  for (let k = 0; k + 4 < lanes.length; k += 5) {
    const [off, w, dir, railed, painted] = lanes.slice(k, k + 5);
    const half = w / 2;
    if (w < 6) continue;
    if (dir) {
      // Right of travel: the kerb side.
      const kerb = dir, f = railed || painted;
      line(off + kerb * (half - 0.35), TINT.white);
      line(off - kerb * (half - (d.median === 2 ? 0.05 : 0.25)), d.median ? TINT.yellow : TINT.white);
      if (f) line(off + kerb * (half - f), TINT.white);
      const width = w - f, n = Math.max(1, Math.floor(width / 3.2));
      for (let i = 1; i < n; i++) dashed(off + kerb * (-half + (i * width) / n));
    } else {
      line(off + half - 0.35, TINT.white);
      line(off - half + 0.35, TINT.white);
      if (w >= 12) for (const o of [-0.13, 0.13]) for (let i = 0; i + 1 < pts.length; i++) band(i, off + o - 0.06, off + o + 0.06, PAINT, TINT.yellow);
      else line(off, TINT.yellow);
      if (w >= BIKE_LANES_FROM) for (const sg of [1, -1]) line(off + sg * (half - BIKE_LANE), TINT.white);
      else {
        const n = Math.max(1, Math.floor(half / 3.2));
        for (let i = 1; i < n; i++) for (const sg of [1, -1]) dashed(off + sg * ((i * half) / n));
      }
    }
  }
}

/** Map point on a deck's centre line at distance s. */
function xyAt(d: Deck, s: number): [number, number] {
  const t = sampleAt(d.line, s, [0, 0, 0, 0]);
  return [t[0], t[1]];
}

/**
 * Black iron lattice between two parapet posts, from `low` to `high` above the deck: a frame
 * with a smaller frame inside it, tied to it by short bars (回纹), seen from both sides.
 */
function addLattice(b: MeshBuilder, d: Deck, s0: number, s1: number, lat: number, low: number, high: number, tmp: number[]): void {
  if (s1 - s0 < 0.6) return;
  const ends = [s0, s1].map((s) => {
    sampleAt(d.line, s, tmp);
    return { x: tmp[0] - tmp[3] * lat, y: tmp[1] + tmp[2] * lat, h: deckHeight(d, s) + DECK_SKIN };
  });
  const [A, B] = ends;
  const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  const nx = -(B.y - A.y) / len, ny = (B.x - A.x) / len;
  const at = (u: number, y: number) => v3(A.x + (B.x - A.x) * u, A.y + (B.y - A.y) * u, A.h + (B.h - A.h) * u + y);
  const BAR = 0.035;
  // A bar from (u0, y0) to (u1, y1), drawn as a thin strip facing both ways.
  const bar = (u0: number, y0: number, u1: number, y1: number) => {
    const horizontal = Math.abs(y1 - y0) < 1e-3;
    const du = horizontal ? 0 : BAR / len, dy = horizontal ? BAR : 0;
    const p = [at(u0 - du, y0 - dy), at(u1 - du, y1 - dy), at(u1 + du, y1 + dy), at(u0 + du, y0 + dy)];
    b.quad(p[0], p[1], p[2], p[3], TINT.iron, v3(nx, ny));
    b.quad(p[3], p[2], p[1], p[0], TINT.iron, v3(-nx, -ny));
  };
  const m = 0.14 / len, mid = (low + high) / 2, h2 = (high - low) * 0.28;
  bar(0, low, 1, low);
  bar(0, high, 1, high);
  // The inner frame.
  bar(m * 2, mid - h2, 1 - m * 2, mid - h2);
  bar(m * 2, mid + h2, 1 - m * 2, mid + h2);
  bar(m * 2, mid - h2, m * 2, mid + h2);
  bar(1 - m * 2, mid - h2, 1 - m * 2, mid + h2);
  // Ties to the outer frame, and a stile up the middle.
  for (const u of [0.25, 0.75]) { bar(u, low, u, mid - h2); bar(u, mid + h2, u, high); }
  bar(0.5, mid - h2, 0.5, mid + h2);
}

/**
 * 齐门大桥: a steel arch either side of the carriageway, springing from the deck at each bank and
 * rising over the moat, the deck hung from it on thin hangers.
 */
function addTiedArches(chunkAt: (x: number, y: number) => MeshBuilder, d: Deck, seed: number): void {
  const L = d.line.length;
  const sa = Math.max(0.5, d.s0 - 1.5), sb = Math.min(L - 0.5, d.s1 + 1.5), span = sb - sa;
  const rise = Math.min(11, span * 0.2);
  const RIB = 0.32, DEPTH = 0.5;
  const tmp = [0, 0, 0, 0];
  const steps = 28;
  for (const sg of [1, -1]) {
    const lat = sg * d.tied!;
    const pts: { x: number; y: number; tx: number; ty: number; h: number }[] = [];
    for (let k = 0; k <= steps; k++) {
      const s = sa + (span * k) / steps, u = k / steps;
      sampleAt(d.line, s, tmp);
      pts.push({ x: tmp[0] - tmp[3] * lat, y: tmp[1] + tmp[2] * lat, tx: tmp[2], ty: tmp[3], h: deckHeight(d, s) + DECK_SKIN + rise * 4 * u * (1 - u) });
    }
    for (let k = 0; k < steps; k++) {
      const p = pts[k], q = pts[k + 1];
      const b = chunkAt(p.x, p.y);
      const P = (o: { x: number; y: number; tx: number; ty: number; h: number }, l: number, y: number) => v3(o.x - o.ty * l, o.y + o.tx * l, o.h + y);
      const side = v3(-p.ty, p.tx);
      b.quad(P(p, RIB, -DEPTH), P(q, RIB, -DEPTH), P(q, RIB, DEPTH), P(p, RIB, DEPTH), TINT.arch, side);
      b.quad(P(q, -RIB, -DEPTH), P(p, -RIB, -DEPTH), P(p, -RIB, DEPTH), P(q, -RIB, DEPTH), TINT.arch, side.clone().negate());
      b.quad(P(p, -RIB, DEPTH), P(p, RIB, DEPTH), P(q, RIB, DEPTH), P(q, -RIB, DEPTH), TINT.arch, UP);
      b.quad(P(p, RIB, -DEPTH), P(p, -RIB, -DEPTH), P(q, -RIB, -DEPTH), P(q, RIB, -DEPTH), TINT.arch, DOWN);
    }
    // Hangers down to the deck, every 4 m over the water.
    for (let s = sa + 4; s < sb - 3; s += 4) {
      const u = (s - sa) / span, h = rise * 4 * u * (1 - u) - DEPTH;
      if (h < 1.2) continue;
      sampleAt(d.line, s, tmp);
      const base = deckHeight(d, s) + DECK_SKIN;
      addBox(chunkAt(tmp[0], tmp[1]), tmp[0] - tmp[3] * lat, tmp[1] + tmp[2] * lat, tmp[2], tmp[3], 0.06, 0.06, base, base + h, TINT.arch, seed + 8);
    }
  }
}

/**
 * Water surface with a gentle animated ripple in its normals, mirroring the scene (see WaterReflection). Lambert:
 * the shine is the mirror image, and since 12-19 (ISSUES B271, waterFx.ts) the sun's glint on the fine ripples is
 * added by hand on the PBR tiers.
 */
// (B271 ① the colour: a Suzhou canal is a dark green-brown body, (35,44,33) where it mirrors nothing in pj_commons_01,
// and nearly all of what one sees of it is what it mirrors; the old #3a6563 took the sun's full diffuse light, as a
// painted floor would, and came out pale khaki, (137,132,117) in base2 day-pj1. Now the body is dark and takes a third
// of the sun (the light in water is scattered from within it, not off its face), and the mirror follows Schlick's
// Fresnel from 0.03 head on (?rwater=0: the old 0.22 + 0.78·(1−cos)⁴, × 0.88).)
function waterMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: WATER_KNOB.deep });
  // (B271 复修: the old colour by the switch in the shader, so ?rwater flipped in the page brings it back too.)
  const oldWater = new THREE.Color('#3a6563');
  const uniforms = {
    uTime: { value: 0 },
    uReflection: { value: null as THREE.Texture | null },
    uReflMatrix: { value: new THREE.Matrix4() },
    uReflOn: { value: 0 },
    uReflDrawn: { value: new THREE.Vector2(1, 1) },
    uRain: RAIN,
    uCloud: CLOUD,
    uFxWater: FX.water, uFxRipple: FX.ripple, uFxGlint: FX.glint, uFxWake: FX.wake, uOldWater: { value: oldWater },
    uWind: WIND.uniform, uWindRipple: WIND.ripple, uWindZone: WIND.zone,
    uWakes: WAKES,
  };
  const glintLine = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  // (Into the sun's and the directional lights' loops only, the last part of the chunk: the point and spot lights'
  // loops come first and use the same line.)
  const chunk = THREE.ShaderChunk.lights_fragment_begin, dirAt = chunk.indexOf('#if ( NUM_SUN_LIGHTS > 0 )') >= 0 ? chunk.indexOf('#if ( NUM_SUN_LIGHTS > 0 )') : chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 )');
  const glintOn = PBR && dirAt > 0 && chunk.slice(dirAt).includes(glintLine);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix;\nvarying vec2 vWaterXZ;\nvarying vec4 vReflCoord;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 waterWorld = modelMatrix * vec4(transformed, 1.0);
        vWaterXZ = waterWorld.xz;
        vReflCoord = uReflMatrix * waterWorld;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform sampler2D uReflection;
        uniform float uReflOn;
        uniform vec2 uReflDrawn;
        uniform float uRain;
        uniform float uCloud;
        uniform float uFxWater, uFxRipple, uFxGlint, uFxWake;
        uniform vec3 uOldWater;
        uniform vec4 uWind;
        uniform vec4 uWindRipple;
        uniform vec2 uWindZone;
        uniform vec4 uWakes[${WAKE_MAX}];
        varying vec2 vWaterXZ;
        varying vec4 vReflCoord;
        vec3 waterGlint = vec3(0.0);
        // Rings spreading where the raindrops land (ISSUES B82; waterFx.ts since B271, the puddles have them too).
        ${RAIN_RIPPLE_GLSL}
        ${FINE_RIPPLE_GLSL}
        // A boat's wake (B271 ⑫): behind a boat going at v (m/s), the two arms of a Kelvin wake at 19.5° either side
        // of its track and a churned strip down the middle (the oar's), fading over some 25 m and as the boat slows.
        // b: map x, y, heading, speed. Returns the slope in map coordinates.
        vec2 boatWake(vec2 p, vec4 b, float t) {
          vec2 fw = vec2(sin(b.z), -cos(b.z)), sd = vec2(-fw.y, fw.x), d = p - b.xy;
          float a = -dot(d, fw), c = dot(d, sd);
          if (a < -1.5 || a > 28.0 || abs(c) > 0.36 * max(a, 0.0) + 2.5) return vec2(0.0);
          float v = clamp(b.w, 0.0, 2.0), fade = (1.0 - smoothstep(4.0, 28.0, a)) * smoothstep(-1.5, 0.5, a) * v;
          float arm = abs(c) - 0.36 * max(a, 0.0) - 0.4;
          float armW = 0.35 + 0.06 * max(a, 0.0);
          float armK = exp(-arm * arm / (armW * armW));
          // Short crests along the arm, travelling out with it.
          float crest = sin(a * 5.5 + abs(c) * 3.0 - t * 3.0);
          vec2 g = sd * sign(c) * armK * crest * 0.22;
          // The churned water down the track just behind the stern.
          float churn = exp(-c * c / 0.5) * (1.0 - smoothstep(0.0, 9.0, a));
          g += vec2(wfNoised(p * 2.7 + t * 0.9).yz) * churn * 0.12;
          return g * fade;
        }`,
      )
      .replace('#include <color_fragment>', '#include <color_fragment>\n        diffuseColor.rgb = mix(uOldWater, diffuseColor.rgb, uFxWater);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 p = vWaterXZ;
        vec2 waterSlope = vec2(
          cos(p.x * 1.3 + uTime * 1.1) * 0.6 + cos(p.x * 0.47 + p.y * 0.61 + uTime * 0.7) * 0.4,
          cos(p.y * 1.1 - uTime * 0.9) * 0.6 + cos(p.x * 0.53 - p.y * 0.39 + uTime * 0.8) * 0.4);
        vec2 drops = uRain > 0.01 ? (rainRipple(p, uTime) + rainRipple(p + 0.43, uTime + 0.37) + rainRipple(p * 1.3 + 2.1, uTime * 1.1)) * uRain : vec2(0.0);
        waterSlope += drops * 3.0;
        // (B271 ②: the fine ripples a breeze raises, in patches, and the boats' wakes; the surface's slope in the
        // world's x, z. Faded where a pixel covers more than the ripples' size, so the far water doesn't shimmer.)
        vec2 fineSlope = vec2(0.0);
        float windZone = 0.0;
        if (uFxRipple > 0.5 || uFxWake > 0.5) {
          vec2 mp = vec2(p.x, -p.y);
          float fpx = fwidth(p.x) + fwidth(p.y);
          vec2 g = vec2(0.0);
          if (uFxRipple > 0.5) g += fineRipple(mp, uWind, uWindRipple, uWindZone, uTime, windZone) * ${WATER_KNOB.ripple.toFixed(3)} * (1.0 - smoothstep(0.12, 0.7, fpx));
          if (uFxWake > 0.5) for (int i = 0; i < ${WAKE_MAX}; i++) if (uWakes[i].w > 0.02) g += boatWake(mp, uWakes[i], uTime);
          fineSlope = vec2(g.x, -g.y);
        }
        normal = normalize(normal + (viewMatrix * vec4(waterSlope.x * 0.05 - fineSlope.x, 0.0, waterSlope.y * 0.05 - fineSlope.y, 0.0)).xyz);`,
      )
      .replace('#include <lights_fragment_begin>', glintOn ? chunk.slice(0, dirAt) + chunk.slice(dirAt).replaceAll(glintLine, `${glintLine}
        // (B271 ③: the sun's glint on the ripples, from this light's own colour, so it is shaded where the light is.)
        waterGlint += directLight.color * pow( max( dot( reflect( - geometryViewDir, geometryNormal ), directLight.direction ), 0.0 ), ${WATER_KNOB.glintPow.toFixed(1)} );`) : '#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // (B271 ①: the water's body takes only a share of the sun's diffuse light.)
        reflectedLight.directDiffuse *= mix(1.0, ${WATER_KNOB.sunDiffuse.toFixed(3)}, uFxWater);`)
      .replace(
        '#include <opaque_fragment>',
        `float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
        float fresnel = uFxWater > 0.5 ? ${WATER_KNOB.f0.toFixed(3)} + ${(1 - WATER_KNOB.f0).toFixed(3)} * pow(1.0 - facing, 5.0) : (0.22 + 0.78 * pow(1.0 - facing, 4.0)) * 0.88;
        if (uReflOn > 0.5) {
          // Mirror image, wobbled by the ripples; stronger at grazing angles (Fresnel).
          // (Drawn into the corner uReflDrawn of its buffer, as the scene is: WaterReflection.setScale.)
          // (The wobble is a third of what it was, B167: 1.2 % of the screen bent the white walls' images into zigzags
          // a hand wide, a saw no canal shows; the ripples still shake it a little.)
          vec2 shake = waterSlope * 0.004;
          // (B271 ②: the fine ripples tilt the face toward and away from the eye, and the images of lit walls and lamps
          // are drawn out into short upright streaks; mostly up and down on the screen, a little sideways.)
          if (uFxRipple > 0.5 || uFxWake > 0.5) {
            vec3 tilt = (viewMatrix * vec4(-fineSlope.x, 0.0, -fineSlope.y, 0.0)).xyz;
            shake += clamp(vec2(tilt.x * 0.2, tilt.z) * 0.05, vec2(-${(WATER_KNOB.rippleShake * 0.3).toFixed(4)}, -${WATER_KNOB.rippleShake.toFixed(4)}), vec2(${(WATER_KNOB.rippleShake * 0.3).toFixed(4)}, ${WATER_KNOB.rippleShake.toFixed(4)}));
          }
          vec2 ruv = clamp(vReflCoord.xy / vReflCoord.w + shake, 0.0, 0.997) * uReflDrawn;
          // Four taps a texel apart (ISSUES B167): the half-size pass has no antialiasing, and one tap showed its
          // stair-stepped edges doubled in size and shaken by the ripples, a jagged saw along every reflected roof.
          vec2 rt = 0.75 / vec2(textureSize(uReflection, 0)), rmax = uReflDrawn - rt * 1.5;
          vec3 mirrored = 0.25 * (
            texture2D(uReflection, clamp(ruv + vec2(rt.x, rt.y), rt * 1.5, rmax)).rgb +
            texture2D(uReflection, clamp(ruv + vec2(-rt.x, rt.y), rt * 1.5, rmax)).rgb +
            texture2D(uReflection, clamp(ruv + vec2(rt.x, -rt.y), rt * 1.5, rmax)).rgb +
            texture2D(uReflection, clamp(ruv - rt, rt * 1.5, rmax)).rgb);
          // (B271 ①: a canal's water is not clear: what it mirrors comes back a little green and dimmer, as in the photos.)
          outgoingLight = mix(outgoingLight, mirrored * mix(vec3(0.92), vec3(0.8, 0.9, 0.84), uFxWater), fresnel);
        }
        // (B271 ③: under a clear sky only; the glint fades as clouds cover the sun, faster than the sun's light does.)
        if (uFxGlint > 0.5) outgoingLight += waterGlint * ${(WATER_KNOB.glint * 2.5).toFixed(3)} * (1.0 - uCloud) * (1.0 - uCloud) * (0.4 + 0.6 * fresnel);
        // The rings catch a little of the sky.
        outgoingLight += vec3(0.06) * min(1.0, length(drops));
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `water-${glintOn ? 'glint' : 'plain'}`;
  material.userData.uniforms = uniforms;
  return material;
}

/** How far the reflection pass draws (m). */
const REFLECTION_FAR = 900;
/** The water's place among the solid things: after all of them (the others' renderOrder goes up to 3). */
const WATER_LAST = 10;

/**
 * Planar reflection of the canals: each frame the scene is drawn from the
 * camera mirrored in the water plane into a half-resolution target, with an
 * oblique near plane at the water line so nothing below it shows. The water
 * shader samples that image at its own screen position. Small, busy things
 * (traffic, people, parked cars, the street surface) are left out of it.
 */
export class WaterReflection {
  readonly target: THREE.WebGLRenderTarget;
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly uniforms: { uReflection: { value: THREE.Texture | null }; uReflMatrix: { value: THREE.Matrix4 }; uReflOn: { value: number }; uReflDrawn: { value: THREE.Vector2 } };
  private readonly v = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly rot = new THREE.Matrix4();
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private primed = false;
  /** How far the reflection reaches (m). */
  far = REFLECTION_FAR;
  /** Off on the low picture tier (quality.ts): the water shows the sky colour, no pass drawn. */
  enabled = true;
  private static readonly BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor(
    private readonly water: THREE.Mesh,
    /** Left out of the reflection pass. */
    readonly skip: THREE.Object3D[],
    public scale = 0.5,
  ) {
    this.target = this.makeTarget(0);
    this.uniforms = (water.material as THREE.Material).userData.uniforms;
    this.uniforms.uReflection.value = this.target.texture;
  }

  private makeTarget(samples: number): THREE.WebGLRenderTarget {
    // (With samples, ?sharepipes, a trial: a buffer of the picture pass's own make, grade.ts makeTarget, half-float
    // colour, depth with stencil, as many samples. Chrome on a Mac keeps one Metal pipeline for each program and
    // target format and only some 96 of them, ISSUES F26: into a buffer of another make every program in the mirror
    // image is a second pipeline, 46 at the spawn. Not the default: the spawn still uses 117 with it, and no gain
    // was measured.)
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, ...(samples > 0 ? { samples, stencilBuffer: true, resolveDepthBuffer: false } : {}) });
    target.texture.generateMipmaps = false;
    return target;
  }

  /** ?sharepipes: the picture pass's multisampling (main.ts applyQuality), the mirror image's buffer made the same way, so both draw with the same pipelines (ISSUES F26). */
  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    const { width, height } = this.target;
    this.target.dispose();
    const fresh = this.makeTarget(samples);
    fresh.setSize(width, height);
    (this as { target: THREE.WebGLRenderTarget }).target = fresh;
    this.uniforms.uReflection.value = fresh.texture;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width * this.scale)), Math.max(1, Math.round(height * this.scale)));
  }

  /**
   * Whether any of the water was on screen in the last few frames of the main view (ISSUES F26). Asked of the graphics
   * card: the water is drawn last of the solid things (WATER_LAST), so what the houses, the ground and the banks cover
   * of it fails the depth test, and a query round its draw says whether a single sample of it got through. Most
   * street views have water ahead (main.ts's look along the view) and none in sight, behind two rows of houses: 54 of
   * the 68 of 112 test views that drew the mirror image had not a pixel of water, and the whole town was drawn a
   * second time for it. The answer comes some four frames late, so water coming into view keeps the last mirror image
   * that long, as it does on the frames between two passes. True until the first answers are in, and whenever they
   * stop coming. `eye` is the main view's camera; call once a frame.
   */
  seen(renderer: THREE.WebGLRenderer, eye: THREE.Camera): boolean {
    if (!this.cullUnseen) return true;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!this.watching) {
      this.watching = true;
      const { water } = this, before = water.onBeforeRender, after = water.onAfterRender;
      water.renderOrder = WATER_LAST;
      water.onBeforeRender = (r, scene, camera, geometry, material, group) => {
        before.call(water, r, scene, camera, geometry, material, group);
        if (camera !== this.eye || this.query || !this.cullUnseen) return;
        this.query = gl.createQuery();
        if (!this.query) return;
        gl.beginQuery(gl.ANY_SAMPLES_PASSED, this.query);
        this.askedAt = this.frame;
      };
      water.onAfterRender = (r, scene, camera, geometry, material, group) => {
        after.call(water, r, scene, camera, geometry, material, group);
        if (!this.query) return;
        gl.endQuery(gl.ANY_SAMPLES_PASSED);
        this.queries.push(this.query);
        this.query = null;
      };
    }
    this.eye = eye;
    this.frame++;
    while (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.queries.shift()!;
      this.misses = gl.getQueryParameter(query, gl.QUERY_RESULT) ? 0 : this.misses + 1;
      gl.deleteQuery(query);
    }
    // (The answers are 4 frames behind as Chrome paces the frames, 8 to 13 with its frame limit off; never coming, drawn as before.)
    if (this.frame < 6 || this.queries.length > 60) return true;
    // (Out of sight: two answers running with nothing of it drawn, the answers coming some frames late and several
    // at once; or the water's plane not drawn at all, the view up at the sky.)
    return this.misses < 2 && this.frame - this.askedAt <= 3;
  }
  /** Off (?nowatercull): the mirror image drawn whether or not any water is on screen, as before. */
  cullUnseen = true;
  private watching = false;
  private eye: THREE.Camera | null = null;
  private query: WebGLQuery | null = null;
  private readonly queries: WebGLQuery[] = [];
  private frame = 0;
  private askedAt = 0;
  private misses = 0;

  /** As ColourGrade.setScale: drawn into that share of the buffer each way, nothing reallocated. */
  setScale(k: number): void {
    this.drawn = THREE.MathUtils.clamp(k, 0.3, 1);
  }

  private drawn = 1;

  /** `active`: false skips the pass (no water in view), saving a whole render of the scene. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, active = true): void {
    // The pass reuses the main pass's shadow map, which doesn't exist before the first frame.
    if (!this.primed) {
      this.primed = true;
      return;
    }
    if (!this.enabled) {
      this.uniforms.uReflOn.value = 0;
      return;
    }
    if (!active) return;
    const level = WATER_LEVEL;
    const normal = this.v.set(0, 1, 0);
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    if (this.camPos.y <= level) {
      this.uniforms.uReflOn.value = 0;
      return;
    }
    // Mirror the camera's position, view target and up vector in the plane y = level.
    const m = this.mirror;
    m.position.set(this.camPos.x, 2 * level - this.camPos.y, this.camPos.z);
    this.rot.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(this.camPos);
    this.look.y = 2 * level - this.look.y;
    m.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(normal);
    m.lookAt(this.look);
    // Same field of view as the camera, so the image lines up on screen; nearer far plane,
    // as distant reflections hardly show in narrow canals.
    m.fov = camera.fov;
    m.aspect = camera.aspect;
    m.near = camera.near;
    m.far = Math.min(camera.far, this.far);
    m.updateMatrixWorld();
    m.updateProjectionMatrix();
    this.uniforms.uReflMatrix.value.copy(WaterReflection.BIAS).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // Oblique near plane at the water line (Lengyel), as three's Reflector does.
    this.plane.setFromNormalAndCoplanarPoint(normal, this.look.set(0, level, 0)).applyMatrix4(m.matrixWorldInverse);
    const clip = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = m.projectionMatrix.elements;
    this.q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(this.q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1 - 0.003;
    e[14] = clip.w;

    const shown = this.skip.map((o) => o.visible);
    for (const o of this.skip) o.visible = false;
    this.water.visible = false;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const before = renderer.getRenderTarget();
    const t = this.target, w = Math.max(1, Math.round(t.width * this.drawn)), h = Math.max(1, Math.round(t.height * this.drawn));
    t.viewport.set(0, 0, w, h);
    t.scissor.set(0, 0, w, h);
    t.scissorTest = this.drawn < 1;
    this.uniforms.uReflDrawn.value.set(w / t.width, h / t.height);
    renderer.setRenderTarget(t);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = shadows;
    this.water.visible = true;
    this.skip.forEach((o, i) => (o.visible = shown[i]));
    this.uniforms.uReflOn.value = 1;
  }
}

/** The water: a stencil mask that cuts the canals out of the ground, and the water surface below. */
export function buildCanals(world: WorldData, terrain?: Terrain): THREE.Group {
  const group = new THREE.Group();
  group.name = 'canals';

  // Stencil mask of the water areas at street level; the ground skips these pixels.
  const mask = new MeshBuilder();
  const white = new THREE.Color(1, 1, 1);
  for (const w of world.water.polys) addFlatPolygon(mask, w.p, w.hl, 0, white);
  for (const l of world.water.lines) addRibbon(mask, l.p, l.w, 0, white);
  // 沧浪亭's rubble banks (B247 第二批): the ground's sheet cut a hand in behind the bank's line too, under the rubble's top
  // stones. Drawn nearer than it is (the ground layers pulled toward the camera), the sheet behind the rubble's face showed
  // through it along y 0, a thin cyan line along the bank and across the gate's landing.
  if (terrain) {
    const rubble = canglangRubbleAt(world), landing = canglangUnderLanding(world), UPV = new THREE.Vector3(0, 1, 0);
    // (Where two such runs meet at an angle, the wedge between their two strips too: each strip set back along its own
    // normal left it uncut, the sheet showing as a thin line down the corner; B247 第三批.)
    const ends = new Map<string, [number, number, number, number][]>();
    const end = (x: number, y: number, nx: number, ny: number) => { const k = `${Math.round(x * 50)},${Math.round(y * 50)}`; (ends.get(k) ?? ends.set(k, []).get(k)!).push([x, y, nx, ny]); };
    for (const r of terrain.banks) {
      const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
      if (!rubble(mx, my, r.ny) && !landing(mx, my, r.nx, r.ny)) continue;
      const d = CL_MASK_BACK;
      mask.quad(v3(r.ax, r.ay, 0), v3(r.bx, r.by, 0), v3(r.bx - r.nx * d, r.by - r.ny * d, 0), v3(r.ax - r.nx * d, r.ay - r.ny * d, 0), white, UPV);
      end(r.ax, r.ay, r.nx, r.ny);
      end(r.bx, r.by, r.nx, r.ny);
    }
    for (const list of ends.values()) for (let i = 0; i + 1 < list.length; i++) {
      const [x, y, n1x, n1y] = list[i], [, , n2x, n2y] = list[i + 1], d = CL_MASK_BACK;
      mask.tri(v3(x, y, 0), v3(x - n1x * d, y - n1y * d, 0), v3(x - n2x * d, y - n2y * d, 0), white, UPV);
    }
    for (const pad of canglangPads(world)) addFlatPolygon(mask, pad.ring, undefined, 0, white);
  }
  const maskGeometry = new THREE.BufferGeometry();
  maskGeometry.setAttribute('position', mask.build().getAttribute('position'));
  maskGeometry.computeBoundingSphere();
  const maskMesh = new THREE.Mesh(maskGeometry, new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: WATER_STENCIL,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  }));
  maskMesh.name = 'water-mask';
  // After the sky, before anything that tests the stencil.
  maskMesh.renderOrder = -0.5;
  group.add(maskMesh);

  // Underpass cuttings: the street is cut away over them too, and the water plane must not show there.
  if (terrain?.cuts.length) {
    const cut = new MeshBuilder();
    for (const v of terrain.cuts) addRibbon(cut, v.line.pts, 2 * (v.hw + CUT_WALL), 0, white);
    const cutGeometry = new THREE.BufferGeometry();
    cutGeometry.setAttribute('position', cut.build().getAttribute('position'));
    cutGeometry.computeBoundingSphere();
    const cutMesh = new THREE.Mesh(cutGeometry, new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: WATER_STENCIL | CUT_STENCIL,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }));
    cutMesh.name = 'cut-mask';
    cutMesh.renderOrder = -0.4;
    group.add(cutMesh);
    // The same again at the water's level (ISSUES R51): seen from down in the cutting, below the street
    // (the camera follows in there since P46), the mask at street level is overhead and covers nothing
    // under it, so the water plane showed across the road. At its own level it covers the water's
    // every point over the cutting, whatever the eye. Only the cut bit: the street's hole stays as it was.
    const low = cutGeometry.clone().translate(0, WATER_LEVEL, 0);
    const lowMesh = new THREE.Mesh(low, new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: CUT_STENCIL,
      stencilWriteMask: CUT_STENCIL,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }));
    lowMesh.name = 'cut-mask-low';
    lowMesh.renderOrder = -0.39;
    group.add(lowMesh);
  }

  // One plane under the whole city: it only shows through the holes.
  const { minX, minY, maxX, maxY } = world.bounds;
  const margin = 400;
  const material = waterMaterial();
  material.stencilWrite = true;
  material.stencilRef = CUT_STENCIL;
  material.stencilFunc = THREE.NotEqualStencilFunc;
  material.stencilFuncMask = CUT_STENCIL;
  material.stencilWriteMask = 0;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX + margin, maxY - minY + margin), material);
  water.rotation.x = -Math.PI / 2;
  water.position.set((minX + maxX) / 2, WATER_LEVEL, -(minY + maxY) / 2);
  water.receiveShadow = true;
  water.name = 'water';
  water.onBeforeRender = () => (material.userData.uniforms.uTime.value = performance.now() / 1000);
  group.add(water);

  for (const child of group.children) {
    child.updateMatrix();
    child.matrixAutoUpdate = false;
  }
  return group;
}

const RAIL = { height: 0.72, post: 0.11, panelLow: 0.14, panelHigh: 0.56, panel: 0.05, inset: 0.24 };

/**
 * Low granite railing (石栏杆) along a stretch of bank: square posts with a
 * slab panel between them, set back on the coping. `post0`/`post1` say
 * whether a post stands at each end (consecutive stretches share one).
 */
function addRailing(b: MeshBuilder, r: BankRun, post0: boolean, post1: boolean, seed: number): void {
  const ox = -r.nx * RAIL.inset, oy = -r.ny * RAIL.inset;
  const ax = r.ax + ox, ay = r.ay + oy, bx = r.bx + ox, by = r.by + oy;
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 0.05) return;
  const tx = (bx - ax) / len, ty = (by - ay) / len;
  const base = BANK_TOP - 0.06;
  const p = RAIL.post, nx = -ty, ny = tx;
  // Posts: four sides and a top.
  const post = (x: number, y: number) => {
    const P = (a: number, l: number, z: number) => v3(x + tx * a + nx * l, y + ty * a + ny * l, z);
    const z0 = base, z1 = base + RAIL.height;
    const uv = stone(0, (2 * p) / STONE_BAY, z0, z1, seed);
    b.quad(P(-p, -p, z0), P(p, -p, z0), P(p, -p, z1), P(-p, -p, z1), TINT.coping, v3(-nx, -ny), uv);
    b.quad(P(p, -p, z0), P(p, p, z0), P(p, p, z1), P(p, -p, z1), TINT.coping, v3(tx, ty), uv);
    b.quad(P(p, p, z0), P(-p, p, z0), P(-p, p, z1), P(p, p, z1), TINT.coping, v3(nx, ny), uv);
    b.quad(P(-p, p, z0), P(-p, -p, z0), P(-p, -p, z1), P(-p, p, z1), TINT.coping, v3(-tx, -ty), uv);
    b.quad(P(-p, -p, z1), P(p, -p, z1), P(p, p, z1), P(-p, p, z1), TINT.coping, UP);
  };
  if (post0) post(ax, ay);
  if (post1) post(bx, by);
  // The slab panel between the posts: both faces and its top.
  const a0 = post0 ? p : 0, a1 = len - (post1 ? p : 0);
  if (a1 - a0 < 0.05) return;
  const w = RAIL.panel, z0 = base + RAIL.panelLow, z1 = base + RAIL.panelHigh;
  const Q = (a: number, l: number, z: number) => v3(ax + tx * a + nx * l, ay + ty * a + ny * l, z);
  const uv = stone(a0 / STONE_BAY, a1 / STONE_BAY, z0, z1, seed + 1);
  b.quad(Q(a0, -w, z0), Q(a1, -w, z0), Q(a1, -w, z1), Q(a0, -w, z1), TINT.parapet, v3(-nx, -ny), uv);
  b.quad(Q(a0, w, z0), Q(a1, w, z0), Q(a1, w, z1), Q(a0, w, z1), TINT.parapet, v3(nx, ny), uv);
  b.quad(Q(a0, -w, z1), Q(a1, -w, z1), Q(a1, w, z1), Q(a0, w, z1), TINT.coping, UP);
}

/**
 * 沧浪亭街's rail along the water east of the gallery's middle (rail_2019_h160_p-10, ISSUES B247): square granite posts
 * about 1.8 m apart, a top rail and a lower one between them, open, set back on the coping as the town's railing.
 */
const CL_POSTS = { height: 0.78, post: 0.09, bay: 1.8, top: 0.66, low: 0.3, bar: 0.05, inset: 0.24 };
function addClPosts(b: MeshBuilder, r: BankRun, post0: boolean, seed: number): void {
  const ox = -r.nx * CL_POSTS.inset, oy = -r.ny * CL_POSTS.inset;
  const ax = r.ax + ox, ay = r.ay + oy, bx = r.bx + ox, by = r.by + oy, len = Math.hypot(bx - ax, by - ay);
  if (len < 0.05) return;
  const tx = (bx - ax) / len, ty = (by - ay) / len, base = BANK_TOP - 0.06, P = CL_POSTS;
  const n = Math.max(1, Math.round(len / P.bay));
  for (let k = post0 ? 0 : 1; k <= n; k++) {
    const t = (len * k) / n;
    addBox(b, ax + tx * t, ay + ty * t, tx, ty, P.post, P.post, base, base + P.height, TINT.coping, seed + k);
  }
  for (const z of [P.top, P.low]) addBox(b, (ax + bx) / 2, (ay + by) / 2, tx, ty, len / 2, P.bar * 0.8, base + z - P.bar, base + z + P.bar, TINT.parapet, seed + 7);
}

/** 平江路's stone benches along the water (B129): seat height and depth, slab thickness, legs, gap between benches. */
const BENCH = { top: 0.46, depth: 0.42, slab: 0.17, legDepth: 0.34, gap: 0.03, inset: 0.32, block: 0.3 };
/** The seat top of 平江路's benches (map height). */
export const PJ_BENCH_TOP = BANK_TOP - 0.06 + BENCH.top;
/** Where 平江路's benches stand (middle, facing the water), for the people sitting on them (guanqianSitters.ts, B237). */
export const pjBenchSpots: { x: number; y: number; face: number; len: number }[] = [];
/**
 * 平江路's riverside stone, old granite gone grey (ISSUES B234, 一级清单第 4、7 项; pj_pano_南段_2017a, pj_commons_18 _19
 * _21 _29): the low slab rail along the water and the lanes' slab bridges, not the town's near-white parapets.
 */
/** 平江路's bench seats and canal-mouth slabs drawn as one plain slab each (B274); `?rpjslab=0` in the embankment's ashlar as before. */
const PJ_SLAB_PLAIN = typeof location === 'undefined' || new URLSearchParams(location.search).get('rpjslab') !== '0';
/**
 * The plain slab's surface (B274; B275): the fine-grained granite of the atlas (Facade.Granite, no joints) laid at its
 * own scale, u along in the granite's bay and v in metres. B274's first take stretched a 19 cm patch from inside one
 * ashlar block over a 3 m seat, about ten times along: the grain ran in streaks and read as an old wooden bench, and
 * each seed's patch came in a different tone, so the seats went dark brown and pale beige by turns (评审 12-19).
 */
const GRANITE_BAY_C = FACADE_LAYOUT[Facade.Granite].bay;
const slabSurface = (seed: number, u0 = 0, u1 = 1, v0 = 0, v1 = 1): Surface =>
  ({ kind: Facade.Granite, seed, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
/**
 * The granite texture is paler than the ashlar's blocks (about 0.87 against 0.72 on average): its faces' tint taken
 * down by that much, so a plain slab is the same grey as the blocks under it (`?rslabtone`).
 */
const SLAB_TONE = Number(typeof location === 'undefined' ? NaN : new URLSearchParams(location.search).get('rslabtone') ?? NaN) || 0.83;
const slabTint = (c: THREE.Color) => c.clone().multiplyScalar(SLAB_TONE);
const PJ_STONE = { slab: new THREE.Color('#a9a8a1'), leg: new THREE.Color('#9a9992'), wall: new THREE.Color('#a4a39c'), parapet: new THREE.Color('#adaca5'), damp: new THREE.Color('#7f8476') };


/**
 * A long stone bench (石条凳) along a stretch of bank, where the street runs right along the water (平江路, 全景
 * 2015-07 新桥, 2017-05 干将路口): a granite slab seat on two square legs, set back on the coping, a little gap
 * before the next one. People sit on them; they keep anyone from walking off the edge, as the railings do.
 */
function addBench(b: MeshBuilder, r: BankRun, seed: number): void {
  const ox = -r.nx * BENCH.inset, oy = -r.ny * BENCH.inset;
  const ax = r.ax + ox, ay = r.ay + oy, bx = r.bx + ox, by = r.by + oy;
  const len = Math.hypot(bx - ax, by - ay);
  if (len < BENCH.gap + 0.6) return;
  const tx = (bx - ax) / len, ty = (by - ay) / len, nx = -ty, ny = tx;
  const base = BANK_TOP - 0.06;
  const box = (a0: number, a1: number, w: number, z0: number, z1: number, s: number, seat = false) => {
    const P = (a: number, l: number, z: number) => v3(ax + tx * a + nx * l, ay + ty * a + ny * l, z);
    const uv = stone(a0 / STONE_BAY, a1 / STONE_BAY, z0, z1, s);
    let c = s % 2 ? PJ_STONE.leg : PJ_STONE.slab;
    // (B274: the seat is one slab of granite, as pj_commons_12 has it: its long faces and top drawn plain, not in the
    // embankment's ashlar, whose joints every 0.3–0.6 m and courses cut a 3 m slab into a stack of bricks. The legs keep
    // the ashlar. ?rpjslab=0 as before.)
    const slab = PJ_SLAB_PLAIN && seat;
    // (Drawn in the atlas's jointless granite, slabSurface: the stone's grain and the rain's wetting without joints. A
    // first try drew the faces with no surface at all, which stayed dry in the rain.)
    // (B275: the fine granite at its own scale, one seed for the whole bench so its faces agree.)
    const g0 = a0 / GRANITE_BAY_C, g1 = a1 / GRANITE_BAY_C, one = slab ? slabSurface(seed, g0, g1, z0, z1) : uv;
    if (slab) c = slabTint(c);
    b.quad(P(a0, -w, z0), P(a1, -w, z0), P(a1, -w, z1), P(a0, -w, z1), c, v3(-nx, -ny), one);
    b.quad(P(a1, w, z0), P(a0, w, z0), P(a0, w, z1), P(a1, w, z1), c, v3(nx, ny), one);
    const end = slab ? slabSurface(seed, 0, (2 * w) / GRANITE_BAY_C, z0, z1) : uv, endC = slab ? c : PJ_STONE.leg;
    b.quad(P(a1, -w, z0), P(a1, w, z0), P(a1, w, z1), P(a1, -w, z1), endC, v3(tx, ty), end);
    b.quad(P(a0, w, z0), P(a0, -w, z0), P(a0, -w, z1), P(a0, w, z1), endC, v3(-tx, -ty), end);
    b.quad(P(a0, -w, z1), P(a1, -w, z1), P(a1, w, z1), P(a0, w, z1), c, UP, slab ? slabSurface(seed, g0, g1, 0, w * 2) : stone(a0 / STONE_BAY, a1 / STONE_BAY, 0, w * 2, s + 1));
  };
  const a0 = BENCH.gap / 2, a1 = len - BENCH.gap / 2;
  box(a0, a1, BENCH.depth / 2, base + BENCH.top - BENCH.slab, base + BENCH.top, seed * 2, true);
  // The slab laid on short square stone blocks, open between them, the water seen under it (pj_pano_南段_2017a 新桥北_混堂巷,
  // pj_commons_12 _29, pj_pano_新桥_大新桥巷 169°; 判官 12-07 第 4 项, B240: B235's solid dwarf wall read as a wall of
  // blocks). A block at each end (the next bench's against it reads as one) and one between on a long piece.
  const blocks = [a0 + BENCH.block / 2, a1 - BENCH.block / 2];
  if (a1 - a0 > 2.0) blocks.push((a0 + a1) / 2);
  for (const [k, m] of blocks.entries()) box(m - BENCH.block / 2, m + BENCH.block / 2, BENCH.legDepth / 2, base, base + BENCH.top - BENCH.slab, seed * 2 + 1 + 2 * k);
}

/**
 * 平江路's side-canal mouths (支河口, 一级清单第 8 项; pj_pano_新桥_大新桥巷, B239): along the narrow canal's banks the low
 * parapet of the street's slab bridge over it (addPjParapets), a granite slab on short blocks, open between them; it
 * reads as the bridge's, the water seen under it. As high as that parapet over the street (0.45 m).
 */
const PJ_WING = { inset: 0.18, half: 0.11, top: 0.45, slab: 0.2, block: 0.13, bay: 1.25 };
function addPjWing(b: MeshBuilder, r: BankRun, seed: number): void {
  const ax = r.ax - r.nx * PJ_WING.inset, ay = r.ay - r.ny * PJ_WING.inset, bx = r.bx - r.nx * PJ_WING.inset, by = r.by - r.ny * PJ_WING.inset;
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 0.12) return;
  const tx = (bx - ax) / len, ty = (by - ay) / len, base = BANK_TOP - 0.06;
  addBox(b, (ax + bx) / 2, (ay + by) / 2, tx, ty, len / 2, PJ_WING.half, base + PJ_WING.top - PJ_WING.slab, base + PJ_WING.top, PJ_STONE.parapet, seed, PJ_SLAB_PLAIN);
  const n = Math.max(1, Math.round(len / PJ_WING.bay));
  for (let i = 0; i <= n; i++) {
    const a = Math.min(Math.max((len * i) / n, PJ_WING.block / 2), len - PJ_WING.block / 2);
    addBox(b, ax + tx * a, ay + ty * a, tx, ty, PJ_WING.block / 2, PJ_WING.half - 0.02, base, base + PJ_WING.top - PJ_WING.slab, PJ_STONE.parapet, seed + 3 + i);
  }
}

/** 平江路's bank furniture as planned (B241): what stands on a stretch of the bank's line, and the bank's normal (to the water). */
type PjKind = 'bench' | 'wing' | 'post';
interface PjItem { kind: PjKind; ax: number; ay: number; bx: number; by: number; nx: number; ny: number; seed: number }
const pjItem = (kind: PjKind, r: BankRun, seed: number): PjItem => ({ kind, ax: r.ax, ay: r.ay, bx: r.bx, by: r.by, nx: r.nx, ny: r.ny, seed });
/** How far back from the bank's line toward the land a bench's and a low parapet's footprint runs (m, near and far side). */
const pjDepth = (k: PjKind): [number, number] => (k === 'bench' ? [BENCH.inset - BENCH.depth / 2, BENCH.inset + BENCH.depth / 2] : [PJ_WING.inset - PJ_WING.half, PJ_WING.inset + PJ_WING.half]);
/** A corner post (B241): its half size (m), and how high it stands, a bench's seat or a parapet's top. */
interface PjPost extends PjItem { h: number; top: number }
/** The shortest bench and parapet piece drawn (m): addBench draws nothing under BENCH.gap + 0.6, addPjWing under 0.12. */
const PJ_MIN: Record<PjKind, number> = { bench: BENCH.gap + 0.62, wing: 0.15, post: 0 };

/** How far two convex outlines run into each other (m): the least overlap over their edges' normals, ≤ 0 when apart. */
function pjOverlap(A: [number, number][], B: [number, number][]): number {
  let least = Infinity;
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length], l = Math.hypot(x1 - x0, y1 - y0);
    if (l < 1e-6) continue;
    const nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
    const pa = A.map(([x, y]) => x * nx + y * ny), pb = B.map(([x, y]) => x * nx + y * ny);
    least = Math.min(least, Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)));
  }
  return least;
}

/**
 * 平江路's benches and low parapets laid out (B241; 盲看 b240): a row of benches along one line of bank, the bank's own
 * line broken by little jogs and offsets, is lined up on one chord (pj-ting: two benches 0.1–0.2 m apart sideways, the
 * light coping showing between them); a bench piece too short to draw goes into its neighbour, or becomes parapet (pj-ting:
 * a metre listed as benches and left open); where the bank turns toward the land the pieces either side stop where their
 * back edges meet, not running on round the corner into each other (pj-shade2 苏军桥's south corner, pj-sujun-boat).
 */
function layPj(items: PjItem[], solid: (x: number, y: number) => boolean, bridged: (x: number, y: number) => boolean, fixed: [number, number][][], arched: (x: number, y: number) => boolean = () => false): PjItem[] {
  const len = (p: PjItem) => Math.hypot(p.bx - p.ax, p.by - p.ay);
  const dir = (p: PjItem): [number, number] => { const l = len(p) || 1; return [(p.bx - p.ax) / l, (p.by - p.ay) / l]; };
  const foot = (p: PjItem): [number, number][] => {
    const [i0, i1] = p.kind === 'post' ? [0, len(p)] : pjDepth(p.kind);
    return [[p.ax - p.nx * i0, p.ay - p.ny * i0], [p.bx - p.nx * i0, p.by - p.ny * i0], [p.bx - p.nx * i1, p.by - p.ny * i1], [p.ax - p.nx * i1, p.ay - p.ny * i1]];
  };
  // Each piece's successor along the bank: the next one starting within 0.25 m of its end, on the same side of the water.
  const next = new Map<PjItem, PjItem>(), prev = new Map<PjItem, PjItem>();
  for (const a of items) {
    let best: PjItem | null = null, bd = 0.25;
    for (const b of items) {
      if (b === a || prev.has(b) || a.nx * b.nx + a.ny * b.ny < -0.3 || Math.abs(b.ax - a.bx) > bd || Math.abs(b.ay - a.by) > bd) continue;
      const d = Math.hypot(b.ax - a.bx, b.ay - a.by);
      if (d < bd) { bd = d; best = b; }
    }
    if (best) { next.set(a, best); prev.set(best, a); }
  }
  const chains: PjItem[][] = [], seen = new Set<PjItem>(), posts: PjPost[] = [], fills: PjItem[] = [];
  const walk = (s: PjItem) => { const c: PjItem[] = []; for (let p: PjItem | undefined = s; p && !seen.has(p); p = next.get(p)) { seen.add(p); c.push(p); } chains.push(c); };
  for (const s of items) if (!prev.has(s)) walk(s);
  for (const s of items) if (!seen.has(s)) walk(s);
  // Benches i..j straight enough to share one chord: each piece within 14° of it, every end within 0.1 m of it.
  const straight = (c: PjItem[], i: number, j: number) => {
    const ax = c[i].ax, ay = c[i].ay, L = Math.hypot(c[j].bx - ax, c[j].by - ay);
    if (L < 0.1) return false;
    const ux = (c[j].bx - ax) / L, uy = (c[j].by - ay) / L;
    for (let k = i; k <= j; k++) {
      const [dx, dy] = dir(c[k]);
      if (dx * ux + dy * uy < 0.97) return false;
      for (const [x, y] of [[c[k].ax, c[k].ay], [c[k].bx, c[k].by]]) if (Math.abs(-(x - ax) * uy + (y - ay) * ux) > 0.1) return false;
    }
    return true;
  };
  // A piece's end drawn back off a house standing on the bank (b240 (453,488), (394,695)) and till its footprint is
  // PJ_DECK_MARGIN clear of any deck's line all round (the deck is drawn some 0.25 m out past it, the slab's side and
  // parapet: 积庆桥头's parapet 0.1 m off that side, under the slab's edge, b240 pj-jqhead). Returns how far it went.
  const drawBack = (p: PjItem, atEnd: boolean): number => {
    const [dx, dy] = dir(p), [i0, i1] = pjDepth(p.kind), M = PJ_DECK_MARGIN, s = atEnd ? 1 : -1;
    const stuck = (x: number, y: number) => {
      for (let d = i0 - M; d <= i1 + M + 1e-6; d += 0.1) {
        if (d >= i0 - 1e-6 && d <= i1 + 1e-6 && solid(x - p.nx * d, y - p.ny * d)) return true;
        // (A bench also off an arch bridge's face by PJ_ARCH_CLEAR: it ran on up to the arch's side, a sitter under its
        // ring, 盲看 b241 pj-sujun-boat, pj-panjia, B242; the low parapet freed below still reaches the deck's margin.)
        for (let a = 0; a <= M + 1e-6; a += 0.15) {
          const qx = x + dx * a * s - p.nx * d, qy = y + dy * a * s - p.ny * d;
          if (bridged(qx, qy) || (p.kind === 'bench' && arched(qx, qy))) return true;
        }
      }
      return false;
    };
    let moved = 0;
    while (len(p) > 0.05 && (atEnd ? stuck(p.bx, p.by) : stuck(p.ax, p.ay))) {
      Object.assign(p, atEnd ? { bx: p.bx - dx * 0.05, by: p.by - dy * 0.05 } : { ax: p.ax + dx * 0.05, ay: p.ay + dy * 0.05 });
      moved += 0.05;
    }
    return moved;
  };
  for (const c of chains) {
    // Pieces end to end close up (pj-ting: the parapet filling an open stretch stopped 0.19 m short of the bench, a gap in
    // the wall's top): two of a kind meet halfway, a parapet runs on to the bench.
    for (let k = 0; k + 1 < c.length; k++) {
      const a = c[k], b = c[k + 1];
      if (Math.hypot(b.ax - a.bx, b.ay - a.by) < 0.005) continue;
      if (a.kind === b.kind) { const mx = (a.bx + b.ax) / 2, my = (a.by + b.ay) / 2; Object.assign(a, { bx: mx, by: my }); Object.assign(b, { ax: mx, ay: my }); }
      else if (a.kind === 'wing') Object.assign(a, { bx: b.ax, by: b.ay });
      else Object.assign(b, { ax: a.bx, ay: a.by });
    }
    for (let i = 0; i < c.length;) {
      let j = i;
      // (Parapet pieces too: a bank wiggling in 0.1–0.2 m steps left stubs too short to draw between the corners' cuts.)
      if (c[i].kind !== 'post') while (j + 1 < c.length && c[j + 1].kind === c[i].kind && straight(c, i, j + 1)) j++;
      if (j > i) {
        const ax = c[i].ax, ay = c[i].ay, L = Math.hypot(c[j].bx - ax, c[j].by - ay), ux = (c[j].bx - ax) / L, uy = (c[j].by - ay) / L;
        const s = -uy * c[i].nx + ux * c[i].ny > 0 ? 1 : -1;
        const on = (x: number, y: number): [number, number] => { const t = (x - ax) * ux + (y - ay) * uy; return [ax + ux * t, ay + uy * t]; };
        const joints = [on(ax, ay)];
        for (let k = i + 1; k <= j; k++) joints.push(on((c[k - 1].bx + c[k].ax) / 2, (c[k - 1].by + c[k].ay) / 2));
        joints.push(on(c[j].bx, c[j].by));
        for (let k = i; k <= j; k++) Object.assign(c[k], { ax: joints[k - i][0], ay: joints[k - i][1], bx: joints[k - i + 1][0], by: joints[k - i + 1][1], nx: -uy * s, ny: ux * s });
      }
      i = j + 1;
    }
    // A piece too short to draw: into the one of its kind it lines up with, or else a bench becomes a piece of parapet.
    for (let k = 0; k < c.length; k++) {
      const p = c[k];
      // (A parapet stub under 0.8 m on the line of a bench goes into the bench, not a low step at its end: pj-sujun-boat's
      // far bank, b241; where the bench can't stand, drawing its ends back below hands the stretch back to a parapet.)
      const roomy = () => { const [b0, b1] = pjDepth('bench'); for (let t = 0; t <= 1.001; t += 0.25) for (const d of [b0, (b0 + b1) / 2, b1 + 0.02]) if (solid(p.ax + (p.bx - p.ax) * t - p.nx * d, p.ay + (p.by - p.ay) * t - p.ny * d)) return false; return true; };
      const stub = p.kind === 'wing' && len(p) < 0.8 && roomy();
      if (p.kind === 'post' || (!stub && len(p) >= PJ_MIN[p.kind] + (p.kind === 'wing' ? 0.25 : 0))) continue;
      const [dx, dy] = dir(p);
      const fits = (q: PjItem | undefined, at: [number, number]) => (q?.kind === p.kind || (stub && q?.kind === 'bench')) && Math.hypot(at[0], at[1]) < 0.05 && dir(q!)[0] * dx + dir(q!)[1] * dy > 0.97;
      if (fits(c[k - 1], [c[k - 1]?.bx - p.ax, c[k - 1]?.by - p.ay])) { Object.assign(c[k - 1], { bx: p.bx, by: p.by }); c.splice(k--, 1); }
      else if (fits(c[k + 1], [c[k + 1]?.ax - p.bx, c[k + 1]?.ay - p.by])) { Object.assign(c[k + 1], { ax: p.ax, ay: p.ay }); c.splice(k--, 1); }
      else if (p.kind === 'bench') p.kind = 'wing';
    }
    // Corners turning toward the land: both pieces stop where their back edges meet (depth × tan of half the turn).
    // Where that leaves the corner open more than a step, a square stone post stands in it, as high as the bench's seat
    // or the parapet, clear of both, by the water (the corner's stone, as the benches' end blocks).
    for (let k = 0; k + 1 < c.length; k++) {
      const a = c[k], b = c[k + 1], [ax, ay] = dir(a), [bx, by] = dir(b);
      const cos = Math.max(-1, Math.min(1, ax * bx + ay * by));
      if (cos > 0.9995 || bx * -a.nx + by * -a.ny <= 0) continue;
      // (By the shallower piece's depth: a parapet's back meets a bench's side before the bench's back would; the last
      // pass below draws the shorter off what still overlaps, by the centimetre.)
      const half = Math.acos(cos) / 2, D = Math.min(pjDepth(a.kind)[1], pjDepth(b.kind)[1]);
      const t = D * Math.tan(half) + 0.01;
      const vx = (a.bx + b.ax) / 2, vy = (a.by + b.ay) / 2;
      const ta = Math.min(t, len(a)), tb = Math.min(t, len(b));
      Object.assign(a, { bx: a.bx - ax * ta, by: a.by - ay * ta });
      Object.assign(b, { ax: b.ax + bx * tb, ay: b.ay + by * tb });
      if (ta + tb < 0.3) continue;
      const benchy = a.kind === 'bench' || b.kind === 'bench', ux = bx - ax, uy = by - ay, ul = Math.hypot(ux, uy) || 1;
      for (let h = benchy ? 0.2 : 0.15; h >= 0.06; h -= 0.02) {
        const out = (h + 0.05) / Math.cos(half), cx = vx + (ux / ul) * out, cy = vy + (uy / ul) * out;
        const post: PjPost = { kind: 'post', ax: cx - ax * h + a.nx * h, ay: cy - ay * h + a.ny * h, bx: cx + ax * h + a.nx * h, by: cy + ay * h + a.ny * h, nx: a.nx, ny: a.ny, seed: a.seed + 7, h, top: benchy ? BENCH.top : PJ_WING.top };
        if (pjOverlap(foot(post), foot(a)) <= 0 && pjOverlap(foot(post), foot(b)) <= 0) { posts.push(post); break; }
      }
    }
    // Ends drawn back off houses and decks; a bench's freed end gets the low parapet, which reaches nearer (换成栏).
    for (const p of c) {
      if (p.kind === 'post') continue;
      for (const atEnd of [false, true]) {
        const [x0, y0] = atEnd ? [p.bx, p.by] : [p.ax, p.ay];
        const moved = drawBack(p, atEnd);
        if (p.kind !== 'bench' || moved < 0.2 || len(p) < 0.05) continue;
        const [x1, y1] = atEnd ? [p.bx, p.by] : [p.ax, p.ay];
        const w: PjItem = atEnd ? { ...p, kind: 'wing', ax: x1, ay: y1, bx: x0, by: y0, seed: p.seed + 3 } : { ...p, kind: 'wing', ax: x0, ay: y0, bx: x1, by: y1, seed: p.seed + 3 };
        drawBack(w, atEnd);
        if (len(w) >= PJ_MIN.wing) fills.push(w);
      }
    }
  }
  const out: PjItem[] = [];
  for (const c of [...chains, fills]) for (const p of c) {
    if (p.kind === 'bench' && len(p) < PJ_MIN.bench) p.kind = 'wing';
    if (len(p) >= PJ_MIN.wing) out.push(p);
  }
  // Last, any two still running into each other (pieces not end to end, as at the jetty's point where the bank's line
  // breaks off), or one into the town's railing beside it: the shorter drawn back from the other till clear, or left out.
  const all: (PjItem | [number, number][])[] = [...out, ...posts, ...fixed];
  const shape = (p: PjItem | [number, number][]) => (Array.isArray(p) ? p : foot(p));
  for (let i = 0; i < out.length + posts.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i] as PjItem, b = all[j], B = shape(b);
    if (len(a) < 1e-3 || Math.abs(a.ax - B[0][0]) > 6 || Math.abs(a.ay - B[0][1]) > 6 || (!Array.isArray(b) && len(b) < 1e-3) || pjOverlap(foot(a), B) <= 0.01) continue;
    const p = Array.isArray(b) || b.kind === 'post' || (a.kind !== 'post' && len(a) < len(b)) ? a : b, q = p === a ? B : foot(a);
    const [dx, dy] = dir(p), qx = q.reduce((s, v) => s + v[0], 0) / 4, qy = q.reduce((s, v) => s + v[1], 0) / 4;
    const atEnd = Math.hypot(p.bx - qx, p.by - qy) < Math.hypot(p.ax - qx, p.ay - qy);
    while (p.kind !== 'post' && len(p) > PJ_MIN[p.kind] && pjOverlap(foot(p), q) > 0.01) Object.assign(p, atEnd ? { bx: p.bx - dx * 0.01, by: p.by - dy * 0.01 } : { ax: p.ax + dx * 0.01, ay: p.ay + dy * 0.01 });
    if (pjOverlap(foot(p), q) > 0.01 || len(p) < PJ_MIN[p.kind]) Object.assign(p, { bx: p.ax, by: p.ay });
  }
  return [...out, ...posts].filter((p) => len(p) >= 1e-3);
}

/**
 * Embankment walls, bank railings and bridges, written into the building chunks (they share the
 * facade material). `railed` says where a bank gets a railing (not round garden ponds); `benched`, where it gets
 * stone benches instead (平江路, B129).
 */
export function addCanalStone(
  terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder, railed: (x: number, y: number) => boolean = () => true,
  detailAt: (x: number, y: number) => MeshBuilder = chunkAt, benched: (x: number, y: number) => boolean = () => false,
  ladders: readonly BankLadder[] = [], roughBankAt?: (x: number, y: number) => boolean,
  snug: (x: number, y: number) => boolean = () => false,
  /** Where a bank by the street is left open nowhere (平江路's whole length, 干将河's banks at its south end too, B240). */
  edged: (x: number, y: number, nx: number, ny: number) => boolean = () => false,
  /** Houses standing on the bank: 平江路's benches and parapets are drawn back off them (B241). */
  solid: (x: number, y: number) => boolean = () => false,
  /** 沧浪亭街's own rail along the water (canglang.ts canglangRail, B247): its low slab rail or its posts and two rails. */
  clRail: (x: number, y: number, ny: number) => 'low' | 'posts' | null = () => null,
  /** 沧浪亭's rubble bank (canglang.ts canglangRubbleAt, B247 第二批): rubble from the water to the top, under a deck too. */
  bankKind: (x: number, y: number, nx: number, ny: number) => 'landing' | 'rubble' | null = () => null,
): BankRail[] {
  const rails: BankRail[] = [];
  // (The ladders in a grid, ISSUES F25: the first within reach of a piece, of those by it, not of every one in town.)
  const ladderGrid = new BoxGrid(16);
  for (const q of ladders) ladderGrid.add(q.x, q.y, q.x, q.y);
  const before = new Map<MeshBuilder, number>();
  const at = (x: number, y: number) => {
    const b = chunkAt(x, y);
    if (!before.has(b)) before.set(b, b.triangleCount);
    return b;
  };
  terrain.banks.forEach((r, i) => {
    // Short pieces, each in its own chunk, keep chunk bounds tight for culling.
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    const pieces = Math.max(1, Math.ceil(len / 20));
    const u0 = ((r.ax + r.ay) % 7) / STONE_BAY;
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces, t1 = (k + 1) / pieces;
      const piece = { ...r, ax: r.ax + (r.bx - r.ax) * t0, ay: r.ay + (r.by - r.ay) * t0, bx: r.ax + (r.bx - r.ax) * t1, by: r.ay + (r.by - r.ay) * t1 };
      const x = (piece.ax + piece.bx) * 0.5, y = (piece.ay + piece.by) * 0.5;
      // (Under 沧浪亭's gate landing nothing of the bank's: the landing's own rubble face runs from the water to its top
      // there, under the bridge's end too. The town's dressed wall drawn under it stood a few cm proud of that face, a pale
      // block wall east of the bridge's foot, judges b2 驳岸·墙面; B247 第三批.)
      const cl = bankKind(x, y, r.nx, r.ny);
      if (cl === 'landing') continue;
      if (cl === 'rubble') drawRubbleRun(at(x, y), piece, Math.min(0.2, Math.max(0.02, terrain.heightAt(x - r.nx * 0.45, y - r.ny * 0.45, 0))));
      else if (!piece.underDeck && roughBankAt?.(x, y)) addGardenBank(at(x, y), piece);
      else addBank(at(x, y), piece, i % 4093, u0 + (len * t0) / STONE_BAY);
    }
  });
  // Railings: every bank stretch out in the open, stopping short of the bridges (their parapets take over).
  let prev: BankRun | null = null, prevRailed = false, railCount = 0;
  // Cells (8 m) anywhere near a deck: only there is the exact test worth making.
  const deckCells = new Set<string>();
  for (const d of terrain.decks) {
    const pts = d.line.pts, r = d.hw + 4;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const L = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
      for (let t = 0; t <= L; t += 4) {
        const x = pts[i] + ((pts[i + 2] - pts[i]) * t) / (L || 1), y = pts[i + 1] + ((pts[i + 3] - pts[i + 1]) * t) / (L || 1);
        for (let cx = Math.floor((x - r) / 8); cx <= Math.floor((x + r) / 8); cx++) for (let cy = Math.floor((y - r) / 8); cy <= Math.floor((y + r) / 8); cy++) deckCells.add(`${cx},${cy}`);
      }
    }
  }
  const nearDeck = (x: number, y: number) => deckCells.has(`${Math.floor(x / 8)},${Math.floor(y / 8)}`)
    && (terrain.deckAt(x, y) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => terrain.deckAt(x + dx * 1.2, y + dy * 1.2)));
  const pieces: { r: BankRun; railed: boolean; wing?: boolean }[] = [];
  for (const r of terrain.banks) {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    // A post about every 2.5 m.
    const n = Math.max(1, Math.round(len / 2.5));
    const lay = (t0: number, t1: number) => {
      const piece = { ...r, ax: r.ax + (r.bx - r.ax) * t0, ay: r.ay + (r.by - r.ay) * t0, bx: r.ax + (r.bx - r.ax) * t1, by: r.ay + (r.by - r.ay) * t1 };
      const mx = (piece.ax + piece.bx) / 2 - r.nx * 0.5, my = (piece.ay + piece.by) / 2 - r.ny * 0.5;
      // (平江路: land a quarter metre in will do; the basin's jetty, under a metre across near its point, was left with
      // nothing along it, b240 pj-bay, B241.)
      const dry = !terrain.inWater(mx, my) || (benched(mx, my) && !terrain.inWater(mx + r.nx * 0.25, my + r.ny * 0.25));
      const base = !r.underDeck && !r.passable && railed(mx, my) && dry;
      const ok = base && !nearDeck(piece.ax, piece.ay) && !nearDeck(piece.bx, piece.by);
      if (base && !ok && snug(mx, my)) {
        // (平江路: the bench or railing runs on to within a step of the bridge's side, not stopping a piece short of it; a
        // metre or two of bank stood open at every bridge's foot, a drop to the water with only the coping: 盲看 b236 A2 A3,
        // B237; invariants.mjs 水边没栏没凳.)
        const L = Math.hypot(piece.bx - piece.ax, piece.by - piece.ay);
        // The longest stretch of the piece `gap` clear of any deck.
        const longest = (gap: number): [number, number] | null => {
          const clear: number[] = [];
          for (let u = 0; u <= L + 1e-6; u += 0.1) {
            const x = piece.ax + ((piece.bx - piece.ax) * u) / (L || 1), y = piece.ay + ((piece.by - piece.ay) * u) / (L || 1);
            const g = gap * Math.SQRT1_2;
            if (![[0, 0], [gap, 0], [-gap, 0], [0, gap], [0, -gap], [g, g], [g, -g], [-g, g], [-g, -g]].some(([dx, dy]) => terrain.deckAt(x + dx, y + dy))) clear.push(u);
          }
          let best: [number, number] | null = null;
          for (let i = 0, j = 0; i < clear.length; i = j + 1) {
            for (j = i; j + 1 < clear.length && clear[j + 1] - clear[j] < 0.15; j++);
            if (!best || clear[j] - clear[i] > best[1] - best[0]) best = [clear[i], clear[j]];
          }
          return best;
        };
        // (0.8 m clear of the deck for a bench, not 0.35: a bench hard by the deck's corner read as its bottom step run
        // out past the bridge's side onto the bank, 积庆桥 b238 pj-jiqing, B239. Between it and the deck, the bridge's
        // low slab parapet turned along the bank, up to a hand from the deck's side: B239 had left that metre open, a
        // drop to the water at 积庆桥's head, 盲看 b239 pj-jqhead, B240.)
        // (The parapet stops PJ_WING_CLEAR off the deck, not a hand: 0.1 m off a half-metre bridge's slab, whose side
        // comes down to 0.38 m, its top at 0.57 read as running in under the deck, 积庆桥头 b240 pj-jqhead, B241.)
        const best = longest(PJ_DECK_CLEAR), near = longest(PJ_WING_CLEAR);
        const at = (u: number) => t0 + ((t1 - t0) * u) / (L || 1);
        const cut = (a: number, b: number, railed: boolean, wing = false) => {
          if (b - a < 1e-3) return;
          pieces.push({ r: { ...r, ax: r.ax + (r.bx - r.ax) * a, ay: r.ay + (r.by - r.ay) * a, bx: r.ax + (r.bx - r.ax) * b, by: r.ay + (r.by - r.ay) * b }, railed, wing });
        };
        if (best && best[1] - best[0] >= 0.5) {
          const a = at(best[0]), b = at(best[1]);
          const na = near && near[0] <= best[0] && best[0] - near[0] >= 0.25 ? at(near[0]) : a, nb = near && near[1] >= best[1] && near[1] - best[1] >= 0.25 ? at(near[1]) : b;
          cut(t0, na, false);
          cut(na, a, true, true);
          cut(a, b, true);
          cut(b, nb, true, true);
          cut(nb, t1, false);
          return;
        }
        if (near && near[1] - near[0] >= 0.25) {
          const a = at(near[0]), b = at(near[1]);
          cut(t0, a, false);
          cut(a, b, true, true);
          cut(b, t1, false);
          return;
        }
      }
      pieces.push({ r: piece, railed: ok });
    };
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, ax = r.ax + (r.bx - r.ax) * t0, ay = r.ay + (r.by - r.ay) * t0, bx = r.ax + (r.bx - r.ax) * t1, by = r.ay + (r.by - r.ay) * t1;
      // Open over a ladder anywhere along the piece, not only near its middle (a 3.6 m piece ran across one, 修A P63):
      // LADDER_GAP either side of the ladder, the rest of a long piece laid as before unless shorter than LADDER_STUB
      // (a stub's two posts stood side by side, like two railings, at the opening).
      const l = ladderGrid.within(Math.min(ax, bx) - LADDER_OPEN - 0.5, Math.min(ay, by) - LADDER_OPEN - 0.5, Math.max(ax, bx) + LADDER_OPEN + 0.5, Math.max(ay, by) + LADDER_OPEN + 0.5)
        .map((id) => ladders[id]).find((q) => segmentDistance(q.x, q.y, ax, ay, bx, by) < LADDER_OPEN);
      if (!l) { lay(t0, t1); continue; }
      const u = ((l.x - r.ax) * (r.bx - r.ax) + (l.y - r.ay) * (r.by - r.ay)) / (len * len), g = LADDER_GAP / len;
      const a = u - g - t0 > LADDER_STUB / len ? u - g : t0, b = t1 - u - g > LADDER_STUB / len ? u + g : t1;
      if (a > t0) lay(t0, a);
      pieces.push({ r: { ...r, ax: r.ax + (r.bx - r.ax) * a, ay: r.ay + (r.by - r.ay) * a, bx: r.ax + (r.bx - r.ax) * b, by: r.ay + (r.by - r.ay) * b }, railed: false });
      if (b < t1) lay(b, t1);
    }
  }
  // 平江路's benches (B236, 盲看 b235 pj-jiqing: big blocks scattered at 积庆桥's foot): none crosswise on a short jog of the
  // bank (a piece turned from both its neighbours). (B237: they run on up to the bridges' parapets again; B236 had kept
  // them 3.5 m off, and the bank stood open there, a drop to the water with nothing along it: 盲看 b236 A2.)
  const dirOf = (q: BankRun) => { const l = Math.hypot(q.bx - q.ax, q.by - q.ay) || 1; return [(q.bx - q.ax) / l, (q.by - q.ay) / l]; };
  const turned = (i: number) => {
    const [tx, ty] = dirOf(pieces[i].r);
    const n = [pieces[i - 1], pieces[i + 1]].filter((q, k) => q && (k === 0 ? Math.hypot(q.r.bx - pieces[i].r.ax, q.r.by - pieces[i].r.ay) : Math.hypot(q.r.ax - pieces[i].r.bx, q.r.ay - pieces[i].r.by)) < 0.1);
    return n.length > 0 && n.every((q) => { const [ux, uy] = dirOf(q.r); return ux * tx + uy * ty < 0.8; });
  };
  // 平江路's benches and low parapets are planned here and drawn last (layPj, B241): lined up, pieces too short to draw
  // taken into their neighbours, cut back at the corners, so that no two overlap and none is listed that isn't drawn.
  const plan: PjItem[] = [];
  pieces.forEach(({ r, railed: ok, wing }, i) => {
    // A post at the end of every stretch, and at the start of the first in a row.
    const joined = prev !== null && prevRailed && Math.hypot(prev.bx - r.ax, prev.by - r.ay) < 0.05;
    if (ok) {
      const mx = (r.ax + r.bx) / 2, my = (r.ay + r.by) / 2;
      // 沧浪亭街 (二级清单「沧浪亭」, ISSUES B247): west of the gallery's middle the low slab rail on short piers (平江路's,
      // laid with it by layPj: fulang_2019_h200_x105, west_2022-09_h200), east of it square stone posts with two rails
      // between them, open (rail_2019_h160_p-10).
      const cl = clRail(mx - r.nx * 0.5, my - r.ny * 0.5, r.ny);
      if (cl === 'low') plan.push(pjItem('wing', r, (i * 31) % 4093));
      else if (cl === 'posts') {
        addClPosts(detailAt(mx, my), r, !joined, (i * 31) % 4093);
        rails.push({ ax: r.ax, ay: r.ay, bx: r.bx, by: r.by, nx: r.nx, ny: r.ny, i0: CL_POSTS.inset - CL_POSTS.post, i1: CL_POSTS.inset + CL_POSTS.post });
      }
      else if (benched(mx - r.nx * 1.5, my - r.ny * 1.5)) {
        // A side canal's mouth (the far bank under 3.6 m off): the street's slab bridge's low parapet turned along it,
        // not benches facing each other over a ditch (支河口, 一级清单第 8 项, B239).
        const narrow = [2.0, 2.8, 3.6].some((d) => !terrain.inWater(mx + r.nx * d, my + r.ny * d));
        // (Nor on a strip of land under 2 m across between two waters, the basin's jetty: benches back to back on it
        // crowded each other and its point stood open, b240 pj-bay; a low parapet along each side, B241.)
        const thin = [0.8, 1.2, 1.6, 2.0].some((d) => terrain.inWater(mx - r.nx * d, my - r.ny * d));
        if (wing || thin || (narrow && !turned(i))) plan.push(pjItem('wing', r, (i * 31) % 4093));
        else if (!turned(i)) plan.push(pjItem('bench', r, (i * 31) % 4093));
      }
      else {
        // (By 平江路 drawn back off a house standing at its end: the railing ran into a house's wall, (413,862), B241.)
        let q = r;
        if (snug(mx, my)) {
          const L = Math.hypot(r.bx - r.ax, r.by - r.ay), tx = (r.bx - r.ax) / L, ty = (r.by - r.ay) / L;
          const inHouse = (x: number, y: number) => [RAIL.inset - RAIL.post, RAIL.inset, RAIL.inset + RAIL.post].some((d) => solid(x - r.nx * d, y - r.ny * d));
          let a = 0, b = L;
          while (b - a > 0.05 && inHouse(r.ax + tx * a, r.ay + ty * a)) a += 0.05;
          while (b - a > 0.05 && inHouse(r.ax + tx * b, r.ay + ty * b)) b -= 0.05;
          q = { ...r, ax: r.ax + tx * a, ay: r.ay + ty * a, bx: r.ax + tx * b, by: r.ay + ty * b };
        }
        if (Math.hypot(q.bx - q.ax, q.by - q.ay) > 0.1) {
          addRailing(detailAt(mx, my), q, !joined, true, (i * 31) % 4093);
          rails.push({ ax: q.ax, ay: q.ay, bx: q.bx, by: q.by, nx: r.nx, ny: r.ny, i0: RAIL.inset - RAIL.post, i1: RAIL.inset + RAIL.post });
        }
      }
      railCount++;
    }
    prev = r;
    prevRailed = ok;
  });
  // 平江路: what the pieces above still leave open along a bank by the street (a corner between two benches, the hand
  // between a bench's end and a bridge's side, a stub of bank too short for either) gets the bridges' low slab parapet,
  // so nowhere is the coping alone between the street and the water (盲看 b239 pj-jqhead, B240; invariants.mjs 水边没栏没凳).
  // (Only the open stretch itself, not a sample into the bench beside it: the parapet ran 0.1 m on into the bench's end,
  // b240 pj-sujun-boat, B241.)
  const segD = (x: number, y: number, q: { ax: number; ay: number; bx: number; by: number }) => segmentDistance(x, y, q.ax, q.ay, q.bx, q.by);
  // (Not up to a deck's side: the parapet stops PJ_WING_CLEAR off it, as at a bench's end, B241.)
  const deckNear = (x: number, y: number, r: number) => { const g = r * Math.SQRT1_2; return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [g, g], [g, -g], [-g, g], [-g, -g]].some(([dx, dy]) => terrain.deckAt(x + dx, y + dy)); };
  // The rails so far, then the plan's pieces as they are added, by their place in [...rails, ...plan].
  const pieceGrid = new BoxGrid(16);
  for (const q of rails) pieceGrid.add(q.ax, q.ay, q.bx, q.by);
  let planIn = 0;
  terrain.banks.forEach((r, i) => {
    if (r.underDeck || r.passable) return;
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    const mx = (r.ax + r.bx) / 2 - r.nx * 0.5, my = (r.ay + r.by) / 2 - r.ny * 0.5;
    if (len < 0.1 || ![[r.ax, r.ay], [mx + r.nx * 0.5, my + r.ny * 0.5], [r.bx, r.by]].some(([x, y]) => edged(x, y, r.nx, r.ny))) return;
    // (From a grid of the pieces, ISSUES F25: every rail and bench in town was measured against every bank, 1.4 s.)
    while (planIn < plan.length) { const q = plan[planIn++]; pieceGrid.add(q.ax, q.ay, q.bx, q.by); }
    const near = pieceGrid.near(mx, my, len + 1.5).map((id) => (id < rails.length ? rails[id] : plan[id - rails.length])).filter((q) => segD(mx, my, q) < len + 1);
    const n = Math.max(1, Math.ceil(len / 0.1));
    let a = -1;
    for (let k = 0; k <= n; k++) {
      const x = r.ax + ((r.bx - r.ax) * k) / n, y = r.ay + ((r.by - r.ay) * k) / n;
      const open = !near.some((q) => segD(x, y, q) < 0.1) && !deckNear(x, y, PJ_WING_CLEAR) && !terrain.inWater(x - r.nx * 0.25, y - r.ny * 0.25) && edged(x, y, r.nx, r.ny)
        && !ladders.some((l) => Math.hypot(l.x - x, l.y - y) < 1.2);
      if (open && a < 0) a = k;
      if ((!open || k === n) && a >= 0) {
        const b = open ? k : k - 1;
        let t0 = a / n, t1 = b / n;
        a = -1;
        if ((t1 - t0) * len < 0.15) continue;
        // On over the last 0.2 m to the piece that closed the sample beside it (the samples stop 0.1 m short of it and
        // 0.1 m apart: a hand's gap in the wall's top, pj-ting b240); layPj then butts it against that piece's end.
        const at = (t: number): [number, number] => [r.ax + (r.bx - r.ax) * t, r.ay + (r.by - r.ay) * t];
        const free = (t: number) => { const [x, y] = at(t); return !deckNear(x, y, PJ_WING_CLEAR) && !ladders.some((l) => Math.hypot(l.x - x, l.y - y) < 1.2) && near.some((q) => segD(x, y, q) < 0.1); };
        if (t0 > 0 && free(Math.max(0, t0 - 0.2 / len))) t0 = Math.max(0, t0 - 0.2 / len);
        if (t1 < 1 && free(Math.min(1, t1 + 0.2 / len))) t1 = Math.min(1, t1 + 0.2 / len);
        plan.push(pjItem('wing', { ...r, ax: r.ax + (r.bx - r.ax) * t0, ay: r.ay + (r.by - r.ay) * t0, bx: r.ax + (r.bx - r.ax) * t1, by: r.ay + (r.by - r.ay) * t1 }, (i * 37) % 4093));
      }
    }
  });
  // (Nor out over the water past a narrowing strip's other side: the jetty's point, b240 pj-bay.)
  // (Every railing among them, not only those by 平江路 itself: 干将河's at the south end, (539,−51).)
  const box = plan.reduce((b, p) => [Math.min(b[0], p.ax, p.bx) , Math.min(b[1], p.ay, p.by), Math.max(b[2], p.ax, p.bx), Math.max(b[3], p.ay, p.by)], [Infinity, Infinity, -Infinity, -Infinity]);
  const fixed = rails.filter((q) => q.nx != null && q.ax > box[0] - 2 && q.ax < box[2] + 2 && q.ay > box[1] - 2 && q.ay < box[3] + 2).map((q): [number, number][] => [
    [q.ax - q.nx! * q.i0!, q.ay - q.ny! * q.i0!], [q.bx - q.nx! * q.i0!, q.by - q.ny! * q.i0!], [q.bx - q.nx! * q.i1!, q.by - q.ny! * q.i1!], [q.ax - q.nx! * q.i1!, q.ay - q.ny! * q.i1!]]);
  for (const p of layPj(plan, (x, y) => solid(x, y) || terrain.inWater(x, y), (x, y) => terrain.deckAt(x, y), fixed, (x, y) => terrain.archNear(x, y, PJ_ARCH_PAD))) {
    const mx = (p.ax + p.bx) / 2, my = (p.ay + p.by) / 2, L = Math.hypot(p.bx - p.ax, p.by - p.ay);
    const [i0, i1] = pjDepth(p.kind), run = p as unknown as BankRun;
    if (p.kind === 'post') {
      const { h, top } = p as PjPost, base = BANK_TOP - 0.06;
      addBox(detailAt(mx, my), mx - p.nx * h, my - p.ny * h, (p.bx - p.ax) / L, (p.by - p.ay) / L, h, h, base, base + top, PJ_STONE.leg, p.seed);
      rails.push({ ax: p.ax, ay: p.ay, bx: p.bx, by: p.by, wing: true, nx: p.nx, ny: p.ny, i0: 0, i1: 2 * h });
    } else if (p.kind === 'bench') {
      addBench(detailAt(mx, my), run, p.seed);
      const e = BENCH.gap / 2 / L;
      rails.push({ ax: p.ax + (p.bx - p.ax) * e, ay: p.ay + (p.by - p.ay) * e, bx: p.bx - (p.bx - p.ax) * e, by: p.by - (p.by - p.ay) * e, bench: true, nx: p.nx, ny: p.ny, i0, i1 });
      // (Not on 干将河's banks at 平江路's south end: those benches stand on the planted bank's kerb, a sitter's legs
      // went into it, b237 pj-smouth.)
      if (L >= 1.2 && my > -48) pjBenchSpots.push({ x: mx - p.nx * BENCH.inset, y: my - p.ny * BENCH.inset, face: Math.atan2(p.ny, p.nx), len: L });
    } else {
      addPjWing(detailAt(mx, my), run, p.seed);
      rails.push({ ax: p.ax, ay: p.ay, bx: p.bx, by: p.by, wing: true, nx: p.nx, ny: p.ny, i0, i1 });
    }
  }
  terrain.decks.forEach((d, i) => addDeck(at, d, (i * 7919) % 4093));
  let triangles = 0;
  for (const [b, n] of before) triangles += b.triangleCount - n;
  const arched = terrain.decks.filter((d) => d.arched).length;
  console.info(`[canals] ${terrain.banks.length} bank runs, ${railCount} railing panels, ${arched} arch bridges, ${terrain.decks.length - arched} flat decks, ${triangles} triangles`);
  return rails;
}

/**
 * A bank railing's piece as laid (addCanalStone), for the checks: its ends as drawn, on the bank's line (B241: a bench
 * piece too short to draw, 0.4–0.5 m, was listed all the same, and the check took the metre it left open as closed,
 * pj-ting b240). `nx`, `ny` the bank's normal (to the water), `i0`–`i1` how far back from the line toward the land it
 * stands: its footprint, for invariants.mjs 凳栏相叠 and 伸进桥下.
 */
export interface BankRail {
  ax: number; ay: number; bx: number; by: number;
  /** 平江路's stone bench, standing where a railing would (B237). */ bench?: boolean;
  /** 平江路's low slab parapet (addPjWing, B239–B241). */ wing?: boolean;
  nx?: number; ny?: number; i0?: number; i1?: number;
}

/** How near a ladder (to any point of a railing piece along the bank) the railing opens over it (m; half the ladder and a hand). */
const LADDER_OPEN = 0.45;
/** Half the opening left in a railing over a ladder (m): the grab rails are 0.44 m apart. */
const LADDER_GAP = 0.6;
/** The shortest bit of railing left beside a ladder's opening (m); shorter, it goes into the opening. */
const LADDER_STUB = 1.2;

function segmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
}

/** Point-in-polygon on a flat [x, y, …] ring. */
function inRing(p: ArrayLike<number>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  }
  return inside;
}

/**
 * Everything on the canals' banks, laid out the one way the game and the checks share (main.ts, nodeWorld.ts): river
 * steps where houses stand on the bank (G11), ladders up the open banks (P42), then the embankment walls, railings
 * (opening over both, and where houses' walls go down into the water, R43), 平江路's benches (B129) and the bridges.
 * `stationRailed` says where the station's own quay keeps its railing (station.ts ownBanks).
 */
export function addBankWorks(
  world: WorldData, terrain: Terrain, chunkAt: (x: number, y: number) => MeshBuilder, detailAt: (x: number, y: number) => MeshBuilder,
  stationRailed?: (x: number, y: number) => boolean, roughBankAt?: (x: number, y: number) => boolean,
): { riverSteps: RiverStep[]; ladders: BankLadder[]; rails: BankRail[] } {
  // 沧浪亭 (二级清单「沧浪亭」, ISSUES B247): its pond's south bank in the garden rubble on a low uneven backing, not a
  // dressed wall (canglang.ts lays the stones); 沧浪亭街's own rail along the water.
  const clRubble = canglangRubbleAt(world);
  const clRail = canglangRail(world);
  // Railings line the canals, not the garden ponds.
  const gardens = world.green.filter((g) => g.k === 1 && g.n != null).map((g) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < g.p.length; i += 2) { minX = Math.min(minX, g.p[i]); maxX = Math.max(maxX, g.p[i]); minY = Math.min(minY, g.p[i + 1]); maxY = Math.max(maxY, g.p[i + 1]); }
    return { p: g.p, minX, minY, maxX, maxY };
  });
  const inGarden = (x: number, y: number) => gardens.some(({ p, minX, minY, maxX, maxY }) => x >= minX && x <= maxX && y >= minY && y <= maxY && inRing(p, x, y));
  // River steps where houses stand on the bank (ISSUES G11): houses looked up on an 8 m grid of their boxes.
  const houseGrid = new Map<string, ArrayLike<number>[]>();
  for (const h of world.buildings) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < h.p.length; i += 2) { minX = Math.min(minX, h.p[i]); maxX = Math.max(maxX, h.p[i]); minY = Math.min(minY, h.p[i + 1]); maxY = Math.max(maxY, h.p[i + 1]); }
    for (let cx = Math.floor(minX / 8); cx <= Math.floor(maxX / 8); cx++) for (let cy = Math.floor(minY / 8); cy <= Math.floor(maxY / 8); cy++) {
      const k = `${cx},${cy}`;
      if (!houseGrid.has(k)) houseGrid.set(k, []);
      houseGrid.get(k)!.push(h.p);
    }
  }
  const houseAt = (x: number, y: number) => (houseGrid.get(`${Math.floor(x / 8)},${Math.floor(y / 8)}`) ?? []).some((p) => inRing(p, x, y));
  const station = stationRailed ?? (() => true);
  // (苏州博物馆, ISSUES B202 盲判第二轮: its halls on the pond have no 河埠头 down into the water, _73.)
  const museumGrid = new Map<string, ArrayLike<number>[]>();
  for (const h of world.buildings) if (h.s === BuildingStyle.Museum) {
    for (let cx = -1; cx <= 1; cx++) for (let cy = -1; cy <= 1; cy++) {
      const kk = `${Math.floor(h.p[0] / 40) + cx},${Math.floor(h.p[1] / 40) + cy}`;
      if (!museumGrid.has(kk)) museumGrid.set(kk, []);
      museumGrid.get(kk)!.push(h.p);
    }
  }
  const museumAt = (x: number, y: number) => (museumGrid.get(`${Math.floor(x / 40)},${Math.floor(y / 40)}`) ?? []).some((p) => inRing(p, x, y));
  // (Nor on 沧浪亭's rubble bank, its gate's landing and the row of houses west of it: windows on the water, no steps down,
  // westend_2019_h170, gate_2022-01_h193_z40; B247 第二批.)
  const clGate = canglangPads(world)[0]?.ring, clNear = (x: number, y: number) => clRubble(x, y) || (!!clGate && Math.hypot(x - clGate[0], y - clGate[1]) < 14);
  const riverSteps = addRiverSteps(terrain, (x, y) => houseAt(x, y) && !inGarden(x, y) && !museumAt(x, y) && !clNear(x, y), chunkAt, (world.rowBoats ?? []).flatMap((b) => (b.landing ? [[...b.landing] as [number, number], [...PJ_BAY_STEPS] as [number, number]] : [])));
  // The bank railing opens over each flight of river steps, and where houses stand on the bank, their walls going
  // down into the water (ISSUES R43).
  // (These tests of a point against a list, asked a few hundred thousand times along the banks, from grids of the
  // lists: ISSUES F25. Each grid only picks who is measured; the sums are as they were.)
  const stepGrid = new BoxGrid(16);
  for (const p of riverSteps) stepGrid.add(p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r);
  const onSteps = (x: number, y: number) => stepGrid.near(x, y, 0.5).some((id) => { const p = riverSteps[id]; return Math.hypot(p.x - x, p.y - y) < p.r; });
  const walled = (x: number, y: number) => [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([dx, dy]) => houseAt(x + dx, y + dy));
  // Ladders up the open banks (ISSUES P42); the railing opens over them too (addCanalStone).
  const ladders = addBankLadders(terrain, (x, y) => houseAt(x, y) || inGarden(x, y) || !station(x, y), riverSteps, detailAt);
  // 平江路's banks have stone benches along the water, not railings (B129): its own bank (the paving runs on to the
  // water however far) and, where a railing would stand there at all, the far one.
  const pj = world.names.indexOf('平江路');
  const pjSegs: number[][] = [];
  // (Its whole length since B234, 一级清单第 4 项: north of 白塔东路 too, where the town's railing stood.)
  for (const r of world.roads) if (r.n === pj) for (let i = 0; i + 3 < r.p.length; i += 2) if (r.p[i + 1] > -55 && r.p[i + 1] < 900) pjSegs.push(r.p.slice(i, i + 4));
  // (B236: the far bank too, within 18 m, where a lane comes down to the water beside its slab bridge: since the bridges
  // were narrowed to 3.6 m the lane's end stood open, and the town's white post railing went up there, not 平江河's stone.)
  // (平江河's banks only, not 干将河's at 平江路's south end: B237 laid benches on the planted kerb by the bridge #918 over
  // its grass, a stack of slabs with green between, 盲看 b237 pj-smouth; the sitters were kept off them already. B239.)
  const segGrid = (segs: number[][]) => { const g = new BoxGrid(32); for (const q of segs) g.add(q[0], q[1], q[2], q[3]); return g; };
  const segsNear = (g: BoxGrid, segs: number[][], x: number, y: number, r: number) => g.near(x, y, r + 0.5).some((id) => { const q = segs[id]; return segmentDistance(x, y, q[0], q[1], q[2], q[3]) < r; });
  const pjSegGrid = segGrid(pjSegs);
  const nearPingjiang = (x: number, y: number) => y > PJ_RIVER_SOUTH && segsNear(pjSegGrid, pjSegs, x, y, 18);
  // (Nor a railing where a wall stands on the far bank across from it, the houses' backs on the water.)
  const pjWalls: number[][] = [];
  const sw = world.streetWalls ?? [];
  for (let i = 0; i + 4 < sw.length; i += 5) {
    const mx = (sw[i] + sw[i + 2]) / 2, my = (sw[i + 1] + sw[i + 3]) / 2;
    if (my > -55 && my < 900 && pjSegs.some(([ax, ay, bx, by]) => Math.hypot((ax + bx) / 2 - mx, (ay + by) / 2 - my) < 40)) pjWalls.push(sw.slice(i, i + 4));
  }
  const pjWallGrid = segGrid(pjWalls);
  const onWall = (x: number, y: number) => segsNear(pjWallGrid, pjWalls, x, y, 1.0);
  // (Within 25 m of 平江路 the bank's bench or railing runs on up to each bridge's side: B237, invariants.mjs 水边没栏没凳.)
  // (干将河's too, by the bridge #918: there the railing, not a bench, runs on to the bridge, B239.)
  // (Not 干将河's: there a grass strip's raised kerb runs along the water and is the edge; B239's railing up to the bridge
  // #918 stood a metre behind it, two barriers with the grass between, 盲看 b239 pj-smouth, B240.)
  const pjZone = (x: number, y: number) => y > PJ_RIVER_SOUTH && segsNear(pjSegGrid, pjSegs, x, y, 25);
  // Where a grass strip with its kerb lines the water near 平江路, no railing on the bank behind it (B240).
  // (Any of its corners near the street, not only its first: the long strips along 干将河 start well off; and the strip a
  // metre or so in from the bank's line counts, its kerb is then the edge with only the coping before it: b240 7 places
  // of railing and kerb side by side along 干将河, invariants.mjs 同侧并排两道栏.)
  const pjAll: number[][] = [];
  for (const r of world.roads) if (r.n === pj) for (let i = 0; i + 3 < r.p.length; i += 2) pjAll.push(r.p.slice(i, i + 4));
  const pjAllGrid = segGrid(pjAll);
  const pjNear = (x: number, y: number) => segsNear(pjAllGrid, pjAll, x, y, 25);
  const grass = world.green.filter((g) => g.k === 0 && g.p.some((v, i) => i % 2 === 0 && pjAll.some(([ax, ay]) => Math.abs(v - ax) < 40 && Math.abs(g.p[i + 1] - ay) < 40))).map((g) => g.p);
  const grassIn = (x: number, y: number) => grass.some((p) => inRing(p, x, y));
  const kerbed = (x: number, y: number) => y < PJ_RIVER_SOUTH && pjNear(x, y) && [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [0.85, 0.85], [-0.85, 0.85], [0.85, -0.85], [-0.85, -0.85]].some(([dx, dy]) => grass.some((p) => inRing(p, x + dx, y + dy)));
  const rails = addCanalStone(terrain, chunkAt, (x, y) => !inGarden(x, y) && !onSteps(x, y) && !walled(x, y) && !onWall(x, y) && station(x, y) && !kerbed(x, y), detailAt, nearPingjiang, ladders, roughBankAt, pjZone,
    // (What the pieces leave open by 平江路 is closed even beside a house standing a metre back from the water: the strip
    // between is walked, 积庆桥头 b239 pj-jqhead; only a wall right on the bank's line, the steps and a kerbed strip close it.)
    (x, y, nx, ny) => pjNear(x, y) && !inGarden(x, y) && !onSteps(x, y) && !onWall(x - nx * 0.5, y - ny * 0.5) && station(x, y) && !houseAt(x - nx * 0.5, y - ny * 0.5)
      && ![0.6, 1.0, 1.5].some((k) => grassIn(x - nx * k, y - ny * k)), houseAt, clRail, canglangBankKind(world));
  return { riverSteps, ladders, rails };
}

/** Where 平江河's banks end at its south mouth (map y): south of it, 干将河's (B239). */
const PJ_RIVER_SOUTH = -48;
/** How far 平江路's benches stop short of a bridge's deck (B239). */
const PJ_DECK_CLEAR = 0.8;
/** How far a bench's or parapet's footprint keeps off a deck's line all round (m, B241; invariants.mjs 伸进桥下 the same). */
const PJ_DECK_MARGIN = 0.45;
/**
 * How far a bench's footprint keeps off an arch bridge's face (m, B242; invariants.mjs 伸进桥下 the same): the face stands
 * 0.26 m out past the walkable half width (addDeck `thick`), and archNear is asked that far out, less the margin drawBack
 * already keeps.
 */
export const PJ_ARCH_CLEAR = 1.0;
const PJ_ARCH_PAD = 0.26 + PJ_ARCH_CLEAR - PJ_DECK_MARGIN;
/** How far the low slab parapet between a bench's end and a bridge stops short of its deck (B241). */
const PJ_WING_CLEAR = 0.5;
/**
 * 平江河's basin south of 白塔东路 (一级清单第 12 项; pj_commons_36, B239): a second flight of steps down to the boats on its
 * west bank, across the basin from the landing, the boats lying side by side round it (boats.ts mooredInBay).
 */
const PJ_BAY_STEPS: [number, number] = [405.2, 542.2];

/** River steps (河埠头): every this far along a bank that houses stand right on (m). */
const STEPS_EVERY = 45;
const STEP = { n: 5, along: 0.36, out: 1.2, landing: 1.4 };
const BACKED = 7;

/**
 * River steps (河埠头) where houses stand right on the bank, as down 平江河 and 中张家巷河 (art-style 河道和桥's
 * riverSteps; ISSUES G11): a flight of granite steps along the bank face from the coping to just above the water,
 * 1.2 m out from the wall, and a slab at its foot to wash things and step into a boat from. One every
 * STEPS_EVERY m along such banks, none under or beside a bridge. Returns the steps' footprints (centre, along-bank
 * unit vector, outward normal) for the moored boats to keep clear of.
 */
/**
 * A flight of river steps (河埠头, ISSUES G11): where it is and how far it reaches (m), and for anyone
 * in the water (ISSUES P41) the point off its landing to swim to and the way up from there, onto
 * the landing, up the flight and onto the bank (map x, y and height).
 */
export interface RiverStep {
  x: number;
  y: number;
  r: number;
  water: [number, number];
  climb: [number, number, number][];
}

export function addRiverSteps(
  terrain: Terrain, houseAt: (x: number, y: number) => boolean, chunkAt: (x: number, y: number) => MeshBuilder,
  /** Landings that must have a flight wherever houses are (平江河's tourist boats, B129): [x, y] on the bank each. */
  forced: [number, number][] = [],
): RiverStep[] {
  const placed: RiverStep[] = [];
  // Houses back on to the bank: one within BACKED m of it on the land side. (The squeezed map leaves most of them a
  // few metres off the water where they really stand on it, ISSUES G11; the steps still go down from that strip.)
  const backs = (x: number, y: number, r: BankRun) => [1, 2.5, 4, 5.5, BACKED].some((d) => houseAt(x - r.nx * d, y - r.ny * d));
  let run = STEPS_EVERY / 3, prevEnd: [number, number] | null = null;
  terrain.banks.forEach((r, i) => {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    if (len < 0.05) return;
    // A run that doesn't carry on from the last starts the count again.
    if (!prevEnd || Math.hypot(prevEnd[0] - r.ax, prevEnd[1] - r.ay) > 0.1) run = STEPS_EVERY / 3;
    prevEnd = [r.bx, r.by];
    const tx = (r.bx - r.ax) / len, ty = (r.by - r.ay) / len;
    for (let s = 0; s < len; s += 1) {
      const x = r.ax + tx * s, y = r.ay + ty * s;
      // A landing the boats need: here, whatever stands behind.
      const want = forced.findIndex(([fx, fy]) => Math.hypot(fx - x, fy - y) < 1.2);
      if (want >= 0 && !r.underDeck && !r.passable) {
        forced.splice(want, 1);
        flight(r, i, s, tx, ty);
        continue;
      }
      const backed = !r.underDeck && !r.passable && backs(x, y, r);
      // (Counted over the backed stretches only: the lanes and gaps between the houses don't start it again.)
      if (!backed) continue;
      run += 1;
      // The whole flight and its landing on this run, by houses, clear of bridges.
      const span = STEP.n * STEP.along + STEP.landing;
      // (The bank is kept in pieces of a couple of metres: the flight runs on straight past this one's end, and
      // the checks below make sure the bank and the houses carry on along it.)
      if (run < STEPS_EVERY) continue;
      const clear = [0, span / 2, span].every((d) => {
        const px = x + tx * d, py = y + ty * d;
        return terrain.inWater(px + r.nx * 0.6, py + r.ny * 0.6) && !terrain.inWater(px - r.nx * 0.4, py - r.ny * 0.4) && backs(px, py, r) && !terrain.deckAt(px + r.nx * 0.6, py + r.ny * 0.6)
          && !terrain.deckAt(px + r.nx * 0.6 + tx * 6, py + r.ny * 0.6 + ty * 6) && !terrain.deckAt(px + r.nx * 0.6 - tx * 6, py + r.ny * 0.6 - ty * 6);
      });
      if (!clear) continue;
      run = 0;
      flight(r, i, s, tx, ty);
    }
  });
  console.info(`[canals] ${placed.length} river steps`);
  return placed;

  /** A flight down from the bank at s along run r, its landing at the foot, and the way up out of the water. */
  function flight(r: BankRun, i: number, s: number, tx: number, ty: number): void {
    {
      const span = STEP.n * STEP.along + STEP.landing;
      const seed = (i * 131 + Math.round(s)) % 4093;
      const drop = BANK_TOP - (WATER_LEVEL + 0.12);
      for (let k = 0; k < STEP.n; k++) {
        const a = s + (k + 0.5) * STEP.along, top = BANK_TOP - (k + 1) * (drop / STEP.n);
        const cx = r.ax + tx * a + r.nx * (STEP.out / 2), cy = r.ay + ty * a + r.ny * (STEP.out / 2);
        addBox(chunkAt(cx, cy), cx, cy, tx, ty, STEP.along / 2, STEP.out / 2, WATER_LEVEL - 0.3, top, TINT.coping, seed + k);
      }
      const a = s + STEP.n * STEP.along + STEP.landing / 2;
      const lx = r.ax + tx * a + r.nx * 0.75, ly = r.ay + ty * a + r.ny * 0.75;
      addBox(chunkAt(lx, ly), lx, ly, tx, ty, STEP.landing / 2, 0.75, WATER_LEVEL - 0.3, WATER_LEVEL + 0.12, TINT.coping, seed + 9);
      // The way up out of the water (ISSUES P41): onto the landing, up the flight, onto the bank.
      const climb: [number, number, number][] = [[lx, ly, WATER_LEVEL + 0.12]];
      for (let k = STEP.n - 1; k >= 0; k--) {
        const a = s + (k + 0.5) * STEP.along;
        climb.push([r.ax + tx * a + r.nx * (STEP.out / 2), r.ay + ty * a + r.ny * (STEP.out / 2), BANK_TOP - (k + 1) * (drop / STEP.n)]);
      }
      climb.push([r.ax + tx * (s + 0.1) - r.nx * 0.55, r.ay + ty * (s + 0.1) - r.ny * 0.55, BANK_TOP]);
      placed.push({ x: r.ax + tx * (s + span / 2) + r.nx * 0.8, y: r.ay + ty * (s + span / 2) + r.ny * 0.8, r: span / 2 + 1, water: [lx + r.nx * 1.1, ly + r.ny * 1.1], climb });
    }
  }
}

/**
 * A ladder up the bank (ISSUES P42): where it stands on the bank's edge (map), the bank's normal
 * into the water and its direction along, the point in the water to swim to, the foot of the
 * ladder (a little under the water) and the coping at its top (heights).
 */
export interface BankLadder {
  x: number;
  y: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
  water: [number, number];
  foot: number;
  top: number;
}

/** Bank ladders: how far apart along the open banks (m, more or less at random), how far off river steps, the rungs' spacing. */
const LADDER = { every: [150, 300] as const, offSteps: 25, rung: 0.3, width: 0.44, out: 0.13, bar: 0.04, rail: 0.5, back: 0.28 };
/**
 * Ground that must be open behind a ladder's head, [back from the bank's edge, along it] (m): someone climbing out
 * steps off onto it and walks away. Two points straight behind had let a ladder stand 0.6 m from a house's end wall
 * on 十全街's bank, and nobody knocked into the water there swam to it (swim-out (230,-625), B155). Nor a house
 * standing out over the water within 6 m along, 1.5 m off the bank: the water before the ladder is the swim to it.
 */
const LADDER_CLEAR: [number, number][] = [0.3, 0.6, 1, 1.5, 2].flatMap((d) => [-1.2, -0.6, 0, 0.6, 1.2].map((l) => [d, l] as [number, number]));
const STEEL = new THREE.Color('#9aa1a6');
const STEEL_DARK = new THREE.Color('#6f767b');

/**
 * Stainless rescue ladders (救生爬梯) set into the stone banks of the canals and the moat, as on
 * Suzhou's embankments: two stiles standing off the wall on brackets, from under the water up to
 * the coping, U-shaped rungs every 30 cm, and the stiles carried on over the coping as grab rails
 * that bend down into the bank behind it. One every 150–300 m (at random) along banks that are open
 * behind (no house, no bridge, no garden pond), clear of the river steps. Returns where they are,
 * for the railing to open over and for anyone in the water to climb out by.
 */
export function addBankLadders(
  terrain: Terrain, blocked: (x: number, y: number) => boolean, steps: readonly RiverStep[], chunkAt: (x: number, y: number) => MeshBuilder,
): BankLadder[] {
  const placed: BankLadder[] = [];
  // Its own random stream, so the rest of the town stays as it was.
  let seed = 0x51ad;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let next = LADDER.every[0] * (0.3 + rnd()), prevEnd: [number, number] | null = null;
  for (const r of terrain.banks) {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    if (len < 0.05) continue;
    if (prevEnd && Math.hypot(prevEnd[0] - r.ax, prevEnd[1] - r.ay) > 0.1) next = Math.min(next, LADDER.every[0] * (0.3 + rnd()));
    prevEnd = [r.bx, r.by];
    if (r.underDeck || r.passable) continue;
    const tx = (r.bx - r.ax) / len, ty = (r.by - r.ay) / len;
    for (let s = 0.5; s < len - 0.5; s += 1) {
      next -= 1;
      if (next > 0) continue;
      const x = r.ax + tx * s, y = r.ay + ty * s;
      const lx = x - r.nx * 0.8, ly = y - r.ny * 0.8, top = terrain.heightAt(lx, ly);
      const ok = terrain.inWater(x + r.nx * 1.2, y + r.ny * 1.2) && !terrain.inWater(lx, ly) && Math.abs(top - BANK_TOP) < 0.35
        && !terrain.deckAt(x, y) && [-6, 0, 6].every((d) => !terrain.deckAt(x + tx * d + r.nx, y + ty * d + r.ny))
        && !LADDER_CLEAR.some(([d, l]) => blocked(x - r.nx * d + tx * l, y - r.ny * d + ty * l))
        && ![-6, -3, 0, 3, 6].some((l) => blocked(x + r.nx * 1.5 + tx * l, y + r.ny * 1.5 + ty * l))
        && !steps.some((p) => Math.hypot(p.x - x, p.y - y) < LADDER.offSteps)
        && !placed.some((p) => Math.hypot(p.x - x, p.y - y) < LADDER.every[0] * 0.6);
      if (!ok) continue;
      next = LADDER.every[0] + rnd() * (LADDER.every[1] - LADDER.every[0]);
      const foot = WATER_LEVEL - 0.9;
      placed.push({ x, y, nx: r.nx, ny: r.ny, tx, ty, water: [x + r.nx * 0.75, y + r.ny * 0.75], foot, top: BANK_TOP });
      ladder(chunkAt(x, y), x, y, r.nx, r.ny, tx, ty, foot);
    }
  }
  console.info(`[canals] ${placed.length} bank ladders`);
  return placed;
}

/** One ladder's bars, at bank point (x, y). */
function ladder(b: MeshBuilder, x: number, y: number, nx: number, ny: number, tx: number, ty: number, foot: number): void {
  const L = LADDER, h = L.bar / 2;
  /** A square bar from a to b (map x, y, height), its sides square to the bank. */
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.Color) => {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
    if (l < 1e-3) return;
    // Two directions across it: along the bank (or up, for a bar along the bank) and the rest.
    const u = Math.abs(dx * tx + dy * ty) / l > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(tx, ty, 0);
    const d = new THREE.Vector3(dx / l, dy / l, dz / l);
    const w = new THREE.Vector3().crossVectors(d, u).normalize();
    u.crossVectors(w, d).normalize();
    const P = (px: number, py: number, pz: number, su: number, sw: number) => v3(px + (u.x * su + w.x * sw) * h, py + (u.y * su + w.y * sw) * h, pz + (u.z * su + w.z * sw) * h);
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) {
      const [s0, w0] = corners[k], [s1, w1] = corners[(k + 1) % 4];
      const f = v3(u.x * (s0 + s1) + w.x * (w0 + w1), u.y * (s0 + s1) + w.y * (w0 + w1), u.z * (s0 + s1) + w.z * (w0 + w1));
      b.quad(P(ax, ay, az, s0, w0), P(bx, by, bz, s0, w0), P(bx, by, bz, s1, w1), P(ax, ay, az, s1, w1), color, f);
    }
  };
  const top = BANK_TOP, ox = nx * L.out, oy = ny * L.out;
  for (const side of [-1, 1]) {
    const sx = x + tx * side * (L.width / 2), sy = y + ty * side * (L.width / 2);
    // The stile, off the wall, and on over the coping as a grab rail bending back into the bank.
    bar(sx + ox, sy + oy, foot, sx + ox, sy + oy, top + L.rail, STEEL);
    bar(sx + ox, sy + oy, top + L.rail, sx - nx * L.back, sy - ny * L.back, top + L.rail, STEEL);
    bar(sx - nx * L.back, sy - ny * L.back, top + L.rail, sx - nx * L.back, sy - ny * L.back, top, STEEL);
    // Brackets back to the wall.
    for (let z = foot + 0.4; z < top; z += 0.9) bar(sx + ox, sy + oy, z, sx, sy, z, STEEL_DARK);
  }
  // The rungs, on up between the grab rails above the coping, so from the bank it reads as a ladder over the water, not
  // a frame standing there (P42, 修A).
  for (let z = foot + 0.15; z < top + L.rail - 0.15; z += L.rung) {
    bar(x - tx * (L.width / 2) + ox, y - ty * (L.width / 2) + oy, z, x + tx * (L.width / 2) + ox, y + ty * (L.width / 2) + oy, z, STEEL);
  }
}
