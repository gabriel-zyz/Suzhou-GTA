import { planWalker } from './metro-plan-trip.mjs';
// Exercise the real bindings on a landing while both sides of the door are
// visible. The menu and the map must leave the walker exactly where it was.
async function landingControls() {
  const { metro, view, renderer, hud, pause, bigMap } = window.__game;
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const tap = async (code) => {
    key(code, true);
    key(code, false);
    await frame();
  };
  const x = metro.x,
    z = metro.z,
    station = metro.service;
  await tap('KeyH');
  const keys = [...document.querySelectorAll('#help kbd')].map((k) => k.textContent);
  if (!hud.helpShown || keys.includes('T') || !['C', 'V', 'Q', 'M'].every((k) => keys.includes(k))) return 'help';
  await tap('KeyH');
  if (hud.helpShown) return 'dismiss help';
  const yaw = metro.model.camera.rotation.y;
  key('KeyC', true);
  await frame();
  if (!view.lookBack || Math.cos(metro.model.camera.rotation.y - yaw) > -0.99) return 'look back';
  key('KeyC', false);
  await frame();
  if (view.lookBack || Math.cos(metro.model.camera.rotation.y - yaw) < 0.99) return 'look forward';
  const start = view.views.footView;
  for (let i = 1; i <= view.views.foot.length; i++) {
    await tap('KeyV');
    if (view.views.footView !== (start + i) % view.views.foot.length) return 'cycle view';
  }
  const distance = view.distance;
  const wheel = (deltaY) => renderer.domElement.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
  wheel(-200);
  await frame();
  if (view.distance >= distance) return 'zoom';
  wheel(250);
  await frame();
  if (Math.abs(view.distance - distance) > 1e-5) return 'restore zoom';
  await tap('KeyM');
  if (!bigMap.isOpen) return 'map';
  await tap('KeyM');
  if (bigMap.isOpen) return 'dismiss map';
  await tap('Escape');
  if (!pause.isOpen || pause.needsShot) return 'pause';
  const time = metro.clock;
  const shot = document.querySelector('.pause-shot');
  const pixels = shot.getContext('2d').getImageData(0, 0, shot.width, shot.height).data;
  if (!pixels.some((v, index) => index % 4 !== 3 && v > 70)) return 'empty pause frame';
  await new Promise((resolve) => setTimeout(resolve, 450));
  if (metro.clock !== time) return 'clock during pause';
  await tap('Escape');
  if (pause.isOpen || metro.service !== station || x !== metro.x || z !== metro.z) return 'resume';
  return 'ok';
}

// A fresh spawn sets up each independent test. Everything from one entrance
// to the next uses the in-game movement controller and the normal return path.
export async function accessTrip({ evaluate, run, check, snap, sleep, walk }) {
  const P = Math.PI;
  const waitFor = async (expr, limit = 290) => {
    for (let j = 0; j < limit; j++) {
      if (await evaluate('(()=>{const g=__game,m=g.metro;return ' + expr + '})()')) return;
      await sleep(80);
    }
    await run('return [m?.service,g.player.position,m.x,m.z,m.yaw]');
    throw Error('Condition timed out ' + expr);
  };
  const enter = async (station) => {
    await run('g.input.down.add("KeyW")');
    await waitFor('!!m.service');
    await run('g.input.down.clear();return [m.service.station,m.x,m.z,m.yaw]');
    await check('m.service.station===' + JSON.stringify(station));
  };
  const leave = async (owner) => {
    await run('g.input.down.add("KeyW")');
    await waitFor('!m.service');
    await run('g.input.down.clear();return [g.player.position,g.view.yaw]');
    await check('m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.station===' + JSON.stringify(owner));
  };
  const faults = [];
  const fresh = async (key, name, offset = 0, distance = 2.12, pitch = 0.225) => {
    await check('!m.service');
    await run(`const e=m.entries.find(e=>e.station+e.number===${JSON.stringify(key)});
    g.view.yaw=e.angle+${offset};g.view.pitch=${pitch};
    g.player.teleport(e.x+${distance}*Math.sin(e.angle),e.y-${distance}*Math.cos(e.angle),e.angle+Math.PI,e.z);
    g.view.cut();g.input.down.clear();return [e.station+e.number,e.angle,e.widthScale,e.architecture]`);
    await sleep(240);
    // A bad street-side frame at one porch is reported at the end, so the
    // porches after it are still checked; the run still fails (B253).
    try {
      await snap('entry-' + name);
    } catch (error) {
      if (!String(error.message).includes('画面不对')) throw error;
      console.log(error.message);
      faults.push(error.message);
    }
  };
  await snap('entry-basin');
  // The very same stairs and railings are present on both sides of the
  // threshold. The low-detail cap must never cover the live treads.
  await check('m.opening?.e?.station==="北寺塔" && m.model.optics.street.active');
  await run('window.entryHall=m.hall;window.entryShell=m.buildings.get(m.opening.e)');
  await check(
    'm.buildings.get(m.near(g.player.position.x,-g.player.position.z,g.player.position.y)).getObjectByName("surface-only")?.children.length>0',
  );
  await enter('北寺塔');
  await snap('entry-basin-top');
  await check('m.hall===window.entryHall && m.buildings.get(m.opening.e)===window.entryShell');
  await check('window.entryShell.getObjectByName("surface-only").visible===false');
  const controls = await evaluate('(' + landingControls.toString() + ')()');
  if (controls !== 'ok') throw Error('Landing controls: ' + controls);
  console.log('Landing controls, map, pause snapshot and resume passed');
  // Down the exit flight of the planned hall (B255) and onto each escalator
  // from its own landing: the belts carry the walker the right way.
  const walkTo = planWalker(evaluate);
  const door = await evaluate('__game.metro.debugDoor("北寺塔","3")');
  if (!door?.flight) throw Error('北寺塔 3 口没有楼梯');
  const f = door.flight;
  await walkTo([f.mid], 'basin-mid');
  await snap('entry-basin-mid');
  await walkTo([f.foot], 'basin-foot');
  await snap('entry-basin-foot');
  await check('m.anchor.belts===2');
  const street = await evaluate('12-__game.metro.sf.pose.y'),
    hall = street - 6;
  await walkTo([f.foot, f.up.entry, f.up.from], 'belt-up');
  await run('for(let i=0;i<120;i++)m.update(.04,g.input);return [m.x,m.z,m.y,m.pace]');
  await check(`m.y>${hall + 1} && m.pace===0`);
  await snap('entry-escalator-up');
  await run('for(let i=0;i<400&&m.service;i++)m.update(.04,g.input);return [m.x,m.z,m.y,m.service?.station,m.gate()?.d]');
  await check(`m.y>${street - 0.5} && m.service.station==="北寺塔"`);
  // The top landing of an uncovered porch is already the street's: stand
  // on the down belt a step below it.
  await run(`const p=${JSON.stringify(f.down.from)},q=m.faceB?{x:-p.x,z:12.2-p.z}:p;
    m.x=q.x;m.z=q.z;m.y=m.sf.floor(q.x,q.z,${street},true);return [m.x,m.z,m.y]`);
  await run('for(let i=0;i<120;i++)m.update(.04,g.input);return [m.x,m.z,m.y,m.pace]');
  await check(`m.y<${street - 1} && m.pace===0`);
  await snap('entry-escalator-down');
  await run('for(let i=0;i<400;i++)m.update(.04,g.input);return [m.x,m.z,m.y]');
  await check(`Math.abs(m.y-${hall})<0.25`);
  await walkTo([f.foot, f.mid], 'basin-climb');
  await snap('entry-basin-up');
  await walkTo([f.top, door.door], 'basin-top', true);
  await snap('entry-basin-sky');
  await leave('北寺塔');
  await snap('entry-basin-end');
  for (const [key, name] of [
    ['北寺塔1', 'brick'],
    ['养育巷1', 'wave'],
    ['乐桥4', 'stone'],
    ['三元坊1', 'court'],
    ['南门1', 'mall'],
    ['南园北路1', 'bay'],
    ['拙政园苏博1', 'skylight'],
    ['南门4', 'lift'],
  ]) {
    await fresh(key, name, 0.37);
  }
  await fresh('南门4', 'cab', 0, 1.52);
  await enter('南门');
  await run(
    'g.input.down.add("KeyW");for(let i=0;i<57;i++)m.update(.04,g.input);g.input.down.clear();return [m.x,m.lift.y,m.lift.busy]',
  );
  await check('m.lift.busy&&m.lift.y>6&&m.lift.y<12');
  await snap('entry-lift-down');
  await run('for(let i=0;i<160;i++)m.update(.04,g.input)');
  await check('!m.lift.busy&&m.lift.y===6');
  const lift = await evaluate('__game.metro.debugDoor("南门","4")');
  // The corridor runs from the hall mouth to the lobby: out of the cabin
  // backwards along it, then in again.
  // (its last point is the lobby the cabin opens onto, already behind the walker).
  await walkTo([...lift.path].reverse().slice(1), 'lift-out');
  await snap('entry-lift-hall');
  // Up to the lobby; the cabin opens to a walker pressing on towards it.
  await walkTo(lift.path.slice(0, -1), 'lift-in');
  await run(
    `const p=${JSON.stringify(lift.cabin)},q=m.faceB?{x:-p.x,z:12.2-p.z}:p;g.input.down.add("KeyW");` +
      'for(let i=0;i<500&&!m.lift.busy;i++){m.yaw=Math.atan2(m.x-q.x,m.z-q.z);m.update(.04,g.input);}' +
      'for(let i=0;i<20;i++)m.update(.04,g.input);g.input.down.clear();return [m.x,m.z,m.lift.y,m.lift.busy]',
  );
  await check('m.lift.busy&&m.lift.upward');
  await snap('entry-lift-up');
  await run('for(let i=0;i<130;i++)m.update(.04,g.input)');
  await check('!m.lift.busy&&m.lift.y===12');
  await leave('南门');
  for (const [owner, north, south, id, end, tag] of [
    ['察乐通道', '察院场', '乐桥', '7A', '3', 'chale'],
    ['悬临通道', '悬桥巷', '临顿路', '2', '4', 'xuanlin'],
  ]) {
    await fresh(owner + id, tag, 0, 1.56, 0.42);
    await enter(north);
    await snap('entry-' + tag + '-top');
    // Along the gallery of the planned halls (B255) to its middle, where the
    // walker becomes the far station's.
    // Down the entrance's own flight and corridor into the gallery first.
    const way = await evaluate(`__game.metro.debugDoor(${JSON.stringify(owner)},${JSON.stringify(id)})`);
    await walkTo([...(way.flight ? [way.flight.mid, way.flight.foot] : []), ...[...way.path].reverse()], tag + '-in');
    await check('!!m.sf.galleryAlong(m.x,m.z)');
    const length = await evaluate('__game.metro.sf.plan.gallery.length');
    await walkTo(await evaluate(`__game.metro.debugGallery(${length / 2 - 3})`), tag + '-north');
    await snap('entry-' + tag + '-north');
    await walkTo(await evaluate(`__game.metro.debugGallery(${length / 2 + 3})`), tag + '-cross');
    await check('m.service.station==="' + south + '"');
    await snap('entry-' + tag + '-south');
    const out = await evaluate(`__game.metro.debugDoor(${JSON.stringify(owner)},${JSON.stringify(end)})`);
    await walkTo(out.walk, tag + '-hall');
    await snap('entry-' + tag + '-hall');
    await walkTo([...out.path, out.door], tag + '-exit', true);
    await snap('entry-' + tag + '-exit');
    await leave(owner);
    await check('m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="' + end + '"');
    await snap('entry-' + tag + '-street');
  }
  if (faults.length) throw Error(faults.length + ' 张站口街面截图画面不对：\n' + faults.join('\n'));
}
