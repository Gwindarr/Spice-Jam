const test = require('node:test');
const assert = require('node:assert/strict');
const Patrol = require('../client/patrol');
const Kit = require('../client/thopter-kit');
const World = require('../world');
const { createVehicles } = require('../vehicles');
const { createRaptorWeapons } = require('../raptor-weapons');

function encounter(options = {}) {
  const pilot = { armed: true, occupant: 'pilot', id: 'fremen', mode: 'hover',
    frame: Kit.frames.raptor, x: 0, y: 80, z: 0, yaw: 0 };
  const shots = [], hits = [];
  const p = Patrol.create({ ground: () => 0, shoot: s => shots.push(s.id),
    damage: (craft, amount) => hits.push([craft.id, amount]), ...options });
  function advance(seconds, pilots = [pilot]) {
    for (let i = 0; i < Math.round(seconds * 30); i++) p.step(1 / 30, pilots);
  }
  return { pilot, p, advance, shots, hits };
}

test('only uninterrupted exposure outside base and field airspace summons a patrol', () => {
  const { pilot, p, advance } = encounter();
  for (const state of [{ mode: 'landed' }, { armed: false }, { occupant: null },
    World.CONFIG.bases.fremen, World.CONFIG.bases.harkonnen, Kit.field]) {
    advance(29, [{ ...pilot, ...state }]);
    assert.equal(p.snapshot(), null);
  }
  advance(22);
  advance(1, []);
  advance(24);
  assert.equal(p.phase, 'idle');
  advance(2);
  assert.equal(p.phase, 'inbound');
  assert.equal(p.snapshot().ships.length, 2);
  assert.equal(p.start(pilot), false);
});

test('scouts give warning, alternate bursts and turn back for another attack pass', () => {
  const { pilot, p, advance, shots, hits } = encounter();
  p.start(pilot);
  advance(5.9);
  assert.equal(shots.length, 0);
  advance(0.4);
  assert.ok(shots.length > 0);
  assert.equal(hits.length, 0, 'rounds must fly to the target');
  advance(5);
  assert.deepEqual(shots, ['patrol-0','patrol-0','patrol-0','patrol-1','patrol-1','patrol-1']);
  assert.equal(hits.length, 6);
  assert.deepEqual(hits[0], ['fremen', 8]);
  advance(10);
  assert.ok(hits.length >= 9);
  assert.equal(p.wing[0].ammo + p.wing[1].ammo, 2 * Kit.frames['dragonfly-solo'].rounds - shots.length);
  advance(55);
  assert.equal(p.phase, 'leaving');
  advance(10);
  assert.equal(p.snapshot(), null);
});

test('cover, lateral evasion and landing can stop incoming fire', () => {
  for (const action of ['cover', 'strafe', 'land', 'base']) {
    const { p, pilot, advance, hits, shots } = encounter({ obstacle: () => action === 'cover' ? 1 : null });
    p.start(pilot);
    advance(6.4);
    assert.equal(shots.length, 3);
    if (action === 'land') pilot.mode = 'landed';
    if (action === 'strafe') pilot.x += 24;
    if (action === 'base') Object.assign(pilot, World.CONFIG.bases.fremen);
    advance(2);
    assert.deepEqual(hits, [], action);
  }
});

test('boosting away loses pursuit and the patrol leaves the sector', () => {
  const { p, pilot, advance, shots } = encounter();
  p.start(pilot);
  for (let i = 0; i < 30 * 29; i++) {
    pilot.z += 108 / 30;
    advance(1 / 30);
  }
  assert.equal(p.phase, 'leaving');
  assert.equal(shots.length, 0);
  advance(10);
  assert.equal(p.phase, 'idle');
  assert.ok(p.wing.every(c => c.down));
});

test('patrol targets take validated gun and lasgun hits without becoming boardable or respawning on a pad', () => {
  const { p, pilot, advance } = encounter();
  const terrain = World.createTerrain(123);
  const v = createVehicles({ terrain, broadcast() {}, patrol: p.wing, later() { assert.fail('no pad respawn'); } });
  const pad = World.RAPTOR_PADS.find(c => c.id === 'fremen-dragonfly');
  const player = { id: 'tester', health: 100, team: 'fremen', x: pad.x, z: pad.z };
  const weapons = createRaptorWeapons({ terrain, vehicles: v, broadcast() {} });
  assert.equal(v.board(player, pad.id), null);
  const craft = v.craftOf(player);
  Object.assign(craft, { x: 0, y: 160, z: 0, yaw: 0, mode: 'hover' });
  p.start(pilot);
  const [a, b] = p.wing;
  Object.assign(a, { x: 0, y: 160, z: 140, yaw: 0 });
  assert.ok(v.board({ id: 'other', health: 100, x: a.x, z: a.z }, a.id));
  assert.ok(!v.state().some(c => c.id === a.id));
  const direction = { x: 0, y: 0, z: 1 };
  assert.ok(weapons.fire(player, { shot: 7, direction }, 1000));
  const gun = weapons.hitCraft(player, a, 7, 1350);
  assert.ok(gun > 0);
  assert.equal(weapons.hitCraft(player, a, 7, 1350), 0);
  v.damage(a, gun);
  assert.ok(weapons.special(player, direction, 2000));
  assert.equal(a.health, a.frame.hp - gun - Kit.weapons.lasgun.hull);
  v.damage(a, 200);
  assert.ok(a.down);
  assert.ok(!b.down);
  v.damage(b, 200);
  advance(1);
  assert.equal(p.phase, 'cleared');
  advance(95);
  assert.equal(p.phase, 'idle', 'cooldown after clearing both');
  assert.ok(p.start(pilot), 'Admin may start a fresh encounter');
  assert.equal(a.health, a.frame.hp);
  assert.equal(a.down, false);
  p.clear();
  assert.equal(p.snapshot(), null);
});
