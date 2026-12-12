import * as THREE from 'three';
import { REAL_LAYERS } from './realLook';
import { realHedgeMaterial, realTreeMaterial } from './realTrees';
import { LAMP_GROUND_HEAD, lampGroundLine, lampGroundUniforms } from './lampLight';
import { WET } from './weather';
import { LAMPS } from './night';

// The hedges and lawns under ?real=1 (layer 3; ISSUES B192, the round after the trees). A clipped hedge is a box
// and stays one (greenBelts.ts draws it and what walks into it finds it where it was); here its faces are broken up:
// over its top, along its top edges and down the upper part of its sides lie clumps of scanned leaves (the trees'
// atlas and material, world/realTrees.ts), tilted this way and that, most of each card sunk in the box, so what
// shows is a ragged few centimetres of leaves standing out of every face and edge. The foot of the sides is left
// bare: the light strip there after dark (ISSUES B180) is the box's own.
// A lawn gets standing grass: tufts of blades (plain triangles, the lawn's colour, darker at the root), built square
// by square round the camera and dropped again behind it.
// Nothing here is made without ?real=1.

/** The hedges and lawns are drawn this way. */
/** (`?rgreens=0`: the old hedges and lawns under the rest of the look, for measuring what the new ones cost.) */
export const REAL_GREENS = REAL_LAYERS >= 3 && new URLSearchParams(location.search).get('rgreens') !== '0';

/**
 * The hedges' boxes (greenBelts.ts, pavements.ts) under the scanned leaves, in the leaves' colours: the dark olive of the trees there
 * (a clipped hedge in the sun is no brighter than a crown), so the leaves don't read as dark patches on a bright box.
 */
// (A red-leaved hedge, 红叶石楠, is dark green old leaves inside and below; its red is the new growth over them.)
export const REAL_HEDGE = { hedge: new THREE.Color('#3c5628'), hedgeTop: new THREE.Color('#5c7f36'), red: new THREE.Color('#33421f'), redTop: new THREE.Color('#4a4a24') };

/**
 * One stretch of a hedge between two stations along it (0.8 m or so; shorter at a run's ends). Under ?real=1 a hedge
 * is not a box: its section has rounded shoulders, sides that swell a little and draw in at the foot, a top a little
 * crowned; its height and width drift slowly along it; a run's ends are drawn in to a round head. All of it inside
 * the box's footprint (what walks into the hedge finds the box, greenBelts.ts walls()).
 */
export interface HedgeBlock {
  /** Map points, the box's footprint: the a side from a0 to a1, the c side from c0 to c1. */
  a0: number[]; a1: number[]; c0: number[]; c1: number[];
  level: number;
  /** At the block's two stations: the top's height, how far the sides stand in from the footprint, how much of the full section is left (1; less toward a run's end). */
  top0: number; top1: number;
  in0: number; in1: number;
  k0: number; k1: number;
  red: boolean;
  shade: number;
  /** The run ends at the a0-c0 station, at the a1-c1 station. */
  start: boolean;
  end: boolean;
  /** The c side is no face: the hedge runs on there (a median's two halves meet at it). */
  inner?: boolean;
  /** The planting heaped in a flower box, not a hedge: small leaves, spilling a little over the rim, nothing of the hedges' light strip. */
  mound?: boolean;
  /** More leaves than a street hedge's, by this much: where the hedge's own surface is a plain colour with no leaves painted on it. */
  thick?: number;
  /** Taken away (its flower box knocked over): no leaves. */
  gone?: boolean;
}

/** The hedges' blocks by the square their leaves are built in (hedgeCards), and the squares to build again. */
const SQUARES = new Map<string, HedgeBlock[]>(), STALE = new Set<string>();
const squareOf = (k: HedgeBlock) => `${Math.floor(k.a0[0] / HEDGE_CHUNK)},${Math.floor(k.a0[1] / HEDGE_CHUNK)}`;
/** Hands a block over for its leaves (whoever draws a hedge or a flower box's planting under ?real=1: any time, before or after the leaves' group is made). */
export function registerHedge(k: HedgeBlock): void {
  const key = squareOf(k);
  if (!SQUARES.has(key)) SQUARES.set(key, []);
  SQUARES.get(key)!.push(k);
  STALE.add(key);
}
/** A block's leaves taken away or put back (a flower box knocked over, stood up again). */
export function setHedgeGone(k: HedgeBlock, gone: boolean): void {
  if (!!k.gone === gone) return;
  k.gone = gone;
  STALE.add(squareOf(k));
}

/** What a caller of hedgeRun draws the hedge's own surface with: hedgeSolid's `emit`. */
export type HedgeEmit = (pts: number[][], facing: number[], top: number, foot: boolean, uv: [number, number][]) => void;
/**
 * A straight hedge on the rectangle a0-a1-c1-c0 (map points; a0 to a1 its length), from `level` up to `top`: cut
 * into blocks at stations 0.8 m or so apart, its height and width drifting along it by where it stands, its ends
 * (`caps`: at a0, at a1) drawn in to round heads; every block handed over for its leaves, and, with `emit`, its own
 * surface drawn (u in the leaf texture's bays). `mound`: a flower box's planting instead (see HedgeBlock).
 */
export function hedgeRun(a0: number[], a1: number[], c0: number[], c1: number[], level: number, top: number, o: { red?: boolean; inner?: boolean; caps?: [boolean, boolean]; mound?: boolean; thick?: number }, emit?: HedgeEmit): HedgeBlock[] {
  const len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), wide = Math.hypot(c0[0] - a0[0], c0[1] - a0[1]), tall = top - level;
  if (len < 0.1 || wide < 0.1) return [];
  const [capA, capB] = o.caps ?? [true, true];
  const n = Math.max(1, Math.round(len / 0.8)), fs: number[] = [];
  for (let k = 0; k <= n; k++) fs.push(k / n);
  // (A round head is drawn in over the last 40 cm, or a third of a short run.)
  const head = [0.12, 0.38].map((d) => Math.min(d, len * 0.33 * (d / 0.38)) / len);
  if (capA) fs.push(...head);
  if (capB) fs.push(...head.map((f) => 1 - f));
  fs.sort((p, q) => p - q);
  const mix = (p: number[], q: number[], f: number) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  const swell = Math.min(1, tall / 0.6), slack = Math.min(1, wide / 1.2);
  const st = fs.filter((f, i) => i === 0 || (f - fs[i - 1]) * len > 0.04).map((f) => {
    const a = mix(a0, a1, f), c = mix(c0, c1, f), mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
    const toEnd = Math.min(capA ? f * len : 9, capB ? (1 - f) * len : 9);
    return {
      a, c, top: top + ((drift(mx, my, 3.4, 1) - 0.5) * 0.16 + (drift(mx, my, 1.3, 2) - 0.5) * 0.04) * swell,
      inset: (o.mound ? 0.0 : 0.02) + (o.mound ? 0.03 : 0.1) * slack * drift(mx, my, 2.7, 3), k: toEnd < 0.01 ? 0.42 : toEnd < head[0] * len + 0.01 ? 0.8 : 1, shade: 0.9 + 0.2 * drift(mx, my, 5, 4),
    };
  });
  const out: HedgeBlock[] = [];
  for (let k = 0; k + 1 < st.length; k++) {
    const p = st[k], q = st[k + 1];
    const block: HedgeBlock = {
      a0: p.a, a1: q.a, c0: p.c, c1: q.c, level, top0: p.top, top1: q.top, in0: p.inset, in1: q.inset, k0: p.k, k1: q.k,
      red: !!o.red, shade: (p.shade + q.shade) / 2, start: capA && k === 0, end: capB && k === st.length - 2, inner: o.inner, mound: o.mound, thick: o.thick ?? (o.mound ? 1.8 : undefined),
    };
    registerHedge(block);
    out.push(block);
    if (emit) {
      const ua = ((p.a[0] * 0.37 + p.a[1] * 0.61) % 13) / 1.2;
      hedgeSolid(block, ua, ua + Math.hypot(q.a[0] - p.a[0], q.a[1] - p.a[1]) / 1.2, emit);
    }
  }
  return out;
}

/** Smooth noise over the map, 0..1, one swell every `period` metres or so: the same at a point whoever asks. */
export function drift(x: number, y: number, period: number, seed: number): number {
  const fx = x / period, fy = y / period, ix = Math.floor(fx), iy = Math.floor(fy), ux = fx - ix, uy = fy - iy;
  const h = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
  const sx = ux * ux * (3 - 2 * ux), sy = uy * uy * (3 - 2 * uy);
  return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
}

/**
 * A hedge's section at the fraction f along a block, from the a side's foot over the top to the c side's foot (or to
 * the middle of a median): points [w across from the a side, height, the surface's normal across and up].
 */
export function hedgeSection(k: HedgeBlock, f: number, wide: number): number[][] {
  const H = k.top0 + (k.top1 - k.top0) * f, e = k.in0 + (k.in1 - k.in0) * f, kk = k.k0 + (k.k1 - k.k0) * f;
  const tall = H - k.level, r = Math.max(0.05, Math.min(0.24, tall * 0.42, (wide - 2 * e) * (k.inner ? 0.6 : 0.32)));
  // The a side's half: a dark foot drawn in, the side swelling to its widest half way up, the shoulder's arc.
  const half: number[][] = [
    [e + 0.05, k.level, -1, 0],
    [e + 0.035, k.level + Math.min(0.1, tall * 0.2), -1, 0.05],
    [e, k.level + (tall - r) * 0.6, -0.99, 0.1],
    [e + 0.012, H - r, -0.97, 0.24],
    [e + r * 0.134, H - r * 0.5, -0.87, 0.5],
    [e + r * 0.5, H - r * 0.134, -0.5, 0.87],
    [e + r, H, -0.12, 0.99],
  ];
  const crown = 0.02 + 0.02 * Math.min(1, wide);
  const pts = k.inner ? [...half, [wide, H + crown, 0, 1]] : [...half, [wide / 2, H + crown, 0, 1], ...half.map((q) => [wide - q[0], q[1], -q[2], q[3]]).reverse()];
  // Toward a run's end the whole section is drawn in about its middle and down: a round head.
  if (kk < 0.999) {
    const mid = k.inner ? wide : wide / 2;
    for (const q of pts) { q[0] = mid + (q[0] - mid) * kk; q[1] = k.level + (q[1] - k.level) * (0.45 + 0.55 * kk); }
  }
  return pts;
}

/**
 * The hedge's own surface for a block, facet by facet: `emit` gets a quad's corners ([x, y, height] on the map), the
 * way it faces, how much it is top (0 side .. 1 top), whether it is the dark band at the foot, and its place in the
 * leaf texture (u along the hedge from u0 to u1; v the height on a side, so the light strip along the foot after
 * dark finds it, the way across on top).
 */
export function hedgeSolid(k: HedgeBlock, u0: number, u1: number, emit: (pts: number[][], facing: number[], top: number, foot: boolean, uv: [number, number][]) => void): void {
  const wide = Math.hypot(k.c0[0] - k.a0[0], k.c0[1] - k.a0[1]);
  if (wide < 0.05) return;
  const vx = (k.c0[0] - k.a0[0]) / wide, vy = (k.c0[1] - k.a0[1]) / wide;
  const at = (f: number, q: number[]) => {
    const g = q[0] / wide, ax = k.a0[0] + (k.a1[0] - k.a0[0]) * f, ay = k.a0[1] + (k.a1[1] - k.a0[1]) * f, bx = k.c0[0] + (k.c1[0] - k.c0[0]) * f, by = k.c0[1] + (k.c1[1] - k.c0[1]) * f;
    return [ax + (bx - ax) * g, ay + (by - ay) * g, q[1]];
  };
  const s0 = hedgeSection(k, 0, wide), s1 = hedgeSection(k, 1, wide);
  for (let i = 0; i + 1 < s0.length; i++) {
    const nw = (s0[i][2] + s0[i + 1][2]) / 2, nh = (s0[i][3] + s0[i + 1][3]) / 2, top = nh > 0.6;
    const va = top ? 0.1 + s0[i][0] : s0[i][1], vb = top ? 0.1 + s0[i + 1][0] : s0[i + 1][1];
    emit([at(0, s0[i]), at(1, s1[i]), at(1, s1[i + 1]), at(0, s0[i + 1])], [vx * nw, vy * nw, nh], Math.max(0, Math.min(1, (nh - 0.2) / 0.7)), i === 0 || i === s0.length - 2, [[u0, va], [u1, va], [u1, vb], [u0, vb]]);
  }
  // A median's half: closed down its middle too (where the other half stands it is hidden; a half standing alone,
  // a stub by a crossing, was open there).
  if (k.inner) {
    const t0 = s0[s0.length - 1], t1 = s1[s1.length - 1];
    emit([at(1, [wide, k.level]), at(0, [wide, k.level]), at(0, t0), at(1, t1)], [vx, vy, 0], 0, false, [[u1, k.level], [u0, k.level], [u0, t0[1]], [u1, t1[1]]]);
  }
  // A run's end closed: the drawn-in section's own outline, filled from its middle.
  const len = Math.hypot(k.a1[0] - k.a0[0], k.a1[1] - k.a0[1]) || 1, dx = (k.a1[0] - k.a0[0]) / len, dy = (k.a1[1] - k.a0[1]) / len;
  for (const [f, sec, sign, on] of [[0, s0, -1, k.start], [1, s1, 1, k.end]] as const) {
    if (!on) continue;
    const mid = [k.inner ? wide : wide / 2, k.level + (Math.max(...sec.map((q) => q[1])) - k.level) * 0.5];
    for (let i = 0; i + 1 < sec.length; i++) emit([at(f, mid), at(f, sec[i]), at(f, sec[i + 1]), at(f, mid)], [dx * sign, dy * sign, 0.2], 0.15, false, [[u0 + mid[0] / 1.2, mid[1]], [u0 + sec[i][0] / 1.2, sec[i][1]], [u0 + sec[i + 1][0] / 1.2, sec[i + 1][1]], [u0 + mid[0] / 1.2, mid[1]]]);
  }
}

/** The atlas's cells with small plain leaves (realTrees.ts CELL camphor and dense), column and row of 4 × 4. */
const HEDGE_CELLS = [[0, 0], [1, 0], [2, 0], [3, 3], [3, 0], [2, 3]] as const;
const RED_CELL = [3, 1] as const;
/** Cards to a square metre of the hedge's surface. */
const HEDGE_DENSITY = 20;
/**
 * The atlas's leaves are a crown's in its own shade, dark olive (realTrees.ts brings a crown's lit patches to about
 * (140, 135, 100)); a clipped hedge's top in the sun is lighter. The sun's light on the hedges' cards is this much
 * stronger (realTrees.ts realHedgeMaterial: the sun's alone, so a hedge in shade is as dark as what stands by it).
 */
const HEDGE_LIGHT = 1.9;
/**
 * And their colours this much lighter than a crown's leaves: what the sky alone lights, a hedge's side in a tree's
 * or a building's shade, is not black beside the lawn in the same shade (the sun's and the lamps' light on them is
 * brought down by as much, realHedgeMaterial).
 */
const HEDGE_ALBEDO = 3;
/** The hedges' leaves greener than the trees' material makes its own (it warms a crown's greens toward olive). */
const HEDGE_TINT = [0.8, 1.0, 0.74] as const;
/** A card's side for a hedge so tall (m): a clump of leaves a quarter of its height, a hand to a foot across. */
const cardFor = (tall: number) => Math.max(0.13, Math.min(0.3, tall * 0.26));
/** How far a card may reach out of the box's footprint (it is pressed back beyond): nothing hangs over the kerb. */
const HEDGE_OUT = 0.02;
/** The light strip along a hedge's foot after dark is its lowest 0.19 m (buildings.ts, fy < 0.34): the cards reaching into it are drawn only by day. */
const HEDGE_GLOW = 0.2;
/** The hedges' leaves are built by the square (m), within HEDGE_NEAR of the camera, and dropped past HEDGE_DROP. */
const HEDGE_CHUNK = 24, HEDGE_NEAR = 85, HEDGE_DROP = 110;
/** Building near the camera takes no more than this of a frame (ms). */
const SLICE = 1.5;

function rng(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

class Cards {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  count = 0;

  /**
   * A card centred at p (scene space) in the plane square to `face`, lit as part of a surface facing `n`.
   * `clip`: moves each corner to where the hedge's shears leave it.
   */
  add(p: THREE.Vector3, face: THREE.Vector3, turn: number, size: number, n: THREE.Vector3, r: number, g: number, b: number, cell: readonly [number, number], flip: boolean, clip: (q: THREE.Vector3) => void): void {
    const a = TMP_A.crossVectors(face, Math.abs(face.y) < 0.9 ? UP : EAST).normalize().applyAxisAngle(face, turn);
    const c = TMP_B.crossVectors(face, a);
    const u0 = cell[0] / 4, u1 = (cell[0] + 1) / 4, v0 = 1 - (cell[1] + 1) / 4, v1 = 1 - cell[1] / 4;
    const h = size / 2;
    for (const [sa, sb] of CORNERS) {
      TMP_C.set(p.x + (a.x * sa + c.x * sb) * h, p.y + (a.y * sa + c.y * sb) * h, p.z + (a.z * sa + c.z * sb) * h);
      clip(TMP_C);
      this.pos.push(TMP_C.x, TMP_C.y, TMP_C.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(r, g, b);
      this.uv.push((sa < 0) !== flip ? u0 : u1, sb < 0 ? v0 : v1);
    }
    this.count++;
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry(), n = this.count;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nor.map((v) => Math.round(v * 127))), 3, true));
    // (Brighter than white can be written: the top's leaves in the sun.)
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    // (The trees' material draws whatever has no -1 here as bark.)
    const bark = new Int8Array(n * 12);
    for (let i = 2; i < bark.length; i += 3) bark[i] = -1;
    g.setAttribute('bark', new THREE.BufferAttribute(bark, 3));
    const index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const UP = new THREE.Vector3(0, 1, 0), EAST = new THREE.Vector3(1, 0, 0);
const TMP_A = new THREE.Vector3(), TMP_B = new THREE.Vector3(), TMP_C = new THREE.Vector3();

/** Hedge squares are built progressively. Use just one leaf to initialise
 * their material during the loading pass, before a square exists. */
export function hedgeSample(): THREE.Mesh | null {
  if (!REAL_GREENS) return null;
  const card = new Cards();
  card.add(UP, EAST, 0, 0.2, UP, 1, 1, 1, [0, 0], false, () => {});
  return card.mesh(realHedgeMaterial(HEDGE_LIGHT, HEDGE_ALBEDO));
}

/** What the hedges and lawns came to, for the shots' EVAL (window.__greens). */
export const GREENS: Record<string, number> = {};
if (REAL_GREENS) (globalThis as { __greens?: Record<string, number> }).__greens = GREENS;

/** A mesh of nothing, always drawn, that calls `update` with the eye's camera once a frame (the reflection's camera, under the ground, is not the eye). */
function ticker(update: (camera: THREE.Camera) => void): THREE.Mesh {
  const tick = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  tick.frustumCulled = false;
  tick.matrixAutoUpdate = false;
  let last = -1;
  tick.onBeforeRender = (renderer, _scene, camera) => {
    const frame = renderer.info.render.frame;
    if (frame === last || camera.position.y < 0) return;
    last = frame;
    update(camera);
  };
  return tick;
}

/**
 * Runs a building job a slice a frame: `step()` goes on with the job in hand for SLICE ms and returns what it made
 * once it is done (undefined while it isn't, or when there is none). `stat`: where the longest slice is kept.
 */
function slicer<T>(stat: string): { busy: () => boolean; start: (job: Generator<void, T>) => void; step: () => T | undefined } {
  let job: Generator<void, T> | null = null;
  GREENS[stat] = 0;
  return {
    busy: () => job !== null,
    start: (j) => { job = j; },
    step: () => {
      if (!job) return undefined;
      const t0 = performance.now();
      let out: T | undefined;
      for (;;) {
        const r = job.next();
        if (r.done) { out = r.value; job = null; break; }
        if (performance.now() - t0 > SLICE) break;
      }
      GREENS[stat] = Math.max(GREENS[stat], Math.round((performance.now() - t0) * 10) / 10);
      return out;
    },
  };
}

/** Past a limit by `over`: pressed back, never more than `m` beyond it. */
const pressed = (over: number, m: number) => (over <= 0 ? over : m * (1 - Math.exp(-over / m)));

/** One block's cards into `cards`, those reaching into the foot's light strip into `foot`. */
function blockCards(k: HedgeBlock, cards: Cards, foot: Cards, lone: boolean): void {
  if (k.gone) return;
  const len = Math.hypot(k.a1[0] - k.a0[0], k.a1[1] - k.a0[1]), wide = Math.hypot(k.c0[0] - k.a0[0], k.c0[1] - k.a0[1]);
  if (len < 0.03 || wide < 0.05) return;
  // (Diced by where the block is: a hedge elsewhere taken out leaves this one as it was.)
  const rnd = rng(k.a0[0] * 7919.3 + k.a0[1] * 104729.7 + 17);
  // The block's own frame on the map: along it, across it from the a side to the c side.
  const ux = (k.a1[0] - k.a0[0]) / len, uy = (k.a1[1] - k.a0[1]) / len, vx = (k.c0[0] - k.a0[0]) / wide, vy = (k.c0[1] - k.a0[1]) / wide;
  const clip = (q: THREE.Vector3) => {
    const dx = q.x - k.a0[0], dy = -q.z - k.a0[1];
    let s = dx * ux + dy * uy, w = dx * vx + dy * vy;
    const s0 = s, w0 = w;
    // (A flower box's planting spills a hand's width over the rim and hangs a little below it.)
    const out = k.mound ? 0.07 : HEDGE_OUT;
    w = -pressed(-w, out);
    if (!k.inner || lone) w = wide + pressed(w - wide, out);
    if (k.start) s = -pressed(-s, out);
    if (k.end) s = len + pressed(s - len, out);
    q.x += (s - s0) * ux + (w - w0) * vx;
    q.z -= (s - s0) * uy + (w - w0) * vy;
    q.y = Math.max(k.level + (k.mound ? -0.07 : 0.01), q.y);
  };
  const p = new THREE.Vector3(), n = new THREE.Vector3(), face = new THREE.Vector3(), jit = new THREE.Vector3();
  const mid = hedgeSection(k, 0.5, wide);
  const lens = mid.slice(1).map((q, i) => Math.hypot(q[0] - mid[i][0], q[1] - mid[i][1]));
  const tallMid = Math.max(...mid.map((q) => q[1])) - k.level;
  // (A red hedge's top and a flower box's planting are looked down on, and nothing flat may show between the
  // leaves: twice and more the cards on what faces the sky. The green hedges as they were.)
  const dense = k.red || k.mound ? 2.4 : 1, thick = k.thick ?? 1;
  const share = dense === 1 ? lens : lens.map((l, i) => l * ((mid[i][3] + mid[i + 1][3]) / 2 > 0.6 ? dense : 1)), cover = share.reduce((a, b) => a + b, 0);
  // (Smaller cards for a lower hedge, a flower box's the smallest, and as many more of them, to three times and a half.)
  const card = k.mound ? 0.13 : cardFor(tallMid), more = Math.min(3.5, (0.37 / card) ** 2);
  for (let i = Math.max(3, Math.round(len * cover * HEDGE_DENSITY * thick * more)); i > 0; i--) {
    // A point of the surface: somewhere along the block, somewhere round its section.
    const f = rnd(), sec = f < 0.33 ? hedgeSection(k, f, wide) : f < 0.66 ? mid : hedgeSection(k, f, wide);
    let d = rnd() * cover, seg = 0;
    while (seg < lens.length - 1 && d > share[seg]) d -= share[seg++];
    d *= share[seg] > 0 ? lens[seg] / share[seg] : 0;
    const t = lens[seg] > 0 ? d / lens[seg] : 0, qa = sec[seg], qb = sec[seg + 1];
    const w = qa[0] + (qb[0] - qa[0]) * t, h = qa[1] + (qb[1] - qa[1]) * t, nw = qa[2] + (qb[2] - qa[2]) * t, nh = qa[3] + (qb[3] - qa[3]) * t;
    // Three depths of leaf: those lying back against the hedge, darker; the middle; those standing out of it,
    // lighter and turned further from the face.
    const layer = rnd(), back = layer < 0.34, front = layer > 0.72;
    const off = back ? (dense > 1 ? 0.004 : -0.015) + rnd() * 0.015 : front ? 0.035 + rnd() * 0.035 : 0.01 + rnd() * 0.02, tilt = back ? 0.3 : front ? 0.85 : 0.55;
    const size = card * (0.82 + 0.36 * rnd()) * (front ? 0.85 : 1);
    const g = w / wide, ax = k.a0[0] + (k.a1[0] - k.a0[0]) * f, ay = k.a0[1] + (k.a1[1] - k.a0[1]) * f, bx = k.c0[0] + (k.c1[0] - k.c0[0]) * f, by = k.c0[1] + (k.c1[1] - k.c0[1]) * f;
    const x = ax + (bx - ax) * g, y = ay + (by - ay) * g;
    // Scene space: x east, y up, z south.
    n.set(vx * nw, nh, -vy * nw).normalize();
    p.set(x, h, -y).addScaledVector(n, off);
    // (Lit a little as if turned up to the sky: the trees' shader has a crown's far side in a fifth of the light,
    // which on a hedge's shaded side, a wall of leaves open to the whole street, was black.)
    n.y += 0.55;
    n.normalize();
    face.copy(n).addScaledVector(jit.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1), tilt).normalize();
    // Light: the top in the sun the lightest, the sides darker down to the foot, where the hedge meets the ground darkest.
    const up = Math.max(0, Math.min(1, (h - k.level) / Math.max(0.1, tallMid)));
    const sky = Math.max(0, nh);
    // (What faces the sky has the whole sky's light and needs less of the lighter colour than the sides, which stand in each other's shade.)
    const light = (0.62 + 0.26 * up) * (0.8 - 0.27 * sky) * (back ? 0.8 : front ? 1.08 : 0.94) * (0.6 + 0.4 * Math.min(1, (h - k.level) / 0.12));
    const warm = (rnd() - 0.5) * 0.14, l = HEDGE_ALBEDO * k.shade * light * (0.88 + rnd() * 0.2);
    let cell: readonly [number, number] = HEDGE_CELLS[Math.floor(rnd() * HEDGE_CELLS.length) % HEDGE_CELLS.length];
    let r = l * (1 + warm) * HEDGE_TINT[0], gr = l * HEDGE_TINT[1], b = l * (1 - warm) * HEDGE_TINT[2];
    if (k.red) {
      // 红叶石楠: dark green old leaves below and inside, the red new shoots on top and over the upper third of the
      // sides, red and green among each other everywhere. The red is the atlas's one red cell (the maple's; at this
      // size a leaf's outline doesn't read), orange red, some shoots bright and some dull, no brighter than a maple.
      if (rnd() < (nh > 0.5 ? 0.8 : up > 0.62 ? 0.62 : 0.14)) { cell = RED_CELL; const deep = 0.5 + rnd() * rnd() * 0.5; r = l * deep; gr = l * 0.74 * deep; b = l * 0.5 * deep; }
      else { r *= 0.62; gr *= 0.62; b *= 0.6; }
    }
    (!k.mound && h - size * 0.5 < k.level + HEDGE_GLOW && nh < 0.6 ? foot : cards).add(p, face, rnd() * 6.28, size, n, r, gr, b, cell, rnd() < 0.5, clip);
  }
  // A median's half standing alone: its face down the middle in leaves too, and over that edge.
  if (k.inner && lone) {
    for (let i = Math.max(3, Math.round(len * tallMid * HEDGE_DENSITY * 1.3 * more)); i > 0; i--) {
      const f = rnd(), up = rnd(), top = k.top0 + (k.top1 - k.top0) * f, h = k.level + (0.08 + 0.92 * up) * (top - k.level), size = card * (0.82 + 0.36 * rnd());
      const x = k.c0[0] + (k.c1[0] - k.c0[0]) * f, y = k.c0[1] + (k.c1[1] - k.c0[1]) * f;
      n.set(vx, 0.25 + 0.6 * up * up, -vy).normalize();
      p.set(x - vx * 0.03, h, -y + vy * 0.03).addScaledVector(n, rnd() * 0.04);
      n.y += 0.55;
      n.normalize();
      face.copy(n).addScaledVector(jit.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1), 0.6).normalize();
      const l = HEDGE_ALBEDO * 0.8 * k.shade * (0.62 + 0.3 * up) * (0.86 + rnd() * 0.2);
      (h - size * 0.5 < k.level + HEDGE_GLOW ? foot : cards).add(p, face, rnd() * 6.28, size, n, l * HEDGE_TINT[0], l * HEDGE_TINT[1], l * HEDGE_TINT[2], HEDGE_CELLS[Math.floor(rnd() * HEDGE_CELLS.length) % HEDGE_CELLS.length], rnd() < 0.5, clip);
    }
  }
  // A run's round head: its end face in leaves too.
  for (const [f, sign, on] of [[0, -1, k.start], [1, 1, k.end]] as const) {
    if (!on) continue;
    const sec = hedgeSection(k, f, wide), top = Math.max(...sec.map((q) => q[1])), w0 = Math.min(...sec.map((q) => q[0])), w1 = Math.max(...sec.map((q) => q[0]));
    for (let i = Math.max(6, Math.round((w1 - w0) * (top - k.level) * HEDGE_DENSITY * 2.5 * more)); i > 0; i--) {
      const w = w0 + (0.1 + 0.8 * rnd()) * (w1 - w0), h = k.level + (0.15 + 0.75 * rnd()) * (top - k.level), size = card * (0.82 + 0.36 * rnd());
      const x = k.a0[0] + (k.a1[0] - k.a0[0]) * f + vx * w, y = k.a0[1] + (k.a1[1] - k.a0[1]) * f + vy * w;
      n.set(ux * sign, 0.6, -uy * sign).normalize();
      p.set(x, h, -y).addScaledVector(n, 0.01 + rnd() * 0.03);
      face.copy(n).addScaledVector(jit.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1), 0.6).normalize();
      const l = HEDGE_ALBEDO * 0.8 * k.shade * (0.62 + 0.3 * (h - k.level) / Math.max(0.1, top - k.level)) * (0.88 + rnd() * 0.2);
      const red = k.red && rnd() < ((h - k.level) / Math.max(0.1, top - k.level) > 0.62 ? 0.62 : 0.14), deep = 0.5 + rnd() * rnd() * 0.5, old = k.red ? 0.62 : 1;
      cards.add(p, face, rnd() * 6.28, size, n, red ? l * deep : l * old * HEDGE_TINT[0], red ? l * 0.74 * deep : l * old * HEDGE_TINT[1], red ? l * 0.5 * deep : l * old * HEDGE_TINT[2], red ? RED_CELL : HEDGE_CELLS[Math.floor(rnd() * HEDGE_CELLS.length) % HEDGE_CELLS.length], rnd() < 0.5, clip);
    }
  }
}

/**
 * The leaf cards over the hedges and the flower boxes' plantings (every block handed to registerHedge), in the
 * trees' material's twin for them (realTrees.ts realHedgeMaterial; props.ts makes the trees' first), built by the
 * square as the camera comes within HEDGE_NEAR, a slice a frame, and dropped behind it (the town's hedges are some
 * 400,000 cards: built at once they were 50 MB). The cards lie on the hedge's rounded surface (hedgeSection) and take
 * its normals, so the light goes round a shoulder by degrees. A red-leaved hedge (红叶石楠) takes the atlas's red
 * leaves, most on top where the new growth is, with some of the old dark green among them. After dark the cards over
 * the foot's light strip go (ISSUES B180: the strip is the hedge's own and must show).
 */
export function hedgeCards(blocks: HedgeBlock[]): THREE.Group {
  const group = new THREE.Group();
  for (const k of blocks) registerHedge(k);
  const squares = SQUARES;
  const material = realHedgeMaterial(HEDGE_LIGHT, HEDGE_ALBEDO);
  const live = new Map<string, THREE.Mesh[]>();
  GREENS.hedgeCards = 0;
  GREENS.hedgeSquares = 0;
  const cardsIn = (meshes: THREE.Mesh[]) => meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count / 4, 0);
  const away = (key: string, px: number, py: number) => {
    const [cx, cy] = key.split(',').map(Number);
    return Math.hypot((cx + 0.5) * HEDGE_CHUNK - px, (cy + 0.5) * HEDGE_CHUNK - py);
  };
  // Where the medians' halves meet down the middle (pavements.ts): a half with no other at its middle edge stands alone.
  let middles: Map<string, HedgeBlock[]> | null = null;
  const cMid = (k: HedgeBlock) => [(k.c0[0] + k.c1[0]) / 2, (k.c0[1] + k.c1[1]) / 2];
  const alone = (k: HedgeBlock) => {
    if (!k.inner) return false;
    if (!middles) {
      middles = new Map();
      for (const list of squares.values()) for (const o of list) if (o.inner) { const [x, y] = cMid(o), key = `${Math.floor(x)},${Math.floor(y)}`; if (!middles.has(key)) middles.set(key, []); middles.get(key)!.push(o); }
    }
    const [x, y] = cMid(k), vx = k.c0[0] - k.a0[0], vy = k.c0[1] - k.a0[1];
    for (let cx = Math.floor(x) - 1; cx <= Math.floor(x) + 1; cx++) for (let cy = Math.floor(y) - 1; cy <= Math.floor(y) + 1; cy++) {
      for (const o of middles.get(`${cx},${cy}`) ?? []) {
        // (The other half: its middle edge near this one's, and standing on the other side of it.)
        const [ox, oy] = cMid(o);
        if (o !== k && Math.hypot(ox - x, oy - y) < 1.0 && (o.c0[0] - o.a0[0]) * vx + (o.c0[1] - o.a0[1]) * vy < 0) return false;
      }
    }
    return true;
  };
  const jobs = slicer<[string, THREE.Mesh[]]>('hedgeMs');
  function* build(key: string): Generator<void, [string, THREE.Mesh[]]> {
    const cards = new Cards(), foot = new Cards();
    for (const k of squares.get(key)!) { blockCards(k, cards, foot, alone(k)); yield; }
    const meshes: THREE.Mesh[] = [];
    for (const c of [cards, foot]) {
      if (!c.count) continue;
      const mesh = c.mesh(material);
      if (c === foot) mesh.userData.foot = true;
      meshes.push(mesh);
      yield;
    }
    return [key, meshes];
  }
  const drop = (key: string) => {
    const meshes = live.get(key);
    live.delete(key);
    if (!meshes) return;
    GREENS.hedgeCards -= cardsIn(meshes);
    if (meshes.length) GREENS.hedgeSquares--;
    for (const mesh of meshes) { group.remove(mesh); mesh.geometry.dispose(); }
  };
  group.add(ticker((camera) => {
    const px = camera.position.x, py = -camera.position.z, dark = LAMPS.value > 0.01;
    // (A square with a block come or gone since it was built: built again.)
    if (STALE.size && !jobs.busy()) { for (const key of STALE) drop(key); STALE.clear(); }
    for (const [key, meshes] of live) {
      for (const mesh of meshes) if (mesh.userData.foot) mesh.visible = !dark;
      if (away(key, px, py) >= HEDGE_DROP) drop(key);
    }
    if (!jobs.busy()) {
      // The nearest square not yet built.
      let best = '', bestD = HEDGE_NEAR;
      const span = Math.ceil(HEDGE_NEAR / HEDGE_CHUNK), ccx = Math.floor(px / HEDGE_CHUNK), ccy = Math.floor(py / HEDGE_CHUNK);
      for (let cx = ccx - span; cx <= ccx + span; cx++) {
        for (let cy = ccy - span; cy <= ccy + span; cy++) {
          const key = `${cx},${cy}`;
          if (live.has(key) || !squares.has(key)) continue;
          const d = away(key, px, py);
          if (d < bestD) { bestD = d; best = key; }
        }
      }
      if (best) { live.set(best, []); jobs.start(build(best)); }
    }
    const made = jobs.step();
    if (!made) return;
    const [key, meshes] = made;
    // (Dropped again while it was being built: let go.)
    if (!live.has(key)) { for (const mesh of meshes) mesh.geometry.dispose(); return; }
    for (const mesh of meshes) if (mesh.userData.foot) mesh.visible = !dark;
    live.set(key, meshes);
    GREENS.hedgeCards += cardsIn(meshes);
    if (meshes.length) GREENS.hedgeSquares++;
    if (meshes.length) group.add(...meshes);
  }));
  return group;
}

let shrubDepth: THREE.MeshDepthMaterial | null = null;
/**
 * What the shrub balls give the shadow pass: their cards cut by the atlas, whole (the trees' own depth material
 * drops two leaves in five to fleck the ground under a crown; a ball a metre across would have no shadow left).
 */
export function realShrubDepth(): THREE.MeshDepthMaterial {
  shrubDepth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: realTreeMaterial(1, { value: 0 }, 0).map, alphaTest: 0.3, side: THREE.DoubleSide });
  return shrubDepth;
}

/**
 * GLSL (needs realScans.ts SCAN_NOISE_GLSL): what a lawn's green is multiplied by at a point of the ground
 * (scene x and z): yellower and bluer patches some metres across, dry straw-coloured ones, and trodden ones worn
 * to the soil (`bare`: how worn, 0..1). The lawn (surfaceDetail.ts) and the grass standing on it both take it.
 */
export const LAWN_GLSL = `
vec3 lawnPatch(vec2 p, out float bare) {
  float a = scanNoise(p / 5.3 + 11.0) * 0.6 + scanNoise(p / 1.9 + 4.0) * 0.4;
  float b = scanNoise(p / 13.0 + 2.0) * 0.7 + scanNoise(p / 3.7 + 23.0) * 0.3;
  // (The lawn's own green is a grey blue-green; a lawn in the sun is a yellow green, here warmer, there cooler.)
  vec3 k = mix(vec3(1.34, 1.12, 0.66), vec3(1.04, 1.04, 0.86), smoothstep(0.25, 0.75, a)) * (0.72 + 0.56 * b);
  float dry = smoothstep(0.50, 0.68, scanNoise(p / 9.1 + 53.0) * 0.7 + scanNoise(p / 2.9 + 7.0) * 0.3);
  k = mix(k, vec3(1.62, 1.24, 0.66), dry * 0.7);
  // (Worn through: patches a metre or three across, their outline ragged down to a hand's width and frayed into
  // the grass, the soil's own grey brown.)
  vec2 q = p + 1.4 * vec2(scanNoise(p / 2.3 + 71.0), scanNoise(p / 2.3 + 37.0));
  float worn = scanNoise(q / 6.1 + 31.0) * 0.5 + scanNoise(q / 1.5 + 17.0) * 0.26 + scanNoise(p / 0.4 + 3.0) * 0.16 + scanNoise(p / 0.11 + 5.0) * 0.08;
  bare = smoothstep(0.585, 0.66, worn);
  return mix(k, vec3(0.86, 0.56, 0.48) * (0.85 + 0.3 * scanNoise(p / 0.25 + 9.0)), bare * 0.9);
}`;

/** A square of lawn's grass is built together (m). */
const TUFT_CHUNK = 16;
/** The lawn is looked up on a grid this fine when a square is built (m). */
const TUFT_CELL = 0.25;
/**
 * Two kinds of grass. The fine: short thin blades all over the lawn, a tuft to every quarter metre, standing only
 * near the camera (the lawn's own grain takes over beyond). The clumps: taller, in drifts on the lawn and all
 * along its edges, seen further off. Each shrinks to nothing over the further half of its reach.
 */
const FINE = { far: 15, step: 0.2, blades: 6, spread: 0.11, tall: [0.06, 0.11], wide: [0.0035, 0.006], root: 0.7, tip: 1.1 } as const;
const CLUMP = { far: 42, step: 0.4, blades: 9, spread: 0.05, tall: [0.08, 0.16], wide: [0.0045, 0.008], root: 0.62, tip: 1.1 } as const;
type Kind = typeof FINE | typeof CLUMP;
/** Round a tree's foot the grass is thicker, longer and darker out to this far (m). */
const ROOT = 1.1;
/** The strip of bare soil where a lawn meets paving or a kerb: blobs this big (m), a little under the paving's edge. */
const SOIL = [0.09, 0.17] as const;

/** What the lawn's grass needs of the terrain. */
interface TuftGround {
  heightAt(x: number, y: number): number;
}
interface Ring { p: ArrayLike<number>; hl?: ArrayLike<number>[] }

/**
 * Writes `value` into the cells of a w × w grid (cell TUFT_CELL, its first cell's middle at ox, oy) whose middles lie
 * inside any of the polygons (their holes left out): each polygon's edges crossing a row found once, the row filled
 * between them.
 */
function fill(polys: Ring[], grid: Uint8Array, w: number, ox: number, oy: number, value: number): void {
  const yTop = oy + (w - 1) * TUFT_CELL, xs: number[] = [], edges: number[] = [];
  for (const g of polys) {
    edges.length = 0;
    for (const p of [g.p, ...(g.hl ?? [])]) {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if (Math.max(p[i + 1], p[j + 1]) < oy || Math.min(p[i + 1], p[j + 1]) > yTop) continue;
        edges.push(p[j], p[j + 1], p[i], p[i + 1]);
      }
    }
    if (!edges.length) continue;
    for (let r = 0; r < w; r++) {
      const y = oy + r * TUFT_CELL;
      xs.length = 0;
      for (let e = 0; e < edges.length; e += 4) {
        const ya = edges[e + 1], yb = edges[e + 3];
        if (ya > y !== yb > y) xs.push(edges[e] + ((y - ya) / (yb - ya)) * (edges[e + 2] - edges[e]));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - ox) / TUFT_CELL)), i1 = Math.min(w - 1, Math.floor((xs[k + 1] - ox) / TUFT_CELL));
        for (let i = i0; i <= i1; i++) grid[r * w + i] = value;
      }
    }
  }
}

/** Polygons by the squares their bounds touch. */
function binned(polys: Ring[], cell: number): Map<string, Ring[]> {
  const grid = new Map<string, Ring[]>();
  for (const g of polys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < g.p.length; i += 2) { x0 = Math.min(x0, g.p[i]); x1 = Math.max(x1, g.p[i]); y0 = Math.min(y0, g.p[i + 1]); y1 = Math.max(y1, g.p[i + 1]); }
    for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
      for (let cy = Math.floor(y0 / cell); cy <= Math.floor(y1 / cell); cy++) {
        const key = `${cx},${cy}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key)!.push(g);
      }
    }
  }
  return grid;
}

/**
 * One tuft: blades leaning out from a root, each a narrow strip in two lengths, bending over and drawn to a point,
 * darker at the root; normals up, so it takes the light as the lawn under it does.
 */
function tuftGeometry(kind: Kind, seed: number): THREE.BufferGeometry {
  const rnd = rng(seed), pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (let i = 0; i < kind.blades; i++) {
    const az = rnd() * 6.28, r = rnd() * kind.spread, lean = 0.35 + rnd() * 0.85;
    const h = kind.tall[0] + rnd() * (kind.tall[1] - kind.tall[0]), w = kind.wide[0] + rnd() * (kind.wide[1] - kind.wide[0]);
    const bx = Math.cos(az) * r, bz = Math.sin(az) * r, out = rnd() * 6.28, turn = out + 1.57 + (rnd() - 0.5) * 0.8;
    const cx = Math.cos(turn), cz = Math.sin(turn), ox = Math.cos(out), oz = Math.sin(out);
    // Upright at first, then over: the middle a third of the lean out, the tip all of it.
    const mh = h * 0.58, md = Math.sin(lean) * h * 0.22, td = Math.sin(lean) * h * 1.05, th = h * (0.58 + 0.42 * Math.cos(lean * 1.25));
    const B0 = [bx - cx * w, 0, bz - cz * w], B1 = [bx + cx * w, 0, bz + cz * w];
    const M0 = [bx + ox * md - cx * w * 0.7, mh, bz + oz * md - cz * w * 0.7], M1 = [bx + ox * md + cx * w * 0.7, mh, bz + oz * md + cz * w * 0.7];
    const T = [bx + ox * td, th, bz + oz * td];
    // (Green blades and yellowing ones mixed.)
    const light = 0.86 + rnd() * 0.28, warm = (rnd() - 0.62) * 0.3;
    const mid = (kind.root + kind.tip) / 2 + 0.06;
    for (const [q, k] of [[B0, kind.root], [B1, kind.root], [M1, mid], [B0, kind.root], [M1, mid], [M0, mid], [M0, mid], [M1, mid], [T, kind.tip]] as [number[], number][]) {
      pos.push(q[0], q[1], q[2]);
      nor.push(0, 1, 0);
      col.push(light * k * (1 + warm + (k > 1 ? 0.05 : 0)), light * k, light * k * (1 - warm));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** The lawn's material given the grass's vertex shader: each tuft set at its place, turned, sized, coloured as the lawn is there. */
function tuftMaterial(material: THREE.Material, kind: Kind, noiseGlsl: string): THREE.Material {
  material.onBeforeCompile = (shader) => {
    // (The lamps' light on the ground after dark and the rain's darkening, as the lawn under it has them: surfaceDetail.ts groundDetail.)
    Object.assign(shader.uniforms, lampGroundUniforms());
    shader.uniforms.uWet = WET;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 tuft;\nvarying vec3 vTuftK;\nvarying vec2 vGroundXZ;\n${noiseGlsl}${LAWN_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // (tuft.w: 1000 if it is the darker grass round a tree's foot; how it is turned in its tens, a 64th of a
        // turn each; its size in its units.)
        float deep = step(1000.0, tuft.w), code = tuft.w - deep * 1000.0;
        float ang = floor(code / 10.0) * 0.0982, size = mod(code, 10.0);
        float cs = cos(ang), sn = sin(ang), bare;
        vTuftK = lawnPatch(tuft.xz, bare) * (1.0 - 0.26 * deep);
        vGroundXZ = tuft.xz;
        float fade = 1.0 - smoothstep(${(kind.far * 0.45).toFixed(1)}, ${kind.far.toFixed(1)}, distance(cameraPosition, tuft.xyz));
        transformed.xz = mat2(cs, sn, -sn, cs) * transformed.xz;
        // (Taller more than wider; on worn ground none.)
        transformed *= vec3(sqrt(size), size, sqrt(size)) * fade * (1.0 - smoothstep(0.15, 0.7, bare));
        transformed += tuft.xyz;
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTuftK;\nvarying vec2 vGroundXZ;\nuniform float uWet;\n${LAMP_GROUND_HEAD}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTuftK * (1.0 - 0.3 * uWet);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${lampGroundLine()}`)
      // (Both faces of a blade lit as the lawn is, from above: the back of one is not in the dark.)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );');
  };
  material.customProgramCacheKey = () => `lawn-tufts-${kind.far}`;
  return material;
}

/**
 * The grass standing on the lawns (WorldData.green, the parks' kind), built square by square as the camera comes
 * within reach, a slice a frame, and dropped behind it, so the town's 66 ha of lawn cost nothing until walked by.
 * Grass stands only where the lawn is what is seen: inside a lawn's outline, the ground at its own level there (no
 * street, pavement, water, floor or mound over it, by the terrain), off the buildings and the paved squares, and a
 * hand's width in from all of those. Along such an edge, where a mower doesn't get, the grass is thick and long, and
 * right at it lies a ragged strip of bare soil; round the trees' feet (`trees`: x, y pairs) it is thick and darker.
 * `material`: makes a lit surface of the given colour (as ground.ts's lawn, for the tier); `noiseGlsl`: realScans.ts
 * SCAN_NOISE_GLSL. Returns a group to hang in the scene: it looks after itself from then on (a mesh in it that is
 * always drawn calls the builder with the camera).
 */
export function lawnTufts(lawns: Ring[], solid: Ring[], trees: number[], ground: TuftGround, material: (color: THREE.ColorRepresentation, flat: boolean) => THREE.Material, lawnColor: THREE.Color, level: number, noiseGlsl: string): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lawn-tufts';
  const lawnAt = binned(lawns, TUFT_CHUNK), solidAt = binned(solid, TUFT_CHUNK);
  const treesAt = new Map<string, number[]>();
  for (let i = 0; i + 1 < trees.length; i += 2) {
    for (let cx = Math.floor((trees[i] - ROOT) / TUFT_CHUNK); cx <= Math.floor((trees[i] + ROOT) / TUFT_CHUNK); cx++) {
      for (let cy = Math.floor((trees[i + 1] - ROOT) / TUFT_CHUNK); cy <= Math.floor((trees[i + 1] + ROOT) / TUFT_CHUNK); cy++) {
        const key = `${cx},${cy}`;
        if (!treesAt.has(key)) treesAt.set(key, []);
        treesAt.get(key)!.push(trees[i], trees[i + 1]);
      }
    }
  }
  const kinds = [FINE, CLUMP].map((kind, i) => ({ kind, base: tuftGeometry(kind, 4177 + i * 131), material: tuftMaterial(material(lawnColor, false), kind, noiseGlsl) }));
  // (The soil's strip lies flat on the lawn, a hair over it.)
  const soilMaterial = material('#ffffff', true);

  const N = Math.round(TUFT_CHUNK / TUFT_CELL), PAD = 4, W = N + PAD * 2;
  const mask = new Uint8Array(W * W);
  /** Builds a square's grass: fine, clumps, the soil's strip (null: no lawn to be seen in it). */
  function* build(cx: number, cy: number): Generator<void, [string, THREE.Mesh[] | null]> {
    const key = `${cx},${cy}`, mine = lawnAt.get(key);
    if (!mine) return [key, null];
    const x0 = cx * TUFT_CHUNK, y0 = cy * TUFT_CHUNK;
    // The lawns' outlines filled into the grid row by row, the buildings and paved squares cut out of it again, and
    // then the terrain asked only where lawn is left. (The grid is every square's: nothing else is built meanwhile.)
    mask.fill(0);
    const ox = x0 - (PAD - 0.5) * TUFT_CELL, oy = y0 - (PAD - 0.5) * TUFT_CELL;
    fill(mine, mask, W, ox, oy, 1);
    yield;
    fill(solidAt.get(key) ?? [], mask, W, ox, oy, 0);
    yield;
    let any = false;
    for (let j = 0; j < W; j++) {
      for (let i = 0; i < W; i++) {
        if (!mask[j * W + i]) continue;
        const h = ground.heightAt(ox + i * TUFT_CELL, oy + j * TUFT_CELL);
        if (h > -0.01 && h < 0.02) any = true;
        else mask[j * W + i] = 0;
      }
      if (j % 4 === 3) yield;
    }
    if (!any) return [key, null];
    const lawn = (i: number, j: number) => mask[(j + PAD) * W + i + PAD] === 1;
    const roots = treesAt.get(key) ?? [];
    const rnd = rng(cx * 73856.1 + cy * 19349.7 + 5);
    const meshes: THREE.Mesh[] = [];
    for (const { kind, base, material: m } of kinds) {
      const out: number[] = [];
      const steps = Math.round(TUFT_CHUNK / kind.step), step = TUFT_CHUNK / steps;
      for (let a = 0; a < steps; a++) {
        for (let b = 0; b < steps; b++) {
          const px = (a + 0.5) * step, py = (b + 0.5) * step, i = Math.floor(px / TUFT_CELL), j = Math.floor(py / TUFT_CELL);
          const dice = rnd();
          let clear = true, edge = false, root = false;
          for (let dj = -1; dj <= 1 && clear; dj++) for (let di = -1; di <= 1; di++) if (!lawn(i + di, j + dj)) { clear = false; break; }
          if (!clear) continue;
          for (const [di, dj] of RING) if (!lawn(i + di, j + dj)) { edge = true; break; }
          for (let t = 0; t < roots.length; t += 2) if (Math.hypot(roots[t] - x0 - px, roots[t + 1] - y0 - py) < ROOT) { root = true; break; }
          // (Clumps in drifts: thick over some metres of lawn, hardly any over the next.)
          const drifted = drift(x0 + px, y0 + py, 2.6, 7) ** 2;
          // (Along an edge, where the mower's wheels don't reach, and round a tree: the fine grass twice as thick and
          // longer, clumps one to three a step.)
          const rough = edge || root;
          for (let n = kind === FINE ? (rough ? 2 : dice < 0.92 ? 1 : 0) : rough ? 1 + Math.floor(dice * 2.6) : dice < 0.02 + 0.5 * drifted ? 1 + Math.floor(rnd() * 2) : 0; n > 0; n--) {
            const reach = kind === FINE ? step : step * 2.4;
            const x = x0 + px + (rnd() - 0.5) * reach, y = y0 + py + (rnd() - 0.5) * reach;
            const size = kind === FINE ? (rough ? 1.1 + rnd() * 0.8 : 0.7 + rnd() * 0.7) : rough ? 0.7 + rnd() * rnd() * 1.4 : 0.8 + rnd() * rnd() * 1.4;
            out.push(x, level, -y, (root ? 1000 : 0) + Math.floor(rnd() * 64) * 10 + size);
          }
        }
        if (a % 8 === 7) yield;
      }
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', base.getAttribute('position'));
      g.setAttribute('normal', base.getAttribute('normal'));
      g.setAttribute('color', base.getAttribute('color'));
      g.setAttribute('tuft', new THREE.InstancedBufferAttribute(new Float32Array(out), 4));
      g.instanceCount = out.length / 4;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + TUFT_CHUNK / 2, level, -(y0 + TUFT_CHUNK / 2)), TUFT_CHUNK * 0.75);
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.visible = g.instanceCount > 0;
      mesh.userData.tufts = g.instanceCount;
      meshes.push(mesh);
      yield;
    }
    // The soil along the lawn's edges: at every cell side where lawn meets what is not, a ragged blob lying half under
    // the other side (the paving stands over it, so what shows is a hand's width of soil, here wider, there gone).
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!lawn(i, j)) continue;
        for (const [di, dj] of SIDES) {
          if (lawn(i + di, j + dj) || rnd() < 0.12) continue;
          const bx = x0 + (i + 0.5 + di * (0.5 + 0.2 * rnd()) + dj * (rnd() - 0.5) * 0.8) * TUFT_CELL, by = y0 + (j + 0.5 + dj * (0.5 + 0.2 * rnd()) + di * (rnd() - 0.5) * 0.8) * TUFT_CELL;
          const r = SOIL[0] + rnd() * (SOIL[1] - SOIL[0]), turn = rnd() * 6.28, tone = 0.8 + rnd() * 0.3, y = level + 0.004 + rnd() * 0.003;
          const rim: number[][] = [];
          for (let q = 0; q < 6; q++) { const an = turn + q * 1.047, rr = r * (0.6 + rnd() * 0.6); rim.push([bx + Math.cos(an) * rr, by + Math.sin(an) * rr]); }
          for (let q = 0; q < 6; q++) {
            const a = rim[q], b = rim[(q + 1) % 6];
            pos.push(bx, y, -by, b[0], y, -b[1], a[0], y, -a[1]);
            for (let v = 0; v < 3; v++) { nor.push(0, 1, 0); col.push(0.33 * tone, 0.25 * tone, 0.17 * tone); }
          }
        }
      }
      if (j % 16 === 15) yield;
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, soilMaterial);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      meshes.push(mesh);
    }
    return [key, meshes];
  }

  const live = new Map<string, THREE.Mesh[] | null>();
  GREENS.tufts = 0;
  GREENS.tuftSquares = 0;
  const count = (meshes: THREE.Mesh[]) => meshes.reduce((n, m) => n + ((m.userData.tufts as number | undefined) ?? 0), 0);
  const reach = CLUMP.far + TUFT_CHUNK * 0.75, span = Math.ceil(reach / TUFT_CHUNK);
  const jobs = slicer<[string, THREE.Mesh[] | null]>('tuftMs');
  group.add(ticker((camera) => {
    const px = camera.position.x, py = -camera.position.z;
    const ccx = Math.floor(px / TUFT_CHUNK), ccy = Math.floor(py / TUFT_CHUNK);
    const away = (cx: number, cy: number) => Math.hypot((cx + 0.5) * TUFT_CHUNK - px, (cy + 0.5) * TUFT_CHUNK - py);
    for (const [key, meshes] of live) {
      const [cx, cy] = key.split(',').map(Number), d = away(cx, cy);
      // (The fine grass is drawn only in the squares it can be seen in.)
      if (meshes?.length) meshes[0].visible = d < FINE.far + TUFT_CHUNK * 0.75 && (meshes[0].userData.tufts as number) > 0;
      if (d < reach + TUFT_CHUNK) continue;
      live.delete(key);
      if (!meshes?.length) continue;
      GREENS.tufts -= count(meshes);
      GREENS.tuftSquares--;
      for (const mesh of meshes) {
        group.remove(mesh);
        // (Only the square's own buffers: the blades are every square's.)
        mesh.geometry.dispose();
      }
    }
    if (!jobs.busy()) {
      // The nearest square not yet looked at.
      let best: [number, number] | null = null, bestD = reach;
      for (let cx = ccx - span; cx <= ccx + span; cx++) {
        for (let cy = ccy - span; cy <= ccy + span; cy++) {
          const key = `${cx},${cy}`;
          if (live.has(key) || !lawnAt.has(key)) continue;
          const d = away(cx, cy);
          if (d < bestD) { bestD = d; best = [cx, cy]; }
        }
      }
      if (best) { live.set(`${best[0]},${best[1]}`, []); jobs.start(build(best[0], best[1])); }
    }
    const made = jobs.step();
    if (!made) return;
    const [key, meshes] = made;
    if (!live.has(key)) { for (const mesh of meshes ?? []) mesh.geometry.dispose(); return; }
    live.set(key, meshes);
    if (!meshes) return;
    GREENS.tufts += count(meshes);
    GREENS.tuftSquares++;
    group.add(...meshes);
  }));
  return group;
}
/** The cells looked at round a tuft's own for a lawn's edge: three cells off, eight ways. */
const RING = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]] as const;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
