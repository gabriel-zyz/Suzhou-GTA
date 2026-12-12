// Node 22.18+ or 24. No browser or simulated key timing needed.
import assert from 'node:assert/strict';
import { Service, lines, serving, railHub, interchangeAt, journey } from '../src/metro/network.ts';
import fixtures from '../src/world/railway-parts.json' with { type: 'json' };
import { readFileSync } from 'node:fs';
import links from '../src/metro/passage-exits.json' with { type: 'json' };
import world from '../public/data/suzhou-mini.json' with { type: 'json' };
import metrics from '../src/world/railway.json' with { type: 'json' };
import exits from '../src/metro/exits.json' with { type: 'json' };
import { mini } from './lib/miniWarp.mjs';
import { pointInRing, unflat } from './lib/geometry.mjs';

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
const binary = readFileSync(new URL('../public/models/suzhou-station.glb', import.meta.url));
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
    const train = new Service(station, line);
    assert(train.next);
    for (const l of serving(station)) {
      train.select(l, l.stops.at(-1) === station ? -1 : 1);
      assert.equal(train.line, l);
    }
  }
}
for (const line of lines)
  for (const dir of [1, -1]) {
    const path = dir === 1 ? line.stops : [...line.stops].reverse();
    const s = new Service(path[0], line);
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
    assert.equal(s.next, path.at(-2));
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
} from '../src/metro/path.ts';
// Flood-fill walkable space at quarter metre resolution. A sign or a station
// record alone does not prove that its staircase actually reaches the train.
let checked = 0;
for (const [station, points] of Object.entries({ ...exits, [railHub]: { '1a': 1, '2a': 1, 3: 1, 4: 1 } })) {
  const branches = layouts[station],
    count = branches.length,
    transfer = serving(station).length === 2;
  assert.deepEqual(branches.map((b) => b.number).sort(), Object.keys(points).sort());
  for (const reverse of transfer ? [false, true] : [false]) {
    const reachable = new Set(),
      queue = [[0, 3]];
    const can = (x, z, aboard = false, open = false) => walkable(x, z, branches, reverse, transfer, aboard, open);
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i],
        key = x * 4096 + z;
      if (reachable.has(key) || !can(x, z)) continue;
      reachable.add(key);
      queue.push([x + 0.25, z], [x - 0.25, z], [x, z - 0.25], [x, z + 0.25]);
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

import { LiftRide } from '../src/metro/liftRide.ts';
import porchPlan from '../src/metro/porches.json' with { type: 'json' };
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
