const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Patrol = require('../shared/patrol');
const { createDesertPatrol } = require('../server/desert-patrol');

function encounter() {
  const terrain = World.createTerrain(7);
  terrain.rockPatches = [];
  const ground = (x, z) => World.groundHeight(terrain, x, z);
  const p = { id: 'walker', x: 0, z: 0, y: ground(0, 0), team: 'fremen', health: 100, surfaceType: 'sand' };
  const players = new Map([[p.id, p]]);
  const desert = createDesertPatrol({ players, terrain, protectedPlayer: () => false, riding: () => false, random: () => 0 });
  const hits = [], shots = [];
  const patrol = Patrol.create({ ground, desert, observers: () => players.values(),
    shoot: s => shots.push(s), damage: (body, damage) => hits.push([body.id, damage]) });
  const advance = seconds => {
    for (let i = 0; i < Math.round(seconds * 30); i++) patrol.step(1 / 30, []);
  };
  return { advance, p, patrol, desert, hits, shots, terrain };
}

test('base traffic and Harkonnen walkers never summon a desert sweep', () => {
  const { advance, p, patrol } = encounter();
  Object.assign(p, World.CONFIG.bases.fremen);
  advance(160);
  assert.equal(patrol.phase, 'idle');
  Object.assign(p, { x: 0, z: 0, team: 'harkonnen' });
  advance(160);
  assert.equal(patrol.phase, 'idle');
});

test('two scouts fly past a concealed walker without acquiring or firing', () => {
  const { advance, p, patrol, shots } = encounter();
  advance(91);
  assert.equal(patrol.phase, 'inbound');
  p.cloakUntil = Date.now() + 15000;
  advance(14);
  assert.ok(patrol.wing.every(c => c.z < 0));
  assert.equal(patrol.phase, 'leaving');
  assert.equal(shots.length, 0);
});

test('exposure draws fire, concealment stops new shots but allows a round in flight', () => {
  const { advance, p, patrol, shots, hits } = encounter();
  for (let i = 0; i < 105 * 30 && !shots.length; i++) advance(1 / 30);
  assert.equal(patrol.target, p.id);
  assert.equal(shots.length, 1);
  p.cloakUntil = Date.now() + 15000;
  advance(1);
  assert.equal(patrol.target, undefined);
  assert.equal(hits[0]?.[0], p.id);
  advance(8);
  assert.equal(shots.length, 1);
  assert.equal(patrol.phase, 'leaving');
});

test('an exposed stationary player takes repeated direct hits', () => {
  const { advance, hits } = encounter();
  advance(165);
  assert.ok(hits.reduce((sum, [, damage]) => sum + damage, 0) >= 100);
});

test('a hit draws attention before the pass but a ridge still blocks sight', () => {
  const { advance, p, patrol, desert, terrain } = encounter();
  advance(91);
  desert.hit(p.id);
  terrain.rockPatches.push({ x: 0, z: 120, plateauRadius: 50, radius: 75, rise: 130 });
  advance(.1);
  assert.equal(patrol.target, undefined);
  terrain.rockPatches.length = 0;
  advance(.1);
  assert.equal(patrol.target, p.id);
});

test('sandbox call gives four seconds before arrival and six more before detection', () => {
  const { advance, patrol, p, shots } = encounter();
  patrol.schedule(p);
  advance(3.9);
  assert.equal(patrol.snapshot().arrivesIn, 1);
  assert.ok(patrol.wing.every(c => c.down));
  advance(.2);
  assert.equal(patrol.phase, 'inbound');
  assert.ok(patrol.wing.every(c => !c.down));
  advance(5.8);
  assert.equal(patrol.target, undefined);
  assert.equal(shots.length, 0);
  advance(.3);
  assert.equal(patrol.target, p.id);
  patrol.schedule(p);
  patrol.dismiss();
  advance(12);
  assert.equal(patrol.phase, 'idle');
});

test('a walker gets minutes of quiet between patrols', () => {
  const { advance, patrol } = encounter();
  advance(89);
  assert.equal(patrol.phase, 'idle');
  advance(2);
  assert.equal(patrol.phase, 'inbound');
  patrol.dismiss();
  advance(8 * 60);
  assert.equal(patrol.phase, 'idle');
  advance(31);
  assert.equal(patrol.phase, 'inbound');
});
