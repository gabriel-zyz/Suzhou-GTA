import * as THREE from 'three';
import type { SignLook, WorldData } from './types';
import { batchStatic, releaseCanvasAfterUpload } from './meshBuilder';
import { noteTexture } from './textureSize';
import { NIGHT } from './night';
import { LEGACY, boardColor, paintBoards, type BoardJob } from './signPaint';
import { SIGN_WEAR, signAge, signSun, signTone, signWearShader } from './signWear';

export { drawBoard, logo } from './signPaint';

// Shop signboards, drawn after the 店面规范 (scripts/lib/shopfronts.mjs, docs/shopfront-standard.html):
// each sign's look gives the board colour, the letters' colour and face, a second line in Chinese or
// English, a logo, and the layout. Every independent shop has a name of its own, so there are far too
// many boards for one texture: near the camera each 48 m cell of the map gets an atlas of its boards
// drawn in full, built as the camera comes close and freed as it leaves; further off every board is
// a plain quad in its colour. The few big names high on buildings (malls, the station) are drawn once
// and always shown.

/** Pixels per board height in the near atlases, and the atlases' width. */
const ROW_H = 64;
const PAD = 3;
const ATLAS_W = 1024;
const MAX_ATLAS_H = 2048;
const CELL = 48;
/** Cells within this distance of the camera (m, to the cell's edge) get their boards drawn; beyond FREE they are freed. */
const NEAR = 110;
const FREE = 150;
/** How long (ms) a frame may spend drawing boards. */
const BUDGET = 5;
/** The near boards sit this much (m) proud of the far quads they cover. */
const LIFT = 0.015;
/** A board with a colour is a box this thick (m): its front stands out from the wall, its four edges in its own colour (ISSUES B96). */
const THICK = 0.1;
/** How far a coloured board's letters stand off its face (m), on their own quad (B102). */
const STANDOFF = 0.02;
/** Boards at least this tall (m) are big names on a building, seen from afar: always drawn in full. */
const BIG = 1.5;

/**
 * A shop's blade sign (a lightbox hung out from the wall, the shop's name down it: streetscape.mjs, ISSUES B96) is not
 * shown: every shop that has one has its board over the door, and one sign a shop is enough (the user, 11-27: 「已经有横的
 * 招牌就不要再在墙上挂竖的招牌了」). The records stay in the map data; nothing is drawn, lit or reflected for them, in
 * either picture. The boards upstairs (`up`, another business's, lettered downwards over the shop's own board) go
 * the same way (the user, 11-28: 「横招牌上面又搭了一块竖招牌很丑，把竖招牌去掉」). One place apart: 太监弄's restaurants
 * keep their board and also hang a tall old-name sign from the upper floors, as the lane's photos have them (the user,
 * 12-08; drawn by taijian.ts, not from these records).
 */
const hidden = (look: SignLook | undefined): boolean => !!look?.blade || !!look?.up;

interface Cell {
  x0: number;
  y0: number;
  signs: number[];
  mesh: THREE.Mesh | null;
  queued: boolean;
  /** The worker's job painting its boards (0: none): a later answer for another job is dropped. */
  pending?: number;
}

/**
 * Where each shop sign's light falls on a wet street at night (ISSUES B82), for the reflections
 * (lampPools.ts SignStreaks): in front of the board's middle, its width, the colour it glows.
 */
export function signGlows(world: WorldData): { x: number; y: number; nx: number; ny: number; w: number; color: THREE.Color }[] {
  const s = world.signs ?? [], looks = world.signLooks?.length ? world.signLooks : LEGACY, out = [];
  for (let i = 0; i + 7 < s.length; i += 8) {
    const [xl, yl, xr, yr, , height, look] = s.slice(i, i + 7);
    const w = Math.hypot(xr - xl, yr - yl);
    if (w < 0.5 || height >= BIG || hidden(looks[look])) continue;
    const L = looks[look] ?? LEGACY[0];
    // The board's colour, or the letters' for letters on the wall; gold and steel as their light.
    const c = boardColor(L) ?? (L.ink === 'gold' ? '#e8c46a' : L.ink === 'steel' ? '#dde3e8' : L.ink);
    // Facing it, its left end is on the left: the street is to (dy, -dx).
    // (Under the real look the boards are toned down, signWear.ts: their light on the wet street half as much.)
    const color = signTone(new THREE.Color(c), signAge((xl + xr) / 2, (yl + yr) / 2, s[i + 7])[0], 0.5);
    out.push({ x: (xl + xr) / 2, y: (yl + yr) / 2, nx: (yr - yl) / w, ny: -(xr - xl) / w, w, color });
  }
  return out;
}

export class Signs {
  readonly group = new THREE.Group();
  private readonly s: number[];
  private readonly texts: string[];
  private readonly looks: SignLook[];
  private readonly cells: Cell[] = [];
  private readonly queue: Cell[] = [];
  private readonly nearMaterial: THREE.MeshLambertMaterial;
  private timer = 0;

  constructor(world: WorldData, private readonly anisotropy: number) {
    this.group.name = 'signs';
    this.s = world.signs ?? [];
    this.texts = world.signTexts ?? [];
    this.looks = world.signLooks?.length ? world.signLooks : LEGACY;
    this.nearMaterial = new THREE.MeshLambertMaterial({ emissive: 0xffffff, emissiveIntensity: 0.28,
      // Free-standing letters: the wall shows between them.
      alphaTest: 0.5,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });

    // Cells, and the far quads in tiles of 8 x 8 cells.
    const cells = new Map<string, Cell>();
    const tiles = new Map<string, { pos: number[]; col: number[]; uv: number[]; age: number[] }>();
    const color = new THREE.Color();
    const big: number[] = [];
    for (let i = 0; i + 7 < this.s.length; i += 8) {
      const [xl, yl, xr, yr, bottom, height, look] = this.s.slice(i, i + 7);
      if (Math.hypot(xr - xl, yr - yl) < 0.2) continue;
      const L0 = this.looks[look];
      if (hidden(L0)) continue;
      // (Blades and the boards upstairs are drawn in the cells whatever their height: ISSUES B96.)
      if (height >= BIG && !L0?.blade && !L0?.up) {
        big.push(i);
        continue;
      }
      const mx = (xl + xr) / 2, my = (yl + yr) / 2;
      const kx = Math.floor(mx / CELL), ky = Math.floor(my / CELL);
      const key = `${kx},${ky}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { x0: kx * CELL, y0: ky * CELL, signs: [], mesh: null, queued: false }));
      cell.signs.push(i);
      const flat = boardColor(this.looks[look] ?? LEGACY[2]);
      if (!flat) continue;
      const tkey = `${Math.floor(kx / 8)},${Math.floor(ky / 8)}`;
      let tile = tiles.get(tkey);
      if (!tile) tiles.set(tkey, (tile = { pos: [], col: [], uv: [], age: [] }));
      // A touch brighter: the near boards glow a little (emissive), the far ones do not. (Weathered, signWear.ts, the
      // far ones glow as the near ones do, in the shader, and keep their own colour here.)
      // (Without the weathering the colour is as it always was: taken to linear twice over, so darker and deeper than
      // the near board's, an old slip left alone in the old picture.)
      if (SIGN_WEAR > 0) color.set(flat);
      else color.set(flat).convertSRGBToLinear().multiplyScalar(1.15);
      const top = bottom + height;
      const from = tile.pos.length;
      tile.pos.push(xl, bottom, -yl, xr, bottom, -yr, xr, top, -yr, xl, bottom, -yl, xr, top, -yr, xl, top, -yl);
      for (let k = 0; k < 6; k++) tile.col.push(color.r, color.g, color.b);
      if (SIGN_WEAR > 0) this.wear(i, tile.pos, from, tile.uv, tile.age);
    }
    this.cells = [...cells.values()];
    const farMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    litAtNight(farMaterial, true);
    for (const tile of tiles.values()) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(tile.pos, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(tile.col, 3));
      if (SIGN_WEAR > 0) {
        geometry.setAttribute('aSignUv', new THREE.Float32BufferAttribute(tile.uv, 4));
        geometry.setAttribute('aSignAge', new THREE.Float32BufferAttribute(tile.age, 4));
      }
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, farMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (big.length) this.build({ x0: 0, y0: 0, signs: big, mesh: null, queued: false }, true);
    // The far tiles, one draw (meshBuilder.ts batchStatic, ISSUES F21); the near cells' boards, each on
    // its own atlas, come and go as meshes of their own (`c.mesh`) and aren't touched.
    batchStatic(this.group);
    console.info(`[signs] ${this.s.length / 8} signs (${this.texts.length} names, ${this.looks.length} looks) in ${this.cells.length} cells, ${big.length} big ones always drawn`);
  }

  /**
   * What the weathering (signWear.ts) needs at each vertex of sign `i` laid in `pos` from `from` on: where it is on the
   * board (metres along from the left end, metres down from the top, the board's height), and the board's own age,
   * how far it faces the sun and a number of its own. The same for a board's far quad, its near face, its letters
   * and its edges, so the marks sit in the same places whichever is drawn.
   */
  private wear(i: number, pos: number[], from: number, uv: number[], age: number[], letters = false): void {
    const [xl, yl, xr, yr, bottom, height, , text] = this.s.slice(i, i + 8);
    const w = Math.hypot(xr - xl, yr - yl), ux = (xr - xl) / w, uy = (yr - yl) / w, top = bottom + height;
    const look = this.looks[this.s[i + 6]];
    let [a, seed] = signAge((xl + xr) / 2, (yl + yr) / 2, text), sun = signSun(-ux);
    // (精气旺座舞厅's board is painted after the user's photo, weathering and all, B121: left as it is, age -1. Timber
    // and lacquer boards keep most of their colour, sun + 2: they gather dirt but don't go grey as printed film does.)
    if (look?.lay === 'dance') a = -1;
    else if (look?.bg === 'wood' || look?.bg === 'lacquer') sun += 2;
    for (let k = from; k < pos.length; k += 3) {
      uv.push(Math.min(w, Math.max(0, (pos[k] - xl) * ux + (-pos[k + 2] - yl) * uy)), Math.min(height, Math.max(0, top - pos[k + 1])), height, w);
      // (`letters`: the second quad, vertices 6–11, is the letters standing off the face, which weather less.)
      const n = (k - from) / 3;
      age.push(a, sun, seed, letters && n >= 6 && n < 12 ? 1 : 0);
    }
  }

  /** Draws the boards of the cells coming into reach, a few each frame, and frees those left behind. */
  update(dt: number, camera: THREE.Camera): void {
    const x = camera.position.x, y = -camera.position.z;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.25;
      for (const c of this.cells) {
        const dx = Math.max(c.x0 - x, 0, x - c.x0 - CELL), dy = Math.max(c.y0 - y, 0, y - c.y0 - CELL);
        const d = Math.hypot(dx, dy);
        if (d < NEAR && !c.mesh && !c.queued && !c.pending) {
          c.queued = true;
          this.queue.push(c);
        } else if (d > FREE && c.mesh) this.free(c);
        else if (d > FREE && c.pending) c.pending = 0;
      }
      const dist = (c: Cell) => Math.hypot(c.x0 + CELL / 2 - x, c.y0 + CELL / 2 - y);
      this.queue.sort((a, b) => dist(a) - dist(b));
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < BUDGET) {
      const c = this.queue.shift()!;
      c.queued = false;
      const dx = Math.max(c.x0 - x, 0, x - c.x0 - CELL), dy = Math.max(c.y0 - y, 0, y - c.y0 - CELL);
      if (Math.hypot(dx, dy) < FREE) this.build(c);
    }
  }

  private free(c: Cell): void {
    const mesh = c.mesh!;
    this.group.remove(mesh);
    mesh.geometry.dispose();
    const material = mesh.material as THREE.MeshLambertMaterial;
    material.map?.dispose();
    material.dispose();
    c.mesh = null;
  }

  /** Lays out a cell's boards and their quads; letters them in the worker, or here at once if `now`. */
  private build(c: Cell, now = false): void {
    const s = this.s;
    // Lay the boards out in rows (one per distinct board), then size the atlas to fit.
    const boards = new Map<string, { look: SignLook; text: string; w: number; x: number; y: number }>();
    const of: string[] = [];
    let rowH = ROW_H;
    // (The big names' one atlas is twice as wide: the rooftop names, B101, would not fit at full size.)
    const W = now ? ATLAS_W * 2 : ATLAS_W;
    const layout = () => {
      let cx = PAD, cy = PAD;
      for (const b of boards.values()) {
        b.w = Math.min(W - PAD * 2, Math.max(rowH, Math.round(rowH * b.w)));
        if (cx + b.w + PAD > W) { cx = PAD; cy += rowH + PAD * 2; }
        b.x = cx;
        b.y = cy;
        cx += b.w + PAD * 2;
      }
      return cy + rowH + PAD;
    };
    for (const i of c.signs) {
      const look = this.looks[s[i + 6]] ?? LEGACY[2];
      const text = this.texts[s[i + 7]] ?? '';
      // A board lettered downwards lies along its atlas row.
      const across = Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) / s[i + 5];
      const aspect = look.lay === 'vertical' ? 1 / across : across;
      const key = `${s[i + 6]}|${text}|${aspect.toFixed(1)}`;
      if (!boards.has(key)) boards.set(key, { look, text, w: aspect, x: 0, y: 0 });
      of.push(key);
    }
    const aspects = new Map([...boards].map(([k, b]) => [k, b.w]));
    let height = layout();
    while (height > MAX_ATLAS_H && rowH > 24) {
      rowH = Math.round(rowH * 0.8);
      for (const [k, b] of boards) b.w = aspects.get(k)!;
      height = layout();
    }
    // (Twice as tall: the lower half holds each coloured board's letters alone, for the standoff quads, B102.)
    const H = Math.ceil(height / 4) * 4 * (now ? 1 : 2);
    const job: BoardJob = { id: ++this.jobId, width: W, height: H, rowH, boards: [...boards.values()] };

    const pos: number[] = [], nor: number[] = [], uv: number[] = [], wearUv: number[] = [], wearAge: number[] = [];
    c.signs.forEach((i, n) => {
      const b = boards.get(of[n])!;
      const from = pos.length;
      const [xl, yl, xr, yr, bottom, height] = s.slice(i, i + 6);
      const width = Math.hypot(xr - xl, yr - yl);
      // Outward normal is to the right of the left-to-right direction.
      const nx = (yr - yl) / width, nz = (xr - xl) / width;
      // A coloured board on the wall is a box (a lightbox, a lacquered board); letters on the wall, blades (two
      // faces back to back) and the big names stay flat.
      const boxed = !!boardColor(b.look) && !b.look.blade && !now;
      const lift = boxed ? THICK : LIFT;
      const lx = nx * lift, lz = nz * lift;
      const top = bottom + height;
      pos.push(
        xl + lx, bottom, -yl + lz, xr + lx, bottom, -yr + lz, xr + lx, top, -yr + lz,
        xl + lx, bottom, -yl + lz, xr + lx, top, -yr + lz, xl + lx, top, -yl + lz,
      );
      const u0 = b.x / W, u1 = (b.x + b.w) / W, v1 = 1 - b.y / H, v0 = 1 - (b.y + rowH) / H;
      // Corners bottom-left, bottom-right, top-right, bottom-left, top-right, top-left; a lettered-down
      // board's row runs from its top (u0) to its foot (u1), its left side along the row's foot (v0).
      if (b.look.lay === 'vertical') uv.push(u1, v0, u1, v1, u0, v1, u1, v0, u0, v1, u0, v0);
      else uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      for (let k = 0; k < 6; k++) nor.push(nx, 0, nz);
      if (!boxed) {
        if (SIGN_WEAR > 0) this.wear(i, pos, from, wearUv, wearAge);
        return;
      }
      // The letters once more on a quad two centimetres in front of the board (the atlas's lower half holds them
      // alone, signPaint.ts paintBoards): standing off it, as 发光字 do on their standoffs (ISSUES B102).
      if (b.look.lay !== 'vertical' && !b.look.roof) {
        const sx = nx * (lift + STANDOFF), sz = nz * (lift + STANDOFF);
        pos.push(
          xl + sx, bottom, -yl + sz, xr + sx, bottom, -yr + sz, xr + sx, top, -yr + sz,
          xl + sx, bottom, -yl + sz, xr + sx, top, -yr + sz, xl + sx, top, -yl + sz,
        );
        const lv1 = v1 - 0.5, lv0 = v0 - 0.5;
        uv.push(u0, lv0, u1, lv0, u1, lv1, u0, lv0, u1, lv1, u0, lv1);
        for (let k = 0; k < 6; k++) nor.push(nx, 0, nz);
      }
      // The four edges, from the wall out to the front, all in the colour of one pixel just inside the board's
      // left edge (its frame): top, bottom, and the two ends.
      const eu = (b.x + 2) / W, ev = 1 - (b.y + rowH / 2) / H;
      const ux = (xr - xl) / width, uz = -(yr - yl) / width;
      const edge = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, n: [number, number, number]) => {
        // The quad from (a) to (b) along the wall, then out by the lift: a, b, b + lift, a, b + lift, a + lift.
        pos.push(ax, ay, az, bx, by, bz, bx + lx, by, bz + lz, ax, ay, az, bx + lx, by, bz + lz, ax + lx, ay, az + lz);
        for (let k = 0; k < 6; k++) { uv.push(eu, ev); nor.push(n[0], n[1], n[2]); }
      };
      edge(xr, top, -yr, xl, top, -yl, [0, 1, 0]);
      edge(xl, bottom, -yl, xr, bottom, -yr, [0, -1, 0]);
      edge(xl, top, -yl, xl, bottom, -yl, [-ux, 0, -uz]);
      edge(xr, bottom, -yr, xr, top, -yr, [ux, 0, uz]);
      if (SIGN_WEAR > 0) this.wear(i, pos, from, wearUv, wearAge, b.look.lay !== 'vertical' && !b.look.roof);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (SIGN_WEAR > 0) {
      geometry.setAttribute('aSignUv', new THREE.Float32BufferAttribute(wearUv, 4));
      geometry.setAttribute('aSignAge', new THREE.Float32BufferAttribute(wearAge, 4));
    }
    geometry.computeBoundingSphere();
    // Lettered in the worker when there is one (the cell shows its plain far quads till then), or here.
    if (this.painter && !now) {
      c.pending = job.id;
      this.jobs.set(job.id, { c, geometry });
      this.painter.postMessage(job);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    paintBoards(canvas.getContext('2d')!, job);
    this.attach(c, geometry, releaseCanvasAfterUpload(new THREE.CanvasTexture(canvas)));
  }

  private attach(c: Cell, geometry: THREE.BufferGeometry, texture: THREE.Texture): void {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.anisotropy;
    const material = this.nearMaterial.clone();
    material.map = texture;
    material.emissiveMap = texture;
    litAtNight(material, false);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    c.mesh = mesh;
  }

  /** The worker painting the boards off the main thread (signWorker.ts), when the browser has one. */
  private painter: Worker | null = null;
  private jobId = 0;
  private readonly jobs = new Map<number, { c: Cell; geometry: THREE.BufferGeometry }>();

  /**
   * Letters the boards in a worker from now on rather than on the main thread, where it took some
   * 40 ms a second of walking about (ISSUES F18). Not for the checks, which count the boards drawn
   * straight away. Should the worker fail, they're lettered here again.
   */
  paintOffThread(): void {
    if (this.painter || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
    try {
      this.painter = new Worker(new URL('./signWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      return;
    }
    this.painter.onmessage = (e: MessageEvent<{ id: number; bitmap: ImageBitmap }>) => {
      const { id, bitmap } = e.data, job = this.jobs.get(id);
      this.jobs.delete(id);
      if (!job || job.c.pending !== id) {
        bitmap.close();
        job?.geometry.dispose();
        return;
      }
      job.c.pending = 0;
      const texture = new THREE.Texture(bitmap);
      // (Upside down already: a bitmap isn't flipped on upload.) Let go of once on the graphics card,
      // after the low tier has halved it if it does (textureSize.ts).
      texture.flipY = false;
      texture.onUpdate = () => {
        (texture as { image: unknown }).image = { width: 1, height: 1, data: new Uint8Array(4) };
        bitmap.close();
        texture.onUpdate = null;
      };
      texture.needsUpdate = true;
      noteTexture(texture);
      this.attach(job.c, job.geometry, texture);
    };
    this.painter.onerror = () => {
      // Back to lettering here: the cells waiting are taken up again.
      this.painter?.terminate();
      this.painter = null;
      for (const { c, geometry } of this.jobs.values()) {
        c.pending = 0;
        geometry.dispose();
      }
      this.jobs.clear();
    };
  }
}

/**
 * Signboards light up after dark (art-style「昼夜」: 招牌字亮, ISSUES B55): a near board's glow (its own
 * picture) about three times as strong; a far one, a flat colour, glows in that colour.
 */
function litAtNight(material: THREE.MeshLambertMaterial, far: boolean): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = NIGHT;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;');
    // (Toned down and weathered under the real look, signWear.ts: far and near then glow by the same rule.)
    const worn = SIGN_WEAR > 0 ? signWearShader(shader, far) : '';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <emissivemap_fragment>', far && !worn
        ? '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * uNight * 0.8;'
        : `#include <emissivemap_fragment>${worn}\ntotalEmissiveRadiance *= 1.0 + uNight * 2.2;`);
    // The lettering stands a centimetre proud of a near board (发光字, ISSUES B102): the picture's brightness is the
    // height, its screen derivatives tilt the normal, so the sun catches the letters' edges; faded where a board is
    // a few pixels across, so nothing shimmers far off.
    if (!far) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float signH = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 0.01;
        vec3 sp = -vViewPosition;
        vec3 dsx = dFdx(sp), dsy = dFdy(sp);
        float px = max(length(dsx), 1e-5);
        float signK = 1.0 - smoothstep(0.02, 0.06, px);
        vec2 dH = vec2(dFdx(signH), dFdy(signH)) * signK;
        vec3 sx = dsx / px, sy = normalize(dsy);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        vec3 grad = clamp(sign(det) * (dH.x * r1 + dH.y * r2) / px, -2.0, 2.0);
        normal = normalize(abs(det) * normal - grad);
      }`);
  };
  material.customProgramCacheKey = () => `${far ? 'sign-far-night' : 'sign-near-night'}${SIGN_WEAR > 0 ? '-worn2' : ''}`;
}
