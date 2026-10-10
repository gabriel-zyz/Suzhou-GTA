import type * as THREE from 'three';

/**
 * Where a frame's time goes (?prof, ISSUES F9): the main loop calls `lap(name)` after each part;
 * `read()` gives each part's average (ms a frame) since the last read, the whole frame on the main
 * thread, and the graphics card's time for the drawing (by EXT_disjoint_timer_query_webgl2, when
 * the browser offers it).
 */
export class FrameProfile {
  private t = 0;
  private begin = 0;
  private frames = 0;
  private readonly sums: Record<string, number> = {};
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly queries: WebGLQuery[] = [];
  private gpuSum = 0;
  private gpuCount = 0;
  /** This frame's laps, and the slowest frames' (main thread over SLOW_FRAME ms), with how long since the last frame began. */
  private laps: Record<string, number> = {};
  private lastBegin = 0;
  readonly slow: { gap: number; laps: Record<string, number> }[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  start(): void {
    const now = performance.now();
    // The frame just finished: if it took long on the main thread, or came long after the one before, keep its laps.
    const total = Object.values(this.laps).reduce((a, b) => a + b, 0), gap = now - this.lastBegin;
    if (this.lastBegin && (total > 20 || gap > 33)) {
      if (this.slow.length >= 30) this.slow.shift();
      this.slow.push({ gap: +gap.toFixed(1), laps: Object.fromEntries(Object.entries(this.laps).filter(([, v]) => v > 0.5).map(([k, v]) => [k, +v.toFixed(1)])) });
    }
    this.laps = {};
    this.lastBegin = now;
    this.t = this.begin = now;
    this.frames++;
  }

  lap(name: string): void {
    const now = performance.now();
    this.sums[name] = (this.sums[name] ?? 0) + now - this.t;
    this.laps[name] = (this.laps[name] ?? 0) + now - this.t;
    this.t = now;
  }

  gpuBegin(): void {
    if (!this.ext) return;
    // Collect the finished ones first.
    while (this.queries.length && this.gl.getQueryParameter(this.queries[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.queries.shift()!;
      if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
        this.gpuSum += this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6;
        this.gpuCount++;
      }
      this.gl.deleteQuery(q);
    }
    const q = this.gl.createQuery()!;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.queries.push(q);
  }

  gpuEnd(): void {
    if (this.ext) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
  }

  /** Each part's average (ms a frame) since the last read. */
  read(): Record<string, number> {
    const out: Record<string, number> = {};
    let total = 0;
    for (const [k, v] of Object.entries(this.sums)) { out[k] = +(v / Math.max(1, this.frames)).toFixed(2); total += v; this.sums[k] = 0; }
    out['main thread'] = +(total / Math.max(1, this.frames)).toFixed(2);
    out['gpu (reflection + drawing)'] = this.gpuCount ? +(this.gpuSum / this.gpuCount).toFixed(2) : -1;
    out.frames = this.frames;
    this.frames = 0;
    this.slow.length = 0;
    this.gpuSum = this.gpuCount = 0;
    void this.begin;
    return out;
  }
}
