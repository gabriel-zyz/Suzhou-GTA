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
    this.watchPipelines(renderer);
  }

  // The distinct render pipelines of the last frames (ISSUES F26). Chrome on a Mac draws WebGL through Metal (ANGLE),
  // which keeps the pipelines it has made (a program with one vertex layout, one target format, one blending) in a
  // cache it cuts back to 64 whenever it reaches 96 (measured: nothing made again at 90 in use, every one made again
  // every frame at 107): past that the graphics process spends some 6 ms a frame making them. Counted here as ANGLE
  // keys them, near enough: the program, the formats of the attributes it reads, the target's format and samples,
  // the blending.
  private frameKeys = new Set<string>();
  private readonly ring: Set<string>[] = [];
  private pipeSum = 0;
  private pipeFrames = 0;
  private pipeMost = 0;
  private cycleMost = 0;
  private readonly owners = new Map<string, string>();

  private watchPipelines(renderer: THREE.WebGLRenderer): void {
    const interned = new Map<string, number>();
    const intern = (s: string): number => { let i = interned.get(s); if (i === undefined) interned.set(s, (i = interned.size)); return i; };
    const layouts = new WeakMap<THREE.BufferGeometry, Map<number, number>>();
    const targets = new WeakMap<object, number>();
    // (The blend function as the context has it, for the draws that blend; with blending off ANGLE resets it in the key.)
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let func = '1/0/1/0', equation = '32774/32774';
    const blendFunc = gl.blendFunc.bind(gl), blendFuncSeparate = gl.blendFuncSeparate.bind(gl), blendEquation = gl.blendEquation.bind(gl), blendEquationSeparate = gl.blendEquationSeparate.bind(gl);
    gl.blendFunc = (s, d) => { func = `${s}/${d}/${s}/${d}`; blendFunc(s, d); };
    gl.blendFuncSeparate = (s, d, sa, da) => { func = `${s}/${d}/${sa}/${da}`; blendFuncSeparate(s, d, sa, da); };
    gl.blendEquation = (m) => { equation = `${m}/${m}`; blendEquation(m); };
    gl.blendEquationSeparate = (m, ma) => { equation = `${m}/${ma}`; blendEquationSeparate(m, ma); };
    const draw = renderer.renderBufferDirect.bind(renderer);
    // (Each attribute's format read before the geometry's first draw: its array is let go once uploaded, meshBuilder.ts.)
    const formats = new WeakMap<THREE.BufferGeometry, Record<string, string>>();
    renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      let format = formats.get(geometry);
      if (!format) {
        formats.set(geometry, (format = {}));
        for (const name of Object.keys(geometry.attributes)) {
          const a = geometry.attributes[name] as THREE.BufferAttribute & { data?: { stride: number; array: ArrayLike<number> }; offset?: number; isInstancedBufferAttribute?: boolean };
          const array = a.array ?? a.data?.array;
          format[name] = `${array ? array.constructor.name : '?'}${a.itemSize}${a.normalized ? 'n' : ''}${a.isInstancedBufferAttribute ? 'I' : ''}${a.data ? `@${a.data.stride}` : ''}`;
        }
      }
      draw(camera, scene, geometry, material, object, group);
      const program = (renderer.properties.get(material) as { currentProgram?: { id: number; getAttributes(): Record<string, unknown> } }).currentProgram;
      if (!program) return;
      let byProgram = layouts.get(geometry);
      if (!byProgram) layouts.set(geometry, (byProgram = new Map()));
      let layout = byProgram.get(program.id);
      if (layout === undefined) {
        let sig = '';
        for (const name of Object.keys(program.getAttributes()).sort()) sig += `${name}:${format[name] ?? '-'},`;
        byProgram.set(program.id, (layout = intern(sig)));
      }
      const target = renderer.getRenderTarget() as (THREE.WebGLRenderTarget & { isWebGLCubeRenderTarget?: boolean }) | null;
      let t = 0;
      if (target) {
        const known = targets.get(target);
        t = known ?? intern(`t${target.samples}/${target.texture.type}/${target.texture.format}/${target.depthBuffer ? 1 : 0}${target.stencilBuffer ? 1 : 0}${target.isWebGLCubeRenderTarget ? 'c' : ''}`) + 1;
        if (known === undefined) targets.set(target, t);
      }
      const blend = material.blending !== 0 && (material.transparent || material.blending !== 1) ? `${func}/${equation}` : 'o';
      const key = `${program.id}|${layout}|${t}|${blend}${material.colorWrite ? '' : 'n'}`;
      if (!this.frameKeys.has(key)) {
        this.frameKeys.add(key);
        if (!this.owners.has(key)) {
          let top: THREE.Object3D = object;
          while (top.parent && top.parent !== scene) top = top.parent;
          this.owners.set(key, `${top.name || top.type}${target ? '' : ' (screen)'}|t${t}`);
        }
      }
    };
  }

  /** Whose pipelines the last twelve frames used: how many by target, and by the top-level group that first drew each. */
  pipelines(): { frames: number[]; cycle: number; byTarget: Record<string, number>; byGroup: [string, number][] } {
    const all = new Set<string>();
    for (const f of this.ring) for (const k of f) all.add(k);
    const byTarget: Record<string, number> = {}, byGroup = new Map<string, number>();
    for (const k of all) {
      const [group, t] = (this.owners.get(k) ?? '?|?').split('|');
      byTarget[t] = (byTarget[t] ?? 0) + 1;
      byGroup.set(group, (byGroup.get(group) ?? 0) + 1);
    }
    return { frames: this.ring.map((f) => f.size), cycle: all.size, byTarget, byGroup: [...byGroup].sort((a, b) => b[1] - a[1]) };
  }

  start(): void {
    const now = performance.now();
    // The frame just finished: if it took long on the main thread, or came long after the one before, keep its laps.
    const total = Object.values(this.laps).reduce((a, b) => a + b, 0), gap = now - this.lastBegin;
    if (this.lastBegin && (total > 20 || gap > 33)) {
      if (this.slow.length >= 30) this.slow.shift();
      this.slow.push({ gap: +gap.toFixed(1), laps: Object.fromEntries(Object.entries(this.laps).filter(([, v]) => v > 0.5).map(([k, v]) => [k, +v.toFixed(1)])) });
    }
    if (this.frameKeys.size) {
      this.pipeSum += this.frameKeys.size;
      this.pipeFrames++;
      this.pipeMost = Math.max(this.pipeMost, this.frameKeys.size);
      this.ring.push(this.frameKeys);
      if (this.ring.length > 12) this.ring.shift();
      this.frameKeys = new Set();
      if (this.frames % 12 === 0) {
        const all = new Set<string>();
        for (const f of this.ring) for (const k of f) all.add(k);
        this.cycleMost = Math.max(this.cycleMost, all.size);
      }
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
    // (ISSUES F26: 96 or more in twelve frames and Chrome's Metal layer makes every pipeline again each frame.)
    out['pipelines a frame'] = +(this.pipeSum / Math.max(1, this.pipeFrames)).toFixed(1);
    out['pipelines a frame, most'] = this.pipeMost;
    out['pipelines in 12 frames, most'] = this.cycleMost;
    this.pipeSum = this.pipeFrames = this.pipeMost = this.cycleMost = 0;
    out.frames = this.frames;
    this.frames = 0;
    this.slow.length = 0;
    this.gpuSum = this.gpuCount = 0;
    void this.begin;
    return out;
  }
}
