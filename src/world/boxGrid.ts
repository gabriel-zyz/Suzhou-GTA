/**
 * A coarse grid of boxes, for the loading's "is any of these thousands of rings or segments near this point" scans
 * (ISSUES F25): it only narrows the list, the caller then runs its own test on what is left, in the list's own order.
 * So the answer is bit for bit what scanning the whole list gave, as long as the box asked for holds everything the
 * test could accept (ask a little wide: the grid never leaves out a box that touches the one asked for).
 */
export class BoxGrid {
  private readonly cells = new Map<number, number[]>();
  private stamp = new Uint32Array(64);
  private query = 0;
  private n = 0;
  private readonly found: number[] = [];
  /** Boxes too big for the grid (or not finite): every query gets them. */
  private readonly everywhere: number[] = [];

  constructor(private readonly cell: number) {}

  get count(): number {
    return this.n;
  }

  /** Adds the next box of the list; its id is its place in the order added (0, 1, 2 ...). */
  add(x0: number, y0: number, x1: number, y1: number): number {
    const id = this.n++, s = this.cell;
    const i0 = Math.floor(Math.min(x0, x1) / s), i1 = Math.floor(Math.max(x0, x1) / s), j0 = Math.floor(Math.min(y0, y1) / s), j1 = Math.floor(Math.max(y0, y1) / s);
    if (!((i1 - i0 + 1) * (j1 - j0 + 1) <= 4096)) {
      this.everywhere.push(id);
      return id;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = (i + 32768) * 65536 + (j + 32768);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
    return id;
  }

  /** The ring's box (a flat x, y list), grown by `pad`. */
  addRing(p: ArrayLike<number>, pad = 0): number {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < y0) y0 = p[i + 1];
      if (p[i + 1] > y1) y1 = p[i + 1];
    }
    return this.add(x0 - pad, y0 - pad, x1 + pad, y1 + pad);
  }

  /**
   * The ids of every box whose cells touch the box asked for (and maybe some that don't), in ascending order: the
   * order they were added in. The list is reused by the next query.
   */
  within(x0: number, y0: number, x1: number, y1: number): number[] {
    const out = this.found, s = this.cell;
    out.length = 0;
    if (this.stamp.length < this.n) {
      this.stamp = new Uint32Array(Math.max(this.n, this.stamp.length * 2));
      this.query = 0;
    }
    const q = ++this.query, stamp = this.stamp;
    for (const id of this.everywhere) out.push(id);
    const i0 = Math.floor(x0 / s), i1 = Math.floor(x1 / s), j0 = Math.floor(y0 / s), j1 = Math.floor(y1 / s);
    // A box wider than the grid could say anything of (or not a number): everything, as a whole scan would look at.
    if (!((i1 - i0 + 1) * (j1 - j0 + 1) <= 65536)) {
      out.length = 0;
      for (let id = 0; id < this.n; id++) out.push(id);
      return out;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = this.cells.get((i + 32768) * 65536 + (j + 32768));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const id = list[k];
          if (stamp[id] === q) continue;
          stamp[id] = q;
          out.push(id);
        }
      }
    }
    if (out.length > 1) out.sort(ascending);
    return out;
  }

  /** Round a point, `r` each way. */
  near(x: number, y: number, r: number): number[] {
    return this.within(x - r, y - r, x + r, y + r);
  }
}

const ascending = (a: number, b: number) => a - b;
