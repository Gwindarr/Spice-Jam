const test = require('node:test');
const assert = require('node:assert/strict');
const Patrol = require('../shared/patrol');
const Kit = require('../shared/thopter-kit');
const World = require('../shared/world');
const { createVehicles } = require('../server/vehicles');
const { createRaptorWeapons } = require('../server/raptor-weapons');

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
    World.CONFIG.bases.fremen, World.CONFIG.bases.harkonnen, Kit.field, World.CALADAN]) {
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

test('a raid attacks its installation even when the defender stays on foot', () => {
  const { p, advance, hits } = encounter();
  const post = { id: 'west', x: 0, y: 0, z: 0, yaw: 0, frame: { size: .66 } };
  p.start({ ...post, y: 58, yaw: Math.PI / 2 }, post);
  advance(6, []);
  assert.equal(hits.length, 0);
  advance(46, []);
  assert.ok(hits.every(([id]) => id === post.id));
  assert.ok(hits.reduce((total, [, damage]) => total + damage, 0) >= 160);
  post.down = true;
  const count = hits.length;
  advance(17, []);
  assert.equal(hits.length, count);
  assert.equal(p.phase, 'leaving');
  p.clear();
  assert.equal(p.objective, null);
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
  assert.ok(p.snapshot(), 'still in view after breaking off');
  advance(12);
  assert.equal(p.snapshot(), null);
});

test('a retreating patrol remains a live target during a chase, including after landing', () => {
  const observer = { x: 0, y: 80, z: 0, health: 100 };
  const { pilot, p, advance } = encounter({ observers: () => [observer] });
  assert.equal(p.start({ ...pilot, ...World.CALADAN }), false);
  p.start(pilot);
  advance(8);
  p.withdraw();
  const lead = p.wing[0];
  for (let i = 0; i < 24; i++) {
    Object.assign(observer, { x: lead.x, y: i > 20 ? 0 : lead.y, z: lead.z - 80 });
    advance(1, []);
    assert.equal(p.phase, 'leaving');
    assert.ok(!lead.down);
  }
  observer.x = -5000;
  advance(3, []);
  lead.health -= 10;
  advance(3, []);
  assert.equal(p.phase, 'leaving', 'a late hit kept the wing in play');
  advance(2, []);
  assert.equal(p.phase, 'idle');
});

test('the last scout can still be brought down more than nine seconds into withdrawal', () => {
  const { pilot, p, advance } = encounter();
  p.start(pilot);
  p.withdraw();
  p.wing[0].down = true;
  for (let i = 0; i < 14; i++) {
    Object.assign(pilot, { x: p.wing[1].x, z: p.wing[1].z });
    advance(1);
  }
  assert.equal(p.phase, 'leaving');
  p.wing[1].down = true;
  advance(.1);
  assert.equal(p.phase, 'cleared');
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
  a.shield.active = false;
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
  v.damage(b, 200, 'tester', 'atomic_holtzman');
  assert.equal(p.snapshot().ships[1].downCause, 'atomic_holtzman');
  advance(1);
  assert.equal(p.phase, 'cleared');
  advance(95);
  assert.equal(p.phase, 'idle', 'cooldown after clearing both');
  assert.ok(p.start(pilot), 'Admin may start a fresh encounter');
  assert.equal(a.health, a.frame.hp);
  assert.equal(a.down, false);
  assert.equal(p.snapshot().ships[1].downCause, undefined);
  p.clear();
  assert.equal(p.snapshot(), null);
});

test('scouts split the approach, break across a fixed beam and leave a window to shoot back', () => {
  const { pilot, p, advance, shots } = encounter();
  p.start(pilot);
  advance(1.6);
  const [lead, wing] = p.wing;
  assert.ok(wing.x - lead.x > 135 && wing.y - lead.y > 35);
  const origin = { x: 0, y: pilot.y + 3, z: 0 };
  const length = Math.hypot(lead.x, lead.y + 3 - origin.y, lead.z);
  const d = { x: lead.x / length, y: (lead.y + 3 - origin.y) / length, z: lead.z / length };
  const shoot = () => Kit.trace({ ...origin, d }, 510, [{ ...lead, y: lead.y + 3, hull: lead }], () => 0).hit;
  assert.ok(shoot());
  lead.health -= Kit.weapons.lasgun.hull;
  advance(.43);
  assert.ok(!shoot());
  assert.ok(Math.abs(lead.bank) > .4);
  assert.ok(lead.shield.active);
  const end = lead.evadeUntil;
  lead.health -= 1;
  advance(.43);
  assert.ok(!shoot());
  assert.equal(lead.evadeUntil, end);
  advance(11);
  assert.ok(shots.length > 0);
  p.clear();
  p.start(pilot);
  assert.equal(lead.evadeUntil, 0);
});

test('patrol arrives shielded even on foot, evades blocked hits, and staggers its openings', () => {
  const { pilot, p, advance } = encounter();
  const v = createVehicles({ terrain: World.createTerrain(123), broadcast() {}, patrol: p.wing });
  p.start(pilot);
  const [scout, wing] = p.wing;
  assert.ok(p.snapshot().ships.every(c => c.shield.active));
  v.damage(scout, 18, 'tester', 'raptorGuns');
  advance(.1, []);
  assert.equal(scout.health, scout.frame.hp);
  assert.equal(scout.shield.hits, 1);
  assert.ok(scout.evadeUntil > 0);
  advance(7, []);
  assert.ok(!scout.shield.active && wing.shield.active);
  advance(3.9, []);
  assert.ok(!wing.shield.active);
  v.damage(wing, 1, 'tester', 'lasgun');
  advance(.1, []);
  assert.ok(wing.shield.active);
  p.clear();
  p.start(pilot);
  assert.deepEqual(scout.shield, { ...Kit.newShield(), active: true });
});

test('a patrol hit moves the scout and tilts its network snapshot, then recovers', () => {
  const { p, pilot, advance } = encounter();
  p.start(pilot);
  const scout = p.wing[0];
  const before = scout.x;
  Kit.addKick(scout, { x: 60, y: 16, z: 0 });
  advance(.1);
  assert.ok(scout.x > before + 2);
  const packet = p.snapshot().ships[0];
  assert.equal(packet.x, scout.x);
  assert.ok(Math.abs(packet.bank - scout.bank) > .6);
  advance(2);
  assert.equal(scout.kick, null);
  assert.equal(p.snapshot().ships[0].bank, scout.bank);
  Kit.addKick(scout, { x: 50, y: 8, z: 0 });
  p.clear();
  p.start(pilot);
  assert.equal(scout.kick, null);
});

function defendOnFoot({ obstacle, ground, move, raid = true } = {}) {
  const { p, hits } = encounter({ obstacle, ground: ground ?? (() => 0) });
  const post = { id: 'post', x: 0, y: 0, z: 0, yaw: 0, frame: { size: .66 } };
  const defender = { id: 'foot', infantry: true, x: 0, y: 2.56, z: 35 };
  p.start({ ...post, y: 58, yaw: Math.PI / 2 }, raid ? post : null);
  for (let i = 0; i < 75 * 30; i++) {
    move?.(defender, i / 30);
    p.step(1 / 30, [], false, defender);
  }
  return hits;
}

test('raid alternates between the outpost and a defender who can dodge incoming bursts', () => {
  const stationary = defendOnFoot();
  const moving = defendOnFoot({ move: (d, t) => { d.z = 35 + Math.sin(t * .55) * 60; } });
  const foot = hits => hits.filter(([id]) => id === 'foot').length;
  assert.ok(stationary.some(([id]) => id === 'post'));
  assert.ok(stationary.reduce((total, [id, amount]) => total + (id === 'foot' ? amount : 0), 0) >= 100,
    'stationary, unshielded infantry can be killed by direct patrol fire');
  assert.ok(foot(moving) < foot(stationary));
  assert.deepEqual(defendOnFoot({ raid: false }), []);
});

test('obstacles and terrain stop patrol rounds before they reach infantry', () => {
  const rock = defendOnFoot({ obstacle: () => 0 });
  const ridge = defendOnFoot({ ground: (x, z) => {
    const distance = Math.hypot(x, z - 35);
    return distance >= 10 && distance < 24 ? 90 : 0;
  } });
  assert.deepEqual(rock, []);
  assert.ok(ridge.some(([id]) => id === 'post'));
  assert.ok(!ridge.some(([id]) => id === 'foot'));
});
