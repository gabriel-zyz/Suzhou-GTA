// One live walk, supported by deterministic short steps through the actual
// third-person controller. No position writes between the two gates.
export async function hubTrip({ evaluate, run, check, snap, sleep, walk }) {
  const P = Math.PI;
  const rail = async (u, v, photo) => {
    const a = await evaluate(`(()=>{
      const g=__game,f=g.station.frame,p=g.player;
      const [x,y]=f.at(${u},${v});
      const uv=()=>f.uv(p.position.x,-p.position.z);
      const start=uv();
      let best=1e6,idle=0,largest=0;
      for(let i=0;i<4800;i++){
        const dx=x-p.position.x,dy=y+p.position.z,d=Math.hypot(dx,dy);
        if(d<.067)break;
        if(d+.0001<best){best=d;idle=0}else if(++idle>32)break;
        g.view.yaw=Math.atan2(-dx,dy);
        const h=p.position.y;
        p.update(.025,g.input,g.view.yaw,{x:dx/d,y:dy/d,pace:Math.min(d*6,3.4)});
        largest=Math.max(largest,Math.abs(h-p.position.y));
        if(!g.station.contains(p.position.x,-p.position.z))return {outside:uv()};
      }
      for(let n=0;n<20;n++)p.update(.025,g.input,g.view.yaw,{x:0,y:0,pace:0});
      g.view.cut();
      return {start,u:uv()[0],v:uv()[1],h:p.position.y,largest};
    })()`);
    console.log(photo ?? [u, v], a);
    if (!a || a.outside || Math.hypot(a.u - u, a.v - v) > 0.46 || a.largest > 0.39)
      throw Error('rail walk blocked at ' + u + ',' + v);
    await sleep(200);
    if (photo) await snap('rail-' + photo);
  };
  const stand = async (v, photo) => {
    const result = await evaluate(`(()=>{
      const g=__game,station=g.station,f=station.frame,p=g.player;
      let error=0,largest=0,slip=0;
      const start=f.uv(p.position.x,-p.position.z),s=Math.sign(start[0]);
      g.input.down.clear();
      for(let j=0;j<1620;j++){
        const old=p.position.y;
        station.advance(.025);p.update(.025,g.input,g.view.yaw);
        largest=Math.max(largest,Math.abs(p.position.y-old));
        error=Math.max(error,Math.abs(p.position.y-station.floorAt(p.position.x,-p.position.z)));
        const [u,z]=f.uv(p.position.x,-p.position.z);
        if((z-start[1])*s<17.7)slip=Math.max(slip,Math.abs(u-start[0]));
      }
      const [u,z]=f.uv(p.position.x,-p.position.z);
      g.view.cut();
      return {start,u,v:z,h:p.position.y,error,largest,slip};
    })()`);
    console.log(photo, result);
    if (!result || Math.abs(result.v - v) > 0.32 || result.largest > 0.259 || result.error > 0.24 || result.slip > 0.4)
      throw Error('Failed to ride ' + photo);
    await snap('rail-' + photo);
  };
  const enter = async (n) => {
    await run('const e=m.entries.find(e=>e.hub&&e.number==="' + n + '");g.view.yaw=e.angle;g.input.down.add("KeyW")');
    for (let i = 0; i < 160 && !(await evaluate('!!__game.metro.service')); i++) await sleep(100);
    await run('g.input.down.clear();return [m.x,m.z,m.yaw,m.service?.station]');
    await check('m.service?.station==="苏州火车站"');
  };
  const leave = async (n) => {
    await run('g.input.down.add("KeyW")');
    for (let i = 0; i < 140 && (await evaluate('!!__game.metro.service')); i++) await sleep(100);
    await run('g.input.down.clear();return [g.station.frame.uv(g.player.position.x,-g.player.position.z),g.view.yaw]');
    await check('!m.service&&m.near(g.player.position.x,-g.player.position.z,g.player.position.y)?.number==="' + n + '"');
  };
  await check('m.entries.filter(e=>e.hub).length===4');
  await check('m.entries.filter(e=>e.hub).every(e=>g.station.contains(e.x,e.y)&&g.station.floorAt(e.x,e.y)===e.z)');
  await run(
    'return [g.station.data.o,g.station.data.a,g.player.position,m.entries.filter(e=>e.hub).map(e=>[e.number,...g.station.frame.uv(e.x,e.y)])]',
  );
  await snap('rail-threshold');
  await enter('4');
  await snap('rail-door');
  await walk(P / 2, 'x', 71);
  await snap('rail-b1stairs');
  await walk(P / 2, 'x', 48);
  await snap('rail-arrivals');
  await walk(P, 'z', 24.5);
  await walk(P / 2, 'x', 26);
  await snap('rail-hubstairs');
  // Through a gate lane (B256): glass closes the row's ends to the wall.
  await walk(P / 2, 'x', 12);
  await walk(P, 'z', 28.5);
  await walk(P / 2, 'x', 4);
  await walk(0, 'z', 24.5);
  await walk(P / 2, 'x', 2);
  await snap('rail-concourse');
  // Use M inside the station and select a real marker. The map pauses the
  // train, then returns to the same traveller facing the same platform.
  const mapOpen = async (open) => {
    await evaluate('void __game.input.pressed.add("KeyM")');
    for (let n = 0; n < 100 && (await evaluate('__game.bigMap.isOpen')) !== open; n++) await sleep(100);
    await check('g.bigMap.isOpen===' + open);
  };
  await mapOpen(true);
  const paused = await evaluate('[__game.metro.service.time,__game.metro.x,__game.metro.z]');
  await run(`const b=g.bigMap,s=g.minimap.metro.stops.get("北寺塔");
    b.cx=s.x;b.cy=s.y;b.draw();b.click(...b.toScreen(s.x,s.y));
    return [g.minimap.routeHint,g.minimap.route.length]`);
  await check('g.minimap.routeHint.includes("北寺塔")&&g.minimap.routeHint.includes("4 号线")&&g.minimap.route.length>=8');
  await snap('rail-map');
  await run(`const b=g.bigMap,s=g.minimap.metro.stops.get("南园北路");
    b.cx=s.x;b.cy=s.y;b.draw();b.click(...b.toScreen(s.x,s.y));
    return [g.minimap.routeHint,g.minimap.route.length]`);
  await check('/苏州火车站.*4 号线.*南门站.*5 号线.*南园北路站/.test(g.minimap.routeHint)');
  await check(
    'g.bigMap.title.textContent===g.minimap.routeHint && g.bigMap.title.getBoundingClientRect().right < document.querySelector(".bigmap-key").getBoundingClientRect().left',
  );
  await snap('rail-transfer-map');
  await check('JSON.stringify([m.service.time,m.x,m.z])===' + JSON.stringify(JSON.stringify(paused)));
  await run('g.bigMap.clear()');
  await check('!g.minimap.routeHint && !g.minimap.route.length && !g.bigMap.title.classList.contains("bigmap-itinerary")');
  await mapOpen(false);
  await walk(P, 'z', 32);
  await walk(P / 2, 'x', -2);
  await walk(P, 'z', 48.4);
  await run('m.yaw=-Math.PI*.5');
  await snap('rail-red');
  await walk(0, 'z', 32);
  await walk(-P / 2, 'x', 2);
  await walk(0, 'z', 6.72);
  await snap('rail-four');
  // Down the island flight and out onto the face for 北寺塔.
  await walk(P / 2, 'x', -12.5);
  await check('m.faceB');
  await walk(0, 'z', 4);
  await walk(P / 2, 'x', 0);
  await run('m.service.phase="dwell";m.service.time=1');
  await walk(0, 'z', 0.06);
  await check('m.service.aboard&&m.service.next==="北寺塔"');
  await run('m.service.tick(7);m.service.tick(1);m.service.time=21.9999');
  for (let i = 0; i < 120 && !(await evaluate('__game.metro.service.phase==="dwell"')); i++) await sleep(100);
  await check('m.service.station==="北寺塔"&&m.service.next==="察院场"');
  // The surface walker's last position is still inside the railway hall.
  // Let the street update follow the train, then check it has left home.
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await check('g.scene.getObjectByName("South interior")?.visible===false');
  await walk(P, 'z', 4);
  // The train back leaves from the other face of the island.
  await walk(P / 2, 'x', -5);
  await walk(P, 'z', 8.2);
  await check('!m.faceB&&m.service.direction===-1');
  await run('m.service.phase="dwell";m.service.time=1');
  await walk(0, 'z', 0.06);
  await check('m.service.aboard&&m.service.next==="苏州火车站"');
  await run('m.service.tick(7);m.service.tick(1);m.service.time=21.9999');
  for (let i = 0; i < 120 && !(await evaluate('__game.metro.service.phase==="dwell"')); i++) await sleep(100);
  await run('for(let i=0;i<120;i++)m.update(.1,g.input);m.yaw=Math.PI');
  await check('m.service.aboard && m.service.phase==="dwell" && m.service.station==="苏州火车站"');
  await snap('rail-held');
  await walk(P, 'z', 4);
  await check('!m.service.aboard');
  // A held train closes only after the character has crossed both doors.
  await run('for(let i=0;i<35;i++)m.update(.1,g.input);return [m.service.phase,m.service.station]');
  await check('m.service.phase==="depart"&&m.service.station==="苏州火车站"');
  await walk(P / 2, 'x', -12.5);
  await walk(P, 'z', 5.3);
  await walk(-P / 2, 'x', -11.5);
  await run('for(let j=0;j<600;j++)m.update(.05,g.input);return [m.x,m.z,m.upper]');
  await check('m.x>=0.66&&m.x<0.72&&m.upper');
  await walk(-P / 2, 'x', 2);
  await walk(P, 'z', 23);
  await walk(-P / 2, 'x', 2);
  await walk(P, 'z', 24.5);
  // Out through a gate lane, not round the end of the row (B256).
  await walk(-P / 2, 'x', 4);
  await walk(P, 'z', 28.5);
  await walk(-P / 2, 'x', 12);
  await walk(0, 'z', 24.5);
  await walk(-P / 2, 'x', 48);
  await walk(0, 'z', 16);
  await walk(-P / 2, 'x', 79);
  await snap('rail-streetview');
  await check('g.scene.getObjectByName("South interior")?.visible===true');
  await leave('4');
  await snap('rail-1f');
  await rail(16, 76);
  await rail(0, 76, 'lobby');
  await rail(0, 64);
  await rail(0, 10);
  await rail(0, 11);
  await run('g.view.pitch=-.239;g.view.cut()');
  await snap('rail-south');
  await run('g.view.pitch=.21;g.view.cut()');
  await rail(0, 21);
  await rail(0, 24, 'facade');
  await run('g.view.pitch=-.19;g.view.cut()');
  await snap('rail-roof');
  await run('g.view.pitch=.21;g.view.cut()');
  await rail(0, 68, 'entrance');
  await rail(0, 85, 'checkpoint');
  await rail(4.93, 85);
  await rail(4.93, 87.88, 'belt-on');
  await stand(106.36, 'belt-off');
  await rail(4.93, 108);
  await rail(-4.93, 108);
  await rail(-4.93, 106.17);
  await stand(87.64, 'belt-return');
  await rail(-4.93, 85);
  await rail(0, 85);
  await rail(0, 98, 'ascent');
  await rail(0, 117, 'waiting');
  await check(
    'g.rain.cover.heightAt(g.player.position.x,-g.player.position.z)<0||g.rain.cover.heightAt(g.player.position.x,-g.player.position.z)>19',
  );
  await run('g.rain.cover.update(g.camera.position,true)');
  await check('g.rain.cover.heightAt(g.player.position.x,-g.player.position.z)>21');
  await run('g.clock.minutes=1240;g.view.cut()');
  await snap('rail-night');
  await run('g.clock.minutes=663;g.view.cut()');
  await rail(0, 150, 'boards');
  await rail(10, 150, 'seats');
  await run('g.view.pitch=-.065;g.view.cut()');
  await snap('rail-ceiling');
  await run('g.view.pitch=.17;g.view.cut()');
  await rail(0, 150);
  await rail(0, 191, 'north');
  await rail(0, 223.5, 'north-hall');
  await rail(-16, 223.5);
  await enter('1b');
  await snap('rail-north-link');
  await walk(-P / 2, 'x', -48);
  await walk(0, 'z', 39.5);
  await walk(-P / 2, 'x', -8);
  await check('m.service?.station==="苏州火车站" && m.far.next==="北寺塔" && m.service.direction===-1');
  await snap('rail-joined');
}
