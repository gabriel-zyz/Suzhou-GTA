import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A separate test spawn for a station that was not prepared at game load.
// Select a clear public approach, then release the normal controls. Nothing
// writes a position, advances the clock or forces a frame during the walk.
function startAway() {
  const g = window.__game,
    m = g.metro;
  for (const range of [25, 20, 16]) {
    for (const [index, e] of m.entries.entries()) {
      if (e.hub || e.station.endsWith('通道') || e.architecture === 'lift' || m.halls.has(e.station)) continue;
      const x = e.x + range * Math.sin(e.angle),
        y = e.y - range * Math.cos(e.angle);
      if (m.near(x, y, e.z, range + 0.1) !== e) continue;
      if (g.walls.raycast(x, y, e.z + 1.2, e.x, e.y, e.z + 1.2) < 0.999) continue;
      let clear = true;
      for (let d = 0; d <= range; d += 0.33) {
        const h = g.rescue.clear(e.x + d * Math.sin(e.angle), e.y - d * Math.cos(e.angle));
        if (h === null || Math.abs(h - e.z) > 0.32) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      g.player.teleport(x, y, e.angle + Math.PI, e.z);
      g.view.yaw = e.angle;
      g.view.cut();
      return { index, range };
    }
  }
}

// Sample actual presented game frames. No teleport, camera cut, screenshot or
// simulated clock ticks during the timing run. Measure in doorway coordinates.
function trace(reverse, photos, arrows, zoom, approach, run, deep, repeat) {
  // Turning with the mouse resets the idle camera timer. Assigning yaw
  // directly lets the follow assist steer off centre in a long corridor.
  function face(view, yaw) {
    const start = view.yaw;
    view.rotate(1, 0);
    view.rotate((view.yaw - yaw) / (start - view.yaw), 0);
  }
  const g = window.__game,
    m = g.metro,
    p = g.player,
    input = g.input;
  const e = approach ? m.entries[approach.index] : m.near(p.position.x, -p.position.z, p.position.y);
  const sin = Math.sin(e.angle),
    cos = Math.cos(e.angle);
  const cut = ['basin', 'cut'].includes(e.architecture) ? 3.45 : 0;
  const local = (point) => [
    (point.x - e.x) * cos - (point.z + e.y) * sin,
    point.y - e.z,
    -(point.x - e.x) * sin - (point.z + e.y) * cos,
  ];
  const frames = [],
    shots = [];
  const forward = arrows ? 'ArrowUp' : 'KeyW',
    back = arrows ? 'ArrowDown' : 'KeyS';
  if (repeat) face(g.view, e.angle);
  if (zoom) g.view.configure({ footView: 0 });
  const ids = new Set(g.renderer.info.programs.map((p) => p.id));
  const marks = [
    [-1, 1],
    [cut ? 0.26 : 2.8, 1],
    [cut ? 0.5 : 3.1, 1],
    [cut ? 1.1 : 4.16, 1],
    [cut ? 2 : 5.45, 1],
    [cut ? 3.65 : 6.91, 1],
    [cut ? 5 : 8.42, 1],
    [cut ? 6.6 : 10.1, 1],
    [cut ? 6.5 : 10, 2],
    [cut ? 4 : 7.2, 2],
    [cut ? 2.1 : 4.08, 2],
    [0.29, 2],
    [0.1, 2],
    [-0.55, 2],
  ];
  const org = [],
    elements = ['hud', 'minimap', 'location', 'street', 'clock'].map((id) => document.getElementById(id));
  const visible = (el) => el.isConnected && !el.hidden && getComputedStyle(el).display !== 'none';
  const wrap = (obj, key, f) => {
    const fn = obj[key];
    if (!fn) return;
    obj[key] = function (...args) {
      return f(fn.bind(this), args);
    };
    org.push(() => {
      obj[key] = fn;
    });
  };
  let last = performance.now(),
    startFrame = last,
    dt = 0,
    phase = 0,
    draws = 0,
    room = false,
    ms = {},
    maps = 0;
  let hero = 0,
    grades = 0,
    portal,
    pin;
  const model = m.model,
    view = g.view,
    crowd = m.crowd;
  wrap(g.resolution, 'tick', (fn, args) => {
    startFrame = performance.now();
    return fn(...args);
  });
  wrap(g.figures, 'add', (fn, args) => {
    if (args[1] === p.look) hero++;
    return fn(...args);
  });
  if (g.grade)
    wrap(g.grade, 'present', (fn, args) => {
      grades++;
      return fn(...args);
    });
  for (const key of ['approach', 'render', 'streetView', 'update'])
    wrap(m, key, (fn, args) => {
      const start = performance.now();
      const result = fn(...args);
      ms[key] = performance.now() - start;
      if (key === 'update') dt = args[0];
      if (key === 'streetView') dt = args[2];
      if (key === 'render') room = !!m.service;
      return result;
    });
  wrap(g.renderer, 'render', (fn, args) => {
    if (!g.renderer.getRenderTarget()) draws++;

    return fn(...args);
  });
  wrap(g.minimap, 'draw', (fn, args) => {
    maps++;
    pin = args.slice(0, 2);
    return fn(...args);
  });
  return new Promise((resolve) => {
    const finish = (error) => {
      org.forEach((f) => f());
      input.down.clear();
      resolve({ name: e.station + e.number, frames, shots, error });
    };
    wrap(input, 'endFrame', (fn, args) => {
      fn(...args);
      const now = performance.now(),
        gate = m.service && m.gate();
      const camera = room ? m.model.camera : g.camera;
      let eye = local(camera.position);
      let d = local(p.position)[2];
      if (gate && !portal) portal = gate.portal;
      // The hall extends beyond the last part of the entrance collision
      // mask. Keep measuring relative to the same door on the way back.
      if (room && portal) {
        const { x, z, dx, dz } = portal,
          a = camera.position;
        eye = [(a.x - x) * dz - (a.z - z) * dx, a.y - (e.hub ? 18 : 12), (x - a.x) * dx + (z - a.z) * dz - cut];
        d = (x - m.x) * dx + (z - m.z) * dz - cut;
      }
      const compiled = g.renderer.info.programs
        .filter((p) => !ids.has(p.id))
        .map((p) => [p.id, p.type, p.cacheKey.slice(-120)]);
      compiled.forEach((p) => ids.add(p[0]));
      frames.push({
        phase,
        ms,
        compiled,
        scale: g.resolution.scale,
        interval: now - last,
        frameWork: now - startFrame,
        laps: window.__prof?.laps,
        dt,
        speed: room ? m.speed : p.speed,
        draws,
        maps,
        d,
        eye,
        room,
        inStation: !!m.service,
        hero,
        pin,
        live: !!m.opening,
        city: !!m.opening && m.model.optics.street.active,
        tracks: m.model.trackLevel.visible,
        lift: m.lift.busy,
        graded: g.grade ? grades === 1 : grades === 0,
        same: model === m.model && view === g.view && crowd === m.crowd,
        yaw: m.mapYaw,
        prompt: g.hud.promptText,
        fov: camera.fov,
        pitch: Math.asin(camera.getWorldDirection(camera.position.clone()).y),
        hud: elements.every(visible),
        programs: g.renderer.info.programs.length,
      });
      if (photos && marks.length && phase === marks[0][1] && (d - marks[0][0]) * (phase === 1 ? 1 : -1) >= 0) {
        marks.shift();
        shots.push(g.renderer.domElement.toDataURL('image/jpeg', 0.91).split(',')[1]);
      }
      last = now;
      ms = {};
      draws = maps = hero = grades = 0;
      room = false;
      if (phase === 1 && portal && !m.service) return finish('exited before reaching turn');
      if (phase === 1 && !portal && Math.abs(local(p.position)[0]) > 3) return finish('missed the entrance');
      if (frames.length > (deep ? 5200 : approach ? 2600 : 1600)) return finish('blocked');
      const goal = deep && portal ? (e.hub || portal.dz ? 17.5 : Math.abs(portal.x) - 12.5) : photos ? 10.6 : 6.2;
      if (phase === 0 && frames.length >= 14) {
        input.down.add(forward);
        if (run) input.down.add('ShiftLeft');
        phase = 1;
      } else if (phase === 1 && m.service && d + cut > goal) {
        if (reverse) face(view, m.yaw + Math.PI);
        else {
          input.down.delete(forward);
          input.down.add(back);
        }
        phase = 2;
      } else if (phase === 2 && !m.service && d < -0.85) {
        input.down.clear();
        phase = 3;
      } else if (phase === 3 && frames.at(-5)?.phase === 3) finish();
    });
  });
}
export async function seamTrip({ evaluate, OUT, repeat = false }) {
  const photos = process.argv.includes('--photos');
  let approach;
  if (!repeat && process.argv.includes('--approach')) {
    approach = await evaluate('(' + startAway.toString() + ')()');
    if (!approach) throw Error('No clear approach');
    console.log('Walking from', approach.range, 'm outside an uncached station');
  }
  const args = [
    !process.argv.includes('--back'),
    photos,
    process.argv.includes('--arrows'),
    process.argv.includes('--near'),
    approach,
    process.argv.includes('--run'),
    process.argv.includes('--deep'),
    repeat,
  ];
  const report = await evaluate('(' + trace.toString() + ')(...' + JSON.stringify(args) + ')');
  if (!report) throw Error('no trace');
  for (const [i, shot] of report.shots.entries())
    writeFileSync(join(OUT, 'metro-frame' + i + '.jpg'), Buffer.from(shot, 'base64'));
  delete report.shots;
  writeFileSync(join(OUT, 'metro-seam.json'), JSON.stringify(report, null, 2));
  const { name, frames, error } = report;
  if (error) throw Error(error + ' ' + JSON.stringify(frames.at(-1)));
  const changes = frames.map((f, i) => (i > 0 && f.inStation !== frames[i - 1].inStation ? i : -1)).filter((i) => i > 0);
  const max = (fs, key) => Math.max(...fs.map(key));
  const diff = (f, b) => Math.hypot(...f.eye.map((v, j) => v - b.eye[j]));
  const pinStep = (f, b) => Math.hypot(f.pin[0] - b.pin[0], f.pin[1] - b.pin[1]);
  const sprint = process.argv.includes('--run');
  // Holding Shift for a second accelerates from 4.2 to 7.5 m/s. At a
  // 50 ms physics step the feet, camera and map can all advance 37.5 cm.
  // Only allow the extra distance if the measured stride, map and eye
  // agree, including direction. Keep the normal limit for other frames.
  const followsRunner = (f, b) => {
    const advance = f.d - b.d;
    return (
      sprint &&
      Math.abs(advance) > 0.24 &&
      Math.abs(Math.abs(advance) - Math.min(f.speed, 7.5) * Math.min(f.dt, 0.05)) < 0.012 &&
      Math.abs(pinStep(f, b) - Math.abs(advance)) < 0.015 &&
      Math.hypot(f.eye[0] - b.eye[0], f.eye[1] - b.eye[1], f.eye[2] - b.eye[2] - advance) < 0.095
    );
  };
  const moving = frames.filter((f) => f.phase === 1 || f.phase === 2);
  const times = moving.map((f) => f.interval).sort((a, b) => a - b);
  console.log(
    name,
    frames.length,
    'frames',
    photos ? '(capture time included)' : '',
    'median',
    times[times.length >> 1].toFixed(1),
    'p95',
    times[Math.floor(times.length * 0.95)].toFixed(1),
  );
  for (const i of changes) {
    const sample = frames.slice(i - 2, i + 5),
      f = frames[i];
    console.log(
      f.inStation ? 'enter' : 'leave',
      i,
      'max ms',
      max(sample, (f) => f.interval).toFixed(1),
      'CPU approach',
      max(sample, (f) => f.ms.approach ?? 0).toFixed(1),
      'programs',
      sample.at(-1).programs - sample[0].programs,
      'eye step',
      max(sample.slice(1), (f) => diff(f, frames[frames.indexOf(f) - 1])).toFixed(3),
      'FOV span',
      (max(sample, (f) => f.fov) + max(sample, (f) => -f.fov)).toFixed(2),
    );
    const previous = frames[i - 1];
    const newPrograms = sample.flatMap((q) => q.compiled);
    if (newPrograms.length) throw Error('shader compilation at sill ' + JSON.stringify(newPrograms));
    if (
      sample
        .slice(1)
        .some(
          (current, j) =>
            (diff(current, sample[j]) > 0.24 && !followsRunner(current, sample[j])) ||
            Math.abs(current.pitch - sample[j].pitch) > 0.08 ||
            Math.abs(current.fov - sample[j].fov) > 1,
        ) ||
      Math.cos(f.yaw - previous.yaw) < 0.999 ||
      f.prompt !== previous.prompt ||
      !previous.live ||
      !f.live ||
      (pinStep(f, previous) > 0.24 && !followsRunner(f, previous))
    )
      throw Error('discontinuity at sill ' + JSON.stringify([previous, f]));
  }
  console.log(
    'frames without HUD, minimap, scene',
    ...['hud', 'maps', 'draws'].map((k) => frames.filter((f) => !f[k]).length),
  );
  if (process.argv.includes('--deep')) {
    // Measure the first street draw separately. The driver may not block
    // for submitted work until several frames after the doorway appears.
    const show = frames.findIndex((f) => f.phase === 2 && f.inStation && f.city);
    if (show < 0 || !frames.slice(0, show).some((f) => f.inStation && !f.city))
      throw Error('street never left and reappeared in view');
    const returnView = frames.slice(show, show + 10);
    console.log('street returns', show, '10-frame max ms', max(returnView, (f) => f.interval).toFixed(1));
  }
  if (!photos)
    console.log(
      'slowest moving frame',
      times.at(-1).toFixed(1),
      'ms, new programs while walking',
      moving.flatMap((f) => f.compiled).length,
    );
  const errors = await evaluate('window.metroTestErrors');
  if (errors.length) throw Error(errors.join(' '));
  if (changes.length !== 2) throw Error('did not cross in both directions');
  if (frames.some((f) => f.inStation && f.lift && f.tracks)) throw Error('tracks visible during lift ride');
  if (process.argv.includes('--lift') && [1, 2].some((phase) => !frames.some((f) => f.lift && f.phase === phase)))
    throw Error('missing a lift ride');
  const lost = frames.find((f) => !f.hud || f.maps !== 1 || f.draws !== 1 || f.hero !== 1 || !f.graded || !f.same);
  if (lost) throw Error('inconsistent presentation ' + JSON.stringify(lost));
}
