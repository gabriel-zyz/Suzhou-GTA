import * as THREE from 'three';
import { quality } from '../quality';

// Texture size on the low picture tier (quality.ts, ISSUES F15): every painted or loaded texture this
// big or bigger (the longer side) is drawn at half size each way before it goes to the graphics card,
// a quarter of the memory. Most canvases are let go once uploaded (meshBuilder.ts
// releaseCanvasAfterUpload), so it has to be done before the first frame draws them: the town's at
// once (halveTextures), those streamed in later (signs, shop rooms) as they're made (noteTexture),
// before the next frame (halveFresh). Textures painted again while the game runs (the billboard's
// day count) say so with userData.live and are left as they are.

const from = quality.loaded.halveFrom;
const fresh = new Set<THREE.Texture>();
/** How many were halved and the graphics memory that saved (MB, with mipmaps), for scripts. */
export const halved = { count: 0, savedMB: 0 };
/** Sources already halved (clones of a texture share one). */
const done = new WeakSet<object>();

type Drawable = HTMLCanvasElement | HTMLImageElement | ImageBitmap | OffscreenCanvas;

function drawable(image: unknown): image is Drawable {
  return (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement)
    || (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0)
    || (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)
    || (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas);
}

function halve(t: THREE.Texture): void {
  if (!from || t.userData.live || (t as THREE.DataTexture).isDataTexture || done.has(t.source)) return;
  const image = t.image as unknown;
  if (!drawable(image) || Math.max(image.width, image.height) < from) return;
  done.add(t.source);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(image.width / 2));
  c.height = Math.max(1, Math.round(image.height / 2));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, c.width, c.height);
  halved.count++;
  halved.savedMB += (image.width * image.height - c.width * c.height) * 4 * (t.generateMipmaps ? 4 / 3 : 1) / 1048576;
  // A painted canvas isn't needed any more: let its pixels go (an image or bitmap belongs to its loader).
  if (image instanceof HTMLCanvasElement) image.width = image.height = 1;
  t.image = c;
  t.needsUpdate = true;
}

/** A texture just made, painted by the time the next frame draws (meshBuilder.ts releaseCanvasAfterUpload). */
export function noteTexture(t: THREE.Texture): void {
  if (from) fresh.add(t);
}

/** Every texture of everything under `root`, before it is first drawn. */
export function halveTextures(root: THREE.Object3D): void {
  if (!from) return;
  root.traverse((o) => {
    for (const m of ([] as THREE.Material[]).concat((o as THREE.Mesh).material ?? [])) {
      for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) halve(v as THREE.Texture);
      const uniforms = (m as THREE.ShaderMaterial).uniforms ?? (m.userData.uniforms as THREE.ShaderMaterial['uniforms'] | undefined);
      if (uniforms) for (const u of Object.values(uniforms)) if ((u?.value as THREE.Texture)?.isTexture) halve(u.value as THREE.Texture);
    }
  });
  halveFresh();
}

/** Those made since the last frame: call once a frame before drawing. */
export function halveFresh(): void {
  if (!fresh.size) return;
  for (const t of fresh) halve(t);
  fresh.clear();
}
