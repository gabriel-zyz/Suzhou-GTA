import * as THREE from 'three';
import { BODY, SHIN, THIGH } from './body';

// People's bodies and Rocketbox HD avatars:
// - public/data/avatars.bin holds Mid (LOD 1, ~3400 tri) + Far (LOD 2, ~1150 tri) meshes for all 72 avatars,
//   drawn off ETC1S KTX2 sheets (avatars/sheets.json, scripts/bake-ktx2.mjs: 36 avatars a page, one BatchedMesh
//   a page for the near crowd and one for the far).
// - public/data/avatars/hd/<id>.bin + <id>.webp + <id>-ns.webp + <id>-mask.png stream on demand for the people
//   within figures.ts ULTRA_DISTANCE (at most two a frame), the last MAX_HD_LOADED kept on the graphics card.
//   Their textures are KTX2 (avatars/hd/<id>*.ktx2, transcoded in a worker; the WebP ones without a KTX2 loader,
//   decoded off the main thread) and sent to the card one a frame (ISSUES F23).
// - The player's own avatar has its HD mesh from the start (heroLod), with its KTX2 textures.

export const REGION = { torso: 0, upper: 1, fore: 2, hand: 3, thigh: 4, shin: 5, foot: 6, neck: 7, head: 8 } as const;
export const REGIONS = 9;

const JOINTS = ['hips', 'chest', 'head', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<string, number>;

const FIT = 0.96;

type V = [number, number, number];

export interface BodyDims {
  shoulder: THREE.Vector3;
  upLen: number;
  foLen: number;
  hipX: number;
  head: THREE.Vector3;
  skull: THREE.Vector3;
  neckTop: number;
}

export interface BodyShape {
  dims: BodyDims;
  lods: THREE.BufferGeometry[];
  bindInverse: THREE.Matrix4[];
  palm?: [THREE.Vector3, THREE.Vector3];
}

interface Lod { verts: number; tris: number; pos: number; nor: number; bones: number; weights: number; index: number; uv?: number; flex?: number }
interface Raw { name: string; joints: Record<string, V>; lods: Lod[] }

let bodies: Record<string, BodyShape> | null = null;
export const bodyShapes = (): Record<string, BodyShape> | null => bodies;

export interface AvatarHdBundle {
  geometry: THREE.BufferGeometry;
  atlas: THREE.Texture;
  ns: THREE.Texture;
  mask: THREE.Texture;
}

export interface AvatarShape extends BodyShape {
  id: string;
  head: string;
  slot2: 'hair' | 'acc' | 'none';
  atlas: THREE.Texture;
  mask: THREE.Texture;
  ns: THREE.Texture | null;
  average: Record<'top' | 'bottom' | 'shoes' | 'hair', [number, number, number]>;
  /** Fitted left and right eyeball centers in bind space (for live micro-saccade gaze). */
  eyeL: THREE.Vector3;
  eyeR: THREE.Vector3;
  /** On-demand Ultra-HD (LOD 0 + 1024px color + 1024px normal/specular + mask) bundle. */
  hd: AvatarHdBundle | null;
  hdState: 'idle' | 'loading' | 'ready' | 'failed';
  hdUsedAt: number;
  /** Internal URLs and fitter closure for demand-loading LOD 0. */
  _hdUrl?: string;
  _atlasUrl?: string;
  _nsUrl?: string;
  _maskUrl?: string;
  _buildHd?: (l: Lod, buf: ArrayBuffer, base: number) => THREE.BufferGeometry;
  /** The player's avatar only: its HD mesh, loaded with the rest at the start (drawn with its own KTX2 textures). */
  heroLod?: THREE.BufferGeometry;
}

let avatars: Record<string, AvatarShape> | null = null;
export const avatarShapes = (): Record<string, AvatarShape> | null => avatars;

export interface AvatarSheet {
  atlas: THREE.Texture;
  mask: THREE.Texture;
  cols: number;
  order: string[];
  lods: Record<string, THREE.BufferGeometry[]>;
  average: THREE.Vector4[];
}

let sheets: AvatarSheet[] | null = null;
export const avatarSheets = (): AvatarSheet[] | null => sheets;
export const avatarSheet = (): AvatarSheet | null => sheets?.[0] ?? null;

const SHEET_COLS = 2;
const PER_SHEET = 24;
const HERO_AVATAR = 'm10';
const MAX_HD_LOADED = 4;

let hdClock = 0;
let lastHdRequestAt = 0;
const hdPending = new Set<Promise<void>>();
const hdEvictListeners = new Set<(id: string) => void>();
/** What the HD streaming needs of the renderer (main.ts): a texture sent to the card now, a mesh's programs compiled without blocking. */
export interface AvatarHdGpu { initTexture(t: THREE.Texture): void; compile(mesh: THREE.Object3D): Promise<unknown> }
let hdGpu: AvatarHdGpu | null = null;
/** The KTX2 loader, when the HD textures are baked as KTX2 (sheets.json hdKtx2, scripts/bake-ktx2.mjs). */
let hdKtx2: { loadAsync(url: string): Promise<THREE.Texture> } | null = null;
export function setAvatarHdGpu(g: AvatarHdGpu): void { hdGpu = g; }
export const avatarHdGpu = (): AvatarHdGpu | null => hdGpu;
/** Cook renders (dev/cook-shots.html) load every HD avatar at once and from further off. */
export const cookImmediateHd = (): boolean => !!(globalThis as { __cookImmediateHd?: boolean }).__cookImmediateHd;

const nextFrame = (): Promise<void> => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));

/**
 * A picture decoded off the main thread (createImageBitmap on the fetched file), the right way up for WebGL.
 * (TextureLoader's <img> is decoded on the main thread at the first draw: 3072×1024 three times over was a
 * frame of 150–300 ms each time someone walked up, ISSUES F23.)
 */
async function loadBitmapTexture(url: string, colour: boolean): Promise<THREE.Texture> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bitmap);
  t.flipY = false;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  // Once on the card the pixels aren't needed here (some 12 MB a picture).
  t.onUpdate = () => {
    (t as { image: unknown }).image = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    (t as { onUpdate: unknown }).onUpdate = null;
  };
  t.needsUpdate = true;
  return t;
}

/** An HD file's mesh (hd/<id>.bin), fitted. */
function parseHd(shape: AvatarShape, buf: ArrayBuffer): THREE.BufferGeometry {
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'AVHD') throw new Error('not AVHD');
  const len = view.getUint32(4, true);
  const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as { id: string; lod: Lod };
  const start = 8 + len + ((4 - ((8 + len) % 4)) % 4);
  return shape._buildHd!(hdr.lod, buf, start);
}
let avatarBaseUrl = `${import.meta.env.BASE_URL}data/`;

export function onAvatarHdEvict(fn: (id: string) => void): void {
  hdEvictListeners.add(fn);
}

/** Triggers async load of Ultra-HD LOD 0 mesh + 1024px color + normal/specular textures for `shape`. */
export function requestAvatarHd(shape: AvatarShape, immediate = false): AvatarHdBundle | null {
  shape.hdUsedAt = ++hdClock;
  if (shape.hdState === 'ready') return shape.hd;
  if (shape.hdState !== 'idle' || !shape._hdUrl || !shape._buildHd) return null;
  // Throttle mid-gameplay HD texture streaming to at most 1 load at a time every 350 ms so sprinting never hitches!
  const bypass = immediate || cookImmediateHd();
  const now = performance.now();
  if (!bypass && (hdPending.size >= 1 || now - lastHdRequestAt < 350)) return null;
  lastHdRequestAt = now;

  shape.hdState = 'loading';
  const base = avatarBaseUrl;
  const p = (async () => {
    try {
      // Compressed (transcoded in a worker, sent to the card as it is: a twelfth of the memory and no 12 MB upload),
      // or without a KTX2 loader the WebP ones.
      const k = hdKtx2;
      const pictures = (k
        ? Promise.all(['', '-ns', '-mask'].map((sfx) => k.loadAsync(`${base}avatars/hd/${shape.id}${sfx}.ktx2`))).then((t) => {
          t[0].colorSpace = THREE.SRGBColorSpace;
          t[1].colorSpace = t[2].colorSpace = THREE.NoColorSpace;
          return t;
        })
        : Promise.reject(new Error('no KTX2'))
      ).catch((e) => {
        if (k) console.warn(`[avatars] HD KTX2 not loaded for ${shape.id}, using the WebP`, e);
        return Promise.all([loadBitmapTexture(`${base}${shape._atlasUrl}`, true), loadBitmapTexture(`${base}${shape._nsUrl}`, false), loadBitmapTexture(`${base}${shape._maskUrl}`, false)]);
      });
      const [buf, [atlas, ns, mask]] = await Promise.all([
        fetch(`${base}${shape._hdUrl}`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }),
        pictures,
      ]);
      atlas.anisotropy = 8;
      ns.anisotropy = 8;
      // To the card one a frame, and the mesh fitted in a frame of its own, before anyone is drawn with them.
      if (hdGpu && !bypass) for (const t of [atlas, ns, mask]) { await nextFrame(); hdGpu.initTexture(t); }
      if (!bypass) await nextFrame();
      const geometry = parseHd(shape, buf);
      shape.hd = { geometry, atlas, ns, mask };
      shape.hdState = 'ready';
      evictOldHd();
    } catch (e) {
      console.warn(`[avatars] HD load failed for ${shape.id}:`, e);
      shape.hdState = 'failed';
    }
  })();
  hdPending.add(p);
  p.finally(() => hdPending.delete(p));
  return null;
}

function evictOldHd(): void {
  if (!avatars) return;
  const loaded = Object.values(avatars).filter((a) => a.hdState === 'ready' && a.id !== HERO_AVATAR);
  if (loaded.length <= MAX_HD_LOADED) return;
  loaded.sort((a, b) => a.hdUsedAt - b.hdUsedAt);
  while (loaded.length > MAX_HD_LOADED) {
    const victim = loaded.shift()!;
    // Notify all PartSets to detach meshes BEFORE disposing GPU resources!
    for (const fn of hdEvictListeners) fn(victim.id);
    if (victim.hd) {
      victim.hd.geometry.dispose();
      victim.hd.atlas.dispose();
      victim.hd.ns.dispose();
      victim.hd.mask.dispose();
      victim.hd = null;
    }
    victim.hdState = 'idle';
  }
}

/** Resolves once all currently requested Ultra-HD avatar streams have finished (for deterministic Cook renders). */
export async function waitHdAvatars(): Promise<void> {
  while (hdPending.size > 0) await Promise.all([...hdPending]);
}
if (typeof window !== 'undefined') {
  (window as unknown as { __waitHdAvatars?: () => Promise<void> }).__waitHdAvatars = waitHdAvatars;
}

async function makeSheetPage(shapes: AvatarShape[], atlases: THREE.Texture[], masks: THREE.Texture[]): Promise<AvatarSheet> {
  const cols = SHEET_COLS, rows = Math.ceil(shapes.length / cols);
  const draw = async (pics: THREE.Texture[], w: number, h: number, colour: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = w * cols;
    canvas.height = h * rows;
    const g = canvas.getContext('2d')!;
    pics.forEach((p, i) => g.drawImage(p.image as CanvasImageSource, (i % cols) * w, Math.floor(i / cols) * h, w, h));
    const bitmap = await createImageBitmap(canvas, { imageOrientation: 'flipY' });
    canvas.width = canvas.height = 1;
    const t = new THREE.Texture(bitmap);
    t.flipY = false;
    t.onUpdate = () => {
      (t as { image: unknown }).image = { width: 1, height: 1, data: new Uint8Array(4) };
      bitmap.close();
      t.onUpdate = null;
    };
    if (colour) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
    }
    t.needsUpdate = true;
    return t;
  };
  const [atlas, mask] = await Promise.all([draw(atlases, 864, 288, true), draw(masks, 432, 144, false)]);
  return layoutSheet(shapes, atlas, mask, cols);
}

function layoutSheet(shapes: AvatarShape[], atlas: THREE.Texture, mask: THREE.Texture, cols = SHEET_COLS): AvatarSheet {
  const rows = Math.ceil(shapes.length / cols);
  const lods: Record<string, THREE.BufferGeometry[]> = {};
  const average: THREE.Vector4[] = [];
  shapes.forEach((s, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    lods[s.id] = s.lods.map((g0) => {
      const g = g0.clone();
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / cols, 1 - (row + 1 - uv.getY(k)) / rows);
      g.setAttribute('aAvatar', new THREE.Float32BufferAttribute(new Float32Array(uv.count).fill(i), 1));
      return g;
    });
    for (const k of ['top', 'bottom', 'shoes', 'hair'] as const) {
      const [r, gg, b] = s.average[k];
      average.push(new THREE.Vector4(r, gg, b, 0.2126 * r + 0.7152 * gg + 0.0722 * b));
    }
  });
  return { atlas, mask, cols, order: shapes.map((s) => s.id), lods, average };
}

export type TextureSource = Promise<{ loadAsync(url: string): Promise<THREE.Texture> } | null>;

function blank(): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

interface RawAvatar extends Raw {
  id: string;
  head: string;
  slot2?: 'hair' | 'acc' | 'none';
  atlas: string;
  ns?: string;
  mask: string;
  hd?: string;
  average: AvatarShape['average'];
}

export async function loadAvatars(base = `${import.meta.env.BASE_URL}data/`, ktx2: TextureSource = Promise.resolve(null)): Promise<void> {
  avatarBaseUrl = base;
  const buf = await (await fetch(`${base}avatars.bin`)).arrayBuffer();
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'AVTR') throw new Error('avatars: not an avatar file');
  const len = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as { avatars: RawAvatar[] };
  const start = 8 + len + ((4 - ((8 + len) % 4)) % 4);

  // The KTX2 sheets (avatars/sheets.json), or without a KTX2 loader the WebP pictures drawn onto sheets here.
  interface SheetPageMeta { ids: string[]; atlas: string; mask: string; cols: number }
  let compressedPages: { meta: SheetPageMeta; atlas: THREE.Texture; mask: THREE.Texture }[] | null = null;
  let heroKtx: { atlas: THREE.Texture; mask: THREE.Texture; ns: THREE.Texture | null } | null = null;

  const k = await ktx2.catch(() => null);
  if (k) {
    try {
      const metaRes = await fetch(`${base}avatars/sheets.json`);
      if (!metaRes.ok) throw new Error(`sheets.json HTTP ${metaRes.status}`);
      {
        const meta = (await metaRes.json()) as { pages: SheetPageMeta[]; hdKtx2?: boolean };
        hdKtx2 = meta.hdKtx2 ? k : null;
        compressedPages = await Promise.all(meta.pages.map(async (pg) => {
          const [atlas, mask] = await Promise.all([k.loadAsync(`${base}${pg.atlas}`), k.loadAsync(`${base}${pg.mask}`)]);
          atlas.colorSpace = THREE.SRGBColorSpace;
          atlas.anisotropy = 4;
          mask.colorSpace = THREE.NoColorSpace;
          return { meta: pg, atlas, mask };
        }));
        const [heroAtlas, heroMask, heroNs] = await Promise.all([
          k.loadAsync(`${base}avatars/${HERO_AVATAR}.ktx2`),
          k.loadAsync(`${base}avatars/${HERO_AVATAR}-mask.ktx2`),
          k.loadAsync(`${base}avatars/${HERO_AVATAR}-ns.ktx2`).catch(() => null),
        ]);
        heroAtlas.colorSpace = THREE.SRGBColorSpace;
        heroAtlas.anisotropy = 8;
        heroMask.colorSpace = THREE.NoColorSpace;
        if (heroNs) { heroNs.colorSpace = THREE.NoColorSpace; heroNs.anisotropy = 8; }
        heroKtx = { atlas: heroAtlas, mask: heroMask, ns: heroNs };
      }
    } catch (e) {
      console.warn('avatars: KTX2 textures not loaded, falling back to WebP', e);
      compressedPages = null;
      heroKtx = null;
    }
  }

  const loader = new THREE.TextureLoader();
  const out: Record<string, AvatarShape> = {};
  await Promise.all(header.avatars.map(async (raw) => {
    let atlas: THREE.Texture, mask: THREE.Texture, ns: THREE.Texture | null = null;
    if (compressedPages && raw.id === HERO_AVATAR && heroKtx) {
      ({ atlas, mask, ns } = heroKtx);
    } else if (compressedPages || raw.id !== HERO_AVATAR) {
      // (Drawn off the sheet only: their own pictures are loaded a page at a time below, or streamed as HD.)
      [atlas, mask] = [blank(), blank()];
    } else {
      [atlas, mask] = await Promise.all([loader.loadAsync(`${base}${raw.atlas}`), loader.loadAsync(`${base}${raw.mask}`)]);
      atlas.colorSpace = THREE.SRGBColorSpace;
      atlas.anisotropy = 4;
    }
    const fitted = fitAvatar({ ...raw, name: raw.id }, buf, start);
    out[raw.id] = {
      ...fitted.shape,
      id: raw.id,
      head: raw.head,
      slot2: raw.slot2 ?? 'hair',
      atlas,
      mask,
      ns,
      average: raw.average,
      eyeL: fitted.eyeL,
      eyeR: fitted.eyeR,
      hd: null,
      hdState: 'idle',
      hdUsedAt: 0,
      _hdUrl: raw.hd,
      _atlasUrl: raw.atlas,
      _nsUrl: raw.ns,
      _maskUrl: raw.mask,
      _buildHd: fitted.buildHd,
    };
  }));

  avatars = out;
  // The player is seen from a couple of metres all game: their HD mesh from the start (the others' stream in).
  const hero = out[HERO_AVATAR];
  if (hero?._hdUrl && hero._buildHd) {
    try {
      const r = await fetch(`${base}${hero._hdUrl}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      hero.heroLod = parseHd(hero, await r.arrayBuffer());
    } catch (e) {
      console.warn('[avatars] the player\'s HD mesh not loaded, drawn with the crowd\'s', e);
    }
  }
  if (compressedPages) {
    sheets = compressedPages.map((pg) => {
      const list = pg.meta.ids.map((id) => out[id]).filter(Boolean);
      return layoutSheet(list, pg.atlas, pg.mask, pg.meta.cols || SHEET_COLS);
    });
  } else {
    const allShapes = header.avatars.map((a) => out[a.id]);
    const built: AvatarSheet[] = [];
    // A page's pictures loaded, drawn small onto its sheet and let go before the next page's: all 72 at
    // once (3072×1024 each, with their masks) would be some 900 MB decoded.
    for (let i = 0; i < allShapes.length; i += PER_SHEET) {
      const part = allShapes.slice(i, i + PER_SHEET);
      const pics = await Promise.all(part.map((s) => Promise.all([loader.loadAsync(`${base}${s._atlasUrl}`), loader.loadAsync(`${base}${s._maskUrl}`)])));
      built.push(await makeSheetPage(part, pics.map((p) => p[0]), pics.map((p) => p[1])));
      for (const t of pics.flat()) { t.dispose(); (t as { image: unknown }).image = null; }
    }
    sheets = built;
  }
  console.info(`[avatars] ${header.avatars.length} avatars, ${sheets.length} ${compressedPages ? 'KTX2' : 'WebP'} sheet(s)`);
}

export async function loadBodies(url = `${import.meta.env.BASE_URL}data/body.bin`): Promise<void> {
  const buf = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'BODY') throw new Error('body: not a body file');
  const len = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as { bodies: Raw[] };
  const base = 8 + len + ((4 - ((8 + len) % 4)) % 4);
  const out: Record<string, BodyShape> = {};
  for (const raw of header.bodies) {
    out[raw.name] = fit(raw, buf, base, false);
    if (raw.name === 'm') out.b = fit(raw, buf, base, true);
  }
  bodies = out;
}

const v3 = (a: V) => new THREE.Vector3(a[0], a[1], a[2]);

function fitAvatar(raw: Raw, buf: ArrayBuffer, base: number): {
  shape: BodyShape;
  eyeL: THREE.Vector3;
  eyeR: THREE.Vector3;
  buildHd: (l: Lod, hdBuf: ArrayBuffer, hdBase: number) => THREE.BufferGeometry;
} {
  const j = raw.joints;
  const lift = BODY.hipY - j.hips[1] * FIT;
  const up = (a: V) => v3(a).multiplyScalar(FIT).add(new THREE.Vector3(0, lift, 0));
  const hips = up(j.hips);
  const legs = (['L', 'R'] as const).map((s) => {
    const hip = up(j['thigh' + s]);
    hip.y = BODY.hipY;
    const k0 = v3(j['thigh' + s]).multiplyScalar(FIT), k1 = v3(j['shin' + s]).multiplyScalar(FIT), k2 = v3(j['foot' + s]).multiplyScalar(FIT);
    const dThigh = k1.clone().sub(k0), lThigh = dThigh.length();
    const dShin = k2.clone().sub(k1), lShin = dShin.length();
    dThigh.divideScalar(lThigh);
    dShin.divideScalar(lShin);
    const knee = hip.clone().addScaledVector(dThigh, THIGH);
    const ankle = knee.clone().addScaledVector(dShin, SHIN);
    return { hip, knee, ankle, k0, k1, k2, dThigh, dShin, lThigh, lShin };
  });
  const at: THREE.Vector3[] = [];
  const dir: (THREE.Vector3 | null)[] = [];
  at[J.hips] = hips.clone(); at[J.chest] = hips.clone(); dir[J.hips] = dir[J.chest] = null;
  const crown = up(j.crown), chin = up(j.chin), back = up(j.back), front = up(j.front), side = up(j.side);
  const head = new THREE.Vector3(0, (crown.y + chin.y) / 2, (back.z + front.z) / 2);
  at[J.head] = head; dir[J.head] = null;
  for (const s of ['L', 'R']) {
    const sh = up(j['upper' + s]), el = up(j['fore' + s]), wr = up(j['hand' + s]), fi = up(j['fingers' + s]);
    at[J['upper' + s]] = sh; dir[J['upper' + s]] = el.clone().sub(sh).normalize();
    at[J['fore' + s]] = el; dir[J['fore' + s]] = wr.clone().sub(el).normalize();
    at[J['hand' + s]] = wr; dir[J['hand' + s]] = fi.clone().sub(wr).normalize();
  }
  legs.forEach((l, i) => {
    const s = i ? 'R' : 'L';
    at[J['thigh' + s]] = l.hip; dir[J['thigh' + s]] = l.dThigh;
    at[J['shin' + s]] = l.knee; dir[J['shin' + s]] = l.dShin;
    at[J['foot' + s]] = l.ankle; dir[J['foot' + s]] = null;
  });
  const down = new THREE.Vector3(0, -1, 0);
  const bind = at.map((p, b) => {
    const q = dir[b] ? new THREE.Quaternion().setFromUnitVectors(down, dir[b]!) : new THREE.Quaternion();
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));
  });
  const bindInverse = bind.map((m) => m.clone().invert());

  const shL = at[J.upperL].clone().sub(hips);
  const skull = new THREE.Vector3(side.x, (crown.y - chin.y) / 2, (front.z - back.z) / 2);
  const dims: BodyDims = {
    shoulder: shL,
    upLen: at[J.foreL].distanceTo(at[J.upperL]),
    foLen: at[J.handL].distanceTo(at[J.foreL]),
    hipX: Math.abs(legs[0].hip.x),
    head: head.clone().sub(hips),
    skull,
    neckTop: up(j.neck).y - hips.y + 0.02,
  };

  const move: Mover = (p, b, out) => {
    const name = JOINTS[b];
    const leg = legs[name.endsWith('R') ? 1 : 0];
    const s = p.clone().multiplyScalar(FIT);
    if (name.startsWith('thigh')) {
      const local = s.sub(leg.k0), a = local.dot(leg.dThigh);
      return out.copy(leg.hip).add(local).addScaledVector(leg.dThigh, a * (THIGH / leg.lThigh - 1));
    }
    if (name.startsWith('shin')) {
      const local = s.sub(leg.k1), a = local.dot(leg.dShin);
      return out.copy(leg.knee).add(local).addScaledVector(leg.dShin, a * (SHIN / leg.lShin - 1));
    }
    if (name.startsWith('foot')) {
      const k = leg.ankle.y / leg.k2.y;
      return out.set(s.x - leg.k2.x + leg.ankle.x, s.y * k, s.z - leg.k2.z + leg.ankle.z);
    }
    return out.copy(s).add(new THREE.Vector3(0, lift, 0));
  };

  const hands: Hand[] = (['L', 'R'] as const).map((s) => ({
    bone: J['hand' + s], wrist: at[J['hand' + s]], dir: dir[J['hand' + s]]!, knuckle: up(j['fingers' + s]), side: s === 'L' ? 1 : -1, body: hips.x,
  }));
  const palm: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  const lods = raw.lods.map((l) => buildTextured(l, buf, base, move, hands, palm));
  palm.forEach((n, i) => n.transformDirection(bindInverse[hands[i].bone]));

  const eyeL = j.eyeL ? up(j.eyeL) : head.clone().add(new THREE.Vector3(0.031, 0.02, 0.075));
  const eyeR = j.eyeR ? up(j.eyeR) : new THREE.Vector3(-eyeL.x, eyeL.y, eyeL.z);

  const buildHd = (l: Lod, hdBuf: ArrayBuffer, hdBase: number) => buildTextured(l, hdBuf, hdBase, move, hands, [new THREE.Vector3(), new THREE.Vector3()]);
  return { shape: { dims, lods, bindInverse, palm }, eyeL, eyeR, buildHd };
}

function fit(raw: Raw, buf: ArrayBuffer, base: number, belly: boolean, textured = false): BodyShape {
  if (textured) return fitAvatar(raw, buf, base).shape;
  const j = raw.joints;
  const lift = BODY.hipY - j.hips[1] * FIT;
  const up = (a: V) => v3(a).multiplyScalar(FIT).add(new THREE.Vector3(0, lift, 0));
  const hips = up(j.hips);
  const legs = (['L', 'R'] as const).map((s) => {
    const hip = up(j['thigh' + s]);
    hip.y = BODY.hipY;
    const k0 = v3(j['thigh' + s]).multiplyScalar(FIT), k1 = v3(j['shin' + s]).multiplyScalar(FIT), k2 = v3(j['foot' + s]).multiplyScalar(FIT);
    const dThigh = k1.clone().sub(k0), lThigh = dThigh.length();
    const dShin = k2.clone().sub(k1), lShin = dShin.length();
    dThigh.divideScalar(lThigh);
    dShin.divideScalar(lShin);
    const knee = hip.clone().addScaledVector(dThigh, THIGH);
    const ankle = knee.clone().addScaledVector(dShin, SHIN);
    return { hip, knee, ankle, k0, k1, k2, dThigh, dShin, lThigh, lShin };
  });
  const at: THREE.Vector3[] = [];
  const dir: (THREE.Vector3 | null)[] = [];
  at[J.hips] = hips.clone(); at[J.chest] = hips.clone(); dir[J.hips] = dir[J.chest] = null;
  const crown = up(j.crown), chin = up(j.chin), back = up(j.back), front = up(j.front), side = up(j.side);
  const head = new THREE.Vector3(0, (crown.y + chin.y) / 2, (back.z + front.z) / 2);
  at[J.head] = head; dir[J.head] = null;
  for (const s of ['L', 'R']) {
    const sh = up(j['upper' + s]), el = up(j['fore' + s]), wr = up(j['hand' + s]), fi = up(j['fingers' + s]);
    at[J['upper' + s]] = sh; dir[J['upper' + s]] = el.clone().sub(sh).normalize();
    at[J['fore' + s]] = el; dir[J['fore' + s]] = wr.clone().sub(el).normalize();
    at[J['hand' + s]] = wr; dir[J['hand' + s]] = fi.clone().sub(wr).normalize();
  }
  legs.forEach((l, i) => {
    const s = i ? 'R' : 'L';
    at[J['thigh' + s]] = l.hip; dir[J['thigh' + s]] = l.dThigh;
    at[J['shin' + s]] = l.knee; dir[J['shin' + s]] = l.dShin;
    at[J['foot' + s]] = l.ankle; dir[J['foot' + s]] = null;
  });
  const down = new THREE.Vector3(0, -1, 0);
  const bind = at.map((p, b) => {
    const q = dir[b] ? new THREE.Quaternion().setFromUnitVectors(down, dir[b]!) : new THREE.Quaternion();
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));
  });
  const bindInverse = bind.map((m) => m.clone().invert());

  const shL = at[J.upperL].clone().sub(hips);
  const skull = new THREE.Vector3(side.x, (crown.y - chin.y) / 2, (front.z - back.z) / 2);
  const dims: BodyDims = {
    shoulder: shL,
    upLen: at[J.foreL].distanceTo(at[J.upperL]),
    foLen: at[J.handL].distanceTo(at[J.foreL]),
    hipX: Math.abs(legs[0].hip.x),
    head: head.clone().sub(hips),
    skull,
    neckTop: up(j.neck).y - hips.y + 0.02,
  };

  const move: Mover = (p, b, out) => {
    const name = JOINTS[b];
    const leg = legs[name.endsWith('R') ? 1 : 0];
    const s = p.clone().multiplyScalar(FIT);
    if (name.startsWith('thigh')) {
      const local = s.sub(leg.k0), a = local.dot(leg.dThigh);
      return out.copy(leg.hip).add(local).addScaledVector(leg.dThigh, a * (THIGH / leg.lThigh - 1));
    }
    if (name.startsWith('shin')) {
      const local = s.sub(leg.k1), a = local.dot(leg.dShin);
      return out.copy(leg.knee).add(local).addScaledVector(leg.dShin, a * (SHIN / leg.lShin - 1));
    }
    if (name.startsWith('foot')) {
      const k = leg.ankle.y / leg.k2.y;
      return out.set(s.x - leg.k2.x + leg.ankle.x, s.y * k, s.z - leg.k2.z + leg.ankle.z);
    }
    return out.copy(s).add(new THREE.Vector3(0, lift, 0));
  };

  const lods = raw.lods.map((l) => build(l, buf, base, move, bindInverse, at, dir, dims, legs, belly));
  return { dims, lods, bindInverse };
}

type Mover = (p: THREE.Vector3, b: number, out: THREE.Vector3) => THREE.Vector3;

interface Hand { bone: number; wrist: THREE.Vector3; dir: THREE.Vector3; knuckle: THREE.Vector3; side: number; body: number }

const FIST_R = 0.015;

function fistOffsets(
  pos: Float32Array,
  nor: Float32Array,
  bones: Float32Array,
  weights: Float32Array,
  hands: Hand[],
  palm: THREE.Vector3[],
  fingerScale?: Float32Array,
): { fist: Float32Array; fistN: Float32Array } {
  const n = pos.length / 3, fist = new Float32Array(n * 4), fistN = new Float32Array(n * 3);
  const P = new THREE.Vector3(), N = new THREE.Vector3(), rel = new THREE.Vector3();
  hands.forEach((h, hi) => {
    const d = h.dir, k = h.knuckle.clone().sub(h.wrist).dot(d), K = h.wrist.clone().addScaledVector(d, k);
    const handW = (i: number) => {
      let w = 0;
      for (let c = 0; c < 4; c++) if (Math.round(bones[i * 4 + c]) === h.bone) w += weights[i * 4 + c];
      return w;
    };
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    e1.set(d.y, -d.x, 0);
    if (e1.lengthSq() < 1e-4) e1.set(0, d.z, -d.y);
    e1.normalize();
    e2.crossVectors(d, e1).normalize();
    let sxx = 0, sxy = 0, syy = 0, cnt = 0;
    const fingers: number[] = [];
    for (let i = 0; i < n; i++) {
      if (handW(i) < 0.5) continue;
      rel.fromArray(pos, i * 3).sub(K);
      if (rel.dot(d) <= 0) continue;
      fingers.push(i);
      const x = rel.dot(e1), y = rel.dot(e2);
      sxx += x * x; sxy += x * y; syy += y * y; cnt++;
    }
    if (cnt < 4) return;
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, small = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const nv = Math.abs(sxy) > 1e-9 ? new THREE.Vector3().addScaledVector(e1, sxy).addScaledVector(e2, small - sxx) : sxx < syy ? e1.clone() : e2.clone();
    nv.normalize();
    if (nv.dot(new THREE.Vector3(-Math.sign(h.wrist.x - h.body) || -h.side, -1, 0)) < 0) nv.negate();
    const a = new THREE.Vector3().crossVectors(nv, d).normalize();
    palm[hi].copy(nv);
    let mid = 0;
    for (const i of fingers) mid += rel.fromArray(pos, i * 3).sub(K).dot(nv);
    mid /= fingers.length;
    for (const i of fingers) {
      P.fromArray(pos, i * 3);
      rel.copy(P).sub(K);
      // Natural anatomical finger cascade: thumb curls gentler, pinky curls deeper
      const cascade = fingerScale && fingerScale[i] > 0.05 ? fingerScale[i] * 1.35 : 1.0;
      const s = rel.dot(d), t = rel.dot(nv) - mid, w = rel.dot(a), th = (s / FIST_R) * cascade, c = Math.cos(th), sn = Math.sin(th);
      const q = K.clone().addScaledVector(nv, mid + FIST_R).addScaledVector(nv, -(FIST_R - t) * c).addScaledVector(d, (FIST_R - t) * sn).addScaledVector(a, w);
      const hw = Math.min(1, handW(i));
      fist[i * 4] = (q.x - P.x) * hw;
      fist[i * 4 + 1] = (q.y - P.y) * hw;
      fist[i * 4 + 2] = (q.z - P.z) * hw;
      fist[i * 4 + 3] = h.side;
      N.fromArray(nor, i * 3);
      const nd = N.dot(d), nn = N.dot(nv), na = N.dot(a);
      const turned = new THREE.Vector3().addScaledVector(a, na).addScaledVector(d, nd * c - nn * sn).addScaledVector(nv, nd * sn + nn * c);
      fistN[i * 3] = (turned.x - N.x) * hw;
      fistN[i * 3 + 1] = (turned.y - N.y) * hw;
      fistN[i * 3 + 2] = (turned.z - N.z) * hw;
    }
  });
  return { fist, fistN };
}

function fittedPositions(l: Lod, buf: ArrayBuffer, base: number, move: Mover): Float32Array {
  const pos = new Float32Array(buf, base + l.pos, l.verts * 3);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const out = new Float32Array(l.verts * 3);
  const p = new THREE.Vector3(), o = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let i = 0; i < l.verts; i++) {
    p.fromArray(pos, i * 3);
    sum.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = bw[i * 4 + k] / 255;
      if (w > 0) sum.addScaledVector(move(p, bi[i * 4 + k], o), w);
    }
    out.set([sum.x, sum.y, sum.z], i * 3);
  }
  return out;
}

function buildTextured(l: Lod, buf: ArrayBuffer, base: number, move: Mover, hands: Hand[], palm: THREE.Vector3[]): THREE.BufferGeometry {
  const nor = new Int8Array(buf, base + l.nor, l.verts * 4);
  const uv = new Uint16Array(buf, base + l.uv!, l.verts * 2);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const normals = new Float32Array(l.verts * 3), uvs = new Float32Array(l.verts * 2), bones = new Float32Array(l.verts * 4), weights = new Float32Array(l.verts * 4);
  const face = new Float32Array(l.verts * 2); // x: eyeSide (-1 right, 0 none, +1 left), y: blink (>0) or jaw (<0)
  for (let i = 0; i < l.verts; i++) {
    for (let k = 0; k < 3; k++) normals[i * 3 + k] = nor[i * 4 + k] / 127;
    const tag = nor[i * 4 + 3];
    if (tag === 127) face[i * 2] = 1;
    else if (tag === -127) face[i * 2] = -1;
    else if (tag > 0) face[i * 2 + 1] = tag / 120;
    else if (tag < 0) face[i * 2 + 1] = tag / 100;
    uvs[i * 2] = uv[i * 2] / 65535;
    uvs[i * 2 + 1] = uv[i * 2 + 1] / 65535;
    for (let k = 0; k < 4; k++) { bones[i * 4 + k] = bi[i * 4 + k]; weights[i * 4 + k] = bw[i * 4 + k] / 255; }
  }
  const flex = new Float32Array(l.verts);
  if (l.flex !== undefined) new Uint8Array(buf, base + l.flex, l.verts).forEach((f, i) => (flex[i] = f / 255));
  const g = new THREE.BufferGeometry();
  const pos = fittedPositions(l, buf, base, move);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const { fist, fistN } = fistOffsets(pos, normals, bones, weights, hands, palm, flex);
  // Zero out hair flex on hand vertices (where flex carried fingerScale)
  for (let i = 0; i < l.verts; i++) if (uvs[i * 2] < 0.66) flex[i] = 0;
  g.setAttribute('aFist', new THREE.Float32BufferAttribute(fist, 4));
  g.setAttribute('aFistN', new THREE.Float32BufferAttribute(fistN, 3));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBones', new THREE.Float32BufferAttribute(bones, 4));
  g.setAttribute('aWeights', new THREE.Float32BufferAttribute(weights, 4));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1));
  g.setIndex(new THREE.Uint16BufferAttribute(new Uint16Array(buf, base + l.index, l.tris * 3), 1));
  return g;
}

function build(l: Lod, buf: ArrayBuffer, base: number, move: Mover, bindInverse: THREE.Matrix4[], at: THREE.Vector3[], dir: (THREE.Vector3 | null)[], dims: BodyDims, legs: { hip: THREE.Vector3 }[], belly: boolean): THREE.BufferGeometry {
  const nor = new Int8Array(buf, base + l.nor, l.verts * 4);
  const bi = new Uint8Array(buf, base + l.bones, l.verts * 4);
  const bw = new Uint8Array(buf, base + l.weights, l.verts * 4);
  const idx = new Uint16Array(buf, base + l.index, l.tris * 3);
  const p = new THREE.Vector3();
  const fitted = fittedPositions(l, buf, base, move);
  const hips = at[J.hips];
  if (belly) {
    for (let i = 0; i < l.verts; i++) {
      const y = fitted[i * 3 + 1] - hips.y, z = fitted[i * 3 + 2] - hips.z;
      const onTrunk = bw[i * 4] > 0 && (bi[i * 4] === J.hips || bi[i * 4] === J.chest);
      if (onTrunk && z > 0) fitted[i * 3 + 2] += 0.045 * Math.exp(-(((y - 0.2) / 0.13) ** 2)) * Math.min(1, z / 0.1);
    }
  }
  const regionOf = (b: number): number => {
    const name = JOINTS[b];
    if (name === 'hips' || name === 'chest') return REGION.torso;
    if (name === 'head') return REGION.head;
    return REGION[name.slice(0, -1) as keyof typeof REGION];
  };
  const tri = new Float32Array(JOINTS.length);
  const local = new THREE.Vector3(), q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0);
  const uvOf = (i: number, region: number, b: number): [number, number] => {
    p.fromArray(fitted, i * 3);
    switch (region) {
      case REGION.torso: {
        local.copy(p).sub(hips);
        return [(Math.atan2(local.x, local.z) + Math.PI) / (Math.PI * 2), (local.y + 0.1) / (dims.neckTop + 0.1)];
      }
      case REGION.head: {
        local.copy(p).sub(at[J.head]);
        const X = local.x / (dims.skull.x * HEAD_U), Y = local.y / dims.skull.y, Z = local.z / dims.skull.z;
        const r = Math.hypot(X, Y, Z) || 1;
        let u = Math.atan2(Z, -X) / (Math.PI * 2);
        if (u < 0) u += 1;
        return [u, 1 - Math.acos(THREE.MathUtils.clamp(Y / r, -1, 1)) / Math.PI];
      }
      case REGION.upper: case REGION.fore: case REGION.thigh: case REGION.shin: {
        const d = dir[b]!;
        q.setFromUnitVectors(d, down);
        local.copy(p).sub(at[b]).applyQuaternion(q);
        const len = region === REGION.upper ? dims.upLen : region === REGION.fore ? dims.foLen : region === REGION.thigh ? THIGH : SHIN;
        let u = Math.atan2(local.x, local.z) / (Math.PI * 2);
        if (u < 0) u += 1;
        return [u, 1 + local.y / len];
      }
      default: return [0.5, 0.5];
    }
  };
  const keys = new Map<string, number>();
  const oPos: number[] = [], oNor: number[] = [], oUv: number[] = [], oReg: number[] = [], oBi: number[] = [], oBw: number[] = [], oIdx: number[] = [];
  for (let t = 0; t < l.tris; t++) {
    tri.fill(0);
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k];
      for (let m = 0; m < 4; m++) tri[bi[i * 4 + m]] += bw[i * 4 + m];
    }
    let b = 0;
    for (let m = 1; m < JOINTS.length; m++) if (tri[m] > tri[b]) b = m;
    const total = tri.reduce((a, x) => a + x, 0);
    if ((b === J.thighL || b === J.thighR) && (tri[J.hips] + tri[J.chest]) / total >= 0.15) b = J.hips;
    const region = regionOf(b);
    const uvs = [0, 1, 2].map((k) => uvOf(idx[t * 3 + k], region, b));
    const us = uvs.map((uv) => uv[0]);
    const wrap = Math.max(...us) - Math.min(...us) > 0.5;
    for (let k = 0; k < 3; k++) {
      const i = idx[t * 3 + k];
      const lift = wrap && uvs[k][0] < 0.5 ? 1 : 0;
      const key = `${i}:${region}:${b}:${lift}`;
      let n = keys.get(key);
      if (n === undefined) {
        n = oPos.length / 3;
        keys.set(key, n);
        oPos.push(fitted[i * 3], fitted[i * 3 + 1], fitted[i * 3 + 2]);
        oNor.push(nor[i * 4] / 127, nor[i * 4 + 1] / 127, nor[i * 4 + 2] / 127);
        oUv.push(uvs[k][0] + lift, uvs[k][1]);
        oReg.push(region);
        for (let m = 0; m < 4; m++) { oBi.push(bi[i * 4 + m]); oBw.push(bw[i * 4 + m] / 255); }
      }
      oIdx.push(n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(oPos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(oNor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(oUv, 2));
  g.setAttribute('aRegion', new THREE.Float32BufferAttribute(oReg, 1));
  g.setAttribute('aBones', new THREE.Float32BufferAttribute(oBi, 4));
  g.setAttribute('aWeights', new THREE.Float32BufferAttribute(oBw, 4));
  g.setIndex(oIdx);
  if (belly) recomputeNormals(g);
  void bindInverse; void legs;
  return g;
}

const HEAD_U = 1.35;

function recomputeNormals(g: THREE.BufferGeometry): void {
  g.computeVertexNormals();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k)!;
    v.x += nor.getX(i); v.y += nor.getY(i); v.z += nor.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i))!.clone().normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
}
