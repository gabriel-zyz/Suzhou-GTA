// QUERY=prof node scripts/metro-smoke.mjs --transitions --cold (B257)
// Omit --cold to start directly at the station prepared by the loader.
// QUERY=prof&combos also lists each frame's first-time draws (program × target × vertex
// layout), large buffer and texture uploads; it slows frames, so don't read its timings.
// TRACE=1 saves a Chrome trace to data/cache/shots/metro-transitions-trace.json (~250 MB, delete after).
// Record consecutive game frames including the switches themselves. The ordinary
// plan smoke test advances movement between renders, missing single-frame stalls.
function drive() {
  const { metro: m, input, renderer, resolution } = window.__game;
  const frames = [];
  const ready = [...m.routes.keys()];
  const programs = new Set(renderer.info.programs.map((p) => p.id));
  let stage = 'entry',
    path,
    index = 1,
    last,
    stats = {},
    start,
    doors = 0;
  const timed = (obj, key, label = key) => {
    const fn = obj[key];
    obj[key] = function (...args) {
      const t = performance.now();
      const result = fn.apply(this, args);
      stats[label] = +(performance.now() - t).toFixed(2);
      return result;
    };
  };
  for (const key of ['walkers', 'stationHall', 'stream', 'render', 'update']) timed(m, key);
  timed(m.model.optics, 'draw');
  timed(m.crowd, 'draw', 'passengers');
  timed(m.model.optics.street, 'capture');
  timed(m.model.optics.street, 'prime');
  // Time the driver calls that can block without compiling a program:
  // texture and buffer uploads, render-target allocation, synchronous reads.
  const gl = renderer.getContext();
  for (const key of [
    'texImage2D',
    'texSubImage2D',
    'texStorage2D',
    'compressedTexImage2D',
    'bufferData',
    'renderbufferStorageMultisample',
    'readPixels',
    'getProgramParameter',
    'generateMipmap',
  ]) {
    const fn = gl[key];
    if (!fn) continue;
    gl[key] = function (...args) {
      const t = performance.now();
      const result = fn.apply(this, args);
      // With combos: name the object behind every large upload.
      const size = args[1]?.byteLength ?? (typeof args[1] === 'number' ? args[1] : 0);
      const source = args[args.length - 1];
      if ((key === 'texSubImage2D' || key === 'texImage2D' || key === 'texStorage2D') && location.search.includes('combos')) {
        const w = source?.width ?? args[3], h = source?.height ?? args[4];
        if (w * h >= 512 * 512) (stats.textures ??= []).push(`${key} ${w}x${h} ${source?.constructor?.name ?? ''} ${current || 'outside draw'}`);
      }
      if (key === 'bufferData' && size > 262144) (stats.uploads ??= []).push((current || 'outside draw') + ' ' + (size >> 10) + 'k');
      const gls = (stats.gl ??= {});
      gls[key] = +((gls[key] ?? 0) + performance.now() - t).toFixed(2);
      return result;
    };
  }
  // ANGLE builds a pipeline per program, target format, blend state and
  // vertex layout at the first draw. Record combinations seen for the first time.
  // Only with QUERY=prof&combos: the wrapper itself costs a few ms a frame.
  let current = '';
  const combos = new Set();
  const direct = renderer.renderBufferDirect.bind(renderer);
  if (location.search.includes('combos')) renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    current = `${object.name || object.parent?.name || object.type}:${material.name || material.type}`;
    direct(camera, scene, geometry, material, object, group);
    current = '';
    const rt = renderer.getRenderTarget();
    const program = renderer.properties.get(material).currentProgram;
    const layout = Object.entries(geometry.attributes)
      .map(([k, a]) => k + a.itemSize + (a.normalized ? 'n' : '') + (a.array?.constructor.name[0] ?? ''))
      .join(',');
    const key = [
      program?.id,
      rt ? `${rt.texture.format}/${rt.texture.type}/${rt.samples}/${rt.depthBuffer}/${rt.textures?.length}` : 'screen',
      material.blending,
      material.transparent,
      material.colorWrite,
      material.depthWrite,
      layout,
      object.isInstancedMesh ? 'inst' : '',
    ].join('|');
    if (!combos.has(key)) {
      combos.add(key);
      let path = '', o = object;
      for (let k = 0; k < 4 && o; k++, o = o.parent) path += (o.name || o.type) + '<';
      (stats.combos ??= []).push(`${material.type}:${material.name}:${path}|${key}`);
    }
  };
  const tick = resolution.tick.bind(resolution);
  resolution.tick = (...args) => {
    start = performance.now();
    if (last) last.gap = +(start - last.start).toFixed(2);
    tick(...args);
  };
  const render = renderer.render.bind(renderer);
  renderer.render = (...args) => {
    render(...args);
    (stats.passes ??= []).push(renderer.info.render.triangles);
  };
  const end = input.endFrame.bind(input);
  input.down.add('KeyW');
  input.down.add('ShiftLeft');
  return new Promise((resolve) => {
    const finish = (error) => {
      clearTimeout(timeout);
      input.down.clear();
      input.endFrame = end;
      resolve({ frames, ready, error, errors: window.metroTestErrors, standIns: window.__standIns, memory: renderer.info.memory });
    };
    const timeout = setTimeout(() => finish('timeout ' + index), 150000);
    input.endFrame = () => {
      end();
      const s = m.service;
      const compiled = [];
      for (const p of renderer.info.programs) {
        if (!programs.has(p.id)) {
          compiled.push(p.type);
          programs.add(p.id);
        }
      }
      last = {
        start,
        stage,
        compiled,
        cpu: +(performance.now() - start).toFixed(2),
        y: +m.y.toFixed(2),
        phase: s?.phase,
        time: s?.time,
        tracks: m.model.trackLevel.visible,
        programs: renderer.info.programs.length,
        scale: resolution.scale,
        ...stats,
      };
      performance.mark('frame ' + frames.length + ' ' + stage);
      frames.push(last);
      stats = {};
      if (!s) return;
      if (stage === 'ride') {
        if (s.phase === 'open' || s.phase === 'dwell') doors++;
        if (doors >= 35) {
          finish(s.station !== '察院场' ? 'wrong destination' : undefined);
        }
        return;
      }
      path ??= m.debugWalk('乐桥', '1', false);
      if (!path) return finish('missing entrance route');
      while (index < path.length) {
        const p = path[index],
          dx = p.x - m.x,
          dz = p.z - m.z;
        if (Math.hypot(dx, dz) > 0.29) {
          m.yaw = Math.atan2(-dx, -dz);
          if (m.y <= 6.2) stage = 'stairs';
          return;
        }
        index++;
      }
      input.down.clear();
      if (m.upper || Math.abs(m.y) > 0.1) return finish('missed platform');
      // Start in the car just before departure, run through a full trip.
      m.debugBoard(4);
      m.z = 0;
      m.yaw = Math.PI;
      Object.assign(m.service, { phase: 'close', time: 0.6, aboard: true });
      stage = 'ride';
    };
  });
}

export async function transitions(evaluate, save) {
  const result = await evaluate('(' + drive.toString() + ')()');
  if (!result) throw Error('Transition trace failed');
  save(result);
  if (result.error || result.errors.length) throw Error(JSON.stringify([result.error, result.errors]));
  for (const stage of ['entry', 'stairs', 'ride']) {
    const frames = result.frames.filter((f) => f.stage === stage && f.gap).sort((a, b) => a.gap - b.gap);
    if (!frames.length) throw Error('No frames for ' + stage);
    const at = (q) => frames[Math.floor((frames.length - 1) * q)].gap;
    console.log(stage, {
      frames: frames.length,
      median: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      max: at(1),
      compiled: frames.reduce((n, f) => n + f.compiled.length, 0),
      over50: frames.filter((f) => f.gap > 50).length,
      worstCPU: Math.max(...frames.map((f) => f.cpu)),
    });
  }
  // Before B257 each stage had a 0.6–2 s frame. Headless frames are noisy (35–80 ms on the street),
  // so only a stall of the old kind fails.
  const worst = Math.max(...result.frames.filter((f) => f.gap).map((f) => f.gap));
  if (worst > 250) throw Error('Transition stall ' + worst + ' ms');
  const arrival = result.frames.find((f) => f.stage === 'ride' && f.phase === 'open');
  if (!arrival || !result.frames.some((f) => f.stage === 'stairs' && f.tracks))
    throw Error('Missed track or arrival transition');
  console.log('Loader stand-ins', result.standIns, 'GPU memory', result.memory);
  console.log('Opening doors', arrival.gap, 'ms', 'prepared stations', result.ready.length);
  if (!['乐桥', '察院场'].every((name) => result.ready.includes(name))) throw Error('Passenger routes were not ready');
}
