const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Tuning = require('../shared/tuning');

test('spurring a worm burns its energy faster', () => {
  assert.equal(World.wormEnergyDrain(0, Tuning), 1);
  assert.equal(World.wormEnergyDrain(1, Tuning), 1);
  assert.equal(World.wormEnergyDrain(2, Tuning), Tuning.wormEnergySpurDrain);
  assert.ok(Tuning.wormEnergySpurDrain > 1);
});

test('eating spice adds energy up to what a worm can hold, and a plume gives more', () => {
  assert.equal(World.wormFeed(30, 'small', Tuning), 30 + Tuning.wormEnergySmall);
  assert.equal(World.wormFeed(30, 'plume', Tuning), 30 + Tuning.wormEnergyPlume);
  assert.ok(Tuning.wormEnergyPlume > Tuning.wormEnergySmall);
  assert.equal(World.wormFeed(Tuning.wormEnergyMax - 1, 'plume', Tuning), Tuning.wormEnergyMax);
});

test('a worm that is nearly spent slows before it dives', () => {
  assert.equal(World.wormTire(Tuning.wormEnergyFull, Tuning), 1);
  assert.equal(World.wormTire(0, Tuning), Tuning.wormTireSlow);
  const speedAfter = energy => {
    const worm = { position: { x: 0, z: 0 }, velocity: { x: 0, z: -Tuning.wormRideSpeed } };
    for (let i = 0; i < 100; i++) World.stepWormRide(worm, 0, 0, 0.1, Tuning, energy);
    return Math.hypot(worm.velocity.x, worm.velocity.z);
  };
  assert.ok(Math.abs(speedAfter(Tuning.wormEnergyFull) - Tuning.wormRideSpeed) < 0.5);
  assert.ok(Math.abs(speedAfter(0) - Tuning.wormRideSpeed * Tuning.wormTireSlow) < 0.5);
  // Callers that pass no energy (older code) keep full speed.
  const worm = { position: { x: 0, z: 0 }, velocity: { x: 0, z: -Tuning.wormRideSpeed } };
  World.stepWormRide(worm, 0, 0, 0.1, Tuning);
  assert.ok(Math.abs(Math.hypot(worm.velocity.x, worm.velocity.z) - Tuning.wormRideSpeed) < 0.01);
});

test('a ride now lasts longer than the old fifty seconds without feeding', () => {
  assert.ok(Tuning.wormEnergyFull > 50);
  assert.ok(Tuning.wormEnergyMax > Tuning.wormEnergyFull);
});
