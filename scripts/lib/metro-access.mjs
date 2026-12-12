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
    await check(
      'm.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.station===' + JSON.stringify(owner),
    );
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
  await walk(-P / 2, 'x', -21);
  await snap('entry-basin-mid');
  await walk(-P / 2, 'x', -11);
  await snap('entry-basin-foot');
  // Step onto each physical belt from its own landing. Reversing the
  // reference frame must not reverse an escalator's travel direction.
  const width = await evaluate('__game.metro.entries.find(e=>e.station==="北寺塔"&&e.number==="3").widthScale');
  await check('m.anchor.belts===2');
  await walk(P, 'z', 29.5 + width * 1.04);
  await walk(P / 2, 'x', -15.93);
  await run('for(let i=0;i<260;i++)m.update(.04,g.input);return [m.x,m.z,m.pace]');
  await check('m.x< -20.86 && m.x> -21.18 && m.pace===0');
  await snap('entry-escalator-up');
  await run('for(let i=0;i<415;i++)m.update(.04,g.input);return [m.x,m.z]');
  await check('m.x< -28.25 && m.x> -28.32 && m.service.station==="北寺塔"');
  await walk(0, 'z', 29.5 - width * 1.04);
  await walk(-P / 2, 'x', -28.05);
  await run('for(let i=0;i<312;i++)m.update(.04,g.input);return [m.x,m.z,m.pace]');
  await check('m.x> -22.13 && m.x< -21.82 && m.pace===0');
  await snap('entry-escalator-down');
  await run('for(let i=0;i<405;i++)m.update(.04,g.input);return [m.x,m.z]');
  await check('m.x> -15.84 && m.x< -15.76');
  await walk(-P / 2, 'x', -13.2);
  await walk(P, 'z', 29.5);
  await walk(P / 2, 'x', -24);
  await snap('entry-basin-up');
  await walk(P / 2, 'x', -27.88);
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
  await walk(-P / 2, 'x', -11);
  await snap('entry-lift-hall');
  await walk(P / 2, 'x', -30.6);
  await run(
    'g.input.down.add("KeyW");for(let i=0;i<83;i++)m.update(.04,g.input);g.input.down.clear();return [m.x,m.lift.y,m.lift.busy]',
  );
  await check('m.lift.busy&&m.lift.upward');
  await snap('entry-lift-up');
  await run('for(let i=0;i<130;i++)m.update(.04,g.input)');
  await check('!m.lift.busy&&m.lift.y===12');
  await leave('南门');
  for (const [owner, north, south, id, at, far, branch, end, side, tag] of [
    ['察乐通道', '察院场', '乐桥', '7A', 57, 87, -42, '3', -1, 'chale'],
    ['悬临通道', '悬桥巷', '临顿路', '2', 106, 112, -48, '4', -1, 'xuanlin'],
  ]) {
    await fresh(owner + id, tag, 0, 1.56, 0.42);
    await enter(north);
    await check('Math.abs(m.x-(' + at + '))<.44');
    await snap('entry-' + tag + '-top');
    await walk(0, 'z', 32);
    await walk(-P / 2, 'x', far);
    await snap('entry-' + tag + '-north');
    await run(
      'g.input.down.add("KeyW");for(let j=0;j<90;j++)m.update(.032,g.input);g.input.down.clear();return [m.x,m.z,m.service.station]',
    );
    await check('m.service.station==="' + south + '"');
    await snap('entry-' + tag + '-south');
    await walk(-P / 2, 'x', -10);
    await snap('entry-' + tag + '-hall');
    await walk(P / 2, 'x', branch);
    await walk(side > 0 ? P : 0, 'z', 32 + side * 13.3);
    await snap('entry-' + tag + '-exit');
    await leave(owner);
    await check('m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="' + end + '"');
    await snap('entry-' + tag + '-street');
  }
  if (faults.length) throw Error(faults.length + ' 张站口街面截图画面不对：\n' + faults.join('\n'));
}
