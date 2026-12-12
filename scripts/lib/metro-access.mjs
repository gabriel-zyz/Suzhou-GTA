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
  const fresh = async (key, name, offset = 0, distance = 2.12, pitch = 0.225) => {
    await check('!m.service');
    await run(`const e=m.entries.find(e=>e.station+e.number===${JSON.stringify(key)});
    g.view.yaw=e.angle+${offset};g.view.pitch=${pitch};
    g.player.teleport(e.x+${distance}*Math.sin(e.angle),e.y-${distance}*Math.cos(e.angle),e.angle+Math.PI,e.z);
    g.view.cut();g.input.down.clear();return [e.station+e.number,e.angle,e.widthScale,e.architecture]`);
    await sleep(240);
    await snap('entry-' + name);
  };
  await snap('entry-basin');
  // The nearby projection must cover the far treads, and those treads
  // must not be carried inside where they could close off the staircase.
  await check('m.preview.window.visible');
  await check(
    'm.buildings.get(m.near(g.player.position.x,-g.player.position.z,g.player.position.y)).getObjectByName("surface-only")?.children.length>0',
  );
  await enter('北寺塔');
  await snap('entry-basin-top');
  await check('!m.preview.window.visible');
  await check('m.balustrade && !m.balustrade.getObjectByName("surface-only")');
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
}
