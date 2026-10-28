/**
 * Uniform grid of 2D line segments in map space (x = east, y = north).
 * Each segment carries a scalar payload: wall height for building walls,
 * name index for roads.
 */
/** Metres: further out than any of the town, and wider than any query of it. */
const LIMIT = 1e5;

export class SegmentGrid {
  private readonly cells = new Map<number, number[]>();
  private segs: number[] = []; // ax, ay, bx, by, payload
  private stamp = new Uint32Array(0);
  private query = 0;
  private readonly found: number[] = [];

  constructor(private readonly cellSize: number) {}

  /** The segments' coordinates and payloads, five numbers each (the offsets `within` gives). */
  get data(): number[] {
    return this.segs;
  }

  get count(): number {
    return this.segs.length / 5;
  }

  private key(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  add(ax: number, ay: number, bx: number, by: number, payload: number): void {
    const id = this.count;
    this.segs.push(ax, ay, bx, by, payload);
    const s = this.cellSize;
    const x0 = Math.floor(Math.min(ax, bx) / s), x1 = Math.floor(Math.max(ax, bx) / s);
    const y0 = Math.floor(Math.min(ay, by) / s), y1 = Math.floor(Math.max(ay, by) / s);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const k = this.key(cx, cy);
        let cell = this.cells.get(k);
        if (!cell) this.cells.set(k, (cell = []));
        cell.push(id);
      }
    }
  }

  /** Calls fn once for every segment whose cells overlap the box. */
  forEachNear(minX: number, minY: number, maxX: number, maxY: number, fn: (i: number, segs: number[]) => void): void {
    // Nothing out there, and a box flung far off (or wider than the town) would loop on for ever (ISSUES P24).
    if (!(maxX - minX < LIMIT && maxY - minY < LIMIT && Math.abs(minX) < LIMIT && Math.abs(minY) < LIMIT)) return;
    if (this.stamp.length < this.count) this.stamp = new Uint32Array(this.count);
    const q = ++this.query;
    const s = this.cellSize;
    for (let cx = Math.floor(minX / s); cx <= Math.floor(maxX / s); cx++) {
      for (let cy = Math.floor(minY / s); cy <= Math.floor(maxY / s); cy++) {
        const cell = this.cells.get(this.key(cx, cy));
        if (!cell) continue;
        for (const id of cell) {
          if (this.stamp[id] === q) continue;
          this.stamp[id] = q;
          fn(id * 5, this.segs);
        }
      }
    }
  }

  /**
   * The offsets into `data` of every segment whose cells overlap the box, as forEachNear without a
   * callback made for each query (ISSUES F16): the list is reused by the next query of this grid.
   */
  within(minX: number, minY: number, maxX: number, maxY: number): number[] {
    const out = this.found;
    out.length = 0;
    if (!(maxX - minX < LIMIT && maxY - minY < LIMIT && Math.abs(minX) < LIMIT && Math.abs(minY) < LIMIT)) return out;
    if (this.stamp.length < this.count) this.stamp = new Uint32Array(this.count);
    const q = ++this.query;
    const s = this.cellSize;
    for (let cx = Math.floor(minX / s); cx <= Math.floor(maxX / s); cx++) {
      for (let cy = Math.floor(minY / s); cy <= Math.floor(maxY / s); cy++) {
        const cell = this.cells.get(this.key(cx, cy));
        if (!cell) continue;
        for (let k = 0; k < cell.length; k++) {
          const id = cell[k];
          if (this.stamp[id] === q) continue;
          this.stamp[id] = q;
          out.push(id * 5);
        }
      }
    }
    return out;
  }
}
