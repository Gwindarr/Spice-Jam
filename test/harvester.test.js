const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Harvester = require('../shared/harvester');

const SEED = 0xabcdef;
const terrain = World.createTerrain(SEED);
const surface = (x, z) => World.isBedrock(terrain, x, z)
  || terrain.rockPatches.some(p => Math.hypot(x - p.x, z - p.z) <= p.radius) ? 'rock' : 'sand';
const fields = () => World.initialNodes(SEED, terrain).map(n => ({ ...n, active: n.type !== 'plume' }));

test('the harvester starts on sand and works its way through the spice fields', () => {
  const nodes = fields();
  const h = Harvester.start(nodes, surface);
  assert.equal(surface(h.x, h.z), 'sand');
  let cleared = 0, loud = 0, quiet = 0, onRock = 0;
  for (let i = 0; i < 12000 && h.fill < 1; i++) {
    const before = { x: h.x, z: h.z };
    const out = Harvester.step(h, 0.1, nodes, surface);
    assert.ok(Math.hypot(h.x - before.x, h.z - before.z) <= Harvester.SPEED * 0.1 + 1e-6, 'never faster than its top speed');
    if (surface(h.x, h.z) !== 'sand') onRock++;
    if (out.noise >= 0.9) loud++; else quiet++;
    if (out.cleared !== null) {
      const node = nodes.find(n => n.id === out.cleared);
      assert.ok(node.active, 'clears a live field');
      assert.ok(Math.hypot(node.x - h.x, node.z - h.z) < Harvester.LENGTH, 'while standing over it');
      node.active = false;
      cleared++;
    }
  }
  assert.equal(onRock, 0, 'stays off rock');
  assert.equal(cleared, Harvester.CAPACITY);
  assert.equal(h.fill, 1);
  assert.ok(loud >= cleared * Harvester.RAKE_SECONDS * 10 - cleared, 'raking is its loudest work');
  assert.ok(quiet > 0);
  // Full hoppers wait, then are emptied, and it goes back to work.
  Harvester.step(h, 0.1, nodes, surface);
  assert.equal(h.phase, 'full');
  for (let t = 0; t < Harvester.FULL_SECONDS + 1; t += 0.1) Harvester.step(h, 0.1, nodes, surface);
  assert.equal(h.fill, 0);
  assert.notEqual(h.phase, 'full');
});

test('a worm takes the harvester and a replacement arrives at its start point', () => {
  const nodes = fields();
  const h = Harvester.start(nodes, surface);
  const home = { ...h.home };
  for (let i = 0; i < 600; i++) Harvester.step(h, 0.1, nodes, surface);
  assert.ok(Harvester.aboard(h, h.x, h.z));
  assert.ok(!Harvester.aboard(h, h.x + 200, h.z));
  Harvester.lose(h);
  assert.ok(!Harvester.aboard(h, h.x, h.z), 'nothing to stand on once it is gone');
  let returned = false;
  for (let t = 0; t < Harvester.RETURN_SECONDS + 1 && !returned; t += 0.1) {
    const out = Harvester.step(h, 0.1, nodes, surface);
    assert.equal(out.noise, 0);
    returned = out.returned;
  }
  assert.ok(returned);
  assert.deepEqual({ x: h.x, z: h.z }, { x: home.x, z: home.z });
  assert.equal(h.fill, 0);
});

test('the deck counts as aboard along its whole length, not as a circle', () => {
  const h = Harvester.create(0, 0, Math.PI / 2); // bow toward +x
  assert.ok(Harvester.aboard(h, Harvester.LENGTH / 2 - 1, 0));
  assert.ok(!Harvester.aboard(h, 0, Harvester.LENGTH / 2 - 1), 'its beam is narrower than its length');
  assert.ok(Harvester.aboard(h, 0, Harvester.WIDTH / 2 - 1));
});
