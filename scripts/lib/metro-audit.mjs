// Start each independent test on the public approach. Drive the actual
// surface, lift and station controllers, including the two frame changes.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

function traverse(index) {
  const g = window.__game,
    m = g.metro,
    p = g.player,
    view = g.view,
    e = m.entries[index];
  const dt = 0.025,
    c = Math.cos(e.angle),
    s = Math.sin(e.angle);
  const local = () => ({
    u: (p.position.x - e.x) * c + (-p.position.z - e.y) * s,
    d: -(p.position.x - e.x) * s + (-p.position.z - e.y) * c,
  });
  const label = e.station + e.number;
  const out = { label };
  const camera = g.camera;
  const lens = () => ({ eye: camera.position.clone(), orientation: camera.quaternion.clone(), fov: camera.fov });
  const continuous = (before, key) => {
    const step = camera.position.distanceTo(before.eye);
    const angle = camera.quaternion.angleTo(before.orientation);
    const zoom = Math.abs(camera.fov - before.fov);
    out[key] = {
      step,
      angle,
      zoom,
      from: before.eye.toArray().map((v) => +v.toFixed(2)),
      to: camera.position.toArray().map((v) => +v.toFixed(2)),
      fov: [before.fov, camera.fov].map((v) => +v.toFixed(1)),
    };
    return step <= 0.24 && angle <= 0.08 && zoom <= 1;
  };
  const fail = (why) => ({ ...out, why, feet: local(), h: p.position.y, coord: [m.x, m.z] });
  try {
    g.input.down.clear();
    // Exercise the whole path from the pavement through the shop fronts.
    // A start under the tiled awning misses an intact shop across the door.
    const approach = label === '北寺塔1' ? 4.86 : 1.5;
    if (label === '北寺塔1') {
      for (const u of [-0.66, 0, 0.66]) {
        const x = e.x + u * c,
          y = e.y + u * s,
          h = e.z + 1.52;
        if (g.walls.raycast(x, y, h, x + approach * s, y - approach * c, h) < 0.99)
          return fail('shop across public approach');
      }
    }
    p.teleport(e.x + approach * s, e.y - approach * c, e.angle + Math.PI, e.z);
    view.yaw = e.angle;
    view.pitch = 0.21;
    view.cut();
    view.onFoot(p.heading, 0, 0, 0);
    view.update(dt, p.position);
    out.streetRange = g.camera.position.distanceTo(p.position);
    g.input.down.add('KeyW');
    // Include the street walk at normal (1.4 m/s) speed in the budget.
    // The doorway is 2.96 m past the sill on a covered entrance.
    const walkFrames = Math.ceil((approach + 3.68) / (dt * 1.4));
    for (let j = 0; j < walkFrames && !m.service; j++) {
      p.update(dt, g.input, e.angle);
      view.onFoot(p.heading, p.speed, p.bob, 0);
      view.update(dt, p.position);
      const n = m.near(p.position.x, -p.position.z, p.position.y);
      if (n) m.approach(n);
    }
    if (!m.service || m.anchor !== e) return fail('entrance');
    const gate = m.gate(),
      dir = m.yaw;
    if (!gate) return fail('missing door');
    out.forwardError = Math.abs(Math.atan2(Math.sin(dir + gate.angle - e.angle), Math.cos(dir + gate.angle - e.angle)));
    out.sill = Math.max(
      Math.abs(local().u - gate.u),
      Math.abs(local().d - gate.d + (['basin', 'cut'].includes(e.architecture) ? 3.45 : 0)),
    );
    if (out.sill > 0.025 || out.forwardError > 0.0001) return fail('alignment');
    // Compare the actual street camera on either side of each crossing.
    // Its smoothing history must travel with the walker in both directions.
    const arriving = lens();
    const fx = m.x,
      fz = m.z;
    // The lower end of the flight is 16 m in, including the landing.
    for (let j = 0; j < 1270 && Math.hypot(m.x - gate.portal.x, m.z - gate.portal.z) < 16.52; j++) {
      if (m.update(dt, g.input)) return fail('unexpected street exit');
      if (j === 0) {
        m.focusStreet(camera, dt);
        if (!continuous(arriving, 'enter')) return fail('camera entering');
      }
    }
    if (Math.hypot(m.x - gate.portal.x, m.z - gate.portal.z) < 16.49) return fail('stairs down');
    out.descended = Math.hypot(m.x - fx, m.z - fz);
    m.yaw = dir + Math.PI;
    let exit;
    for (let j = 0; j < 1270 && !exit; j++) {
      exit = m.update(dt, g.input);
      if (!exit && m.gate()?.d < 8) m.focusStreet(camera, dt);
    }
    if (!exit || m.service) return fail('stairs up');
    if (exit.number !== e.number || exit.station !== e.station) return fail('wrong exit');
    const leaving = lens();
    p.resumeWalk(exit.x, exit.y, exit.heading, exit.z, exit.pace, exit.phase, dt);
    view.onFoot(p.heading, p.speed, p.bob, 0);
    view.update(dt, p.position);
    if (!continuous(leaving, 'leave')) return fail('camera leaving');
    out.outside = local();
    for (let j = 0; j < 19; j++) p.update(dt, g.input, view.yaw);
    if (local().d > -0.44 || Math.abs(local().u) > 0.37) return fail('street blocked');
    return out;
  } catch (error) {
    return fail(String(error.stack));
  } finally {
    g.input.down.clear();
  }
}

// A walker coming up the stair must not face a wall or a house front within
// 3 m (B253: Sanyuanfang 1 was turned to stare at a yard wall). Same chest
// height line as entrance.ts ahead(). Porches listed here keep a wall in
// front for a reason that lies in the street, not in the placing.
const facingWall = {
  南门5: '口在楼 563 背后的夹弄里，现实在这栋楼临新市路的底层（ISSUES 待办 ⑤）',
};
function frontRoom() {
  const g = window.__game;
  return g.metro.entries
    .filter((e) => !e.hub)
    .map((e) => {
      const s = Math.sin(e.angle),
        c = Math.cos(e.angle);
      return [e.station + e.number, g.rescue.sight(e.x, e.y, e.x + s * 8, e.y - c * 8, e.z + 1.2)];
    });
}

export async function auditEntrances({ entries, evaluate, snap, OUT }) {
  const stats = [];
  const room = await evaluate('(' + frontRoom.toString() + ')()');
  console.log(
    'Open ground ahead of the top step under 3.5 m:',
    ...room.filter(([, d]) => d < 3.5).map(([k, d]) => k + ' ' + d.toFixed(2)),
  );
  const walled = room
    .filter(([k, d]) => d < 3 && !facingWall[k])
    .map(([k, d]) => k + ' faces a wall ' + d.toFixed(2) + ' m ahead');
  const stale = Object.keys(facingWall).filter((k) => !room.some(([n, d]) => n === k && d < 3));
  if (stale.length) walled.push('facingWall lists porches with an open front: ' + stale);
  const inspect = process.env.AUDIT_PHOTOS?.split(',') ?? [];
  // AUDIT_ONLY=临顿路4,三元坊1 runs just these round trips.
  const only = process.env.AUDIT_ONLY?.split(',');
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i],
      name = e.station + e.number;
    if (only && !only.includes(name)) continue;
    if (inspect.includes('*') || inspect.includes(name)) {
      await evaluate(`(()=>{
        const g=__game,e=g.metro.entries[${i}];
        const brick=e.station==='北寺塔'&&e.number==='1',distance=brick?2.12:1.55;
        g.player.teleport(e.x+distance*Math.sin(e.angle),e.y-distance*Math.cos(e.angle),e.angle+Math.PI,e.z);
        g.view.yaw=e.angle+(brick?.37:0);g.view.pitch=.18;g.view.cut();
      })()`);
      await snap('audit-' + name);
    }
    const result = await evaluate('(' + traverse.toString() + ')(' + i + ')');
    if (!result) throw Error('No audit for ' + name);
    stats.push(result);
    console.log(name, result.why ? JSON.stringify(result) : 'ok');
    if (result.why) {
      await snap('audit-failed-' + name);
      // After a failure the surface walker may still be standing on the
      // trigger. Move back to the public approach before the next game frame.
      await evaluate(`(()=>{
        const g=__game,m=g.metro,e=m.entries[${i}];
        m.service=undefined;m.frameAngle=0;m.setOpening();g.scene.add(g.figures.group);
        g.player.teleport(e.x+1.5*Math.sin(e.angle),e.y-1.5*Math.cos(e.angle),e.angle+Math.PI,e.z);
        g.view.cut();
      })()`);
    }
  }
  writeFileSync(join(OUT, 'metro-audit.json'), JSON.stringify(stats, null, 2));
  const errors = stats.filter((r) => r.why);
  if (errors.length || walled.length) throw Error([...errors.map((r) => r.label + ' ' + r.why), ...walled].join(', '));
  console.log(stats.length, 'independent round trips, maximum portal error', Math.max(...stats.map((r) => r.sill)));
  const views = stats.flatMap((r) => [r.enter, r.leave]);
  console.log(
    'Maximum camera step (m), angle (rad), FOV change (deg)',
    ...['step', 'angle', 'zoom'].map((k) => Math.max(...views.map((v) => v[k]))),
  );
}
