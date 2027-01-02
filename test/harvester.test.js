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

test('rifle and rockets strike the rotated crawler, report damage and allow replacement', () => {
  const Kit = require('../shared/thopter-kit');
  const h = Harvester.create(0, 0, Math.PI / 2);
  const pose = Harvester.attitude(h, () => 0);
  const target = Harvester.target(h, pose);
  const d = { x: 1, y: 0, z: 0 };
  const origin = { x: -60, y: 4, z: 12 };
  assert.equal(target.intersect(origin, d, 60), 31);
  assert.equal(target.intersect({ ...origin, y: 20 }, d, 60), null);
  assert.equal(target.intersect(origin, d, 25), null);
  for (const kind of ['rifle', 'lance', 'hammer', 'hammer']) {
    const round = { ...origin, d, kind };
    const { hit, contact } = Kit.trace(round, 60, [target], () => 0);
    assert.equal(hit.id, 'sandcomb');
    assert.equal(contact.zone, 'Sandcomb');
    Harvester.damage(h, Kit.damage(round, hit, target, contact));
    assert.equal(contact.destroyed, h.health === 0);
  }
  assert.equal(h.phase, 'lost');
  assert.equal(Harvester.target(h, pose), null);
  Harvester.step(h, Harvester.RETURN_SECONDS, [], surface);
  assert.equal(Harvester.view(h).health, Harvester.HP);
});

test('server rifle fire uses the moving harvester and consumes ammunition', () => {
  const { createRaptorWeapons } = require('../server/raptor-weapons');
  const Kit = require('../shared/thopter-kit');
  const h = Harvester.create(0,0);
  const land = World.createTerrain(7);
  land.rockPatches = [];
  const events = [];
  const w = createRaptorWeapons({ terrain: land, vehicles: { combatants: [] },
    getHarvester: () => h, broadcast: (name, data) => events.push({name, data}) });
  const p = { id: 'p', x: 12, z: -40, y: World.groundHeight(land,12,-40), health: 100, rifleAmmo: 1, equipped: 'rifle' };
  assert.ok(w.fireRifle(p, {x:0,y:0,z:1}, 1000));
  w.tick(.1);
  assert.equal(h.health, Harvester.HP - Kit.rifle.hull);
  assert.equal(events.at(-1).data.hit, 'sandcomb');
  assert.equal(p.rifleAmmo, 0);
});

test('a laser must point at the machine and a mounted round can only hit once', () => {
  const { createRaptorWeapons } = require('../server/raptor-weapons');
  const h = Harvester.create(0,0);
  const land = World.createTerrain(7);
  land.rockPatches = [];
  const craft = { shots: [] };
  const weapons = createRaptorWeapons({ terrain: land, vehicles: { craftOf: () => craft }, getHarvester: () => h });
  const p = { id: 'p', x: 12, z: -40, y: World.groundHeight(land,12,-40), rotY: 0,
    equipped: 'lasgun', health: 100, lastLaserAt: 0, laserUpdatedAt: 0, laserCharge: 1 };
  weapons.strikeHarvester(p, 'lasgun', null, 1000);
  assert.equal(h.health, Harvester.HP);
  p.beamEnd = { x:12, y:p.y+3, z:-29 };
  weapons.strikeHarvester(p, 'lasgun', null, 1100);
  assert.ok(h.health < Harvester.HP);
  const afterLaser = h.health;
  craft.shots.push({ id: 2, x: 12, y: p.y+3, z: -40, at: 1200, direction: { x:0, y:0, z:1 } });
  weapons.strikeHarvester(p, 'raptorGuns', 2, 1300);
  assert.ok(h.health < afterLaser);
  const afterGun = h.health;
  weapons.strikeHarvester(p, 'raptorGuns', 2, 1310);
  assert.equal(h.health, afterGun);
});
