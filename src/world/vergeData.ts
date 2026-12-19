import type { VergeData, VergeRaw } from './types';

// WorldData.verges (沿街不留裸地, scripts/lib/vergeFill.mjs) read once into rings in map metres, shared by pavements.ts,
// ground.ts and greenBelts.ts.

const read = new WeakMap<VergeRaw[], VergeData[]>();

/** A ring written as steps in decimetres, in metres. */
function unpack(q: number[]): number[] {
  const out = new Array<number>(q.length);
  let x = 0, y = 0;
  for (let i = 0; i < q.length; i += 2) { x += q[i]; y += q[i + 1]; out[i] = x / 10; out[i + 1] = y / 10; }
  return out;
}

/** The map's verges, read (none on a map made before them). */
export function vergesOf(raw: VergeRaw[] | undefined): VergeData[] {
  if (!raw?.length) return [];
  let v = read.get(raw);
  if (!v) {
    v = raw.map((r) => ({ k: r.k, p: unpack(r.q), hl: r.h?.map(unpack), e: r.e ?? '', he: r.he, a: r.a, s: r.s?.map((n) => n / 10) }));
    read.set(raw, v);
  }
  return v;
}
