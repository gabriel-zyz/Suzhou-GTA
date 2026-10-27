import type { Terrain } from './terrain';
import { vaultUnder, type Vault } from './landmarkGates';

/** Grid cell size (m) for looking things up by place. */
const CELL = 16;
const key = (cx: number, cy: number) => cx * 100003 + cy;

/**
 * What spans overhead (ISSUES P46): bridge decks over the water and over the 乐桥 cutting, viaducts, the
 * city gates' bases with their gateways, the temples' gate halls. The camera keeps out of them, so it
 * follows someone through an underpass, a gateway or under a bridge instead of popping up above.
 */
export class Overhead {
  /** Vaults by cell; cells near a deck or viaduct. */
  private readonly vaultCells = new Map<number, number[]>();
  private readonly spanCells = new Set<number>();

  constructor(private readonly terrain: Terrain, private readonly vaults: Vault[]) {
    const mark = (pts: number[], r: number) => {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
          for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
            for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) this.spanCells.add(key(cx, cy));
        }
      }
    };
    for (const d of terrain.decks) mark(d.line.pts, d.hw + 1);
    for (const v of terrain.viaducts) mark(v.line.pts, v.hw + 1);
    vaults.forEach((v, i) => {
      const r = Math.hypot(v.half, v.W);
      for (let cx = Math.floor((v.f.ox - r) / CELL); cx <= Math.floor((v.f.ox + r) / CELL); cx++)
        for (let cy = Math.floor((v.f.oy - r) / CELL); cy <= Math.floor((v.f.oy + r) / CELL); cy++) {
          const k = key(cx, cy);
          let c = this.vaultCells.get(k);
          if (!c) this.vaultCells.set(k, (c = []));
          c.push(i);
        }
    });
  }

  /** False when certainly nothing spans overhead within `r` of the point (a cheap early-out). */
  near(x: number, y: number, r: number): boolean {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) {
        const k = key(cx, cy);
        if (this.spanCells.has(k) || this.vaultCells.has(k)) return true;
      }
    return false;
  }

  /**
   * The top of whatever spans overhead at the point (a deck, a viaduct, a gate's base), the highest if more
   * than one; -Infinity where nothing does. Rain falls only above it (world/rainCover.ts).
   */
  coverTop(x: number, y: number): number {
    let top = -Infinity;
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    const c = this.vaultCells.get(k);
    if (c) for (const i of c) if (vaultUnder(this.vaults[i], x, y) !== null) top = Math.max(top, this.vaults[i].top);
    if (this.spanCells.has(k)) this.terrain.spansAt(x, y, (_under, t) => { top = Math.max(top, t); });
    return top;
  }

  /** True where the point (map x, y, height h) lies inside something spanning overhead. */
  solid(x: number, y: number, h: number): boolean {
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    const c = this.vaultCells.get(k);
    if (c) for (const i of c) {
      const v = this.vaults[i], under = vaultUnder(v, x, y);
      if (under !== null && h > under && h < v.top) return true;
    }
    if (!this.spanCells.has(k)) return false;
    let hit = false;
    this.terrain.spansAt(x, y, (under, top) => { if (h > under && h < top + 0.1) hit = true; });
    return hit;
  }
}
