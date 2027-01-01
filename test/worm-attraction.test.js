const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../shared/worm-attraction');
const Tuning = require('../shared/tuning');

test('a pulse is weighted before distance falloff, and ties keep the first lure', () => {
  assert.equal(A.thumperStrength(0), .52);
  const pulse = A.thumperStrength(1) * A.weight('thumper');
  const near = A.score(pulse, 1, 130, 260, null);
  assert.deepEqual(near, { strength: .525, signLevel: .5 });
  assert.equal(A.score(pulse, 1, 130, 260, near), null);
  assert.equal(A.score(pulse, 1, Infinity, 260, null), null);
  assert.equal(A.score(pulse, 1, 240, 260, null), null);
  assert.deepEqual(A.score(pulse, 1, 0, Infinity, null), { strength: 1, signLevel: 1 });
});

test('fading gunfire affects both attraction and warning sign', () => {
  const event = A.eventStrength({ kind: 'gunfire', ttl: 1, maxTtl: 2, baseStrength: 1, signLevel: .5 });
  assert.ok(Math.abs(event.strength - .576) < 1e-12);
  assert.equal(event.signLevel, .32);
});

test('shield and harvesting compete rather than adding both bonuses', () => {
  const actor = { noiseLevel: .8, signLevel: .2, shieldActive: false };
  assert.ok(Math.abs(A.actorStrength(actor, true, true) - .72) < 1e-12);
  actor.shieldActive = true;
  assert.equal(A.actorStrength(actor, true, true), A.shieldStrength(.8, .2));
  assert.equal(A.actorStrength({ ...actor, signLevel: 1 }, true, true), 1);
});

test('rock dissipates sign and steady pressure crosses the spawn threshold after three seconds', () => {
  assert.ok(A.nextSign(.5, 1, false, 1, 1) < .5);
  assert.ok(A.nextSign(.5, 1, true, 0, 1) > .5);
  for (const hz of [10, 60, 144]) {
    let pressure = 0;
    for (let i = 0; i < 3 * hz; i++) pressure = A.nextPressure(pressure, 1, 1 / hz);
    assert.ok(pressure >= Tuning.wormNoisePressureSpawnThreshold);
    assert.ok(A.nextPressure(pressure, 0, 1) < pressure);
  }
});
