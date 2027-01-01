const test = require('node:test');
const assert = require('node:assert/strict');
const Race = require('../server/race');
const World = require('../shared/world');

test('each base ramp meets its local sand and the shared plume is equidistant', () => {
  for (const seed of [0xabcdef, ...Array.from({length: 100}, (_, i) => i)]) {
    const terrain = World.createTerrain(seed);
    const nodes = World.initialNodes(seed, terrain);
    const site = nodes.at(-1);
    const distances = terrain.rockPatches.slice(0,2).map((p,i) => {
      const angle = Math.atan2(nodes[i].z - p.z, nodes[i].x - p.x);
      const y = r => World.groundHeight(terrain, p.x + r*Math.cos(angle), p.z + r*Math.sin(angle));
      assert.ok(Math.abs(y(p.radius - 0.001) - y(p.radius + 0.001)) < 0.01, 'base rim on seed ' + seed);
      return Math.hypot(p.x - site.x, p.z - site.z);
    });
    assert.ok(Math.abs(distances[0] - distances[1]) < 0.001);
    assert.ok(terrain.rockPatches.every(p => Math.hypot(p.x-site.x,p.z-site.z) >= p.radius + 140));
    assert.ok(nodes.slice(0,-1).every(n => Math.hypot(n.x-site.x,n.z-site.z) >= 95));
  }
});

test('both eruptions fire once, only the first plume delivery earns a bonus, the horn freezes scores', () => {
  const race = Race.start(100);
  const scores = { fremen: 0, harkonnen: 0 };
  assert.equal(Race.advance(race, 174.99, scores), null);
  assert.equal(Race.advance(race, 175, scores), 'open');
  assert.equal(Race.advance(race, 175.1, scores), null);
  assert.equal(Race.advance(race, 280, scores), 'open');
  assert.equal(race.wave, 2);
  const a = { team:'fremen', name:'A', spiceCarry:3, plumeCarry:0 };
  const b = { team:'harkonnen', name:'B', spiceCarry:6, plumeCarry:4 };
  assert.equal(Race.deposit(race, scores, a), 0);
  assert.equal(Race.deposit(race, scores, b), 5);
  assert.equal(Race.advance(race, 400, scores), 'close');
  assert.equal(race.phase, 'lastCall');
  assert.equal(Race.deposit(race, scores, {...a, spiceCarry:10, plumeCarry:5}), 0);
  assert.equal(Race.advance(race, 420, scores), 'close');
  assert.equal(race.phase, 'results');
  assert.equal(race.winner, 'fremen');
  assert.equal(race.winningDelivery, 'A');
  Race.deposit(race, scores, b);
  assert.deepEqual(scores, { fremen:13, harkonnen:11 });
  assert.equal(Race.advance(race, 429, scores), null);
  assert.equal(Race.advance(race, 430, scores), 'restart');
});

test('a delayed clock tick cannot reopen a finished race or break a tie', () => {
  const race = Race.start(0);
  assert.equal(Race.advance(race, 322, {fremen:7,harkonnen:7}), 'close');
  assert.equal(race.phase, 'results');
  assert.equal(race.endsAt, 330);
  assert.equal(race.winner, null);
});
