const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Rules = require('../server/game-rules');
const { createVehicles, createTransportRecall } = require('../server/vehicles');
const { buildCaladan, travel } = require('../server/guild-passage');

const terrain = World.createTerrain(0xabcdef);
terrain.caladan = buildCaladan();
const { CALADAN, HEIGHLINER: ship } = World;
const vehicles = () => createVehicles({ terrain, broadcast() {} });
function traveller(at = ship.navigatorPos) {
  const p = { ...at, id: 'pilot', rotY: 0, health: 53, team: 'fremen', equipped: 'launcher', spiceCarry: 7 };
  Rules.reset(p, 0);
  return Object.assign(p, { darts: 0, rockets: 1, rifleAmmo: 3, nextRocketAt: 8000, shieldCharge: .44, poisonTimer: 2 });
}

test('only a live traveller at the Navigator or the harbour gate can cross on foot', () => {
  const fleet = vehicles();
  const p = traveller();
  for (const extra of [{ health: 0 }, { x: 30 }, { y: 0 }, { vehicle: 'passenger' }, { vehicle: 'lighter' },
    { gliding: true }, { boatId: 'quay' }, { raptorSupport: {} }]) {
    assert.equal(travel({ ...p, ...extra }, 'caladan', terrain, fleet, 1000), null);
  }
  assert.equal(travel(p, 'arrakis', terrain, fleet, 1000), null);
  const before = { ...p };
  const arrived = travel(p, 'caladan', terrain, fleet, 1000);
  assert.equal(arrived.to, 'caladan');
  assert.equal(p.y, terrain.caladan.harbour.deck);
  assert.equal(World.groundHeight(terrain, p.x, p.z), p.y);
  assert.ok(World.onCaladan(p.x, p.z));
  assert.equal(Rules.move(p, before, terrain, 2000), false);
  assert.equal(Rules.move(before, p, terrain, 2000), false);
  assert.equal(Rules.move(p, { ...p, x: p.x + 1 }, terrain, 2000), true);
  assert.equal(Rules.move(p, { ...p, z: p.z + 70 }, terrain, 3000), false);
  assert.equal(travel(p, 'arrakis', terrain, fleet, 3000), null);
  assert.equal(travel({ ...p, x: p.x + 25 }, 'arrakis', terrain, fleet, 5000), null);
  assert.equal(travel(p, 'arrakis', terrain, fleet, 5000).to, 'arrakis');
  assert.ok(World.isOnHeighlinerDeck(p.x, p.y, p.z));
  for (const key of ['id', 'team', 'health', 'poisonTimer', 'equipped', 'spiceCarry', 'rifleAmmo', 'rockets',
    'nextRocketAt', 'darts', 'shieldCharge']) assert.equal(p[key], before[key], key);
});

test('two pilots folding together are given separate positions and keep their hulls', () => {
  const fleet = vehicles();
  const pilots = World.RAPTOR_PADS.filter(pad => pad.model === 'lighter').map(pad => {
    const p = traveller({ x: pad.x, z: pad.z, y: 10 });
    p.id = pad.id;
    assert.equal(fleet.board(p, pad.id), null);
    Object.assign(p, { x: ship.x, z: ship.z + ship.bay.z, y: ship.deckY + 15 });
    fleet.onMove(p, { vehicleMode: 'hover' });
    const berth = travel(p, 'caladan', terrain, fleet, 100);
    assert.ok(berth);
    fleet.onMove(p, { vehicleMode: 'hover' });
    return p;
  });
  assert.equal(pilots.length, 2);
  assert.ok(Rules.distance(...pilots) > 26);
  for (const p of pilots) {
    assert.equal(Rules.resumeHeight(terrain, p), ship.deckY);
    assert.equal(fleet.craftOf(p).down, null);
    assert.ok(travel(p, 'arrakis', terrain, fleet, 5000));
  }
  assert.ok(Rules.distance(...pilots) > 26);
});

test('folding a Lighter changes the berth without replacing it or repairing damage', () => {
  const fleet = vehicles(), pad = World.RAPTOR_PADS.find(p => p.model === 'lighter');
  const p = traveller({ x: pad.x, z: pad.z, y: 10 });
  assert.equal(fleet.board(p, pad.id), null);
  const craft = fleet.craftOf(p);
  craft.health = 90;
  assert.equal(travel(p, 'caladan', terrain, fleet, 0), null);
  Object.assign(p, { x: ship.x, z: ship.z + ship.bay.z, y: ship.deckY + 15 });
  assert.equal(travel(p, 'caladan', terrain, fleet, 0), null);
  fleet.onMove(p, { vehicleMode: 'hover' });
  assert.equal(travel(p, 'caladan', terrain, fleet, 1000).mode, 'hover');
  assert.equal(World.heighlinerDeckHeight(p.x, p.z), ship.deckY);
  assert.ok(World.isInsideHeighliner(p.x, p.y, p.z));
  assert.ok(Rules.move(p, p, terrain, 1100, 0, fleet.crafts));
  assert.equal(travel(p, 'arrakis', terrain, fleet, 5000).mode, 'landed');
  assert.equal(craft, fleet.craftOf(p));
  assert.equal(craft.x, p.x);
  assert.equal(craft.y, ship.deckY);
  assert.equal(craft.health, 90);
  assert.ok(fleet.exit(p));
});

test('Caladan has its own bounds, sea level, steep shore, arch clearance and solid pads', () => {
  const fleet = vehicles();
  for (const pad of terrain.caladan.pads) {
    const p = traveller({ x: pad.x, z: pad.z, y: World.groundHeight(terrain, pad.x, pad.z) });
    assert.equal(fleet.board({ ...p, y: -3 }, pad.id), 'far');
    assert.equal(fleet.board(p, pad.id), null);
    assert.ok(fleet.exit(p));
  }
  const x = CALADAN.x + CALADAN.keep.x, z = CALADAN.z + CALADAN.keep.z + CALADAN.apron + 60;
  const p = traveller({ x, y: CALADAN.waterline, z });
  assert.equal(World.groundHeight(terrain,x,z), CALADAN.waterline);
  assert.ok(World.groundHeight(terrain,CALADAN.x,-86,2) < 0);
  assert.equal(World.groundHeight(terrain,CALADAN.x,-86,92), 90);
  assert.ok(!Rules.move(p,{ ...p, y: 150 },terrain,100));
  for (let i = 1; i <= 50; i++) {
    const next = { ...p, y: Math.min(56, CALADAN.waterline + 1.2*i), rotY: Math.PI };
    assert.ok(Rules.move(p,next,terrain,100*i), 'climb at ' + next.y);
    p.y = next.y;
  }
  assert.ok(Rules.move(p,{ ...p,z:z-1.4 },terrain,5100));
  const edge = traveller({ x: CALADAN.x + CALADAN.radius - 1, z: 0, y: CALADAN.waterline });
  assert.ok(!Rules.move(edge,{ ...edge,x:edge.x+2 },terrain,100));
});

test('water softens a landing in the shallows without making a wading player swim', () => {
  const fleet = vehicles();
  const p = traveller({ x: CALADAN.x + terrain.caladan.harbour.arrival.x, y: -1.5, z: 35 });
  const move = z => {
    const y = World.groundHeight(terrain, p.x, z);
    Rules.applyMotion(p, { ...p, y, z }, 1, terrain, fleet, false, () => 'rock');
    return [Rules.overWater(terrain, p), p.swimming, p.surfaceType];
  };
  assert.deepEqual(move(35), [true, false, 'water']);
  assert.deepEqual(move(28), [true, true, 'water']);
  assert.deepEqual(move(41), [false, false, 'rock']);
  assert.ok(Rules.fallDamage(70, false) > 0);
  assert.equal(Rules.overWater(terrain, { ...World.CALADAN_SHIP, y: ship.deckY }), false);
});

test('the same patrol boat can be taken, seen, left in place and boarded by another swimmer', () => {
  const { createBoats } = require('../server/boats');
  const updates = [];
  const boats = createBoats(terrain.caladan, (event, data) => updates.push({ event, data }));
  const quay = boats.state()[0];
  const p = traveller({ x: CALADAN.x + quay.x - 21, y: terrain.caladan.harbour.deck, z: quay.z - 8 });
  const other = { ...p, id: 'swimmer' };
  assert.equal(boats.board(p, 'cove', 1000), false);
  assert.ok(boats.board(p, quay.id, 1000));
  assert.equal(boats.board(other, quay.id), false);
  assert.equal(p.x, CALADAN.x + quay.x);
  assert.equal(boats.move(p, { ...p, x: p.x + 100 }, 1150), false);
  assert.equal(boats.move(p, { ...p, y: 50 }, 1150), false);
  assert.equal(boats.move(other, p, 1150), false);
  assert.ok(boats.move(p, { ...p, x: p.x + 6 }, 1150));
  assert.equal(boats.state()[0].x, quay.x + 6);
  assert.equal(travel(p, 'arrakis', terrain, vehicles(), 9000), null);
  assert.ok(boats.release(p, true, 1200));
  assert.equal(p.boatId, null);
  assert.ok(World.groundHeight(terrain, p.x, p.z) < 1);
  Object.assign(other, { x:p.x, z:p.z, y: CALADAN.waterline });
  assert.ok(boats.board(other, quay.id, 1400));
  assert.equal(boats.state()[0].occupant, other.id);
  assert.ok(boats.release(other));
  assert.equal(updates.at(-1).data[0].occupant, null);
  assert.equal(boats.state()[0].x, quay.x + 6);
});

test('a quick reconnect keeps a parked Lighter and a launch in place until the room stays empty', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fleet = vehicles(), players = new Map();
  const { createBoats } = require('../server/boats');
  const boats = createBoats(terrain.caladan, () => {});
  const quay = boats.state()[0];
  const p = traveller({ x: CALADAN.x + quay.x - 21, y: terrain.caladan.harbour.deck, z: quay.z - 8 });
  assert.ok(boats.board(p, quay.id, 1000));
  assert.ok(boats.move(p, { ...p, x: p.x + 6 }, 1150));
  assert.ok(boats.release(p));
  const craft = fleet.crafts.find(c => c.pad.model === 'lighter');
  Object.assign(craft, { x: ship.x, y: ship.deckY, z: ship.z, health: 85, fuel: 12 });
  const cargo = fleet.crafts.find(c => c.pad.model === 'raptor');
  Object.assign(cargo, { x: 555, cargo: 15 });
  const changed = createTransportRecall(players, fleet, boats, 30000);
  changed();
  t.mock.timers.tick(29000);
  players.set(p.id, p);
  changed();
  t.mock.timers.tick(50000);
  players.delete(p.id);
  changed();
  t.mock.timers.tick(29000);
  assert.equal(craft.y, ship.deckY);
  assert.equal(boats.state()[0].x, quay.x + 6);
  t.mock.timers.tick(1000);
  assert.equal(craft.y, null);
  assert.equal(craft.x, craft.pad.x);
  assert.equal(craft.health, 85);
  assert.equal(craft.fuel, 12);
  assert.equal(cargo.x, 555);
  assert.deepEqual(boats.state()[0], quay);
});
