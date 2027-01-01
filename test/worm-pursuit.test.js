const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../shared/tuning');
const P = require('../shared/worm-pursuit');

const point = () => ({ x: 0, z: 0 });
function hunter() {
  return { state: 'hunting', position: point(), velocity: point(), targetVelocity: point(),
    noisePressure: 1, lastSpawnTime: 0 };
}
const lure = { x: 12, z: 0, signLevel: 1, source: 'thumper', ownerId: 'a' };

test('spawn requires sign, pressure and both cooldowns, then uses the lure as center', () => {
  const w = hunter(), now = T.wormCooldownDuration;
  assert.equal(P.canSpawn(w, lure, 0, now), true);
  assert.equal(P.canSpawn(w, lure, 1, now), false);
  assert.equal(P.canSpawn(w, lure, 0, now - .1), false);
  assert.equal(P.canSpawn(w, { ...lure, signLevel: 0 }, 0, now), false);
  w.noisePressure = 0;
  assert.equal(P.canSpawn(w, lure, 0, now), false);
  assert.deepEqual(P.spawnPoint(lure, () => 0), { x: lure.x + T.wormSpawnMinDistance, z: 0 });
});

test('inbound coasts to the last signal, hunting retreats on signal loss', () => {
  const w = hunter();
  w.state = 'inbound';
  P.setTarget(w, lure);
  assert.equal(P.pursue(w, null, 0, .1), 'hunting');
  assert.ok(w.position.x > 0);
  w.state = 'hunting';
  assert.equal(P.pursue(w, null, 0, .1), 'retreat');
});

test('warning waits for cooldown and leaves contact resolution to the caller', () => {
  const w = hunter();
  assert.equal(P.pursue(w, lure, 1, .1), null);
  assert.equal(P.pursue(w, lure, 0, .1), 'warning');
  assert.equal(w.state, 'hunting');
  assert.ok(w.position.x > 0);
});

test('lunges skip rock, ordinary strikes follow until locked', () => {
  const w = hunter(), target = point();
  P.aimStrike(w, lure, target, 'lunge', T.wormWarningDuration, .1, () => 'rock');
  assert.equal(target.x, 0);
  P.aimStrike(w, lure, target, 'normal', T.wormWarningDuration, .1, () => 'rock');
  const x = target.x;
  assert.ok(x > 0);
  P.aimStrike(w, lure, target, 'normal', 0, .1, () => 'sand');
  assert.equal(target.x, x);
});

test('redirecting a retreat preserves the dive timer and releases the lure', () => {
  const w = hunter();
  P.setTarget(w, lure);
  P.beginRetreat(w, P.retreatGoal(w.position, lure));
  assert.equal(w.targetOwnerId, null);
  P.retreat(w, .1);
  assert.ok(w.position.x < 0);
  assert.equal(P.shouldDive(w, Infinity, true), false);
  w.retreatTime = T.wormRetreatMinSeconds + .1;
  P.beginRetreat(w, point(), true);
  assert.equal(P.shouldDive(w, Infinity, true), true);
  assert.equal(P.shouldDive(w, 0, true), false);
});

test('new thumper approaches leave time to retreat and still arrive within the lure lifetime', () => {
  for (const source of ['thumper', 'plantedThumper']) {
    for (const range of [T.wormSpawnMinDistance, T.wormSpawnMaxDistance]) {
      const worm = hunter(), signal = { ...lure, source, x: range };
      worm.state = 'inbound';
      let elapsed = 0;
      while (elapsed < T.thumperDuration) {
        const next = P.pursue(worm, signal, 0, .1);
        elapsed += .1;
        if (next === 'warning') break;
        if (next) worm.state = next;
      }
      assert.ok(elapsed >= 8 && elapsed + T.wormWarningDuration < T.thumperDuration, String(elapsed));
    }
  }
});
