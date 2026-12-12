// metro-smoke --plan (ISSUES B255): in at 南门 1, down the planned hall to
// the 5 号线 platform (B3), across the hall to 4 号线 (B2), and out at 南门 3.
// The map heading never jumps: every change of frame keeps mapYaw.
// One step beyond the last point, out through the threshold.
export const beyond = (pts) => {
  const [a, b] = pts.slice(-2);
  const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [...pts, { x: b.x + ((b.x - a.x) / d) * 1.5, z: b.z + ((b.z - a.z) / d) * 1.5 }];
};
/** Walk through points given in face A of the occupied deck, across the
 * island axis or the tracks too. A change of line or station ends the walk. */
export const planWalker =
  (evaluate) =>
  async (points, label, stop = false) => {
    const r = await evaluate(`(()=>{const g=__game,m=g.metro,pts=${JSON.stringify(points)};
      const key=()=>m.service?m.service.station+m.service.line.id:'street';
      const start=key();let jump=0,i=0,steps=0,leap=0,lift=0,blocked=0,liftAt;
      // Position in the station frame and absolute height: a rebase with a
      // wrong shift or dy moves these though mapYaw stays put.
      const abs=()=>m.sf?{...m.sf.s(m.x,m.z),y:m.y+m.sf.pose.y,st:m.sf.plan.station}:undefined;
      try{g.input.down.add("KeyW");
      for(;i<pts.length&&steps<9000;steps++){
        if(!m.service||key()!==start)break;
        // Leave the last metres to main.ts, which takes the exit's return
        // value: an uncovered porch exits up to 3.65 m before its threshold.
        if(${stop}){const gt=m.gate();if(gt&&gt.d<4.5)break;}
        const p=m.faceB?{x:-pts[i].x,z:(m.sf?.deck.side?-9.6:12.2)-pts[i].z}:pts[i],dx=p.x-m.x,dz=p.z-m.z;
        if(Math.hypot(dx,dz)<0.3){i++;continue;}
        m.yaw=Math.atan2(-dx,-dz);
        const ox=m.x,oz=m.z,before=m.mapYaw,a0=abs();
        m.update(.035,g.input);
        const a1=abs();
        if(a0&&a1&&a0.st===a1.st&&m.service){leap=Math.max(leap,Math.hypot(a1.x-a0.x,a1.z-a0.z));if(Math.abs(a1.y-a0.y)>lift)liftAt=[a0,a1];lift=Math.max(lift,Math.abs(a1.y-a0.y));}
        jump=Math.max(jump,Math.abs(Math.atan2(Math.sin(m.mapYaw-before),Math.cos(m.mapYaw-before))));
        if(Math.hypot(m.x-ox,m.z-oz)<1e-5&&m.service&&key()===start){
          blocked++;break;
        }
      }}finally{g.input.down.clear();}
      const sf=m.sf,P0=pts[Math.min(i,pts.length-1)],ang=Math.atan2(P0.x-m.x,P0.z-m.z);
      const probe=sf&&m.service&&{target:P0,here:sf.s(m.x,m.z),ahead:m.allows(m.x+Math.sin(ang)*.07,m.z+Math.cos(ang)*.07),
        walk:sf.walkable(m.x+Math.sin(ang)*.07,m.z+Math.cos(ang)*.07,m.y,m.upper,false,false,17),
        floor:sf.floor(m.x,m.z,m.y,m.upper),pose:sf.pose,aboard:m.service?.aboard,phase:m.service?.phase};
      return {leap,lift,liftAt:lift>0.25?liftAt:undefined,blocked,probe,i,of:pts.length,steps,x:m.x,z:m.z,y:m.y,upper:m.upper,station:m.service?.station,line:m.service?.line.id,jump,changed:key()!==start};})()`);
    console.log(label, JSON.stringify(r));
    if (r.jump > 0.02) throw Error(label + ' 视角方位跳变 ' + r.jump.toFixed(3));
    if (r.blocked && !r.changed)
      throw Error(label + ' 被挡住，停在第 ' + r.i + '/' + r.of + ' 点 ' + JSON.stringify(r.probe));
    // A 0.035 s step at a run covers under 0.25 m and climbs under 0.2 m.
    if (r.leap > 0.3 || r.lift > 0.25)
      throw Error(label + ` 换坐标时位置跳了 ${r.leap.toFixed(2)} m、高度 ${r.lift.toFixed(2)} m`);
    return r;
  };
export async function planTrip({ evaluate, run, check, snap, sleep }, side = false) {
  const walkTo = planWalker(evaluate);
  await run('g.input.down.add("KeyW")');
  for (let i = 0; i < 100 && !(await evaluate('!!__game.metro.service')); i++) await sleep(100);
  await run('g.input.down.clear();return [m.service.station,m.service.line.id,m.x,m.z,m.y]');
  if (side) return sideTrip(walkTo, { evaluate, run, check, snap, sleep });
  await check('!!m.service && m.service.station==="南门"');
  await snap('plan-door');
  // Down to whichever platform the walker entered on (4 号线, B2).
  let pts = await evaluate('__game.metro.debugWalk("南门","1",false)');
  if (!pts) throw Error('南门1 无进站路线');
  let r = await walkTo(pts.slice(1, -3), 'plan-in');
  if (r.i < r.of) throw Error('进站走不到站台：停在第 ' + r.i + ' 点');
  await snap('plan-hall-stair');
  r = await walkTo(pts.slice(-3), 'plan-platform');
  await check('!m.upper && Math.abs(m.y)<0.1');
  await snap('plan-platform');
  const first = r.line;
  const other = first === 4 ? 5 : 4;
  // Up again and across the hall to the other line's stair.
  pts = await evaluate('__game.metro.debugWalk("南门","1",true)');
  const up = pts.findIndex((p) => p.y > 5.9 + (first === 5 ? 6 : 0));
  r = await walkTo(pts.slice(1, up + 2), 'plan-up');
  await check('m.upper');
  const across = await evaluate(`__game.metro.debugTransfer(${other})`);
  if (!across) throw Error('站厅里找不到去 ' + other + ' 号线的路');
  r = await walkTo(across, 'plan-transfer');
  await check(`m.service.line.id===${other}`);
  await snap('plan-transfer');
  // Down the new line's stair from wherever the switch happened.
  const head = await evaluate(`__game.metro.debugTransfer(${other})`);
  r = await walkTo(head, 'plan-head');
  const core = [
    [2.4, 6.7],
    [0.6, 6.7],
    [-12, 6.7],
    [-13.5, 2.95],
    [-6, 2.95],
  ].map(([x, z]) => ({ x, z }));
  r = await walkTo(core, 'plan-down-' + other);
  await check('!m.upper && Math.abs(m.y)<0.1');
  await snap('plan-platform-' + other);
  // Out through 南门 3. Passing another line's stair in the hall makes it
  // the occupied line: carry on from its arrival.
  pts = await evaluate('__game.metro.debugWalk("南门","3",true)');
  r = await walkTo(beyond(pts.slice(1)), 'plan-out', true);
  for (let k = 0; k < 3 && r.changed; k++) {
    await walkTo(await evaluate(`__game.metro.debugTransfer(${r.line})`), 'plan-reroute-' + k);
    pts = await evaluate('__game.metro.debugWalk("南门","3",true)');
    const hall = pts.findIndex((p, i) => i > 4 && Math.abs(p.y - pts[pts.length - 1].y + 6) < 0.05);
    r = await walkTo(beyond(pts.slice(hall)), 'plan-out-' + k, true);
  }
  // Keep walking out so main.ts hands over to the street, as the default trip does.
  await run('const gt=m.gate();if(gt)m.yaw=Math.atan2(-gt.portal.dx,-gt.portal.dz);g.input.down.add("KeyW")');
  for (let i = 0; i < 160 && (await evaluate('!!__game.metro.service')); i++) await sleep(50);
  await run('g.input.down.clear();return [m.service?.station,g.player.position]');
  await sleep(300);
  await check('!m.service && m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="3"');
  await snap('plan-returned');
}

// metro-smoke --plan --side: 乐桥's 4 号线 side platforms (B255). In at
// 乐桥 1 onto whichever line, across the hall to a 4 号线 stair, down to that
// platform, up again, across the hall to the other platform's own stair and
// down it, then out through 乐桥 1 from there.
async function sideTrip(walkTo, { evaluate, run, check, snap, sleep }) {
  await check('!!m.service && m.service.station==="乐桥"');
  // Points in the occupied face's own frame, given in the deck's face A.
  const own = (pts, onB) => pts.map(([x, z]) => (onB ? { x: -x, z: -9.6 - z } : { x, z }));
  const down = [
    [2.4, 6.7],
    [0.6, 6.7],
    [-12, 6.7],
    [-13.5, 2.95],
    [-6, 2.95],
  ];
  let pts = await evaluate('__game.metro.debugWalk("乐桥","1",false)');
  if (!pts) throw Error('乐桥1 无进站路线');
  const hallY = await evaluate('6-__game.metro.sf.pose.y');
  const last = pts.findLastIndex((p) => p.y > hallY - 0.05);
  let r = await walkTo(pts.slice(1, last + 1), 'side-in');
  for (let k = 0; k < 3 && !(await evaluate('__game.metro.sf.deck.side')); k++) {
    const to = await evaluate('__game.metro.debugTransfer(4)');
    if (!to) throw Error('站厅里找不到去 4 号线的路');
    r = await walkTo(to, 'side-to-4-' + k);
  }
  await check('m.upper && m.service.line.id===4 && m.sf.deck.side');
  const face = await evaluate('__game.metro.faceB');
  r = await walkTo(await evaluate(`__game.metro.debugTransfer(4, ${face})`), 'side-head');
  r = await walkTo(own(down, face), 'side-down');
  await check('!m.upper && Math.abs(m.y)<0.1 && m.service.line.id===4');
  await snap('side-platform');
  const dir = await evaluate('__game.metro.service.direction');
  // The back wall stops the walker; there is no crossing to the other side.
  await run('m.yaw=Math.PI;g.input.down.add("KeyW");for(let k=0;k<200;k++)m.update(.035,g.input);g.input.down.clear()');
  await check('m.z < 7.3 && m.faceB===' + face + ' && !m.upper');
  r = await walkTo(
    own(
      [
        [-6, 2.95],
        [-13.5, 2.95],
        [-12, 6.7],
        [0.6, 6.7],
        [2.6, 6.7],
      ],
      face,
    ),
    'side-up',
  );
  await check('m.upper');
  const across = await evaluate(`__game.metro.debugTransfer(4, ${!face})`);
  if (!across) throw Error('站厅里找不到对面站台的楼梯');
  r = await walkTo(across, 'side-across');
  await check('m.faceB===' + !face + ' && m.service.direction===' + -dir);
  await snap('side-hall');
  r = await walkTo(await evaluate(`__game.metro.debugTransfer(4, ${!face})`), 'side-head-2');
  r = await walkTo(own(down, !face), 'side-down-2');
  await check('!m.upper && Math.abs(m.y)<0.1 && m.faceB===' + !face);
  await snap('side-platform-across');
  pts = await evaluate('__game.metro.debugWalk("乐桥","1",true)');
  r = await walkTo(beyond(pts.slice(1)), 'side-out', true);
  for (let k = 0; k < 3 && r.changed; k++) {
    await walkTo(await evaluate(`__game.metro.debugTransfer(${r.line})`), 'side-reroute-' + k);
    pts = await evaluate('__game.metro.debugWalk("乐桥","1",true)');
    const hall = pts.findIndex((p, i) => i > 4 && Math.abs(p.y - pts[pts.length - 1].y + 6) < 0.05);
    r = await walkTo(beyond(pts.slice(hall)), 'side-out-' + k, true);
  }
  await run('const gt=m.gate();if(gt)m.yaw=Math.atan2(-gt.portal.dx,-gt.portal.dz);g.input.down.add("KeyW")');
  for (let i = 0; i < 160 && (await evaluate('!!__game.metro.service')); i++) await sleep(50);
  await run('g.input.down.clear();return [m.service?.station,g.player.position]');
  await sleep(300);
  await check('!m.service && m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="1"');
  await snap('side-returned');
}

const CORE_DOWN = [
  [2.4, 6.7],
  [0.6, 6.7],
  [-12, 6.7],
  [-13.5, 2.95],
  [-6, 2.95],
].map(([x, z]) => ({ x, z }));
/** From the street door just entered, down the planned hall to `line`'s
 * platform: the entered line's own, or across the hall to another's stair. */
export async function downTo({ evaluate, check }, station, number, line) {
  const walkTo = planWalker(evaluate);
  let pts = await evaluate(`__game.metro.debugWalk(${JSON.stringify(station)},${JSON.stringify(number)},false)`);
  if (!pts) throw Error(station + number + ' 无进站路线');
  let r = await walkTo(pts.slice(1), 'in-' + station + number);
  const upper = () => evaluate('__game.metro.upper');
  if (r.line === line && !(await upper())) return r;
  if (!(await upper())) {
    pts = await evaluate(`__game.metro.debugWalk(${JSON.stringify(station)},${JSON.stringify(number)},true)`);
    const deep = await evaluate('__game.metro.sf.pose.y<-1');
    const up = pts.findIndex((p) => p.y > 5.9 + (deep ? 6 : 0));
    r = await walkTo(pts.slice(1, up + 2), 'up-' + r.line);
  }
  for (let k = 0; k < 3 && r.line !== line; k++)
    r = await walkTo(await evaluate(`__game.metro.debugTransfer(${line})`), 'transfer-' + line);
  await check(`m.service.line.id===${line} && m.upper`);
  await walkTo(await evaluate(`__game.metro.debugTransfer(${line})`), 'head-' + line);
  r = await walkTo(CORE_DOWN, 'down-' + line);
  await check('!m.upper && Math.abs(m.y)<0.1');
  return r;
}
/** From anywhere in a planned station, out through `number` onto the street. */
export async function outThrough({ evaluate, run, check, sleep }, station, number) {
  const walkTo = planWalker(evaluate);
  const route = `__game.metro.debugWalk(${JSON.stringify(station)},${JSON.stringify(number)},true)`;
  let pts, r;
  if (await evaluate('__game.metro.upper')) {
    // Already up in the hall: the same route through a gate lane, from the
    // first point past the stair head.
    pts = await evaluate(route);
    const hall = await evaluate('6-__game.metro.sf.pose.y');
    const from = pts.findIndex((p) => p.y > hall - 0.05);
    r = await walkTo(beyond(pts.slice(from + 1)), 'out-' + station + number, true);
  } else {
    pts = await evaluate(route);
    r = await walkTo(beyond(pts.slice(1)), 'out-' + station + number, true);
  }
  // A change of line on the way (not the street) means another stair was
  // passed: carry on from there.
  for (let k = 0; k < 3 && r.changed && r.station; k++) {
    await walkTo(await evaluate(`__game.metro.debugTransfer(${r.line})`), 'reroute-' + k);
    pts = await evaluate(route);
    const hall = pts.findIndex((p, i) => i > 4 && Math.abs(p.y - pts[pts.length - 1].y + 6) < 0.05);
    r = await walkTo(beyond(pts.slice(hall)), 'out-' + k, true);
  }
  await run('const gt=m.gate();if(gt)m.yaw=Math.atan2(-gt.portal.dx,-gt.portal.dz);g.input.down.add("KeyW")');
  for (let i = 0; i < 160 && (await evaluate('!!__game.metro.service')); i++) await sleep(50);
  await run('g.input.down.clear();return [m.service?.station,g.player.position]');
  await sleep(300);
  await run(
    'const e=m.near(g.player.position.x,-g.player.position.z,g.player.position.y);return [m.service?.station,e?.station,e?.number,g.player.position]',
  );
  await check(
    `!m.service && m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number===${JSON.stringify(number)}`,
  );
}
