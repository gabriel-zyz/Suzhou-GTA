import type * as THREE from 'three';
import { carGeometry } from './cars';

// The fine bodies built off the main thread (fineTier.ts warmStep, the user 11-27). One kind's fine body takes the
// generator 100–500 ms on a busy main thread, a frame the player sees stop; here it takes as long and nobody sees it.
// Asked for a model's number, answers with its fine body's and glass's attributes and index as plain arrays (their
// buffers handed over, not copied), which fineTier.ts makes geometries of. The generator (cars.ts, shell.ts, parts.ts,
// plates.ts, traits.ts) needs nothing of the page: no canvas, no game state.

export interface PackedGeometry {
  attributes: { name: string; array: THREE.TypedArray; itemSize: number; normalized: boolean }[];
  index: THREE.TypedArray | null;
}
export interface FineAnswer { model: number; body: PackedGeometry | null; glass: PackedGeometry | null }

const pack = (g: THREE.BufferGeometry): PackedGeometry => ({
  attributes: Object.entries(g.attributes).map(([name, a]) => ({ name, array: (a as THREE.BufferAttribute).array, itemSize: a.itemSize, normalized: a.normalized })),
  index: g.index ? g.index.array : null,
});
const buffersOf = (p: PackedGeometry): ArrayBufferLike[] => [...p.attributes.map((a) => a.array.buffer), ...(p.index ? [p.index.buffer] : [])];

const scope = self as unknown as { onmessage: ((e: MessageEvent<number>) => void) | null; postMessage(message: FineAnswer, transfer: Transferable[]): void };
scope.onmessage = (e) => {
  const model = e.data, fine = carGeometry(model).fine;
  if (!fine) { scope.postMessage({ model, body: null, glass: null }, []); return; }
  const body = pack(fine.body), glass = pack(fine.glass);
  scope.postMessage({ model, body, glass }, [...new Set([...buffersOf(body), ...buffersOf(glass)])] as Transferable[]);
};
