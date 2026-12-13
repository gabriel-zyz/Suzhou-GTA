// Node 22.18+ or 24. No browser or simulated key timing needed.
import assert from 'node:assert/strict';
import { Service, faces, faceDirection, lines, serving, railHub, interchangeAt, journey } from '../../src/metro/network.ts';
import fixtures from '../../src/world/railway-parts.json' with { type: 'json' };
import { readFileSync } from 'node:fs';
import links from '../../src/metro/passage-exits.json' with { type: 'json' };
import world from '../../public/data/suzhou-mini.json' with { type: 'json' };
import metrics from '../../src/world/railway.json' with { type: 'json' };
import exits from '../../src/metro/exits.json' with { type: 'json' };
import { mini } from './miniWarp.mjs';
import { pointInRing, unflat } from './geometry.mjs';

const boundary = unflat(mini().boundary);
assert.deepEqual(new Set(lines.flatMap((l) => l.stops)), new Set([...Object.keys(exits), railHub]));
assert.deepEqual(lines.find((l) => l.id === 5).stops, ['南门', '南园北路']);
assert.equal(interchangeAt(railHub, serving(railHub)[0]).id, 2);
assert.deepEqual(
  serving(railHub).map((l) => l.id),
  [4],
);
assert.equal(lines.find((l) => l.id === 4).stops[1], '北寺塔');
const stations = [...Object.keys(exits), railHub];
for (const from of stations)
  for (const to of stations) {
    const itinerary = journey(from, to);
    let position = from;
    const seen = new Set([from]);
    for (const leg of itinerary) {
      assert.equal(position, leg.from);
      assert.equal(leg.from, leg.stops[0]);
      assert.notEqual(leg.line.id, 2);
      for (const next of leg.stops.slice(1)) {
        const i = leg.line.stops.indexOf(position);
        assert.equal(leg.line.stops[i + leg.direction], next);
        assert(!seen.has(next));
        seen.add(next);
        position = next;
      }
      assert.equal(position, leg.to);
    }
    assert.equal(position, to);
  }
assert.deepEqual(
  journey('南园北路', railHub).map((l) => [l.line.id, l.to]),
  [
    [5, '南门'],
    [4, railHub],
  ],
);
assert.deepEqual(journey('山塘街', railHub), []);
console.log('Map and interchange routes:', stations.length * (stations.length - 1));

// Check the deployed GLB directly. Repeated meshes and sign canvases are
// instantiated by the runtime rather than duplicated in the downloaded model.
const binary = readFileSync(new URL('../../public/models/suzhou-station.glb', import.meta.url));
assert.equal(binary.toString('ascii', 0, 4), 'glTF');
assert.equal(binary.readUInt32LE(8), binary.length);
const gltf = JSON.parse(binary.toString('utf8', 20, 20 + binary.readUInt32LE(12)));
const names = new Map(gltf.nodes.filter((n) => n.mesh != null).map((n) => [n.name, gltf.meshes[n.mesh]]));
for (const zone of ['South', 'North', 'Waiting', 'B1South', 'B1North']) {
  assert(names.has(zone + '_Floor'));
  assert(names.get(zone + '_Quartz').primitives.every((p) => p.attributes.TEXCOORD_1 != null));
}
assert(names.has('Bench_Leather') && names.has('Tread_Steel'));
assert.equal(new Set(fixtures.benches.map(([x, y]) => x + ',' + y)).size, 420);
assert.equal(fixtures.signs.filter(([section, kind]) => kind === 'metro' && ['South', 'North'].includes(section)).length, 4);
assert.equal(metrics.front + metrics.lobby + metrics.run, 106);
assert.equal(metrics.back - metrics.lobby - metrics.run, 194);
console.log('Railway GLB, lightmap UVs, platforms and sign fixtures passed.');
for (const [station, points] of Object.entries({ ...exits, ...links })) {
  for (const [number, p] of Object.entries(points)) assert(pointInRing(p, boundary), station + number);
  for (const line of serving(station)) {
    // One train per face, in opposite directions. At least one of them
    // stays inside the playable network.
    const [a, b] = faces(station, line);
    assert.equal(a.direction, faceDirection(false));
    assert.equal(b.direction, faceDirection(true));
    assert.notEqual(a.destination, b.destination);
    assert(a.next || b.next);
    assert.notEqual(a.time, b.time);
  }
}
for (const line of lines)
  for (const dir of [1, -1]) {
    const path = dir === 1 ? line.stops : [...line.stops].reverse();
    const s = new Service(path[0], line, dir);
    s.tick(6);
    s.tick(1);
    s.toggle();
    for (const next of path.slice(1)) {
      assert.equal(s.next, next);
      s.tick(7);
      s.tick(1);
      assert.equal(s.phase, 'travel');
      s.toggle();
      assert(s.aboard);
      s.tick(22);
      s.tick(1);
      assert.equal(s.station, next);
    }
    for (let i = 0; i < 120; i++) s.tick(1);
    assert.equal(s.phase, 'dwell');
    assert(s.aboard);
    s.toggle();
    assert(!s.aboard);
    s.toggle();
    assert(!s.aboard);
    s.tick(2);
    s.tick(1);
    assert.equal(s.phase, 'depart');
    s.tick(6);
    // The following train keeps the direction of its face.
    assert.equal(s.phase, 'arrive');
    assert.equal(s.direction, dir);
    assert.equal(s.next, undefined);
  }
// Trains keep right. At the occupied face the platform lies towards +z, which
// must be on the left of the train's heading (RUN along x) for an island.
{
  const right = { x: 0, z: RUN };
  assert(right.z < 0, 'island must be on the left of the train');
  // +x points to the second terminus of each line. Bearings of that axis in
  // the old town, and the compass side on which the track towards the first
  // terminus is documented (docs/metro-refs.md).
  const real = { 1: [90, 'N'], 4: [180, 'E'], 5: [90, 'N'], 6: [180, 'E'] };
  for (const line of lines) {
    const [axis, sideOfTrack] = real[line.id];
    const heading = (axis + (RUN > 0 ? 0 : 180)) % 360;
    assert.equal(faceDirection(false), -1);
    assert.equal('NESW'[((heading + 90) % 360) / 90], sideOfTrack, 'Line ' + line.id);
  }
}
console.log('Metro network, transfers, boundary holds and exits passed.');

import {
  connections,
  doorLocal,
  threshold,
  entryPoint,
  passageAt,
  passageShift,
  railDoors,
  railDoorAt,
  layouts,
  exitAt,
  height,
  lane,
  side,
  opposite,
  walkable,
  level,
  otherFace,
  ISLAND,
  MID,
  RAMP,
  RUN,
  benches,
  guideLines,
  guideTiles,
  PLATFORM_END,
} from '../../src/metro/path.ts';
// A bench on the island's axis stands clear between two columns (2.5 + 5k),
// which stand between the doors.
for (const b of benches) assert(Math.abs(((((b - 2.5) % 5) + 5) % 5) - 2.5) < 0.2, 'bench ' + b + ' meets a column');
// The tactile guide is one chain from the hall mouth (where the hall's own
// line at x = 2 starts) to the warning tile before the top tread; each end
// either meets the next segment or lies on that tile. Every point of the
// lines and tiles is walkable floor at the drawn height, so the guide never
// runs into a wall or through a railing. Both tiles lie across the fixed
// stair lane, clear of the escalator and the railing, 3-50 cm from the flight.
{
  const branches = layouts.南门,
    inTile = (t, x, z) => Math.abs(x - t.x) <= t.dx / 2 + 1e-9 && Math.abs(z - t.z) <= t.dz / 2 + 1e-9;
  const [top, foot] = guideTiles;
  assert.deepEqual(guideLines[0].slice(0, 2), [2, 22], 'guide starts at the hall mouth');
  guideLines.forEach(([x0, z0, x1, z1], i) => {
    const next = guideLines[i + 1];
    if (next) assert(Math.hypot(next[0] - x1, next[1] - z1) < 1e-9, 'guide segment ' + i + ' ends loose');
    else assert(inTile(top, x1, z1), 'guide ends off the warning tile at ' + x1 + ',' + z1);
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05);
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n,
        z = Math.min(22.3, z0 + ((z1 - z0) * k) / n);
      assert(walkable(x, z, branches, false, true, false, false, true), 'guide crosses a wall at ' + x + ',' + z);
      assert.equal(height(x, z, branches, false, 12, true), 6);
    }
  });
  for (const t of [top, foot]) {
    const upper = t === top;
    // walkable() bounds a walker's centre, so keep 10% of the tile in from its rim.
    for (let a = -0.4; a <= 0.4; a += 0.1)
      for (let b = -0.4; b <= 0.4; b += 0.1) {
        const x = t.x + a * t.dx,
          z = t.z + b * t.dz;
        assert(walkable(x, z, branches, false, true, false, false, upper), 'warning tile off the floor ' + x + ',' + z);
        assert.equal(height(x, z, branches, false, 12, upper), t.y);
      }
    const gap = upper ? t.x - t.dx / 2 - (RAMP + 12) : RAMP - (t.x + t.dx / 2);
    assert(gap >= 0.03 && gap <= 0.5, 'warning tile ' + gap + ' m from the flight');
    // Fixed stair lane: beyond the rail beside the escalator, inside the railing.
    assert(t.z - t.dz / 2 >= MID - 0.092 && t.z + t.dz / 2 <= MID + 1.315 - 0.05, 'warning tile leaves the stair');
  }
}
// The island is walkable from end wall to end wall on both aisles (B254),
// not only beside the open middle of the car.
{
  const branches = layouts.南门;
  for (const faceB of [false, true])
    for (let x = -PLATFORM_END + 0.1; x <= PLATFORM_END - 0.1; x += 0.25) {
      const z = faceB ? ISLAND - 2.4 : 2.4;
      assert(walkable(x, z, branches, false, true, false, false, false, faceB), 'island aisle blocked at x=' + x.toFixed(2));
    }
  assert(PLATFORM_END < 59.5 && PLATFORM_END > 58, 'island end inside the end wall');
}
// Concourse halls (hall.ts): the gate line is closed to the wall at both
// ends (B256). With every lane between the gates shut, nothing on the free
// side reaches the hall mouth; with them open, it does.
{
  const branches = layouts.南门;
  const reach = (shut) => {
    const seen = new Set(['0,180']),
      todo = [[0, 180]];
    while (todo.length) {
      const [i, j] = todo.pop();
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ni = i + a,
          nj = j + b,
          x = ni * 0.2,
          z = nj * 0.2;
        if (seen.has(ni + ',' + nj) || Math.abs(x) > 13.4 || z < 16 || z > 41) continue;
        if (shut && Math.abs(z - 26) < 1.08 && x > -3.2 && x < 7.2) continue;
        if (!walkable(x, z, branches, false, false, false, false, true)) continue;
        seen.add(ni + ',' + nj);
        todo.push([ni, nj]);
      }
    }
    return seen.has('10,95');
  };
  assert(reach(false), 'the hall mouth is reached through the gates');
  assert(!reach(true), 'round the end of the gate row into the paid side');
}
// Flood-fill walkable space at quarter metre resolution. A sign or a station
// record alone does not prove that its staircase actually reaches the train.
let checked = 0;
for (const [station, points] of Object.entries({ ...exits, [railHub]: { '1a': 1, '2a': 1, 3: 1, 4: 1 } })) {
  const branches = layouts[station],
    count = branches.length,
    transfer = serving(station).length === 2;
  assert.deepEqual(branches.map((b) => b.number).sort(), Object.keys(points).sort());
  for (const reverse of transfer ? [false, true] : [false]) {
    // Walk from the near aisle. The corridor to the hall passes above the
    // far aisle, so the floor a walker is on is part of the state.
    const reachable = new Set(),
      seen = new Set(),
      low = new Set(),
      queue = [[0, 3, false]];
    const can = (x, z, aboard = false, open = false, upper = false, faceB = false) =>
      walkable(x, z, branches, reverse, transfer, aboard, open, upper, faceB);
    for (let i = 0; i < queue.length; i++) {
      const [x, z, upper] = queue[i],
        key = x * 4096 + z;
      if (seen.has(key + (upper ? 1e7 : 0))) continue;
      seen.add(key + (upper ? 1e7 : 0));
      reachable.add(key);
      if (!upper) low.add(key);
      for (const [nx, nz] of [
        [x + 0.25, z],
        [x - 0.25, z],
        [x, z - 0.25],
        [x, z + 0.25],
      ])
        if (can(nx, nz, false, false, upper)) queue.push([nx, nz, level(nx, nz, upper)]);
    }
    // Both aisles, the foot of the stair and the corridor above the far track.
    for (const [x, z] of [
      [0, 3],
      [0, 9.25],
      [-12.5, 6],
      [-15, 6],
      [16, 9],
    ])
      assert(low.has(x * 4096 + z), station + ' platform ' + x + ',' + z);
    assert(reachable.has(2 * 4096 + 16) && !low.has(2 * 4096 + 16));
    assert.equal(height(2, 16, branches, reverse), 6);
    assert.equal(height(2, ISLAND - 3, branches, reverse, 12, false), 0);
    assert.equal(height(2, ISLAND - 3, branches, reverse, 12, true), 6);
    assert.equal(height(RAMP + 6, MID, branches, reverse), 3);
    for (const x of [-15, 0, 15]) {
      // Neither track bed can be walked on, and face B mirrors face A.
      assert(!can(x, ISLAND - 1.5) && !can(x, ISLAND) && !can(x, 0));
      const b = otherFace(x, 3);
      assert(can(b.x, b.z) && can(x, 3, false, false, false, true));
      assert(can(x, 1.2, false, true, false, true));
      // The occupied car and its sill stand on the platform floor on either
      // face; only a walker on the corridor is above the far face's edge.
      for (const z of [0.12, 1.2, 1.7])
        for (const faceB of [false, true]) assert.equal(height(x, z, branches, reverse, 12, false, faceB), 0);
    }
    for (let i = 0; i < count; i++) {
      const { bay, run } = branches[i],
        x = side(bay) * (29.75 + run),
        z = lane(bay),
        p = reverse ? opposite(x, z) : { x, z };
      assert(reachable.has(p.x * 4096 + p.z), station + ' ' + i);
      assert.equal(exitAt(p.x, p.z, branches, reverse), i);
      assert.equal(height(p.x, p.z, branches, reverse), 12);
      checked++;
    }
    if (station === railHub) {
      for (const { side: k, number, z } of railDoors) {
        const u = 32 - z,
          v = k > 0 ? metrics.front + metrics.thresholdInset : metrics.back - metrics.thresholdInset;
        const [ox, oy] = world.station.o,
          { a } = world.station;
        const point = [ox + u * Math.cos(a) - v * Math.sin(a), oy + u * Math.sin(a) + v * Math.cos(a)];
        assert(!pointInRing(point, boundary));
        assert(Math.abs(u) < metrics.halfLobby && v >= metrics.front && v <= metrics.back);
        assert(reachable.has(k * 81.5 * 4096 + z), 'hub ' + number);
        assert.equal(height(k * 81.5, z, branches, false), 18);
        assert.equal(railDoorAt(k * 81.5, z).number, number);
        assert.equal(railDoorAt(k * 68, z + 2), undefined);
      }
      assert(reachable.has(-2 * 4096 + 49), 'Line 2 island');
      assert(!can(3, 55.5));
    }
    if (transfer) assert(reachable.has(-2 * 4096 + 40));
    for (let x = -15; x <= 15; x += 5) {
      assert(!can(x, 1.5));
      assert(!can(x, 1.5, true));
      assert(!can(x + 1, 1.5, false, true));
      for (let j = 0; j <= 40; j++) assert(can(x, j / 20, j / 20 < 1.56, true));
    }
  }
}
console.log('Walkable entrance to platform paths:', checked);

for (const c of connections) {
  assert.deepEqual(Object.keys(links[c.name]).sort(), c.branches.map((b) => b.number).sort());
  for (const name of [c.north, c.south]) {
    const branches = layouts[name],
      north = name === c.north,
      base = north ? 14 : -14 - c.length;
    for (const reverse of [false, true]) {
      const sign = reverse ? -1 : 1,
        dx = north ? sign : -sign;
      const can = (x, z) => walkable(x, z, branches, reverse, true, false, false);
      for (let along = 0; along <= c.length; along += 0.25) {
        const x = sign * (base + along);
        assert(can(x, 32));
        assert.equal(height(x, 32, branches, reverse), 6);
        for (const z of [30.15, 32, 33.91])
          if (passageAt(x, z, branches, reverse)?.clear)
            assert.equal(exitAt(x, z, branches, reverse), -1, 'Gallery crossing must not select a station exit');
        assert(
          !can(x, 32 + sign * (along < 26 || along > c.length - 26 ? 1.12 : 2.23)) ||
            Math.abs(x) === 14 ||
            passageAt(x, 32 + sign * 2.23, branches, reverse)?.exit,
        );
      }
      for (const { number, side, along } of c.branches) {
        const x = sign * (base + along);
        const t = threshold(c.name, number, reverse, name);
        for (let q = 0; q < 18.5; q += 0.25) {
          const z = 32 + sign * side * q;
          assert(can(x, z), [name, number, q]);
          const h = height(x, z, branches, reverse);
          assert(h >= 6 && h <= 12);
          if (q > 2.4) assert(!can(x + 1.6, z));
        }
        assert.equal(height(t.x, t.z, branches, reverse), 12);
      }
      const x = (base + c.length * 0.5) * sign + dx * 1.15;
      const next = passageShift(x, 32.43, branches, reverse);
      assert.equal(next.station, north ? c.south : c.north);
      const to = layouts[next.station];
      assert.equal(passageShift(next.x, next.z, to, false), undefined);
      assert(Math.abs(passageAt(x, 32.43, branches, reverse).along - passageAt(next.x, next.z, to, false).along) < 1e-6);
      assert.equal(next.turn, reverse ? Math.PI : 0);
    }
  }
}
let count = 0;
for (const [owner, points] of Object.entries({
  ...exits,
  ...links,
  [railHub]: Object.fromEntries(railDoors.map((b) => [b.number, 1])),
})) {
  for (const number of Object.keys(points)) {
    const t = threshold(owner, number);
    for (const u of [-0.94, 0, 0.91])
      for (const d of [0, 0.23, 2.95, 3.99]) {
        const p = entryPoint(t, u, d),
          r = doorLocal(t, p.x, p.z);
        assert(Math.abs(r.u - u) < 1e-5 && Math.abs(r.d - d) < 1e-5);
      }
    count++;
  }
}
console.log('Interstation passages, rail interchange and threshold round trips:', count);

import { LiftRide } from '../../src/metro/liftRide.ts';
import porchPlan from '../../src/metro/porches.json' with { type: 'json' };
const lift = new LiftRide();
for (const [station, branches] of Object.entries(layouts)) {
  if (station === railHub) continue;
  for (const b of branches) assert.equal(!!b.lift, porchPlan[station + b.number][0] === 'lift');
}
for (const upwards of [false, true]) {
  lift.reset(!upwards);
  lift.approach(upwards ? 1.9 : 2.1, upwards ? -0.06 : 0.06);
  assert(lift.busy);
  for (let frame = 0; frame < 390; frame++) {
    const old = lift.y;
    lift.tick(1 / 60);
    assert(Math.abs(lift.y - old) < 0.036);
    if (lift.opening(true)) assert.equal(lift.y, 12);
    if (lift.opening(false)) assert.equal(lift.y, 6);
  }
  assert.equal(lift.y, upwards ? 12 : 6);
  assert(!lift.busy && lift.opening(upwards) === 1);
}
console.log('Lift motion, door interlocking and recorded entrance types passed.');

// Passenger flows (B254): every route a station's people follow, in from each
// exit and out to it, through each gate lane, to and from doors on both
// faces, keeps to walkable floor; so does every gallery stair-to-stair walk.
{
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve(spec, ctx, next) {
      try {
        return next(spec, ctx);
      } catch (e) {
        if (spec.startsWith('.')) return next(spec + '.ts', ctx);
        throw e;
      }
    },
  });
  const { outbound, inbound, exitsOf, GATES, galleryTrip } = await import('../../src/metro/flows.ts');
  const { EDGE } = await import('../../src/metro/path.ts');
  let routes = 0;
  const walk = (p, station, reverse, transfer) => {
    const branches = layouts[station];
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1],
        b = p[i],
        n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
      for (let j = 0; j <= n; j++) {
        const x = a.x + ((b.x - a.x) * j) / n,
          z = a.z + ((b.z - a.z) * j) / n;
        // Stepping through an open door into the car.
        if (z < EDGE || (!b.hall && z > ISLAND - EDGE)) continue;
        const ok = [b.hall, !b.hall].some((upper) => walkable(x, z, branches, reverse, transfer, false, false, upper));
        assert(ok, `${station} flow blocked at ${x.toFixed(2)},${z.toFixed(2)}`);
      }
    }
    routes++;
  };
  for (const station of Object.keys(layouts)) {
    const transfer = serving(station).length === 2;
    for (const reverse of transfer ? [false, true] : [false])
      for (const exit of exitsOf(station))
        for (const gate of GATES)
          for (const face of [0, 1])
            for (const door of [-55, -35, -15, 0, 20, 35, 55]) {
              walk(outbound(station, reverse, face, door, exit, gate, 1.2), station, reverse, transfer);
              walk(inbound(station, reverse, exit, gate, face, door + 1.12, 1.2), station, reverse, transfer);
            }
  }
  for (const c of connections) {
    const branches = layouts[c.north];
    for (let j = 0; j < 16; j++)
      for (let t = 0; t < 900; t += 0.5) {
        const r = galleryTrip(c.branches, j, 1.1, t);
        if (!r) continue;
        const x = 14 + r.along,
          z = 32 + r.w;
        if (Math.abs(r.w) > 17.9) continue;
        assert(
          walkable(x, z, branches, false, false, false, false, true),
          `${c.name} walker blocked at ${x.toFixed(2)},${z.toFixed(2)}`,
        );
      }
  }
  console.log('Passenger flow routes on walkable floor:', routes);
}

// The line band over the screen doors: the next stop lies on the arrow's side (left) of the station (B254).
{
  const { bandOrder, lines: all } = await import('../../src/metro/network.ts');
  for (const line of all)
    for (const dir of [-1, 1])
      line.stops.forEach((station, i) => {
        const next = line.stops[i + dir];
        if (!next) return;
        const order = bandOrder(line.stops, dir);
        assert(order.indexOf(next) < order.indexOf(station), `${line.id} 号线 ${station} band runs the wrong way`);
      });
  console.log('Screen-door line bands run towards the arrow.');
}
